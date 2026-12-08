/* Agents: the eng-agents live dashboard as a Workshop app. Everything goes through the SDK:
   - data: the opencode connector's `state` action, fetched again after its small events
     (model, live, autopilot, agent.waiting, agent.done) and its status changes;
   - buttons: the connector's actions. Write actions send confirm: true, only from the click that
     says what will happen (docs/sdk.md, Connectors);
   - shell: routes (#/agents/<id> focuses an item), the rail badge (open prompts), toasts and
     notifications. The theme comes from shared/theme.js and the SDK, with no messages of our own.
   view.js builds the HTML; this file paints it and handles input. */
import { loadPlaces, placeName, sentToast } from '../../../../shared/sent.js';
import { watchAdo } from '../../../../shared/ado.js';
import { getWs, setBadge, setCards, setTab as buildsTab, splitRoute, routeBoard, onTabRequest, setRunRenderer, runsPainted, onOpenRunPage, onPanelRun, boardCommand, onNudges, onPickable, pickable, onBoardFeed, onBoardDrawer, setBoardDrawer } from '../board.js';
import { mountBar } from '../../../../shared/standalone-bar.js';
import { S } from './state.js';
import { render, prompts, itemSession, itemForFolder, itemKey, isBusy, dayKey, fileDirty, fileDraft, fileDraftKey, fileLock, guideDefaults, GUIDE_STEPS, cfgBuild, startRequest, repoUrlCheck, repoCategoryCheck, NEW_CATEGORY } from './view.js';
import { INBOX, projectById, projectArgs, startProject } from './projects.js';
import { TAB_IDS, OLD_TABS, inboxCount, sessionAsksHtml, wantedFiles, walkList, runCardHtml } from './pages.js';
import { dropStart, guessKind, KINDS, kindOfAdoType, adoIdOf } from './lanes.js';
import { FLOW_IDS, addOpenQuestion, sendBackCommand, gateFile, setFlowsAdo } from './flows.js';
import { closedLine, closedWith, looksLikeLog, prefillFor, safeDecode } from './start-prefill.js';
import { reviewUrlCheck, reviewAllList, prArg } from './pr-reviews.js';
import { createCaptureStore } from '../../../../shared/capture-box.js';
import { buildsLinks, summaryCards, needsYouRows, agentQueue } from './summary.js';
import { sendWork, workOffer } from './builds-handoff.js';
import { noticedList, observationTask, startArgsOf } from './noticed.js';
import { publishItems, readyClean, hasDrafts, publishOf, mergeLabel, untestedReasons } from './factory.js';
import { staleOf, recheckFailed } from './recheck.js';
import * as My from './mylist.js';
import { confirmOutside } from '../../../../shared/outside.js';
import { useApps } from '../../../../shared/capture.js';
import { loadView, saveView, pruneView, SIDE_MIN, SIDE_MAX } from './local.js';
import { pickLive } from './live.js';
import { notebookRoute } from './doc.js';
import { digestCard, digestHtml } from './digest.js';
import { createHolder, heldFor, lastEndedFocusSpan, watchFocus, dateStr, toMin } from '../../../../shared/focus.js';
import { readCards } from '../../../../shared/summary.js';
import * as Products from '../../../../shared/products.js';
import * as Docs from './docs.js';
import { lanesData, laneOf } from './lanes.js';
import { rowsData, floorData, flowSummary, whereMap } from './floor.js';
import { markMoves, timelineData } from './ledger.js';
import { flowsFailing } from './validation.js';
import { markStep, hideWalk } from './walkthrough.js';
import * as TaskRuns from './task-runs.js';
import { previewFile } from './pages.js';
import { flowFromSentence } from '../../../../shared/acceptance-flows.js';
import { runSummary } from './ship.js';

const OC = 'opencode';
const app = document.getElementById('app');
const ws = await getWs();
// Azure DevOps on or off (shared/ado.js): flows say it only while it is on, and every ADO control hides while off.
watchAdo(ws, on => { setFlowsAdo(on); try { render(); } catch { /* first paint comes later */ } });
// Your products from Settings (Builds 6.6.0's Onboard a product picker; 6.17.0 also each card's product note).
S.products = [];
function readProducts() {
  ws.data.get(Products.COLLECTION, { app: Products.APP }).then(env => { S.products = Products.list(env); schedule(); publishSummary(); }, () => { S.products = []; });
}
readProducts();
try { ws.data.subscribe(Products.COLLECTION, readProducts, { app: Products.APP }); } catch { /* no data backend */ }
// Builds 6.17.0 (docs.js): Notes' plan docs and product notes, and the docs Builds linked to cards itself.
S.docs = { notesDocs: Docs.readNotes(null), env: null, links: new Map() };
function readFolioDocs() {
  ws.data.get('summary', { app: 'notes' }).then(env => { S.docs.notesDocs = Docs.readNotes(env); schedule(); }, () => { S.docs.notesDocs = Docs.readNotes(null); });
}
function readDocLinks() {
  ws.data.get(Docs.COLLECTION).then(env => { if (!Docs.readable(env)) return; S.docs.env = env; S.docs.links = Docs.linksOf(env); schedule(); publishSummary(); }, () => {});
}
readFolioDocs(); readDocLinks();
try { ws.data.subscribe('summary', readFolioDocs, { app: 'notes' }); } catch { /* no data backend */ }
try { ws.data.subscribe(Docs.COLLECTION, readDocLinks); } catch { /* no data backend */ }
// My list (Builds 9.4.0): Tasks' open to-dos, read from its summary (mylist.js).
function readMyList() {
  ws.data.get('summary', { app: 'tasks' }).then(env => {
    S.myList = My.myListOf(env);
    // Added here and now published by Tasks, or ticked here and now gone from it: the stand-ins can go.
    if (S.myList) {
      const titles = new Set(S.myList.rows.map(r => r.title.toLowerCase()));
      ui().myAdded = (ui().myAdded || []).filter(a => !titles.has(a.title.toLowerCase()) && Date.now() - a.at < 120000);
      const ids = new Set(S.myList.rows.map(r => r.id));
      for (const k of Object.keys(ui().myTicked || {})) if (!ids.has(k)) delete ui().myTicked[k];
    }
    schedule();
  }, () => {});
}
readMyList();
try { ws.data.subscribe('summary', readMyList, { app: 'tasks' }); } catch { /* no data backend */ }
function myAdd(el) {
  const offer = My.addOffer(el.value);
  if (!offer) return;
  ui().myAdded = [...(ui().myAdded || []), { title: offer.payload.title, at: Date.now() }];
  ui().drafts['my:add'] = '';
  paint();
  sendWork(ws, offer).catch(e => { toast('Could not add it: ' + errText(e)); ui().myAdded = (ui().myAdded || []).filter(a => a.title !== offer.payload.title); schedule(); });
}
function myDone(id) {
  const row = ((S.myList && S.myList.rows) || []).find(r => r.id === id);
  const offer = My.doneOffer(id, row ? row.title : id);
  if (!offer) return;
  ui().myTicked = Object.assign({}, ui().myTicked, { [id]: true });
  paint();
  sendWork(ws, offer).catch(e => { toast('Could not tick it off: ' + errText(e)); delete ui().myTicked[id]; schedule(); });
}
async function mySend(id) {
  const row = ((S.myList && S.myList.rows) || []).find(r => r.id === id);
  if (!row || ui().busy['my:' + id]) return;
  if (!S.connector || S.connector.state !== 'ready') { toast('opencode is not connected yet. Try again once it is.'); return; }
  ui().busy['my:' + id] = true; paint();
  try {
    const r = dropStart(row.title, guessKind(row.title), { project: startProject() });
    if (r.error) throw new Error(r.error);
    const drafts = {};
    for (const [k, v] of Object.entries(r.drafts)) drafts['start:' + k] = v;
    const out = await startCore(r.st, drafts);
    if (out && !out.board) await linkTaskRun(id, row.title, out.res);
    toast(`Sent "${row.title.slice(0, 60)}" to the agents. It is on the Ledger.`);
  } catch (e) { toast('Could not send it: ' + errText(e)); }
  finally { delete ui().busy['my:' + id]; schedule(); }
}

/** Link (or unlink) a doc to a card, in Builds' own doc-links collection. */
async function setDocLink(folder, path, on) {
  let after = Docs.withLink(S.docs.env || Docs.blank(), folder, path, on);
  if (!after) return false;
  const before = S.docs.env || Docs.blank();
  ws.data.stamp(before, after);
  let res;
  try { res = await ws.data.put(Docs.COLLECTION, after); }
  catch (e) {
    if (e.code !== 'conflict' || !e.current) throw e;
    after = ws.data.merge(after, e.current);
    res = await ws.data.put(Docs.COLLECTION, after);
  }
  S.docs.env = { ...after, rev: res && res.rev != null ? res.rev : after.rev };
  S.docs.links = Docs.linksOf(S.docs.env);
  publishSummary();
  return true;
}
/* Runs started from a task in Tasks (Builds 6.23.0, task-runs.js): the links, and where each run is for Tasks. */
S.taskRuns = { env: null, links: [] };
function readTaskRuns() {
  ws.data.get(TaskRuns.COLLECTION).then(env => { if (!TaskRuns.readable(env)) return; S.taskRuns = { env, links: TaskRuns.linksOf(env) }; publishSummary(); }, () => {});
}
readTaskRuns();
try { ws.data.subscribe(TaskRuns.COLLECTION, readTaskRuns); } catch { /* no data backend */ }
async function linkTaskRun(task, part, res, { claim = '', send = '' } = {}) {
  let after = TaskRuns.withRun(S.taskRuns.env || TaskRuns.blank(), { task, part, res, claim, send });
  if (!after) return;
  const before = S.taskRuns.env || TaskRuns.blank();
  ws.data.stamp(before, after);
  let out;
  try { out = await ws.data.put(TaskRuns.COLLECTION, after); }
  catch (e) {
    if (e.code !== 'conflict' || !e.current) throw e;
    after = ws.data.merge(after, e.current);
    out = await ws.data.put(TaskRuns.COLLECTION, after);
  }
  S.taskRuns = { env: { ...after, rev: out && out.rev != null ? out.rev : after.rev }, links: TaskRuns.linksOf(after) };
  publishSummary();
}
/* Builds 8.6.0: sends from Tasks that start without opening Builds (Tasks 13.4.0: Card sort's G, Quick add's Ctrl+Enter).
   Tasks offers each as an accepted `agent-run` handoff (docs/handoffs.md); this window (Builds loads in the background)
   claims each new one in task-runs (its handled record), starts it as the drop box would (its kind guessed), and links
   the run to the task, so the task's row shows it moving. The G or Ctrl+Enter in Tasks was the person's approval. */
const SENDS = { collection: 'handoffs', app: 'tasks' };
const sendsOf = env => !env || env.schema !== 'tasks.handoffs' || env.version !== 1 || !Array.isArray(env.items) ? []
  : env.items.filter(o => o && o.to === 'builds' && o.accepted === true && o.payload && o.payload.kind === 'agent-run' && o.source && o.source.app === 'tasks')
    .map(o => ({ id: o.id, task: o.payload.task, text: typeof o.payload.text === 'string' ? o.payload.text : o.text, part: o.payload.part || '', at: Date.parse(o.createdAt) || 0 }));
let sendsBusy = false;
function readSends() {
  if (ws.backend !== 'agent' || sendsBusy) return;
  ws.data.get(SENDS.collection, { app: SENDS.app }).then(startSends, () => {});
}
async function claimSend(send) {
  for (let i = 0; i < 3; i++) {
    const cur = await ws.data.get(TaskRuns.COLLECTION).catch(() => null);
    if (cur && !TaskRuns.readable(cur)) return false;
    if (TaskRuns.claimed(cur, send.id)) { if (cur) S.taskRuns = { env: cur, links: TaskRuns.linksOf(cur) }; return false; }
    const before = cur || TaskRuns.blank();
    const after = TaskRuns.withClaim(before, send);
    ws.data.stamp(before, after);
    try {
      const out = await ws.data.put(TaskRuns.COLLECTION, after);
      S.taskRuns = { env: { ...after, rev: out && out.rev != null ? out.rev : after.rev }, links: TaskRuns.linksOf(after) };
      publishSummary();
      return true;
    } catch (e) { if (!e || e.code !== 'conflict') return false; }
  }
  return false;
}
async function startSends(env) {
  if (sendsBusy) return;
  const todo = sendsOf(env).map(x => TaskRuns.cleanSend(x)).filter(x => x && !TaskRuns.claimed(S.taskRuns.env, x.id));
  if (!todo.length) return;
  // Not ready yet: try again shortly while it is starting; stopped or off, the sends wait for the next read.
  if (!S.connector || S.connector.state !== 'ready') { if (!S.connector || S.connector.state === 'starting') setTimeout(readSends, 2000); return; }
  sendsBusy = true;
  try {
    for (const send of todo.slice(0, 10)) {
      if (!(await claimSend(send))) continue;
      try {
        const r = dropStart(send.text, guessKind(send.text), { project: startProject() });
        if (r.error) throw new Error(r.error);
        const drafts = {};
        for (const [k, v] of Object.entries(r.drafts)) drafts['start:' + k] = v;
        const out = await startCore(r.st, drafts);
        if (out && !out.board) await linkTaskRun(send.task, send.part || send.text, out.res, { claim: 'send:' + send.id, send: send.id });
      } catch (e) {
        const before = S.taskRuns.env || TaskRuns.blank();
        const after = TaskRuns.withSendError(before, send.id, errText(e));
        ws.data.stamp(before, after);
        try { await ws.data.put(TaskRuns.COLLECTION, after); S.taskRuns = { env: after, links: TaskRuns.linksOf(after) }; publishSummary(); } catch { /* the next read retries nothing: it stays claimed */ }
      }
    }
  } finally { sendsBusy = false; fetchSoon(); schedule(); }
}
readSends();
try { ws.data.subscribe(SENDS.collection, readSends, { app: SENDS.app }); } catch { /* no data backend */ }
setInterval(readSends, 20000);
/** The summary's `tasks` card: where each run started from a task is, with the document to preview. */
function tasksCard() {
  const links = S.taskRuns.links;
  if (!links.length) return null;
  const saved = S.view && S.view.project;
  if (S.view) S.view.project = 'all';
  let where = new Map();
  try {
    // Builds 8.4.0: a run that failed one of its product's acceptance flows says so on the task (red), not "Ship".
    for (const [k, w] of whereMap(floorData(lanesData('all')))) where.set(k, Object.assign(w.it && flowsFailing(w.it) ? { station: 'Flow failing', state: 'stuck', file: previewFile(w.it) || '' } : w.it && laneOf(w.it) === 'ready' && untestedReasons(w.it).length ? { station: 'Not tested', state: 'gate', file: previewFile(w.it) || '' } : { station: w.station, state: w.state, file: w.it ? previewFile(w.it) || '' : '' }, runDetail(w.it, k)));
  } catch { where = new Map(); } finally { if (S.view) S.view.project = saved; }
  const items = (S.D && S.D.items) || [];
  const done = new Set(items.filter(it => laneOf(it) === 'done').map(it => it.folder));
  const rows = TaskRuns.taskRows(links, { where, done, sessions: (S.L && S.L.sessions) || {}, items });
  return { id: 'tasks', kind: 'list', title: 'Runs started from your tasks', rows, count: rows.length };
}
/** Builds 8.7.0: what a task's run panel shows (Tasks 13.6.0): the run's steps as the Ledger draws them, what the
 *  current step does, its opencode session (Tasks reads "Right now" from it), whether it works now, when it last
 *  changed, and the commands behind Pause and Resume. */
function runDetail(it, key) {
  if (!it) return String(key || '').startsWith('session:') ? { session: key.slice(8), busy: true } : {};
  let steps = [];
  try { steps = timelineData(it); } catch { steps = []; }
  const now = steps.find(s => s.st !== 'done' && s.st !== 'next');
  const ses = itemSession(it);
  const busy = isBusy(ses);
  const out = { steps: steps.slice(0, 12).map(s => ({ n: String(s.name).slice(0, 24), st: s.st })), what: now ? String(now.what || '').slice(0, 160) : '', busy, since: it.modifiedMs || 0 };
  if (ses && ses.id) out.session = ses.id;
  if (it.kind === 'item' && it.id && !busy) out[it.paused ? 'resume' : 'pause'] = (it.paused ? '/resume ' : '/pause ') + it.id;
  return out;
}
/** Builds 8.4.0: everything that needs you, one list (summary.js needsYouRows): the Ledger's Needs you runs across
 *  projects, Ship check's Needs your eyes, and gaps a build waits on. Needs you, Tasks, the badge and the dock count it. */
