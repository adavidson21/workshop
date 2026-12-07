// Ship check (agent/lib/ship-check.mjs): Acceptance flows from product notes against what Tandem proved in .work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shipCheck, saveFlows, workspaceOf, reviewChecks, cleanFlows, startRelease, updateRelease, markSeen, expected } from '../lib/ship-check.mjs';
import { runTool, readAccess } from '../lib/manager-tools.mjs';
import { openData } from '../../workshop.mjs';

const env = (schema, version, items) => ({ schema, version, rev: 1, updatedAt: '2026-12-01T00:00:00.000Z', items });
const write = (root, rel, value) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof value === 'string' ? value : JSON.stringify(value)); };

function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-ship-'));
  const dd = path.join(home, 'data'), ws = path.join(home, 'work');
  write(home, 'config.json', { dataDir: dd, connectors: { opencode: { enabled: true, config: { workspace: ws } } } });
  write(dd, 'settings/products.json', env('settings.products', 1, [
    { id: 'p_portal', updatedAt: 1, name: 'Portal', slug: 'portal', repos: ['Web/portal-ui'] },
    { id: 'p_api', updatedAt: 1, name: 'Billing', slug: 'billing', repos: ['billing-api'] },
    { id: 'p_old', updatedAt: 1, name: 'Old', slug: 'old', archived: true }
  ]));
  write(dd, 'notes/products/portal.md', '# Portal\n\n## Acceptance flows\n\n- FLOW-1: Orders list. Given orders, when opened, then listed. Pages: /orders\n- FLOW-2: Open an order. Given an order, when opened, then lines show.\n- FLOW-3: Refund. Given a paid order, when refunded, then Refunded shows.\n- FLOW-4: Export. Given orders, when exported, then a CSV downloads.\n');
  // An older build proved FLOW-1 and FLOW-2; a newer /cover item proved FLOW-1 again and found FLOW-3 failing.
  write(ws, '.work/L1-old/repos.md', '| portal-ui | dev/feature/L1 |');
  write(ws, '.work/L1-old/tests/results-after.json', { verdict: 'pass', at: '2026-12-01T10:00:00Z', passed: 5, flows: [{ id: 'FLOW-1', status: 'fail' }, { id: 'FLOW-2', status: 'pass' }] });
  write(ws, '.work/L2-cover/workitem.md', '# L2 Regression tests\n\n- Coverage: Portal\n');
  write(ws, '.work/L2-cover/tests/results-after.json', { verdict: 'fail', at: '2026-12-05T10:00:00Z', passed: 7, failed: 1, flows: [{ id: 'FLOW-1', status: 'pass' }, { id: 'FLOW-3', status: 'fail' }, { id: 'FLOW-2', status: 'flaky' }] });
  write(ws, '.work/L3-billing/repos.md', '| billing-api | x |');
  write(ws, '.work/L3-billing/tests/results-after.json', { verdict: 'pass', at: '2026-12-06T10:00:00Z', flows: [{ id: 'FLOW-1', status: 'pass' }] });
  write(ws, '.work/pr-77/context.md', '# Pull request 77: Refund reason\n\n- Repo: Portal (folder `portal-ui`)\n');
  write(ws, '.work/pr-77/review.md', '# PR review: 77\n\nRecommendation: Request changes\n\n## Checks\n\nTests: Tests: FAIL 1 failed\nUI: not run\n\n| Flow | Touched by | Status |\n|---|---|---|\n| FLOW-3 Refund | `src/app/refunds/refund.page.ts` | Failing |\n| FLOW-4 Export | `src/app/export.ts` | No test |\n\n## Intent\n');
  const { store, files } = openData(dd);
  return { home, dd, ws, deps: { home, store, files } };
}

test('workspaceOf reads the opencode connector config', () => {
  const f = fixture();
  assert.equal(workspaceOf(f.home), path.resolve(f.ws));
  assert.equal(workspaceOf(path.join(f.home, 'nope')), null);
});

test('reviewChecks reads the PR review Checks section', () => {
  const r = reviewChecks('Recommendation: Approve\n\n## Checks\n\nTests: Tests: PASS 3 passed\nUI: UI: SKIPPED x\n\n| Flow | Touched by | Status |\n|---|---|---|\n| FLOW-2 Open | a.ts | Passing |\n| FLOW-5 X | b.ts | Not run |\n\n## Intent\n| FLOW-9 | z | Failing |\n');
  assert.equal(r.recommendation, 'Approve');
  assert.equal(r.tests, 'Tests: PASS 3 passed');
  assert.deepEqual(r.flows.map(x => `${x.id}=${x.status}`), ['FLOW-2=pass', 'FLOW-5=not-run']);
});

