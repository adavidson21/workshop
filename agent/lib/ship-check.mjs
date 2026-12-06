// Ship check (eng-agents Core 4.28.0): per product, can I ship without clicking through it? Reads each product
// note's Acceptance flows (shared/acceptance-flows.js) and what Tandem last proved about them in the workspace's .work:
// the regression suite's results (tests/results-*.json, `flows`: pass, flaky or fail per [FLOW-n] test) from builds,
// /cover items and /pr-review run, and each PR review's Checks section. Read only; the one write is saving a
// product's flows back into its note.
//
// Used by GET /api/ship (Builds, Ship check), PUT /api/ship/flows/<slug>, and the validation_status manager tool
// (works without the agent running: the workspace comes from <home>/config.json).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseFlows, setFlows } from '../../shared/acceptance-flows.js';

const MAX_FOLDERS = 400;
const MAX_TEXT = 64 * 1024;
const MAX_JSON = 2 * 1024 * 1024;
const RANK = { fail: 3, flaky: 2, pass: 1 };

/** The opencode connector's workspace from <home>/config.json, or null. */
export function workspaceOf(home) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
    let ws = cfg && cfg.connectors && cfg.connectors.opencode && cfg.connectors.opencode.config && cfg.connectors.opencode.config.workspace;
    if (typeof ws !== 'string' || !ws.trim()) return null;
    ws = ws.trim();
    if (ws === '~' || ws.startsWith('~/') || ws.startsWith('~\\')) ws = path.join(os.homedir(), ws.slice(1));
    return path.resolve(ws);
  } catch { return null; }
}