function needsNow() {
  const saved = S.view && S.view.project;
  if (S.view) S.view.project = 'all';
  let mine = [];
  try { mine = ((rowsData(lanesData('all')).find(g => g.id === 'mine') || {}).rows || []).map(r => r.c); } catch { mine = []; } finally { if (S.view) S.view.project = saved; }
  const teach = agentQueue({ gaps: (S.D && S.D.gaps && S.D.gaps.open) || [] });
  return needsYouRows({ mine, shipNeeds: (S.ship && S.ship.data && S.ship.data.needs) || [], teach });
}
/** The items card's entries: every Tandem item with where it is on the floor, across projects (not the filter). */
function itemEntries() {
  const saved = S.view && S.view.project;
  if (S.view) S.view.project = 'all';
  let rows = [];
  try { rows = rowsData(lanesData('all')); } catch { rows = []; } finally { if (S.view) S.view.project = saved; }
  const out = [];
  const seen = new Set();
  for (const g of rows) for (const r of g.rows) if (r.c && r.c.it) { seen.add(r.c.it.folder); out.push({ it: r.c.it, where: r.where || r.c.status, mine: !!r.c.mine, action: r.c.action || '' }); }
  for (const it of ((S.D && S.D.items) || [])) if (it && it.kind === 'item' && !seen.has(it.folder) && laneOf(it) === 'done') out.push({ it, done: true });
  return out;
}
S.mode = ws.mode;
// Builds opens on Lanes (Builds 5.0.0): the drop box and the four lanes; a route can open another tab.
S.ui.tab = 'lanes';
S.embedded = ws.embedded;
S.canNotify = typeof window.Notification === 'function';
// Focus hours: set up below (see focus hours and the afternoon digest), declared here so nothing reads them early.
let holder = null;
let digestBase = { span: null, held: [], spanMs: null };
document.documentElement.classList.toggle('embed', ws.embedded);
// On its own page: the same top bar as the other tools (crumbs and the light/dark toggle).
if (!ws.embedded) mountBar('Builds');

/* Chat and the hub are their own app since Builds 4.8.0 (apps/chat): Builds opens it for chat and hub routes. Save as
   note still sends a note to Notes from here, through Builds' handoffs. */
// Capture targets and places follow the apps on this site (their manifests, ws.apps.list()), without holding up the page.
loadPlaces(ws);
ws.apps.list().then(list => { useApps(list); S.hasNotes = list.some(a => a.id === 'notes'); schedule(); }).catch(() => {});
const notesOut = createCaptureStore(ws, { sender: 'builds' });
async function noteOf(title, answer) {
  const t = String(title).slice(0, 120);
  const p = { kind: 'note', to: 'notes', text: `${title}\n\n${answer || ''}`.trim().slice(0, 2000), title: t, payload: { kind: 'note', title: t } };
  try { await notesOut.send([p]); sentToast(ws, { app: 'notes', text: 'Saved to Notes, in inbox/.' }); } catch (e) { ws.toast("Couldn't save that.", { kind: 'error' }); }
}
const openChat = path => ws.open(path ? { app: 'chat', path } : { app: 'chat' });

/* ---------- the setup guide (view.js guideHtml), shown while this page can't reach Workshop ----------
   Progress, the port and the computer type are kept per browser. Pairing works like the shell's Connect
   (docs/run-modes.md, Pairing): the agent's /pair window posts {url, token} back, stored as workshop.agent. */
const PAIR_KEY = 'workshop.agent', GUIDE_KEY = 'builds.runs.setup';
const readJson = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
const paired = readJson(PAIR_KEY);
const savedGuide = readJson(GUIDE_KEY);
S.origin = location.origin;
// The project filter: this browser only (local.js). Reading localStorage can throw (blocked site data).
const store = (() => { try { return window.localStorage; } catch (e) { return null; } })();
const memStore = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
S.view = loadView(store || memStore);
const saveViewNow = () => saveView(store || memStore, S.view);
S.agentUrl = ws.mode === 'hosted' && paired && paired.url ? paired.url : null;
S.wasPaired = ws.mode === 'browser' && !!(paired && paired.url);
S.setup = Object.assign(guideDefaults(), savedGuide || {}, { check: null, pair: null });
// Progress saved by the older four-step guide does not carry over.
if (S.setup.open && S.setup.open !== 'none' && !GUIDE_STEPS.includes(S.setup.open)) S.setup.open = null;
S.setup.done = Object.fromEntries(Object.entries(S.setup.done || {}).filter(([k]) => GUIDE_STEPS.includes(k)));
if (!savedGuide && !/Win/i.test(navigator.platform || navigator.userAgent || '')) S.setup.os = 'mac';
if (S.wasPaired) { try { S.setup.port = +new URL(paired.url).port || S.setup.port; } catch (e) { /* keep the saved port */ } }
function saveGuide() {
  const { done, open, port, os } = S.setup;
  try { localStorage.setItem(GUIDE_KEY, JSON.stringify({ done, open, port, os })); } catch (e) { /* private mode: this visit only */ }
}
const nextStep = () => GUIDE_STEPS.find(k => !S.setup.done[k]) || 'connect';
function stepDone(k) { S.setup.done[k] = true; S.setup.open = nextStep(); saveGuide(); }

// Is Workshop answering on this port? A no-cors request succeeds whenever the agent is up, before this
// site is allowed (a CORS request would fail either way until then).
// silent: the background check while the install step is open, which only speaks up when it finds Workshop.
async function checkWorkshop(silent) {
  const port = S.setup.port;
  if (!silent) { S.setup.check = { ok: null, text: `Looking for Workshop on port ${port}.` }; paint(); }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    await fetch(`http://127.0.0.1:${port}/api/health`, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal, targetAddressSpace: 'loopback' });
    S.setup.check = { ok: true, text: `Found Workshop on port ${port}.` };
    stepDone('install');
  } catch (e) {
    if (silent) return;
    S.setup.check = { ok: false, text: `Workshop is not answering on port ${port}. If the installer is still running, wait for Done. If your browser asked about local network access, allow it, then check again.` };
  } finally { clearTimeout(timer); }
  paint();
}
// While the install step is open, look for Workshop every few seconds so the step ticks itself off.
let polling = false;
setInterval(async () => {
  if (polling || S.mode !== 'browser' || document.hidden || S.setup.done.install || (S.setup.open && S.setup.open !== 'install')) return;
  polling = true;
  try { await checkWorkshop(true); } finally { polling = false; }
}, 4000);

let pairWin = null;
function startPairing() {
  const base = `http://127.0.0.1:${S.setup.port}`;
  pairWin = window.open(`${base}/pair?origin=${encodeURIComponent(location.origin)}`, 'workshop-pair', 'popup,width=520,height=420');
  S.setup.pair = pairWin
    ? { ok: null, text: 'Waiting for you to allow this site in the Workshop window.' }
    : { ok: false, text: 'Your browser blocked the window. Allow pop-ups for this site and try again.' };
  paint();
}
window.addEventListener('message', e => {
  const m = e.data;
  if (!pairWin || e.source !== pairWin || !m || m.type !== 'workshop-pair' || m.api !== 1) return;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(e.origin) || m.url !== e.origin || typeof m.token !== 'string' || !m.token) return;
  try { localStorage.setItem(PAIR_KEY, JSON.stringify({ url: m.url, token: m.token })); }
  catch (err) { S.setup.pair = { ok: false, text: 'This browser would not save the connection.' }; paint(); return; }
  pairWin = null;
  stepDone('connect');
  (ws.embedded ? window.top : window).location.reload();
});

const errText = e => (e && e.message) || 'Something went wrong.';
const toast = (text, bad) => ws.toast(text, { kind: bad ? 'error' : 'info' });
// Write actions: the click that called this is the approval.
const write = (action, args) => ws.connectors.call(OC, action, args, { confirm: true });
const read = (action, args) => ws.connectors.call(OC, action, args);

/* ---------- Ship check (ship.js): each product's Acceptance flows and what Tandem last proved ---------- */
let shipTimer = null;
async function loadShip() {
  if (!ws.ship) { S.ship = { state: 'off' }; schedule(); return; }
  S.ship = { ...(S.ship || {}), state: S.ship && S.ship.data ? 'ready' : 'loading' };
  try { S.ship = { state: 'ready', data: await ws.ship.get() }; }
  catch (e) { S.ship = { ...(S.ship || {}), state: e && e.code === 'unavailable' ? 'off' : 'error', error: errText(e) }; }
  schedule();
  clearTimeout(shipTimer);
  // Results land as builds and reviews finish: look again each minute (Builds 8.4.0: on every tab, since the Ledger's
  // Validate step, Needs you and the dock read it too). A release check that is running is looked at every 15 seconds.
  const running = S.ship && S.ship.data && (S.ship.data.runs || []).some(r => r.running);
  if (S.ship.state !== 'off') shipTimer = setTimeout(loadShip, running && ui().tab === 'ship' ? 15000 : 60000);
  publishSummary();
}
function shipRunById(id) { return ((S.ship && S.ship.data && S.ship.data.runs) || []).find(r => r.id === id) || null; }
function shipRunAct(id, patch, done, busyKey) {
  act(() => ws.ship.updateRun(id, patch), () => { if (done) done(); loadShip(); }, busyKey || 'ship-save');
}
function shipProduct(slug) { return ((S.ship && S.ship.data && S.ship.data.products) || []).find(p => p.slug === slug) || null; }
function saveShipFlows(slug, flows, done) {
  act(() => ws.ship.saveFlows(slug, flows.map(f => ({ id: f.id, name: f.name, steps: f.steps, pages: f.pages || [] }))), () => { if (done) done(); loadShip(); }, 'ship-save');
}
function addShipFlow(slug) {
  const key = 'ship:add:' + slug;
  const p = shipProduct(slug);
  const f = p && flowFromSentence(ui().drafts[key] || '', p.flows);
  if (!f) return;
  saveShipFlows(slug, [...p.flows, f], () => { ui().drafts[key] = ''; toast(`Added ${f.id}: ${f.name}. Write the missing tests when you are ready.`); });
}

/* ---------- what Dispatch tells other apps (docs/summaries.md), and the Builds request behind each run ---------- */
let summaryKey = '', summaryTimer = null;
function publishSummary() {
  clearTimeout(summaryTimer);
  summaryTimer = setTimeout(async () => {
    const cards = summaryCards({ items: (S.D && S.D.items) || [], prompts: prompts(), prs: S.inbox.items || [], now: Date.now(), publish: (S.D && S.D.publish) || {}, gaps: (S.D && S.D.gaps && S.D.gaps.open) || [] });
    // Builds 8.4.0: Needs you (the `needs` card) and Tasks' Agents card (`agents`) list the same things, the ones the
    // Ledger and Ship check say need you, so every count agrees. The PR reviews row stays when the Ledger has none.
    if (S.D && S.mode !== 'browser') {
      const rows = needsNow();
      for (const c of cards) {
        if (c.id === 'needs') { const prs = (c.rows || []).find(r => r.id === 'prs'); c.rows = (prs && !rows.some(r => r.id === 'prs') ? [...rows, prs] : rows).slice(0, 20); c.count = rows.length + (prs && !rows.some(r => r.id === 'prs') ? 1 : 0); }
        if (c.id === 'agents') { c.rows = rows.slice(0, 50); c.count = rows.length; }
      }
    }
    const held = holder && holder.card();
    if (held) cards.push(Object.assign({ updatedAt: Date.now() }, held));
    const tc = tasksCard();
    if (tc) cards.push(Object.assign({ updatedAt: Date.now() }, tc));
    // Builds 6.17.0: every item with where it is, its product, epic and the docs Builds linked, for Notes.
    if (S.D && S.D.items) {
      const items = S.D.items;
      cards.push(Docs.itemsCard(itemEntries(), { links: S.docs.links, docsOf: it => Docs.docsFor(it, { notesDocs: S.docs.notesDocs, links: S.docs.links, products: S.products, items }) }));
    }
    const key = JSON.stringify(cards.map(c => ({ ...c, updatedAt: 0 })));
    if (key === summaryKey) return;
    // Builds writes one summary for both halves (board.js mergeCards).
    setCards('runs', cards);
    summaryKey = key;
  }, 500);
}
async function loadSlate() {
  try { S.builds = buildsLinks(await ws.data.get('summary', { app: 'builds' })); schedule(); } catch (e) { /* no Builds here */ }
}
loadSlate();
if (ws.mode !== 'browser') loadShip();
try { ws.data.subscribe('summary', loadSlate, { app: 'builds' }); } catch (e) { /* no data backend */ }

/* ---------- PRs waiting on you: the tracker connectors' sync.prs (read-only) ----------
   ADO and GitHub, whichever are on and ready, merged into one list (each item carries its system).
   Checked once when Dispatch connects, when the PR reviews page opens (if older than five minutes),
   and from Check again. With neither connector on, the page says how to turn one on. */
const TRACKERS = ['ado', 'github'];
const TRACKER_NAMES = { ado: 'Azure DevOps', github: 'GitHub' };
const INBOX_FRESH_MS = 5 * 60e3;
async function loadInbox(force) {
  if (ws.backend !== 'agent' || S.inbox.state === 'loading') return;
  if (!force && S.inbox.at && Date.now() - S.inbox.at < INBOX_FRESH_MS) return;
  let list = [];
  try { list = (await ws.connectors.list()).filter(x => TRACKERS.includes(x.id) && x.status && x.status.state === 'ready'); } catch (e) { /* the agent is not reachable: try again later */ return; }
  if (!list.length) { S.inbox = { state: 'off', items: [], notes: [], error: null, at: Date.now() }; schedule(); return; }
  S.inbox = { ...S.inbox, state: 'loading' }; schedule();
  const items = [], notes = [], errors = [];
  for (const c of list) {
    try {
      const r = await ws.connectors.call(c.id, 'sync.prs', { knownPrs: [] });
      items.push(...((r && r.items) || []).map(p => ({ ...p, system: c.id })));
      notes.push(...((r && r.notes) || []));
    } catch (e) {
      errors.push(list.length > 1 ? `${TRACKER_NAMES[c.id]}: ${errText(e)}` : errText(e));
    }
  }
  if (errors.length === list.length) S.inbox = { state: 'error', items: [], notes: [], error: errors.join(' '), at: Date.now() };
  else {
    S.inbox = { state: 'ok', items, notes: [...errors, ...notes], error: null, at: Date.now() };
    saveInbox();
    updateBadge();
    publishSummary();
  }
  schedule();
}
for (const id of TRACKERS) ws.connectors.onStatus(id, status => { if (status.state === 'ready' && S.inbox.state === 'off') loadInbox(true); });

/* The nightly review (opencode connector) cannot ask ADO or GitHub itself: hand it the inbox each time we get it. */
function saveInbox() {
  if (!S.connector || S.connector.state !== 'ready') return;
  read('pr.inbox.save', { prs: (S.inbox.items || []).slice(0, 200).map(prArg) }).catch(() => {});
}

/* ---------- Review all: the opencode connector's queue runs /pr-review one PR at a time ---------- */
function reviewAll() {
  const list = reviewAllList();
  if (!list.length || ui().busy['rv:all']) return;
  act(() => write('pr.reviewAll', { prs: list.slice(0, 25).map(prArg) }), r => {
    const n = (r && r.added && r.added.length) || 0;
    const skipped = (r && r.skipped && r.skipped.length) || 0;
    toast(n ? `Queued ${n} review${n === 1 ? '' : 's'}. They run one at a time, even with Builds closed.${skipped ? ` ${skipped} skipped.` : ''}` : 'Nothing new to review.');
  }, 'rv:all');
}
function queueAction(what) {
  if (ui().busy['rv:q']) return;
  const run = what === 'resume' ? () => write('pr.reviewAll', { prs: [] }) : () => read(what === 'stop' ? 'pr.queue.stop' : 'pr.queue.clear', {});
  act(run, () => { if (what === 'stop') toast('Stopped. The review that is running finishes on its own.'); }, 'rv:q');
}

