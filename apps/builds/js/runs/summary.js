import { placeName } from '../../../../shared/sent.js';
/* Dispatch: what it publishes for other apps (Workshop docs/summaries.md), and what it reads from Builds.
   Pure, so Node tests drive it. main.js writes the cards when the state changes.

   Cards: `needs` (agents waiting for an answer and pull requests waiting for your review, for Home's inbox),
   `done-week` (runs that reached PR or finished in the last 7 days, for the weekly status) and, since Builds 6.2.0,
   `agents`: the software factory's queue for Tasks, one row per thing a build needs from you (answer the agent,
   approve the plan, publish, teach a gap), with `note` saying which and `route` where Builds opens it. */

const DAY = 864e5;

/** Dispatch's summary cards from the connector's state and the PR inbox. */
export function summaryCards({ items = [], prompts = [], prs = [], now = Date.now(), publish = {}, gaps = [] } = {}) {
  const needs = [];
  const asking = new Map();
  for (const p of prompts) if (p && p.folder) asking.set(p.folder, (asking.get(p.folder) || 0) + 1);
  for (const it of items) {
    if (!asking.has(it.folder)) continue;
    needs.push({ id: it.folder, title: it.id ? `#${it.id} ${it.title || ''}`.trim() : (it.title || it.folder), note: 'The agent is asking you something', route: it.id ? String(it.id) : it.folder, flag: 'urgent' });
  }
  const waiting = prs.filter(p => p && !p.waiting);
  if (waiting.length) needs.push({ id: 'prs', title: `${waiting.length} pull request${waiting.length === 1 ? '' : 's'} waiting for your review`, note: waiting.slice(0, 3).map(p => p.title).filter(Boolean).join(', ').slice(0, 200), route: 'reviews' });
  const week = now - 7 * DAY;
  const done = items.filter(it => it.kind === 'item' && (it.bucket === 'done' || (it.next && it.next.stage === 'ship')) && (it.modifiedMs || 0) >= week)
    .sort((a, b) => (b.modifiedMs || 0) - (a.modifiedMs || 0))
    .map(it => ({ id: it.folder, title: it.id ? `#${it.id} ${it.title || ''}`.trim() : (it.title || it.folder), note: it.bucket === 'done' ? 'Shipped' : 'PR ready', route: it.id ? String(it.id) : it.folder, due: new Date(it.modifiedMs).toISOString().slice(0, 10) }));
  const at = now;
  const agents = agentQueue({ items, asking, publish, gaps });
  return [
    { id: 'needs', kind: 'list', title: `Needs you in ${placeName('builds')}`, updatedAt: at, rows: needs.slice(0, 20), count: needs.length },
    { id: 'done-week', kind: 'list', title: 'Shipped with Tandem this week', updatedAt: at, rows: done.slice(0, 20), count: done.length },
    { id: 'agents', kind: 'list', title: 'What your builds need from you', updatedAt: at, rows: agents.slice(0, 50), count: agents.length }
  ];
}

/* Builds 8.4.0: one "needs you" list for every place that counts it (Needs you, Tasks' Agents card, the Agents tab
   badge and the dock): the Ledger's Needs you runs, Ship check's Needs your eyes, and gaps a build waits on. */
const NEED_WORD = { decide: 'Your decision', confirm: 'Confirm the flows', fail: 'Failing flow', gap: 'Touched with no test', flaky: 'Flaky flow' };
const URGENT_ACTIONS = new Set(['Answer', 'See why it stopped', 'Fix the failing flow', 'Not tested: check it']);
/** mine: the Ledger's Needs you cards (floor.js rowsData, group mine); shipNeeds: GET /api/ship `needs`; teach: the
 *  queue's teach rows (agentQueue). Returns [{id, title, note, route, flag}]. */
export function needsYouRows({ mine = [], shipNeeds = [], teach = [] } = {}) {
  const rows = [];
  const seen = new Set();
  const add = r => { if (!r.id || seen.has(r.id)) return; seen.add(r.id); rows.push(r); };
  for (const c of mine) {
    if (!c || !c.title) continue;
    const it = c.it;
    const id = c.reviews ? 'prs' : c.folder || (c.board ? String(c.board) : c.session ? 'session:' + c.session : '');
    const route = c.reviews ? 'reviews' : it ? (it.id ? String(it.id) : it.folder) : c.board ? 'item/' + c.board : '';
    const note = c.action || 'Open';
    add({ id, title: (c.id ? `#${c.id} ${c.title}` : String(c.title)).slice(0, 200), note, route, ...(URGENT_ACTIONS.has(note) ? { flag: 'urgent' } : {}) });
  }
  for (const n of shipNeeds) {
    if (!n || n.kind === 'noflows' || !NEED_WORD[n.kind]) continue;
    add({ id: ('ship:' + n.key).slice(0, 200), title: String(n.title || '').slice(0, 200), note: `${NEED_WORD[n.kind]} · ${n.product || ''}`.replace(/ · $/, ''), route: n.run ? 'ship/' + n.run : 'ship', ...(n.kind === 'fail' || n.kind === 'decide' ? { flag: 'urgent' } : {}) });
  }
  for (const t of teach) if (t && t.route === 'teach') add({ ...t });
  return rows;
}

