// Builds 6.4.0 floor (js/runs/floor.js; plan: claude/loom-floor-v1-plan.md in the Workshop project): the lanes'
// cards placed at stations on a code line and a research line, stuck cards in their own bin. The Ledger draws them
// (Builds 8.0.0: Floor and List are gone). On the synthetic fixture.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { S, resetUi } from '../js/runs/state.js';
import { lanesData, lanesHtml } from '../js/runs/lanes.js';
import { CODE, PAPER, motionOf, lineOf, stationOf, floorData, epicPanelHtml, rowsData, onboardPickHtml, coverPickHtml, testsBadge, toldStep, flowSummary, whereMap } from '../js/runs/floor.js';
import { setBoardFeed } from '../js/board.js';
import { setAdo } from '../../../shared/ado.js';
import { setFlowsAdo } from '../js/runs/flows.js';
// These checks are written for Azure DevOps on; no-ado.test.mjs covers it off.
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
  S.view = { project: 'all', lanes: 'ledger' };
  resetUi();
  S.ui.tab = 'lanes';
}
beforeEach(load);
afterEach(() => setBoardFeed([]));
const card = folder => lanesData('all').cards.find(c => c.folder === folder);
const where = () => {
  const fd = floorData(lanesData('all'));
  const out = {};
  for (const [line, list] of [['code', fd.code], ['paper', fd.paper]]) for (const s of list) for (const c of s.cards) out[c.folder] = line + ':' + s.id;
  for (const c of fd.stuck) out[c.folder] = 'stuck';
  for (const c of fd.express) out[c.folder] = 'express:' + c.station;
  return out;
};

test('two lines: the code line ends at the Ship, the research line at the Read it; your gates are the ends', () => {
  assert.deepEqual(CODE.map(s => s.id), ['plan', 'build', 'test', 'ui', 'review', 'fix', 'dock', 'transit']);
  assert.deepEqual(PAPER.map(s => s.id), ['plan', 'research', 'write', 'review', 'out']);
  assert.deepEqual(CODE.filter(s => s.you).map(s => s.id), ['plan', 'dock']);
  assert.deepEqual(PAPER.filter(s => s.you).map(s => s.id), ['plan', 'out']);
  assert.equal(lineOf({ kind: 'build' }), 'code');
  for (const k of ['ask', 'diagnose', 'docs', 'epic']) assert.equal(lineOf({ kind: k }), 'paper', k);
  for (const k of ['request', 'handoff', 'review', 'other']) assert.equal(lineOf({ kind: k }), 'other', k);
});

test('every fixture run is at the station its lane and step say; a stopped one is stopped', () => {
  assert.deepEqual(where(), {
    '41455-audit-log-filter': 'code:plan',
    '41300-export-retry-fails': 'code:plan',
    '41207-fix-login-timeout': 'code:build',
    '41610-rate-limit-headers': 'code:dock',
    '41502-csv-export': 'stuck',
    'tsd-billing-api': 'paper:review',
    'spike-cache-options': 'paper:out'
  });
});

test('what the session is doing picks Test, UI check and the Fix', () => {
  const it = S.D.items.find(i => i.folder === '41207-fix-login-timeout');
  S.L.sessions.ses_0001abc.activity = 'Running the tests (npm test)';
  assert.equal(stationOf(card(it.folder)), 'test');
  it.stage = 'review';
  S.L.sessions.ses_0001abc.activity = 'Taking UI screenshots';
  assert.equal(stationOf(card(it.folder)), 'ui');
  S.L.sessions.ses_0001abc.activity = 'Reading the diff';
  assert.equal(stationOf(card(it.folder)), 'review');
  S.L.autopilot = { [it.folder]: { status: 'running', fixRounds: 1 } };
  assert.equal(stationOf(card(it.folder)), 'fix', 'a review round after the first is the Fix');
  S.L.autopilot[it.folder].status = 'stopped';
  assert.equal(stationOf(card(it.folder)), 'stuck', 'a stopped autopilot is stopped');
});

