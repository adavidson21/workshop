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
  assert.match(ledgerHtml(lanesData('all'), '', ''), /class="lg-st you hot busy" title="Ship: \d+, \d+ waiting on you"/);
});

test('with nothing open: runs on the left grouped like List, and a prompt to pick one; no panel', () => {
  const html = ledgerHtml(lanesData('all'), '', '');
  assert.match(html, /<nav class="lg-left" aria-label="Runs"><section class="lg-group" aria-label="Needs you">/);
  assert.match(html, /<button type="button" class="lg-run mine" data-lane-open="41610-rate-limit-headers" data-lane="ready" aria-pressed="false">/);
  assert.match(html, /class="lg-pick"/);
  assert.doesNotMatch(html, /lg-side/);
});

test('an open run shows its flow as a timeline and its panel', () => {
  S.ui.laneSel = '41610-rate-limit-headers';
  const html = lanesHtml();
  assert.match(html, /class="lg-run on mine" data-lane-open="41610-rate-limit-headers"/);
  assert.match(html, /<ol class="lg-tl" aria-label="Steps">/);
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

test('motion on the strip (8.1.0): a pip per card that opens its run, agent stations marked, and markMoves lights up arrivals', () => {
  const html = ledgerHtml(lanesData(), null, '');
  assert.match(html, /<button type="button" class="lg-pip mine" data-lane-open="41300-export-retry-fails" title="Export retry fails after one attempt"/);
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

test('the details panel: default width, a dragged width, and expanded over the timeline (Builds 8.5.0)', () => {
  S.ui.laneSel = '41610-rate-limit-headers';
  S.view = { sideW: 0, sideWide: false };
  let html = lanesHtml();
  assert.match(html, /<div class="lg has-panel">/, 'no width set: the CSS default');
  assert.match(html, /data-side-wide="1" aria-pressed="false" aria-label="Expand the details"/);
  S.view = { sideW: 700, sideWide: false };
  html = lanesHtml();
  assert.match(html, /<div class="lg has-panel" style="--lg-side-w:700px">/);
  assert.match(html, /data-side-grip="1"[^>]*aria-valuenow="700"/);
  S.view = { sideW: 700, sideWide: true };
  html = lanesHtml();
  assert.match(html, /<div class="lg has-panel wide" style="--lg-side-w:700px">/);
  assert.doesNotMatch(html, /data-side-grip/, 'expanded: nothing to drag');
  assert.match(html, /<p class="ln-wtitle">Send rate limit headers<\/p>/, 'expanded: the panel names its run');
  assert.match(html, /data-side-wide="1" aria-pressed="true" aria-label="Show the timeline again"/);
  S.ui.laneSel = '';
  S.view = { sideW: 700, sideWide: true };
  assert.doesNotMatch(ledgerHtml(lanesData('all'), '', ''), /wide|--lg-side-w/, 'no open run: no panel settings');
  S.view = undefined;
});