function readText(file, max = MAX_TEXT) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    if (st.size <= max) return fs.readFileSync(file, 'utf8');
    const fd = fs.openSync(file, 'r');
    try { const b = Buffer.alloc(max); fs.readSync(fd, b, 0, max, 0); return b.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return null; }
}
const readJson = file => { const t = readText(file, MAX_JSON); if (!t) return null; try { return JSON.parse(t.replace(/^﻿/, '')); } catch { return null; } };
const lower = s => String(s || '').toLowerCase();
const tail = r => lower(String(r || '').replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop());
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The PR review's Checks section: {tests, ui, flows: [{id, status}]} (eng-agents templates/pr-review.md). */
export function reviewChecks(text) {
  const t = String(text || '');
  const sec = /^##\s+Checks\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(t);
  const body = sec ? sec[1] : '';
  const line = k => { const m = new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(body); return m ? m[1].trim().slice(0, 300) : null; };
  const flows = [];
  for (const row of body.split(/\r?\n/)) {
    const cells = row.split('|').map(c => c.trim());
    if (cells.length < 5) continue;
    const id = /\b(FLOW-\d+)\b/i.exec(cells[1] || '');
    if (!id) continue;
    const s = lower(cells[3]);
    const status = /fail/.test(s) ? 'fail' : /flaky/.test(s) ? 'flaky' : /pass/.test(s) ? 'pass' : /no test/.test(s) ? 'untested' : 'not-run';
    flows.push({ id: id[1].toUpperCase(), status, touchedBy: (cells[2] || '').replace(/`/g, '').slice(0, 200) });
  }
  const rec = /^Recommendation:\s*(.+)$/m.exec(t);
  return { tests: line('Tests'), ui: line('UI'), flows, recommendation: rec ? rec[1].trim() : null };
}

/** Every work folder in <workspace>/.work with what it proved: [{folder, kind, text, at, result, review}]. */
export function scanWork(workspace) {
  const root = path.join(workspace, '.work');
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.')); } catch { return []; }
  const out = [];
  for (const d of dirs.slice(0, MAX_FOLDERS)) {
    const dir = path.join(root, d.name);
    const kind = d.name.startsWith('pr-') ? 'pr' : 'item';
    const text = ['workitem.md', 'repos.md', 'context.md'].map(f => readText(path.join(dir, f)) || '').join('\n');
    let result = null;
    for (const name of ['results-after.json', 'results-pr.json']) {
      const file = path.join(dir, 'tests', name);
      const j = readJson(file);
      if (!j) continue;
      let at = Date.parse(j.at || '') || 0;
      if (!at) { try { at = fs.statSync(file).mtimeMs; } catch { /* gone */ } }
      if (!result || at > result.at) {
        result = { at, verdict: j.verdict || 'skipped', passed: j.passed || 0, failed: j.failed || 0, flaky: j.flaky || 0, reason: j.reason || null,
          flows: (Array.isArray(j.flows) ? j.flows : []).filter(f => f && /^FLOW-\d+$/i.test(f.id)).map(f => ({ id: String(f.id).toUpperCase(), status: RANK[f.status] ? f.status : 'fail' })) };
      }
    }
    const reviewText = kind === 'pr' ? readText(path.join(dir, 'review.md')) : null;
    const title = (/^#\s+(.+)$/m.exec(text) || [])[1] || d.name;
    const link = kind === 'pr' ? ((/^- Link:\s*(https?:\/\/\S+)\s*$/m.exec(text) || [])[1] || null) : null;
    out.push({ folder: d.name, kind, title: title.trim().slice(0, 200), link, text, result, review: reviewText ? reviewChecks(reviewText) : null });
  }
  return out;
}

/** Does a work folder belong to this product: its Coverage line, or one of the product's repos named in it. */
function belongs(w, p) {
  const t = lower(w.text);
  if (new RegExp(`^- coverage:\\s*${escape(lower(p.name))}\\s*$`, 'm').test(t)) return true;
  const repos = (p.repos || []).map(tail).filter(Boolean);
  return repos.some(r => new RegExp(`(^|[\\s|\`(/])${escape(r)}([\\s|\`)/]|$)`, 'm').test(t));
}

/** One product's ship check from its note and the scanned work folders. */
export function productCheck(p, note, work) {
  const flows = parseFlows(note || '');
  const mine = work.filter(w => belongs(w, p));
  const runs = mine.filter(w => w.result).sort((a, b) => b.result.at - a.result.at);
  const prs = mine.filter(w => w.kind === 'pr');
  const view = flows.map(f => {
    const hit = runs.find(w => w.result.flows.some(x => x.id === f.id));
    const st = hit ? hit.result.flows.find(x => x.id === f.id).status : 'untested';
    const prHits = prs.filter(w => w.review && w.review.flows.some(x => x.id === f.id)).map(w => ({ pr: w.folder.slice(3), title: w.title, ...w.review.flows.find(x => x.id === f.id) }));
    return { ...f, status: st, at: hit ? new Date(hit.result.at).toISOString() : null, from: hit ? hit.folder : null, prs: prHits };
  });
  const count = s => view.filter(f => f.status === s).length;
  const counts = { total: view.length, pass: count('pass'), flaky: count('flaky'), fail: count('fail'), untested: count('untested') };
  const verdict = !view.length ? 'no-flows' : counts.fail ? 'failing' : counts.untested ? 'gaps' : counts.flaky ? 'flaky' : 'ready';
  const last = runs[0] ? { folder: runs[0].folder, at: new Date(runs[0].result.at).toISOString(), verdict: runs[0].result.verdict, passed: runs[0].result.passed, failed: runs[0].result.failed } : null;
  return {
    name: p.name, slug: p.slug, repos: p.repos || [], verdict, counts, flows: view, lastRun: last,
    prs: prs.filter(w => w.review).map(w => ({ id: w.folder.slice(3), title: w.title, link: w.link, ran: !!w.result, recommendation: w.review.recommendation, tests: w.review.tests, ui: w.review.ui, flows: w.review.flows }))
  };
}

/** Every active product's ship check (or one, by name, slug or another name). deps: {store, files, home, workspace?}. */
export async function shipCheck(deps, { product } = {}) {
  let products = [];
  try { products = ((await deps.store.get('settings', 'products')).items || []).filter(p => p && !p.archived && p.slug); } catch { products = []; }
  if (product) {
    const q = lower(product).trim();
    products = products.filter(p => lower(p.name) === q || lower(p.slug) === q || (p.alsoCalled || []).some(n => lower(n) === q));
  }
  const workspace = deps.workspace || workspaceOf(deps.home);
  const work = workspace ? scanWork(workspace) : [];
  const out = [];
  for (const p of products) {
    let note = null;
    try { note = (await deps.files.read('notes', `products/${p.slug}.md`)).content; } catch { note = null; }
    out.push({ ...productCheck(p, note, work), hasNote: note !== null });
  }
  const order = { failing: 0, flaky: 1, gaps: 2, ready: 3, 'no-flows': 4 };
  out.sort((a, b) => order[a.verdict] - order[b.verdict] || a.name.localeCompare(b.name));
  return { workspace: workspace || null, products: out };
}

const NOTE_TEMPLATE = (name, slug) => `---\ntitle: ${name}\nalso-called: []\nrepos: []\ntags: [product, product/${slug}]\n---\n# ${name}\n\n## Summary\n\n## Business rules\n`;

/** Check flows sent from the page: [{id, name, steps, pages}], ids FLOW-n, unique. Throws a plain-words Error. */
export function cleanFlows(list) {
  if (!Array.isArray(list) || list.length > 100) throw new Error('Send up to 100 flows.');
  const seen = new Set();
  return list.map(f => {
    const id = String(f && f.id || '').toUpperCase();
    if (!/^FLOW-\d{1,4}$/.test(id) || seen.has(id)) throw new Error(`Each flow needs its own id like FLOW-3 (got "${id}").`);
    seen.add(id);
    const one = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
    const name = one(f.name).slice(0, 120);
    if (!name) throw new Error(`${id} needs a name.`);
    return { id, n: Number(id.slice(5)), name, steps: one(f.steps).slice(0, 600), pages: (Array.isArray(f.pages) ? f.pages : []).map(one).filter(Boolean).slice(0, 10).map(x => x.slice(0, 200)) };
  });
}

/** Save a product's flows into its note (creating the note when there is none). Retries on a write conflict. */
export async function saveFlows(deps, slug, list) {
  let products = [];
  try { products = (await deps.store.get('settings', 'products')).items || []; } catch { products = []; }
  const p = products.find(x => x && x.slug === slug && !x.archived);
  if (!p) throw Object.assign(new Error(`There is no product ${slug} in Settings.`), { code: 'not_found' });
  const flows = cleanFlows(list);
  const file = `products/${slug}.md`;
  for (let i = 0; i < 4; i++) {
    let cur = null;
    try { cur = await deps.files.read('notes', file); } catch (e) { if (!(e && e.code === 'not_found')) throw e; }
    const text = setFlows(cur ? cur.content : NOTE_TEMPLATE(p.name, slug), flows);
    try {
      await deps.files.put('notes', file, cur ? { content: text, mtime: cur.mtime } : { content: text, create: true });
      return { saved: file, flows: flows.length };
    } catch (e) { if (!(e && e.code === 'conflict')) throw e; }
  }
  throw new Error('That note kept changing while saving. Try again.');
}
