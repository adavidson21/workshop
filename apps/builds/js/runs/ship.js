/* Ship check (Builds 8.2.0, eng-agents Core 4.28.0): per product, can I ship without clicking through it?
   Each product's Acceptance flows (the flows you would otherwise check by hand, kept in its product note) with what
   Tandem last proved about each one: Passing, Flaky, Failing, or No test yet. From here you add a flow in one sentence,
   remove one, have Tandem write the missing tests (/cover), and rerun a teammate's PR with its tests (/pr-review run).
   Builds 8.3.0 adds the two halves around it: Needs your eyes (only what the tests could not settle, across every
   product) at the top, and release checks: one guided run per release in six steps, Scope, Flows (you), Tests, Run,
   Evidence, Decide (you). Tandem drives the middle four (/cover, /validate); you touch the two marked "you".
   Data: ws.ship.get() (agent/lib/ship-check.mjs); main.js loads it into S.ship and handles the clicks.
   HTML strings from S, no DOM: tested in Node. */
import { S } from './state.js';
import { h, plural, ago } from './view.js';
import { walkthroughHtml, walkSteps } from './walkthrough.js';
import { openAttr } from './view.js';
import { publishOf, untestedReasons, mergeLabel } from './factory.js';
import { validationOf, validationLine } from './validation.js';
import { productOf } from './docs.js';
import { staleOf, recheckFailed, recheckOf, recheckBtn, staleTagHtml, lastCheckMs } from './recheck.js';
import { outsideMark } from '../../../../shared/outside.js';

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
  return `<section class="sc-card" id="sc-card-${h(p.slug)}" aria-labelledby="sc-${h(p.slug)}">` +
    `<header class="sc-head"><h2 id="sc-${h(p.slug)}">${h(p.name)}</h2><span class="sc-verdict ${cls}">${h(word)}</span>` +
    (needTests ? `<button type="button" class="btn primary" data-ship-cover="${h(p.name)}"${busy['ship-cover'] ? ' disabled' : ''} title="Tandem writes a mocked end-to-end test for each flow with no test, as hands-off PRs">Write the missing tests</button>` : '') + `</header>` +
    `<p class="sc-proof dim">${h(proofLine(p))}</p>` +
    (p.flows.length ? `<ul class="sc-flows" role="list">${p.flows.map(f => flowRow(p, f)).join('')}</ul>` : '') +
    `<label class="sc-add"><span class="sr-only">Add a flow to ${h(p.name)}</span>` +
    `<input type="text" data-draft="${h(draftKey)}" maxlength="600" placeholder="Add a flow: Refund with a reason: given a paid order, when the customer refunds it, then it shows Refunded" value="${h((S.ui.drafts && S.ui.drafts[draftKey]) || '')}"${busy['ship-save'] ? ' disabled' : ''}></label>` +
    prRows(p) + `</section>`;
}

