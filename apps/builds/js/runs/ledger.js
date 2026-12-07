/* Builds Ledger (Builds 7.0.0): the default view of the Agents tab. One calm page in three columns under a thin floor
   strip:
   - The floor strip: both lines' stations with how many cards are at each, so the factory still reads at a glance.
     Stations where a person acts (Plan, Ship, Read it) are marked, and light up when a card waits there.
   - Runs (left): every card, grouped Needs you, Running, Also waiting and Done today (floor.js rowsData).
   - The open run (middle): its flow as a timeline, oldest step first, with the step that waits on you called out.
   - Details (right): the run's panel (lanes.js panelHtml), with what the agent is doing. About half the page by
     default; drag its left edge to resize, or expand it over the timeline (Builds 8.5.0, kept in this browser).
   Under the columns: epics building hands-off and products being onboarded (floor.js). Since Builds 8.0.0 the Ledger
   is the only view (Floor and List are gone). Pure: returns HTML, main.js paints it. */
import { h, ago } from './view.js';
import { flowOf, stepIndex, stepsOf } from './flows.js';
import { KINDS, keyOf } from './lanes.js';
import { floorData, rowsData, isStuck, epicsHtml, newLinesHtml } from './floor.js';
import { publishAllHtml } from './factory.js';
import { validationOf, validationLine, validationState, flowsProduct } from './validation.js';

const TYPE = c => (c.it && c.it.story) ? 'Story' : c.quick || (c.it && c.it.lane === 'quick') ? 'Quick change' : c.kind === 'build' ? (c.it && c.it.lane === 'bug' ? 'Bug' : 'Feature') : KINDS[c.kind] ? KINDS[c.kind].name : 'Run';

const PIPS = 6;

/** The strip: each line's stations with their card counts. `hot` counts the cards there waiting on you. In transit only
    shows while something is in it. Belt stories count at the code line's Plan; stuck cards get their own chip. */
export function stripData(fd) {
  const line = (id, name, list) => ({
    id, name,
    stations: list.filter(s => s.id !== 'transit' || s.cards.length).map(s => {
      const extra = id === 'code' ? fd.express.filter(c => c.station === s.id) : [];
      const belt = id === 'code' && s.id === 'plan' ? fd.belt : [];
      const cards = s.cards.concat(extra, belt);
      // pips: one per card (at most PIPS), so the strip shows the work itself, not only a number. Each opens its run.
      const pips = cards.slice(0, PIPS).map(c => { let key = ''; try { key = keyOf(c); } catch { key = ''; } return { key, mine: !!c.mine, title: c.title || '' }; });
      return { id: s.id, name: s.name, you: !!s.you, n: cards.length, hot: cards.filter(c => c.mine).length, pips };
    })
  });
  return { lines: [line('code', 'Code', fd.code), line('paper', 'Research', fd.paper)], stuck: fd.stuck.length };
}

/** The open run's timeline: its flow's steps, each done, now (or gate when it waits on you, stuck when it stopped)
    or next. [] for a card with no flow (a request, a session, a PR review). */
export function timelineData(it) {
  const f = it && flowOf(it);
  if (!f) return [];
  const steps = stepsOf(f, it.lane);
  const i = stepIndex(it);
  const stuck = isStuck(it);
  const out = steps.map((s, k) => {
    let st = k < i ? 'done' : k === i ? 'now' : 'next';
    if (st === 'now' && stuck) st = 'stuck';
    else if (st === 'now' && s.you === true) st = 'gate';
    return { key: s.key, name: s.name, what: s.what || '', you: s.you === true, st };
  });
  // Builds 8.4.0: Validate, right before Ship, when the run's product has Acceptance flows (Ship check). Its state is
  // the run's own last flow results; a failing flow is red even while Ship waits on you.
  const ship = out.findIndex(s => s.key === 'ship');
  const v = validationOf(it);
  const prod = v ? null : flowsProduct(it);
  if (ship >= 0 && (v || prod)) {
    const st = v ? validationState(v) : out[ship].st === 'next' || ship > i ? 'next' : 'gate';
    const what = v ? validationLine(v) + (v.failing.length ? '. ' + v.failing.map(f => f.error).filter(Boolean).slice(0, 2).join(' ') : '.')
      : `Runs ${prod.name}'s ${prod.flows.length} acceptance flow${prod.flows.length === 1 ? '' : 's'}.` + (st === 'gate' ? ' No flow test ran on this build yet.' : '');
    out.splice(ship, 0, { key: 'validate', name: 'Validate', what, you: false, st, flows: v ? v.flows : null });
  }
  return out;
}

