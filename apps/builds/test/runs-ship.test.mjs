// Ship check (js/runs/ship.js): each product's Acceptance flows and what Tandem last proved, as HTML from S.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, resetUi } from '../js/runs/state.js';
import { shipHtml, shipCount, proofLine, productCard, needsHtml, runPageHtml, runSummary } from '../js/runs/ship.js';
import { pageHtml, OLD_TABS, TAB_IDS } from '../js/runs/pages.js';
import { TABS } from '../js/board.js';

const NOW = Date.parse('2026-12-06T12:00:00Z');
const PORTAL = {
  name: 'Portal', slug: 'portal', repos: ['portal-ui'], verdict: 'failing', counts: { total: 3, pass: 1, flaky: 0, fail: 1, untested: 1 },
  lastRun: { folder: 'L2-cover', at: '2026-12-06T10:00:00Z', verdict: 'fail' },
  flows: [
    { id: 'FLOW-1', n: 1, name: 'Orders list', steps: 'Given orders, when opened, then listed.', pages: ['/orders'], status: 'pass', at: '2026-12-06T10:00:00Z', prs: [] },
    { id: 'FLOW-2', n: 2, name: 'Refund <b>', steps: 'Given a paid order, when refunded, then Refunded shows.', pages: [], status: 'fail', at: '2026-12-06T10:00:00Z', prs: [{ pr: '77', status: 'fail' }] },
    { id: 'FLOW-3', n: 3, name: 'Export', steps: '', pages: [], status: 'untested', at: null, prs: [] }
  ],
  prs: [{ id: '77', title: 'Pull request 77: Refund reason', link: 'https://ado.example.test/c/p/_git/portal-ui/pullrequest/77', ran: true, recommendation: 'Request changes', flows: [{ id: 'FLOW-2', status: 'fail' }] }]
};
const BILLING = { name: 'Billing', slug: 'billing', repos: [], verdict: 'no-flows', counts: { total: 0 }, lastRun: null, flows: [], prs: [] };

beforeEach(() => { resetUi(); S.now = NOW; S.ship = { state: 'ready', data: { workspace: '/w', products: [PORTAL, BILLING] } }; });

test('Ship check is a Builds tab and its page', () => {
  assert.deepEqual(TABS.map(t => t[0]), ['lanes', 'ship', 'health']);
  // 8.2.0 shipped with Builds 2.x's old "ship" alias still sending the tab to the Ledger (setTab reads OLD_TABS first).
  assert.ok(TAB_IDS.includes('ship') && !OLD_TABS.ship);
  S.ui.tab = 'ship';
  assert.match(pageHtml(), /<h1 class="sc-title">Ship check<\/h1>/);
});