/** The factory's queue (Builds 6.2.0): answer, approve the plan, publish, teach. Asking first, then gates, then ready. */
export function agentQueue({ items = [], asking = new Map(), publish = {}, gaps = [] } = {}) {
  const name = it => (it.id ? `#${it.id} ${it.title || ''}`.trim() : (it.title || it.folder));
  const route = it => (it.id ? String(it.id) : it.folder);
  const rows = [];
  for (const it of items) {
    if (!it || it.kind !== 'item' || it.paused) continue;
    const n = it.next || {};
    if (asking.has(it.folder)) rows.push({ id: it.folder, title: name(it), note: 'Answer Tandem', route: route(it), flag: 'urgent', kind: 'answer' });
    else if (n.needsYou && n.command && /^\/approve\b/.test(n.command)) rows.push({ id: it.folder, title: name(it), note: 'Approve the plan', route: route(it), kind: 'approve' });
    else if (publish[it.folder] && publish[it.folder].ready && !publish[it.folder].published) rows.push({ id: it.folder, title: name(it), note: 'Ready to publish', route: route(it), kind: 'publish' });
    else {
      // After Publish (connector 1.28.0): a fix Tandem made, waiting for your push, and teammates asking for changes.
      const w = afterOf(publish[it.folder]);
      if (w.fixReady) rows.push({ id: it.folder, title: name(it), note: 'Push fix: Tandem fixed the failing CI', route: route(it), kind: 'fix', flag: 'urgent' });
      else if (w.changes) rows.push({ id: it.folder, title: name(it), note: `Comments on your PR: ${w.comments}`, route: route(it), kind: 'comments' });
      else if (w.needsYou) rows.push({ id: it.folder, title: name(it), note: w.needsYou, route: route(it), kind: 'comments' });
    }
  }
  for (const g of gaps) {
    if (!g || g.sent) continue;
    rows.push({ id: `gap:${g.id}`, title: String(g.question || '').slice(0, 200), note: g.assumed ? 'Teach Tandem' : 'Teach Tandem: a build waits on this', route: 'teach', kind: 'teach', ...(g.assumed ? {} : { flag: 'urgent' }) });
  }
  const order = { answer: 0, fix: 1, teach: 2, approve: 3, publish: 4, comments: 5 };
  return rows.sort((a, b) => (b.flag === 'urgent') - (a.flag === 'urgent') || order[a.kind] - order[b.kind]).map(({ kind, ...r }) => r);
}

/** What a published item's PR needs from you (connector 1.28.0 `published.repos[].watch`). */
export function afterOf(p) {
  const out = { fixReady: false, changes: false, comments: 0, needsYou: null };
  const rec = p && p.published;
  if (!rec || rec.merged) return out;
  for (const r of rec.repos || []) {
    const w = r.watch || {};
    if (w.fix && w.fix.state === 'ready') out.fixReady = true;
    if (w.review === 'changes' && w.comments) out.changes = true;
    out.comments += w.comments || 0;
    if (w.fix && (w.fix.state === 'needs-you' || w.fix.state === 'gave-up')) out.needsYou = `CI needs you: ${w.fix.text || 'Tandem could not fix it'}`.slice(0, 200);
  }
  return out;
}

/**
 * Builds' summary as a Map of ADO id or run folder -> {route, note, title, merged}: where a run's request came from,
 * and whether Builds saw everything for it merge. Reads the `runs` card (ADO ids and run folders, Builds 1.7.0) and
 * the older `ado` card (ADO ids only), so either Builds works.
 */
export function buildsLinks(env) {
  const out = new Map();
  if (!env || env.schema !== 'builds.summary' || env.version !== 1 || !Array.isArray(env.items)) return out;
  const str = (v) => (typeof v === 'string' ? v : '');
  const card = (id) => env.items.find(x => x && x.id === id && x.kind === 'list' && Array.isArray(x.rows));
  const ado = card('ado');
  for (const r of (ado && ado.rows) || []) if (r && /^\d+$/.test(String(r.id))) out.set(String(r.id), { route: str(r.route), note: str(r.note), title: str(r.title), merged: false });
  const runs = card('runs');
  for (const r of (runs && runs.rows) || []) {
    if (!r || typeof r.id !== 'string' || !r.id) continue;
    const v = { route: str(r.route), note: str(r.note), title: str(r.title), merged: r.flag === 'done' };
    out.set(r.id, v);
    if (str(r.folder)) out.set(r.folder, v);
  }
  return out;
}
