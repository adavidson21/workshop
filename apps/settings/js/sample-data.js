/* Settings, Data: sample data, so someone new can look around Workshop before typing their own. Pure functions with
   no DOM or SDK, so Node tests can import them. Settings adds the people through ws.people (docs/people.md) and the
   rest as a bundle through ws.data.import, the same path as Import a copy, so every app's own rules still apply.
   Dates are relative to today, so Today and the 1:1 notes look current whenever it is added. */

const pad = n => String(n).padStart(2, '0');
const day = (now, offset) => { const d = new Date(now); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** The sample team: three direct reports and a peer, for the people directory. */
export const SAMPLE_PEOPLE = Object.freeze([
  Object.freeze({ name: 'Sam Rivera', role: 'Senior Engineer', relation: 'report' }),
  Object.freeze({ name: 'Priya Shah', role: 'Engineer', relation: 'report' }),
  Object.freeze({ name: 'Jordan Lee', role: 'Engineer', relation: 'report' }),
  Object.freeze({ name: 'Morgan Diaz', role: 'Product Manager', relation: 'contact' })
]);

// Tasks on Tasks' first list (l_main, the same id every new board has, so the sample merges into a new board).
const TASKS = [
  // [title, value, effort, today?, days ago, waiting on (index in SAMPLE_PEOPLE), follow up in days]
  ['Finish the Q1 capacity plan', 5, 'L', true, 2],
  ['Review PR: retry logic for the payments webhook', 4, 'S', true, 1],
  ['Prep 1:1 with Sam: promo packet feedback', 4, 'S', true, 0],
  ['Write the incident review for the login outage', 4, 'M', false, 9],
  ['Draft the hiring plan for two backend roles', 3, 'M', false, 4],
  ['Decide on the feature flag service', 3, 'S', false, 15],
  ['Update the on-call runbook', 2, 'S', false, 6],
  ['Security review of the new export API', 4, 'M', false, 5, 1, 0],
  ['Load test results for the search cluster', 3, 'M', false, 3, 2, 3]
];

// People receipts: [about (index in SAMPLE_PEOPLE, or 'me'), kind, text, days ago, impact]
const ENTRIES = [
  [0, 'win', 'Led the payments webhook redesign; retries cut failed charges by 40%.', 6, 3],
  [0, 'growth', 'Wants to lead a cross-team project next quarter.', 13, 0],
  [1, 'win', 'Shipped the export API on time and wrote the runbook for it.', 4, 2],
  [1, 'feedback', 'Suggested pairing with the security team earlier in the next design review.', 10, 0],
  [2, 'win', 'Found the cache bug behind the search slowdowns.', 8, 2],
  ['me', 'win', 'Ran the planning offsite; the team agreed on three Q1 goals.', 12, 3]
];

const STAMP = 'sample';
const id = (prefix, i) => `${prefix}_${STAMP}${i}`;

/** True when a directory item is one of the sample people (matched by name, so adding it twice adds no one again). */
export const isSamplePerson = it => !!it && it.kind === 'person' && SAMPLE_PEOPLE.some(p => p.name === it.name);

/** The sample people not already in the directory (items: the directory's items). */
export function peopleToAdd(items) {
  const have = new Set((items || []).filter(isSamplePerson).map(it => it.name));
  return SAMPLE_PEOPLE.filter(p => !have.has(p.name)).map(p => ({ ...p }));
}

/**
 * The sample data as a Workshop bundle (docs/data-format.md). ids: the directory ids of SAMPLE_PEOPLE, in order
 * (from ws.people). Ids are fixed, so adding the sample twice merges instead of making copies.
 */
export function sampleBundle(ids, now = new Date()) {
  const at = now.getTime(), today = day(now, 0), iso = now.toISOString();
  const who = i => (typeof i === 'number' && ids[i] ? [ids[i]] : []);
  const tasks = TASKS.map(([title, value, effort, onToday, ago, waitOn, followIn], i) => ({
    id: id('t', i), updatedAt: at, title, listId: 'l_main', value, effort, done: false,
    createdAt: day(now, -ago), ageFrom: day(now, -ago), focusOn: onToday ? today : null,
    who: who(waitOn), waiting: typeof waitOn === 'number', nudgeOn: typeof waitOn === 'number' ? day(now, followIn) : null
  }));
  const entries = ENTRIES.filter(([about]) => about === 'me' || ids[about]).map(([about, kind, text, ago, impact], i) => ({
    id: id('r', i), updatedAt: at, createdAt: iso, date: day(now, -ago), about: about === 'me' ? 'me' : ids[about],
    kind, text, sections: [], impact, evidence: '', metric: '', people: ''
  }));
  const env = (schema, version, items) => ({ schema, version, rev: 0, updatedAt: iso, items, deleted: {} });
  return {
    schema: 'workshop.bundle', version: 1, exportedAt: iso, source: { mode: 'sample', backend: 'sample' },
    collections: [
      { app: 'tasks', collection: 'lists', envelope: env('tasks.lists', 1, [{ id: 'l_main', updatedAt: 0, name: 'Main', parentId: null }]) },
      { app: 'tasks', collection: 'tasks', envelope: env('tasks.tasks', 4, tasks) },
      { app: 'people', collection: 'entries', envelope: env('people.entries', 1, entries) }
    ]
  };
}