const STEP_WORD = { done: 'Done', now: 'Working now', gate: 'Waiting for you', stuck: 'Stopped', next: '' };
// The Validate step's words (Builds 8.4.0): its state is the flows' result, not a session's.
const VALIDATE_WORD = { done: 'Every flow passed', gate: 'Check it', stuck: 'A flow failed', next: '' };

/* Motion (Builds 8.1.0): agents at work show as a moving belt under the line and a shimmer on stations where an agent
   is working; a station waiting on you breathes; markMoves() lights a station up when a card arrives. All of it stops
   under prefers-reduced-motion (board.css). */
function stripHtml(sd) {
  const pip = p => `<button type="button" class="lg-pip${p.mine ? ' mine' : ''}"${p.key ? ` data-lane-open="${h(p.key)}"` : ''} title="${h(p.title)}" aria-label="${h(p.title)}"></button>`;
  const line = l => {
    const working = l.stations.some(s => s.n > s.hot && !s.you);
    return `<div class="lg-sline${working ? ' moving' : ''}"><span class="lg-sname">${h(l.name)}</span><ol class="lg-sts">${l.stations.map(s =>
      `<li class="lg-st${s.you ? ' you' : ''}${s.hot ? ' hot' : ''}${s.n ? ' busy' : ''}${s.n > s.hot && !s.you ? ' at-work' : ''}" title="${h(s.name)}: ${s.n}${s.hot ? `, ${s.hot} waiting on you` : ''}" data-st="${h(l.id)}:${h(s.id)}" data-n="${s.n}">` +
      `<span class="lg-stn">${h(s.name)}</span><span class="lg-pips">${s.pips.map(pip).join('')}${s.n > s.pips.length ? `<span class="lg-more">+${s.n - s.pips.length}</span>` : ''}</span><span class="lg-stc">${s.n}</span></li>`).join('')}</ol></div>`;
  };
  const stuck = sd.stuck ? `<span class="lg-stuck">${sd.stuck} stopped</span>` : '';
  return `<section class="lg-strip" aria-label="Where the work is">${sd.lines.map(line).join('')}${stuck}</section>`;
}

function runRowHtml(r, sel) {
  const c = r.c;
  const key = keyOf(c);
  const on = sel === key;
  const where = r.where || c.status || '';
  return `<li><button type="button" class="lg-run${on ? ' on' : ''}${c.mine ? ' mine' : ''}" data-lane-open="${h(key)}" data-lane="${h(c.lane)}" aria-pressed="${on}">` +
    `<span class="lg-rt">${c.id ? `<span class="lg-num">#${h(c.id)}</span> ` : ''}${h(c.title)}</span>` +
    `<span class="lg-rm">${h(TYPE(c))}${where ? ' · ' + h(where) : ''}</span>` +
    (c.mine && c.action ? `<span class="lg-ract">${h(c.action)}</span>` : '') + '</button></li>';
}

