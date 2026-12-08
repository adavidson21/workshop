// My list (Builds 9.4.0, Ledger review pick 1A): your own to-dos as one group on the Ledger, so Agents is the one place
// for everything you act on. The list stays Tasks' data: Builds reads Tasks' `tasks` summary card (its 50 highest
// ranked open tasks) and changes it only through accepted handoffs (docs/handoffs.md): `task` to add one, `done` to
// tick one off (Tasks 13.7.0). Send to agents starts a run from the to-do and links it, as a send from Tasks does.
// HTML strings from S, no DOM: tested in Node.
import { S } from './state.js';
import { h } from './view.js';

export const SHOW = 8;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** The open to-dos from Tasks' summary envelope (its `tasks` card), or null when Tasks has published none. */
export function myListOf(env) {
  const cards = env && Array.isArray(env.items) ? env.items : null;
  const card = cards && cards.find(c => c && c.id === 'tasks' && c.kind === 'list');
  if (!card || !Array.isArray(card.rows)) return null;
  return { count: Number.isInteger(card.count) ? card.count : card.rows.length,
    rows: card.rows.filter(r => r && ID.test(String(r.id || '')) && typeof r.title === 'string').map(r => ({ id: r.id, title: r.title.slice(0, 300) })) };
}

/** The rows to show: what Tasks published, less what you just ticked here, plus what you just added (until Tasks
 *  publishes them). */
export function myRows() {
  const m = S.myList || { rows: [], count: 0 };
  const ticked = (S.ui.myTicked) || {};
  const have = new Set(m.rows.map(r => r.title.toLowerCase()));
  const added = ((S.ui.myAdded) || []).filter(a => !have.has(a.title.toLowerCase())).map(a => ({ id: '', title: a.title, pending: true }));
  return [...added, ...m.rows.filter(r => !ticked[r.id])];
}

/** The task's run, when it was sent to the agents (Builds' task-runs links). */
function runOfTask(id) {
  const links = S.taskRuns && S.taskRuns.links;
  if (!links || !id) return null;
  return (Array.isArray(links) ? links : []).find(l => l && l.task === id) || null;
}

function rowHtml(r) {
  if (r.pending) return `<li class="lg-todo pending"><span class="lg-tbox" aria-hidden="true"></span><span class="lg-tt">${h(r.title)}</span><span class="dim lg-tnote">Adding…</span></li>`;
  const run = runOfTask(r.id);
  const busy = S.ui.busy && S.ui.busy['my:' + r.id];
  return `<li class="lg-todo"><input type="checkbox" class="lg-tbox" data-my-done="${h(r.id)}" aria-label="Done: ${h(r.title)}">` +
    `<button type="button" class="lg-tt lnk plain" data-my-open="${h(r.id)}" title="Open it in Tasks">${h(r.title)}</button>` +
    (run ? `<span class="dim lg-tnote">With the agents</span>` : `<button type="button" class="btn ghost lg-tsend" data-my-send="${h(r.id)}"${busy ? ' disabled' : ''} title="Starts a run from this to-do, as the drop box would">${busy ? 'Sending…' : 'Send to agents'}</button>`) + '</li>';
}

/** The My list group: the first few to-dos, a box to add one (Enter), and the rest in Tasks. */
export function myListHtml() {
  if (!S.myList && !(S.ui.myAdded || []).length) return '';
  const rows = myRows();
  const total = (S.myList ? S.myList.count : 0) - Object.keys(S.ui.myTicked || {}).length + rows.filter(r => r.pending).length;
  const more = Math.max(0, total - SHOW);
  const draft = (S.ui.drafts && S.ui.drafts['my:add']) || '';
  return `<details class="lg-group lg-g-my"${openAttr('lg:my', true)}><summary><h2>My list <span class="lg-n">${Math.max(0, total)}</span></h2></summary>` +
    `<ul class="lg-todos" role="list">${rows.slice(0, SHOW).map(rowHtml).join('')}</ul>` +
    `<label class="lg-tadd"><span class="sr-only">Add a to-do</span><input type="text" data-draft="my:add" data-my-add="1" maxlength="300" placeholder="Add a to-do and press Enter" value="${h(draft)}"></label>` +
    (more ? `<button type="button" class="lnk plain lg-tmore" data-my-all="1">${more} more in Tasks</button>` : '') + '</details>';
}
function openAttr(key, dflt) {
  const v = S.ui.open && Object.prototype.hasOwnProperty.call(S.ui.open, key) ? S.ui.open[key] : dflt;
  return ` data-key="${h(key)}"` + (v ? ' open' : '');
}

/** The accepted offer that adds a to-do in Tasks. */
export function addOffer(title, now = new Date()) {
  const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) return null;
  const key = now.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
  return { id: `h_my_${key}`, to: 'tasks', date: now.toISOString().slice(0, 10), createdAt: now.toISOString(), text: t, accepted: true,
    payload: { kind: 'task', title: t }, source: { app: 'builds', id: `my-${key}` } };
}

/** The accepted offer that ticks a to-do off in Tasks (Tasks 13.7.0). */
export function doneOffer(id, title, now = new Date()) {
  if (!ID.test(String(id || ''))) return null;
  return { id: `h_done_${id}_${now.getTime().toString(36)}`.slice(0, 200), to: 'tasks', date: now.toISOString().slice(0, 10), createdAt: now.toISOString(), text: String(title || id).slice(0, 300), accepted: true,
    payload: { kind: 'done', task: id }, source: { app: 'builds', id: `done-${id}` } };
}
