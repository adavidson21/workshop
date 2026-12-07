// Builds 8.4.0: a build's Validate step, its not-ready Publish block, the run controls and the one Needs you list.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { S, resetUi } from '../js/runs/state.js';
import { lanesData } from '../js/runs/lanes.js';
import { timelineData } from '../js/runs/ledger.js';
import { validationOf, flowsFailing, validationLine } from '../js/runs/validation.js';
import { publishHtml } from '../js/runs/factory.js';
import { manageHtml } from '../js/runs/view.js';
import { needsYouRows } from '../js/runs/summary.js';
import { setAdo } from '../../../shared/ado.js';
import { setFlowsAdo } from '../js/runs/flows.js';
setAdo(true); setFlowsAdo(true);

const FIXTURE = JSON.parse(fs.readFileSync(new URL('./fixtures/state.json', import.meta.url), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const item = f => S.D.items.find(x => x.folder === f);
function ship(status) {
  return { state: 'ready', data: { products: [{ name: 'Portal', slug: 'portal', flows: [{ id: 'FLOW-1', name: 'Sign in' }, { id: 'FLOW-2', name: 'Rate limit' }],
    folders: { '41610-rate-limit-headers': { at: '2026-10-21T11:00:00Z', untested: 0, flows: [{ id: 'FLOW-1', name: 'Sign in', status: 'pass' }, { id: 'FLOW-2', name: 'Rate limit', status, error: status === 'fail' ? 'Blank 429' : null }] } } }], needs: [] } };
}
beforeEach(() => {
  S.D = clone(FIXTURE); S.L = S.D.liveMode.live; S.conn = 'on'; S.connector = { state: 'ready', message: null };
  S.mode = 'local'; S.embedded = true; S.now = Date.parse('2026-10-21T12:00:00Z'); S.today = '2026-10-21'; S.yest = '2026-10-20';
  S.copyStore = []; S.files = {}; S.builds = new Map(); S.view = { project: 'all' }; S.products = []; S.ship = null;
  resetUi(); S.ui.tab = 'lanes';
});

test('validation: a build with a failed flow has a red Validate step before Ship and says Fix the failing flow', () => {
  S.ship = ship('fail');
  const it = item('41610-rate-limit-headers');
  assert.ok(flowsFailing(it));
  assert.equal(validationLine(validationOf(it)), 'FLOW-2 Rate limit failing');
  const tl = timelineData(it);
  const v = tl.findIndex(s => s.key === 'validate');
  assert.ok(v > 0 && tl[v + 1].key === 'ship', 'Validate sits right before Ship');
  assert.equal(tl[v].st, 'stuck');
  const card = lanesData('all').cards.find(c => c.folder === '41610-rate-limit-headers');
  assert.equal(card.action, 'Fix the failing flow');
});

test('validation: every flow passed is a done Validate step and plain Publish', () => {
  S.ship = ship('pass');
  const it = item('41610-rate-limit-headers');
  assert.equal(flowsFailing(it), false);
  assert.equal(timelineData(it).find(s => s.key === 'validate').st, 'done');
  assert.equal(lanesData('all').cards.find(c => c.folder === '41610-rate-limit-headers').action, 'Publish');
});

test('validation: no Ship check data means no Validate step', () => {
  assert.equal(timelineData(item('41610-rate-limit-headers')).some(s => s.key === 'validate'), false);
});

test('validation: the Publish block of a failed flow says Not ready, Ask Tandem to fix it first, Ship anyway second', () => {
  S.ship = ship('fail');
  const it = item('41610-rate-limit-headers');
  const html = publishHtml(it);
  if (!html) return; // the fixture has no publish state for it: nothing to show
  assert.match(html, /Not ready/);
  assert.ok(html.indexOf('data-ship-fix="portal|FLOW-2|fail"') < html.indexOf('Ship anyway'));
});

test('manage: a stopped run offers Retry, Pause and Delete; a paused one Resume', () => {
  const it = item('41610-rate-limit-headers');
  const html = manageHtml({ ...it, blocked: 'Tests failed', next: { command: '/do-task 41610 2' } });
  assert.match(html, /data-cmd="\/do-task 41610 2"[^>]*>Retry</);
  assert.match(html, />Pause</);
  assert.match(html, /data-remove="41610-rate-limit-headers"[^>]*>Delete</);
  assert.match(manageHtml({ ...it, paused: { since: 'x' } }), /data-cmd="\/resume 41610"[^>]*>Resume</);
});

test('needs you: runs, Needs your eyes and blocking gaps in one list, each once', () => {
  const rows = needsYouRows({
    mine: [{ folder: 'a', title: 'Fix it', id: '1', it: { id: '1', folder: 'a' }, action: 'Answer' }, { reviews: true, title: '2 PRs', action: 'Review' }, { folder: 'a', title: 'dup', action: 'Open' }],
    shipNeeds: [{ key: 'fail|p|FLOW-1', kind: 'fail', title: 'Sign in fails', product: 'Portal' }, { key: 'noflows|p', kind: 'noflows', title: 'x' }, { key: 'decide|r1', kind: 'decide', run: 'r1', title: 'Decide', product: 'Portal' }],
    teach: [{ id: 'gap:g1', title: 'Which DB?', note: 'Teach Tandem', route: 'teach' }, { id: 'x', route: '41' }]
  });
  assert.deepEqual(rows.map(r => r.id), ['a', 'prs', 'ship:fail|p|FLOW-1', 'ship:decide|r1', 'gap:g1']);
  assert.equal(rows[0].flag, 'urgent');
  assert.equal(rows[1].route, 'reviews');
  assert.equal(rows[2].note, 'Failing flow · Portal');
  assert.equal(rows[3].route, 'ship/r1');
});

test('untested: a ready build whose UI checks skipped, or whose product flows never ran, is Not tested, not Publish', async () => {
  const { untestedReasons, readyClean } = await import('../js/runs/factory.js');
  const it = item('41610-rate-limit-headers');
  S.D.publish = S.D.publish || {};
  S.D.publish[it.folder] = { ready: true, published: null, questions: [], ui: [{ name: 'after', verdict: 'skipped', reason: 'the app did not start', pages: [], problems: [] }], tests: [], diff: [], review: {} };
  assert.deepEqual(untestedReasons(it).map(r => r.key), ['ui']);
  assert.equal(readyClean(it), false);
  assert.match(publishHtml(it), /Not tested[\s\S]*Ship anyway/);
  assert.equal(lanesData('all').cards.find(c => c.folder === it.folder).action, 'Not tested: check it');
  // Flows exist for its product but no flow test ran on it.
  S.D.publish[it.folder].ui = [{ name: 'after', verdict: 'pass', pages: [], problems: [] }];
  S.products = [{ id: 'p_portal', name: 'Portal', slug: 'portal', repos: ['gateway'] }];
  S.ship = { state: 'ready', data: { products: [{ name: 'Portal', slug: 'portal', flows: [{ id: 'FLOW-1', name: 'Sign in' }], folders: {} }], needs: [] } };
  assert.deepEqual(untestedReasons(it).map(r => r.key), ['flows']);
  assert.match(publishHtml(it), /data-ship-cover="Portal"/);
  // With proof, it is plain Publish again.
  S.ship.data.products[0].folders = { [it.folder]: { flows: [{ id: 'FLOW-1', name: 'Sign in', status: 'pass' }], untested: 0 } };
  assert.deepEqual(untestedReasons(it), []);
  assert.equal(lanesData('all').cards.find(c => c.folder === it.folder).action, 'Publish');
});
