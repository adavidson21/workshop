// Settings' sample data (js/sample-data.js): what it adds, that dates follow today, and that adding it twice adds
// nothing new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_PEOPLE, isSamplePerson, peopleToAdd, sampleBundle } from '../js/sample-data.js';
import { data } from '../../../shared/workshop-sdk.js';
const mergeEnvelopes = data.merge;

const NOW = new Date(2026, 10, 29, 9, 0);
const IDS = SAMPLE_PEOPLE.map((_, i) => `p_s${i}`);
const col = (b, app, c) => b.collections.find(r => r.app === app && r.collection === c).envelope;

test('a bundle of Tasks lists and tasks and People receipts, in the data format', () => {
  const b = sampleBundle(IDS, NOW);
  assert.equal(b.schema, 'workshop.bundle');
  assert.deepEqual(b.collections.map(r => `${r.app}/${r.collection}`), ['tasks/lists', 'tasks/tasks', 'people/entries']);
  for (const r of b.collections) {
    assert.equal(r.envelope.schema, `${r.app}.${r.collection}`);
    assert.ok(r.envelope.items.length > 0);
    assert.equal(new Set(r.envelope.items.map(i => i.id)).size, r.envelope.items.length, 'ids are unique');
  }
});

test('tasks are on the first list; three are on today, two wait on sample people', () => {
  const tasks = col(sampleBundle(IDS, NOW), 'tasks', 'tasks').items;
  assert.ok(tasks.every(t => t.listId === 'l_main' && !t.done));
  assert.equal(tasks.filter(t => t.focusOn === '2026-11-29').length, 3);
  const waiting = tasks.filter(t => t.waiting);
  assert.equal(waiting.length, 2);
  assert.ok(waiting.every(t => t.who.length === 1 && IDS.includes(t.who[0]) && t.nudgeOn));
});

test('receipts point at the sample reports, or at me, with dates in the past', () => {
  const entries = col(sampleBundle(IDS, NOW), 'people', 'entries').items;
  assert.ok(entries.every(e => e.about === 'me' || IDS.includes(e.about)));
  assert.ok(entries.every(e => e.date < '2026-11-29'));
});

test('receipts about someone not in the directory are left out', () => {
  const entries = col(sampleBundle(['', '', ''], NOW), 'people', 'entries').items;
  assert.ok(entries.length > 0 && entries.every(e => e.about === 'me'));
});

test('adding it twice: the people are not added again, and the same ids merge into one copy', () => {
  assert.equal(peopleToAdd([]).length, SAMPLE_PEOPLE.length);
  const dir = SAMPLE_PEOPLE.map((p, i) => ({ ...p, kind: 'person', id: IDS[i] }));
  assert.ok(dir.every(isSamplePerson));
  assert.deepEqual(peopleToAdd(dir), []);
  const a = col(sampleBundle(IDS, NOW), 'tasks', 'tasks'), b = col(sampleBundle(IDS, new Date(2026, 10, 30)), 'tasks', 'tasks');
  assert.equal(mergeEnvelopes(a, b).items.length, a.items.length);
});