/* ---------- Ready to ship (Builds 9.2.0, Ledger review pick 3C) ---------- */
/** Builds waiting at Publish, newest first. */
export function readyItems() {
  return ((S.D && S.D.items) || []).filter(it => it && it.kind === 'item' && (p => p && p.ready && !p.published)(publishOf(it)))
    .sort((a, b) => (b.modifiedMs || 0) - (a.modifiedMs || 0));
}
/** How fresh a ready build is, in a few words: when it was last checked, the base, the flows, the last check. */
export function freshnessLine(it) {
  const bits = [];
  const r = recheckOf(it);
  const last = lastCheckMs(it);
  if (r && r.result === 'PASS') bits.push(`checked again ${ago(r.atMs)}`);
  else if (last) bits.push(`${r ? 'checked' : 'built'} ${ago(last)}`);
  const st = staleOf(it);
  if (st && st.behind) bits.push(st.text.split(', ')[0]);
  const v = validationOf(it);
  if (v) bits.push(validationLine(v));
  else if (untestedReasons(it).length) bits.push('no proof it works yet');
  return bits.join(' · ');
}
function readyRow(it) {
  const p = publishOf(it);
  const prod = productOf(it, S.products || []);
  const v = validationOf(it);
  const blocked = recheckFailed(it) || (v && v.failing.length) || untestedReasons(it).length;
  const stale = staleOf(it);
  const busy = S.ui.busy && S.ui.busy['pub:' + it.folder];
  const pub = cls => `<button type="button" class="btn${cls}" data-publish="${h(it.folder)}"${busy ? ' disabled' : ''} title="Pushes every branch in pr.md (never force), then opens each PR page">${busy ? 'Publishing…' : (p.mode === 'merge' ? mergeLabel(it) : 'Publish') + ' ' + outsideMark('git')}</button>`;
  const acts = blocked ? `<button type="button" class="btn primary" data-open-run="${h(it.folder)}">${recheckFailed(it) ? 'See what failed' : v && v.failing.length ? 'Fix the failing flow' : 'Check it first'}</button>${recheckBtn(it, true)}`
    : stale ? recheckBtn(it) + pub('') : pub(' primary') + recheckBtn(it, true);
  return `<li class="sc-ready-row${blocked ? ' bad' : stale ? ' stale' : ''}"><div class="sc-rt"><button type="button" class="lnk plain" data-open-run="${h(it.folder)}">${it.id ? `<span class="mono">#${h(it.id)}</span> ` : ''}${h(it.title || it.folder)}</button>${staleTagHtml(it)}` +
    `<p class="dim">${prod ? h(prod.name) + ' · ' : ''}${h(freshnessLine(it))}</p></div><div class="sc-ra">${acts}</div></li>`;
}
/** The top of Ship check: what can ship now, with how fresh it is, Check again and Publish. */
export function readyHtml() {
  const list = readyItems();
  if (!list.length) return `<section class="sc-ready empty" aria-label="Ready to ship"><p class="sc-sub">Ready to ship</p><p class="dim">No build is waiting at Publish.</p></section>`;
  return `<section class="sc-ready" aria-label="Ready to ship"><p class="sc-sub">Ready to ship <span class="cnt">${list.length}</span></p>` +
    `<ul role="list">${list.map(readyRow).join('')}</ul></section>`;
}

/* ---------- Products, folded (Builds 9.2.0) ---------- */
/** "Setup 7 of 11" for a product, from the walkthrough's own checks. */
function setupChip(p) {
  const sp = (S.products || []).find(x => x && x.slug === p.slug);
  if (!sp) return '';
  const steps = walkSteps({ p: sp, sp: p });
  const done = steps.filter(x => x.done).length;
  if (done === steps.length) return '';
  return `<button type="button" class="sc-setup" data-walk-product="${h(p.slug)}" data-walk-open="1" title="Open the setup walkthrough for ${h(p.name)}">Setup ${done} of ${steps.length}</button>`;
}
export function productFold(p) {
  const [cls, word] = VERDICT[p.verdict] || VERDICT['no-flows'];
  return `<details class="sc-fold"${openAttr('sc:' + p.slug, p.verdict === 'failing')}><summary><span class="sc-fn">${h(p.name)}</span>` +
    `<span class="sc-verdict ${cls}">${h(word)}</span><span class="dim sc-fp">${h(proofLine(p))}</span>${setupChip(p)}</summary>${productCard(p)}</details>`;
}

