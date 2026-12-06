// Workshop for Claude (docs/manager-mcp.md): the manager's own record, as MCP tools. Tasks, people and 1:1s,
// roadmaps, notes and the knowledge base, read from the data folder with the same Store and Files the agent uses,
// so it works with or without the agent running. Four small writes (task_add, task_done, note_append,
// receipt_log) follow the data format's rules: read, change one item with a fresh stamp, put with the rev read,
// and on a conflict read again and redo the change.
//
// Served by `workshop mcp serve` (stdio, for Claude desktop and Claude Code) and by POST /api/mcp (as
// workshop__<tool>, for opencode). No network, no dependencies.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeJsonAtomic } from './fsutil.mjs';
import { shipCheck } from './ship-check.mjs';

/** Areas Claude may use, and their defaults. People is off until the person turns it on (docs/manager-mcp.md). */
export const AREAS = Object.freeze({ tasks: true, notes: true, roadmaps: true, knowledge: true, people: false, writes: true });
export const ACCESS_FILE = 'ai-access.json';

/** The areas switched on, from <home>/ai-access.json ({"areas": {"people": true}}). Missing or bad: the defaults. */
export function readAccess(home) {
  const out = { ...AREAS };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, ACCESS_FILE), 'utf8'));
    for (const k of Object.keys(AREAS)) if (j && j.areas && typeof j.areas[k] === 'boolean') out[k] = j.areas[k];
  } catch { /* defaults */ }
  return out;
}

/** Turn one area on or off. Returns the new switches. */
export async function writeAccess(home, area, on) {
  if (!Object.hasOwn(AREAS, area)) throw new Error(`There is no area "${area}". Areas: ${Object.keys(AREAS).join(', ')}.`);
  const areas = { ...readAccess(home), [area]: !!on };
  await writeJsonAtomic(path.join(home, ACCESS_FILE), { areas }, { mode: 0o600 });
  return areas;
}

// ------------------------------------------------------------------ small helpers

const pad = n => String(n).padStart(2, '0');
/** A local YYYY-MM-DD. */
export const dayOf = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return dayOf(d); };
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const quarterOf = day => `${day.slice(0, 4)}-q${Math.floor((+day.slice(5, 7) - 1) / 3) + 1}`;
const mondayOf = day => { const d = new Date(`${day}T12:00:00`); return addDays(day, -((d.getDay() + 6) % 7)); };
const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const lower = s => String(s || '').toLowerCase();

class ToolError extends Error {}
const bad = msg => { throw new ToolError(msg); };

/** Read access to the data folder: {items, env} of a collection, files of an app. Missing reads as empty. */
function reader({ store, files }) {
  const col = async (app, name) => {
    try { const env = await store.get(app, name); return { env, items: env.items || [] }; } catch (e) {
      if (e && e.code === 'not_found') return { env: null, items: [] };
      throw e;
    }
  };
  const list = async (app, folder) => { try { return await files.list(app, folder); } catch { return []; } };
  const read = async (app, p) => { try { return (await files.read(app, p)).content; } catch { return null; } };
  return { col, list, read };
}

// ------------------------------------------------------------------ the people directory

async function directory(r) {
  const { items } = await r.col('settings', 'people');
  const active = items.filter(p => !p.archived);
  const byId = new Map(items.map(p => [p.id, p]));
  const name = id => (byId.get(id) ? byId.get(id).name : id);
  /** A person by id, @handle, name (case ignored) or a first name only one person has. */
  const find = q => {
    const s = lower(q).replace(/^@/, '').trim();
    if (!s) return null;
    const people = active.filter(p => p.kind !== 'group');
    return people.find(p => p.id === q) || people.find(p => lower(p.handle) === s) || people.find(p => lower(p.name) === s)
      || (people.filter(p => lower(p.name).split(/\s+/)[0] === s).length === 1 ? people.find(p => lower(p.name).split(/\s+/)[0] === s) : null);
  };
  const self = active.find(p => p.relation === 'self') || null;
  return { items: active, byId, name, find, self };
}

const personView = p => ({ id: p.id, name: p.name, handle: p.handle, role: p.role || '', relation: p.relation || 'contact', ...(p.owns && p.owns.length ? { owns: p.owns } : {}) });

// ------------------------------------------------------------------ tasks

