// Builds 8.4.0: Set up a product, step by step (walkthrough.js).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { S, resetUi } from '../js/runs/state.js';
import { setAdo, ADO_WORDS } from '../../../shared/ado.js';
import { walkSteps, walkProduct, walkthroughHtml, markStep, resetMarks } from '../js/runs/walkthrough.js';

const FIXTURE = JSON.parse(fs.readFileSync(new URL('./fixtures/state.json', import.meta.url), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const done = x => Object.fromEntries(walkSteps(x).map(s => [s.key, s.done]));
beforeEach(() => {
  S.D = clone(FIXTURE); S.L = S.D.liveMode.live; S.conn = 'on'; S.connector = { state: 'ready', message: null };
  S.mode = 'local'; S.embedded = true; S.products = []; S.ship = null;
  resetUi(); resetMarks(); S.ui.tab = 'ship'; setAdo(true);
});

test('walkthrough: with no product it opens on the first step not done and says what to do', () => {
  const html = walkthroughHtml();
  assert.match(html, /Set up a product, step by step: \d+ of 11 done/);
  assert.match(html, /Add the product in Settings/);
  assert.equal(done(null).product, false);
  assert.match(html, /class="gstep[^"]*open/);
});

test('walkthrough: steps tick from what Builds knows, manual ones from Mark done', () => {
  const repo = (S.D.repos || [])[0];
  assert.ok(repo, 'fixture has a repo');
  S.products = [{ name: 'Portal', slug: 'portal', repos: [repo.folder] }];
  S.ship = { state: 'ready', data: { products: [{ slug: 'portal', flows: [{ id: 'FLOW-1', name: 'Sign in' }], counts: { total: 1, pass: 1, untested: 0 }, folders: {} }] } };
  const x = walkProduct();
  assert.equal(x.p.slug, 'portal');
  let d = done(x);
  assert.equal(d.repo, true); assert.equal(d.product, true);
  assert.equal(d.flows, true); assert.equal(d.cover, true); assert.equal(d.proof, true);
  assert.equal(d.guides, false); assert.equal(d.pipeline, false);
  markStep('portal', 'pipeline');
  assert.equal(done(x).pipeline, true);
  assert.match(walkthroughHtml(), /data-walk-mark="portal\|pipeline\|off"/);
  markStep('portal', 'pipeline', false);
  assert.equal(done(x).pipeline, false);
});

test('walkthrough: the flows step has the add-a-flow box; hidden stays hidden until opened', () => {
  S.products = [{ name: 'Portal', slug: 'portal', repos: ['nowhere'] }];
  S.ship = { state: 'ready', data: { products: [{ slug: 'portal', flows: [], counts: { total: 0 } }] } };
  S.ui.walkStep = 'flows';
  assert.match(walkthroughHtml(), /data-draft="ship:add:portal"/);
  S.ui.walkHidden = true;
  assert.equal(walkthroughHtml(), '');
  S.ui.walkOpen = true;
  assert.notEqual(walkthroughHtml(), '');
});

test('walkthrough: two products get a picker, and a picked product wins', () => {
  S.products = [{ name: 'Portal', slug: 'portal', repos: [] }, { name: 'Billing', slug: 'billing', repos: [] }];
  assert.match(walkthroughHtml(), /data-walk-product="billing"/);
  S.ui.walkSlug = 'billing';
  assert.equal(walkProduct().p.slug, 'billing');
  assert.match(walkthroughHtml(), /Set up Billing, step by step/);
});

test('walkthrough: with Azure DevOps off no step says ADO', () => {
  setAdo(false);
  S.products = [{ name: 'Portal', slug: 'portal', repos: [] }];
  for (const k of ['repo', 'cover', 'pipeline', 'first']) {
    S.ui.walkStep = k;
    assert.doesNotMatch(walkthroughHtml(), ADO_WORDS, k);
  }
});

test('Builds 9.2.0: repos kept inside a project folder count, by full path or by folder name', async () => {
  const { repoInWorkspace } = await import('../js/runs/walkthrough.js');
  const folders = ['Claims/claims-api', 'Claims/claims-ui', 'Platform\\shared-lib', 'solo'];
  assert.equal(repoInWorkspace('claims-api', folders), true, 'by name');
  assert.equal(repoInWorkspace('Claims/claims-ui', folders), true, 'by path');
  assert.equal(repoInWorkspace('platform/shared-lib/', folders), true, 'case, slashes');
  assert.equal(repoInWorkspace('solo', folders), true);
  assert.equal(repoInWorkspace('claims-web', folders), false);
  S.D.repos = folders.map(folder => ({ folder, git: {} }));
  S.products = [{ name: 'Claims', slug: 'claims', repos: ['claims-api', 'claims-ui', 'claims-web'] }];
  const x = walkProduct();
  assert.equal(walkSteps(x).find(s => s.key === 'repo').done, false);
  S.ui.walkOpen = 'repo';
  assert.match(walkthroughHtml(), /Not found in the workspace:<\/strong> <code>claims-web<\/code>/);
  S.products[0].repos.pop();
  assert.equal(walkSteps(walkProduct()).find(s => s.key === 'repo').done, true);
});
