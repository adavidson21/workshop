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
    const kind = d.name.startsWith('pr-') ? 'pr' : d.name.startsWith('validate-') ? 'release' : 'item';
    let mtime = 0;
    try { mtime = fs.statSync(dir).mtimeMs; } catch { /* gone */ }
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
          flows: (Array.isArray(j.flows) ? j.flows : []).filter(f => f && /^FLOW-\d+$/i.test(f.id)).map(f => ({ id: String(f.id).toUpperCase(), status: RANK[f.status] ? f.status : 'fail' })),
          failures: [...(Array.isArray(j.failures) ? j.failures : []), ...(Array.isArray(j.flakyTests) ? j.flakyTests : [])].filter(x => x && x.title).slice(0, 40)
            .map(x => ({ title: String(x.title).slice(0, 300), error: x.error ? String(x.error).slice(0, 300) : null, repo: x.repo ? String(x.repo).slice(0, 120) : null })) };
      }
    }
    const reviewText = kind === 'pr' ? readText(path.join(dir, 'review.md')) : null;
    const title = (/^#\s+(.+)$/m.exec(text) || [])[1] || d.name;
    const link = kind === 'pr' ? ((/^- Link:\s*(https?:\/\/\S+)\s*$/m.exec(text) || [])[1] || null) : null;
    const release = kind === 'release' ? { evidence: readText(path.join(dir, 'evidence.md'), 16 * 1024), checks: readText(path.join(dir, 'checks.md'), 8 * 1024) } : null;
    out.push({ folder: d.name, kind, mtime, title: title.trim().slice(0, 200), link, text, result, review: reviewText ? reviewChecks(reviewText) : null, release });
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
    const err = hit && st !== 'pass' ? (hit.result.failures || []).find(x => x.title.toUpperCase().includes(`[${f.id}]`)) : null;
    return { ...f, status: st, at: hit ? new Date(hit.result.at).toISOString() : null, from: hit ? hit.folder : null, error: err ? err.error : null, prs: prHits };
  });
  const count = s => view.filter(f => f.status === s).length;
  const counts = { total: view.length, pass: count('pass'), flaky: count('flaky'), fail: count('fail'), untested: count('untested') };
  const verdict = !view.length ? 'no-flows' : counts.fail ? 'failing' : counts.untested ? 'gaps' : counts.flaky ? 'flaky' : 'ready';
  const last = runs[0] ? { folder: runs[0].folder, at: new Date(runs[0].result.at).toISOString(), verdict: runs[0].result.verdict, passed: runs[0].result.passed, failed: runs[0].result.failed } : null;
  // Builds 8.4.0: each build's own last result against this product's flows, so the run's Validate step and its
  // Publish block can say which flows it broke (runs that ran no [FLOW-n] test are left out).
  const folders = {};
  for (const w of runs) {
    if (w.kind !== 'item' || !w.result.flows.length) continue;
    const mineFlows = w.result.flows.map(x => {
      const f = flows.find(y => y.id === x.id);
      if (!f) return null;
      const err = x.status !== 'pass' ? (w.result.failures || []).find(e => e.title.toUpperCase().includes(`[${x.id}]`)) : null;
      return { id: x.id, name: f.name, status: x.status, error: err ? err.error : null };
    }).filter(Boolean);
    if (mineFlows.length) folders[w.folder] = { at: new Date(w.result.at).toISOString(), flows: mineFlows, untested: flows.filter(f => !w.result.flows.some(x => x.id === f.id)).length };
  }
  return {
    name: p.name, slug: p.slug, repos: p.repos || [], verdict, counts, flows: view, lastRun: last, folders,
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
  if (!deps.store || product) return { workspace: workspace || null, products: out };
  const rc = await readChecks(deps.store);
  const runs = rc.items.filter(r => !r.cancelled).sort((a, b) => b.startedAt - a.startedAt).slice(0, 12)
    .map(r => runView(r, out.find(p => p.slug === r.slug) || null, work));
  return { workspace: workspace || null, products: out, runs, needs: needsOf(out, runs, rc.seen) };
}