/* ---------- PR reviews: start one (the opencode connector's pr.review action) ---------- */
// "Review a link" on the To review page shows the paste box.
function openPaste() {
  ui().prReview = { ...(ui().prReview || {}), open: true };
  paint();
  focusFirst('#rv-url');
}
function startReview(url, again) {
  const ck = reviewUrlCheck(url);
  if (!ck.ok) { ui().prReview = { busy: false, error: ck.error }; paint(); return; }
  const key = 'rv:' + ck.id;
  if (ui().busy[key]) return;
  ui().prReview = { busy: true, error: null };
  act(() => write('pr.review', again ? { url: ck.url, again: true } : { url: ck.url }), () => {
    toast(again ? `Reviewing PR ${ck.id} again` : `Reviewing PR ${ck.id}`);
    if (ui().drafts['rv:url'] && reviewUrlCheck(ui().drafts['rv:url']).id === ck.id) ui().drafts['rv:url'] = '';
  }, key).finally(() => {
    if (ui().prReview && ui().prReview.busy) ui().prReview = { busy: false, error: null };
    schedule();
  });
}

/* ---------- the connector's status and state ---------- */
async function loadStatus() {
  if (ws.backend !== 'agent') { S.connector = null; return; }
  try {
    const c = (await ws.connectors.list()).find(x => x.id === OC);
    S.connector = c ? c.status : { state: 'missing', message: null };
    S.version = c ? c.version : '';
    S.conn = 'on';
  } catch (e) {
    S.conn = 'off';
  }
}

// One `state` call at a time; events that arrive meanwhile ask for one more when it finishes.
let fetching = false, again = false;
async function fetchState() {
  if (ws.backend !== 'agent' || !S.connector || S.connector.state !== 'ready') return schedule();
  if (fetching) { again = true; return; }
  fetching = true;
  try {
    const d = await read('state');
    S.D = d; S.L = d.liveMode ? d.liveMode.live : null; S.conn = 'on';
    publishSummary();
    watchPrompts();
    if (d.projects && pruneView(S.view, new Set(d.projects.projects.map(p => p.id)))) saveViewNow();
  } catch (e) {
    if (e.code === 'unavailable' && /Workshop is not running|fetch/i.test(errText(e))) S.conn = 'off';
    else if (e.code === 'disabled' || e.code === 'unavailable') await loadStatus();
  } finally {
    fetching = false;
    schedule();
    if (again) { again = false; fetchState(); }
  }
}
// The .work files the page in view shows inline (pages.js wantedFiles: the run page's step, the Inbox's gate files),
// through file.read, the same action as the file sheet. Read again when the folder changes; dropped when it is gone.
function loadFiles() {
  const live = new Set(((S.D && S.D.items) || []).map(it => it.folder));
  for (const k of Object.keys(S.files)) if (!live.has(k.split('/')[0])) delete S.files[k];
  if (!S.D || !S.connector || S.connector.state !== 'ready') return;
  for (const [folder, name] of wantedFiles()) {
    const it = itemForFolder(folder);
    if (!it || !(it.files || []).includes(name)) continue;
    const key = folder + '/' + name;
    const f = S.files[key];
    if (f && (f.loading || f.at === it.modifiedMs)) continue;
    const next = S.files[key] = { text: f ? f.text : null, error: null, at: it.modifiedMs, loading: true };
    read('file.read', { folder, file: name })
      .then(r => { next.text = r.text; })
      .catch(e => { next.error = errText(e); })
      .finally(() => { next.loading = false; schedule(); });
  }
}
let soon = null;
function fetchSoon() { clearTimeout(soon); soon = setTimeout(fetchState, 120); }

ws.connectors.on(OC, '*', fetchSoon);
// After Publish (connector 1.28.0): a fix to push and a merge are worth a notification when Workshop is out of sight.
ws.connectors.on(OC, 'published', p => {
  if (!p || !p.folder) return;
  if (p.event === 'fix-ready') alertUser(`Push fix: ${label(p.folder, 'a published PR')}`, `Tandem fixed the failing CI on ${p.repo || 'the PR'}. Push it from ${placeName('builds')}.`, p.folder);
  else if (p.event === 'merged') alertUser(`Merged: ${label(p.folder, 'a published PR')}`, 'Done. Tandem ran its retro and removed the worktrees.', p.folder);
});
ws.connectors.onStatus(OC, status => {
  const was = S.connector && S.connector.state;
  S.connector = status;
  if (status.state === 'ready') fetchSoon();
  else if (was === 'ready') { S.D = null; S.L = null; }
  schedule();
});
ws.on('online', ({ online }) => {
  S.conn = online ? 'on' : 'off';
  if (online) loadStatus().then(fetchState); else schedule();
});

/* ---------- alerts and the rail badge ----------
   A notification when an agent starts waiting for you, finishes, or autopilot needs you, while this
   app is out of sight (another app in the shell, or the window in the background). */
let visible = true;
ws.on('visible', p => { visible = !!p.visible; if (visible) schedule(); });
const outOfSight = () => !visible || document.hidden || !document.hasFocus();
function label(folder, fallback) {
  const it = folder ? itemForFolder(folder) : null;
  return it ? (it.id ? '#' + it.id + ' ' + it.title : it.title) : fallback;
}
function alertUser(title, body, folder) {
  const it = folder ? itemForFolder(folder) : null;
  // Focus hours (Workshop docs/focus.md): held during focus and lunch, except a blocking PR's review during focus.
  const blockingPr = !!(it && it.kind === 'pr' && blockingIds().has(String(it.folder).replace(/^pr-/, '')));
  if (holder && holder.held && !(blockingPr && holder.focus.state === 'focus')) { holder.add(1); return; }
  if (!S.canNotify || Notification.permission !== 'granted' || !outOfSight()) return;
  ws.notify({ title, body: String(body || '').slice(0, 180), route: it ? itemKey(it) : '' }).catch(() => {});
}
let seen = null, wasBusy = {}, wasAuto = {};
// Pull requests blocked on you (required reviewer, not waiting on the author): their reviews break through focus.
const blockingIds = () => new Set((S.inbox.items || []).filter(p => p && p.tier === 'blocking' && !p.waiting).map(p => String(p.id)));
function updateBadge() {
  // Builds 8.4.0: the same count as Needs you and the dock (needsNow), not the Inbox's own.
  let count = 0;
  try { count = S.L ? (S.D && S.mode !== 'browser' ? needsNow().length : inboxCount()) : 0; } catch { count = S.L ? inboxCount() : 0; }
  const bt = blockingIds().size;
  const key = count + '/' + bt;
  if (key !== S.badgeKey) { S.badgeKey = key; setBadge('runs', count, { breakThrough: bt }); }
}
function watchPrompts() {
  if (!S.L) return;
  const list = prompts();
  updateBadge();
  const first = seen === null;
  if (first) seen = {};
  const fresh = list.filter(p => !seen[p.id]);
  list.forEach(p => { seen[p.id] = 1; });
  const finished = [];
  for (const [id, s] of Object.entries(S.L.sessions || {})) {
    const busy = isBusy(s);
    const ap = s.folder && S.L.autopilot ? S.L.autopilot[s.folder] : null;
    if (wasBusy[id] && !busy && s.folder && !(ap && ap.status === 'running' && ap.session === id)) finished.push(s);
    wasBusy[id] = busy;
  }
  const autoAlerts = [];
  for (const [f, a] of Object.entries(S.L.autopilot || {})) {
    if (wasAuto[f] && wasAuto[f] !== a.status && (a.status === 'waiting' || a.status === 'done')) autoAlerts.push([f, a]);
    wasAuto[f] = a.status;
  }
  if (first) return; // nothing on load, only what changes while the app is open
  autoAlerts.forEach(([f, a]) => alertUser((a.status === 'done' ? 'Ready for PR: ' : 'Autopilot needs you: ') + label(f, f), a.message || '', f));
  fresh.forEach(p => alertUser('Agent waiting: ' + label(p.folder, (S.L.sessions[p.sid] || {}).title || 'opencode session'), p.text, p.folder));
  finished.forEach(s => alertUser((s.error ? 'Agent stopped: ' : 'Agent finished: ') + label(s.folder, s.title || 'opencode session'), s.error || s.command || '', s.folder));
}

/* ---------- focus hours (Workshop docs/focus.md) and the afternoon digest (digest.js) ----------
   During focus and lunch the rail badge is held by the shell and agent alerts are counted here instead, in
   Builds' `held` summary card. After a focus span ends, "While you were focused" sits on top of the Inbox. */
const DIGEST_KEY = 'workshop.dispatch.digestDismissed';
const focusWatch = watchFocus(ws, f => { if (holder) holder.sync(f); updateBadge(); refreshDigest(); schedule(); });
holder = createHolder(ws, { watch: focusWatch, label: n => `${n} Builds update${n === 1 ? '' : 's'} waiting`, route: 'lanes', onChange: () => { publishSummary(); schedule(); } });
let digestApps = null;
async function refreshDigest() {
  const f = focusWatch.current, d = new Date();
  const span = lastEndedFocusSpan(f, d);
  if (!span) { digestBase = { span: null, held: [], spanMs: null }; return; }
  try {
    if (!digestApps) digestApps = await ws.apps.list().catch(() => []);
    const sums = await Promise.all(digestApps.map(a => ws.data.get('summary', { app: a.id }).then(env => readCards(env, a.id)).catch(() => null)));
    const held = heldFor(digestApps.map((a, i) => ({ app: a.id, name: a.name, cards: sums[i] })), span.key);
    const at = m => new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60).getTime();
    digestBase = { span, held, spanMs: [at(toMin(span.start)), at(toMin(span.end))] };
  } catch (e) { digestBase = { span, held: [], spanMs: null }; }
  schedule();
}
S.digestHtml = (h) => {
  let dismissed = '';
  try { dismissed = localStorage.getItem(DIGEST_KEY) || ''; } catch (e) { /* not remembered */ }
  const reviews = ((S.D && S.D.items) || []).filter(it => it.kind === 'pr');
  return digestHtml(digestCard({ ...digestBase, waiting: S.L ? inboxCount() : 0, reviews, blocking: blockingIds(), date: dateStr(new Date()), dismissed }), h);
};

/* ---------- routes ----------
   #/agents/<tab> opens a tab (inbox, chat, work, reviews; Builds 2.x's runs, ship and research open Work);
   #/agents/work/<id> a run's page (also runs/, ship/ and research/<folder>, from 2.x); #/agents/chat/<session> a
   conversation; #/agents/hub/<text> asks the hub (from Home's quick capture, where Enter was pressed).
   #/agents/<id> (Builds 1.x, notifications, Home and Tasks' links) opens whatever that is: a run's page, or a
   review on Reviews. */
let focusWanted = null;
function focusItem(id) {
  const el = document.getElementById('item-' + id);
  if (!el || !el.offsetParent) return false;
  el.scrollIntoView({ block: 'center' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
  return true;
}
// A work item id or folder name, as the old routes and notifications give it.
function itemByKey(key) { return ((S.D && S.D.items) || []).find(it => itemKey(it) === key || it.folder === key) || null; }
function openKey(key) {
  const it = itemByKey(key);
  if (!it) return false;
  if (it.kind === 'pr') { setTab('reviews'); focusWanted = { id: itemKey(it), until: Date.now() + 15000 }; schedule(); }
  // Builds 6.4.0: a run (Tasks' agent queue, notifications) opens its panel beside the floor, not its own page.
  else { ui().run = null; ui().laneFilter = 'all'; ui().laneSel = it.folder; ui().laneDetails = it.folder; setBoardDrawer(''); setTab('lanes', true); }
  return true;
}
let keyWanted = null;
function wantFocus(path) {
  const p = String(path || '');
  // The board half's routes (item/<id>, health, sprints, board) open its tab and go to it (board.js splitRoute).
  const sr = splitRoute(p);
  if (sr.half === 'board') { setTab(sr.tab); routeBoard(sr.path); return; }
  // Chat and the hub moved to the Chat app (Builds 4.8.0); Reviews is the Inbox's PRs chip.
  if (/^(hub|chat)(\/|$)/.test(p)) { openChat(p); setTab('lanes'); return; }
  if (/^reviews\/?$/.test(p)) { setTab('reviews'); return; }
  // teach: the Teach chip (Builds 6.2.0), where Tasks' agent queue sends a knowledge gap.
  if (/^teach\/?$/.test(p)) { ui().laneFilter = 'teach'; setTab('lanes'); return; }
  // start/drop/<text> and start/go/<text> (Builds 6.20.0): the drop box filled in with any text, its kind guessed.
  // `go` also starts it, as Enter would, once Tandem answers ready: the click or Enter that sent it here (Build with
  // Tandem on a Tasks task, Capture's `b`) is the approval. Without Tandem it stays filled, with the offline note.
  const dm = /^start\/(drop|go)(?:\/([\s\S]*))?$/.exec(p);
  if (dm) {
    // ?task=<id> (Builds 6.23.0): sent from a task in Tasks; the run is linked to it, so the task shows its progress.
    const tq = /\?task=([^&]*)$/.exec(dm[2] || '');
    const raw = tq ? dm[2].slice(0, tq.index) : dm[2];
    const text = raw ? safeDecode(raw).trim() : '';
    ui().dropTask = tq && TaskRuns.cleanTask(safeDecode(tq[1])) ? { task: TaskRuns.cleanTask(safeDecode(tq[1])), text } : null;
    setTab('lanes');
    if (text) ui().drafts['lanes:drop'] = text;
    ui().dropKind = null; ui().dropAdo = null; ui().dropGuess = text ? guessKind(text) : null;
    paint(); focusFirst('#ln-drop');
    if (dm[1] === 'go' && text) dropWhenReady(text);
    return;
  }
  // start/<flow>[/<text>]: Start work on that flow's card, filled in with the text (Chat's flow suggestions).
  const sm = /^start(?:\/([a-z]+))?(?:\/([\s\S]*))?$/.exec(p);
  if (sm) {
    const fl = sm[1] || ''; const text = sm[2] ? safeDecode(sm[2]) : '';
    setTab('lanes');
    // Builds 6.0.0: a build, fix, investigation or hand-off lands in the drop box, its kind picked; Start runs it.
    const dropKind = { feature: 'build', small: 'build', quick: 'build', bug: looksLikeLog(text) ? 'diagnose' : 'build', spike: 'ask', handoff: 'handoff' }[fl];
    if (dropKind) {
      if (text) ui().drafts['lanes:drop'] = text;
      ui().dropKind = dropKind; ui().dropGuess = dropKind;
      paint(); focusFirst('#ln-drop'); return;
    }
    // A pasted error log goes to Fix a bug's Error log box (Chat's flow cards).
    if (fl === 'bug' && looksLikeLog(text)) { openStart('bug', { log: text }); if (ui().start) ui().start.src = 'log'; paint(); return; }
    openStart(fl, text ? prefillFor(fl, { title: text, summary: text.length > 120 ? text : '' }, '') : null);
    return;
  }
  const [head, rest] = [p.split('/')[0], p.split('/').slice(1).join('/')];
  if (!head) return;
  // Builds 8.4.0: ship/<release check> (from Needs you) opens Ship check with that release check open.
  if (head === 'ship' && rest) { ui().shipRun = rest; setTab('ship'); return; }
  if ((head === 'work' || OLD_TABS[head]) && rest) { keyWanted = { key: rest, until: Date.now() + 15000 }; tryKey(); return; }
  if (TAB_IDS.includes(head) || OLD_TABS[head]) { setTab(head); return; }
  // The page may not have the item yet: keep trying for a while as data arrives.
  keyWanted = { key: head, until: Date.now() + 15000 };
  tryKey();
}
function tryKey() {
  if (!keyWanted) return;
  if (openKey(keyWanted.key) || Date.now() > keyWanted.until) keyWanted = null;
}
ws.on('route', p => wantFocus(p.path));
onTabRequest(t => { if (ui().tab !== t || ui().run) setTab(t); });
onNudges(() => schedule());
onPickable(() => { if (ui().tab === 'lanes') schedule(); });
onBoardFeed(() => { if (ui().tab === 'lanes') schedule(); });
// The board item's drawer closed (its own Close, or it left the board): the card is no longer open.
onBoardDrawer(id => {
  if (id) { ui().laneSel = 'board:' + id; schedule(); return; }
  if (String(ui().laneSel || '').startsWith('board:')) { ui().laneSel = null; schedule(); }
});
// A run inside its card on the board (board.js): its step and buttons, and its full page from the card.
setRunRenderer(folder => (S.D ? runCardHtml(folder) : ''));
onPanelRun(() => { loadFiles(); schedule(); });
onOpenRunPage(folder => { if (itemForFolder(folder)) openRun(folder, 'board'); else { keyWanted = { key: folder, until: Date.now() + 15000 }; tryKey(); } });
// Opened on its own, the hash is #<route> (the shell strips its own part before sending the route). Inside the shell
// the frame's own hash is set only by Back to Dispatch on the code review (review.html), which returns to the run.
// After this module's first await, so the state further down (ui, the paint queue) exists by then.
if (location.hash.length > 1) { const h = decodeURIComponent(location.hash.slice(1)); queueMicrotask(() => wantFocus(h)); }

/* ---------- painting ---------- */
// Elements with an entry animation, and how to tell the same one apart across a repaint.
const ENTERS = [
  ['.modal', el => (el.querySelector('[aria-labelledby]') || el).getAttribute('aria-labelledby')],
  ['.menu', el => el.getAttribute('style')],
  ['.pickup'],
  ['.guide'],
];
// Replace the page, keeping focus and the caret in whatever the user was typing in.
let lastHtml = null, lastFirst = null, stationCounts = {};
function paint() {
  // Workshop 1.37.0 (Ledger review 5A): the Ledger says when focus is holding alerts; runs that need you still show.
  S.holding = holder && holder.held && holder.count ? { count: holder.count, until: (holder.focus && (holder.focus.span ? holder.focus.span.end : holder.focus.until)) || '' } : null;
  S.now = Date.now();
  S.today = dayKey(new Date());
  S.yest = dayKey(new Date(S.now - 864e5));
  const html = render();
  runsPainted(); // the board half's panel shows runs too (board.js)
  publishFlow();
  // Skip a repaint that would draw the same thing: rebuilding the view under the pointer drops and
  // re-applies :hover, which flickers (repaints come with every agent event and on timers).
  if (html === lastHtml && app.firstChild === lastFirst && app.firstChild && !focusWanted) return;
  let sh = app.querySelector('.sheet');
  const sheetTop = sh ? sh.scrollTop : 0;
  const a = document.activeElement;
  const key = a && a.getAttribute && a.getAttribute('data-draft');
  const sel = key && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  const draftTop = key ? a.scrollTop : 0;
  const shown = ENTERS.map(([q, id]) => { const el = app.querySelector(q); return el ? (id ? id(el) : true) : null; });
  app.innerHTML = html;
  lastHtml = html; lastFirst = app.firstChild;
  stationCounts = markMoves(app, stationCounts); // a card arriving lights its station up (ledger.js)
  // Board and Health show the board half's page under the tab bar (board.js); a run's page hides it.
  buildsTab(S.ui.run ? 'run' : S.ui.tab);
  // Entry animations play once: an element that was already on screen keeps still through repaints.
  ENTERS.forEach(([q, id], i) => { const el = app.querySelector(q); if (el && shown[i] !== null && shown[i] === (id ? id(el) : true)) el.classList.add('still'); });
  pollLive();
  loadFiles();
  if (keyWanted) tryKey();
  if (focusWanted && (Date.now() > focusWanted.until || focusItem(focusWanted.id))) focusWanted = null;
  sh = app.querySelector('.sheet');
  if (sh) sh.scrollTop = sheetTop;
  app.querySelectorAll('[data-follow]').forEach(el => { el.scrollTop = el.scrollHeight; });
  if (key) {
    const el = app.querySelector(`[data-draft="${CSS.escape(key)}"]`);
    if (el) { el.focus(); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text field */ } el.scrollTop = draftTop; }
  }
}
/* The shell's agents dock (Builds 6.21.0): where every card is on the floor, on every app. Sent only when it changed,
   across projects (not the project filter), and cleared while the connector is not there. */
let flowSent = null;
function publishFlow() {
  if (!ws.embedded || !ws.flow) return;
  let f = null;
  if (S.D && S.mode !== 'browser') {
    const saved = S.view && S.view.project;
    if (S.view) S.view.project = 'all';
    try { f = flowSummary(floorData(lanesData('all'))); } catch { f = null; } finally { if (S.view) S.view.project = saved; }
    // Builds 8.4.0: the dock says "N for you" with the same count as Needs you and the badge.
    if (f) { try { f.needs = needsNow().length; } catch { /* the dock counts its own */ } }
  }
  const key = f ? JSON.stringify(f) : '';
  if (key === flowSent) return;
  flowSent = key;
  (f ? ws.flow.set(f) : ws.flow.clear()).catch(() => {});
}
// Coalesce bursts of updates into one paint per frame. Never repaint mid-click: the button under the
// pointer would be replaced and the click lost.
// var, not let: connector and online events can call schedule() before this line has run.
var pending = false, pointerDown = false, deferred = false; // eslint-disable-line no-var
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    if (pointerDown) { deferred = true; return; }
    paint();
  });
}
document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
// The floor's popup follows its card when the page scrolls or the window changes size.
document.addEventListener('pointerup', () => {
  pointerDown = false;
  if (deferred) { deferred = false; setTimeout(schedule, 0); }
}, true);