/* ---------- Needs your eyes ---------- */
export const NEED = {
  decide: ['bad', 'Your decision'], confirm: ['warn', 'Confirm flows'], fail: ['bad', 'Failing flow'],
  gap: ['warn', 'Touched with no test'], flaky: ['warn', 'Flaky'], noflows: ['info', 'No flows yet']
};
/** A work folder's run as Builds names it: "#41610 Send rate limit headers", else the folder. */
function runName(folder) {
  const it = ((S.D && S.D.items) || []).find(x => x && x.folder === folder);
  return it ? (it.id ? `#${it.id} ${it.title || ''}`.trim() : it.title || folder) : folder;
}
function needActions(n) {
  const busy = S.ui.busy || {};
  const b = [];
  if (n.kind === 'decide' || n.kind === 'confirm') b.push(`<button type="button" class="btn primary" data-ship-open="${h(n.run)}">${n.kind === 'decide' ? 'See the evidence' : 'Pick the flows'}</button>`);
  if (n.kind === 'fail' && n.link) b.push(`<button type="button" class="btn" data-ship-run="${h(n.link)}"${busy['ship-run'] ? ' disabled' : ''}>Run PR ${h(n.pr)} again</button>`);
  if (n.kind === 'fail' || n.kind === 'flaky') b.push(`<button type="button" class="btn" data-ship-fix="${h(n.slug)}|${h(n.flow)}|${h(n.kind)}">Ask Tandem to fix it</button>`);
  // Builds 8.4.0: the build whose tests showed it, so the failure and the run that says Fix it are one click apart.
  if ((n.kind === 'fail' || n.kind === 'flaky') && n.folder) b.push(`<button type="button" class="btn" data-open-run="${h(n.folder)}" title="${h(runName(n.folder))}">Open the run</button>`);
  if (n.kind === 'gap') b.push(`<button type="button" class="btn primary" data-ship-cover="${h(n.product)}"${busy['ship-cover'] ? ' disabled' : ''}>Write the missing test</button>`);
  if (n.kind === 'fail') b.push(`<button type="button" class="btn" data-ship-goto="${h(n.slug)}">The flow is wrong, edit it</button>`);
  if (n.kind === 'noflows') b.push(`<button type="button" class="btn primary" data-ship-goto="${h(n.slug)}">Add flows</button>`);
  if (n.kind !== 'decide' && n.kind !== 'confirm') b.push(`<button type="button" class="btn quiet" data-ship-seen="${h(n.key)}" title="Hide this until the result changes">${n.kind === 'gap' ? 'Not worth a test' : 'Seen'}</button>`);
  return b.join('');
}
export function needsHtml(d) {
  const list = (d && d.needs) || [];
  const checked = (d && d.products || []).filter(p => p.flows.length).length;
  if (!list.length) return `<section class="sc-needs empty" aria-label="Needs your eyes"><p class="sc-sub">Needs your eyes</p><p class="dim">Nothing the tests could not settle${checked ? ` across ${plural(checked, 'product')}` : ''}.</p></section>`;
  return `<section class="sc-needs" aria-label="Needs your eyes"><p class="sc-sub">Needs your eyes <span class="cnt">${list.length}</span></p><ul role="list">${list.map(n => {
    const [cls, word] = NEED[n.kind] || NEED.fail;
    return `<li class="sc-need ${cls}"><p class="sc-nk"><span class="sc-verdict ${cls}">${h(word)}</span> <span class="dim">${h(n.product)}</span></p>` +
      `<p class="sc-nt">${h(n.title)}</p>${n.detail || n.folder ? `<p class="sc-nd dim">${h([n.detail, n.folder ? `Seen in ${runName(n.folder)}.` : ''].filter(Boolean).join(' '))}</p>` : ''}<div class="sc-acts">${needActions(n)}</div></li>`;
  }).join('')}</ul></section>`;
}

/* ---------- release checks ---------- */
export const CHOICE = { ship: 'Ship', back: 'Send back', hand: 'Checked by hand', anyway: 'Ship anyway' };
const RUN_STATUS = { ...STATUS, waiting: ['none', 'Waiting'], untested: ['none', 'No test ran'] };
const runTitle = r => `${r.product}${r.ref ? ' at ' + r.ref : ''}${r.label ? ` (${r.label})` : ''}`;