test('a running autopilot moves the card with the command it runs, before the item files catch up (6.14.0)', async () => {
  const { laneOf } = await import('../js/runs/lanes.js');
  const it = S.D.items.find(i => i.folder === '41207-fix-login-timeout');
  it.stage = 'plan';
  S.L.sessions.ses_0001abc.activity = '';
  S.L.autopilot = { [it.folder]: { status: 'running', command: '/spec 41207 auto', fixRounds: 0 } };
  assert.equal(stationOf(card(it.folder)), 'plan', 'still planning');
  for (const [cmd, st] of [['/approve 41207 plan', 'build'], ['/do-task 41207 2', 'build'], ['/review 41207 auto', 'review'], ['/pr 41207', 'review'], ['/revise 41207 auto', 'fix']]) {
    S.L.autopilot[it.folder].command = cmd;
    assert.equal(stationOf(card(it.folder)), st, cmd);
  }
  S.L.autopilot[it.folder].command = '/approve 41207 plan';
  assert.equal(laneOf(it), 'work', 'its lane is Work too');
  S.L.sessions.ses_0001abc.activity = 'Running the tests (npm test)';
  S.L.autopilot[it.folder].command = '/do-task 41207 2';
  assert.equal(stationOf(card(it.folder)), 'test');
  S.L.autopilot[it.folder].fixRounds = 1;
  assert.equal(stationOf(card(it.folder)), 'fix', 'fix tasks after a review are the Fix');
  S.L.autopilot[it.folder].status = 'queued';
  assert.equal(stationOf(card(it.folder)), 'plan', 'queued waits where its files say');
});

test('express lane: a quick change autopilot is building rides above the line; at a gate it is back on the line', () => {
  const it = S.D.items.find(i => i.folder === '41207-fix-login-timeout');
  it.lane = 'quick';
  S.L.autopilot = { [it.folder]: { status: 'running' } };
  assert.equal(where()[it.folder], 'express:build');
  it.stage = 'quick';
  assert.equal(where()[it.folder], 'code:plan', 'a quick plan that was not clean waits at the Plan');
});






// Builds 6.5.0 (eng-agents Core 4.10.0, connector 1.23.0): epics hand off to builds; products onboard as new lines.
function addStory(folder, id, n, stage, deps = []) {
  const base = S.D.items.find(i => i.folder === '41207-fix-login-timeout');
  S.D.items.push({ ...clone(base), folder, id, title: 'Story ' + n, stage, bucket: 'active', paused: false, blocked: null,
    story: { epic: 'scope-ws', story: n, dependsOn: deps, repos: ['api'], areas: ['api/src'], breakdown: true } });
}

test('stories wear the brand outline; one not started yet rides the hand-off belt; a tracker card per epic', () => {
  addStory('L50-create', 'L50', '1.1', 'build');
  addStory('L51-invite', 'L51', '1.2', 'start', ['L50']);
  S.D.epics = [{ folder: 'scope-ws', title: 'Team workspaces', asked: '2026-11-19T10:00:00Z', total: 2, ready: 0,
    stories: [{ folder: 'L50-create', id: 'L50', story: '1.1', title: 'Story 1.1', stage: 'build' }, { folder: 'L51-invite', id: 'L51', story: '1.2', title: 'Story 1.2', stage: 'start' }] }];
  const fd = floorData(lanesData('all'));
  assert.deepEqual(fd.belt.map(c => c.folder), ['L51-invite']);
  assert.ok(fd.code.find(s => s.id === 'build').cards.some(c => c.folder === 'L50-create'));
  assert.deepEqual(fd.epics[0].stories.map(x => [x.story, x.at, x.atName]), [['1.1', 'build', 'Build'], ['1.2', 'belt', 'On the belt']]);
  const html = lanesHtml();
  assert.match(html, /<article class="fl-epic" aria-label="Epic Team workspaces">.*?<span class="fl-eready">0 of 2 ready<\/span>/);
  assert.match(html, /data-lane-open="L51-invite"><span class="fl-sid">1\.2<\/span><span class="fl-stitle">Story 1\.2<\/span><span class="fl-sat at-belt">On the belt<\/span>/);
  assert.ok(html.indexOf('fl-handoff') > html.indexOf('lg-left'), 'under the Ledger\'s runs');
});