test('a product card: verdict, proof line, flows with status, escaped names, PR flags and actions', () => {
  const html = productCard(PORTAL);
  assert.match(html, /sc-verdict bad">Failing/);
  assert.match(html, /1 of 3 flows proven, 1 failing, 1 with no test yet\. Last run 2 hours ago\./);
  assert.match(html, /FLOW-2<\/span> Refund &lt;b&gt;/);
  assert.match(html, /sc-st bad">Failing/);
  assert.match(html, /sc-st none">No test yet/);
  assert.match(html, /PR 77 fails/);
  assert.match(html, /data-ship-cover="Portal"/);
  assert.match(html, /data-ship-rm="portal\|FLOW-3"/);
  assert.match(html, /data-draft="ship:add:portal"/);
  assert.match(html, /data-ship-run="https:\/\/ado\.example\.test\/c\/p\/_git\/portal-ui\/pullrequest\/77">Run again/);
  assert.match(html, /PR 77: Refund reason/);
});

test('a product with no flows asks for them and offers no test button', () => {
  const html = productCard(BILLING);
  assert.match(html, /No flows yet/);
  assert.match(html, /Write down the flows you check by hand/);
  assert.doesNotMatch(html, /data-ship-cover/);
});

test('states: loading, off, error, no workspace; the tab count is failing products', () => {
  assert.equal(shipCount(), 1);
  S.ship = { state: 'loading' };
  assert.match(shipHtml(), /Loading/);
  S.ship = { state: 'off' };
  assert.match(shipHtml(), /needs Workshop running/);
  S.ship = { state: 'error', error: 'boom' };
  assert.match(shipHtml(), /boom/);
  S.ship = { state: 'ready', data: { workspace: null, products: [BILLING] } };
  assert.match(shipHtml(), /No Tandem workspace/);
  assert.equal(proofLine({ counts: { total: 2, pass: 2 }, lastRun: null }), '2 of 2 flows proven.');
});

const steps = states => ['scope', 'flows', 'tests', 'run', 'evidence', 'decide'].map((key, i) => ({ key, name: key[0].toUpperCase() + key.slice(1), state: states[i] }));
const RUN = {
  id: 'rc-1', product: 'Portal', slug: 'portal', ref: 'release/12-10', label: '12/10', startedAt: NOW - 3600000, flows: ['FLOW-1', 'FLOW-2', 'FLOW-3'], untested: [],
  validateAt: NOW - 600000, running: false, decision: null, now: 'decide', steps: steps(['done', 'done', 'done', 'done', 'done', 'now']),
  results: [
    { id: 'FLOW-1', name: 'Orders list', status: 'pass', expected: 'listed' },
    { id: 'FLOW-2', name: 'Refund <b>', status: 'fail', expected: 'Refunded shows', error: 'expected Refunded, saw Paid', test: 'refunds [FLOW-2]' },
    { id: 'FLOW-3', name: 'Export', status: 'untested', expected: null }
  ],
  counts: { total: 3, pass: 1, fail: 1, flaky: 0, untested: 1 }, release: 'FAIL in portal-ui at release/12-10', evidence: '# Evidence\n\n- Likely cause: Merged PR 4812'
};

test('Needs your eyes: one card per thing, with the action that settles it', () => {
  const html = needsHtml({ products: [PORTAL], needs: [
    { key: 'decide|rc-1|1', kind: 'decide', run: 'rc-1', product: 'Portal', slug: 'portal', title: 'Decide on Portal at release/12-10', detail: '1 of 3 flows failed.' },
    { key: 'fail|portal|FLOW-2', kind: 'fail', product: 'Portal', slug: 'portal', flow: 'FLOW-2', pr: '77', link: 'https://ado.example.test/x/_git/r/pullrequest/77', title: 'Refund <b> fails', detail: 'Breaks in PR 77.' },
    { key: 'gap|portal|78|FLOW-3', kind: 'gap', product: 'Portal', slug: 'portal', flow: 'FLOW-3', pr: '78', title: 'PR 78 touches Export, which has no test' }
  ] });
  assert.match(html, /Needs your eyes <span class="cnt">3<\/span>/);
  assert.match(html, /data-ship-open="rc-1">See the evidence/);
  assert.match(html, /Refund &lt;b&gt; fails/);
  assert.match(html, /Run PR 77 again/);
  assert.match(html, /data-ship-fix="portal\|FLOW-2\|fail"/);
  assert.match(html, /data-ship-cover="Portal"[^>]*>Write the missing test/);
  assert.match(html, /Not worth a test/);
  assert.doesNotMatch(html.split('data-ship-open')[1].split('</li>')[0], /data-ship-seen/);
  assert.match(needsHtml({ products: [PORTAL], needs: [] }), /Nothing the tests could not settle across 1 product/);
});

test('the tab: needs, release checks, product cards; a release check opens in place', () => {
  S.ship.data.needs = [{ key: 'k', kind: 'fail', product: 'Portal', slug: 'portal', flow: 'FLOW-2', title: 'x' }];
  S.ship.data.runs = [RUN];
  assert.equal(shipCount(), 1);
  let html = shipHtml();
  assert.ok(html.indexOf('sc-needs') < html.indexOf('Release checks') && html.indexOf('Release checks') < html.indexOf('id="sc-card-portal"'));
  assert.match(html, /data-ship-open="rc-1"><span class="sc-rt">Portal at release\/12-10 \(12\/10\)<\/span><span class="sc-verdict warn">Needs you/);
  S.ui.shipStart = true;
  html = shipHtml();
  assert.match(html, /<option value="portal" selected>Portal<\/option>/);
  assert.doesNotMatch(html, /<option value="billing"/); // no repos, nothing to run
  assert.match(html, /data-ship-begin/);
  S.ui.shipRun = 'rc-1';
  html = shipHtml();
  assert.match(html, /Release check: Portal at release\/12-10/);
  assert.match(html, /data-ship-back/);
});

test('the run page: stepper with the two "you" steps, evidence, decision buttons by outcome', () => {
  const html = runPageHtml(RUN, PORTAL);
  assert.equal((html.match(/class="sc-you">you</g) || []).length, 2);
  assert.match(html, /sc-step now" aria-current="step"><button type="button" data-ship-step="decide"><span class="sc-n">6<\/span><span class="sc-sn">Decide/);
  assert.match(html, /<dt>Expected<\/dt><dd>Refunded shows<\/dd><dt>Saw<\/dt><dd>expected Refunded, saw Paid<\/dd>/);
  assert.match(html, /No test ran for this flow/);
  assert.match(html, /Merged PR 4812/);
  assert.match(html, /data-ship-decide="rc-1\|back"[^>]*>Send back/);
  assert.match(html, /data-ship-decide="rc-1\|anyway"/);
  assert.doesNotMatch(html, /data-ship-decide="rc-1\|ship"/);
  const allGood = { ...RUN, results: [RUN.results[0]], counts: { total: 1, pass: 1, fail: 0, flaky: 0, untested: 0 } };
  assert.match(runPageHtml(allGood, PORTAL), /data-ship-decide="rc-1\|ship"[^>]*>Ship</);
  const decided = { ...RUN, now: null, decision: { choice: 'hand', note: 'Refunded one on staging', at: NOW - 60000 }, steps: steps(['done', 'done', 'done', 'done', 'done', 'done']) };
  assert.match(runPageHtml(decided, PORTAL), /<strong>Checked by hand<\/strong>, 1 min ago: Refunded one on staging/);
  assert.match(runSummary(decided), /^Release check: Portal at release\/12-10 \(12\/10\)\nDecision: Checked by hand \(Refunded one on staging\)\nFlows: 1 of 3 passed, 1 failed, 1 with no test\.\n- FLOW-2 Refund <b>: Failing\. expected Refunded, saw Paid/);
});

test('the run page early on: pick flows, then tests, then run', () => {
  const fresh = { ...RUN, flows: null, validateAt: null, decision: null, now: 'flows', untested: ['FLOW-3'], results: [], counts: { total: 0 }, release: null, evidence: null, steps: steps(['done', 'now', 'next', 'next', 'next', 'next']) };
  let html = runPageHtml(fresh, PORTAL);
  assert.equal((html.match(/data-ship-pick="rc-1\|FLOW-\d"[^>]*checked/g) || []).length, 3);
  assert.match(html, /Confirm 3 flows/);
  assert.match(html, /Opens once you confirm the flows/);
  const tests = { ...fresh, flows: ['FLOW-1', 'FLOW-3'], now: 'tests', steps: steps(['done', 'done', 'now', 'next', 'next', 'next']) };
  html = runPageHtml(tests, PORTAL);
  assert.match(html, /2 flows confirmed/);
  assert.match(html, /data-ship-tests="rc-1\|cover"/);
  assert.match(html, /data-ship-validate="rc-1" disabled/);
  const running = { ...tests, testsSkipped: true, validateAt: NOW - 30000, running: true, now: 'run', steps: steps(['done', 'done', 'done', 'now', 'next', 'next']),
    results: [{ id: 'FLOW-1', name: 'Orders list', status: 'waiting' }] };
  html = runPageHtml(running, PORTAL);
  assert.match(html, /Running since/);
  assert.match(html, /sc-st none">Waiting/);
  assert.match(html, /Evidence: what failed and why<\/p><p class="dim">Opens when the run ends/);
});

test('Builds 9.2.0: Ready to ship leads with each build at Publish, how fresh it is, Check again and Publish; products fold below', () => {
  S.products = [{ name: 'Portal', slug: 'portal', repos: ['portal-ui'] }];
  S.D = { items: [
    { kind: 'item', id: 'L7', folder: 'L7-refund-reason', title: 'Refund reason', modifiedMs: NOW - 3 * 86400e3, pr: [{ repo: 'portal-ui', target: 'main', behind: 14 }], repos: [{ folder: 'portal-ui' }] },
    { kind: 'item', id: 'L8', folder: 'L8-fresh', title: 'Fresh one', modifiedMs: NOW - 3600e3, pr: [{ repo: 'portal-ui', target: 'main', behind: 0 }], repos: [{ folder: 'portal-ui' }] },
    { kind: 'item', id: 'L9', folder: 'L9-out', title: 'Out already', modifiedMs: NOW, pr: [] }
  ], repos: [{ folder: 'Project/portal-ui', git: {} }], publish: {
    'L7-refund-reason': { ready: true, questions: [], ui: [], published: null },
    'L8-fresh': { ready: true, questions: [], ui: [], published: null },
    'L9-out': { ready: true, questions: [], ui: [], published: { at: 'x' } }
  } };
  S.ship.data.products = [{ ...BILLING }];
  const html = shipHtml();
  const ready = html.indexOf('aria-label="Ready to ship"'), needs = html.indexOf('aria-label="Needs your eyes"'), prods = html.indexOf('aria-label="Products"');
  assert.ok(ready > 0 && ready < needs && needs < prods, 'Ready to ship, then Needs your eyes, then Products');
  assert.match(html, /Ready to ship <span class="cnt">2<\/span>/);
  assert.doesNotMatch(html, /Out already/);
  assert.match(html, /built 3 days ago · main has 14 new commits/);
  assert.match(html, /data-cmd="\/recheck L7"[^>]*>Check again<\/button><button type="button" class="btn" data-publish="L7-refund-reason"/, 'stale: Check again leads');
  assert.match(html, /<button type="button" class="btn primary" data-publish="L8-fresh"/, 'fresh: Publish leads');
  assert.match(html, /<details class="sc-fold" data-key="sc:billing"><summary><span class="sc-fn">Billing<\/span>/);
  assert.doesNotMatch(html, /setup-walk/, 'the walkthrough waits until asked for');
  S.ui.walkOpen = true;
  assert.match(shipHtml(), /setup-walk/);
  delete S.D; S.products = [];
});