function runState(r) {
  if (r.decision) return [r.decision.choice === 'back' ? 'bad' : 'go', CHOICE[r.decision.choice] || 'Decided'];
  if (r.running) return ['info', 'Running'];
  const step = (r.steps || []).find(s => s.state === 'now');
  return step && (step.key === 'flows' || step.key === 'decide') ? ['warn', 'Needs you'] : ['info', step ? step.name : 'Open'];
}

export function runsHtml(d) {
  const runs = (d && d.runs) || [];
  const startOpen = !!S.ui.shipStart;
  const head = `<div class="sc-runs-head"><p class="sc-sub">Release checks</p><button type="button" class="btn${startOpen ? '' : ' primary'}" data-ship-start>${startOpen ? 'Close' : 'Start a release check'}</button></div>`;
  const form = startOpen ? startForm(d) : '';
  const rows = runs.length ? `<ul role="list" class="sc-runs">${runs.map(r => {
    const [cls, word] = runState(r);
    return `<li><button type="button" class="sc-run" data-ship-open="${h(r.id)}"><span class="sc-rt">${h(runTitle(r))}</span>` +
      `<span class="sc-verdict ${cls}">${h(word)}</span><span class="dim">${h(ago(r.startedAt))}</span></button></li>`;
  }).join('')}</ul>` : (startOpen ? '' : '<p class="dim">Before a release: pick the product and branch. Tandem writes missing tests, runs every repo and gathers the evidence; you confirm the flows and make the call.</p>');
  return `<section class="sc-card sc-runbox" aria-label="Release checks">${head}${form}${rows}</section>`;
}

function startForm(d) {
  const ps = (d && d.products || []).filter(p => (p.repos || []).length);
  if (!ps.length) return '<p class="dim">Add a product with its repos in Settings, Products first.</p>';
  const dr = S.ui.drafts || {};
  const sel = dr['ship:product'] || ps[0].slug;
  return `<div class="sc-start"><label>Product <select data-draft="ship:product">${ps.map(p => `<option value="${h(p.slug)}"${p.slug === sel ? ' selected' : ''}>${h(p.name)}</option>`).join('')}</select></label>` +
    `<label>Branch <input type="text" data-draft="ship:ref" maxlength="120" placeholder="release/12-10 (empty: main)" value="${h(dr['ship:ref'] || '')}"></label>` +
    `<label>Name <input type="text" data-draft="ship:label" maxlength="120" placeholder="12/10 release (optional)" value="${h(dr['ship:label'] || '')}"></label>` +
    `<button type="button" class="btn primary" data-ship-begin${(S.ui.busy || {})['ship-begin'] ? ' disabled' : ''}>Start</button></div>`;
}

function stepper(r) {
  return `<ol class="sc-steps-bar">${r.steps.map((s, i) => {
    const you = s.key === 'flows' || s.key === 'decide';
    return `<li class="sc-step ${s.state}"${s.state === 'now' ? ' aria-current="step"' : ''}><button type="button" data-ship-step="${h(s.key)}"><span class="sc-n">${s.state === 'done' ? '✓' : i + 1}</span>` +
      `<span class="sc-sn">${h(s.name)}${you ? ' <span class="sc-you">you</span>' : ''}</span></button></li>`;
  }).join('')}</ol>`;
}

