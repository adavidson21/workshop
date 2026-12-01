/* Builds floor (Builds 6.4.0; plan: claude/loom-floor-v1-plan.md in the Workshop project). The same cards as the lanes
   (lanes.js lanesData), drawn as a workshop floor: stations in a line, with each card stacked over the station it is
   at, so a busy station is visibly taller. Two lines:
   - Code line (Build: feature, bug, quick change): Plan desk, Build bay, Test bench, UI check, Review, Fix shop,
     Loading dock. Quick changes Tandem is building hands-off ride the express lane above it.
   - Research line (Ask, Diagnose, Docs, Epic): Plan desk, Investigate, Write, Review, Out tray. It ends in a brief
     or a breakdown, never a PR, and its runs never take a build slot. Always shown, even when empty (6.6.1; it was
     the "paper line" and folded when empty before).
   Stopped cards leave the line for the "Pulled off the line" bin. Everything else (requests, hand-offs, teammates'
   PRs, other sessions) is a chip under the lines. A card's station follows from its lane, stage, autopilot step and
   what its session says it is doing; nothing is stored. Clicking a card opens the same panel as the lanes
   (data-lane-open), so every button is the one the lanes already use. No DOM: main.js paints what this returns.

   Builds 6.5.0 (eng-agents Core 4.10.0, opencode connector 1.23.0): stories from an approved breakdown wear the brand
   color and ride the hand-off belt until they start; each epic building hands-off has a tracker card (its stories
   and where each one is). Products being onboarded show as new lines at the top, their five steps lit (Add, Scan,
   Fill the gaps, Trial run, Live).

   Builds 6.6.0 (eng-agents Core 4.12.0, connector 1.24.0): a build's station comes from Tandem's step.md when it has
   one (no more guessing from the session's text); cards carry their project's color; List is rows with a station
   track (Lanes keeps the four lanes); Onboard a product starts onboarding from Builds.

   Builds 6.7.0: the four lanes are gone; Floor and List are the two views. What only the Ready lane had moved here:
   Publish all ready (beside the Loading dock, and atop Needs you in List) and the runs done today (Shipped today
   under the code line, a Done today group in List).

   Builds 8.0.0: Ledger is the only view. Floor and List are gone; this module keeps the data they shared (which line and
   station each card is at, rows, the epic trackers and new lines), and ledger.js draws it. */
import { S } from './state.js';
import { h, plural, itemSession, isBusy, itemAuto } from './view.js';
import { flowOf, stepIndex, stepsOf } from './flows.js';
import { keyOf, docsInfo } from './lanes.js';
import { epicDocsHtml } from './docs.js';
import { publishOf } from './factory.js';
import { afterOf } from './summary.js';

export const CODE = [
  { id: 'plan', name: 'Plan desk', you: true, desc: 'Plans to approve' },
  { id: 'build', name: 'Build bay', desc: 'Building' },
  { id: 'test', name: 'Test bench', desc: 'Running tests' },
  { id: 'ui', name: 'UI check', desc: 'Screenshots' },
  { id: 'review', name: 'Review', desc: 'Checking the work' },
  { id: 'fix', name: 'Fix shop', desc: 'Fixing what review found' },
  { id: 'dock', name: 'Loading dock', you: true, desc: 'Ready to publish' },
  { id: 'transit', name: 'In transit', desc: 'CI and reviewers' }
];
export const PAPER = [
  { id: 'plan', name: 'Plan desk', you: true, desc: 'Starting up' },
  { id: 'research', name: 'Investigate', desc: 'Reading the code' },
  { id: 'write', name: 'Write', desc: 'Drafting' },
  { id: 'review', name: 'Review', desc: 'Checking' },
  { id: 'out', name: 'Out tray', you: true, desc: 'Read it, or split it' }
];
/** The express lane's stations: a hands-off quick change rides it from Build to Fix. */
const EXPRESS = new Set(['build', 'test', 'ui', 'review', 'fix']);

/** A story from an approved breakdown (Core 4.10.0): the item's `story` from workitem.md. */
export const isStoryCard = c => !!(c && c.it && c.it.story);
/** A story that has not started yet: it rides the hand-off belt to the code line. */
export const onBelt = c => isStoryCard(c) && c.it.stage === 'start' && !(itemAuto(c.it) && itemAuto(c.it).status === 'running');

