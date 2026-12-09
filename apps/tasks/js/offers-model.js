/* Tasks: every-sprint tasks other apps offer (Workshop docs/handoffs.md, Receivers). Pure functions with no DOM,
   so Node tests can import them (test/offers.test.mjs).

   Another app writes offers to its own `handoffs` collection. Tasks reads the
   ones addressed to it with payload.kind 'every-sprint', shows them in the Day view's settings, and the person
   accepts or dismisses each. Accepting adds an every-sprint item marked `from: {app, id}`; a later offer with the
   same source updates that item instead of adding another. What was handled is kept in Tasks' own data
   (dayplan/settings meta.handled), never in the sender's.

   A handled key is `<app>:<offer id>:<fingerprint of its text and payload>`, so an offer the sender changes after
   you handled it shows again (to update the item), while one sent again unchanged does not. */

import { sendersFrom as sharedSendersFrom } from '../../../shared/handoffs.js';
import { currentKeys } from '../../../shared/app-folders.js';

/* The apps Tasks reads offers from: app id to the name shown for it. An app read but not named here shows by its
   id. A new sender follows Workshop docs/handoffs.md (Receivers) and is added here by its app id. Home's quick
   capture and the Builds hub send accepted tasks (kind 'task', accepted: true; Workshop docs/hub.md). */
const SENDERS = { home: 'Home', builds: 'Builds' };
/* Who sends Tasks offers, from the manifests on this Workshop site (ws.apps.list(); Workshop docs/handoffs.md,
   Senders): every app whose handoffs.sends lists tasks, as {id: name}, added to the built-in list. Reading
   an app that is not there finds no offers, so the built-in list only keeps senders whose manifest does not say. */
function sendersFrom(apps, self = 'tasks', fallback = SENDERS) {
  return sharedSendersFrom(apps, self, fallback);
}
const HANDLED_MAX = 200;
const HANDOFF_VERSION = 1;
const EFFORTS = ['XS', 'S', 'M', 'L', 'XL'];
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v, n) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';

/* A short, stable fingerprint of a string (FNV-1a, 32 bits, base 36). Not for security: only to notice a change. */
function fingerprint(s){
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const offerKey = (app, h) => `${app}:${h.id}:${fingerprint(JSON.stringify([h.text, h.payload]))}`;

/* One offer, cleaned into what Tasks needs, or null when it is not an every-sprint offer for Tasks or is malformed. */
function cleanOffer(app, h){
  if (!h || typeof h !== 'object' || typeof h.id !== 'string' || !h.id || h.to !== 'tasks' || !isDate(h.date)) return null;
  const p = h.payload;
  if (!p || typeof p !== 'object' || p.kind !== 'every-sprint') return null;
  const title = str(p.title, 300) || str(h.text, 300);
  const last = p.last === true;
  const dueDay = Number.isInteger(p.dueDay) && p.dueDay >= 1 && p.dueDay <= 60 ? p.dueDay : null;
  if (!title || (!last && dueDay == null)) return null;
  return {
    key: offerKey(app, h), app, from: SENDERS[app] || app, id: h.id, date: h.date,
    sourceId: h.source && typeof h.source.id === 'string' ? h.source.id.slice(0, 200) : null,
    title, dueDay: dueDay || 1, last,
    planKind: str(p.planKind, 40).toLowerCase(),
    value: Number.isInteger(p.value) && p.value >= 1 && p.value <= 4 ? p.value : 2,
    effort: EFFORTS.includes(p.effort) ? p.effort : 'S',
    notes: typeof p.notes === 'string' ? p.notes.trim().slice(0, 2000) : ''
  };
}

/* Offers waiting in Tasks from one sender, oldest first. env: the sender's handoffs envelope, or null. An unknown
   schema or version reads as nothing offered (rule 3), never as a reason to write anything. */
function pendingOffers(app, env, handled = []){
  if (!env || env.schema !== `${app}.handoffs` || env.version !== HANDOFF_VERSION || !Array.isArray(env.items)) return [];
  const done = currentKeys(handled); // keys saved under an app's old id count too
  return env.items.map(h => cleanOffer(app, h)).filter(o => o && !done.has(o.key))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title)));
}

/* The every-sprint item an offer updates: the one accepted from the same sender and source id. */
const matchFor = (recurring, o) => o.sourceId == null ? null
  : (recurring || []).find(r => r && r.from && r.from.app === o.app && r.from.id === o.sourceId) || null;

/* The every-sprint items after accepting an offer: the matching item updated (keeping its id, list, pause and the
   sprints it already made), or a new item. newItem: {id, listId} for a new one. Returns {recurring, item, updated}. */
function applyOffer(recurring, o, newItem){
  const fields = {title: o.title, dueDay: o.dueDay, last: o.last, planKind: o.planKind, value: o.value, effort: o.effort, notes: o.notes};
  const old = matchFor(recurring, o);
  if (old){
    const item = Object.assign({}, old, fields, {dueDay: o.last ? old.dueDay : o.dueDay});
    return {recurring: recurring.map(r => r === old ? item : r), item, updated: true};
  }
  const item = Object.assign({id: newItem.id, listId: newItem.listId || null, paused: false, made: []}, fields,
    {from: Object.assign({app: o.app}, o.sourceId != null ? {id: o.sourceId} : {})});
  return {recurring: [...(recurring || []), item], item, updated: false};
}

