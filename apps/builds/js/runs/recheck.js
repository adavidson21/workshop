// Check again (Builds 9.1.0, eng-agents Core 4.31.0 /recheck): a build that waited at Publish for a while is checked
// once more before it goes out. /recheck brings the latest base into each branch, then reruns the build, unit tests
// and regression suite; it never pushes or publishes. This module decides when a build is stale and draws the tag,
// the button and the result line. The connector reads recheck.md as it.recheck and each PR repo's commits on its base
// the branch lacks as it.pr[].behind.
import { S } from './state.js';
import { h, ago, plural, runBtn } from './view.js';

const DAY = 24 * 3600 * 1000;
export const STALE_MS = DAY;

/** The newest /recheck result, or null. */
export const recheckOf = (it) => (it && it.recheck && it.recheck.result ? it.recheck : null);

/** When the build's checks last ran: the newest of /recheck, the regression run and the folder's last change. */
export function lastCheckMs(it) {
  if (!it) return 0;
  const r = recheckOf(it);
  const t = it.tests && it.tests.at ? Date.parse(it.tests.at) : NaN;
  return Math.max(r && Number.isFinite(r.atMs) ? r.atMs : 0, Number.isFinite(t) ? t : 0, r ? 0 : it.modifiedMs || 0);
}

/** Commits on the base that the branches do not have yet (as of the last fetch), summed over the PR's repos. */
export const behindOf = (it) => ((it && it.pr) || []).reduce((n, p) => n + (Number.isInteger(p.behind) && p.behind > 0 ? p.behind : 0), 0);

/** The base a branch merges into, for words: "main" from "origin/main" style targets. */
const baseName = (it) => { const p = ((it && it.pr) || []).find(x => x.target); return p ? String(p.target).replace(/^origin\//, '') : 'the base'; };

/** Whether a build ready to publish should be checked again, and why in a few words (null when fresh). */
export function staleOf(it, now = S.now || Date.now()) {
  if (!it || !it.id) return null;
  const behind = behindOf(it);
  const last = lastCheckMs(it);
  const old = last > 0 && now - last > STALE_MS;
  if (!behind && !old) return null;
  const parts = [];
  if (behind) parts.push(`${baseName(it)} has ${plural(behind, 'new commit')}`);
  if (old) parts.push(`last checked ${ago(last)}`);
  return { behind, old, last, text: parts.join(', ') };
}

/** The last /recheck failed or hit a conflict, and nothing newer has run since. */
export function recheckFailed(it) {
  const r = recheckOf(it);
  return !!r && r.result !== 'PASS';
}

export const recheckCmd = (it) => (it && it.id ? '/recheck ' + it.id : '');

/** The Check again button: runs /recheck in opencode. */
export function recheckBtn(it, quiet) {
  if (!recheckCmd(it)) return '';
  return runBtn(it, recheckCmd(it), 'Check again', quiet);
}

/** The small tag next to a stale build's name. */
export function staleTagHtml(it) {
  const s = staleOf(it);
  if (recheckFailed(it)) return '<span class="lg-tag bad" title="The last Check again found problems">Check failed</span>';
  if (!s) return '';
  return `<span class="lg-tag stale" title="${h('Check again before publishing: ' + s.text)}">${s.behind ? 'Base moved' : 'Sat a while'}</span>`;
}

/** One paragraph on the newest check: when, what it found, and what to do. Empty with no check and a fresh build. */
export function recheckLineHtml(it) {
  const r = recheckOf(it);
  const s = staleOf(it);
  if (!r && !s) return '';
  let out = '';
  if (r) {
    const when = Number.isFinite(r.atMs) ? ago(r.atMs) : r.at || '';
    const moved = r.baseMoved ? ` Brought in the latest ${baseName(it)}.` : '';
    if (r.result === 'PASS') out += `<p class="lg-recheck ok">Checked again ${h(when)}: build and tests passed.${h(moved)}</p>`;
    else if (r.result === 'CONFLICT') {
      const repos = r.repos.filter(x => x.catchUp === 'conflict').map(x => x.repo);
      out += `<p class="lg-recheck bad">Checked again ${h(when)}: ${h(repos.join(', ') || 'a repo')} conflicts with ${h(baseName(it))}. Nothing was changed. Resolve it, then check again.</p>`;
    } else {
      const fails = r.repos.flatMap(x => x.failing.map(f => `${x.repo}: ${f}`)).slice(0, 5);
      out += `<p class="lg-recheck bad">Checked again ${h(when)}: something no longer passes.${h(moved)}</p>` +
        (fails.length ? `<ul class="lg-recheck-f" role="list">${fails.map(f => `<li>${h(f)}</li>`).join('')}</ul>` : '');
    }
  }
  if (s && !recheckFailed(it)) out += `<p class="lg-recheck warn">${h(s.text[0].toUpperCase() + s.text.slice(1))}. Check again brings it in and reruns the tests before you publish. It never publishes.</p>`;
  return `<div class="lg-recheck-box">${out}${recheckBtn(it, !s && !recheckFailed(it))}</div>`;
}
