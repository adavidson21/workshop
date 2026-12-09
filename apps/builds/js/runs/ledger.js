/* Builds Ledger (Builds 7.0.0, an action list since Builds 9.0.0): the default view of the Agents tab.
   - A one-line summary per line (Code, Research): the stations that hold work, with how many cards are there and how
     many wait on you. Read-only; the list below is where you act.
   - The runs, grouped Needs you, Running, Also waiting, then Done today and Delivered today folded (floor.js rowsData).
     Every row has its step bar, and the button for what it needs from you (Publish, Approve, Retry, Answer 2 gaps).
     A running row says which step it is on, what it runs, what it is doing and for how long, and has Stop.
   - Click a row: it opens in place with its steps, Right now and its controls. Details opens the run's panel beside
     the list (lanes.js panelHtml); drag its left edge to resize it, or expand it (Builds 8.5.0, kept in this browser).
   Products being onboarded are runs in the list (lanes.js onboardCards), not a box under it. Epics building hands-off
   stay under the list (floor.js). Pure: returns HTML, main.js paints it. */
import { h, ago, plural, itemSession, isBusy, autoIs, itemAuto, asking, runBtn, nextBtns, manageHtml, autoBtn, openAttr } from './view.js';
import { S } from './state.js';
import { flowOf, stepIndex, stepsOf } from './flows.js';
import { KINDS, keyOf, onboardBodyHtml } from './lanes.js';
import { floorData, rowsData, isStuck, epicsHtml } from './floor.js';
import { publishAllHtml, publishOf, untestedReasons, mergeLabel } from './factory.js';
import { staleOf, recheckFailed, recheckBtn, staleTagHtml, recheckLineHtml } from './recheck.js';
import { myListHtml } from './mylist.js';
import { validationOf, validationLine, validationState, flowsProduct } from './validation.js';
import { asksFor } from './pages.js';
import { liveHtml } from './live.js';
import { outsideMark } from '../../../../shared/outside.js';

const TYPE = c => c.onboard ? 'Onboarding' : (c.it && c.it.story) ? 'Story' : c.quick || (c.it && c.it.lane === 'quick') ? 'Quick change' : c.kind === 'build' ? (c.it && c.it.lane === 'bug' ? 'Bug' : 'Feature') : KINDS[c.kind] ? KINDS[c.kind].name : 'Run';


/** The strip: each line's stations with their card counts. `hot` counts the cards there waiting on you. In transit only
    shows while something is in it. Belt stories count at the code line's Plan; stuck cards get their own chip. */