/* The handled list with these keys added, newest last, capped. */
function markHandled(handled, keys){
  const set = [...(Array.isArray(handled) ? handled : []).filter(k => !keys.includes(k)), ...keys];
  return set.slice(-HANDLED_MAX);
}
const cleanHandled = h => Array.isArray(h) ? [...new Set(h.filter(k => typeof k === 'string' && k.length <= 500))].slice(-HANDLED_MAX) : [];

/* ---------- accepted tasks (Workshop docs/handoffs.md, rule 4) ----------
   A capture the person already accepted in Home or the Builds hub: payload.kind 'task' and accepted: true.
   Tasks adds it as a task when it loads, with no second click, and records it as handled. Text is never parsed
   as Quick add syntax. A task keeps `from: {app, id}`, so the same capture is never added twice even after the
   handled list is trimmed. */
const MAX_PEOPLE = 10;
const REF = /^[pg]_[A-Za-z0-9_-]{1,100}$/;
const taskKey = (app, h) => `${app}:${h.id}:task`;

function cleanTaskOffer(app, h){
  if (!h || typeof h !== 'object' || typeof h.id !== 'string' || !h.id || h.to !== 'tasks' || h.accepted !== true) return null;
  const p = h.payload;
  if (!p || typeof p !== 'object' || p.kind !== 'task') return null;
  const title = str(p.title, 300) || str(h.text, 300);
  if (!title) return null;
  const who = Array.isArray(p.who) ? [...new Set(p.who.filter(id => typeof id === 'string' && REF.test(id)))].slice(0, MAX_PEOPLE) : [];
  return {
    key: taskKey(app, h), app, from: SENDERS[app] || app, id: h.id, title, who,
    list: str(p.list, 120), waiting: p.waiting === true, due: isDate(p.due) ? p.due : null, urgent: p.urgent === true,
    value: Number.isInteger(p.value) && p.value >= 1 && p.value <= 4 ? p.value : null,
    effort: EFFORTS.includes(p.effort) ? p.effort : null,
    notes: typeof p.notes === 'string' ? p.notes.trim().slice(0, 2000) : ''
  };
}

/* Accepted tasks from one sender that Tasks has not added yet. tasks: Tasks' tasks, to skip one already
   added (its `from` matches). */
function acceptedTasks(app, env, handled = [], tasks = []){
  if (!env || env.schema !== `${app}.handoffs` || env.version !== HANDOFF_VERSION || !Array.isArray(env.items)) return [];
  const done = currentKeys(handled); // keys saved under an app's old id count too
  const have = currentKeys((tasks || []).filter(t => t && t.from && t.from.app).map(t => `${t.from.app}:${t.from.id}`));
  return env.items.map(h => cleanTaskOffer(app, h)).filter(o => o && !done.has(o.key) && !have.has(`${o.app}:${o.id}`))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/* ---------- accepted "done" (Tasks 13.7.0, Builds 9.4.0) ----------
   The person ticked a to-do in Agents' My list (Builds): payload.kind 'done', accepted: true, payload.task the Tasks
   task id. Tasks marks it done when it loads and records the offer as handled, like an accepted task. */
const TASK_ID = /^[A-Za-z0-9_-]{1,100}$/;
function acceptedDones(app, env, handled = []){
  if (!env || env.schema !== `${app}.handoffs` || env.version !== HANDOFF_VERSION || !Array.isArray(env.items)) return [];
  const done = currentKeys(handled);
  return env.items.filter(h => h && typeof h.id === 'string' && h.id && h.to === 'tasks' && h.accepted === true && h.payload && h.payload.kind === 'done' && TASK_ID.test(String(h.payload.task || '')))
    .map(h => ({key: `${app}:${h.id}:done`, app, id: h.id, task: h.payload.task}))
    .filter(o => !done.has(o.key))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/* The list an accepted task goes to: the one named (without case, top level or nested), else fallback. */
function listFor(o, lists, fallback){
  const want = (o.list || '').toLowerCase();
  const hit = want && (lists || []).find(l => l && typeof l.name === 'string' && l.name.toLowerCase() === want);
  return hit ? hit.id : fallback;
}

/* A new task from an accepted offer. ctx: {id, listId, rank, color, today}. `who` are people directory ids
   (Workshop docs/handoffs.md), kept as sent. */
function taskFromOffer(o, ctx){
  return {
    id: ctx.id, title: o.title, notes: o.notes, color: ctx.color, rank: ctx.rank,
    value: o.value, effort: o.effort, due: o.due, urgentFlag: o.urgent,
    listId: ctx.listId, done: false, doneAt: null, wontDo: false,
    createdAt: ctx.today, ageFrom: ctx.today, waiting: o.waiting, nudgeOn: null, focusOn: null,
    who: o.who.slice(), from: {app: o.app, id: o.id}
  };
}

export { HANDLED_MAX, HANDOFF_VERSION, SENDERS, sendersFrom, acceptedDones, acceptedTasks, applyOffer, cleanHandled, cleanOffer, cleanTaskOffer, fingerprint, listFor, markHandled, matchFor, offerKey, pendingOffers, taskFromOffer };
