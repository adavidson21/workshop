// The task's live run panel (Tasks 13.6.0, js/run-panel.js): which run leads, its one line, and its HTML. Synthetic data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panelRun, runPanelHtml, since, stepLine } from '../js/run-panel.js';

const steps = [{ n: 'Plan', st: 'done' }, { n: 'Build', st: 'now' }, { n: 'Review', st: 'next' }, { n: 'Ship', st: 'next' }];

test('the run that needs you leads, then a stopped one, then one working, then the newest', () => {
  const a = { state: 'done' }, b = { state: 'run' }, c = { state: 'gate' }, d = { state: 'stuck' };
  assert.equal(panelRun([a, b, c, d]), c);
  assert.equal(panelRun([a, b, d]), d);
  assert.equal(panelRun([a, b]), b);
  assert.equal(panelRun([a]), a);
  assert.equal(panelRun([]), null);
});

test('its line names the step, out of how many, and how long ago it changed', () => {
  const now = 10 * 60000;
  assert.deepEqual(stepLine({ state: 'run', steps, since: now - 4 * 60000 }, now), { head: 'Agents working', where: 'Build, 2 of 4 · 4 min' });
  assert.deepEqual(stepLine({ state: 'gate', station: 'Ship' }, now), { head: 'Waiting on you', where: 'Ship' });
  assert.equal(stepLine({ state: 'done', steps: steps.map(s => ({ ...s, st: 'done' })) }, now).where, '4 of 4 steps');
  assert.equal(since(0), '');
  assert.equal(since(now - 3 * 3600000, now), '3 h');
});

test('the panel draws the steps and offers Stop while it works, Answer when it waits, Pause from Builds', () => {
  const run = runPanelHtml({ state: 'run', title: 'Fix <it>', steps, session: 'ses_1', busy: true, folder: 'L1-a', route: 'L1-a', pause: '/pause 1' }, 'Agents');
  assert.match(run, /rp-step now/);
  assert.match(run, /data-d="run-stop" data-session="ses_1"/);
  assert.match(run, /data-cmd="\/pause 1"/);
  assert.match(run, /Fix &lt;it&gt;/);
  assert.match(run, /Right now/);
  const gate = runPanelHtml({ state: 'gate', title: 'x', steps, route: 'L1-a' }, 'Agents');
  assert.match(gate, /Answer in Agents/);
  assert.doesNotMatch(gate, /run-stop/);
});
