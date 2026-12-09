// Builds 7.0.0 Ledger (js/runs/ledger.js): the only view of the Agents tab since Builds 8.0.0. A thin floor strip, the runs, the open
// run's timeline and its details. On the synthetic fixture.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { S, resetUi } from '../js/runs/state.js';
import { lanesData, lanesHtml } from '../js/runs/lanes.js';
import { floorData } from '../js/runs/floor.js';
import { stripData, timelineData, ledgerHtml, markMoves } from '../js/runs/ledger.js';
import { setBoardFeed } from '../js/board.js';
import { setAdo } from '../../../shared/ado.js';
import { setFlowsAdo } from '../js/runs/flows.js';
setAdo(true); setFlowsAdo(true);

const FIXTURE = JSON.parse(fs.readFileSync(new URL('./fixtures/state.json', import.meta.url), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
function load() {
  S.D = clone(FIXTURE);
  S.L = S.D.liveMode.live;
  S.conn = 'on';
  S.connector = { state: 'ready', message: null };
  S.mode = 'local'; S.embedded = true; S.canNotify = false;
  S.now = Date.parse('2026-10-21T12:00:00Z');
  S.today = '2026-10-21'; S.yest = '2026-10-20';
  S.copyStore = []; S.files = {}; S.builds = new Map();
  S.view = { project: 'all' };
  resetUi();
  S.ui.tab = 'lanes';
}
beforeEach(load);
afterEach(() => setBoardFeed([]));
const card = folder => lanesData('all').cards.find(c => c.folder === folder);

test('Ledger is the only view: no view switch (Builds 8.0.0)', () => {
  S.view.lanes = 'floor';
  const html = lanesHtml();
  assert.doesNotMatch(html, /data-lane-view/);
  assert.match(html, /class="ln-body lg-body"><section class="lg-strip lg-sum"/);
  assert.doesNotMatch(html, /class="fl-floor"/);
});

test('the strip counts every card on a line once, and marks the stations that wait on you', () => {
  const fd = floorData(lanesData('all'));
  const sd = stripData(fd);
  const onLines = fd.code.concat(fd.paper).reduce((n, s) => n + s.cards.length, 0) + fd.express.length + fd.belt.length;
  const counted = sd.lines.reduce((n, l) => n + l.stations.reduce((m, s) => m + s.n, 0), 0);
  assert.equal(counted, onLines);
  assert.equal(sd.stuck, fd.stuck.length);
  const code = sd.lines.find(l => l.id === 'code');
  assert.deepEqual(code.stations.filter(s => s.you).map(s => s.id), ['plan', 'dock']);
  assert.ok(!code.stations.some(s => s.id === 'transit' && !s.n), 'In transit hides while empty');
  const dock = code.stations.find(s => s.id === 'dock');
  assert.ok(dock.hot >= 1, 'the fixture has a build waiting to publish');
  assert.match(ledgerHtml(lanesData('all'), '', ''), /class="lg-st you hot busy" title="Ship: \d+, \d+ waiting on you"/);
});

test('Builds 9.0.0: with nothing open, an action list: each row its step bar and the button for what it needs; no panel', () => {
  const html = ledgerHtml(lanesData('all'), '', '');
  assert.match(html, /<nav class="lg-left" aria-label="Runs"><section class="lg-group lg-g-mine" aria-label="Needs you">/);
  assert.match(html, /<button type="button" class="lg-run mine" data-lane-open="41610-rate-limit-headers" data-lane="ready" aria-expanded="false">/);
  // The approve gate has its own button on the row; a stopped run has Retry; a working one Stop and its live line.
  assert.match(html, /data-lane-open="41300-export-retry-fails"[\s\S]*?<div class="lg-acts"><button type="button" class="btn primary" data-auto="41300-export-retry-fails" data-act="approve-start"[^>]*>Approve</);
  assert.match(html, /data-lane-open="41502-csv-export"[\s\S]*?<div class="lg-acts"><button type="button" class="btn primary" data-run="41502-csv-export" data-cmd="\/do-task 41502 2"[^>]*>Retry</);
  assert.match(html, /data-lane-open="41207-fix-login-timeout"[\s\S]*?data-abort="ses_0001abc"[^>]*>Stop<\/button><\/div><\/div><span class="lg-segs"[\s\S]*?<p class="lg-live">/);
  assert.match(html, /<i class="d" title="Set up"><\/i><i class="w" title="Root cause"><\/i>/, 'the step bar: done, waiting on you, next');
  assert.doesNotMatch(html, /class="lg-pick"|lg-main/, 'no middle column');
  assert.doesNotMatch(html, /lg-side/);
});

test('Builds 9.0.0: a ready, proven build publishes from its row; one with no proof opens its details first', async () => {
  const F = '41610-rate-limit-headers';
  S.D.publish = { [F]: { ready: true, questions: [], ui: [], published: null } };
  const { untestedReasons } = await import('../js/runs/factory.js');
  const it = card(F).it;
  let html = ledgerHtml(lanesData('all'), '', '');
  if (untestedReasons(it).length) assert.match(html, new RegExp(`data-lane-details="${F}">Check before publishing<`));
  it.tests = { verdict: 'pass', passed: 3, failed: 0, flaky: 0, newTests: 0, acceptance: [], at: '2026-10-21T11:50:00Z' };
  html = ledgerHtml(lanesData('all'), '', '');
  if (!untestedReasons(it).length) assert.match(html, new RegExp(`data-publish="${F}"[^>]*>Publish <span class="out-mark"`));
  delete S.D.publish;
});

test('Builds 9.0.0: the live line says the step, what it runs, what it is doing and for how long', async () => {
  const { liveLineData, dur } = await import('../js/runs/ledger.js');
  S.L.sessions.ses_0001abc.activity = 'Running npm test';
  S.L.sessions.ses_0001abc.busySince = S.now - 185000;
  const c = card('41207-fix-login-timeout');
  const d = liveLineData(c, timelineData(c.it));
  assert.match(d.step, /^Build, step \d of \d$/);
  assert.equal(d.doing, 'Running npm test');
  assert.equal(d.since, '3m');
  assert.equal(liveLineData(card('41300-export-retry-fails'), []), null, 'idle: no live line');
  assert.deepEqual([dur(40000), dur(185000), dur(3900000)], ['40s', '3m', '1h 5m']);
});

test('an open run shows its flow as a timeline in place; Details adds its panel', () => {
  S.ui.laneSel = '41610-rate-limit-headers';
  let html = lanesHtml();
  assert.match(html, /class="lg-run on mine" data-lane-open="41610-rate-limit-headers"/);
  assert.match(html, /<ol class="lg-tl" aria-label="Steps">/);
  assert.doesNotMatch(html, /lg-side/);
  S.ui.laneDetails = '41610-rate-limit-headers';
  html = lanesHtml();
  assert.match(html, /<div class="lg-side"><div class="lg-grip" role="separator"[^>]*data-side-grip="1"[^>]*><\/div><aside class="ln-panel"/);
  const steps = timelineData(card('41610-rate-limit-headers').it);
  assert.ok(steps.length >= 4);
  assert.equal(steps[0].st, 'done');
  assert.equal(steps.filter(s => s.st !== 'done' && s.st !== 'next').length, 1, 'one step is current');
});

test('a step that waits on you is a gate; a stopped run is stuck there; no flow, no steps', () => {
  const it = { kind: 'item', lane: 'feature', stage: 'spec', folder: 'x' };
  const spec = timelineData(it).find(s => s.key === 'spec');
  assert.equal(spec.st, 'gate');
  assert.equal(spec.you, true);
  assert.equal(timelineData({ ...it, blocked: { reason: 'no repo' } }).find(s => s.key === 'spec').st, 'stuck');
  assert.deepEqual(timelineData(null), []);
  assert.deepEqual(timelineData({ kind: 'pr', folder: 'p' }), []);
});

test('titles are escaped', () => {
  S.D.items[0].title = '<img src=x onerror=alert(1)>';
  S.ui.laneSel = S.D.items[0].folder;
  const html = lanesHtml();
  assert.doesNotMatch(html, /<img src=x/);
});

test('the summary (9.0.0): only stations with work, agent stations marked, and markMoves lights up arrivals', () => {
  const html = ledgerHtml(lanesData(), null, '');
  assert.doesNotMatch(html, /lg-pip/, 'counts only; the list is where you act');
  assert.doesNotMatch(html, /data-st="code:test"/, 'an empty station is left out');
  assert.match(html, /class="lg-st busy at-work" title="Build: 1" data-st="code:build" data-n="1"/);
  assert.match(html, /class="lg-sline moving"/, 'a line with an agent at work has a moving belt');
  const st = stripData(floorData(lanesData()));
  for (const l of st.lines) for (const s of l.stations) assert.equal(s.pips.length, Math.min(6, s.n), `${l.id}:${s.id}`);
  const els = [{ n: 1 }, { n: 3 }].map((x, i) => ({ dataset: { st: `code:s${i}`, n: String(x.n) }, cls: new Set(), classList: { add(c) { this.owner.cls.add(c); } } }));
  els.forEach(e => { e.classList.owner = e; });
  const root = { querySelectorAll: () => els };
  const first = markMoves(root, {});
  assert.deepEqual(first, { 'code:s0': 1, 'code:s1': 3 });
  assert.equal(els.some(e => e.cls.size), false, 'the first paint lights nothing');
  els[0].dataset.n = '2';
  markMoves(root, first);
  assert.deepEqual([...els[0].cls], ['arrive']);
  assert.equal(els[1].cls.size, 0);
});

test('the details panel: default width, a dragged width, and expanded over the list (Builds 8.5.0)', () => {
  S.ui.laneSel = S.ui.laneDetails = '41610-rate-limit-headers';
  S.view = { sideW: 0, sideWide: false };
  let html = lanesHtml();
  assert.match(html, /<div class="lg lg-list has-panel">/, 'no width set: the CSS default');
  assert.match(html, /data-side-wide="1" aria-pressed="false" aria-label="Expand the details"/);
  S.view = { sideW: 700, sideWide: false };
  html = lanesHtml();
  assert.match(html, /<div class="lg lg-list has-panel" style="--lg-side-w:700px">/);
  assert.match(html, /data-side-grip="1"[^>]*aria-valuenow="700"/);
  S.view = { sideW: 700, sideWide: true };
  html = lanesHtml();
  assert.match(html, /<div class="lg lg-list has-panel wide" style="--lg-side-w:700px">/);
  assert.doesNotMatch(html, /data-side-grip/, 'expanded: nothing to drag');
  assert.match(html, /<p class="ln-wtitle">Send rate limit headers<\/p>/, 'expanded: the panel names its run');
  assert.match(html, /data-side-wide="1" aria-pressed="true" aria-label="Show the runs again"/);
  S.ui.laneSel = '';
  S.view = { sideW: 700, sideWide: true };
  assert.doesNotMatch(ledgerHtml(lanesData('all'), '', ''), /wide|--lg-side-w/, 'no open run: no panel settings');
  S.view = undefined;
});

test('Builds 9.1.0: Check again leads on a build that sat a day or whose base moved, and a failed check blocks Publish', async () => {
  const { staleOf, recheckLineHtml, staleTagHtml } = await import('../js/runs/recheck.js');
  const { readyClean, publishHtml } = await import('../js/runs/factory.js');
  const F = '41610-rate-limit-headers';
  S.D.publish = { [F]: { ready: true, questions: [], ui: [], published: null } };
  const it = card(F).it;
  it.tests = { verdict: 'pass', passed: 3, failed: 0, flaky: 0, newTests: 0, acceptance: [], at: '2026-10-21T11:50:00Z' };
  it.modifiedMs = S.now - 600000;
  it.pr = (it.pr || []).map(p => ({ ...p, behind: 0 }));
  assert.equal(staleOf(it), null, 'checked 10 minutes ago, base unchanged');
  assert.equal(staleTagHtml(it), '');

  it.tests.at = '2026-10-19T09:00:00Z';
  it.modifiedMs = Date.parse('2026-10-19T09:00:00Z');
  const s = staleOf(it);
  assert.ok(s && s.old && !s.behind);
  assert.match(s.text, /last checked 2 days ago/);
  let html = ledgerHtml(lanesData('all'), '', '');
  assert.match(html, /<span class="lg-tag stale"[^>]*>Sat a while<\/span>/);
  assert.match(html, new RegExp(`data-run="${F}" data-cmd="/recheck 41610"[^>]*>Check again</button><button type="button" class="btn" data-publish="${F}"`), 'Check again first, Publish still there but not primary');
  assert.equal(readyClean(it), false, 'Publish all ready leaves it out');
  assert.match(recheckLineHtml(it), /Last checked 2 days ago\. Check again brings it in/);

  if (it.pr.length) {
    it.tests.at = '2026-10-21T11:50:00Z'; it.modifiedMs = S.now - 600000;
    it.pr[0].behind = 4; it.pr[0].target = 'main';
    assert.match(staleOf(it).text, /^main has 4 new commits$/);
    assert.match(staleTagHtml(it), />Base moved</);
    it.pr[0].behind = 0;
  }

  it.recheck = { result: 'FAIL', at: '2026-10-21 11:55', atMs: S.now - 300000, baseMoved: true, repos: [{ repo: 'api', catchUp: 'clean', build: 'pass', unit: 'fail', tests: null, failing: ['RateLimitTests.Header'] }] };
  html = ledgerHtml(lanesData('all'), '', '');
  assert.match(html, new RegExp(`data-lane-details="${F}">Check before publishing<`));
  assert.match(html, />Check failed</);
  assert.match(publishHtml(it), /Checked again and it no longer passes[\s\S]*api: RateLimitTests\.Header[\s\S]*Ship anyway/);

  it.recheck = { result: 'PASS', at: '2026-10-21 11:55', atMs: S.now - 300000, baseMoved: true, repos: [] };
  it.tests.at = '2026-10-19T09:00:00Z';
  assert.equal(staleOf(it), null, 'a passing check resets the clock');
  assert.match(publishHtml(it), /Checked again 5 min ago: build and tests passed\. Brought in the latest/);
  delete S.D.publish;
});

test('Workshop 1.37.0: while focus holds alerts the Ledger says so, and the runs that need you still show', () => {
  S.holding = { count: 3, until: '12:00' };
  const html = ledgerHtml(lanesData('all'), '', '');
  assert.match(html, /<span class="lg-hn">Holding 3<\/span> Focus: 3 alerts wait until 12:00\./);
  assert.match(html, /lg-g-mine/, 'Needs you is still listed');
  S.holding = null;
  assert.doesNotMatch(ledgerHtml(lanesData('all'), '', ''), /lg-holding/);
});

test('Builds 9.4.0: My list shows Tasks\' open to-dos after Needs you, adds with Enter, ticks and sends through handoffs', async () => {
  const My = await import('../js/runs/mylist.js');
  const env = { schema: 'tasks.summary', version: 1, items: [{ id: 'tasks', kind: 'list', title: 'Open tasks', count: 11,
    rows: Array.from({ length: 10 }, (_, i) => ({ id: 't_' + i, title: 'To-do <' + i + '>', route: 'task/t_' + i })).concat([{ id: 'bad id', title: 'x' }]) }] };
  S.myList = My.myListOf(env);
  assert.equal(S.myList.rows.length, 10, 'a row with a bad id is dropped');
  S.taskRuns = { env: null, links: [{ task: 't_1', folder: 'L5-x' }] };
  let html = ledgerHtml(lanesData('all'), '', '');
  const mine = html.indexOf('lg-g-mine'), my = html.indexOf('lg-g-my');
  assert.ok(mine > 0 && my > mine, 'My list comes right after Needs you');
  assert.match(html, /<h2>My list <span class="lg-n">11<\/span><\/h2>/);
  assert.match(html, /data-my-done="t_0" aria-label="Done: To-do &lt;0&gt;"/);
  assert.match(html, /data-my-send="t_0"/);
  assert.doesNotMatch(html, /data-my-send="t_1"/, 'already with the agents');
  assert.match(html, /With the agents/);
  assert.doesNotMatch(html, /t_8/, `only the first ${My.SHOW}`);
  assert.match(html, /data-my-all="1">3 more in Tasks/);
  S.ui.myTicked = { t_0: true };
  S.ui.myAdded = [{ title: 'Call the vendor', at: 1 }];
  html = ledgerHtml(lanesData('all'), '', '');
  assert.doesNotMatch(html, /data-my-done="t_0"/);
  assert.match(html, /lg-todo pending[^]*Call the vendor[^]*Adding…/);
  const now = new Date('2026-12-08T15:00:00Z');
  assert.deepEqual(My.addOffer('  Call   the vendor ', now).payload, { kind: 'task', title: 'Call the vendor' });
  assert.equal(My.addOffer('   ', now), null);
  const d = My.doneOffer('t_2', 'To-do 2', now);
  assert.equal(d.to, 'tasks'); assert.equal(d.accepted, true); assert.deepEqual(d.payload, { kind: 'done', task: 't_2' });
  assert.equal(My.doneOffer('no good', 'x', now), null);
  assert.equal(My.myListOf({ items: [] }), null);
  S.myList = null; S.ui.myTicked = {}; S.ui.myAdded = [];
  assert.doesNotMatch(ledgerHtml(lanesData('all'), '', ''), /lg-g-my/, 'no Tasks summary: no group');
});