// ------------------------------------------------------------------ release checks (Builds 8.3.0, Core 4.29.0)
// A release check is one guided run for one product at one branch: Scope, Flows (you confirm which flows this
// release must pass), Tests (Tandem writes any missing ones with /cover), Run (/validate runs every repo's suite on
// the branch, Invoke-ReleaseChecks.ps1), Evidence (what failed, expected against what the page showed, and the likely
// commit), Decide (you: ship, send back, checked by hand, or ship anyway with a reason). Tandem drives the middle;
// the record lives in builds/release-checks so it survives restarts and shows on any computer reading the data folder.

export const STEPS = [
  ['scope', 'Scope'], ['flows', 'Flows'], ['tests', 'Tests'], ['run', 'Run'], ['evidence', 'Evidence'], ['decide', 'Decide']
];
export const CHOICES = { ship: 'Ship', back: 'Send back', hand: 'Checked by hand', anyway: 'Ship anyway' };
const RC = ['builds', 'release-checks'];
const freshChecks = () => ({ schema: 'builds.release-checks', version: 1, rev: 0, items: [] });

async function readChecks(store) {
  let env;
  try { env = await store.get(...RC); } catch { env = freshChecks(); }
  return { items: env.items || [], seen: (env.meta && env.meta.seen) || {} };
}

async function changeChecks(store, edit) {
  for (let i = 0; i < 4; i++) {
    let env;
    try { env = await store.get(...RC); } catch (e) { if (e && e.code === 'not_found') env = freshChecks(); else throw e; }
    const next = { schema: env.schema, version: env.version, rev: env.rev || 0, items: env.items.map(x => ({ ...x })), meta: { seen: {}, ...(env.meta || {}) } };
    const out = edit(next);
    next.meta.updatedAt = Date.now();
    try { await store.put(...RC, next); return out; } catch (e) { if (!(e && e.code === 'conflict')) throw e; }
  }
  throw new Error('Release checks kept changing while saving. Try again.');
}