function flowsStep(r, p) {
  const flows = p ? p.flows : [];
  if (!flows.length) return `<p class="dim">${h(r.product)} has no Acceptance flows yet. Add them on its card in Ship check, then come back.</p>`;
  const pick = (S.ui.shipPick && S.ui.shipPick[r.id]) || new Set(r.flows || flows.map(f => f.id));
  const locked = !!r.flows && !(S.ui.shipEdit === r.id);
  if (locked) return `<p>${plural(r.flows.length, 'flow')} confirmed for this release. <button type="button" class="lnk" data-ship-reflows="${h(r.id)}">Change</button></p>`;
  return `<p class="dim">Which flows must pass before this release ships? Untick any this release does not touch.</p><ul role="list" class="sc-picks">${flows.map(f => {
    const [cls, word] = STATUS[f.status] || STATUS.untested;
    return `<li><label><input type="checkbox" data-ship-pick="${h(r.id)}|${h(f.id)}"${pick.has(f.id) ? ' checked' : ''}> <span class="sc-id">${h(f.id)}</span> ${h(f.name)} <span class="sc-st ${cls}">${h(word)}</span></label></li>`;
  }).join('')}</ul><div class="sc-acts"><button type="button" class="btn primary" data-ship-confirm="${h(r.id)}"${pick.size ? '' : ' disabled'}>Confirm ${plural(pick.size, 'flow')}</button></div>`;
}

function testsStep(r) {
  if (!r.flows) return '<p class="dim">Opens once you confirm the flows.</p>';
  if (!r.untested.length) return `<p>Every confirmed flow has a test.</p>`;
  if (r.testsAt) return `<p>Tandem started writing tests for ${h(r.untested.join(', '))} ${h(ago(r.testsAt))}. They arrive as PRs on the Ledger, marked Tests. The release branch only has them once they merge into it.</p>`;
  if (r.testsSkipped) return `<p>Skipped: ${h(r.untested.join(', '))} will show as No test ran. Check those by hand.</p>`;
  const busy = S.ui.busy || {};
  return `<p>${plural(r.untested.length, 'flow')} with no test yet: ${h(r.untested.join(', '))}.</p><div class="sc-acts">` +
    `<button type="button" class="btn primary" data-ship-tests="${h(r.id)}|cover"${busy['ship-cover'] ? ' disabled' : ''}>Write the missing tests</button>` +
    `<button type="button" class="btn" data-ship-tests="${h(r.id)}|skip">Skip, I will check those by hand</button></div>`;
}

function runStep(r) {
  const busy = S.ui.busy || {};
  const ready = r.steps.find(s => s.key === 'tests').state === 'done';
  const go = `<button type="button" class="btn${r.validateAt ? '' : ' primary'}" data-ship-validate="${h(r.id)}"${busy['ship-validate'] || !ready ? ' disabled' : ''}>${r.validateAt ? 'Run again' : 'Run the checks'}</button>`;
  if (!r.validateAt) return `<p class="dim">Tandem runs every repo of ${h(r.product)} against its own tests on ${h(r.ref || 'the default branch')}, in throwaway copies. Every API is mocked; failures already on main are not blamed on this release.</p><div class="sc-acts">${go}</div>`;
  const list = `<ul role="list" class="sc-flows">${r.results.map(f => {
    const [cls, word] = RUN_STATUS[f.status] || RUN_STATUS.waiting;
    return `<li class="sc-flow"><span class="sc-dot ${cls}" aria-hidden="true"></span><div class="sc-ftext"><p class="sc-fname"><span class="sc-id">${h(f.id)}</span> ${h(f.name)} <span class="sc-st ${cls}">${h(word)}</span></p></div></li>`;
  }).join('')}</ul>`;
  const head = r.running ? `<p><span class="sc-spin" aria-hidden="true"></span> Running since ${h(ago(r.validateAt))}. It shows on the Ledger as /validate; results land here when it ends.</p>` :
    `<p>${h(r.release || 'Done.')}</p>`;
  return head + list + `<div class="sc-acts">${go}</div>`;
}