const taskView = (t, dir) => ({
  id: t.id, title: t.title,
  ...(t.notes ? { notes: String(t.notes).slice(0, 600) } : {}),
  ...(t.value ? { value: t.value } : {}), ...(t.effort ? { effort: t.effort } : {}),
  ...(t.urgentFlag ? { urgent: true } : {}),
  ...(t.due ? { due: t.due } : {}), ...(t.focusOn ? { today: t.focusOn } : {}),
  ...(Array.isArray(t.who) && t.who.length ? { who: t.who.map(dir.name) } : {}),
  ...(t.waiting ? { waitingOn: true } : {}), ...(t.nudgeOn ? { followUp: t.nudgeOn } : {}),
  ...(t.item && t.item.url ? { workItem: t.item.url } : {}),
  done: t.done === true, ...(t.doneAt ? { doneAt: t.doneAt } : {}), ...(t.wontDo ? { wontDo: true } : {})
});

function pickTasks(items, { view = 'open', since, person, query, today }, dir) {
  let list = items.filter(t => t && typeof t.title === 'string');
  if (view === 'done') {
    const from = isDay(since) ? since : addDays(today, -7);
    list = list.filter(t => t.done && !t.wontDo && isDay(t.doneAt) && t.doneAt >= from).sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  } else {
    list = list.filter(t => !t.done);
    if (view === 'today') list = list.filter(t => t.focusOn === today);
    else if (view === 'waiting') list = list.filter(t => t.waiting);
    list.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
  }
  if (person) {
    const p = dir.find(person);
    if (!p) bad(`No one in the directory matches "${person}".`);
    const groups = dir.items.filter(g => g.kind === 'group' && Array.isArray(g.members) && g.members.includes(p.id)).map(g => g.id);
    list = list.filter(t => Array.isArray(t.who) && t.who.some(w => w === p.id || groups.includes(w)));
  }
  if (query) { const q = lower(query); list = list.filter(t => lower(t.title).includes(q) || lower(t.notes).includes(q)); }
  return list;
}

// ------------------------------------------------------------------ people (receipts, 1:1s, goals)

/** Receipts never include concerns: concerns never leave People. */
const receiptView = (e, dir) => ({ date: e.date, about: e.about === 'me' ? 'me' : dir.name(e.about), kind: e.kind, text: e.text, ...(e.star ? { starred: true } : {}), ...(e.impact ? { impact: e.impact } : {}) });
const shareable = e => e && e.kind !== 'concern' && typeof e.text === 'string';

const personFolder = id => String(id).replace(/_/g, '-');

async function oneOnOnes(r, person) {
  const { items } = await r.col('people', 'oneonones/people');
  const o = items.find(x => !x.archived && x.personId === person.id);
  if (!o) return { cadenceDays: null, notes: [] };
  const notes = (await r.list('people', `oneonones/notes/${o.id}`))
    .map(f => f.path.split('/').pop()).filter(n => /^\d{4}-\d{2}-\d{2}\.md$/.test(n)).map(n => n.slice(0, 10)).sort().reverse();
  return { id: o.id, cadenceDays: o.cadenceDays || null, notes };
}

/** Open follow-ups (`- [ ] ...`) in a note's text. */
export const openFollowUps = text => String(text || '').split(/\r?\n/).filter(l => /^\s*[-*] \[ \] /.test(l)).map(l => l.replace(/^\s*[-*] \[ \] /, '').trim()).filter(Boolean);

// ------------------------------------------------------------------ notes