test('shipCheck: newest result per flow, only from the product\'s folders, PR reviews attached', async () => {
  const f = fixture();
  const r = await shipCheck(f.deps);
  assert.equal(r.workspace, path.resolve(f.ws));
  assert.deepEqual(r.products.map(p => `${p.name}:${p.verdict}`), ['Portal:failing', 'Billing:no-flows'], 'failing first, archived left out');
  const p = r.products[0];
  assert.deepEqual(p.flows.map(x => `${x.id}=${x.status}`), ['FLOW-1=pass', 'FLOW-2=flaky', 'FLOW-3=fail', 'FLOW-4=untested']);
  assert.equal(p.flows[0].from, 'L2-cover');
  assert.deepEqual(p.counts, { total: 4, pass: 1, flaky: 1, fail: 1, untested: 1 });
  assert.equal(p.lastRun.folder, 'L2-cover', 'billing\'s newer run is not Portal\'s');
  assert.deepEqual(p.prs.map(x => `${x.id}:${x.recommendation}`), ['77:Request changes']);
  assert.deepEqual(p.flows[3].prs.map(x => `${x.pr}=${x.status}`), ['77=untested']);
  // Builds 8.4.0: each build's own result against the flows, for its Validate step.
  assert.deepEqual(Object.keys(p.folders).sort(), ['L1-old', 'L2-cover']);
  assert.deepEqual(p.folders['L2-cover'].flows.map(x => `${x.id}=${x.status}`), ['FLOW-1=pass', 'FLOW-3=fail', 'FLOW-2=flaky']);
  assert.equal(p.folders['L2-cover'].flows[1].name, 'Refund');
  assert.equal(p.folders['L2-cover'].untested, 1);
  const one = await shipCheck(f.deps, { product: 'portal' });
  assert.equal(one.products.length, 1);
});

test('shipCheck without a workspace: every flow untested', async () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.home, 'config.json'), JSON.stringify({ dataDir: f.dd }));
  const r = await shipCheck(f.deps);
  assert.equal(r.workspace, null);
  assert.ok(r.products[0].flows.every(x => x.status === 'untested'));
  assert.equal(r.products.find(p => p.name === 'Portal').verdict, 'gaps');
});

