/* Ship check (Builds 8.2.0, eng-agents Core 4.28.0): per product, can I ship without clicking through it?
   Each product's Acceptance flows (the flows you would otherwise check by hand, kept in its product note) with what
   Tandem last proved about each one: Passing, Flaky, Failing, or No test yet. From here you add a flow in one sentence,
   remove one, have Tandem write the missing tests (/cover), and rerun a teammate's PR with its tests (/pr-review run).
   Data: ws.ship.get() (agent/lib/ship-check.mjs); main.js loads it into S.ship and handles the clicks.
   HTML strings from S, no DOM: tested in Node. */
import { S } from './state.js';
import { h, plural, ago } from './view.js';

export const VERDICT = {
  failing: ['bad', 'Failing'],
  flaky: ['warn', 'Flaky'],
  gaps: ['warn', 'Has gaps'],
  ready: ['go', 'Ready'],
  'no-flows': ['info', 'No flows yet']
};
export const STATUS = { pass: ['go', 'Passing'], flaky: ['warn', 'Flaky'], fail: ['bad', 'Failing'], untested: ['none', 'No test yet'] };
const PR_STATUS = { pass: 'passes', flaky: 'is flaky', fail: 'fails', untested: 'has no test', 'not-run': 'not run' };

/** The one line under a product's name: how many flows are proven, and the newest run. */
export function proofLine(p) {
  const c = p.counts || {};
  if (!c.total) return 'Write down the flows you check by hand before a release. Tandem turns each one into a test.';
  const bits = [`${c.pass} of ${plural(c.total, 'flow')} proven`];
  if (c.fail) bits.push(`${c.fail} failing`);
  if (c.flaky) bits.push(`${c.flaky} flaky`);
  if (c.untested) bits.push(`${c.untested} with no test yet`);
  const last = p.lastRun && Date.parse(p.lastRun.at);
  return bits.join(', ') + (last ? `. Last run ${ago(last)}.` : '.');
}

function flowRow(p, f) {
  const [cls, word] = STATUS[f.status] || STATUS.untested;
  const when = f.at ? ` · ${ago(Date.parse(f.at))}` : '';
  const prs = (f.prs || []).filter(x => x.status === 'fail' || x.status === 'untested')
    .map(x => `<span class="flag ${x.status === 'fail' ? 'bad' : 'warn'}">PR ${h(x.pr)} ${h(PR_STATUS[x.status])}</span>`).join('');
  return `<li class="sc-flow"><span class="sc-dot ${cls}" aria-hidden="true"></span>` +
    `<div class="sc-ftext"><p class="sc-fname"><span class="sc-id">${h(f.id)}</span> ${h(f.name)} <span class="sc-st ${cls}">${h(word)}${h(when)}</span>${prs}</p>` +
    (f.steps ? `<p class="sc-steps dim">${h(f.steps)}${f.pages && f.pages.length ? ` <span class="sc-pages">${h(f.pages.join(', '))}</span>` : ''}</p>` : '') + `</div>` +
    `<button type="button" class="btn remove" data-ship-rm="${h(p.slug)}|${h(f.id)}" aria-label="Remove ${h(f.id)} ${h(f.name)}" title="Remove this flow">Remove</button></li>`;
}

function prRows(p) {
  const list = (p.prs || []).filter(x => x.recommendation || x.flows.length);
  if (!list.length) return '';
  return `<div class="sc-prs"><p class="sc-sub">Teammates' PRs</p><ul role="list">${list.map(x => {
    const bad = x.flows.filter(f => f.status === 'fail').length, gap = x.flows.filter(f => f.status === 'untested').length;
    const flags = (bad ? `<span class="flag bad">${plural(bad, 'flow')} failing</span>` : '') + (gap ? `<span class="flag warn">${plural(gap, 'flow')} with no test</span>` : '') +
      (!x.ran ? '<span class="flag info">Tests not run</span>' : '');
    const run = x.link ? `<button type="button" class="btn" data-ship-run="${h(x.link)}"${S.ui.busy && S.ui.busy['ship-run'] ? ' disabled' : ''}>${x.ran ? 'Run again' : 'Run its tests'}</button>` : '';
    return `<li class="sc-pr"><span class="sc-prt">PR ${h(x.id)}: ${h(x.title.replace(/^#?\s*Pull request \d+:\s*/i, '').replace(/^PR review:\s*\d+\s*/i, '') || x.title)}</span>` +
      `<span class="dim">${h(x.recommendation || '')}</span>${flags}${run}</li>`;
  }).join('')}</ul></div>`;
}

export function productCard(p) {
  const [cls, word] = VERDICT[p.verdict] || VERDICT['no-flows'];
  const draftKey = `ship:add:${p.slug}`;
  const c = p.counts || {};
  const needTests = c.untested || c.fail;
  const busy = S.ui.busy || {};
  return `<section class="sc-card" aria-labelledby="sc-${h(p.slug)}">` +
    `<header class="sc-head"><h2 id="sc-${h(p.slug)}">${h(p.name)}</h2><span class="sc-verdict ${cls}">${h(word)}</span>` +
    (needTests ? `<button type="button" class="btn primary" data-ship-cover="${h(p.name)}"${busy['ship-cover'] ? ' disabled' : ''} title="Tandem writes a mocked end-to-end test for each flow with no test, as hands-off PRs">Write the missing tests</button>` : '') + `</header>` +
    `<p class="sc-proof dim">${h(proofLine(p))}</p>` +
    (p.flows.length ? `<ul class="sc-flows" role="list">${p.flows.map(f => flowRow(p, f)).join('')}</ul>` : '') +
    `<label class="sc-add"><span class="sr-only">Add a flow to ${h(p.name)}</span>` +
    `<input type="text" data-draft="${h(draftKey)}" maxlength="600" placeholder="Add a flow: Refund with a reason: given a paid order, when the customer refunds it, then it shows Refunded" value="${h((S.ui.drafts && S.ui.drafts[draftKey]) || '')}"${busy['ship-save'] ? ' disabled' : ''}></label>` +
    prRows(p) + `</section>`;
}

/** The Ship check tab. */
export function shipHtml() {
  const s = S.ship || { state: 'loading' };
  const head = `<div class="sc-top"><h1 class="sc-title">Ship check</h1><p class="dim">The flows you would click through before a release, and what Tandem last proved about each. Add one in a sentence and press Enter.</p></div>`;
  if (s.state === 'loading' && !s.data) return `<div class="sc">${head}<p class="dim">Loading…</p></div>`;
  if (s.state === 'off') return `<div class="sc">${head}<p class="dim">Ship check needs Workshop running on this computer.</p></div>`;
  if (s.state === 'error' && !s.data) return `<div class="sc">${head}<p class="flag bad">${h(s.error || 'Could not load the ship check.')}</p></div>`;
  const d = s.data || { products: [] };
  if (!d.products.length) return `<div class="sc">${head}<p class="dim">No products yet. Add them in Settings, Products, with their repos.</p></div>`;
  const noWs = !d.workspace ? `<p class="flag warn">No Tandem workspace is set in opencode settings, so every flow shows as having no test.</p>` : '';
  return `<div class="sc">${head}${noWs}${d.products.map(productCard).join('')}</div>`;
}

/** How many products need you (failing), for the tab's count. */
export function shipCount() {
  const d = S.ship && S.ship.data;
  return d ? d.products.filter(p => p.verdict === 'failing').length : 0;
}
