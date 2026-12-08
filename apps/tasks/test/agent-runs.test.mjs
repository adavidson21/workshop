// A task's agent work (Tasks 13.0.0, js/agent-runs.js): Builds' `tasks` card read into runs per task. Synthetic data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chipOf, runsOf } from '../js/agent-runs.js';

const env = rows => ({ schema: 'builds.summary', items: [{ id: 'tasks', kind: 'list', rows }] });

test('runs per task, newest first; bad rows and files are dropped', () => {
  const m = runsOf(env([
    { id: 't1', title: 'Write the CSV writer', station: 'Plan', state: 'gate', folder: 'f1', file: 'plan.md', route: 'f1', at: 2 },
    { id: 't1', title: 'Ask about encodings', station: 'Read it', state: 'done', folder: 'f2', file: '../x.md', at: 5 },
    { id: '', title: 'no task' }, null, { id: 't2', state: 'weird', at: 1 }
  ]));
  assert.deepEqual([...m.keys()], ['t1', 't2']);
  assert.deepEqual(m.get('t1').map(r => r.title), ['Ask about encodings', 'Write the CSV writer']);
  assert.equal(m.get('t1')[0].file, '', 'only a plain .md name');
  assert.equal(m.get('t2')[0].state, 'idle');
  assert.equal(runsOf(null).size, 0);
  assert.equal(runsOf({ schema: 'other' }).size, 0);
});

test('the row chip shows the run that needs you first', () => {
  const m = runsOf(env([
    { id: 't1', title: 'A', station: 'Build', state: 'run', at: 9 },
    { id: 't1', title: 'B', station: 'Plan', state: 'gate', note: 'Plan · Waiting on you', at: 1 }
  ]));
  const c = chipOf(m.get('t1'));
  assert.equal(c.state, 'gate');
  assert.equal(c.text, 'Plan');
  assert.match(c.tip, /^B: Plan · Waiting on you \(and 1 more run\)$/);
  assert.equal(chipOf([]), null);
});

test('Tasks 13.6.0: a run keeps its panel fields, and drops ones that are not safe to use', async () => {
  const { runsOf } = await import('../js/agent-runs.js');
  const env = { schema: 'builds.summary', items: [{ id: 'tasks', kind: 'list', rows: [
    { id: 't1', title: 'A', state: 'run', steps: [{ n: 'Build', st: 'now' }, { n: 'x', st: 'weird' }], what: 'Writes it', session: 'ses_1', busy: true, since: 9, pause: '/pause 12' },
    { id: 't2', title: 'B', state: 'run', session: 'bad id!', pause: 'rm -rf /' }
  ] }] };
  const m = runsOf(env);
  const a = m.get('t1')[0], b = m.get('t2')[0];
  assert.deepEqual([a.steps, a.what, a.session, a.busy, a.since, a.pause], [[{ n: 'Build', st: 'now' }], 'Writes it', 'ses_1', true, 9, '/pause 12']);
  assert.equal(b.session, undefined);
  assert.equal(b.pause, undefined);
});