function runsHtml(data, sel, delivered = []) {
  const groups = rowsData(data);
  const ready = data.cards.filter(c => c.lane === 'ready' && c.it).map(c => c.it);
  let out = groups.map(g => `<section class="lg-group" aria-label="${h(g.name)}"><h2>${h(g.name)} <span class="lg-n">${g.rows.length}</span></h2>` +
    (g.id === 'mine' ? publishAllHtml(ready) : '') +
    `<ul class="lg-runs" role="list">${g.rows.map(r => runRowHtml(r, sel)).join('')}</ul></section>`).join('');
  const done = data.doneList || [];
  if (done.length) out += `<section class="lg-group" aria-label="Done today"><h2>Done today <span class="lg-n">${done.length}</span></h2><ul class="lg-runs" role="list">` +
    done.map(d => `<li><button type="button" class="lg-run done" data-open-run="${h(d.folder)}"><span class="lg-rt">${d.id ? `<span class="lg-num">#${h(d.id)}</span> ` : ''}${h(d.title)}</span></button></li>`).join('') + '</ul></section>';
  // Connector 1.28.0: PRs that merged today. Each still opens its run.
  if (delivered.length) out += `<section class="lg-group" aria-label="Delivered today"><h2>Delivered today <span class="lg-n">${delivered.length}</span></h2><ul class="lg-runs" role="list">` +
    delivered.map(d => `<li><button type="button" class="lg-run done" data-open-run="${h(d.folder)}"><span class="lg-rt">${d.id ? `<span class="lg-num">#${h(d.id)}</span> ` : ''}${h(d.title)}</span></button></li>`).join('') + '</ul></section>';
  return out || '<p class="lg-empty">Nothing running. Drop a story, an error log or a question in the box above.</p>';
}

function mainHtml(data, sel) {
  const c = sel ? data.cards.find(x => keyOf(x) === sel) : null;
  if (!c) {
    const mine = data.counts.mine || 0;
    return `<div class="lg-pick"><p class="lg-pick-h">${mine ? `${mine} ${mine === 1 ? 'run needs' : 'runs need'} you.` : 'Nothing needs you right now.'}</p>` +
      '<p class="dim">Pick a run on the left to see every step it took, what it is doing now, and what it needs from you.</p></div>';
  }
  const steps = timelineData(c.it);
  const since = c.it && c.it.modifiedMs ? ago(c.it.modifiedMs) : '';
  const head = `<header class="lg-head"><p class="lg-eyebrow">${h(TYPE(c))}${c.id ? ' · #' + h(c.id) : ''}${since ? ' · ' + h(since) : ''}</p><h2>${h(c.title)}</h2>` +
    `<p class="lg-status${c.mine ? ' mine' : ''}">${h(c.mine && c.action ? `Your turn: ${c.action}` : c.status || '')}</p></header>`;
  if (!steps.length) return head + '<p class="dim">This one has no steps to show. Its details are on the right.</p>';
  return head + `<ol class="lg-tl" aria-label="Steps">${steps.map(s => `<li class="lg-step ${s.st}">` +
    `<span class="lg-dot" aria-hidden="true"></span><div class="lg-sbody"><p class="lg-sname2">${h(s.name)}${s.you ? '<span class="lg-you">You approve</span>' : ''}</p>` +
    ((s.key === 'validate' ? VALIDATE_WORD : STEP_WORD)[s.st] ? `<p class="lg-sst">${h((s.key === 'validate' ? VALIDATE_WORD : STEP_WORD)[s.st])}</p>` : '') +
    (s.what && (s.st === 'now' || s.st === 'gate' || s.st === 'stuck' || s.key === 'validate') ? `<p class="lg-what">${h(s.what)}</p>` : '') +
    (s.flows ? `<ul class="lg-flows" role="list">${s.flows.map(f => `<li class="${f.status === 'pass' ? 'ok' : f.status === 'flaky' ? 'warn' : 'bad'}"><span class="mono">${h(f.id)}</span> ${h(f.name)} <span class="dim">${h(f.status === 'pass' ? 'passed' : f.status === 'flaky' ? 'passed on a retry' : 'failed')}</span></li>`).join('')}</ul>` : '') + '</div></li>').join('')}</ol>`;
}

/** After a paint: mark stations whose count went up (a card arrived) so they light up once. prev: the counts from
    the last paint ({"code:plan": 2}); returns this paint's counts. The first paint marks nothing. */
export function markMoves(root, prev) {
  const now = {};
  if (!root || !root.querySelectorAll) return now;
  for (const el of root.querySelectorAll('.lg-st[data-st]')) {
    const k = el.dataset.st, n = Number(el.dataset.n) || 0;
    now[k] = n;
    if (prev && Object.keys(prev).length && n > (prev[k] || 0)) el.classList.add('arrive');
  }
  return now;
}

/** The Ledger: the strip, then runs, the open run and its details. `view` (local.js) holds the details panel's
 *  width and expanded state (Builds 8.5.0): a grip on its left edge drags it wider (main.js), the expand button
 *  in its header gives it the timeline's room too. */
export function ledgerHtml(data, sel, panel, view) {
  const fd = floorData(data);
  const w = panel && view && view.sideW > 0 ? Math.round(view.sideW) : 0;
  const wide = !!(panel && view && view.sideWide);
  const grip = wide ? '' : `<div class="lg-grip" role="separator" aria-orientation="vertical" tabindex="0" data-side-grip="1" aria-label="Resize the details panel" ` +
    `title="Drag to resize. Double-click for the default width."${w ? ` aria-valuenow="${w}"` : ''}></div>`;
  return `<div class="ln-body lg-body">${stripHtml(stripData(fd))}<div class="lg${panel ? ' has-panel' : ''}${wide ? ' wide' : ''}"${w ? ` style="--lg-side-w:${w}px"` : ''}>` +
    `<nav class="lg-left" aria-label="Runs">${runsHtml(data, sel, fd.delivered || [])}</nav>` +
    `<section class="lg-main" aria-label="The open run">${mainHtml(data, sel)}</section>` +
    (panel ? `<div class="lg-side">${grip}${panel}</div>` : '') + '</div>' + epicsHtml(fd, sel) + newLinesHtml(fd, sel) + '</div>';
}