function evidenceStep(r) {
  if (r.steps.find(s => s.key === 'run').state !== 'done') return '<p class="dim">Opens when the run ends.</p>';
  const bad = r.results.filter(f => f.status !== 'pass');
  if (!bad.length) return `<p>All ${plural(r.counts.total, 'flow')} passed. Nothing to look at.</p>`;
  return bad.map(f => {
    const [cls, word] = RUN_STATUS[f.status] || RUN_STATUS.untested;
    return `<div class="sc-ev"><p class="sc-fname"><span class="sc-id">${h(f.id)}</span> ${h(f.name)} <span class="sc-st ${cls}">${h(word)}</span></p>` +
      `<dl><dt>Expected</dt><dd>${h(f.expected || f.steps || '-')}</dd><dt>Saw</dt><dd>${h(f.error || (f.status === 'flaky' ? 'Passed on a retry.' : f.status === 'untested' ? 'No test ran for this flow.' : '-'))}</dd>` +
      (f.cause ? `<dt>Likely cause</dt><dd>${h(f.cause)}</dd>` : '') + (f.check ? `<dt>Check by hand</dt><dd>${h(f.check)}</dd>` : '') +
      (f.test ? `<dt>Test</dt><dd class="sc-pages">${h(f.test)}</dd>` : '') + `</dl></div>`;
  }).join('') + (r.evidence ? `<details class="sc-evfile"><summary>Tandem's full notes</summary><pre>${h(r.evidence)}</pre></details>` : '');
}

function decideStep(r) {
  if (r.decision) {
    const d = r.decision;
    return `<p><strong>${h(CHOICE[d.choice] || d.choice)}</strong>, ${h(ago(d.at))}${d.note ? `: ${h(d.note)}` : '.'}</p>` +
      `<div class="sc-acts"><button type="button" class="btn" data-ship-copy="${h(r.id)}">Copy a summary</button></div>`;
  }
  const open = r.steps.find(s => s.key === 'run').state === 'done';
  if (!open) return '<p class="dim">Opens when the run ends.</p>';
  const key = `ship:note:${r.id}`;
  const busy = (S.ui.busy || {})['ship-decide'];
  const fail = r.counts.fail;
  return `<p class="dim">${fail ? `${plural(fail, 'flow')} failed.` : 'Every flow passed or has a reason not to.'} Your call; it is kept with the release.</p>` +
    `<label class="sc-add"><span class="sr-only">Note</span><input type="text" data-draft="${h(key)}" maxlength="1000" placeholder="Note (needed for Checked by hand and Ship anyway)" value="${h((S.ui.drafts || {})[key] || '')}"></label>` +
    `<div class="sc-acts">` + (fail ? `<button type="button" class="btn primary" data-ship-decide="${h(r.id)}|back"${busy ? ' disabled' : ''}>Send back</button>` +
      `<button type="button" class="btn" data-ship-decide="${h(r.id)}|hand"${busy ? ' disabled' : ''}>I checked it by hand</button>` +
      `<button type="button" class="btn" data-ship-decide="${h(r.id)}|anyway"${busy ? ' disabled' : ''}>Ship anyway</button>` :
      `<button type="button" class="btn primary" data-ship-decide="${h(r.id)}|ship"${busy ? ' disabled' : ''}>Ship</button>` +
      `<button type="button" class="btn" data-ship-decide="${h(r.id)}|back"${busy ? ' disabled' : ''}>Send back</button>`) + `</div>`;
}

/** One release check, start to finish. */
export function runPageHtml(r, p) {
  const [cls, word] = runState(r);
  const body = { flows: flowsStep(r, p), tests: testsStep(r), run: runStep(r), evidence: evidenceStep(r), decide: decideStep(r) };
  const panel = (key, title) => {
    const st = r.steps.find(s => s.key === key);
    return `<section class="sc-card sc-panel ${st.state}" id="sc-p-${key}" aria-label="${h(title)}"><p class="sc-sub">${r.steps.indexOf(st) + 1} ${h(title)}</p>${body[key]}</section>`;
  };
  return `<div class="sc sc-runpage"><p><button type="button" class="lnk" data-ship-back>Back to Ship check</button></p>` +
    `<div class="sc-top"><h1 class="sc-title">Release check: ${h(runTitle(r))} <span class="sc-verdict ${cls}">${h(word)}</span></h1>` +
    `<p class="dim">Started ${h(ago(r.startedAt))}. Tandem drives; you confirm the flows and make the call.</p></div>${stepper(r)}` +
    panel('flows', 'Flows: which ones must pass') + panel('tests', 'Tests: write what is missing') + panel('run', 'Run: every repo on the branch') +
    panel('evidence', 'Evidence: what failed and why') + panel('decide', 'Decide') +
    (r.decision ? '' : `<p><button type="button" class="lnk" data-ship-cancel="${h(r.id)}">Cancel this release check</button></p>`) + `</div>`;
}