test('saveFlows rewrites the section, creates a missing note, refuses bad ids', async () => {
  const f = fixture();
  await saveFlows(f.deps, 'portal', [{ id: 'FLOW-1', name: 'Orders list', steps: 'Given orders, when opened, then listed', pages: ['/orders'] }, { id: 'FLOW-5', name: 'Search', steps: 'Given orders, when searched, then matches show' }]);
  const text = fs.readFileSync(path.join(f.dd, 'notes/products/portal.md'), 'utf8');
  assert.match(text, /- FLOW-1: Orders list\. Given orders, when opened, then listed\. Pages: \/orders\n- FLOW-5: Search\./);
  assert.doesNotMatch(text, /FLOW-3/);
  await saveFlows(f.deps, 'billing', [{ id: 'FLOW-1', name: 'Pay', steps: 'Given an invoice, when paid, then Paid shows' }]);
  assert.match(fs.readFileSync(path.join(f.dd, 'notes/products/billing.md'), 'utf8'), /^---\ntitle: Billing[\s\S]*## Business rules\n\n## Acceptance flows\n\n- FLOW-1: Pay\./);
  await assert.rejects(saveFlows(f.deps, 'nope', []), /no product nope/);
  assert.throws(() => cleanFlows([{ id: 'FLOW-1', name: 'a' }, { id: 'flow-1', name: 'b' }]), /its own id/);
  assert.throws(() => cleanFlows([{ id: 'X-1', name: 'a' }]), /its own id/);
});

test('validation_status is a knowledge-area read tool', async () => {
  const f = fixture();
  const out = await runTool('validation_status', { product: 'Portal' }, { ...f.deps, access: readAccess(f.home) });
  assert.equal(out.products[0].verdict, 'failing');
  await assert.rejects(runTool('validation_status', { product: 'Nope' }, { ...f.deps, access: readAccess(f.home) }), /No product matches/);
  await assert.rejects(runTool('validation_status', {}, { ...f.deps, access: { ...readAccess(f.home), knowledge: false } }), /off/);
});

test('release checks: start, confirm flows, tests, run, evidence, decide', async () => {
  const f = fixture();
  await assert.rejects(startRelease(f.deps, { product: 'nope' }), /no product/);
  await assert.rejects(startRelease(f.deps, { product: 'portal', ref: 'a;b' }), /branch name/);
  const run = await startRelease(f.deps, { product: 'Portal', ref: 'release/12-10', label: '12/10' });
  let d = await shipCheck(f.deps);
  let r = d.runs.find(x => x.id === run.id);
  assert.equal(r.now, 'flows');
  assert.deepEqual(r.steps.map(s => s.state), ['done', 'now', 'next', 'next', 'next', 'next']);
  assert.ok(d.needs.some(n => n.kind === 'confirm' && n.run === run.id));

  await assert.rejects(updateRelease(f.deps, run.id, { flows: ['nope'] }), /FLOW-3/);
  await updateRelease(f.deps, run.id, { flows: ['FLOW-1', 'FLOW-3', 'FLOW-4'] });
  r = (await shipCheck(f.deps)).runs[0];
  assert.equal(r.now, 'tests');
  assert.deepEqual(r.untested, ['FLOW-4']);
  await updateRelease(f.deps, run.id, { tests: 'skip' });
  await updateRelease(f.deps, run.id, { validate: true });
  r = (await shipCheck(f.deps)).runs[0];
  assert.equal(r.now, 'run');
  assert.equal(r.running, true);

  // /validate writes its folder: FLOW-3 fails with an error, FLOW-1 passes, FLOW-4 has no test.
  write(f.ws, '.work/validate-portal-20261210-0902/workitem.md', '# Release check: Portal at release/12-10\n\n- Coverage: Portal\n');
  write(f.ws, '.work/validate-portal-20261210-0902/checks.md', '# Release checks\n\n- portal-ui at release/12-10 (abc1234): Checks: FAIL\n\nRelease: FAIL in portal-ui at release/12-10\n');
  write(f.ws, '.work/validate-portal-20261210-0902/evidence.md', '# Evidence\n\n## FLOW-3: Refund\n\n- Likely cause: Merged PR 4812\n');
  write(f.ws, '.work/validate-portal-20261210-0902/tests/results-after.json', { at: new Date(Date.now() + 1000).toISOString(), verdict: 'fail', flows: [{ id: 'FLOW-1', status: 'pass' }, { id: 'FLOW-3', status: 'fail' }],
    failures: [{ repo: 'portal-ui', title: 'refunds [FLOW-3]', error: 'expected Refunded, saw Paid' }] });
  d = await shipCheck(f.deps);
  r = d.runs[0];
  assert.equal(r.running, false);
  assert.equal(r.now, 'decide');
  assert.equal(r.release, 'FAIL in portal-ui at release/12-10');
  assert.match(r.evidence, /Merged PR 4812/);
  assert.deepEqual(r.results.map(x => [x.id, x.status]), [['FLOW-1', 'pass'], ['FLOW-3', 'fail'], ['FLOW-4', 'untested']]);
  assert.equal(r.results[1].error, 'expected Refunded, saw Paid');
  assert.equal(r.results[1].expected, 'Refunded shows');
  assert.equal(r.results[1].cause, 'Merged PR 4812');
  assert.ok(d.needs[0].kind === 'decide' && /1 of 3 flows failed/.test(d.needs[0].detail));
  // The release result is the product's newest proof too.
  assert.equal(d.products.find(p => p.slug === 'portal').flows.find(x => x.id === 'FLOW-3').error, 'expected Refunded, saw Paid');

  await assert.rejects(updateRelease(f.deps, run.id, { decision: { choice: 'anyway' } }), /Say why/);
  await updateRelease(f.deps, run.id, { decision: { choice: 'hand', note: 'Refunded one order on staging' } });
  d = await shipCheck(f.deps);
  assert.equal(d.runs[0].now, null);
  assert.equal(d.runs[0].decision.choice, 'hand');
  assert.ok(!d.needs.some(n => n.run === run.id));
  await updateRelease(f.deps, run.id, { cancel: true });
  assert.equal((await shipCheck(f.deps)).runs.length, 0);
  await assert.rejects(updateRelease(f.deps, 'rc-nope', {}), /gone/);
});

test('needs: failing and flaky flows, PRs touching untested flows, products with no flows; seen hides until the result changes', async () => {
  const f = fixture();
  let d = await shipCheck(f.deps);
  const kinds = d.needs.map(n => n.kind);
  assert.deepEqual(kinds, ['fail', 'gap', 'flaky', 'noflows']);
  const fail = d.needs[0];
  assert.match(fail.title, /Refund fails/);
  assert.match(fail.detail, /Breaks in PR 77/);
  assert.equal(d.needs[1].pr, '77');
  await markSeen(f.deps, fail.key);
  d = await shipCheck(f.deps);
  assert.ok(!d.needs.some(n => n.key === fail.key));
  // A newer result for the flow brings it back.
  write(f.ws, '.work/L9-new/workitem.md', '# L9\n\n- Coverage: Portal\n');
  write(f.ws, '.work/L9-new/tests/results-after.json', { verdict: 'fail', at: '2026-12-06T11:00:00Z', flows: [{ id: 'FLOW-3', status: 'fail' }] });
  d = await shipCheck(f.deps);
  assert.ok(d.needs.some(n => n.kind === 'fail' && n.flow === 'FLOW-3'));
  assert.equal(expected('Given x, when y, then a CSV downloads.'), 'a CSV downloads');
});
