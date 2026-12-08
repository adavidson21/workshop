/* Set up a product, step by step (Builds 8.4.0): an interactive walkthrough from "Workshop is installed" to "my first
   feature ran end to end and was checked against my acceptance flows". On top of Ship check (and from the + menu), one
   product at a time. Each step checks itself from what Builds already knows (the connector, the workspace's repos,
   Settings' products, the onboarding line, Ship check's flows and results); the few it cannot see (reading the repo
   guides, the ADO branch policy) have Mark done, kept in this browser. The open step says what to do and has the
   button that does it, the same buttons the rest of Builds uses. Pure over S: tested in Node. */
import { S } from './state.js';
import { h, plural, copyBtn, aiState } from './view.js';
import { adoIsOn } from '../../../../shared/ado.js';

const MANUAL_KEY = 'builds.walkthrough';
let manual = null;
function readManual() {
  if (manual) return manual;
  try { manual = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(MANUAL_KEY)) || '{}') || {}; } catch { manual = {}; }
  return manual;
}
/** Mark a step you checked yourself (or take the mark off). */
export function markStep(slug, key, on = true) {
  const m = readManual();
  m[slug] = { ...(m[slug] || {}), [key]: on };
  if (!on) delete m[slug][key];
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(MANUAL_KEY, JSON.stringify(m)); } catch { /* private mode: kept for this page */ }
}
const HIDDEN_KEY = 'builds.walkthrough.hidden';
function storedHidden() { try { return typeof localStorage !== 'undefined' && localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; } }
/** Hide the walkthrough on top of Ship check (kept in this browser), or show it again. */
export function hideWalk(on = true) { try { if (typeof localStorage !== 'undefined') { if (on) localStorage.setItem(HIDDEN_KEY, '1'); else localStorage.removeItem(HIDDEN_KEY); } } catch { /* private mode */ } }
/** For tests: forget the marks. */
export function resetMarks(m = {}) { manual = m; }

const lc = s => String(s || '').toLowerCase();
const tail = r => lc(String(r || '').replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop());
const norm = r => lc(String(r || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, ''));
/** Whether a product's repo is in the workspace (folders: the connector's repo folders, nested ones as "Project/api").
 *  It matches by the whole path or by the last folder name, so "api" and "Project/api" both find a repo kept in a
 *  project folder (Builds 9.2.0: before, a repo in a subfolder never counted). */
export function repoInWorkspace(repo, folders) {
  const want = norm(repo), t = tail(repo);
  if (!want) return false;
  return (folders || []).some(f => norm(f) === want || tail(f) === t);
}

/** The products the walkthrough can be about: Settings' products with Ship check's view of each. */
function products() {
  const ship = (S.ship && S.ship.data && S.ship.data.products) || [];
  return (S.products || []).filter(p => p && !p.archived).map(p => ({ p, sp: ship.find(x => x.slug === p.slug) || null }));
}
/** The product the walkthrough is on: the picked one, else the first that is not finished, else the first. */
export function walkProduct() {
  const list = products();
  const picked = list.find(x => x.p.slug === S.ui.walkSlug);
  return picked || list.find(x => !walkSteps(x).every(s => s.done)) || list[0] || null;
}

/** The steps for one product ({p, sp} or null when there is none yet): [{key, title, done, manual}]. */
export function walkSteps(x) {
  const p = x && x.p, sp = x && x.sp;
  const slug = p ? p.slug : '';
  const marks = readManual()[slug] || {};
  const ready = !!(S.connector && S.connector.state === 'ready');
  const repos = ((S.D && S.D.repos) || []).map(r => r.folder);
  const want = p ? (p.repos || []).filter(r => tail(r)) : [];
  const onb = p ? ((S.D && S.D.onboarding) || []).find(o => o && lc(o.product) === lc(p.name)) : null;
  const scanned = !!(onb && onb.steps && onb.steps.find(s => s.id === 'scan' && s.st === 'done'));
  const c = (sp && sp.counts) || {};
  const ranFlows = !!(sp && sp.folders && Object.keys(sp.folders).length);
  const built = !!(sp && sp.folders && Object.keys(sp.folders).some(f => !/cover|regression/i.test(f) && ((S.D && S.D.items) || []).some(it => it.folder === f && it.kind === 'item')));
  return [
    { key: 'connect', title: 'Workshop and your agents are connected', done: ready && aiState() !== 'off' },
    { key: 'repo', title: want.length ? `${plural(want.length, 'repo')} in your workspace` : 'Your repos are in the workspace folder', done: want.length ? want.every(r => repoInWorkspace(r, repos)) : repos.length > 0 },
    { key: 'product', title: p ? `${p.name} is a product with its repos` : 'Add the product in Settings', done: !!(p && want.length) },
    { key: 'onboard', title: 'Onboard it: Tandem reads the code and writes a guide per repo', done: !!(onb && (onb.live || scanned)) },
    { key: 'guides', title: 'Read the repo guides and fix what is wrong', done: !!marks.guides, manual: true },
    { key: 'gaps', title: 'Answer what Tandem could not find', done: !!onb && scanned && !onb.gaps },
    { key: 'flows', title: 'Write the acceptance flows: what you would click through by hand', done: (c.total || 0) > 0 },
    { key: 'cover', title: 'Have Tandem write a test for each flow', done: (c.total || 0) > 0 && !c.untested },
    { key: 'proof', title: 'See the flows pass in Ship check', done: (c.pass || 0) + (c.flaky || 0) > 0 || ranFlows },
    adoIsOn() ? { key: 'pipeline', title: 'Make the tests a required check on PRs in Azure DevOps', done: !!marks.pipeline, manual: true }
      : { key: 'pipeline', title: 'Make the tests a required check on PRs', done: !!marks.pipeline, manual: true },
    { key: 'first', title: 'Run your first feature end to end', done: built }
  ];
}