/** Which line a card is on: code (builds), paper (asks, diagnoses, docs, epics) or other (everything else). */
export function lineOf(c) {
  if (!c) return 'other';
  if (c.kind === 'build') return 'code';
  if (['ask', 'diagnose', 'docs', 'epic'].includes(c.kind)) return 'paper';
  return 'other';
}

const TEST_RE = /\btests?\b|\bspecs?\b|pytest|jest|vitest|dotnet test|npm (run )?test|Invoke-Pester/i;
const UI_RE = /\bUI\b|screenshot|playwright|check-ui|Test-Ui/i;
/** True when the card left the line: stopped, blocked, or its autopilot stopped. */
export function isStuck(it) {
  if (!it) return false;
  if (it.blocked) return true;
  const s = itemSession(it);
  if (s && s.error && !isBusy(s)) return true;
  const a = itemAuto(it);
  return !!a && a.status === 'stopped';
}
/** What the card's session says it is doing right now ('' when nothing). */
function activityOf(it) {
  const s = it && itemSession(it);
  return String((s && s.activity) || '');
}
const STEP_FITS = { build: ['build', 'test', 'ui', 'fix'], review: ['review', 'test', 'ui', 'fix'] };
/** Comments you sent back from the code review that Tandem is working on (connector 1.28.0), or 0. */
export function sentBackOf(it) {
  const r = it && S.D && S.D.reviews && S.D.reviews[it.folder];
  return r ? Object.values(r).filter(x => x && x.status === 'revising').reduce((n, x) => n + (x.sentBack || 0), 0) || (Object.values(r).some(x => x && x.status === 'revising') ? 1 : 0) : 0;
}
/** The station Tandem's step.md names (Core 4.12.0), or '' when there is none or it does not fit the item's stage. */
export function toldStep(it) {
  const st = it && it.step && it.step.name;
  return st && (STEP_FITS[it.stage] || []).includes(st) ? st : '';
}
/** The paper station for a flow step's key. */
const PAPER_STEP = { investigate: 'research', scope: 'research', slice: 'write', draft: 'write', stories: 'review', milestones: 'review', read: 'review', check: 'review', final: 'review', findings: 'out', backlog: 'out', save: 'out' };

/** A published build (connector 1.28.0): 'transit' until its PR merges, 'delivered' after, else ''. */
export function shippedState(it) {
  const p = publishOf(it);
  const rec = p && p.published;
  if (!rec) return '';
  return rec.merged ? 'delivered' : 'transit';
}
/** The one chip a card in transit shows: what its PR is waiting on, worst first. */
export function transitBadge(it) {
  const p = publishOf(it);
  const repos = (p && p.published && p.published.repos) || [];
  const ws = repos.map(r => r.watch || {});
  const fix = st => ws.some(w => w.fix && w.fix.state === st);
  if (fix('ready')) return { cls: 'warn', text: 'Fix ready to push' };
  if (fix('working')) return { cls: 'bad', text: ws.some(w => w.fix && w.fix.state === 'working' && w.fix.kind === 'conflict') ? 'Conflict: merging' : 'CI failed: fixing' };
  if (fix('needs-you') || fix('gave-up') || fix('not-fixed')) return { cls: 'bad', text: 'CI needs you' };
  if (ws.some(w => w.conflict)) return { cls: 'bad', text: 'Conflict' };
  if (fix('not-ours')) return { cls: 'warn', text: 'CI problem, not this change' };
  if (ws.some(w => w.ci === 'failed')) return { cls: 'bad', text: 'CI failed' };
  if (ws.some(w => w.review === 'changes')) return { cls: 'warn', text: 'Changes requested' };
  if (ws.some(w => w.found === false)) return { cls: 'ok', text: 'Create the PR' };
  if (ws.some(w => w.ci === 'running')) return { cls: 'ok', text: 'CI running' };
  if (ws.length && ws.every(w => w.review === 'approved')) return { cls: 'ok', text: 'Approved' };
  if (ws.some(w => w.checkedAt)) return { cls: 'ok', text: 'Waiting on reviewers' };
  return { cls: 'ok', text: 'Published' };
}

