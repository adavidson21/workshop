// Tasks and its agents (Builds 6.23.0, js/runs/task-runs.js): runs linked to the task they came from, and where each
// one is for Tasks. A task can send several parts; nothing here completes a task. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, cleanTask, folderOf, linksOf, readable, taskRows, withRun, cleanSend, claimed, withClaim, withSendError } from '../js/runs/task-runs.js';

const DAY = 864e5;

test('a run started from a task is linked by what the start answered; a bad task id links nothing', () => {
  let env = withRun(blank(), { task: 't_1', part: 'Write the CSV writer\nmore', res: { id: 'L12', folder: 'L12-csv' }, now: 10 });
  env = withRun(env, { task: 't_1', part: 'Which encodings?', res: { session: 'ses_9' }, now: 20 });
  assert.ok(readable(env));
  assert.deepEqual(linksOf(env).map(l => [l.id, l.task, l.part]), [['session:ses_9', 't_1', 'Which encodings?'], ['L12-csv', 't_1', 'Write the CSV writer']]);
  assert.equal(withRun(blank(), { task: '../x', part: 'p', res: {} }), null);
  assert.equal(cleanTask('t_1'), 't_1');
  assert.equal(cleanTask('a b'), '');
});

test('a link finds its folder: its own, its session\'s, or the item with its id', () => {
  assert.equal(folderOf({ folder: 'f' }), 'f');
  assert.equal(folderOf({ session: 's' }, { sessions: { s: { folder: 'g' } } }), 'g');
  assert.equal(folderOf({ itemId: '7' }, { items: [{ id: 7, folder: 'h' }] }), 'h');
  assert.equal(folderOf({ session: 's' }), '');
});

test('rows say where each run is; a gate is urgent; a finished run says Done; a lost one drops after a day', () => {
  const links = [
    { task: 't_1', part: 'Write it', folder: 'f1', at: 5 },
    { task: 't_1', part: 'Ask', session: 's2', at: 4 },
    { task: 't_2', part: 'Old', folder: 'gone', at: 0 },
    { task: 't_3', part: 'Shipped', folder: 'f3', at: 3 }
  ];
  const where = new Map([['f1', { station: 'Plan', state: 'gate', file: 'plan.md' }], ['session:s2', { station: 'Plan', state: 'run', file: '' }]]);
  const rows = taskRows(links, { where, done: new Set(['f3']), now: 2 * DAY });
  assert.deepEqual(rows.map(r => [r.id, r.title, r.note, r.state, r.flag || '']), [
    ['t_1', 'Write it', 'Plan · Waiting on you', 'gate', 'urgent'],
    ['t_1', 'Ask', 'Plan · Working', 'run', ''],
    ['t_3', 'Shipped', 'Done', 'done', '']
  ]);
  assert.equal(rows[0].file, 'plan.md');
  assert.equal(rows[0].route, 'f1');
});

test('Builds 8.6.0: a send from Tasks is claimed once, then replaced by its run or marked as failed', () => {
  const now = 1_800_000_000_000;
  const send = cleanSend({ id: 's1', task: 't_a', text: 'Fix the export\n\nFrom Tasks: ws:tasks/task/t_a', part: 'Fix the export', at: now - 1000 }, now);
  assert.deepEqual(send, { id: 's1', task: 't_a', text: 'Fix the export\n\nFrom Tasks: ws:tasks/task/t_a', part: 'Fix the export', at: now - 1000 });
  assert.equal(cleanSend({ id: 's1', task: 't_a', text: 'x', at: now - 2 * DAY }, now), null);
  assert.equal(cleanSend({ id: 'bad id!', task: 't_a', text: 'x', at: now }, now), null);
  assert.equal(cleanSend({ id: 's1', task: 't_a', text: '  ', at: now }, now), null);
  assert.equal(claimed(null, 's1'), false);
  const c = withClaim(blank(), send, now);
  assert.equal(claimed(c, 's1'), true);
  // While claimed, the task shows it starting; the run's link then replaces the placeholder and keeps the send id.
  assert.deepEqual(taskRows(linksOf(c), { now }).map(r => [r.id, r.state, r.station, r.send]), [['t_a', 'starting', 'Starting', 's1']]);
  const run = withRun(c, { task: 't_a', part: 'Fix the export', res: { folder: 'L9-fix-export' }, now, claim: 'send:s1', send: 's1' });
  assert.deepEqual(run.items.map(i => [i.id, i.sendId]), [['L9-fix-export', 's1']]);
  assert.equal(claimed(run, 's1'), true);
  const bad = withSendError(c, 's1', 'Tandem is not set up');
  assert.deepEqual(taskRows(linksOf(bad), { now }).map(r => [r.state, r.station]), [['stuck', 'Could not start']]);
});

test('Builds 8.7.0: a row carries the run panel fields; a finished run keeps only its steps, all done', () => {
  let env = withRun(blank(), { task: 't_1', part: 'Build it', res: { id: 'L1', folder: 'L1-a' }, now: 10 });
  env = withRun(env, { task: 't_2', part: 'Done one', res: { id: 'L2', folder: 'L2-b' }, now: 10 });
  const steps = [{ n: 'Plan', st: 'done' }, { n: 'Build', st: 'now' }, { n: 'Ship', st: 'next' }];
  const where = new Map([
    ['L1-a', { station: 'Build', state: 'run', file: '', steps, what: 'Writes the code', session: 'ses_1', busy: true, since: 5 }],
    ['L2-b', { station: 'Ship', state: 'gate', file: '', steps, pause: '/pause 2' }]
  ]);
  const rows = taskRows(linksOf(env), { where, done: new Set(['L2-b']), now: 20 });
  const a = rows.find(r => r.id === 't_1'), b = rows.find(r => r.id === 't_2');
  assert.deepEqual([a.steps, a.what, a.session, a.busy, a.since], [steps, 'Writes the code', 'ses_1', true, 5]);
  assert.deepEqual(b.steps.map(s => s.st), ['done', 'done', 'done']);
  assert.equal(b.session, undefined);
  assert.equal(b.pause, undefined);
});