/* ---------- input ---------- */
const ui = () => S.ui;
function closeOverlays(force) {
  // An edited .work file asks before its changes are dropped (view.js fileSheetHtml).
  if (!force && ui().file && fileDirty(ui().file)) { ui().file.confirmClose = true; ui().menu = null; return; }
  if (ui().file) delete ui().drafts[fileDraftKey(ui().file)];
  ui().menu = null; ui().remove = null; ui().file = null; ui().start = null; ui().repo = null; ui().repos = false; ui().move = null; ui().projects = false;
  if (ui().project) { ui().project = null; for (const k of Object.keys(ui().drafts)) if (k.startsWith('proj:')) delete ui().drafts[k]; }
  if (ui().settings) { ui().settings = null; for (const k of Object.keys(ui().drafts)) if (k.startsWith('cfg:')) delete ui().drafts[k]; }
}

/* ---------- start work: pick a flow (view.js startSheetHtml, flows.js) ---------- */
function focusFirst(sel) { const box = app.querySelector(sel); if (box) box.focus(); }
// Older flows and modes open the card that took them over (flow cards v1): Quick change and Small change are Build a
// feature (no ADO item, or the Small change size), Technical spec is Write docs (its type).
const LEGACY_START = { describe: ['feature', { src: 'describe' }], quick: ['feature', { src: 'describe' }], small: ['feature', { size: 'small' }],
  tsd: ['docs', { type: 'tsd' }], spike: ['spike', {}], ado: ['feature', { src: 'ado' }] };
/** Opens Start work: on the flow picker, or on one flow's form (a flow id, or an older flow or mode). `fill`: drafts. */
function openStart(flow, fill) {
  closeOverlays();
  const [f, extra] = LEGACY_START[flow] || (FLOW_IDS.includes(flow) ? [flow, {}] : [null, {}]);
  ui().start = { flow: f, src: null, size: 'normal', type: 'docs', timebox: '', project: startProject(), busy: false, error: null, ...extra };
  for (const [k, v] of Object.entries(fill || {})) ui().drafts['start:' + k] = v;
  paint();
  focusFirst(f ? '.start-first' : '.fcard');
}
const STARTED = {
  spike: () => 'Investigating. The first look shows on its card; the findings come to Ready.',
  'scope.start': () => 'Scoping the idea. Tandem may ask you a few questions; they show on its card on the floor.',
  'docs.start': () => 'Drafting the doc. The draft comes to you on the research line for your read.',
  'spike.log': () => 'Diagnosing the log. The first look shows on its card; the diagnosis comes to Ready with a fix, configuration first.',
  'tsd.start': () => 'Drafting the technical spec. Tandem asks you to confirm the repos and pick the flows; the questions show on its card in Lanes.'
};
const BOARD_STARTED = { request: 'On the floor. Triage is running; pick the path when it is done.', handoff: 'On the floor. Tandem is drafting the story for you to approve.' };
// The click on Start is the approval for this write action.
/** Starts what a Start work state and its drafts ask for (view.js startRequest): a board flow through the board half,
 *  else the connector's action, then tells the board about the run. Returns {board, msg}; throws on a bad form. */
async function startCore(st, drafts) {
  const r = startRequest(st, drafts);
  if (r.error) throw new Error(r.error);
  if (r.board) {
    // Handle a request, Hand to a person: the board half adds the card and starts its first step (board.js).
    await boardCommand(r.board, r.args);
    return { board: true, msg: BOARD_STARTED[r.board] };
  }
  const res = await write(r.action, r.args);
  // Builds tracks every run from start to resolved: tell it about this one (Start was the person's click).
  try { await sendWork(ws, workOffer({ action: r.action, args: r.args, res, from: st.from })); } catch (e) { /* Builds is optional */ }
  // Started from a spike's findings: the spike is closed, with what came of it.
  if (st.from) await closeSpike(st.from, closedLine(r, res));
  const pname = r.args.project ? ' in ' + ((projectById(r.args.project) || {}).name || 'the project') : '';
  const msg = r.action === 'spike' && r.args.log ? STARTED['spike.log']() : STARTED[r.action] ? STARTED[r.action]()
    : r.action === 'start.local' ? `Started ${(res && res.id) || 'it'} as a ${r.args.lane === 'quick' ? 'small change' : r.args.lane}${pname}. It is on the floor; the agent may ask you to confirm repos.`
    : `Starting #${r.args.id} as a ${r.args.lane === 'quick' ? 'small change' : r.args.lane}${pname}. Its card is on the floor once its folder is ready.`;
  return { board: false, msg, res };
}
async function startGo() {
  const st = ui().start;
  if (!st || st.busy) return;
  const r = startRequest(st, ui().drafts);
  if (r.error) { st.error = r.error; paint(); return; }
  st.busy = true; st.error = null; paint();
  // Started from Lanes (Other flows): stay on Lanes, where the new card shows; a board flow goes to the board.
  const back = ui().tab === 'lanes' && !r.board ? 'lanes' : 'board';
  try {
    const out = await startCore(st, ui().drafts);
    for (const k of Object.keys(ui().drafts)) if (k.startsWith('start:')) delete ui().drafts[k];
    closeOverlays();
    toast(out.msg);
    setTab(back);
  } catch (e) {
    if (ui().start) { ui().start.busy = false; ui().start.error = errText(e); }
  }
  fetchSoon();
  schedule();
}
// What the drop box says once a card is started: where it is, and where the next thing shows up.
const DROP_STARTED = {
  build: 'Tandem sets it up and asks any questions, then writes the plan for you to approve.',
  handoff: 'Tandem is drafting what to build. Approve it, then pick who builds it.',
  diagnose: 'Diagnosing the log. The root cause and a fix come to Ready, configuration first.',
  ask: 'Looking into it. The answer comes to Ready.'
};
/** Lanes' drop box: start a Build, Diagnose or Ask from what was pasted (lanes.js dropStart). The click on Start (or
 *  Enter) is the approval for this write action. */
async function dropGo() {
  if (ui().dropBusy) return;
  const text = ui().drafts['lanes:drop'] || '';
  const kind = ui().dropKind || guessKind(text);
  const picked = ui().dropAdo && adoIdOf(text) === ui().dropAdo.id ? ui().dropAdo : null;
  // From ADO (Builds 6.3.0, claude/work-items-source-v1-plan.md): an import starts a local item from the ADO item's
  // title, unless Keep it linked is ticked (then /start <id>, linked as before).
  const imported = picked && !ui().dropKeep && kind === 'build';
  const r = imported
    ? dropStart(`${String(text).replace(/^\s*#?\d+\s*/, '') || 'ADO ' + picked.id}\n\nImported from ADO #${picked.id}.`, kind, { project: startProject(), ado: false })
    : dropStart(text, kind, { project: startProject(), ...(picked ? { ado: true, adoType: picked.type } : {}) });
  if (r.error) { toast(r.error, true); focusFirst('#ln-drop'); return; }
  const drafts = {};
  for (const [k, v] of Object.entries(r.drafts)) drafts['start:' + k] = v;
  ui().dropBusy = true; paint();
  const fromTask = ui().dropTask && ui().dropTask.text === text.trim() ? ui().dropTask : null;
  try {
    const out = await startCore(r.st, drafts);
    if (fromTask && out && !out.board) linkTaskRun(fromTask.task, text, out.res).catch(() => {});
    ui().dropTask = null;
    delete ui().drafts['lanes:drop'];
    ui().dropKind = null; ui().dropGuess = null; ui().dropAdo = null; ui().dropKeep = false;
    // Sent from a task: say so, with the way back, since the task now shows the run's progress (Tasks' Agents section).
    // Builds 8.4.0: open what was just started, so you watch it instead of picking it out of the list.
    if (out && !out.board && out.res) {
      const r0 = out.res;
      ui().pendingSel = { folder: typeof r0.folder === 'string' ? r0.folder : '', session: typeof r0.session === 'string' ? r0.session : '', id: r0.id != null ? String(r0.id) : '' };
      ui().laneSel = ui().pendingSel.folder || (ui().pendingSel.session ? 'session:' + ui().pendingSel.session : ui().laneSel);
    }
    if (fromTask) sentToast(ws, { app: 'tasks', path: 'task/' + fromTask.task, text: `Started from your task. ${DROP_STARTED[kind] || ''} Its progress shows on the task too.`.replace(/\s+/g, ' ').trim(), label: 'Back to task', kind: 'info' });
    else toast(kind === 'build' ? `Started. ${DROP_STARTED.build}` : DROP_STARTED[kind] || 'Started.');
  } catch (e) {
    toast(`Could not start the ${((KINDS[kind] || {}).name || 'work').toLowerCase()}: ${errText(e)}`, true);
  }
  ui().dropBusy = false;
  fetchSoon();
  schedule();
}
/** start/go/<text>: start the drop box once the connector's status is known (it may still be loading when the route
 *  arrives). Only while the box still holds that text, so nothing typed since is started. Gives up after 20 s. */
function dropWhenReady(text, until = Date.now() + 20000) {
  if (ws.backend !== 'agent') return;
  if ((ui().drafts['lanes:drop'] || '').trim() !== text) return;
  if (S.connector && S.connector.state === 'ready') { dropGo(); return; }
  // Known not ready (stopped, error, disabled, missing): leave it filled; the offline note says what to do.
  if (S.connector && S.connector.state !== 'starting') return;
  if (Date.now() < until) setTimeout(() => dropWhenReady(text, until), 300);
}
/** A spike's findings fork: write closed.md ("Closed: <what came of it>"), which takes it off the Inbox (workparser). */
async function closeSpike(folder, line) {
  try {
    let cur = null;
    try { cur = await read('file.read', { folder, file: 'closed.md' }); } catch (e) { cur = null; }
    await write('file.write', { folder, file: 'closed.md', text: line + '\n', ...(cur ? { expected: cur.text } : {}) });
  } catch (e) { toast('Could not close the spike: ' + errText(e), true); }
}
/** Write docs, Save to Notes: copy the doc into its .work folder as doc.md, where Notes' Tandem section shows it,
 *  and mark it saved. The click is the approval for the reads and both writes. */
async function saveDocToNotes(folder) {
  const key = 'notes:' + folder;
  if (ui().busy[key]) return;
  ui().busy[key] = true; schedule();
  try {
    const doc = await read('docs.doc', { folder });
    let cur = null;
    try { cur = await read('file.read', { folder, file: 'doc.md' }); } catch (e) { cur = null; }
    await write('file.write', { folder, file: 'doc.md', text: doc.text, ...(cur ? { expected: cur.text } : {}) });
    await write('file.write', { folder, file: 'saved.md', text: `Saved to Notes from ${doc.path} on ${dateStr(new Date())}. It is in Notes under Tandem, ${folder}/doc.md.\n` });
    sentToast(ws, { app: 'notes', path: notebookRoute(folder, 'doc.md'), text: `Saved to Notes, under Tandem, ${folder}.`, label: 'Open in Notes' });
  } catch (e) { toast(errText(e), true); }
  finally { delete ui().busy[key]; fetchSoon(); schedule(); }
}

