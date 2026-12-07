/* A build's Validate step (Builds 8.4.0): what its own last test run proved about its product's Acceptance flows
   (Ship check, ship.js). GET /api/ship returns, per product, `folders`: each build folder that ran [FLOW-n] tests with
   the flows it passed, failed or flaked. The run's timeline shows a Validate step from it, a failing flow turns the
   run's action from Publish into Fix it (Ship anyway stays possible), and Needs you, Tasks and the dock say so too.
   Pure over S: tested in Node. */
import { S } from './state.js';
import { productOf } from './docs.js';

/** The run's validation, or null when its product has no flows or the run ran no flow test:
 *  {product, slug, at, flows, failing, flaky, passing, untested}. */
export function validationOf(it) {
  if (!it || !it.folder) return null;
  const products = (S.ship && S.ship.data && S.ship.data.products) || [];
  for (const p of products) {
    const v = p && p.folders && p.folders[it.folder];
    if (!v || !Array.isArray(v.flows)) continue;
    const by = st => v.flows.filter(f => f && f.status === st);
    return { product: p.name, slug: p.slug, at: v.at || null, flows: v.flows, failing: by('fail'), flaky: by('flaky'), passing: by('pass'), untested: v.untested || 0 };
  }
  return null;
}

/** The run's product when Ship check has flows for it (so the run gets a Validate step before it has run), else null. */
export function flowsProduct(it) {
  const products = (S.ship && S.ship.data && S.ship.data.products) || [];
  if (!it || !products.some(p => p && (p.flows || []).length)) return null;
  const p = productOf(it, S.products || []);
  const sp = p && products.find(x => x && x.slug === p.slug);
  return sp && sp.flows.length ? sp : null;
}

/** True when the run's last test run failed one of its product's flows. */
export const flowsFailing = it => { const v = validationOf(it); return !!v && v.failing.length > 0; };

/** One line for the Validate step and the rows: "FLOW-3 Rate limit message failing", "3 of 3 flows passed". */
export function validationLine(v) {
  if (!v) return '';
  if (v.failing.length) return `${v.failing.length === 1 ? `${v.failing[0].id} ${v.failing[0].name}` : `${v.failing.length} flows`} failing`;
  const ran = v.flows.length;
  const bits = [`${v.passing.length + v.flaky.length} of ${ran} ${v.product} flow${ran === 1 ? '' : 's'} passed`];
  if (v.flaky.length) bits.push(`${v.flaky.length} only on a retry`);
  if (v.untested) bits.push(`${v.untested} with no test yet`);
  return bits.join(', ');
}

/** The Validate step's state for the timeline: stuck (a flow failed), gate (flaky), done, or '' (not run yet). */
export function validationState(v) {
  if (!v) return '';
  return v.failing.length ? 'stuck' : v.flaky.length ? 'gate' : 'done';
}