export function stripData(fd) {
  const line = (id, name, list) => ({
    id, name,
    stations: list.filter(s => s.id !== 'transit' || s.cards.length).map(s => {
      const extra = id === 'code' ? fd.express.filter(c => c.station === s.id) : [];
      const belt = id === 'code' && s.id === 'plan' ? fd.belt : [];
      const cards = s.cards.concat(extra, belt);
      // pips: one per card (at most 6): the dock and tests read them; the Ledger summary shows only counts (Builds 9.0.0).
      const pips = cards.slice(0, 6).map(c => { let key = ''; try { key = keyOf(c); } catch { key = ''; } return { key, mine: !!c.mine, title: c.title || '' }; });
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

/* The summary (Builds 9.0.0): one line per line of work, only the stations that hold cards. Waiting on you stands out.
   Motion (Builds 8.1.0): a station where an agent works shimmers and one waiting on you breathes; markMoves() lights a
   station up when a card arrives. All of it stops under prefers-reduced-motion (board.css). */
function stripHtml(sd) {
  const line = l => {
    const on = l.stations.filter(s => s.n);
    const working = on.some(s => s.n > s.hot && !s.you);
    return `<div class="lg-sline${working ? ' moving' : ''}"><span class="lg-sname">${h(l.name)}</span>` + (on.length ? `<ol class="lg-sts">${on.map(s =>
      `<li class="lg-st${s.you ? ' you' : ''}${s.hot ? ' hot' : ''} busy${s.n > s.hot && !s.you ? ' at-work' : ''}" title="${h(s.name)}: ${s.n}${s.hot ? `, ${s.hot} waiting on you` : ''}" data-st="${h(l.id)}:${h(s.id)}" data-n="${s.n}">` +
      `<span class="lg-stn">${h(s.name)}</span><span class="lg-stc">${s.n}</span></li>`).join('')}</ol>` : '<span class="lg-idle">Nothing here</span>') + '</div>';
  };
  const stuck = sd.stuck ? `<span class="lg-stuck">${sd.stuck} stopped</span>` : '';
  return `<section class="lg-strip lg-sum" aria-label="Where the work is">${sd.lines.map(line).join('')}${stuck}</section>`;
}

/** "40s", "3m", "1h 5m": how long a step has been working. */
export function dur(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return sec + 's';
  const m = Math.round(sec / 60);
  return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
}
/** A card's opencode session id: an item's current session, else the card's own. */
function sidOf(c) {
  if (c.it) { const L = S.L && S.L.items && S.L.items[c.it.folder]; return (L && L.current) || ''; }
  return c.sid || c.session || '';
}
const sessionOf = c => { const id = sidOf(c); return id && S.L && S.L.sessions ? S.L.sessions[id] || null : null; };

/** A card's steps (Builds 9.0.0): an item's flow (timelineData), an onboarding's five steps, else none. */
export function cardSteps(c) {
  if (c.onboard) return (c.onboard.steps || []).map(x => ({ key: x.id, name: x.name, what: '', you: x.id === 'gaps',
    st: x.st !== 'now' ? (x.st === 'done' ? 'done' : 'next') : c.error ? 'stuck' : x.id === 'gaps' && c.onboard.gaps ? 'gate' : 'now' }));
  return c.it ? timelineData(c.it) : [];
}

/** A running row's live line: the step it is on, what it runs, what it is doing, for how long. '' when idle. */
export function liveLineData(c, steps) {
  const s = sessionOf(c);
  const auto = c.it ? itemAuto(c.it) : null;
  const running = isBusy(s) || !!(auto && auto.status === 'running');
  if (!running) return null;
  // Counted like the run's own "Step 2 of 4" (flows.js stepLine): Set up is not a step; Validate is not either.
  const counted = steps.filter(x => x.key !== 'start' && x.key !== 'validate');
  const i = counted.findIndex(x => x.st === 'now' || x.st === 'gate' || x.st === 'stuck');
  const cur = steps.find(x => x.st === 'now' || x.st === 'gate' || x.st === 'stuck');
  const step = i >= 0 ? `${counted[i].name}, step ${i + 1} of ${counted.length}` : cur ? cur.name : '';
  const cmd = String((s && s.command) || (auto && (auto.command || auto.pending)) || '').trim();
  const doing = (s && s.activity) || (isBusy(s) ? 'Working' : 'Between steps');
  const since = s && s.busySince ? dur((S.now || Date.now()) - s.busySince) : '';
  return { step, cmd, doing, since };
}
function liveLineHtml(d) {
  if (!d) return '';
  return `<p class="lg-live"><span class="lg-ldot" aria-hidden="true"></span><span class="lg-lt">${d.step ? `<b>${h(d.step)}</b>` : ''}${d.cmd ? `<code>${h(d.cmd)}</code>` : ''}<span>${h(d.doing)}</span></span>` +
    (d.since ? `<span class="lg-since">${h(d.since)}</span>` : '') + '</p>';
}
const SEG = { done: 'd', now: 'n', gate: 'w', stuck: 'x', next: '' };
function segsHtml(steps) {
  if (!steps.length) return '';
  return `<span class="lg-segs" aria-hidden="true">${steps.map(x => `<i class="${SEG[x.st] || ''}" title="${h(x.name)}"></i>`).join('')}</span>`;
}

/** The one button for what a run needs from you (Builds 9.0.0). Publish when it is ready and proven, Retry when it
 *  stopped, the gate's own button (Approve), else a button that opens its details with the action's words. */
export function primaryHtml(c) {
  const key = keyOf(c);
  const it = c.it;
  if (c.onboard) {
    const o = c.onboard;
    if (o.gaps && !c.error) return `<button type="button" class="btn primary" data-lane-filter="teach">Answer ${h(plural(o.gaps, 'gap'))}</button>`;
    if (c.action === 'Check the trial run' && o.trial && o.trial.folder) return `<button type="button" class="btn primary" data-lane-open="${h(o.trial.folder)}">Check the trial run</button>`;
  } else if (!c.mine) return '';
  else if (it && c.station !== 'transit') {
    const p = publishOf(it), v = validationOf(it);
    // A failing flow or a build with no proof yet: its details say why and offer Fix it or Ship anyway.
    if (p && p.ready && !p.published && ((v && v.failing.length) || untestedReasons(it).length || recheckFailed(it))) return `<button type="button" class="btn primary" data-lane-details="${h(key)}">Check before publishing</button>`;
    if (p && p.ready && !p.published) {
      const busy = S.ui.busy && S.ui.busy['pub:' + it.folder];
      // Builds 9.1.0: a build that sat or whose base moved leads with Check again; Publish stays one click away.
      const stale = staleOf(it);
      return (stale ? recheckBtn(it) : '') + `<button type="button" class="btn${stale ? '' : ' primary'}" data-publish="${h(it.folder)}"${busy ? ' disabled' : ''} title="Pushes every branch in pr.md (never force), then opens each PR page">${busy ? 'Publishing…' : (p.mode === 'merge' ? mergeLabel(it) : 'Publish') + ' ' + outsideMark('git')}</button>`;
    }
    if (it.paused && it.id) return runBtn(it, '/resume ' + it.id, 'Resume');
    if (isStuck(it) && it.next && it.next.command) return runBtn(it, it.next.command, 'Retry');
    if (!asking(it)) { const nb = nextBtns(it, true); if (nb) return nb; }
  }
  if (!c.mine) return '';
  return `<button type="button" class="btn primary" data-lane-details="${h(key)}">${h(c.action || 'Open')}</button>`;
}
/** Stop on any run that is working: its session, or its autopilot between steps. */
export function stopHtml(c) {
  const s = sessionOf(c), sid = sidOf(c);
  if (isBusy(s) && sid) return `<button type="button" class="btn" data-abort="${h(sid)}" title="Stops the agent now. Nothing is deleted; Retry runs the step again.">Stop</button>`;
  if (c.it && (autoIs(c.it, 'running') || autoIs(c.it, 'queued'))) return autoBtn(c.it, 'stop', 'Stop', '', 'The current step finishes. Nothing runs after it.');
  return '';
}

function timelineHtml(steps) {
  if (!steps.length) return '';
  return `<ol class="lg-tl" aria-label="Steps">${steps.map(s => `<li class="lg-step ${s.st}">` +
    `<span class="lg-dot" aria-hidden="true"></span><div class="lg-sbody"><p class="lg-sname2">${h(s.name)}${s.you ? '<span class="lg-you">You approve</span>' : ''}</p>` +
    ((s.key === 'validate' ? VALIDATE_WORD : STEP_WORD)[s.st] ? `<p class="lg-sst">${h((s.key === 'validate' ? VALIDATE_WORD : STEP_WORD)[s.st])}</p>` : '') +
    (s.what && (s.st === 'now' || s.st === 'gate' || s.st === 'stuck' || s.key === 'validate') ? `<p class="lg-what">${h(s.what)}</p>` : '') +
    (s.flows ? `<ul class="lg-flows" role="list">${s.flows.map(f => `<li class="${f.status === 'pass' ? 'ok' : f.status === 'flaky' ? 'warn' : 'bad'}"><span class="mono">${h(f.id)}</span> ${h(f.name)} <span class="dim">${h(f.status === 'pass' ? 'passed' : f.status === 'flaky' ? 'passed on a retry' : 'failed')}</span></li>`).join('')}</ul>` : '') + '</div></li>').join('')}</ol>`;
}

/** A run open in place: its questions, its steps, Right now, and its controls. */
function openHtml(c, steps) {
  const key = keyOf(c);
  const s = sessionOf(c);
  const asks = c.it || c.session ? asksFor(c.folder, c.it ? '' : c.session) : '';
  const body = c.onboard ? onboardBodyHtml(c) : '';
  const manage = c.it ? manageHtml(c.it) : '';
  const pub = c.it && publishOf(c.it);
  const re = pub && pub.ready && !pub.published ? recheckLineHtml(c.it) : '';
  const turn = c.it ? `<p class="lg-status${c.mine ? ' mine' : ''}">${h(c.mine && c.action ? `Your turn: ${c.action}` : c.status || '')}</p>` : '';
  return `<div class="lg-open">${turn}${asks ? `<div class="ln-asks">${asks}</div>` : ''}${re}${timelineHtml(steps)}${liveHtml(sidOf(c), isBusy(s))}${body}` +
    `<div class="lg-ofoot"><button type="button" class="btn" data-lane-details="${h(key)}">Details</button>${c.folder ? `<button type="button" class="btn ghost" data-open-run="${h(c.folder)}">Open the run</button>` : ''}${manage}</div></div>`;
}

function runRowHtml(r, sel) {
  const c = r.c;
  const key = keyOf(c);
  const on = sel === key;
  const steps = cardSteps(c);
  const live = liveLineData(c, steps);
  const where = r.where || (live ? '' : c.status || '');
  const since = c.it && c.it.modifiedMs ? ago(c.it.modifiedMs) : '';
  const stuck = r.line && r.track && r.track.some(x => x.st === 'stuck') || !!c.error;
  const cls = c.mine ? ' mine' : live ? ' run' : '';
  const reason = c.mine && !live ? `<p class="lg-why">${h(c.status || '')}</p>` : !live && !c.mine && c.status && c.status !== where ? `<p class="lg-why dim">${h(c.status)}</p>` : '';
  const acts = primaryHtml(c) + (on ? '' : stopHtml(c));
  const pub = c.it && c.mine && publishOf(c.it);
  const tag = pub && pub.ready && !pub.published ? staleTagHtml(c.it) : '';
  return `<li class="lg-item${cls}${stuck ? ' stuck' : ''}${on ? ' on' : ''}"><div class="lg-rowh"><button type="button" class="lg-run${on ? ' on' : ''}${c.mine ? ' mine' : ''}" data-lane-open="${h(key)}" data-lane="${h(c.lane)}" aria-expanded="${on}">` +
    `<span class="lg-rt">${c.id ? `<span class="lg-num">#${h(c.id)}</span> ` : ''}${h(c.title)}${tag}</span>` +
    `<span class="lg-rm">${h(TYPE(c))}${where ? ' · ' + h(where) : ''}${since ? ' · ' + h(since) : ''}</span></button>` +
    (acts ? `<div class="lg-acts">${acts}</div>` : '') + '</div>' +
    segsHtml(steps) + liveLineHtml(live) + reason + (on ? openHtml(c, steps) : '') + '</li>';
}

function doneHtml(id, name, list, sel) {
  if (!list.length) return '';
  return `<details class="lg-group lg-done"${openAttr('lg:' + id, false)}><summary><h2>${h(name)} <span class="lg-n">${list.length}</span></h2></summary><ul class="lg-runs" role="list">` +
    list.map(d => `<li><button type="button" class="lg-run done" data-open-run="${h(d.folder)}"><span class="lg-rt">${d.id ? `<span class="lg-num">#${h(d.id)}</span> ` : ''}${h(d.title)}</span></button></li>`).join('') + '</ul></details>';
}

function runsHtml(data, sel, delivered = []) {
  const groups = rowsData(data);
  const ready = data.cards.filter(c => c.lane === 'ready' && c.it).map(c => c.it);
  // Builds 9.4.0: your own to-dos, right after what needs you (Ledger review 1A).
  const my = myListHtml();
  let out = groups.map(g => `<section class="lg-group lg-g-${g.id}" aria-label="${h(g.name)}"><h2>${h(g.name)} <span class="lg-n">${g.rows.length}</span>${g.id === 'mine' ? publishAllHtml(ready) : ''}</h2>` +
    `<ul class="lg-runs" role="list">${g.rows.map(r => runRowHtml(r, sel)).join('')}</ul></section>` + (g.id === 'mine' ? my : '')).join('');
  if (my && !groups.some(g => g.id === 'mine')) out = my + out;
  out += doneHtml('done', 'Done today', data.doneList || [], sel);
  // Connector 1.28.0: PRs that merged today. Each still opens its run.
  out += doneHtml('delivered', 'Delivered today', delivered, sel);
  return out || '<p class="lg-empty">Nothing running. Drop a story, an error log or a question in the box above.</p>';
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

/** The Ledger: the summary, then the runs as an action list, and the details panel beside it when a run's Details
 *  is open. `view` (local.js) holds the panel's width and expanded state (Builds 8.5.0): a grip on its left edge drags
 *  it wider (main.js), the expand button in its header gives it most of the page. */
export function ledgerHtml(data, sel, panel, view) {
  const fd = floorData(data);
  const w = panel && view && view.sideW > 0 ? Math.round(view.sideW) : 0;
  const wide = !!(panel && view && view.sideWide);
  const grip = wide ? '' : `<div class="lg-grip" role="separator" aria-orientation="vertical" tabindex="0" data-side-grip="1" aria-label="Resize the details panel" ` +
    `title="Drag to resize. Double-click for the default width."${w ? ` aria-valuenow="${w}"` : ''}></div>`;
  const hold = S.holding ? `<p class="lg-holding" role="status"><span class="lg-hn">Holding ${S.holding.count}</span> Focus: ${S.holding.count === 1 ? 'one alert waits' : S.holding.count + ' alerts wait'} until ${h(S.holding.until || 'it ends')}. Runs that need you still show here and on the badge.</p>` : '';
  return `<div class="ln-body lg-body">${hold}${stripHtml(stripData(fd))}<div class="lg lg-list${panel ? ' has-panel' : ''}${wide ? ' wide' : ''}"${w ? ` style="--lg-side-w:${w}px"` : ''}>` +
    `<nav class="lg-left" aria-label="Runs">${runsHtml(data, sel, fd.delivered || [])}</nav>` +
    (panel ? `<div class="lg-side">${grip}${panel}</div>` : '') + '</div>' + epicsHtml(fd, sel) + '</div>';
}