function body(key, x) {
  const p = x && x.p, sp = x && x.sp;
  const ws = (S.D && S.D.workspace) || '~/work';
  const name = p ? p.name : '';
  const cmd = c => `<div class="kit gcmd"><div class="kit-line"><code>${h(c)}</code>${copyBtn(c)}</div></div>`;
  const acts = (...b) => `<div class="gacts">${b.filter(Boolean).join('')}</div>`;
  switch (key) {
    case 'connect': return `<p>In PowerShell, bring Workshop and Tandem up to date, then restart opencode so it loads them:</p>${cmd('workshop update')}${cmd('workshop restart --opencode')}` +
      (aiState() === 'off' ? `<p>Then connect a model: run <code>opencode auth login</code> and pick your company's provider.</p>` : '') + '<p class="note">This step ticks itself once Builds sees opencode and a model.</p>';
    case 'repo': {
      const have = ((S.D && S.D.repos) || []).map(r => r.folder);
      const missing = p ? (p.repos || []).filter(r => tail(r) && !repoInWorkspace(r, have)) : [];
      return (missing.length ? `<p><strong>Not found in the workspace:</strong> ${missing.map(r => `<code>${h(r)}</code>`).join(', ')}. Check the names in Settings, Products match the folders.</p>` : '') +
      `<p>Clone each repo into your workspace folder, <code>${h(ws)}</code>, directly or inside a project folder. ${adoIsOn() ? 'A new repo: create it in Azure DevOps first' : 'A new repo: create it on your Git host first'}, with a README so it has a main branch.</p>` +
      acts('<button type="button" class="btn primary" data-repo-open="1">Add a repo</button>');
    }
    case 'product': return `<p>A product ties its repos together. In Settings, Products, add it with its repos (the names exactly as Settings, Repos lists them), shared repos first, then the API, then the UI. Notes makes its product note for you.</p>` +
      acts('<button type="button" class="btn primary" data-walk-settings="products">Open Products</button>');
    case 'onboard': return `<p>Tandem reads each repo and drafts its guide (build and test commands, stack, patterns), drafts the product note, lists what it could not find, and starts a small trial run. It asks nothing; it shows as a new line on the Ledger.</p>` +
      acts(`<button type="button" class="btn primary" data-onboard-go="${h(name)}">Onboard ${h(name)}</button>`);
    case 'guides': return `<p>Every agent trusts these files, so read each one once. Check that:</p><ul class="gone"><li>the <code>Stack:</code> line near the top is right (for example angular, playwright; dotnet)</li><li>the build and test commands work when you run them yourself</li><li>nothing says <code>(inferred, verify)</code> or <code>TODO(you)</code> any more</li></ul>` +
      acts('<button type="button" class="btn primary" data-walk-settings="context">Open the repo guides</button>', `<button type="button" class="btn" data-walk-mark="${h(p ? p.slug : '')}|guides">I checked them</button>`);
    case 'gaps': return `<p>Tandem lists what it could not work out from the code as questions. Answer them so later builds do not guess.</p>` +
      acts('<button type="button" class="btn primary" data-walk-teach="1">Answer the questions</button>');
    case 'flows': {
      const k = `ship:add:${p ? p.slug : ''}`;
      return `<p>One sentence for each thing you would otherwise click through before a release. Five to ten is plenty. For example: <i>Export invoices: given invoices exist, when I click Export CSV, then a CSV downloads with every invoice.</i></p>` +
        (p ? `<label class="sc-add sw-add"><span class="sr-only">Add a flow to ${h(name)}</span><input type="text" data-draft="${h(k)}" maxlength="600" placeholder="Type a flow and press Enter" value="${h((S.ui.drafts && S.ui.drafts[k]) || '')}"></label>` : '') +
        (sp && sp.flows.length ? `<p class="note">${h(plural(sp.flows.length, 'flow'))} so far: ${h(sp.flows.map(f => f.name).join(', '))}.</p>` : '');
    }
    case 'cover': return `<p>Tandem sets up Playwright in the UI repo if it is not there, writes one test per flow (with the APIs mocked)${adoIsOn() ? ' and adds the Azure DevOps pipeline file' : ''}. It arrives as a small build on the Ledger: review and publish it.</p>` +
      acts(`<button type="button" class="btn primary" data-ship-cover="${h(name)}">Write the missing tests</button>`);
    case 'proof': return `<p>The tests run on every build. Once the tests PR has run, each flow below shows Passing, Flaky or Failing. Everything still saying No test yet usually means the workspace folder in Settings, opencode is not the one with your repos.</p>` +
      acts(`<button type="button" class="btn" data-ship-goto="${h(p ? p.slug : '')}">Show ${h(name)}'s flows</button>`);
    case 'pipeline': if (!adoIsOn()) return `<p>After the tests PR merges, add the end to end tests to your CI and make that check required on the main branch, so every PR runs them.</p>` +
      acts(`<button type="button" class="btn primary" data-walk-mark="${h(p ? p.slug : '')}|pipeline">Done</button>`);
      return `<p>After the tests PR merges, once per UI repo in Azure DevOps:</p><ol class="gone"><li>Pipelines, New pipeline, Azure Repos Git, the repo, Existing Azure Pipelines YAML file, <code>/azure-pipelines-e2e.yml</code>, Save.</li><li>Repos, Branches, main, Branch policies, Build validation, add that pipeline as Required.</li></ol><p class="note">Step 2 is what makes it run on every PR. Your build agents need Node 22, or internet access to download it.</p>` +
      acts(`<button type="button" class="btn primary" data-walk-mark="${h(p ? p.slug : '')}|pipeline">Done in Azure DevOps</button>`);
    case 'first': return `<p>Paste a story${adoIsOn() ? ' or its ADO number' : ''} into the box at the top of the Ledger, or open a task and press Send to agents. Then watch it: you approve the plan, Tandem builds, reviews, checks the UI and runs your flows in its Validate step, and you make the ship call. A failed flow or an untested build will not say Publish.</p>` +
      acts('<button type="button" class="btn primary" data-walk-start="1">Start a feature</button>');
  }
  return '';
}