/** What a running autopilot is doing right now (Builds 6.14.0), from the command it runs: the item's .work stage only
    catches up after a step writes its files, so a build approved and running read as still at the Plan desk.
    /quick, /start and /spec are planning (''), /pr-fix after Publish keeps it in transit (''). */
const AUTO_STATION = { approve: 'build', 'do-task': 'build', review: 'review', pr: 'review', revise: 'fix' };
export function autoStation(it) {
  const a = itemAuto(it);
  if (!a || a.status !== 'running') return '';
  const cmd = String(a.command || a.pending || '').trim().replace(/^\//, '').split(/\s+/)[0];
  const st = AUTO_STATION[cmd] || '';
  if (st === 'build' && a.fixRounds > 0) return 'fix';
  if (st === 'build' && cmd === 'do-task') return toldStep(it) || (TEST_RE.test(activityOf(it)) ? 'test' : 'build');
  if (st === 'review') return UI_RE.test(activityOf(it)) ? 'ui' : 'review';
  return st;
}

/** The station a card is at: 'stuck', or a station id on its line. */
export function stationOf(c) {
  const line = lineOf(c);
  const it = c && c.it;
  if (isStuck(it)) return 'stuck';
  // A run that stopped before it had a folder (Builds 6.22.0): pulled off the line, not left at the Plan desk.
  if (c && !it && c.error) return 'stuck';
  if (line === 'code') {
    // A running autopilot says where the build is before the item's files catch up (in transit stays in transit).
    const auto = it && shippedState(it) !== 'transit' ? autoStation(it) : '';
    if (auto) return auto;
    if (c.lane === 'clarify' || c.lane === 'plan') return 'plan';
    if (c.lane === 'ready') return it && shippedState(it) === 'transit' ? 'transit' : 'dock';
    if (!it) return 'build';
    // Core 4.12.0: Tandem says where the build is (step.md), when it fits the stage the item is at.
    const told = toldStep(it);
    // A Send back (connector 1.28.0): its fix tasks are built in the Fix shop, whatever step.md says.
    if (it.stage === 'build' && sentBackOf(it) && (!told || told === 'build')) return 'fix';
    if (told) return told;
    const act = activityOf(it);
    if (it.stage === 'review') {
      const a = itemAuto(it);
      if (a && a.fixRounds > 0) return 'fix';
      return UI_RE.test(act) ? 'ui' : 'review';
    }
    return TEST_RE.test(act) ? 'test' : 'build';
  }
  if (line === 'paper') {
    if (c.lane === 'clarify') return 'plan';
    if (c.lane === 'ready') return 'out';
    if (!it) return 'research';
    const f = flowOf(it);
    const step = f ? (stepsOf(f, it.lane)[stepIndex(it)] || {}).key : '';
    return PAPER_STEP[step] || 'research';
  }
  return 'other';
}
/** A quick change Tandem builds hands-off: it rides the express lane between Build and Fix. */
export function onExpress(c, station) {
  const it = c && c.it;
  return !!it && it.kind === 'item' && it.lane === 'quick' && EXPRESS.has(station) && !!itemAuto(it);
}

/** The floor: both lines' stations with their cards, the express lane, the stuck bin, other chips and the build slots. */
export function floorData(data) {
  const code = CODE.map(s => ({ ...s, cards: [] }));
  const paper = PAPER.map(s => ({ ...s, cards: [] }));
  const express = [];
  const stuck = [];
  const other = [];
  const belt = [];
  const delivered = [];
  const where = {};
  for (const c of data.cards) {
    const line = lineOf(c);
    // Merged (connector 1.28.0): off the line; today's are listed as Delivered today.
    if (line === 'code' && c.it && shippedState(c.it) === 'delivered') {
      const at = Date.parse(publishOf(c.it).published.merged);
      if (at && new Date(at).toISOString().slice(0, 10) === (S.today || new Date().toISOString().slice(0, 10))) delivered.push({ folder: c.folder, title: c.title, id: c.id || null });
      if (c.folder) where[c.folder] = 'done';
      continue;
    }
    const st = stationOf(c);
    const card = { ...c, station: st, line, quick: !!(c.it && c.it.lane === 'quick'), story: isStoryCard(c) };
    if (st === 'transit') {
      // Your turn in transit: a fix to push, or teammates asking for changes. Otherwise it waits on CI and people.
      const w = afterOf(publishOf(c.it));
      card.mine = w.fixReady || w.changes || !!w.needsYou;
      card.action = w.fixReady ? 'Push fix' : w.changes ? 'Read the comments' : w.needsYou ? 'See why' : '';
    }
    if (c.folder) where[c.folder] = st === 'stuck' ? 'stuck' : onBelt(c) ? 'belt' : st;
    if (st === 'stuck') { stuck.push(card); continue; }
    if (line === 'other') { other.push(card); continue; }
    if (line === 'code' && onBelt(c)) { belt.push(card); continue; }
    if (line === 'code' && onExpress(c, st)) { express.push(card); continue; }
    const list = line === 'code' ? code : paper;
    (list.find(s => s.id === st) || list[0]).cards.push(card);
  }
  const order = (a, b) => (b.mine - a.mine) || (b.at - a.at);
  for (const s of code.concat(paper)) s.cards.sort(order);
  const auto = (S.L && S.L.autopilot) || {};
  const slots = { running: Object.values(auto).filter(a => a && a.status === 'running').length, queued: Object.values(auto).filter(a => a && a.status === 'queued').length };
  const name = st => (CODE.find(x => x.id === st) || PAPER.find(x => x.id === st) || { name: st === 'belt' ? 'On the belt' : st === 'stuck' ? 'Pulled off' : 'Done' }).name;
  // Epics building hands-off (connector 1.23.0 `epics`), each story with where it is on the floor.
  const epics = ((S.D && S.D.epics) || []).filter(e => e && e.total).map(e => ({ ...e,
    stories: (e.stories || []).map(x => { const at = where[x.folder] || (x.stage === 'ship' ? 'dock' : 'done'); return { ...x, at, atName: name(at) }; }) }));
  const onboarding = ((S.D && S.D.onboarding) || []).filter(Boolean);
  return { code, paper, express: express.sort(order), stuck: stuck.sort(order), other: other.sort(order), belt: belt.sort((a, b) => String(a.it.story.story).localeCompare(String(b.it.story.story))), epics, onboarding, slots, delivered, mine: data.counts.mine || 0 };
}

/** The floor as the shell's agents dock shows it on every app (Builds 6.21.0, ws.flow.set, docs/sdk.md Flow): both
    lines' station names, and each card on them with its station index and state. Belt stories sit before the code
    line's first station (-1), and stuck cards are off the line (-1, state stuck). Pure, for tests. */
const DOCK_STATE = { run: 'run', gate: 'gate', stuck: 'stuck', idle: 'idle' };
export function flowSummary(fd) {
  const lines = { code: CODE.map(s => s.name), paper: PAPER.map(s => s.name) };
  const items = [];
  const add = (c, line, at, station, state) => {
    if (!c || !c.title) return;
    items.push({ title: String(c.title).slice(0, 120), line, at, station, state: DOCK_STATE[state] || 'idle',
      route: c.it ? (c.it.id ? String(c.it.id) : c.it.folder || '') : '', ...(c.id ? { tag: '#' + String(c.id).slice(0, 20) } : {}) });
  };
  for (const [line, list, stations] of [['code', fd.code, CODE], ['paper', fd.paper, PAPER]]) {
    list.forEach((s, i) => { for (const c of s.cards) add(c, line, i, s.name, motionOf(c)); });
  }
  for (const c of fd.express) { const i = CODE.findIndex(s => s.id === c.station); add(c, 'code', i, i >= 0 ? CODE[i].name : '', motionOf(c)); }
  for (const c of fd.belt) add(c, 'code', -1, 'On the belt', 'idle');
  for (const c of fd.stuck) add(c, c.line === 'paper' ? 'paper' : 'code', -1, 'Pulled off the line', 'stuck');
  return { label: 'Agents', lines, items };
}

/** Where each run is (Builds 6.23.0, for Tasks' agent progress): its key (folder, or session:<id> while starting) ->
 *  {station, state, it}, from the same floor the dock shows. */
export function whereMap(fd) {
  const out = new Map();
  const add = (c, station, state) => { if (c) out.set(keyOf(c), { station, state: DOCK_STATE[state] || 'idle', it: c.it || null }); };
  for (const [list] of [[fd.code], [fd.paper]]) list.forEach(s => { for (const c of s.cards) add(c, s.name, motionOf(c)); });
  for (const c of fd.express) { const i = CODE.findIndex(s => s.id === c.station); add(c, i >= 0 ? CODE[i].name : '', motionOf(c)); }
  for (const c of fd.belt) add(c, 'On the belt', 'idle');
  for (const c of fd.stuck) add(c, 'Pulled off the line', 'stuck');
  return out;
}

/** The card's regression suite result (Builds 6.8.0, eng-agents Core 4.14.0): failing, flaky, or the tests it added. */
export function testsBadge(it) {
  const t = it && it.tests;
  if (!t || t.verdict === 'skipped') return null;
  if (t.verdict === 'fail') return { cls: 'bad', text: t.failed === 1 ? '1 test failing' : `${t.failed} tests failing` };
  if (t.flaky) return { cls: 'warn', text: `${t.flaky} flaky` };
  if (t.newTests) return { cls: 'ok', text: `+${t.newTests} test${t.newTests === 1 ? '' : 's'}` };
  return { cls: 'ok', text: 'Tests pass' };
}
/** How a card moves on the floor (Builds 6.12.0): 'run' (Tandem is working: it bobs on the moving belt), 'gate' (it waits
    on you: it bumps against a striped gate), 'stuck' (pulled off: tilted, still) or 'idle' (queued or waiting on CI and
    people: still). The belt under a line only runs while one of its cards is 'run'. */
export function motionOf(c) {
  if (!c) return 'idle';
  if (c.station === 'stuck' || isStuck(c.it)) return 'stuck';
  if (c.mine) return 'gate';
  if (c.it) {
    const a = itemAuto(c.it);
    if (a && a.status === 'running') return 'run';
    if (isBusy(itemSession(c.it))) return 'run';
    if (c.station === 'transit') return /running|fixing|merging/i.test(transitBadge(c.it).text) ? 'run' : 'idle';
    return 'idle';
  }
  if (c.session) return isBusy(S.L && S.L.sessions && S.L.sessions[c.session]) ? 'run' : 'idle';
  return 'idle';
}
const STEP_WORD = { done: 'done', now: 'now', next: 'next' };
/** New lines: products being onboarded, their five steps lit (Core 4.10.0 /onboard-product). Shown in the Ledger. */
export function newLinesHtml(fd, sel) {
  if (!fd.onboarding.length || (S.view && S.view.hideSetup)) return '';
  const row = o => {
    const steps = o.steps.map(x => `<li class="fl-step ${h(x.st)}" aria-label="${h(x.name + ': ' + STEP_WORD[x.st])}"><span class="fl-dot" aria-hidden="true"></span>${h(x.name)}</li>`).join('');
    const gaps = o.gaps ? `<button type="button" class="lnk plain" data-lane-filter="teach">${h(plural(o.gaps, 'gap'))} to answer</button>` : '';
    const trial = o.trial ? (o.trial.folder ? `<button type="button" class="lnk plain${sel === o.trial.folder ? ' on' : ''}" data-lane-open="${h(o.trial.folder)}">Trial run ${h(o.trial.id)}</button>` : `<span class="dim">Trial run ${h(o.trial.id)}</span>`) : '';
    const done = o.live ? `<span class="fl-live">Live</span><button type="button" class="lnk plain" data-onboard-dismiss="${h(o.product)}">Hide</button>` : '';
    return `<li class="fl-nl"><span class="fl-nlname">${h(o.product)}</span><ol class="fl-steps" role="list">${steps}</ol><span class="fl-nlx">${gaps}${trial}${done}</span></li>`;
  };
  return `<section class="fl-new" aria-label="New lines: products being onboarded"><div class="ghide-row"><h2>New lines</h2><button type="button" class="lnk plain" data-setup-hide="1" title="Hide setup and onboarding. Settings, Show tips again brings them back.">Hide</button></div><ul class="fl-nls" role="list">${fd.onboarding.map(row).join('')}</ul></section>`;
}
/** A tracker card per epic building hands-off (its stories and where each one is). Shown in the Ledger. */
export function epicsHtml(fd, sel) {
  if (!(fd.epics || []).length) return '';
  const epic = e => {
    const segs = e.stories.map(x => `<i class="fl-seg at-${h(x.at)}" title="${h((x.story ? x.story + ' ' : '') + x.title + ': ' + x.atName)}"></i>`).join('');
    const rows = e.stories.map(x => `<li><button type="button" class="fl-srow${sel === x.folder ? ' on' : ''}" data-lane-open="${h(x.folder)}"><span class="fl-sid">${h(x.story || x.id)}</span><span class="fl-stitle">${h(x.title)}</span><span class="fl-sat at-${h(x.at)}">${h(x.atName)}</span></button></li>`).join('');
    return `<article class="fl-epic" aria-label="${h('Epic ' + e.title)}"><header><span class="fl-ekind">Epic</span><h3>${h(e.title)}</h3><span class="fl-eready">${h(e.ready + ' of ' + e.total)} ready</span>${epicDocs(e)}</header>` +
      `<div class="fl-segs" aria-hidden="true">${segs}</div><ul class="fl-srows" role="list">${rows}</ul></article>`;
  };
  return `<section class="fl-handoff" aria-label="Epics handing off to builds"><div class="fl-epics">${fd.epics.map(epic).join('')}</div></section>`;
}
/** The epic tracker's plan doc chips (Builds 6.17.0): the epic item's docs. */
function epicDocs(e) {
  const it = ((S.D && S.D.items) || []).find(x => x && x.folder === e.folder);
  return it ? epicDocsHtml(docsInfo(it)) : '';
}

/** In an epic's panel (Core 4.10.0): once its breakdown is approved, build its stories here, hands-off, in order. */
export function epicPanelHtml(it) {
  const f = it && flowOf(it);
  if (!f || f.id !== 'epic') return '';
  const e = ((S.D && S.D.epics) || []).find(x => x && x.folder === it.folder);
  const busy = S.ui.busy && S.ui.busy['epic:' + it.folder];
  if (e && e.asked) {
    const line = e.total ? `${e.ready} of ${e.total} stories ready to publish. Each one builds on its own, after the story it depends on.` : 'Tandem is making a local item for each story. They start building as soon as they exist.';
    return `<div class="ln-epic"><p class="sub-h">Building the stories here</p><p>${h(line)}</p><p class="dim">A story's plan waits for you only if it drifts from the breakdown. Every PR waits for you at Publish.</p></div>`;
  }
  if (stepIndex(it) < 4) return '';
  return `<div class="ln-epic"><p class="sub-h">Approving the breakdown is enough</p><p>Tandem makes a local item for each story and builds them in order, hands-off. A story's plan waits for you only if it drifts from the breakdown (more files, a new dependency, a migration, auth code, or areas it did not name). Every PR still waits for you at Publish.</p>` +
    `<div class="row"><button type="button" class="btn primary" data-epic-build="${h(it.folder)}"${busy ? ' disabled' : ''}>${busy ? 'Starting…' : 'Build the stories here'}</button></div></div>`;
}

// ------------------------------------------------------------------ Rows (Builds 6.6.0; the Ledger's runs since 7.0.0)
/** The Ledger's runs: one row per card, grouped Needs you, Running and Also waiting, each with its line's station track. */
export function rowsData(data) {
  const fd = floorData(data);
  const at = {};
  for (const [line, list] of [['code', fd.code], ['paper', fd.paper]]) for (const s of list) for (const c of s.cards) at[keyOf(c)] = { line, st: s.id };
  for (const c of fd.express) at[keyOf(c)] = { line: 'code', st: c.station };
  for (const c of fd.belt) at[keyOf(c)] = { line: 'code', st: 'belt' };
  for (const c of fd.stuck) at[keyOf(c)] = { line: lineOf(c), st: 'stuck', was: c.it ? stationOf({ ...c, it: { ...c.it, blocked: null, paused: false } }) : '' };
  // The floor's own copies (Builds 8.0.0): they carry its your-turn action in transit (Push fix), and a merged run is off them.
  const placed = new Map(fd.code.concat(fd.paper).flatMap(s => s.cards).concat(fd.express, fd.belt, fd.stuck, fd.other).map(c => [keyOf(c), c]));
  const rows = data.cards.filter(c => placed.has(keyOf(c))).map(c0 => {
    const c = placed.get(keyOf(c0));
    const a = at[keyOf(c)] || { line: 'other', st: '' };
    const stations = a.line === 'code' ? CODE : a.line === 'paper' ? PAPER : [];
    const cur = a.st === 'belt' ? -1 : stations.findIndex(s => s.id === (a.st === 'stuck' ? a.was : a.st));
    const track = stations.map((s, i) => ({ id: s.id, name: s.name, st: a.st === 'stuck' && i === cur ? 'stuck' : i < cur ? 'done' : i === cur ? 'now' : 'next' }));
    const since = c.it && c.it.step && c.it.step.at ? Date.parse(c.it.step.at) : c.it && c.it.modifiedMs ? c.it.modifiedMs : 0;
    const where = a.st === 'belt' ? 'On the hand-off belt' : a.st === 'stuck' ? 'Pulled off the line' : cur >= 0 ? stations[cur].name : '';
    return { c, line: a.line, track, where, since };
  });
  const order = (x, y) => (y.c.at - x.c.at);
  return [
    { id: 'mine', name: 'Needs you', rows: rows.filter(r => r.c.mine).sort(order) },
    { id: 'running', name: 'Running', rows: rows.filter(r => !r.c.mine && r.line !== 'other').sort(order) },
    { id: 'other', name: 'Also waiting', rows: rows.filter(r => !r.c.mine && r.line === 'other').sort(order) }
  ].filter(g => g.rows.length);
}
/** The picker's explanation sits behind a quiet ? (shared hints: retires after a few opens, Settings brings it back). */
function pickHint(id, text) {
  const T = typeof window !== 'undefined' && window.WorkshopTheme;
  return T && T.hints ? T.hints.html(id, text) : '';
}

// ------------------------------------------------------------------ Add regression tests (Builds 6.8.0)
/** The Add regression tests picker under the drop box: a product (from Settings, with repos) and an optional area.
    A pick runs the connector's tests.cover (Tandem's /cover): one hands-off Quick change per UI repo, cards marked Tests. */
export function coverPickHtml() {
  if (!S.ui.coverPick) return '';
  const list = (S.products || []).filter(p => p && !p.archived && (p.repos || []).length);
  const busy = S.ui.busy && S.ui.busy.cover;
  const rows = list.length ? `<ul role="list">${list.map(p => `<li><button type="button" class="ln-prow" data-cover-go="${h(p.name)}"${busy ? ' disabled' : ''}><span class="ln-ptitle">${h(p.name)}</span><span class="ln-ptype">${h(plural(p.repos.length, 'repo'))}</span></button></li>`).join('')}</ul>`
    : '<p class="dim">No products with repos yet.</p>';
  return `<div class="ln-pick ln-cover"><p class="ln-dl">Pick a product${pickHint('builds.cover', 'Tandem writes mocked end-to-end tests, one hands-off PR per UI repo. Products go in Settings, Products.')}</p>` +
    `<label class="ln-dl" for="ln-cover-area">Area or pages (optional)</label><input type="text" id="ln-cover-area" data-draft="lanes:cover" maxlength="200" placeholder="Leave empty for the main pages" value="${h((S.ui.drafts && S.ui.drafts['lanes:cover']) || '')}">${rows}</div>`;
}

// ------------------------------------------------------------------ Onboard a product (Builds 6.6.0)
/** Products from Settings (main.js reads them) that are not being onboarded yet. */
export function onboardable() {
  const doing = new Set(((S.D && S.D.onboarding) || []).map(o => String(o.product || '').toLowerCase()));
  return (S.products || []).filter(p => p && !p.archived && (p.repos || []).length && !doing.has(String(p.name || '').toLowerCase()));
}
/** The Onboard a product picker under the drop box (opened from its link). */
export function onboardPickHtml() {
  if (!S.ui.onboardPick) return '';
  const list = onboardable();
  const busy = S.ui.busy && S.ui.busy.onboard;
  const rows = list.length ? `<ul role="list">${list.map(p => `<li><button type="button" class="ln-prow" data-onboard-go="${h(p.name)}"${busy ? ' disabled' : ''}><span class="ln-ptitle">${h(p.name)}</span><span class="ln-ptype">${h(plural(p.repos.length, 'repo'))}</span></button></li>`).join('')}</ul>`
    : '<p class="dim">All onboarded.</p>';
  return `<div class="ln-pick ln-onboard"><p class="ln-dl">Pick a product${pickHint('builds.onboard', 'Tandem fills gaps and starts a trial run. New products go in Settings, Products.')}</p>${rows}</div>`;
}