/* ---------- send back with a note, and the Inbox one at a time (pages.js) ---------- */
// The note goes under the gate file's Open questions (written over the text just read, so nothing Tandem wrote is
// lost), then the step runs again (docs/pipeline.md, Gates). The click on Send back is the approval for both writes.
async function sendBack(folder) {
  const it = itemForFolder(folder);
  const key = 'sb:' + folder;
  const note = String(ui().drafts[key] || '').trim();
  const cmd = it && sendBackCommand(it);
  const file = it && gateFile(it);
  if (!it || !cmd || !file) { toast('There is nothing to send back here any more.', true); return; }
  if (!note) { toast('Say what should change first.', true); focusFirst(`[data-draft="${CSS.escape(key)}"]`); return; }
  if (ui().busy[key]) return;
  ui().busy[key] = true; schedule();
  try {
    const cur = await read('file.read', { folder, file });
    await write('file.write', { folder, file, text: addOpenQuestion(cur.text, note), expected: cur.text });
    await write('run', { folder, command: cmd });
    delete ui().drafts[key]; ui().open[key] = false;
    walkDone();
    toast(`Sent back. Tandem is redoing ${file} with your note.`);
  } catch (e) { toast(errText(e), true); }
  finally { delete ui().busy[key]; fetchSoon(); schedule(); }
}
// Go through them: a row you acted on leaves the list straight away (the next state confirms it).
function walkDone() {
  const w = ui().walk;
  const el = app.querySelector('.walk[data-walk-key]');
  if (w && el) { w.done = w.done || {}; w.done[el.getAttribute('data-walk-key')] = 1; }
}
function walk(what) {
  if (what === 'start') { ui().walk = { i: 0, done: {} }; ui().run = null; }
  else if (what === 'stop') ui().walk = null;
  else if (ui().walk) {
    const n = walkList().length;
    ui().walk.i = Math.max(0, Math.min(n - 1, (ui().walk.i || 0) + (what === 'prev' ? -1 : 1)));
  }
  paint();
  window.scrollTo(0, 0);
}

/* ---------- repos (view.js repoSheetHtml) ---------- */
function openRepo() {
  closeOverlays();
  // Inside Workshop, Settings > Repos adds a repo and sets up its Azure DevOps project and PRs in one go.
  // On its own page (no Settings next to it), this sheet clones it.
  if (ws.embedded) { ws.open({ app: 'settings', path: 'repos' }).catch(() => {}); return; }
  ui().repo = { busy: false, error: null, added: null };
  paint();
  focusFirst('.repo-url');
}
async function repoGo() {
  const st = ui().repo;
  if (!st || st.busy) return;
  const r = repoUrlCheck(ui().drafts['repo:url']);
  if (r.error) { st.error = r.error; paint(); return; }
  const c = repoCategoryCheck(ui().drafts['repo:category'], ui().drafts['repo:newcat']);
  if (c.error) { st.error = c.error; paint(); focusFirst('.repo-newcat'); return; }
  st.busy = true; st.error = null; paint();
  try {
    const about = String(ui().drafts['repo:about'] || '').trim();
    const args = { url: r.url };
    if (about) args.about = about;
    if (c.category) args.category = c.category;
    const res = await write('repo.add', args);
    delete ui().drafts['repo:url']; delete ui().drafts['repo:about']; delete ui().drafts['repo:category']; delete ui().drafts['repo:newcat'];
    if (ui().repo) { ui().repo.busy = false; ui().repo.added = res; }
  } catch (e) {
    if (ui().repo) { ui().repo.busy = false; ui().repo.error = errText(e); }
  }
  fetchSoon();
  schedule();
}
// Repos, from the menu. Inside Workshop that is Settings > Repos; on its own page, a sheet with the workspace's repos.
function openRepos() {
  closeOverlays();
  if (ws.embedded) { ws.open({ app: 'settings', path: 'repos' }).catch(() => {}); return; }
  ui().repos = true;
  paint();
}
// Start work from a spike's findings (the findings fork): Build it, Fix it or Write it up, filled in from the findings.
// Nothing starts until Start; then the spike is closed with what came of it.
function startFromDoc(folder, flow = 'feature') {
  const it = itemForFolder(folder);
  if (!it) return;
  const d = S.files[it.folder + '/findings.md'];
  openStart(flow, prefillFor(flow, it, d && d.text));
  if (ui().start) { ui().start.from = it.folder; if (flow !== 'docs') ui().start.src = 'describe'; }
}
function draftGuide(folder) {
  closeOverlays();
  act(() => write('repo.guide', { repo: folder }), () => toast(`Drafting the guide for ${folder}. Follow it on Work, under Starting.`));
}

/* ---------- opencode settings (view.js settingsSheetHtml) ---------- */
async function openSettings() {
  if (ws.backend !== 'agent') { toast('Connect this page to Workshop first.', true); return; }
  closeOverlays();
  ui().settings = { view: null, error: null, saving: false, enabled: !!(S.connector && S.connector.state !== 'disabled') };
  paint();
  try {
    const view = await ws.connectors.getConfig(OC);
    if (ui().settings) ui().settings.view = view;
  } catch (e) { if (ui().settings) ui().settings.error = errText(e); }
  schedule();
}
async function saveSettings() {
  const st = ui().settings;
  if (!st || !st.view || st.saving) return;
  const built = cfgBuild();
  if (built.error) { st.error = built.error; paint(); return; }
  st.saving = true; st.error = null; paint();
  try {
    await ws.connectors.putConfig(OC, built.config);
    const wasOn = !!(S.connector && S.connector.state !== 'disabled');
    if (S.mode === 'local' && st.enabled !== wasOn) await ws.config.put({ connectors: { [OC]: { enabled: st.enabled } } });
    closeOverlays();
    toast('Saved. The opencode connector restarts with the new settings.');
    await loadStatus();
    fetchSoon();
  } catch (e) {
    if (ui().settings) { ui().settings.saving = false; ui().settings.error = errText(e); }
  }
  schedule();
}

/* ---------- tabs, a run's page, projects (pages.js, projects.js, local.js) ---------- */
function setTab(tab, keep) {
  // Reviews is a card in Lanes' Ready since Builds 6.0.0: its address opens it.
  if (tab === 'reviews') { ui().laneSel = 'reviews'; ui().laneDetails = 'reviews'; loadInbox(false); }
  tab = OLD_TABS[tab] || tab;
  if (!TAB_IDS.includes(tab)) tab = 'lanes';
  if (!keep) ui().run = null;
  if (tab !== 'inbox') ui().walk = null;
  ui().tab = tab;
  if (tab === 'reviews') loadInbox(false);
  if (tab === 'ship') loadShip();
  paint();
  window.scrollTo(0, 0);
}
/** A run's page, on the tab it was opened from (the Inbox, else Work), which Back returns to. */
function openRun(folder, from) {
  const it = itemForFolder(folder);
  if (!it) return;
  const back = from || (['health', 'lanes'].includes(ui().tab) ? ui().tab : 'lanes');
  ui().run = folder; ui().back = back; ui().walk = null;
  setTab(back, true);
}
function setProjectFilter(id) {
  S.view.project = id || 'all';
  saveViewNow();
  paint();
}
function openProject(id) {
  closeOverlays();
  const cur = id ? projectById(id) : null;
  ui().project = { id: cur ? cur.id : null, color: cur ? cur.color : null, busy: false, error: null, confirmDelete: false };
  paint();
  focusFirst('.proj-first');
}
async function saveProject() {
  const st = ui().project;
  if (!st || st.busy) return;
  const cur = st.id ? projectById(st.id) : null;
  const r = projectArgs(st, ui().drafts, cur);
  if (r.error) { st.error = r.error; paint(); return; }
  st.busy = true; st.error = null; paint();
  try {
    const changed = Object.keys(r.args).filter(k => k !== 'id').length;
    const res = cur ? (changed ? await write('project.update', r.args) : { project: cur }) : await write('project.create', r.args);
    const pid = res.project.id;
    closeOverlays();
    if (!cur) { S.view.project = pid; saveViewNow(); }
    toast(cur ? 'Saved ' + res.project.name + '.' : 'Added ' + res.project.name + '.');
  } catch (e) {
    if (ui().project) { ui().project.busy = false; ui().project.error = errText(e); }
  }
  fetchSoon();
  schedule();
}
async function deleteProject(id) {
  const st = ui().project;
  if (!st || st.busy) return;
  st.busy = true; paint();
  try {
    const res = await write('project.delete', { id });
    if (S.view.project === id) { S.view.project = 'all'; saveViewNow(); }
    closeOverlays();
    toast(res.movedToInbox ? `Removed. ${res.movedToInbox} run${res.movedToInbox === 1 ? ' is' : 's are'} now in no project.` : 'Removed.');
  } catch (e) {
    if (ui().project) { ui().project.busy = false; ui().project.error = errText(e); }
  }
  fetchSoon();
  schedule();
}
async function moveRun(folder, project) {
  const st = ui().move;
  if (!st || st.busy) return;
  st.busy = true; st.error = null; paint();
  try {
    await write('run.assign', { folder, project });
    closeOverlays();
    const to = projectById(project);
    toast(to && !to.builtIn ? 'Moved to ' + to.name + '.' : 'Moved out of its project.');
  } catch (e) {
    if (ui().move) { ui().move.busy = false; ui().move.error = errText(e); }
  }
  fetchSoon();
  schedule();
}

// Open each published repo's create PR page (Publish, Publish all ready).
function openPrs(r) {
  for (const x of (r && r.repos) || []) if (x.pr && /^https:\/\//.test(x.pr)) { try { window.open(x.pr, '_blank', 'noopener'); } catch (e) { /* blocked: the links stay on the card */ } }
}

async function act(fn, done, busyKey) {
  if (busyKey) { ui().busy[busyKey] = true; schedule(); }
  try { const r = await fn(); if (done) done(r); }
  catch (e) { toast(errText(e), true); }
  finally { if (busyKey) delete ui().busy[busyKey]; fetchSoon(); }
}

function sendReply(sid) {
  const key = 'r:' + sid;
  const text = (ui().drafts[key] || '').trim();
  if (!text) return;
  act(() => write('reply', { session: sid, text }), () => { ui().drafts[key] = ''; });
}
function sendQuestion(id) {
  const q = ((S.L && S.L.questions) || []).filter(x => x.id === id)[0];
  if (!q) return;
  const picks = ui().picks[id] || {};
  const answers = (q.questions || []).map((qq, i) => {
    const a = (picks[i] || []).slice();
    const typed = (ui().drafts['q:' + id + ':' + i] || '').trim();
    if (typed) a.push(typed);
    return a;
  });
  if (answers.some(a => !a.length)) { toast('Pick or type an answer for each question.', true); return; }
  act(() => write('answer', { kind: 'question', id, answers }), () => { delete ui().picks[id]; });
}
async function openFile(folder, name, mode) {
  ui().file = { folder, name, text: null, error: null, mode: mode || 'preview', saving: false, conflict: false, saved: false, confirmClose: false };
  ui().menu = null; schedule();
  try { const r = await read('file.read', { folder, file: name }); if (ui().file && ui().file.name === name) ui().file.text = r.text; }
  catch (e) { if (ui().file) ui().file.error = errText(e); }
  schedule();
}
// Save the open .work file with the text it was read at (file.write answers 409 if Tandem changed it since).
async function saveFile() {
  const f = ui().file;
  if (!f || f.saving || !fileDirty(f) || fileLock(f)) return;
  const text = fileDraft(f);
  f.saving = true; f.error = null; f.conflict = false; schedule();
  try {
    await write('file.write', { folder: f.folder, file: f.name, text, expected: f.text });
    if (ui().file === f) { f.text = text; delete ui().drafts[fileDraftKey(f)]; f.saved = true; }
    toast('Saved ' + f.name);
  } catch (e) {
    if (ui().file === f) { if (e && (e.status === 409 || e.code === 'conflict') && !/working|Autopilot/.test(errText(e))) f.conflict = true; else f.error = errText(e); }
  }
  f.saving = false; schedule();
}
async function reloadFile() {
  const f = ui().file;
  if (!f) return;
  delete ui().drafts[fileDraftKey(f)];
  openFile(f.folder, f.name, f.mode);
}

async function copy(b) {
  const text = S.copyStore[+b.getAttribute('data-copy')];
  const done = () => {
    const old = b.textContent; b.textContent = 'Copied'; b.classList.add('ok');
    setTimeout(() => { b.textContent = old; b.classList.remove('ok'); }, 1400);
  };
  try { await navigator.clipboard.writeText(text); done(); }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (err) { toast("Couldn't copy.", true); }
    ta.remove();
  }
}

/* The Ledger's details panel width (Builds 8.5.0, ledger.js): drag the grip on its left edge, arrow keys on the
   focused grip, double-click or Home for the default. Repaints wait while the pointer is down (schedule), so the
   drag moves the live element and the width is saved on release. */
const SIDE_KEY_STEP = 48;
function sideBounds(lg) {
  const r = lg.getBoundingClientRect();
  const left = lg.querySelector('.lg-left');
  const room = r.width - (left ? left.getBoundingClientRect().width : 0) - 300; // the timeline keeps 300px
  return { r, max: Math.max(SIDE_MIN, Math.min(SIDE_MAX, room)) };
}
function setSideW(w, lg) {
  const { max } = sideBounds(lg);
  const n = w ? Math.round(Math.min(max, Math.max(SIDE_MIN, w))) : 0;
  S.view.sideW = n;
  if (n) lg.style.setProperty('--lg-side-w', n + 'px'); else lg.style.removeProperty('--lg-side-w');
  return n;
}
function focusSel(q) { const el = app.querySelector(q); if (el) el.focus(); }
app.addEventListener('pointerdown', ev => {
  const grip = ev.target.closest && ev.target.closest('[data-side-grip]');
  if (!grip || ev.button !== 0) return;
  const lg = grip.closest('.lg');
  if (!lg) return;
  ev.preventDefault();
  grip.setPointerCapture(ev.pointerId);
  lg.classList.add('resizing');
  const move = e => { const { r } = sideBounds(lg); setSideW(r.right - e.clientX, lg); };
  const done = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', done);
    grip.removeEventListener('pointercancel', done);
    lg.classList.remove('resizing');
    saveViewNow();
    schedule();
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', done);
  grip.addEventListener('pointercancel', done);
});
app.addEventListener('dblclick', ev => {
  const grip = ev.target.closest && ev.target.closest('[data-side-grip]');
  if (!grip) return;
  setSideW(0, grip.closest('.lg'));
  saveViewNow(); paint(); focusSel('[data-side-grip]');
});
app.addEventListener('keydown', ev => {
  const grip = ev.target.closest && ev.target.closest('[data-side-grip]');
  if (!grip) return;
  const lg = grip.closest('.lg');
  const side = lg && lg.querySelector('.lg-side');
  if (!side) return;
  const cur = side.getBoundingClientRect().width;
  let w = null;
  if (ev.key === 'ArrowLeft') w = cur + SIDE_KEY_STEP; // the panel is on the right: left makes it wider
  else if (ev.key === 'ArrowRight') w = cur - SIDE_KEY_STEP;
  else if (ev.key === 'Home') w = 0;
  if (w === null) return;
  ev.preventDefault();
  setSideW(w, lg);
  saveViewNow(); paint(); focusSel('[data-side-grip]');
});