test('an epic with an approved breakdown offers Build the stories here; once asked, it says how far along it is', () => {
  const ep = { folder: 'scope-ws', kind: 'scope', title: 'Team workspaces', state: 'Milestones approved', files: [] };
  assert.match(epicPanelHtml(ep), /data-epic-build="scope-ws">Build the stories here</);
  assert.equal(epicPanelHtml({ ...ep, state: 'Stories in review' }), '', 'not before the breakdown is approved');
  S.D.epics = [{ folder: 'scope-ws', title: 'Team workspaces', asked: '2026-11-19T10:00:00Z', total: 3, ready: 1, stories: [] }];
  const html = epicPanelHtml(ep);
  assert.match(html, /1 of 3 stories ready to publish/);
  assert.doesNotMatch(html, /data-epic-build/);
  assert.equal(epicPanelHtml(S.D.items.find(i => i.folder === '41207-fix-login-timeout')), '', 'only epics');
});

test('Builds 9.0.0: a product being onboarded is a run in the list, its five steps lit, gaps and the trial run one click away', () => {
  S.D.onboarding = [{ product: 'Sample <Portal>', gaps: 2, repos: ['api'], live: null, trial: { folder: '41207-fix-login-timeout', id: 'L52', stage: 'build' },
    steps: [{ id: 'add', name: 'Add', st: 'done' }, { id: 'scan', name: 'Scan', st: 'done' }, { id: 'gaps', name: 'Fill the gaps', st: 'now' }, { id: 'trial', name: 'Trial run', st: 'now' }, { id: 'live', name: 'Live', st: 'next' }] },
    { product: 'Billing', gaps: 0, live: '2026-11-19', trial: null, steps: [{ id: 'add', name: 'Add', st: 'done' }, { id: 'live', name: 'Live', st: 'done' }] }];
  let html = lanesHtml();
  assert.doesNotMatch(html, /fl-new|New lines/, 'no box under the list');
  const needs = html.slice(html.indexOf('aria-label="Needs you"'), html.indexOf('aria-label="Running"'));
  assert.match(needs, /data-lane-open="onboard:sample &lt;portal&gt;"[^>]*><span class="lg-rt">Onboard Sample &lt;Portal&gt;<\/span><span class="lg-rm">Onboarding · /);
  assert.match(needs, /<button type="button" class="btn primary" data-lane-filter="teach">Answer 2 gaps<\/button>/);
  assert.match(needs, /<i class="d" title="Scan"><\/i><i class="w" title="Fill the gaps"><\/i><i class="n" title="Trial run"><\/i><i class="" title="Live"><\/i>/);
  assert.doesNotMatch(html, /Onboard Billing/, 'a live product leaves the list');
  S.ui.laneSel = 'onboard:sample <portal>';
  html = lanesHtml();
  assert.match(html, /data-lane-open="41207-fix-login-timeout">Open trial run L52</);
  assert.match(html, /data-onboard-dismiss="Sample &lt;Portal&gt;"[^>]*>Hide</);
});

test('Builds 9.0.0: /onboard-product is the onboarding run, not a Feature card; a working one has Stop', () => {
  S.L.others = [{ session: 'ses_onb', command: '/onboard-product Billing', at: Date.parse('2026-10-21T11:55:00Z') }];
  S.L.sessions.ses_onb = { id: 'ses_onb', title: '/onboard-product Billing', status: 'busy', activity: 'Reading billing-api', busySince: Date.parse('2026-10-21T11:57:00Z'), command: '/onboard-product Billing' };
  S.D.onboarding = [{ product: 'Billing', gaps: 0, live: null, trial: null, session: 'ses_onb', at: '2026-10-21T11:55:00Z',
    steps: [{ id: 'add', name: 'Add', st: 'done' }, { id: 'scan', name: 'Scan', st: 'now' }, { id: 'gaps', name: 'Fill the gaps', st: 'next' }, { id: 'trial', name: 'Trial run', st: 'next' }, { id: 'live', name: 'Live', st: 'next' }] }];
  const cards = lanesData('all').cards;
  assert.equal(cards.filter(c => /onboard-product/.test(c.title)).length, 0, 'no "/onboard-product Billing" card');
  const c = cards.find(x => x.kind === 'onboard');
  assert.equal(c.title, 'Onboard Billing');
  assert.equal(c.mine, false);
  const html = lanesHtml();
  const running = html.slice(html.indexOf('aria-label="Running"'));
  assert.match(running, /Onboard Billing<\/span><span class="lg-rm">Onboarding<\/span>/);
  assert.match(running, /data-abort="ses_onb"[^>]*>Stop</);
  assert.match(running, /<b>Scan, step 2 of 5<\/b><code>\/onboard-product Billing<\/code><span>Reading billing-api<\/span><\/span><span class="lg-since">3m<\/span>/);
});