const NOTE_SKIP = /^(templates|history|attachments)\//;
const titleOf = (p, text) => {
  const fm = /^---\n([\s\S]*?)\n---/.exec(text || '');
  const t = fm && /^title:\s*(.+)$/m.exec(fm[1]);
  if (t) return t[1].trim().replace(/^["']|["']$/g, '');
  const h = /^# (.+)$/m.exec(text || '');
  return h ? h[1].trim() : p.split('/').pop().replace(/\.md$/, '');
};
const NOTE_PATH = /^[a-z0-9][a-z0-9-]{0,39}(\/[a-z0-9][a-z0-9-]{0,39}){0,3}\.md$/;

// ------------------------------------------------------------------ the tools

const S = (properties = {}, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });
const PERSON = { type: 'string', description: 'A name, first name, @handle or directory id.' };
const DAY = { type: 'string', description: 'YYYY-MM-DD' };

export const TOOLS = [
  { name: 'brief', area: 'tasks', write: false, title: 'What needs me',
    description: "The manager's day at a glance from Workshop: today's picks, overdue and due this week, follow-ups due on people I wait on, what got done this week, and 1:1s due (when People is allowed). Start here.",
    inputSchema: S() },
  { name: 'tasks_list', area: 'tasks', write: false, title: 'Tasks',
    description: "Tasks from Workshop's Tasks. view: open (default, ranked), today, waiting (handed off, waiting on someone), done (finished since `since`, default 7 days ago). Filter by person or text.",
    inputSchema: S({ view: { type: 'string', enum: ['open', 'today', 'waiting', 'done'] }, since: DAY, person: PERSON, query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }) },
  { name: 'people_list', area: 'knowledge', write: false, title: 'People directory',
    description: 'Everyone in the Workshop directory: name, @handle, role, relation (self, report, manager, peer, contact) and what they own.',
    inputSchema: S({ relation: { type: 'string', enum: ['self', 'report', 'manager', 'peer', 'contact'] } }) },
  { name: 'person', area: 'people', write: false, title: 'One person, for 1:1 prep',
    description: "One person from People: role, 1:1 cadence and last 1:1, open follow-ups from the last 1:1 note, receipts (wins, feedback, growth, notes; never concerns) since a date, open tasks with them, and this quarter's goals.",
    inputSchema: S({ person: PERSON, since: { ...DAY, description: 'Receipts from this day on. Default: the last 1:1, else 30 days ago.' } }, ['person']) },
  { name: 'one_on_one_notes', area: 'people', write: false, title: '1:1 notes',
    description: "A person's 1:1 notes (Markdown), newest first: the last `count` (default 1), or the one on `date`.",
    inputSchema: S({ person: PERSON, date: DAY, count: { type: 'integer', minimum: 1, maximum: 10 } }, ['person']) },
  { name: 'roadmaps_list', area: 'roadmaps', write: false, title: 'Roadmaps',
    description: 'The roadmaps in Workshop: id, title, and how many items each has.', inputSchema: S() },
  { name: 'roadmap', area: 'roadmaps', write: false, title: 'One roadmap',
    description: 'One roadmap by id or title: its goals, lanes, and items with start, end, status, owners and notes.',
    inputSchema: S({ roadmap: { type: 'string', description: 'Id or title.' } }, ['roadmap']) },
  { name: 'notes_search', area: 'notes', write: false, title: 'Search notes',
    description: "Search Workshop's Notes (Markdown files) by words in the title, path or text. Returns paths, titles and a matching line.",
    inputSchema: S({ query: { type: 'string' }, folder: { type: 'string', description: 'Only this folder, like products or daily.' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, ['query']) },
  { name: 'note_read', area: 'notes', write: false, title: 'Read a note',
    description: 'One note from Notes by path (like products/billing.md or daily/2026-12-04.md), or "today" for today\'s daily note.',
    inputSchema: S({ path: { type: 'string' } }, ['path']) },
  { name: 'knowledge', area: 'knowledge', write: false, title: 'Product knowledge',
    description: "The knowledge base. Without a product: every product and the glossary. With a product (name, other name or slug): its repos, areas and processes, its glossary words, its owners, its product note and the team handbook.",
    inputSchema: S({ product: { type: 'string' } }) },
  { name: 'validation_status', area: 'knowledge', write: false, title: 'Can I ship?',
    description: "Per product, the Acceptance flows the manager checks before a release (from its product note) and what Tandem last proved about each: pass, flaky, fail or untested (no [FLOW-n] test yet), when, from which build or PR review, plus teammates' PR reviews with their checks. verdict: ready, flaky, gaps, failing or no-flows. Use it for standups, release calls and 'is X safe to ship'.",
    inputSchema: S({ product: { type: 'string', description: 'Name, other name or slug. Leave out for every product.' } }) },
  { name: 'task_add', area: 'tasks', write: true, title: 'Add a task',
    description: "Add a task to Workshop's Tasks. It lands in the inbox to triage unless value is given. waitingOn hands it to a person (you follow up).",
    inputSchema: S({ title: { type: 'string', minLength: 1, maxLength: 300 }, notes: { type: 'string', maxLength: 4000 }, due: DAY, today: { type: 'boolean', description: "Put it on today's picks." }, waitingOn: PERSON, value: { type: 'integer', minimum: 1, maximum: 4 }, effort: { type: 'string', enum: ['S', 'M', 'L'] } }, ['title']) },
  { name: 'task_done', area: 'tasks', write: true, title: 'Mark a task done',
    description: 'Mark one task done, by id (from tasks_list).', inputSchema: S({ id: { type: 'string' } }, ['id']) },
  { name: 'note_append', area: 'notes', write: true, title: 'Append to a note',
    description: 'Append Markdown to the end of a note in Notes, or to today\'s daily note with path "today" (made if missing). Makes a new note if the path does not exist. Never replaces text.',
    inputSchema: S({ path: { type: 'string' }, text: { type: 'string', minLength: 1, maxLength: 20000 } }, ['path', 'text']) },
  { name: 'receipt_log', area: 'people', write: true, title: 'Log a receipt',
    description: 'Log a receipt in People: a win, feedback, growth or note line about me ("me") or a person, dated today unless date is given.',
    inputSchema: S({ about: PERSON, kind: { type: 'string', enum: ['win', 'feedback', 'growth', 'note'] }, text: { type: 'string', minLength: 1, maxLength: 2000 }, date: DAY }, ['about', 'kind', 'text']) }
];

/** The tools this access allows, as listed to a client. */
export function allowedTools(access) {
  return TOOLS.filter(t => access[t.area] && (!t.write || access.writes));
}

const OFF = {
  people: 'People (receipts, 1:1 notes, goals) is off for Claude. The person can turn it on with: workshop mcp access people on',
  writes: 'Changes are off for Claude. The person can turn them on with: workshop mcp access writes on'
};

/** Put one collection, changing it with edit(items, env) on a fresh read; redo on a conflict. */
async function change(store, app, name, fresh, edit) {
  for (let i = 0; i < 4; i++) {
    let env;
    try { env = await store.get(app, name); } catch (e) { if (e && e.code === 'not_found') env = fresh(); else throw e; }
    const next = { schema: env.schema, version: env.version, rev: env.rev || 0, items: env.items.map(x => ({ ...x })), ...(env.deleted ? { deleted: env.deleted } : {}), ...(env.meta ? { meta: env.meta } : {}) };
    const out = edit(next.items, next);
    try { await store.put(app, name, next); return out; } catch (e) { if (!(e && e.code === 'conflict')) throw e; }
  }
  bad(`${app} kept changing while saving. Try again.`);
}

const newId = prefix => `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;

/**
 * Run one tool. deps: {store, files, access, now?}. Returns plain data (the caller turns it into MCP content).
 * Throws ToolError (shown to the model as the reason) for bad input or an area that is off.
 */
export async function runTool(name, args, deps) {
  const t = TOOLS.find(x => x.name === name);
  if (!t) bad(`There is no tool ${name}.`);
  const access = deps.access;
  if (!access[t.area]) bad(OFF[t.area] || `${t.area} is off for Claude. Turn it on with: workshop mcp access ${t.area} on`);
  if (t.write && !access.writes) bad(OFF.writes);
  const a = args && typeof args === 'object' ? args : {};
  const now = deps.now ? deps.now() : new Date();
  const today = dayOf(now);
  const r = reader(deps);
  const { store } = deps;

  switch (name) {
    case 'brief': {
      const dir = await directory(r);
      const { items } = await r.col('tasks', 'tasks');
      const open = items.filter(x => x && !x.done && typeof x.title === 'string');
      const weekEnd = addDays(mondayOf(today), 6);
      const v = x => taskView(x, dir);
      const out = {
        today,
        todaysPicks: open.filter(x => x.focusOn === today).map(v),
        overdue: open.filter(x => isDay(x.due) && x.due < today).map(v),
        dueThisWeek: open.filter(x => isDay(x.due) && x.due >= today && x.due <= weekEnd).map(v),
        followUpsDue: open.filter(x => x.waiting && isDay(x.nudgeOn) && x.nudgeOn <= today).map(v),
        toTriage: open.filter(x => !x.value).length,
        doneThisWeek: items.filter(x => x && x.done && !x.wontDo && isDay(x.doneAt) && x.doneAt >= mondayOf(today)).map(x => x.title)
      };
      if (access.people) {
        const { items: ones } = await r.col('people', 'oneonones/people');
        const due = [];
        for (const o of ones.filter(x => !x.archived)) {
          const p = dir.byId.get(o.personId);
          if (!p || p.archived) continue;
          const info = await oneOnOnes(r, p);
          const last = info.notes[0] || null;
          const cad = o.cadenceDays || 14;
          const next = last ? addDays(last, cad) : today;
          if (next <= addDays(today, 2)) due.push({ person: p.name, last, due: next });
        }
        out.oneOnOnesDue = due.sort((x, y) => x.due.localeCompare(y.due));
      } else out.oneOnOnesDue = 'People is off for Claude (workshop mcp access people on).';
      return out;
    }
    case 'tasks_list': {
      const dir = await directory(r);
      const { items } = await r.col('tasks', 'tasks');
      const view = ['open', 'today', 'waiting', 'done'].includes(a.view) ? a.view : 'open';
      const list = pickTasks(items, { view, since: a.since, person: str(a.person, 200), query: str(a.query, 200), today }, dir);
      const limit = Number.isInteger(a.limit) ? Math.min(200, Math.max(1, a.limit)) : 50;
      return { view, count: list.length, tasks: list.slice(0, limit).map(x => taskView(x, dir)) };
    }
    case 'people_list': {
      const dir = await directory(r);
      const list = dir.items.filter(p => p.kind !== 'group' && (!a.relation || (p.relation || 'contact') === a.relation));
      return { people: list.map(personView) };
    }
    case 'person': {
      const dir = await directory(r);
      const p = dir.find(str(a.person, 200));
      if (!p) bad(`No one in the directory matches "${a.person}". people_list shows who is there.`);
      const ones = await oneOnOnes(r, p);
      const last = ones.notes[0] || null;
      const since = isDay(a.since) ? a.since : last || addDays(today, -30);
      const lastText = last ? await r.read('people', `oneonones/notes/${ones.id}/${last}.md`) : null;
      const { items: entries } = await r.col('people', 'entries');
      const receipts = entries.filter(e => shareable(e) && e.about === p.id && isDay(e.date) && e.date >= since).sort((x, y) => y.date.localeCompare(x.date)).map(e => receiptView(e, dir));
      const { items: tasks } = await r.col('tasks', 'tasks');
      const withThem = access.tasks ? pickTasks(tasks, { view: 'open', person: p.id, today }, dir).map(x => taskView(x, dir)) : 'Tasks is off for Claude.';
      const goals = await r.read('people', `goals/${personFolder(p.id)}/${quarterOf(today)}.md`);
      return {
        person: personView(p),
        oneOnOnes: { cadenceDays: ones.cadenceDays, last, count: ones.notes.length, openFollowUps: openFollowUps(lastText) },
        receiptsSince: since, receipts,
        openTasksWithThem: withThem,
        goals: goals ? { quarter: quarterOf(today), markdown: goals } : null
      };
    }
    case 'one_on_one_notes': {
      const dir = await directory(r);
      const p = dir.find(str(a.person, 200));
      if (!p) bad(`No one in the directory matches "${a.person}".`);
      const ones = await oneOnOnes(r, p);
      if (!ones.id) return { person: p.name, notes: [], note: 'No 1:1s with this person in People.' };
      const dates = isDay(a.date) ? ones.notes.filter(d => d === a.date) : ones.notes.slice(0, Number.isInteger(a.count) ? Math.min(10, a.count) : 1);
      const notes = [];
      for (const d of dates) notes.push({ date: d, markdown: await r.read('people', `oneonones/notes/${ones.id}/${d}.md`) || '' });
      return { person: p.name, notes };
    }
    case 'roadmaps_list': {
      const { items } = await r.col('roadmaps', 'index');
      const out = [];
      for (const m of items) {
        const { items: mi } = await r.col('roadmaps', `maps/${m.id}`);
        out.push({ id: m.id, title: m.title, items: mi.filter(x => x.kind === 'item').length });
      }
      return { roadmaps: out };
    }
    case 'roadmap': {
      const q = str(a.roadmap, 200);
      const { items } = await r.col('roadmaps', 'index');
      const m = items.find(x => x.id === q) || items.find(x => lower(x.title) === lower(q)) || items.find(x => lower(x.title).includes(lower(q)));
      if (!q || !m) bad(`No roadmap matches "${q}". roadmaps_list shows them.`);
      const dir = await directory(r);
      const { env, items: mi } = await r.col('roadmaps', `maps/${m.id}`);
      const lanes = mi.filter(x => x.kind === 'lane').sort((x, y) => x.order - y.order);
      const its = mi.filter(x => x.kind === 'item').sort((x, y) => x.order - y.order);
      return {
        id: m.id, title: m.title,
        goals: (env && env.meta && Array.isArray(env.meta.goals) ? env.meta.goals : []),
        lanes: lanes.map(l => ({
          title: l.title,
          items: its.filter(x => x.lane === l.id).map(x => ({
            title: x.title, ...(x.start ? { start: x.start } : {}), ...(x.end ? { end: x.end } : {}),
            ...(x.size ? { size: `${x.size.n} ${x.size.unit}` } : {}), ...(x.status ? { status: x.status } : {}),
            ...(x.milestone ? { milestone: true } : {}), ...(Array.isArray(x.who) && x.who.length ? { owners: x.who.map(dir.name) } : {}),
            ...(x.notes ? { notes: String(x.notes).slice(0, 600) } : {})
          }))
        }))
      };
    }
    case 'notes_search': {
      const q = lower(str(a.query, 200));
      if (!q) bad('Give words to search for.');
      const folder = str(a.folder, 120).replace(/^\/+|\/+$/g, '');
      const files = (await r.list('notes', folder || undefined)).filter(f => f.path.endsWith('.md') && !NOTE_SKIP.test(folder ? `${folder}/${f.path}` : f.path));
      const words = q.split(/\s+/).filter(Boolean);
      const hits = [];
      for (const f of files.sort((x, y) => y.mtime - x.mtime)) {
        const p = folder ? `${folder}/${f.path}` : f.path;
        const text = await r.read('notes', p);
        if (text === null) continue;
        const hay = lower(`${p}\n${text}`);
        if (!words.every(w => hay.includes(w))) continue;
        const line = text.split(/\r?\n/).find(l => words.some(w => lower(l).includes(w))) || '';
        hits.push({ path: p, title: titleOf(p, text), modified: new Date(f.mtime).toISOString().slice(0, 10), line: line.trim().slice(0, 240) });
        if (hits.length >= (Number.isInteger(a.limit) ? Math.min(50, a.limit) : 15)) break;
      }
      return { query: a.query, notes: hits };
    }
    case 'note_read': {
      const p = str(a.path, 200) === 'today' ? `daily/${today}.md` : str(a.path, 200).replace(/^\/+/, '');
      if (!NOTE_PATH.test(p)) bad('A note path is lowercase folders and a name ending in .md, like products/billing.md.');
      const text = await r.read('notes', p);
      if (text === null) bad(`There is no note ${p}.`);
      return { path: p, title: titleOf(p, text), markdown: text };
    }
    case 'knowledge': {
      const { items: products } = await r.col('settings', 'products');
      const { items: glossary } = await r.col('settings', 'glossary');
      const active = products.filter(p => !p.archived);
      const words = g => ({ term: g.term, code: g.code, ...(g.where ? { where: g.where } : {}) });
      const q = lower(str(a.product, 200));
      if (!q) {
        return {
          products: active.map(p => ({ name: p.name, slug: p.slug, ...(p.alsoCalled && p.alsoCalled.length ? { alsoCalled: p.alsoCalled } : {}), ...(p.repos ? { repos: p.repos } : {}) })),
          glossary: glossary.map(g => ({ ...words(g), product: (active.find(p => p.id === g.productId) || {}).name || 'any' }))
        };
      }
      const p = active.find(x => lower(x.name) === q || lower(x.slug) === q || (x.alsoCalled || []).some(n => lower(n) === q));
      if (!p) bad(`No product matches "${a.product}". knowledge with no product lists them.`);
      const dir = await directory(r);
      const owners = dir.items.filter(x => x.kind !== 'group' && (x.owns || []).some(o => lower(o) === lower(p.name) || lower(o) === lower(p.slug) || (p.repos || []).some(rp => lower(rp) === lower(o))));
      const { id, updatedAt, archived, ...fields } = p;
      return {
        product: fields,
        glossary: glossary.filter(g => !g.productId || g.productId === p.id).map(words),
        owners: owners.map(o => ({ name: o.name, role: o.role || '', owns: o.owns })),
        note: access.notes ? await r.read('notes', `products/${p.slug}.md`) : 'Notes is off for Claude.',
        handbook: access.notes ? await r.read('notes', 'team/handbook.md') : null
      };
    }
    case 'validation_status': {
      const r2 = await shipCheck({ store: deps.store, files: deps.files, home: deps.home, workspace: deps.workspace }, { product: str(a.product, 200) || undefined });
      if (a.product && !r2.products.length) bad(`No product matches "${a.product}". knowledge with no product lists them.`);
      if (!r2.workspace) r2.note = 'No Tandem workspace is set (opencode connector settings), so every flow shows as untested.';
      return r2;
    }
    case 'task_add': {
      const title = str(a.title, 300);
      if (!title) bad('A task needs a title.');
      const dir = await directory(r);
      let who = [];
      if (a.waitingOn) {
        const p = dir.find(str(a.waitingOn, 200));
        if (!p) bad(`No one in the directory matches "${a.waitingOn}". Add them in Workshop's Settings, Directory first.`);
        who = [p.id];
      }
      if (a.due !== undefined && !isDay(a.due)) bad('due is YYYY-MM-DD.');
      const id = newId('t');
      const at = now.getTime();
      await change(store, 'tasks', 'tasks', () => ({ schema: 'tasks.tasks', version: 4, rev: 0, items: [] }), items => {
        const rank = items.reduce((m, x) => Math.max(m, Number(x.rank) || 0), 0) + 1;
        items.push({
          id, updatedAt: at, title, listId: 'l_main', value: Number.isInteger(a.value) ? a.value : null, effort: ['S', 'M', 'L'].includes(a.effort) ? a.effort : null,
          done: false, doneAt: null, createdAt: today, ageFrom: today, rank, due: isDay(a.due) ? a.due : null,
          focusOn: a.today === true ? today : null, who, waiting: who.length > 0, nudgeOn: who.length ? addDays(today, 2) : null,
          ...(str(a.notes) ? { notes: str(a.notes) } : {}), from: { app: deps.client === 'opencode' ? 'opencode' : 'claude', id }
        });
      });
      return { added: { id, title }, where: 'Tasks' };
    }
    case 'task_done': {
      const id = str(a.id, 200);
      let title = null;
      await change(store, 'tasks', 'tasks', () => bad('There are no tasks yet.'), items => {
        const t = items.find(x => x.id === id);
        if (!t) bad(`There is no task ${id}. tasks_list shows ids.`);
        title = t.title;
        if (t.done) return;
        Object.assign(t, { done: true, doneAt: today, updatedAt: now.getTime() });
      });
      return { done: { id, title } };
    }
    case 'note_append': {
      const raw = str(a.path, 200);
      const p = raw === 'today' ? `daily/${today}.md` : raw.replace(/^\/+/, '');
      if (!NOTE_PATH.test(p)) bad('A note path is lowercase folders and a name ending in .md (letters, digits and -), like inbox/ideas.md.');
      if (NOTE_SKIP.test(p)) bad('Claude does not write templates, history or attachments.');
      const text = String(a.text || '').replace(/\s+$/, '');
      if (!text.trim()) bad('Give text to append.');
      for (let i = 0; i < 4; i++) {
        let cur = null;
        try { cur = await deps.files.read('notes', p); } catch (e) { if (!(e && e.code === 'not_found')) throw e; }
        const head = raw === 'today' ? `# ${today}\n` : `# ${p.split('/').pop().replace(/\.md$/, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())}\n`;
        const body = cur ? `${cur.content.replace(/\s+$/, '')}\n\n${text}\n` : `${head}\n${text}\n`;
        try {
          await deps.files.put('notes', p, cur ? { content: body, mtime: cur.mtime } : { content: body, create: true });
          return { appended: p, created: !cur };
        } catch (e) { if (!(e && e.code === 'conflict')) throw e; }
      }
      bad('That note kept changing while saving. Try again.');
      break;
    }
    case 'receipt_log': {
      const kind = ['win', 'feedback', 'growth', 'note'].includes(a.kind) ? a.kind : bad('kind is win, feedback, growth or note.');
      const text = str(a.text, 2000);
      if (!text) bad('A receipt needs text.');
      const dir = await directory(r);
      let about = 'me';
      if (lower(a.about) !== 'me' && !(dir.self && dir.find(str(a.about, 200)) === dir.self)) {
        const p = dir.find(str(a.about, 200));
        if (!p) bad(`No one in the directory matches "${a.about}".`);
        about = p.id;
      }
      const id = newId('r');
      const date = isDay(a.date) ? a.date : today;
      await change(store, 'people', 'entries', () => ({ schema: 'people.entries', version: 1, rev: 0, items: [] }), items => {
        items.push({ id, updatedAt: now.getTime(), createdAt: now.toISOString(), date, about, kind, text, sections: [], impact: 0, evidence: '', metric: '', people: '' });
      });
      return { logged: { id, about: about === 'me' ? 'me' : dir.name(about), kind, date } };
    }
    default: bad(`There is no tool ${name}.`);
  }
  return null;
}

