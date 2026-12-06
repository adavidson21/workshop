// Ship check (js/runs/ship.js): each product's Acceptance flows and what Tandem last proved, as HTML from S.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { S, resetUi } from '../js/runs/state.js';
import { shipHtml, shipCount, proofLine, productCard } from '../js/runs/ship.js';
import { pageHtml } from '../js/runs/pages.js';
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
