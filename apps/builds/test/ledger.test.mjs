// Builds 7.0.0 Ledger (js/runs/ledger.js): the default view of the Agents tab. A thin floor strip, the runs, the open
// run's timeline and its details. On the synthetic fixture.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { S, resetUi } from '../js/runs/state.js';
import { lanesData, lanesHtml, laneView } from '../js/runs/lanes.js';
import { floorData } from '../js/runs/floor.js';
import { stripData, timelineData, ledgerHtml } from '../js/runs/ledger.js';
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

test('Ledger is the default view, first of Ledger, Floor and List', () => {
  assert.equal(laneView(), 'ledger');
  const html = lanesHtml();
  assert.equal([...html.matchAll(/data-lane-view="(\w+)"/g)].map(m => m[1]).join(','), 'ledger,floor,list');
  assert.match(html, /data-lane-view="ledger" aria-pressed="true"/);
  assert.match(html, /class="ln-body lg-body"><section class="lg-strip"/);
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
  assert.match(ledgerHtml(lanesData('all'), '', ''), /class="lg-st you hot busy" title="Loading dock: \d+, \d+ waiting on you"/);
});

test('with nothing open: runs on the left grouped like List, and a prompt to pick one; no panel', () => {
  const html = ledgerHtml(lanesData('all'), '', '');
  assert.match(html, /<nav class="lg-left" aria-label="Runs"><section class="lg-group" aria-label="Needs you">/);
  assert.match(html, /<button type="button" class="lg-run mine" data-lane-open="41610-rate-limit-headers" data-lane="ready" aria-pressed="false">/);
  assert.match(html, /class="lg-pick"/);
  assert.doesNotMatch(html, /lg-side/);
});

test('an open run shows its flow as a timeline and the same panel as Floor and List', () => {
  S.ui.laneSel = '41610-rate-limit-headers';
  const html = lanesHtml();
  assert.match(html, /class="lg-run on mine" data-lane-open="41610-rate-limit-headers"/);
  assert.match(html, /<ol class="lg-tl" aria-label="Steps">/);
  assert.match(html, /<div class="lg-side"><aside class="ln-panel"/);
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