test('Hide on setup hides Getting set up; onboarding runs stay in the list', async () => {
  const { onboardHtml } = await import('../js/runs/view.js');
  S.D.onboarding = [{ product: 'Billing', gaps: 0, live: null, trial: null, steps: [{ id: 'add', name: 'Add', st: 'done' }] }];
  S.view.hideSetup = true;
  assert.doesNotMatch(lanesHtml(), /fl-new/);
  assert.match(lanesHtml(), /Onboard Billing/);
  assert.equal(onboardHtml(), '');
});

// Builds 6.6.0 (eng-agents Core 4.12.0, connector 1.24.0).
test("Tandem's step.md places a build at its station, when it fits the item's stage", () => {
  const it = S.D.items.find(i => i.folder === '41207-fix-login-timeout');
  S.L.sessions.ses_0001abc.activity = 'Reading files';
  it.step = { name: 'test', at: '2026-10-21T11:50:00Z' };
  assert.equal(stationOf(card(it.folder)), 'test', 'no guessing: step.md says test');
  it.step = { name: 'ui', at: '2026-10-21T11:50:00Z' };
  assert.equal(toldStep(it), 'ui', 'eng-agents Core 4.15.0: a task checks its own pages while it builds');
  assert.equal(stationOf(card(it.folder)), 'ui');
  it.step = { name: 'build', at: '2026-10-21T11:50:00Z' };
  S.D.reviews = { [it.folder]: { 'web-app': { status: 'revising', revision: 1, sentBack: 2 } } };
  assert.equal(stationOf(card(it.folder)), 'fix', 'a Send back builds its fix tasks in the Fix');
  delete S.D.reviews;
  it.step = { name: 'ui', at: '2026-10-21T11:50:00Z' };
  it.stage = 'review';
  assert.equal(stationOf(card(it.folder)), 'ui');
  it.step = { name: 'fix', at: '2026-10-21T11:50:00Z' };
  assert.equal(stationOf(card(it.folder)), 'fix');
});


test('rows are grouped Needs you, Running and Also waiting, each with its station track', () => {
  const groups = rowsData(lanesData('all'));
  assert.deepEqual(groups.map(g => g.id), ['mine', 'running']);
  const pub = groups[0].rows.find(r => r.c.folder === '41610-rate-limit-headers');
  assert.equal(pub.where, 'Ship');
  assert.deepEqual(pub.track.map(t => t.st), ['done', 'done', 'done', 'done', 'done', 'done', 'now', 'next']);
  const stuck = groups[0].rows.find(r => r.c.folder === '41502-csv-export');
  assert.equal(stuck.where, 'Stopped');
  assert.ok(stuck.track.some(t => t.st === 'stuck'), 'the station it stopped at is marked');
  const spike = groups[0].rows.find(r => r.c.folder === 'spike-cache-options');
  assert.equal(spike.track.length, 5, 'paper runs use the research line');
  const html = lanesHtml();
  assert.doesNotMatch(html, /data-lane-view/, 'one view, no switch (Builds 8.0.0)');
  assert.match(html, /<section class="lg-group lg-g-mine" aria-label="Needs you"><h2>Needs you <span class="lg-n">\d+<\/span>/);
  assert.match(html, /class="lg-run mine" data-lane-open="41610-rate-limit-headers" data-lane="ready"[^>]*>.*?Ship/);
});