export { ToolError };

// ------------------------------------------------------------------ what AI apps did (the activity log)

/** A friendly name for an MCP client from its clientInfo.name (Claude desktop says claude-ai). */
export function clientLabel(name) {
  const n = lower(name);
  if (!n) return 'An AI app';
  if (n.includes('claude-code') || n.includes('claude code')) return 'Claude Code';
  if (n.includes('claude')) return 'Claude';
  if (n.includes('opencode')) return 'opencode';
  return String(name).slice(0, 40);
}

const q = (v, max = 80) => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}...` : t; };

/** One plain line for the activity log: what a tool call did, in words a person reads in Needs you. */
export function callSummary(name, args = {}, out = null) {
  const o = out && typeof out === 'object' ? out : {};
  switch (name) {
    case 'brief': return 'Read what needs you today';
    case 'tasks_list': return `Read your ${['today', 'waiting', 'done'].includes(args.view) ? { today: "today's", waiting: 'handed-off', done: 'finished' }[args.view] : 'open'} tasks`;
    case 'people_list': return 'Read the people directory';
    case 'person': return `Read ${q(o.person && o.person.name || args.person, 60)}'s 1:1 prep`;
    case 'one_on_one_notes': return `Read ${q(o.person || args.person, 60)}'s 1:1 notes`;
    case 'roadmaps_list': return 'Read the roadmaps list';
    case 'roadmap': return `Read the ${q(o.title || args.roadmap, 60)} roadmap`;
    case 'notes_search': return `Searched notes for "${q(args.query, 60)}"`;
    case 'note_read': return `Read ${q(o.path || args.path, 80)}`;
    case 'knowledge': return args.product ? `Read what you know about ${q(args.product, 60)}` : 'Read the knowledge base';
    case 'validation_status': return args.product ? `Checked whether ${q(args.product, 60)} is ready to ship` : 'Checked what is ready to ship';
    case 'task_add': return `Added the task "${q(o.added && o.added.title || args.title)}"`;
    case 'task_done': return `Finished the task "${q(o.done && o.done.title || args.id)}"`;
    case 'note_append': return `${o.created ? 'Started' : 'Added to'} ${q(o.appended || args.path, 80)}`;
    case 'receipt_log': return `Logged a ${q(args.kind, 20)} about ${q(o.logged && o.logged.about || args.about, 60)}`;
    default: return `Used ${q(name, 40)}`;
  }
}

/**
 * Run a tool and log it (by: ai) when deps.activity is given. Same answer and errors as runTool.
 * deps.client: the AI app's name, from the MCP client's clientInfo (clientLabel).
 */
export async function runLogged(name, args, deps) {
  const t0 = Date.now();
  const t = TOOLS.find(x => x.name === name);
  const log = (ok, out, err) => {
    if (!deps.activity || !t) return;
    deps.activity.record({ by: 'ai', client: deps.client || 'An AI app', connector: 'workshop', action: name, kind: t.write ? 'write' : 'read', ok, ms: Date.now() - t0, summary: callSummary(name, args || {}, out), ...(err ? { error: err } : {}) });
  };
  try { const out = await runTool(name, args, deps); log(true, out); return out; } catch (e) { log(false, null, e && e.message); throw e; }
}