/** A plain-text summary of a decided release check, for release notes or chat. */
export function runSummary(r) {
  const lines = [`Release check: ${runTitle(r)}`, `Decision: ${CHOICE[r.decision && r.decision.choice] || 'none yet'}${r.decision && r.decision.note ? ` (${r.decision.note})` : ''}`,
    `Flows: ${r.counts.pass} of ${r.counts.total} passed${r.counts.fail ? `, ${r.counts.fail} failed` : ''}${r.counts.flaky ? `, ${r.counts.flaky} flaky` : ''}${r.counts.untested ? `, ${r.counts.untested} with no test` : ''}.`];
  for (const f of r.results.filter(x => x.status !== 'pass')) lines.push(`- ${f.id} ${f.name}: ${(RUN_STATUS[f.status] || RUN_STATUS.untested)[1]}${f.error ? `. ${f.error}` : ''}`);
  if (r.release) lines.push(r.release);
  return lines.join('\n');
}

/** The Ship check tab: Needs your eyes, release checks, then each product's flows. A release check opens in place. */
export function shipHtml() {
  const s = S.ship || { state: 'loading' };
  const d0 = s.data;
  const open = S.ui.shipRun && d0 && (d0.runs || []).find(r => r.id === S.ui.shipRun);
  if (open) return runPageHtml(open, d0.products.find(p => p.slug === open.slug) || null);
  // Builds 9.2.0: what can ship leads; setup and each product's flows fold below.
  const walk = S.ui.walkOpen || !(S.products || []).length ? walkthroughHtml() : '';
  const head = `<div class="sc-top"><h1 class="sc-title">Ship check</h1><p class="dim">What can ship now and how fresh it is, then what the tests could not settle, then each product's flows.${walk ? '' : ' <button type="button" class="lnk plain" data-walk-open="1">Set up a product, step by step</button>'}</p></div>` + walk;
  if (s.state === 'loading' && !s.data) return `<div class="sc">${head}<p class="dim">Loading…</p></div>`;
  if (s.state === 'off') return `<div class="sc">${head}<p class="dim">Ship check needs Workshop running on this computer.</p></div>`;
  if (s.state === 'error' && !s.data) return `<div class="sc">${head}<p class="flag bad">${h(s.error || 'Could not load the ship check.')}</p></div>`;
  const d = s.data || { products: [] };
  if (!d.products.length) return `<div class="sc">${head}<p class="dim">No products yet. Add them in Settings, Products, with their repos.</p></div>`;
  const noWs = !d.workspace ? `<p class="flag warn">No Tandem workspace is set in opencode settings, so every flow shows as having no test.</p>` : '';
  return `<div class="sc">${head}${noWs}${readyHtml()}${needsHtml(d)}${runsHtml(d)}` +
    `<section class="sc-products" aria-label="Products"><p class="sc-sub">Products <span class="cnt">${d.products.length}</span></p>${d.products.map(productFold).join('')}</section></div>`;
}

/** How many things need your eyes, for the tab's count. */
export function shipCount() {
  const d = S.ship && S.ship.data;
  if (!d) return 0;
  return d.needs ? d.needs.filter(n => n.kind !== 'noflows').length : d.products.filter(p => p.verdict === 'failing').length;
}