test('Onboard a product lists your products with repos that are not onboarding yet; a pick starts it', () => {
  let html = lanesHtml();
  assert.match(html, /data-onboard-toggle="1" aria-expanded="false"><span>Onboard a product</);
  assert.equal(onboardPickHtml(), '', 'closed until opened');
  S.ui.onboardPick = true;
  S.products = [{ name: 'Sample Portal', repos: ['api'] }, { name: 'No repos', repos: [] }, { name: 'Old', repos: ['x'], archived: true }, { name: 'Billing', repos: ['b', 'c'] }];
  S.D.onboarding = [{ product: 'billing', steps: [] }];
  html = onboardPickHtml();
  assert.match(html, /data-onboard-go="Sample Portal"><span class="ln-ptitle">Sample Portal<\/span><span class="ln-ptype">1 repo<\/span>/);
  assert.doesNotMatch(html, /No repos|Old|Billing/);
  S.products = [];
  assert.match(onboardPickHtml(), /All onboarded/);
  assert.doesNotMatch(onboardPickHtml(), /ln-pnote/, 'the explanation is behind a ? hint, not a paragraph');
});

test('regression tests on the floor (Builds 6.8.0): cards show failing, flaky or added tests; backfill items are marked Tests', () => {
  const it = S.D.items.find(i => i.folder === '41207-fix-login-timeout');
  assert.equal(testsBadge(it), null, 'no badge before the suite runs');
  it.tests = { verdict: 'fail', passed: 40, failed: 2, flaky: 0, newTests: 1, acceptance: ['AC-1'], at: '2026-10-21T11:50:00Z' };
  assert.deepEqual(testsBadge(it), { cls: 'bad', text: '2 tests failing' });
  it.tests = { ...it.tests, verdict: 'pass', failed: 0, flaky: 1 };
  assert.deepEqual(testsBadge(it), { cls: 'warn', text: '1 flaky' });
  it.tests = { ...it.tests, flaky: 0, newTests: 3 };
  assert.deepEqual(testsBadge(it), { cls: 'ok', text: '+3 tests' });
  it.tests = { ...it.tests, verdict: 'skipped' };
  assert.equal(testsBadge(it), null, 'a skipped suite says nothing on the card');
});

test('Add regression tests lists your products with repos; a pick runs tests.cover with the optional area', () => {
  let html = lanesHtml();
  assert.match(html, /data-cover-toggle="1" aria-expanded="false"><span>Add regression tests</);
  assert.equal(coverPickHtml(), '', 'closed until opened');
  S.ui.coverPick = true;
  S.products = [{ name: 'Sample Portal', repos: ['api'] }, { name: 'No repos', repos: [] }, { name: 'Old', repos: ['x'], archived: true }];
  html = coverPickHtml();
  assert.match(html, /data-cover-go="Sample Portal"><span class="ln-ptitle">Sample Portal<\/span>/);
  assert.match(html, /id="ln-cover-area" data-draft="lanes:cover"/);
  assert.doesNotMatch(html, /No repos|Old/);
  assert.match(lanesHtml(), /ln-cover/);
  S.products = [];
  assert.match(coverPickHtml(), /No products with repos yet/);
  assert.doesNotMatch(coverPickHtml(), /ln-pnote/);
});