/** The walkthrough's section, or '' when it is hidden. open: shown expanded (from the + menu or the button). */
export function walkthroughHtml() {
  if ((S.ui.walkHidden || storedHidden()) && !S.ui.walkOpen) return '';
  const list = products();
  const x = walkProduct();
  const steps = walkSteps(x);
  const done = steps.filter(s => s.done).length;
  if (done === steps.length && !S.ui.walkOpen) return '';
  const openKey = S.ui.walkStep && steps.some(s => s.key === S.ui.walkStep) ? S.ui.walkStep : (steps.find(s => !s.done) || steps[steps.length - 1]).key;
  const pick = list.length > 1 ? `<div class="chips sw-pick" role="group" aria-label="Product">${list.map(y => `<button type="button" class="chip${x && y.p.slug === x.p.slug ? ' on' : ''}" data-walk-product="${h(y.p.slug)}" aria-pressed="${!!(x && y.p.slug === x.p.slug)}">${h(y.p.name)}</button>`).join('')}</div>` : '';
  const li = steps.map((s, i) => {
    const open = s.key === openKey;
    const undo = s.manual && s.done && x ? ` <button type="button" class="lnk plain" data-walk-mark="${h(x.p.slug)}|${s.key}|off">Undo</button>` : '';
    return `<li class="gstep${s.done ? ' done' : ''}${open ? ' open' : ''}"><button type="button" class="ghead sw-head" data-walk-step="${s.key}" aria-expanded="${open}"><span class="gnum" aria-hidden="true">${s.done ? '✓' : i + 1}</span><span class="gt">${h(s.title)}</span>${s.done ? '<span class="gstate">Done</span>' : ''}</button>${undo}` +
      (open ? `<div class="gbody">${body(s.key, x)}</div>` : '') + '</li>';
  }).join('');
  return `<section class="guide setup-walk" aria-label="Set up a product, step by step"><div class="ghide-row"><p class="eyebrow">Set up ${h(x ? x.p.name : 'a product')}, step by step: ${done} of ${steps.length} done</p>` +
    `<button type="button" class="lnk plain" data-walk-hide="1">Hide</button></div>${pick}<ol class="gsteps">${li}</ol></section>`;
}
