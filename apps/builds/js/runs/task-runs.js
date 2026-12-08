/* Tasks and its agents (Builds 6.23.0): which runs were started from a task in Tasks, and where each one is.

   A task stays a to-do: you may send all of it, or only a part (a step, a question), to the agents, as many times as
   you like, and the task is done when you say so. Builds keeps the link in its own collection `task-runs`
   (builds.task-runs v1): items {id: <run key>, task: <Tasks task id>, part: <what was sent, first line>, folder,
   session, at}. The summary's `tasks` card tells Tasks where each run is: one row per run, {id: <task id>, title:
   <the part>, note: "<station> · <state>", route: <Builds address>, flag: 'urgent' when it waits on you, station,
   state, file: <the document to preview>, folder}. No DOM: tested in Node. */

export const COLLECTION = 'task-runs';
export const SCHEMA = 'builds.task-runs';
export const VERSION = 1;
export const MAX_LINKS = 300;
export const blank = () => ({ schema: SCHEMA, version: VERSION, rev: 0, items: [], deleted: {} });
export const readable = env => !env || (env.schema === SCHEMA && env.version === VERSION && Array.isArray(env.items));

const TASK = /^[A-Za-z0-9_-]{1,64}$/;
/** A task id from a route's query (`?task=<id>`), or ''. */
export const cleanTask = v => (TASK.test(String(v || '')) ? String(v) : '');

/** The links, newest first. */
export function linksOf(env) {
  if (!env || !readable(env)) return [];
  return env.items.filter(i => i && cleanTask(i.task)).sort((a, b) => (b.at || 0) - (a.at || 0));
}

/** A copy with a new link for a run started from a task, from what the start answered ({id, folder, session}). */
export function withRun(env, { task, part, res, now = Date.now(), claim = '', send = '' }) {
  const t = cleanTask(task);
  if (!t) return null;
  const r = res || {};
  const folder = typeof r.folder === 'string' ? r.folder : '';
  const session = typeof r.session === 'string' ? r.session : '';
  const id = folder || (session ? 'session:' + session : (r.id != null ? 'id:' + r.id : 't:' + now));
  const next = structuredClone(env || blank());
  next.items = next.items.filter(i => i.id !== id && !(claim && i.id === claim));
  next.items.push({ id, task: t, part: String(part || '').split('\n')[0].trim().slice(0, 160), folder, session, ...(r.id != null ? { itemId: String(r.id) } : {}), ...(send ? { sendId: String(send).slice(0, 40) } : {}), at: now });
  if (next.items.length > MAX_LINKS) next.items = next.items.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, MAX_LINKS);
  return next;
}

/* Builds 8.6.0: sends from Tasks (Tasks' `agent-sends`, Card sort's G and Quick add's Ctrl+Enter) start here in the
   background. A send is claimed first with a placeholder link {id: 'send:<id>', task, part, sendId, at}, so a second
   Builds window never starts it again; the run's link replaces it, or it gets `error` when the start failed. */
const SEND = /^[A-Za-z0-9_-]{1,40}$/;
/** A send from Tasks we can start: {id, task, text, part, at}, or null. */
export function cleanSend(s, now = Date.now()) {
  if (!s || !SEND.test(String(s.id || '')) || !cleanTask(s.task) || typeof s.text !== 'string' || !s.text.trim()) return null;
  const at = Number(s.at) || 0;
  if (now - at > 864e5) return null;
  return { id: s.id, task: s.task, text: s.text.slice(0, 8000), part: String(s.part || '').slice(0, 160), at };
}
/** Whether this send was claimed already (a placeholder or a run carries its id). */
export const claimed = (env, sendId) => readable(env) && !!env && env.items.some(i => i && i.sendId === sendId);
/** A copy with the placeholder that claims a send. */
export function withClaim(env, send, now = Date.now()) {
  const next = structuredClone(readable(env) && env ? env : blank());
  next.items.push({ id: 'send:' + send.id, task: send.task, part: send.part || send.text.split('\n')[0].slice(0, 160), folder: '', session: '', sendId: send.id, at: now });
  return next;
}
/** A copy where the send's placeholder says why it could not start. */
export function withSendError(env, sendId, error) {
  const next = structuredClone(readable(env) && env ? env : blank());
  for (const i of next.items) if (i.id === 'send:' + sendId) i.error = String(error || 'Could not start').slice(0, 120);
  return next;
}

/** A link's folder: its own, else the folder its session made, else the item with its ADO or local id. */
export function folderOf(link, { sessions = {}, items = [] } = {}) {
  if (link.folder) return link.folder;
  const s = link.session && sessions[link.session];
  if (s && s.folder) return s.folder;
  if (link.itemId) { const it = items.find(x => String(x.id) === link.itemId); if (it) return it.folder; }
  return '';
}

/* Builds 8.7.0: the run panel's fields (main.js runDetail), carried onto the row when the floor has them. A run that
   finished keeps its steps (all done) but no session or controls. */
function detailOf(w, l, finished) {
  const out = {};
  if (w && Array.isArray(w.steps) && w.steps.length) out.steps = finished ? w.steps.map(s => ({ n: s.n, st: 'done' })) : w.steps;
  if (finished) return out;
  if (w && w.what) out.what = w.what;
  const session = (w && w.session) || l.session || '';
  if (session) out.session = session;
  if (w && w.busy) out.busy = true;
  if (w && w.since) out.since = w.since;
  if (w && w.pause) out.pause = w.pause;
  if (w && w.resume) out.resume = w.resume;
  return out;
}
const WORD = { run: 'Working', gate: 'Waiting on you', stuck: 'Stopped', idle: 'Waiting', done: 'Done', starting: 'Starting' };
/**
 * The `tasks` card's rows. `where`: folder or 'session:<id>' -> {station, state, file} from the floor; `done`: folders
 * finished. A run the floor no longer has and that never finished drops out after a day.
 */
export function taskRows(links, { where = new Map(), done = new Set(), sessions = {}, items = [], now = Date.now() } = {}) {
  const rows = [];
  for (const l of links) {
    const folder = folderOf(l, { sessions, items });
    const w = (folder && where.get(folder)) || (l.session && where.get('session:' + l.session)) || null;
    const finished = !!folder && done.has(folder);
    if (!w && !finished && now - (l.at || 0) > 864e5) continue;
    const state = finished ? 'done' : w ? w.state : l.error ? 'stuck' : 'starting';
    const station = finished ? 'Done' : w ? w.station : l.error ? 'Could not start' : 'Starting';
    rows.push({ id: l.task, title: l.part || 'Agent run', note: [station, WORD[state]].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ').slice(0, 80),
      route: folder || '', ...(state === 'gate' ? { flag: 'urgent' } : {}), station: String(station || '').slice(0, 40), state, folder, file: (w && w.file) || '', at: l.at || 0,
      ...(l.sendId ? { send: l.sendId } : {}), ...detailOf(w, l, finished) });
  }
  return rows.slice(0, 100);
}