test('after Publish (connector 1.28.0): In transit with what its PR waits on, Push fix is your turn, merged today is Delivered', async () => {
  const { transitBadge, shippedState } = await import('../js/runs/floor.js');
  const { agentQueue } = await import('../js/runs/summary.js');
  const { publishHtml } = await import('../js/runs/factory.js');
  const F = '41610-rate-limit-headers';
  const it = S.D.items.find(i => i.folder === F);
  const watch = over => ({ found: true, checkedAt: '2026-10-21T11:58:00Z', pr: { id: 12, url: 'https://github.com/acme/gateway/pull/12' }, ci: 'running', checks: [], review: 'waiting', comments: 0, conflict: false, merged: false, fix: null, ...over });
  S.D.publish = { [F]: { ready: true, questions: [], ui: [], published: { at: '2026-10-21T11:00:00Z', repos: [{ repo: 'gateway', branch: 'b', target: 'main', pr: null, watch: watch() }] } } };
  assert.equal(shippedState(it), 'transit');
  assert.equal(where()[F], 'code:transit');
  assert.deepEqual(transitBadge(it), { cls: 'ok', text: 'CI running' });
  const rec = S.D.publish[F].published.repos[0];
  rec.watch = watch({ ci: 'failed', checks: [{ name: 'test', state: 'failed', url: 'https://github.com/acme/gateway/runs/1' }], fix: { state: 'working', kind: 'ci' } });
  assert.deepEqual(transitBadge(it), { cls: 'bad', text: 'CI failed: fixing' });
  assert.match(publishHtml(it), /Tandem is fixing the failing CI\./);
  rec.watch.fix = { state: 'ready', text: 'bbb222 the test read the old constant' };
  assert.deepEqual(transitBadge(it), { cls: 'warn', text: 'Fix ready to push' });
  const html = lanesHtml();
  assert.match(html, /class="lg-run mine" data-lane-open="41610-rate-limit-headers"[\s\S]*?data-lane-details="41610-rate-limit-headers">Push fix<\/button>/);
  assert.match(publishHtml(it), /data-push-fix="41610-rate-limit-headers" data-repo="gateway" data-out>Push fix <span class="out-mark" data-out="git"/);
  assert.equal(agentQueue({ items: S.D.items, publish: S.D.publish })[0].note, 'Push fix: Tandem fixed the failing CI', 'first: urgent');
  rec.watch = watch({ ci: 'passed', review: 'changes', comments: 2 });
  assert.match(publishHtml(it), /Changes requested<\/span> <a class="lnk" href="review\.html\?id=41610&amp;repo=gateway" data-review[^>]*>2 comments<\/a>/);
  assert.ok(agentQueue({ items: S.D.items, publish: S.D.publish }).some(r => r.note === 'Comments on your PR: 2'));
  // Merged today: off the line, Delivered today, Resolve in ADO for a linked item.
  rec.watch = watch({ merged: true });
  S.D.publish[F].published.merged = '2026-10-21T11:59:00Z';
  S.D.adoLinks = { [F]: { linked: true, ado: '41610', was: null } };
  const fd = lanesHtml();
  assert.doesNotMatch(fd, /data-lane-open="41610-rate-limit-headers"/);
  assert.match(fd, /<summary><h2>Delivered today <span class="lg-n">1<\/span>[\s\S]*?data-open-run="41610-rate-limit-headers"/);
  assert.match(publishHtml(it), /Merged<\/span>[\s\S]*data-ado-resolve="41610-rate-limit-headers" data-ado="41610" data-out>Resolve in ADO/);
  delete S.D.publish;
  delete S.D.adoLinks;
});



test("Builds 6.17.0: the open card shows its docs (Notes' links, Builds' own, the product note); Link a doc opens a search", async () => {
  const { readNotes, linksOf, withLink, blank } = await import('../js/runs/docs.js');
  S.products = [{ id: 'p_shop', name: 'Shop', slug: 'shop', repos: [], areas: [] }];
  S.docs = {
    notesDocs: readNotes({ schema: 'notes.summary', version: 1, items: [
      { id: 'docs', kind: 'list', title: 'Docs', rows: [{ id: 'plans/limits.md', title: 'Rate limits plan', note: 'Plan', product: 'shop' }, { id: 'products/shop.md', title: 'Shop', note: 'Product note', product: 'shop' }] },
      { id: 'mentions', kind: 'list', title: 'M', rows: [{ id: 'x', title: 'Rate limits plan', route: 'plans/limits.md', note: 'builds/41610' }] }] }),
    links: linksOf(withLink(blank(), '41610-rate-limit-headers', 'plans/more.md', true))
  };
  S.ui.laneSel = S.ui.laneDetails = '41610-rate-limit-headers';
  let html = lanesHtml();
  assert.match(html, /class="dc-row" aria-label="Docs"/);
  assert.match(html, /data-doc-open="products\/shop.md"/, "the plan doc's product names the product note");
  assert.match(html, /data-doc-open="plans\/limits.md"/);
  assert.match(html, /data-doc-unlink="plans\/more.md"/);
  assert.doesNotMatch(html, /data-doc-unlink="plans\/limits.md"/, 'a link written in the doc is changed in the doc');
  assert.doesNotMatch(html, /dc-pick/);
  S.ui.docPick = '41610-rate-limit-headers';
  html = lanesHtml();
  assert.match(html, /class="ln-pick dc-pick"/);
  // Without Notes: no Link a doc, and nothing when nothing is linked.
  S.docs = { notesDocs: readNotes(null), links: new Map() };
  S.products = [];
  assert.doesNotMatch(lanesHtml(), /class="dc-row"/);
  delete S.docs; S.ui.docPick = null;
});