/* The runs half's input: its own page (#app), and the run cards inside the board's panel (.builds-run, board.js). */
function listen(type, fn, opts) {
  app.addEventListener(type, fn, opts);
  const br = document.getElementById('board-root');
  if (br) br.addEventListener(type, ev => { if (ev.target && ev.target.closest && ev.target.closest('.builds-run')) fn(ev); }, opts);
}
listen('change', ev => {
  const pi = ev.target.closest && ev.target.closest('[data-gport]');
  if (!pi) return;
  const n = Math.round(+pi.value);
  if (n >= 1024 && n <= 65535) { S.setup.port = n; S.setup.check = null; saveGuide(); schedule(); }
});
listen('click', ev => {
  // The start bar's + menu closes on a pick or a click anywhere else (Builds 6.13.0).
  if (ui().open['ln:more'] && (!ev.target.closest('.ln-more') || ev.target.closest('.ln-mi'))) { ui().open['ln:more'] = false; const m = app.querySelector('.ln-more'); if (m) m.open = false; }
  const dd = ev.target.closest('[data-digest-dismiss]');
  if (dd) { try { localStorage.setItem(DIGEST_KEY, dateStr(new Date())); } catch (e) { /* this page only */ } schedule(); return; }
  const dg = ev.target.closest('[data-digest-app]');
  if (dg) { if (dg.dataset.digestApp === 'builds') ws.open({ app: 'builds', path: dg.dataset.digestRoute || '' }); else ws.open({ app: dg.dataset.digestApp, path: dg.dataset.digestRoute || '' }); return; }
  const t = ev.target;
  if (!t.closest) return;
  const slOpen = t.closest('[data-open-builds]');
  if (slOpen) { ws.open({ app: 'builds', path: slOpen.getAttribute('data-open-builds') }).catch(() => {}); return; }
  const go = t.closest('[data-gopen]');
  if (go) { const k = go.getAttribute('data-gopen'); const cur = S.setup.open || nextStep(); S.setup.open = cur === k ? 'none' : k; saveGuide(); paint(); return; }
  const gd = t.closest('[data-gdone]');
  if (gd) { stepDone(gd.getAttribute('data-gdone')); paint(); return; }
  const gos = t.closest('[data-gos]');
  if (gos) { S.setup.os = gos.getAttribute('data-gos'); saveGuide(); paint(); return; }
  if (t.closest('[data-gcheck]')) { checkWorkshop(false); return; }
  if (t.closest('[data-gpair]')) { startPairing(); return; }
  const cb = t.closest('button.copy');
  if (cb) { copy(cb); return; }
  const jump = t.closest('[data-jump]');
  if (jump) {
    ev.preventDefault();
    const el = document.getElementById(jump.getAttribute('data-jump'));
    if (el) { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); if (el.classList.contains('item') || el.classList.contains('pickup')) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); } }
    return;
  }
  const mb = t.closest('[data-theme-menu], [data-more-menu]');
  if (mb) {
    const kind = mb.hasAttribute('data-more-menu') ? 'more' : 'theme';
    const r = mb.getBoundingClientRect();
    ui().menu = ui().menu && ui().menu.kind === kind ? null : { kind, top: Math.round(r.bottom + 6), right: Math.max(8, Math.round(window.innerWidth - r.right)) };
    paint(); return;
  }
  const th = t.closest('[data-th]');
  if (th && window.WorkshopTheme) { window.WorkshopTheme.set(th.getAttribute('data-th')); ui().menu = null; paint(); return; }
  if (ui().menu && !t.closest('.menu')) { ui().menu = null; paint(); }
  else if (ui().menu && t.closest('.menu button:not(.copy)')) { ui().menu = null; schedule(); } // the action below still runs

  // Tabs, the run page, Research folders, the project filter
  const tb = t.closest('[data-tab]');
  if (tb) { setTab(tb.getAttribute('data-tab')); return; }
  // Lanes (lanes.js): open or close a card's panel, filter, start from the drop box.
  // The floor's popup (Builds 6.12.0): a click anywhere outside it (and not on another card) closes it, then goes on.
  const lo = t.closest('[data-lane-open]');
  if (lo) {
    const k = lo.getAttribute('data-lane-open');
    ui().pendingSel = null;
    ui().laneSel = ui().laneSel === k ? null : k;
    if (ui().laneDetails !== ui().laneSel) ui().laneDetails = null;
    // A board item opens the board's own panel as a drawer over Lanes.
    setBoardDrawer(ui().laneSel && ui().laneSel.startsWith('board:') ? ui().laneSel.slice(6) : '');
    paint(); return;
  }
  if (t.closest('[data-lane-close]')) { ui().laneSel = null; ui().laneDetails = null; ui().pendingSel = null; setBoardDrawer(''); paint(); return; }
  // Builds 9.0.0: a run's Details button opens (or closes) the details panel beside the list.
  const myd = t.closest('[data-my-done]');
  if (myd) { myDone(myd.getAttribute('data-my-done')); return; }
  const mys = t.closest('[data-my-send]');
  if (mys) { mySend(mys.getAttribute('data-my-send')); return; }
  const myo = t.closest('[data-my-open]');
  if (myo) { ws.open({ app: 'tasks', path: 'task/' + myo.getAttribute('data-my-open') }).catch(() => {}); return; }
  if (t.closest('[data-my-all]')) { ws.open({ app: 'tasks', path: 'all' }).catch(() => {}); return; }
  const ldt = t.closest('[data-lane-details]');
  if (ldt) {
    const k = ldt.getAttribute('data-lane-details');
    ui().pendingSel = null;
    const open = !(ui().laneSel === k && ui().laneDetails === k);
    ui().laneSel = k; ui().laneDetails = open ? k : null;
    setBoardDrawer(k.startsWith('board:') ? k.slice(6) : '');
    paint(); return;
  }
  // The Ledger's details panel (Builds 8.5.0): expand it over the timeline, or bring the timeline back.
  if (t.closest('[data-side-wide]')) { S.view.sideWide = !S.view.sideWide; saveViewNow(); paint(); focusSel('[data-side-wide]'); return; }
  // Set up a product, step by step (Builds 8.4.0, walkthrough.js).
  if (t.closest('[data-walk-open]')) { const ws = t.closest('[data-walk-open]').getAttribute('data-walk-product'); if (ws) ui().walkSlug = ws; ui().walkOpen = true; ui().walkHidden = false; ui().walkStep = null; hideWalk(false); readProducts(); loadShip(); setTab('ship'); return; }
  if (t.closest('[data-walk-hide]')) { ui().walkHidden = true; ui().walkOpen = false; hideWalk(true); paint(); return; }
  const wst = t.closest('[data-walk-step]');
  if (wst) { const k = wst.getAttribute('data-walk-step'); ui().walkStep = ui().walkStep === k ? null : k; paint(); return; }
  const wpr = t.closest('[data-walk-product]');
  if (wpr) { ui().walkSlug = wpr.getAttribute('data-walk-product'); ui().walkStep = null; paint(); return; }
  const wmk = t.closest('[data-walk-mark]');
  if (wmk) { const [slug, key, off] = wmk.getAttribute('data-walk-mark').split('|'); markStep(slug, key, off !== 'off'); ui().walkStep = null; paint(); return; }
  const wse = t.closest('[data-walk-settings]');
  if (wse) { ws.open({ app: 'settings', path: wse.getAttribute('data-walk-settings') }).catch(() => toast('Open Settings from the rail.', true)); return; }
  if (t.closest('[data-walk-teach]')) { ui().laneFilter = 'teach'; setTab('lanes'); return; }
  if (t.closest('[data-walk-start]')) { ui().laneFilter = 'all'; setTab('lanes'); focusFirst('#ln-drop'); return; }
  const lf = t.closest('[data-lane-filter]');
  if (lf) { ui().laneFilter = lf.getAttribute('data-lane-filter'); paint(); return; }
  // Onboard a product from Builds (6.6.0): the picker lists your products from Settings; a pick runs product.onboard.
  if (t.closest('[data-onboard-toggle]')) { ui().onboardPick = !ui().onboardPick; if (ui().onboardPick) { ui().coverPick = false; readProducts(); } paint(); return; }
  // Add regression tests (6.8.0): the same product list; a pick runs tests.cover with the optional area.
  if (t.closest('[data-cover-toggle]')) { ui().coverPick = !ui().coverPick; if (ui().coverPick) { ui().onboardPick = false; readProducts(); } paint(); return; }
  // Ship check (ship.js): remove a flow, write the missing tests, rerun a PR with its tests.
  const srm = t.closest('[data-ship-rm]');
  if (srm) {
    const [slug, id] = srm.getAttribute('data-ship-rm').split('|');
    const p = shipProduct(slug);
    if (p) saveShipFlows(slug, p.flows.filter(f => f.id !== id), () => toast(`Removed ${id}. Its test stays in the repo until someone deletes it.`));
    return;
  }
  const scv = t.closest('[data-ship-cover]');
  if (scv) {
    const product = scv.getAttribute('data-ship-cover');
    act(() => write('tests.cover', { product }), () => toast(`Tandem is writing tests for ${product}'s flows. They show on the Ledger marked Tests.`), 'ship-cover');
    return;
  }
  // Release checks and Needs your eyes (Builds 8.3.0).
  const sop = t.closest('[data-ship-open]');
  if (sop) {
    ui().shipRun = sop.getAttribute('data-ship-open'); ui().shipEdit = null; paint();
    // Open where it stands: the step that is now, else the top.
    const run = shipRunById(ui().shipRun);
    const el = run && run.now && run.now !== 'flows' ? document.getElementById('sc-p-' + run.now) : null;
    if (el) el.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
    return;
  }
  const sst = t.closest('[data-ship-step]');
  if (sst) { const el = document.getElementById('sc-p-' + sst.getAttribute('data-ship-step')); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  if (t.closest('[data-ship-back]')) { ui().shipRun = null; paint(); return; }
  if (t.closest('[data-ship-start]')) { ui().shipStart = !ui().shipStart; paint(); return; }
  if (t.closest('[data-ship-begin]')) {
    const d = ui().drafts;
    const ps = ((S.ship && S.ship.data && S.ship.data.products) || []).filter(p => (p.repos || []).length);
    const product = d['ship:product'] || (ps[0] && ps[0].slug);
    if (!product) return;
    act(() => ws.ship.startRun({ product, ref: (d['ship:ref'] || '').trim(), label: (d['ship:label'] || '').trim() }), r => {
      d['ship:ref'] = ''; d['ship:label'] = ''; ui().shipStart = false; ui().shipRun = r.id; loadShip();
    }, 'ship-begin');
    return;
  }
  const spk = t.closest('[data-ship-pick]');
  if (spk) {
    const [id, flow] = spk.getAttribute('data-ship-pick').split('|');
    const run = shipRunById(id), p = run && shipProduct(run.slug);
    if (!p) return;
    ui().shipPick = ui().shipPick || {};
    const set = ui().shipPick[id] || new Set(run.flows || p.flows.map(f => f.id));
    if (set.has(flow)) set.delete(flow); else set.add(flow);
    ui().shipPick[id] = set; paint(); return;
  }
  const scf = t.closest('[data-ship-confirm]');
  if (scf) {
    const id = scf.getAttribute('data-ship-confirm');
    const run = shipRunById(id), p = run && shipProduct(run.slug);
    if (!p) return;
    const set = (ui().shipPick && ui().shipPick[id]) || new Set(run.flows || p.flows.map(f => f.id));
    shipRunAct(id, { flows: p.flows.map(f => f.id).filter(f => set.has(f)) }, () => { ui().shipEdit = null; if (ui().shipPick) delete ui().shipPick[id]; });
    return;
  }
  const srf = t.closest('[data-ship-reflows]');
  if (srf) { ui().shipEdit = srf.getAttribute('data-ship-reflows'); paint(); return; }
  const stt = t.closest('[data-ship-tests]');
  if (stt) {
    const [id, how] = stt.getAttribute('data-ship-tests').split('|');
    const run = shipRunById(id);
    if (!run) return;
    if (how === 'skip') { shipRunAct(id, { tests: 'skip' }); return; }
    act(() => write('tests.cover', { product: run.product, area: run.untested.join(', ') }).then(() => ws.ship.updateRun(id, { tests: 'cover' })),
      () => { toast(`Tandem is writing tests for ${run.untested.join(', ')}. They show on the Ledger marked Tests.`); loadShip(); }, 'ship-cover');
    return;
  }
  const svd = t.closest('[data-ship-validate]');
  if (svd) {
    const run = shipRunById(svd.getAttribute('data-ship-validate'));
    if (!run) return;
    act(() => write('ship.validate', { product: run.product, ref: run.ref || '' }).then(() => ws.ship.updateRun(run.id, { validate: true })),
      () => { toast(`Tandem is running ${run.product}'s checks${run.ref ? ' on ' + run.ref : ''}. This page updates when it ends.`); loadShip(); }, 'ship-validate');
    return;
  }
  const sdc = t.closest('[data-ship-decide]');
  if (sdc) {
    const [id, choice] = sdc.getAttribute('data-ship-decide').split('|');
    const key = `ship:note:${id}`;
    shipRunAct(id, { decision: { choice, note: (ui().drafts[key] || '').trim() } }, () => { ui().drafts[key] = ''; toast('Decision saved with the release check.'); }, 'ship-decide');
    return;
  }
  const scp = t.closest('[data-ship-copy]');
  if (scp) {
    const run = shipRunById(scp.getAttribute('data-ship-copy'));
    if (run && navigator.clipboard) navigator.clipboard.writeText(runSummary(run)).then(() => toast('Summary copied.'), () => toast('Could not copy. Select the text instead.', true));
    return;
  }
  const scn = t.closest('[data-ship-cancel]');
  if (scn) { shipRunAct(scn.getAttribute('data-ship-cancel'), { cancel: true }, () => { ui().shipRun = null; }); return; }
  const ssn = t.closest('[data-ship-seen]');
  if (ssn) { act(() => ws.ship.seen(ssn.getAttribute('data-ship-seen')), () => loadShip(), 'ship-save'); return; }
  const sgo = t.closest('[data-ship-goto]');
  if (sgo) {
    const slug = sgo.getAttribute('data-ship-goto');
    const card = document.getElementById('sc-card-' + slug);
    if (card) { card.scrollIntoView({ block: 'start' }); const inp = card.querySelector('.sc-add input'); if (inp) inp.focus(); }
    return;
  }
  const sfx = t.closest('[data-ship-fix]');
  if (sfx) {
    const [slug, flow, kind] = sfx.getAttribute('data-ship-fix').split('|');
    const p = shipProduct(slug), f = p && p.flows.find(x => x.id === flow);
    if (!f) return;
    const text = kind === 'flaky'
      ? `Fix the flaky [${f.id}] test for ${p.name}'s "${f.name}" flow: it passes only on a retry. Make it reliable without changing what the flow says.`
      : `${p.name}'s "${f.name}" flow (${f.id}) fails${f.error ? `: ${f.error}` : ''}. Find out why and fix the code, not the flow or its test.`;
    wantFocus('start/drop/' + encodeURIComponent(text));
    return;
  }
  const srn = t.closest('[data-ship-run]');
  if (srn) {
    act(() => write('pr.review', { url: srn.getAttribute('data-ship-run'), again: true, run: true }), () => toast('Running the PR\'s tests. The result shows here and in Reviews when it is done.'), 'ship-run');
    return;
  }
  const cg = t.closest('[data-cover-go]');
  if (cg) {
    const product = cg.getAttribute('data-cover-go');
    if (ui().busy.cover) return;
    const box = document.getElementById('ln-cover-area');
    const area = box ? box.value.trim() : '';
    act(() => write('tests.cover', area ? { product, area } : { product }), () => { ui().coverPick = false; if (box) box.value = ''; if (ui().drafts) ui().drafts['lanes:cover'] = ''; toast(`Tandem is planning regression tests for ${product}. They show on the floor marked Tests.`); }, 'cover');
    return;
  }
  const og = t.closest('[data-onboard-go]');
  if (og) {
    const product = og.getAttribute('data-onboard-go');
    // Builds 9.0.0: the second click of a double-click is ignored (the connector refuses a second run too).
    if (ui().busy.onboard) return;
    act(() => write('product.onboard', { product }), () => { ui().onboardPick = false; toast(`Tandem is onboarding ${product}. It is on the Ledger as Onboard ${product}.`); }, 'onboard');
    return;
  }
  // Builds 6.17.0 (docs.js): open a doc in Notes, Link a doc, unlink one Builds linked.
  const dOpen = t.closest('[data-doc-open]');
  if (dOpen) { ws.open({ app: 'notes', path: dOpen.getAttribute('data-doc-open') }).catch(() => toast('Notes is not on. Turn it on in Settings, Apps.', true)); return; }
  const dPick = t.closest('[data-doc-pick]');
  if (dPick) { const f = dPick.getAttribute('data-doc-pick'); ui().docPick = ui().docPick === f ? null : f; if (ui().docPick) readFolioDocs(); paint(); if (ui().docPick) { const q = document.getElementById('dc-q'); if (q) q.focus(); } return; }
  const dLink = t.closest('[data-doc-link]');
  if (dLink) { const f = dLink.getAttribute('data-doc-folder'); const path = dLink.getAttribute('data-doc-link'); act(() => setDocLink(f, path, true), () => { ui().docPick = null; if (ui().drafts) ui().drafts['docs:q'] = ''; toast('Linked. The doc shows this card in Notes.'); }, 'doc:' + f); return; }
  const dUn = t.closest('[data-doc-unlink]');
  if (dUn) { const f = dUn.getAttribute('data-doc-folder'); act(() => setDocLink(f, dUn.getAttribute('data-doc-unlink'), false), () => toast('Unlinked'), 'doc:' + f); return; }
  if (t.closest('[data-lane-start]')) { dropGo(); return; }
  // Noticed (Builds 6.1.0): start as a Quick change, send to Tasks, or dismiss.
  const obsStart = t.closest('[data-obs-start]');
  if (obsStart) {
    const id = obsStart.getAttribute('data-obs-start');
    const o = noticedList().find(x => x.id === id);
    act(async () => {
      const res = await write('observation.start', { id });
      try { await sendWork(ws, workOffer({ action: 'start.local', args: startArgsOf(o), res })); } catch (e) { /* Builds is optional */ }
      return res;
    }, () => toast('Started as a Quick change'), 'obs:' + id);
    return;
  }
  const obsTasks = t.closest('[data-obs-tasks]');
  if (obsTasks) {
    const id = obsTasks.getAttribute('data-obs-tasks');
    const o = noticedList().find(x => x.id === id);
    if (!o) return;
    act(async () => { await sendWork(ws, observationTask(o)); return write('observation.sent', { id }); }, () => sentToast(ws, { app: 'tasks', what: o.title || o.text || '' }), 'obs:' + id);
    return;
  }
  const obsDismiss = t.closest('[data-obs-dismiss]');
  if (obsDismiss) {
    const id = obsDismiss.getAttribute('data-obs-dismiss');
    act(() => write('observation.dismiss', { id }), null, 'obs:' + id);
    return;
  }
  // The software factory (Builds 6.2.0): Teach a gap, Publish a ready build (or all of them), see UI check shots,
  // approve a plan to build after an overlapping one.
  const teach = t.closest('[data-teach]');
  if (teach) {
    const id = teach.getAttribute('data-teach');
    const answer = (ui().drafts['teach:' + id] || '').trim();
    if (!answer) return;
    act(() => write('gap.answer', { id, answer }), () => { delete ui().drafts['teach:' + id]; toast('Saving your answer. Tandem writes it where it belongs.'); }, 'gap:' + id);
    return;
  }
  // Builds 6.5.0: build an epic's stories here (connector epic.build), and hide a live product's new line.
  const eb = t.closest('[data-epic-build]');
  if (eb) {
    const folder = eb.getAttribute('data-epic-build');
    act(() => write('epic.build', { folder }), r => toast(r && r.split ? 'Tandem is making the stories. They start building as soon as they exist.' : `Building ${r && r.started ? r.started.length : 0} stories, in order.`), 'epic:' + folder);
    return;
  }
  if (t.closest('[data-setup-hide]')) { S.view.hideSetup = true; saveViewNow(); toast('Setup hidden. Settings, Show tips again brings it back.'); paint(); return; }
  const od = t.closest('[data-onboard-dismiss]');
  if (od) { act(() => write('onboarding.dismiss', { product: od.getAttribute('data-onboard-dismiss') })); return; }
  const tr = t.closest('[data-try]');
  if (tr) { const folder = tr.getAttribute('data-try'); act(() => write('preview.open', { folder }), r => { if (r && r.status === 'starting') toast('Starting the app. Open the app shows here when it answers.'); }, 'try:' + folder); return; }
  const ts = t.closest('[data-try-stop]');
  if (ts) { const folder = ts.getAttribute('data-try-stop'); act(() => write('preview.stop', { folder }), () => toast('Stopping the app.'), 'try:' + folder); return; }
  const pub = t.closest('[data-publish]');
  if (pub) {
    const folder = pub.getAttribute('data-publish');
    const it = itemForFolder(folder);
    if (!it) return;
    const merging = (publishOf(it) || {}).mode === 'merge';
    const conf = merging
      ? { title: `${mergeLabel(it)}: ${it.id ? '#' + it.id + ' ' : ''}${it.title || folder}?`, body: 'Merges each branch into its target and pushes the target (never force). No PR, no team review, no CI before the merge.', ok: 'Merge' }
      : { title: `Publish ${it.id ? '#' + it.id + ' ' : ''}${it.title || folder}?`, body: 'Pushes each branch to its remote (never force), then opens the PR pages with the text filled in.', ok: 'Publish' };
    confirmOutside({ system: 'git', ...conf, items: publishItems(it) }).then(ok => {
      if (!ok) return;
      act(() => write('publish', { folder }), r => { if (r && r.mode === 'merge') toast('Merged. Tandem runs its retro.'); else { openPrs(r); toast('Published. Create each PR on the page that opened.'); } }, 'pub:' + folder);
    });
    return;
  }
  if (t.closest('[data-publish-all]')) {
    const list = ((S.D && S.D.items) || []).filter(readyClean);
    if (!list.length) return;
    const merges = list.filter(it => (publishOf(it) || {}).mode === 'merge').length;
    confirmOutside({ system: 'git', title: `Publish ${list.length} ready build${list.length === 1 ? '' : 's'}?`, body: `Each has passing checks and no review questions. Pushes every branch (never force), then opens the PR pages.${merges ? ` ${merges === list.length ? 'All merge' : merges + ' merge'} into their target with no PR (Settings, Factory).` : ''}`, items: list.map(it => (it.id ? '#' + it.id + ' ' : '') + (it.title || it.folder)), ok: 'Publish all' }).then(ok => {
      if (!ok) return;
      // Builds with draft code review comments in this browser stay out (connector 1.28.0 `skip`).
      // Builds 9.1.0: so do builds to check again first (sat a while, base moved, or the last check failed).
      const skip = ((S.D && S.D.items) || []).filter(it => it.kind === 'item' && (hasDrafts(it) || staleOf(it) || recheckFailed(it))).map(it => it.folder);
      act(() => write('publish.all', skip.length ? { skip } : {}), r => {
        for (const p of (r && r.published) || []) openPrs(p);
        toast(r && r.failed && r.failed.length ? `Published ${r.published.length}; ${r.failed.length} did not go through: ${r.failed.map(f => f.message).join(' ')}` : `Published ${(r && r.published.length) || 0}.`, !!(r && r.failed && r.failed.length));
      }, 'pub:all');
    });
    return;
  }
  const shot = t.closest('[data-ui-shot]');
  if (shot) {
    const k = shot.getAttribute('data-ui-shot');
    const key = 'shot:' + k;
    ui().open[key] = !ui().open[key];
    paint();
    if (ui().open[key]) {
      const [folder, file] = k.split('|');
      const want = [file, shot.getAttribute('data-ui-before'), shot.getAttribute('data-ui-diff')].filter(Boolean);
      ui().shots = ui().shots || {};
      for (const f of want) {
        if (ui().shots[folder + '|' + f]) continue;
        read('ui.image', { folder, file: f }).then(r => { ui().shots[folder + '|' + f] = r.dataUrl; paint(); }).catch(() => {});
      }
    }
    return;
  }
  const after = t.closest('[data-auto-after]');
  if (after) {
    const folder = after.getAttribute('data-auto-after');
    act(() => write('autopilot', { folder, action: 'approve-start', after: after.getAttribute('data-after') }), () => toast('Approved. It builds once the other one has its PR text.'), 'a:' + folder);
    return;
  }
  // Work items as the source (Builds 6.3.0): link, unlink, create in ADO, and the one-time notice.
  const keep = t.closest('[data-drop-keep]');
  if (keep) { ui().dropKeep = !!keep.checked; return; }
  if (t.closest('[data-ado-notice]')) { act(() => read('ado.notice.seen', {}), null); return; }
  const linkT = t.closest('[data-ado-link-toggle]');
  if (linkT) { const k = 'adolink:' + linkT.getAttribute('data-ado-link-toggle'); ui().open[k] = !ui().open[k]; paint(); return; }
  const linkB = t.closest('[data-ado-link]');
  if (linkB) {
    const folder = linkB.getAttribute('data-ado-link');
    const ado = (ui().drafts['adolink:' + folder] || linkB.getAttribute('data-was') || '').trim();
    if (!ado) { toast('Type the ADO work item number.', true); return; }
    act(() => write('item.link', { folder, ado }), () => { delete ui().open['adolink:' + folder]; toast('Linked to ADO #' + ado.replace(/^#|^AB#/i, '')); }, 'link:' + folder);
    return;
  }
  const unl = t.closest('[data-ado-unlink]');
  if (unl) {
    const folder = unl.getAttribute('data-ado-unlink');
    act(() => write('item.unlink', { folder }), () => toast('Unlinked. Nothing goes to ADO for it now.'), 'link:' + folder);
    return;
  }
  const cre = t.closest('[data-ado-create]');
  if (cre) {
    const folder = cre.getAttribute('data-ado-create');
    const it = itemForFolder(folder);
    if (!it) return;
    const type = it.lane === 'bug' ? 'Bug' : 'User Story';
    confirmOutside({ system: 'ado', title: `Create a ${type} in ADO for ${it.title || folder}?`, body: 'Creates one work item with this title, then links this build to it. Nothing else is sent.', items: [`${type}: ${it.title || folder}`], ok: 'Create and link' }).then(ok => {
      if (!ok) return;
      act(async () => {
        const made = await ws.connectors.call('ado', 'workitem.create', { type, title: String(it.title || folder).slice(0, 255), fields: { description: `From Workshop work item ${it.id || folder}.` } }, { confirm: true });
        return write('item.link', { folder, ado: String(made.id) });
      }, r => toast('Created and linked: ADO #' + (r && r.ado)), 'link:' + folder);
    });
    return;
  }
  if (t.closest('[data-lane-done]')) { ui().laneDone = !ui().laneDone; paint(); return; }
  if (t.closest('[data-lane-delivered]')) { ui().laneDelivered = !ui().laneDelivered; paint(); return; }
  // After Publish (connector 1.28.0): push the fix Tandem committed, after the git confirm.
  const pf = t.closest('[data-push-fix]');
  if (pf) {
    const folder = pf.getAttribute('data-push-fix'), repo = pf.getAttribute('data-repo');
    const it = itemForFolder(folder);
    const row = it && (it.pr || []).find(r => r.repo === repo);
    confirmOutside({ system: 'git', title: `Push Tandem's fix for ${repo}?`, body: 'Pushes the fix commit on top of the published branch (never force). CI runs again on the PR.', items: [`${repo}: ${(row && row.branch) || '?'}`], ok: 'Push' }).then(ok => {
      if (!ok) return;
      act(() => write('push', { folder, repo }), () => toast('Pushed. CI runs again on the PR.'), 'pushfix:' + folder + ':' + repo);
    });
    return;
  }
  // Merged and linked to ADO: set the ADO item to Resolved (your team: merged to main, slated for a release).
  const rs = t.closest('[data-ado-resolve]');
  if (rs) {
    const folder = rs.getAttribute('data-ado-resolve'), id = Number(rs.getAttribute('data-ado'));
    confirmOutside({ system: 'ado', title: `Resolve ADO #${id}?`, body: 'Sets the ADO work item to Resolved: merged to main and slated for a release.', items: [`#${id}: Resolved`], ok: 'Resolve' }).then(ok => {
      if (!ok) return;
      act(async () => {
        const w = await ws.connectors.call('ado', 'workitem.get', { id });
        return ws.connectors.call('ado', 'workitem.update', { id, rev: w.rev, changes: { state: 'Resolved' } }, { confirm: true });
      }, () => { ui().resolved = { ...(ui().resolved || {}), [folder]: true }; toast(`ADO #${id} is Resolved.`); }, 'resolve:' + folder);
    });
    return;
  }
  if (t.closest('[data-ado-toggle]')) { ui().dropPick = !ui().dropPick; paint(); if (ui().dropPick) focusFirst('#ln-adoq'); return; }
  const adoPick = t.closest('[data-ado-pick]');
  if (adoPick) {
    // From ADO: the item fills the drop box (number and title) and picks its kind; Start runs it.
    const it = pickable().find(x => x.id === adoPick.getAttribute('data-ado-pick'));
    if (it) {
      ui().drafts['lanes:drop'] = `#${it.id} ${it.title}`;
      ui().dropAdo = { id: it.id, type: it.type };
      ui().dropKind = kindOfAdoType(it.type); ui().dropGuess = ui().dropKind;
      ui().dropPick = false; delete ui().drafts['lanes:adoq'];
      paint(); focusFirst('#ln-drop');
    }
    return;
  }
  const orun = t.closest('[data-open-run]');
  if (orun) { openRun(orun.getAttribute('data-open-run')); return; }
  const stp = t.closest('[data-step]');
  if (stp && ui().run) { ui().step[ui().run] = stp.getAttribute('data-step'); paint(); return; }
  const wk = t.closest('[data-walk]');
  if (wk) { walk(wk.getAttribute('data-walk')); return; }
  const ic = t.closest('[data-inbox-chip]');
  // Builds 6.0.0: the Inbox is gone; its PRs chip is Lanes' Review card.
  if (ic) { if (ic.getAttribute('data-inbox-chip') === 'prs') { loadInbox(false); ui().laneSel = 'reviews'; ui().laneDetails = 'reviews'; } setTab('lanes'); return; }
  const pk = t.closest('[data-peek]');
  if (pk) { const k = pk.getAttribute('data-peek'); ui().open[k] = pk.hasAttribute('aria-expanded') ? pk.getAttribute('aria-expanded') !== 'true' : !ui().open[k]; paint(); return; }
  const sbt = t.closest('[data-sb-toggle]');
  if (sbt) { const k = 'sb:' + sbt.getAttribute('data-sb-toggle'); ui().open[k] = !ui().open[k]; paint(); if (ui().open[k]) focusFirst(`[data-draft="${CSS.escape(k)}"]`); return; }
  const sbg = t.closest('[data-sendback]');
  if (sbg) { sendBack(sbg.getAttribute('data-sendback')); return; }
  const dck = t.closest('[data-docs-check]');
  if (dck) {
    const folder = dck.getAttribute('data-docs-check');
    const path = String(ui().drafts['dc:' + folder] || '').trim();
    if (!/^[^\s`'"<>|;&]{1,300}$/.test(path)) { toast('Type the path of the doc to fact-check, like docs/run-locally.md.', true); return; }
    act(() => write('run', { folder, command: '/check-docs ' + path }), () => toast('Fact-checking ' + path + ' in a new session'), folder);
    return;
  }
  const ff = t.closest('[data-filter-flow]');
  if (ff) { ui().flow = ff.getAttribute('data-filter-flow') || 'all'; paint(); return; }
  const bit = t.closest('[data-board-item]');
  if (bit) { setTab('board'); routeBoard('item/' + bit.getAttribute('data-board-item')); return; }
  const oit = t.closest('[data-open-item]');
  if (oit) { openKey(oit.getAttribute('data-open-item')); return; }
  const odoc = t.closest('[data-open-doc]');
  if (odoc) { openRun(odoc.getAttribute('data-open-doc')); return; }
  const ochat = t.closest('[data-open-chat]');
  if (ochat) { openChat('chat/' + ochat.getAttribute('data-open-chat')); return; }
  const crun = t.closest('[data-close-run]');
  if (crun) { setTab(crun.getAttribute('data-close-run')); return; }
  const fp = t.closest('[data-filter-project]');
  if (fp) { setProjectFilter(fp.getAttribute('data-filter-project')); return; }
  if (t.closest('[data-projects-open]')) { closeOverlays(); ui().projects = true; paint(); return; }
  if (t.closest('[data-repos-open]')) { openRepos(); return; }
  const dst = t.closest('[data-doc-start]');
  if (dst) { startFromDoc(dst.getAttribute('data-doc-start'), dst.getAttribute('data-doc-flow') || 'feature'); return; }
  const dnote = t.closest('[data-doc-note]');
  if (dnote) {
    const it = itemForFolder(dnote.getAttribute('data-doc-note')); const d = it && S.files[it.folder + '/findings.md'];
    if (d && d.text) { noteOf(it.title, d.text); if (it.kind === 'spike') act(() => closeSpike(it.folder, closedWith('saved as a note')), null, it.folder); }
    return;
  }
  const sclose = t.closest('[data-spike-close]');
  if (sclose) {
    const f = sclose.getAttribute('data-spike-close');
    const how = sclose.getAttribute('data-close-how') || 'nothing more to do';
    act(() => closeSpike(f, closedWith(how)), () => toast(how === 'nothing more to do' ? 'Closed.' : `Closed: ${how}.`), f);
    return;
  }
  const dnotes = t.closest('[data-docs-notes]');
  if (dnotes) { saveDocToNotes(dnotes.getAttribute('data-docs-notes')); return; }
  if (t.closest('[data-proj-new]')) { openProject(null); return; }
  const pe = t.closest('[data-proj-edit]');
  if (pe) { openProject(pe.getAttribute('data-proj-edit')); return; }
  const pc = t.closest('[data-proj-color]');
  if (pc && ui().project) { ui().project.color = pc.getAttribute('data-proj-color'); paint(); return; }
  if (t.closest('[data-proj-save]')) { saveProject(); return; }
  if (t.closest('[data-proj-delete-ask]') && ui().project) { ui().project.confirmDelete = true; paint(); return; }
  const pdel = t.closest('[data-proj-delete]');
  if (pdel) { deleteProject(pdel.getAttribute('data-proj-delete')); return; }
  const mv = t.closest('[data-move]');
  if (mv) { closeOverlays(); ui().move = { folder: mv.getAttribute('data-move'), busy: false, error: null }; paint(); return; }
  const mvt = t.closest('[data-move-to]');
  if (mvt && ui().move) { moveRun(ui().move.folder, mvt.getAttribute('data-move-to')); return; }

  if (t.closest('[data-settings]')) { ws.open({ app: 'settings' }).catch(() => {}); return; }
  if (t.closest('[data-cfg-open]')) { openSettings(); return; }
  if (t.closest('[data-open-guide]')) { openChat('guide').catch(() => ws.toast('Turn Chat on in Settings, Apps, to see the guide.', { kind: 'warn' })); return; }
  const so = t.closest('[data-start-open]');
  if (so) { openStart(so.getAttribute('data-start-open')); return; }
  if (t.closest('[data-start-go]')) { startGo(); return; }
  const fl = t.closest('[data-flow]');
  if (fl && ui().start) { ui().start.flow = fl.getAttribute('data-flow') || null; ui().start.error = null; paint(); focusFirst(ui().start.flow ? '.start-first' : '.fcard'); return; }
  const ssrc = t.closest('[data-start-src]');
  if (ssrc && ui().start) { ui().start.src = ssrc.getAttribute('data-start-src'); ui().start.error = null; paint(); focusFirst('.start-first'); return; }
  for (const [attr, k] of [['data-start-size', 'size'], ['data-start-type', 'type'], ['data-start-timebox', 'timebox']]) {
    const b = t.closest(`[${attr}]`);
    if (b && ui().start) { ui().start[k] = b.getAttribute(attr); ui().start.error = null; paint(); if (k !== 'timebox') focusFirst('.start-first'); return; }
  }
  if (t.closest('[data-drop-handoff]')) { ui().dropKind = 'handoff'; paint(); focusFirst('#ln-drop'); return; }
  if (t.closest('[data-repo-open]')) { openRepo(); return; }
  if (t.closest('[data-repo-go]')) { repoGo(); return; }
  const gb = t.closest('[data-guide]');
  if (gb) { draftGuide(gb.getAttribute('data-guide')); return; }
  if (t.closest('[data-rv-open]')) { openPaste(); return; }
  if (t.closest('[data-rv-go]')) { startReview(ui().drafts['rv:url'] || ''); return; }
  const rvu = t.closest('[data-rv-url]');
  if (rvu) { startReview(rvu.getAttribute('data-rv-url'), rvu.hasAttribute('data-rv-again')); return; }
  if (t.closest('[data-rv-inbox]')) { loadInbox(true); return; }
  if (t.closest('[data-rv-all]')) { reviewAll(); return; }
  const rvq = t.closest('[data-rv-q]');
  if (rvq) { queueAction(rvq.getAttribute('data-rv-q')); return; }
  const dm = t.closest('[data-dismiss]');
  if (dm) { act(() => read('session.dismiss', { session: dm.getAttribute('data-dismiss') })); return; }
  const ac = t.closest('[data-ai-check]');
  if (ac) { act(() => read('refresh'), () => toast('Checked opencode for AI providers.'), 'ai'); return; }
  if (t.closest('[data-cfg-save]')) { saveSettings(); return; }
  if (t.closest('[data-close-sheet]')) { closeOverlays(); paint(); return; }
  const fm = t.closest('[data-file-mode]');
  if (fm && ui().file) { ui().file.mode = fm.getAttribute('data-file-mode'); ui().file.saved = false; paint(); if (ui().file.mode === 'edit') focusFirst('.doc-edit'); return; }
  if (t.closest('[data-file-save]')) { saveFile(); return; }
  if (t.closest('[data-file-revert]') && ui().file) { delete ui().drafts[fileDraftKey(ui().file)]; paint(); return; }
  if (t.closest('[data-file-reload]')) { reloadFile(); return; }
  if (t.closest('[data-file-keep]') && ui().file) { ui().file.confirmClose = false; paint(); return; }
  if (t.closest('[data-file-discard]')) { closeOverlays(true); paint(); return; }
  if (t.closest('[data-open-notebook]') && ui().file) {
    const f = ui().file;
    if (fileDirty(f)) { toast('Save or revert your changes first.', true); return; }
    closeOverlays(true); paint();
    ws.open({ app: 'notes', path: notebookRoute(f.folder, f.name) }).catch(() => toast("Couldn't open Notes.", true));
    return;
  }
  const fb = t.closest('[data-file]');
  if (fb) { openFile(fb.getAttribute('data-file'), fb.getAttribute('data-name'), fb.getAttribute('data-mode')); return; }
  const rm = t.closest('[data-remove]');
  if (rm) {
    closeOverlays(); ui().remove = rm.getAttribute('data-remove'); paint();
    const box = app.querySelector('.sheet input[data-draft^="rm:"]'); if (box) box.focus();
    return;
  }
  const rg = t.closest('[data-remove-go]');
  if (rg) {
    const folder = rg.getAttribute('data-remove-go');
    rg.disabled = true;
    act(() => write('remove', { folder, confirm: (ui().drafts['rm:' + folder] || '').trim() }), () => {
      toast('Deleted .work/' + folder);
      ui().remove = null; delete ui().drafts['rm:' + folder];
    }).then(() => { rg.disabled = false; });
    return;
  }
  if (t.closest('.walk [data-hot="a"]') && t.closest('[data-run], [data-auto]')) walkDone();
  const run = t.closest('[data-run]');
  if (run) {
    const folder = run.getAttribute('data-run'), command = run.getAttribute('data-cmd');
    act(() => write('run', { folder, command }), () => toast('Started ' + command), folder);
    return;
  }
  const ap = t.closest('[data-auto]');
  if (ap) {
    const folder = ap.getAttribute('data-auto'), action = ap.getAttribute('data-act');
    act(() => write('autopilot', { folder, action }), r => { if (/^(start|approve-start|resume)$/.test(action)) toast(r && r.queued ? 'Queued: it starts when a running build finishes' : 'Autopilot started'); }, 'a:' + folder);
    return;
  }
  const pm = t.closest('[data-perm]');
  if (pm) { act(() => write('answer', { kind: 'permission', id: pm.getAttribute('data-perm'), reply: pm.getAttribute('data-answer') })); return; }
  const qs = t.closest('[data-qsend]');
  if (qs) { sendQuestion(qs.getAttribute('data-qsend')); return; }
  const qr = t.closest('[data-qreject]');
  if (qr) { act(() => write('answer', { kind: 'question', id: qr.getAttribute('data-qreject'), reject: true })); return; }
  const rp = t.closest('[data-reply]');
  if (rp) { sendReply(rp.getAttribute('data-reply')); return; }
  const ab = t.closest('[data-abort]');
  if (ab) { act(() => write('abort', { session: ab.getAttribute('data-abort') }), () => toast('Stopping')); return; }
  const tm = t.closest('[data-term]');
  if (tm) { const session = tm.getAttribute('data-term'); act(() => read('terminal', session ? { session } : {}), () => toast('Opened a terminal')); return; }
  if (t.closest('[data-alerts]') && S.canNotify) { Notification.requestPermission().then(schedule, () => {}); return; }
  if (t.closest('[data-refresh]')) act(() => read('refresh'));
});
listen('toggle', ev => {
  const k = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-key');
  if (k) ui().open[k] = ev.target.open;
}, true);
listen('input', ev => {
  const k = ev.target.getAttribute('data-draft');
  if (k) ui().drafts[k] = ev.target.value;
  if (k === 'lanes:adoq' || k === 'docs:q') schedule();
  if (k === 'lanes:drop') {
    // The kind picker shows once there is text, preset to the guess; repaint only when that changes.
    if (!ev.target.value.trim()) ui().dropKind = null;
    const g = ev.target.value.trim() ? (ui().dropKind || guessKind(ev.target.value)) : '';
    if (g !== (ui().dropGuess || '')) { ui().dropGuess = g; schedule(); }
  }
  if (k && k.startsWith('file:') && ui().file) {
    const dirty = fileDirty(ui().file), f = ui().file;
    const save = app.querySelector('[data-file-save]'), rev = app.querySelector('[data-file-revert]'), st = app.querySelector('[data-file-state]');
    if (save) save.disabled = !dirty || !!fileLock(f) || f.saving;
    if (rev) rev.hidden = !dirty;
    if (st) st.textContent = dirty ? 'Unsaved changes' : '';
    f.saved = false;
  }
  if (k && k.startsWith('rm:')) {
    const go = app.querySelector('[data-remove-go]');
    if (go) go.disabled = ev.target.value.trim() !== go.getAttribute('data-confirm');
  }
});
listen('change', ev => {
  if (ev.target.hasAttribute('data-lane-kind')) { ui().dropKind = ev.target.value; paint(); return; }
  if (ev.target.hasAttribute('data-start-project') && ui().start) { ui().start.project = ev.target.value; return; }
  if (ev.target.hasAttribute('data-proj-folder') && ui().project) { ui().project.folder = ev.target.value; return; }
  if (ev.target.hasAttribute('data-repo-cat')) {
    ui().drafts['repo:category'] = ev.target.value;
    if (ui().repo) ui().repo.error = null;
    paint();
    if (ev.target.value === NEW_CATEGORY) focusFirst('.repo-newcat');
    return;
  }
  if (ev.target.tagName === 'SELECT' && ev.target.getAttribute('data-draft')) { ui().drafts[ev.target.getAttribute('data-draft')] = ev.target.value; return; }
  if (ev.target.type === 'checkbox' && ui().settings) {
    if (ev.target.hasAttribute('data-cfg-enabled')) { ui().settings.enabled = ev.target.checked; return; }
    const p = ev.target.getAttribute('data-cfg');
    if (p) { ui().drafts['cfg:' + p] = ev.target.checked; return; }
  }
  const id = ev.target.getAttribute('data-qpick');
  if (!id) return;
  const i = +ev.target.getAttribute('data-qi');
  const p = ui().picks[id] = ui().picks[id] || {};
  const form = ev.target.closest('[data-qform]');
  p[i] = [...form.querySelectorAll(`input[name="${CSS.escape(ev.target.name)}"]:checked`)].map(x => x.value);
});
document.addEventListener('keydown', ev => {
  const overlay = ui().menu || ui().remove || ui().file || ui().settings || ui().start || ui().repo || ui().repos || ui().project || ui().projects || ui().move;
  if (ev.key === 'Escape' && overlay) { closeOverlays(); paint(); return; }
  // Go through them: keys for the row in view, unless you are typing.
  if (!ui().walk || overlay || ui().tab !== 'inbox' || ui().run || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const tg = ev.target;
  if (tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable)) return;
  const k = ev.key.toLowerCase();
  const press = key => { const b = app.querySelector(`.walk [data-hot="${key}"]`); if (b && !b.disabled) { ev.preventDefault(); b.click(); } };
  if (ev.key === 'Escape') { ev.preventDefault(); walk('stop'); }
  else if (k === 'n' || ev.key === 'ArrowRight') { ev.preventDefault(); walk('next'); }
  else if (k === 'p' || ev.key === 'ArrowLeft') { ev.preventDefault(); walk('prev'); }
  else if (k === 'a') press('a');
  else if (k === 's') press('s');
  else if (k === 'o') press('o');
});
listen('keydown', ev => {
  const dk = ev.target.getAttribute && ev.target.getAttribute('data-draft');
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && dk && dk.startsWith('file:')) { ev.preventDefault(); saveFile(); return; }
  if (ev.key === 'Enter' && dk && dk.startsWith('cfg:')) { ev.preventDefault(); saveSettings(); return; }
  if (ev.key === 'Enter' && !ev.shiftKey && dk === 'lanes:drop') { ev.preventDefault(); dropGo(); return; }
  if (ev.key === 'Enter' && (dk === 'start:id' || dk === 'start:title' || dk === 'start:target')) { ev.preventDefault(); startGo(); return; }
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && dk && dk.startsWith('sb:')) { ev.preventDefault(); sendBack(dk.slice(3)); return; }
  if (ev.key === 'Enter' && dk && dk.startsWith('dc:')) { ev.preventDefault(); const b = app.querySelector(`[data-docs-check="${CSS.escape(dk.slice(3))}"]`); if (b) b.click(); return; }
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && dk && dk.startsWith('start:')) { ev.preventDefault(); startGo(); return; }
  if (ev.key === 'Enter' && dk && dk.startsWith('repo:')) { ev.preventDefault(); repoGo(); return; }
  if (ev.key === 'Enter' && dk && dk.startsWith('ship:add:')) { ev.preventDefault(); addShipFlow(dk.slice(9)); return; }
  if (ev.key === 'Enter' && dk === 'my:add') { ev.preventDefault(); myAdd(ev.target); return; }
  if (ev.key === 'Enter' && dk === 'rv:url') { ev.preventDefault(); startReview(ev.target.value); return; }
  if (ev.key === 'Enter' && (dk === 'proj:name' || dk === 'proj:baseBranch')) { ev.preventDefault(); saveProject(); return; }
  if (ev.key === 'Enter' && dk && dk.startsWith('rm:')) {
    ev.preventDefault();
    const go = app.querySelector('[data-remove-go]');
    if (go && !go.disabled) go.click();
    return;
  }
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && ev.target.getAttribute('data-sid')) {
    ev.preventDefault();
    sendReply(ev.target.getAttribute('data-sid'));
  }
});

/* ---------- palette commands ---------- */
ws.commands.register({ id: 'refresh', title: 'Refresh work items' });
ws.commands.register({ id: 'start', title: 'Start work' });
ws.commands.register({ id: 'repo', title: 'Add a repo' });
ws.commands.register({ id: 'project', title: 'New project' });
ws.commands.register({ id: 'pr-review', title: 'Review a pull request' });
ws.on('command', ({ id }) => {
  if (id === 'refresh') act(() => read('refresh'));
  // Builds 6.0.0: Start work is the drop box.
  if (id === 'start') { setTab('lanes'); focusFirst('#ln-drop'); }
  if (id === 'repo' && S.connector && S.connector.state === 'ready') openRepo();
  if (id === 'project' && S.D && S.D.projects) openProject(null);
  if (id === 'pr-review' && S.connector && S.connector.state === 'ready') { setTab('reviews'); openPaste(); }
});

/* ---------- start ---------- */
document.addEventListener('visibilitychange', () => { if (!document.hidden) fetchSoon(); });
// Builds 6.13.0: the open card's popup shows what opencode is doing right now (live.js). Every 2.5 s while that
// session works; once when it is idle (what it did last).
var liveBusy = false; // eslint-disable-line no-var -- paint() may call pollLive before this line runs
function openLiveSession() {
  const k = ui().laneSel || '';
  // Builds 9.0.0: a run open in place in the list counts as open, as does the details panel.
  if (!k || S.ui.tab !== 'lanes' || !app.querySelector('.ln-panel, .lg-item.on')) return null;
  if (k.startsWith('session:')) return { sid: k.slice(8), busy: true };
  if (k.startsWith('onboard:')) {
    const o = ((S.D && S.D.onboarding) || []).find(x => x && 'onboard:' + String(x.product || '').toLowerCase() === k);
    return o && o.session ? { sid: o.session, busy: isBusy(S.L && S.L.sessions ? S.L.sessions[o.session] : null) } : null;
  }
  const it = itemForFolder(k);
  const ses = it ? itemSession(it) : null;
  return ses && ses.id ? { sid: ses.id, busy: isBusy(ses) } : null;
}
async function pollLive(force) {
  const o = openLiveSession();
  if (!o || liveBusy || document.hidden || !(S.connector && S.connector.state === 'ready')) return;
  S.liveFeed = S.liveFeed || {};
  const f = S.liveFeed[o.sid];
  if (f && !force && (Date.now() - f.at < 2400 || (!o.busy && !f.busy))) return;
  liveBusy = true;
  try {
    const r = await read('chat.messages', { session: o.sid });
    const next = pickLive(r);
    if (next) { S.liveFeed[o.sid] = next; schedule(); }
  } catch { S.liveFeed[o.sid] = { busy: false, activity: '', think: '', tools: [], text: '', at: Date.now() }; } finally { liveBusy = false; }
}
setInterval(() => { pollLive(); }, 2500);
setInterval(() => { if (!document.hidden) schedule(); }, 30000); // keep "x min ago" fresh
schedule();
await loadStatus();
await fetchState();
loadInbox(false); // for the sidebar count; never blocks the page

// Test hook (tests/e2e.py): the state the page draws from.
window.__agents = { S, refetch: fetchState };