const REF = /^[A-Za-z0-9._\/-]{1,120}$/;
const oneLine = (v, n) => String(v || '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);

/** Start a release check for one product. {product (slug or name), ref?, label?}. */
export async function startRelease(deps, { product, ref, label } = {}) {
  let products = [];
  try { products = (await deps.store.get('settings', 'products')).items || []; } catch { products = []; }
  const q = lower(product).trim();
  const p = products.find(x => x && !x.archived && x.slug && (lower(x.slug) === q || lower(x.name) === q));
  if (!p) throw Object.assign(new Error(`There is no product "${oneLine(product, 80)}" in Settings.`), { code: 'not_found' });
  const r = oneLine(ref, 120);
  if (r && (!REF.test(r) || r.includes('..') || r.startsWith('-'))) throw new Error('A branch name: letters, numbers, dots, dashes, underscores and /.');
  const now = Date.now();
  const run = { id: `rc-${now.toString(36)}`, updatedAt: now, startedAt: now, product: p.name, slug: p.slug, ref: r || null, label: oneLine(label, 120) || null, flows: null, testsAt: null, testsSkipped: false, validateAt: null, decision: null };
  await changeChecks(deps.store, env => { env.items.push(run); env.items = env.items.sort((a, b) => b.startedAt - a.startedAt).slice(0, 60); });
  return run;
}

/** Change a release check: {flows: [ids]} confirms, {testsAt|testsSkipped}, {validateAt}, {decision: {choice, note}}, {cancel}. */
export async function updateRelease(deps, id, patch = {}) {
  return changeChecks(deps.store, env => {
    const run = env.items.find(x => x.id === id);
    if (!run) throw Object.assign(new Error('That release check is gone.'), { code: 'not_found' });
    if (patch.flows !== undefined) {
      if (!Array.isArray(patch.flows) || patch.flows.length > 100 || patch.flows.some(f => !/^FLOW-\d{1,4}$/.test(String(f)))) throw new Error('flows is a list of ids like FLOW-3.');
      run.flows = [...new Set(patch.flows.map(String))];
    }
    if (patch.tests === 'cover') run.testsAt = Date.now();
    if (patch.tests === 'skip') run.testsSkipped = true;
    if (patch.validate === true) { run.validateAt = Date.now(); run.decision = null; }
    if (patch.decision !== undefined) {
      const d = patch.decision || {};
      if (!CHOICES[d.choice]) throw new Error(`choice is one of ${Object.keys(CHOICES).join(', ')}.`);
      const note = oneLine(d.note, 1000);
      if ((d.choice === 'anyway' || d.choice === 'hand') && !note) throw new Error(d.choice === 'anyway' ? 'Say why you are shipping anyway. It is kept with the release.' : 'Say what you checked by hand. It is kept with the release.');
      run.decision = { choice: d.choice, note: note || null, at: Date.now() };
    }
    if (patch.cancel === true) run.cancelled = Date.now();
    run.updatedAt = Date.now();
    return { ...run };
  });
}

/** Hide one Needs your eyes item until what it is about changes (its key carries the result it saw). */
export async function markSeen(deps, key) {
  const k = oneLine(key, 300);
  if (!k) throw new Error('Send {"key": "..."}.');
  return changeChecks(deps.store, env => {
    env.meta.seen[k] = Date.now();
    const keys = Object.keys(env.meta.seen);
    if (keys.length > 300) for (const old of keys.sort((a, b) => env.meta.seen[a] - env.meta.seen[b]).slice(0, keys.length - 300)) delete env.meta.seen[old];
    return { ok: true };
  });
}

/** The "then" part of a flow's steps: what the page should show. */
export function expected(steps) {
  const m = /\bthen\b\s*(.+?)\.?\s*$/i.exec(String(steps || ''));
  return m ? m[1].trim() : null;
}

/** A release check with where it stands: its work folder's results, evidence, and each step done, now or next. */
export function runView(run, product, work) {
  const since = (run.validateAt || 0) - 120000;
  const folder = run.validateAt ? work.filter(w => w.kind === 'release' && w.mtime >= since && belongs(w, { name: run.product, repos: [] }))
    .sort((a, b) => b.mtime - a.mtime)[0] || null : null;
  const result = folder && folder.result && folder.result.at >= since ? folder.result : null;
  const flows = product ? product.flows : [];
  const chosen = run.flows ? flows.filter(f => run.flows.includes(f.id)) : flows;
  const untested = chosen.filter(f => f.status === 'untested');
  const evText = folder && folder.release && folder.release.evidence ? folder.release.evidence : '';
  const evLine = (id, key) => {
    const sec = new RegExp(`^##\\s+${id}\\b[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'm').exec(evText);
    const m = sec && new RegExp(`^-\\s*${key}:\\s*(.+)$`, 'mi').exec(sec[1]);
    return m ? m[1].trim().slice(0, 400) : null;
  };
  const per = chosen.map(f => {
    const r = result && result.flows.find(x => x.id === f.id);
    const err = r && r.status !== 'pass' ? (result.failures || []).find(x => x.title.toUpperCase().includes(`[${f.id}]`)) : null;
    return { id: f.id, name: f.name, steps: f.steps, expected: expected(f.steps), status: r ? r.status : result ? 'untested' : 'waiting', error: err ? err.error : null, test: err ? err.title : null,
      cause: result ? evLine(f.id, 'Likely cause') : null, check: result ? evLine(f.id, 'Check by hand') : null };
  });
  const releaseLine = folder && folder.release && folder.release.checks ? ((/^Release:\s*(.+)$/m.exec(folder.release.checks) || [])[1] || null) : null;
  const done = {
    scope: true,
    flows: !!run.flows,
    tests: !!run.flows && (!untested.length || !!run.testsAt || run.testsSkipped),
    run: !!result,
    evidence: !!result,
    decide: !!run.decision
  };
  const now = STEPS.map(s => s[0]).find(k => !done[k]) || null;
  const count = s => per.filter(f => f.status === s).length;
  return {
    ...run, folder: folder ? folder.folder : null, running: !!run.validateAt && !result,
    steps: STEPS.map(([key, name]) => ({ key, name, state: done[key] ? 'done' : key === now ? 'now' : 'next' })), now,
    untested: untested.map(f => f.id), flows: run.flows, results: per,
    counts: { total: per.length, pass: count('pass'), flaky: count('flaky'), fail: count('fail'), untested: count('untested') },
    release: releaseLine ? releaseLine.slice(0, 300) : null,
    evidence: folder && folder.release && folder.release.evidence ? folder.release.evidence : null
  };
}

/** Needs your eyes: only what the tests could not settle, newest result first, minus what was marked seen. */
export function needsOf(products, runs, seen = {}) {
  const out = [];
  for (const r of runs) {
    if (r.decision) continue;
    if (r.now === 'flows') out.push({ key: `confirm|${r.id}`, kind: 'confirm', slug: r.slug, product: r.product, run: r.id, title: `Confirm the flows for ${r.product}${r.ref ? ' at ' + r.ref : ''}`, detail: 'Pick which flows this release must pass. Tandem does the rest.' });
    else if (r.now === 'decide') out.push({ key: `decide|${r.id}|${r.validateAt}`, kind: 'decide', slug: r.slug, product: r.product, run: r.id, title: `Decide on ${r.product}${r.ref ? ' at ' + r.ref : ''}`, detail: r.counts.fail ? `${r.counts.fail} of ${r.counts.total} flows failed. The evidence is ready.` : r.counts.flaky ? `Every flow passed, ${r.counts.flaky} only on a retry.` : `All ${r.counts.total} flows passed.` });
  }
  for (const p of products) {
    for (const f of p.flows) {
      const bad = (f.prs || []).find(x => x.status === 'fail');
      if (f.status === 'fail') out.push({ key: `fail|${p.slug}|${f.id}|${f.from || ''}|${f.at || ''}`, kind: 'fail', slug: p.slug, product: p.name, flow: f.id, title: `${f.name} fails`, detail: ((f.error ? `${f.error.replace(/\.?\s*$/, '.')} ` : '') + (bad ? `Breaks in PR ${bad.pr}.` : '')).trim(), pr: bad ? bad.pr : null, folder: bad ? null : (f.from || null), link: bad ? ((p.prs || []).find(x => x.id === bad.pr) || {}).link || null : null });
      else if (f.status === 'flaky') out.push({ key: `flaky|${p.slug}|${f.id}|${f.at || ''}`, kind: 'flaky', slug: p.slug, product: p.name, flow: f.id, title: `${f.name} passed only on a retry`, detail: f.error || '', folder: f.from || null, steps: f.steps });
      for (const x of (f.prs || []).filter(x => x.status === 'untested')) {
        out.push({ key: `gap|${p.slug}|${x.pr}|${f.id}`, kind: 'gap', slug: p.slug, product: p.name, flow: f.id, pr: x.pr, title: `PR ${x.pr} touches ${f.name}, which has no test`, detail: x.touchedBy ? `Changed: ${x.touchedBy}.` : 'Tandem can write the test before it merges.' });
      }
    }
    if (!p.flows.length && (p.repos || []).length) out.push({ key: `noflows|${p.slug}`, kind: 'noflows', slug: p.slug, product: p.name, title: `${p.name} has no flows yet`, detail: 'Write down what you click through before a release, one sentence each.' });
  }
  const order = { decide: 0, confirm: 1, fail: 2, gap: 3, flaky: 4, noflows: 5 };
  const seenKeys = new Set(Object.keys(seen || {}));
  return out.filter(n => !seenKeys.has(n.key)).sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 40);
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