test('flowSummary: the floor for the shell\'s agents dock, every card with its line, station index and state (Builds 6.21.0)', () => {
  const fd = floorData(lanesData('all'));
  const f = flowSummary(fd);
  assert.deepEqual(f.lines.code, CODE.map(s => s.name));
  assert.deepEqual(f.lines.paper, PAPER.map(s => s.name));
  const onLines = fd.code.concat(fd.paper).reduce((n, s) => n + s.cards.length, 0) + fd.express.length + fd.belt.length + fd.stuck.length;
  assert.equal(f.items.length, onLines, 'every card on a line, the belt or the stuck bin; nothing from Also on the floor');
  for (const it of f.items) {
    assert.ok(['run', 'gate', 'stuck', 'idle'].includes(it.state), it.state);
    assert.ok(it.at >= -1 && it.at < f.lines[it.line].length, `${it.title} at ${it.at}`);
    if (it.at >= 0) assert.equal(it.station, f.lines[it.line][it.at]);
  }
  for (const c of fd.stuck) assert.ok(f.items.some(it => it.title === c.title && it.state === 'stuck' && it.at === -1), c.title);
  const gate = fd.code.concat(fd.paper).flatMap(s => s.cards).find(c => c.mine);
  if (gate) assert.equal(f.items.find(it => it.title === gate.title).state, 'gate');
});


test('Builds 6.22.0: only runs still starting stand at the Plan; a finished Teach or backlog run leaves, a failed one is pulled off', async () => {
  const { stillStarting } = await import('../js/runs/pages.js');
  const o = (command, s) => ({ command, s });
  assert.equal(stillStarting(o('/spike how', { status: 'busy' })), true);
  assert.equal(stillStarting(o('/spike how', { status: 'idle', text: 'Which login?' })), true, 'a spike that replied waits on you');
  assert.equal(stillStarting(o('/spike how', { status: 'idle' })), false);
  assert.equal(stillStarting(o('/backlog scope local', { status: 'idle', text: 'Made 4 stories.' })), false, 'finished, no folder to make');
  assert.equal(stillStarting(o('/teach gap-1 use the v2 API', { status: 'busy' })), false, 'Teach is not work on a line');
  assert.equal(stillStarting(o('Tidy 1:1 notes', { status: 'busy' })), false);
  assert.equal(stillStarting(o('/backlog scope local', { status: 'idle' }), 1), true, 'asking you');
  load();
  S.L.sessions.ses_t = { id: 'ses_t', status: 'idle', command: '/teach gap-1 yes', text: 'Saved.', folder: null };
  S.L.sessions.ses_b = { id: 'ses_b', status: 'idle', command: '/spike why', error: 'model not loaded', folder: null };
  S.L.others = [{ session: 'ses_t', command: '/teach gap-1 yes', at: S.now }, { session: 'ses_b', command: '/spike why', at: S.now }];
  const cards = lanesData('all').cards.filter(c => c.session === 'ses_t' || c.session === 'ses_b');
  assert.deepEqual(cards.map(c => c.session), ['ses_b']);
  assert.equal(stationOf(cards[0]), 'stuck');
  assert.ok(floorData(lanesData('all')).stuck.some(c => c.session === 'ses_b'));
});


test('Builds 6.23.0: whereMap says where each run is, for the task it came from', () => {
  load();
  const m = whereMap(floorData(lanesData('all')));
  assert.deepEqual(m.get('41300-export-retry-fails') && [m.get('41300-export-retry-fails').station, m.get('41300-export-retry-fails').state], ['Plan', 'gate']);
  assert.equal(m.get('41502-csv-export').state, 'stuck');
});
