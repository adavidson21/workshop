// Home, the Needs you panel: rows from every app's summary (docs/summaries.md) and the panel's states. Tasks' own
// rules for its rows are tested in Tasks (test/summary.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentCounts, aiCard, aiRows, boardFromSummary, render, welcomeCard } from '../js/view.js';

const TODAY = '2026-10-21';

test('boardFromSummary: today\'s total for Get started; null when the card has no today', () => {
  const card = { id: 'board', kind: 'board', updatedAt: 1, days: { [TODAY]: { total: 9, open: 7, focus: { total: 2, done: 1 }, triage: 2, overdue: 1, dueWeek: 1 } }, upNext: [], team: [] };
  assert.equal(boardFromSummary(card, TODAY).total, 9);
  assert.equal(boardFromSummary(card, '2026-10-30'), null, 'stale');
  assert.equal(boardFromSummary(null, TODAY), null);
});

test('agent counts from the connector state', () => {
  assert.deepEqual(agentCounts(null), { needYou: 0, working: 0 });
  const st = { liveMode: { live: { permissions: [{}], questions: [{}, {}], sessions: { a: { status: 'busy' }, b: { status: 'idle' }, c: {} } } } };
  assert.deepEqual(agentCounts(st), { needYou: 3, working: 1 });
});

test('the panel (Home 4.0.0): Needs you first, no greeting, no capture box, no copy of Tasks\' day', () => {
  const now = new Date(2026, 10, 4, 9);
  const html = render({ now, inbox: [{ app: 'people', appName: 'People', title: '1:1 with <b>Dev</b>', note: '', route: '1on1s/p_a', flag: '' }], upcoming: [], week: [] });
  assert.match(html, /<div class="dash cols"><section class="card inbox">/);
  assert.match(html, /data-open="people" data-path="1on1s\/p_a"/);
  assert.ok(!html.includes('<b>Dev</b>'), 'escaped');
  assert.doesNotMatch(html, /Good morning|Morning,|yourday|Your day|Open Tasks|data-edit-profile|Recent notes|id="capture"/);
  assert.match(render({ now, inbox: [], upcoming: [], week: [] }), /Nothing needs you right now/);
});

test('header: the date and one More menu with Weekly status; a labeled button on Friday afternoons', () => {
  const v = { now: new Date(2026, 10, 4, 9), inbox: [], upcoming: [], week: [] };
  const html = render(v);
  const tools = html.slice(html.indexOf('<div class="htools">'), html.indexOf('</header>'));
  assert.match(tools, /<details class="hmore"/);
  assert.match(tools, /class="mi" role="menuitem" data-status>/);
  assert.doesNotMatch(tools, /class="btn" data-status/);
  const fri = render({ ...v, now: new Date(2026, 10, 6, 14) });
  assert.match(fri.slice(0, fri.indexOf('</header>')), /class="btn" data-status>/);
});

test('Needs you: one list from every app, urgent first (agents come in Builds\' own rows)', async () => {
  const { inboxRows } = await import('../js/view.js');
  const cards = (list) => new Map([['needs', { kind: 'list', rows: list }]]);
  const rows = inboxRows([
    { app: 'builds', name: 'Builds', cards: cards([{ id: 'w1', title: '#7 Export', note: 'Decide who builds it', route: 'item/w1' }, { id: 'w2', title: 'Asking', note: 'An agent is asking', route: 'item/w2', flag: 'urgent' }]) },
    { app: 'people', name: 'People', cards: cards([{ id: 'p1', title: '1:1 with Ana', flag: 'waiting', route: '1on1s' }]) },
    { app: 'notes', name: 'Notes', cards: null }
  ]);
  assert.deepEqual(rows.map(r => [r.appName, r.title, r.flag]), [
    ['Builds', 'Asking', 'urgent'], ['Builds', '#7 Export', ''],
    ['People', '1:1 with Ana', 'waiting']
  ]);
  assert.deepEqual(inboxRows([], {}), []);
});

test('Needs you (Tasks 7.0.0): Tasks\' needs rows, and one row for pull requests when Builds has one too', async () => {
  const { inboxRows } = await import('../js/view.js');
  const cards = (list) => new Map([['needs', { kind: 'list', rows: list }]]);
  const docket = { app: 'tasks', name: 'Tasks', cards: cards([{ id: 'prs', title: '2 PRs blocked on you', note: 'Review in Tasks', route: 'today', flag: 'urgent' }, { id: 'nudges', title: '1 follow-up due', route: 'today', flag: 'waiting' }]) };
  const dispatch = { app: 'builds', name: 'Builds', cards: cards([{ id: 'prs', title: '5 pull requests waiting for your review', note: 'a, b', route: 'reviews' }]) };
  const rows = inboxRows([docket, dispatch], {});
  assert.deepEqual(rows.map(r => [r.appName, r.title, r.note, r.flag]), [
    ['Tasks', '2 PRs blocked on you', '5 pull requests waiting for your review in Builds', 'urgent'],
    ['Tasks', '1 follow-up due', '', 'waiting']]);
  assert.equal(inboxRows([dispatch], {})[0].appName, 'Builds', 'without Tasks\' row, Builds\' stays');
});

test('weekly status: a Markdown draft from every app that logged something', async () => {
  const { weekRows, statusDraft } = await import('../js/view.js');
  const week = weekRows([
    { app: 'tasks', name: 'Tasks', cards: new Map([['done-week', { kind: 'list', title: 'Finished this week', count: 3, rows: [{ id: 't1', title: 'Ship the guide' }, { id: 't2', title: 'Fix login', note: 'Platform' }] }]]) },
    { app: 'builds', name: 'Builds', cards: new Map([['done-week', { kind: 'list', title: 'Decisions this week', rows: [] }]]) }
  ]);
  assert.equal(week.length, 1);
  const md = statusDraft(week, { name: 'Alex', now: new Date('2026-11-06T12:00:00') });
  assert.match(md, /^# Weekly status: Alex, week of /);
  assert.match(md, /## Finished this week\n\n- Ship the guide\n- Fix login \(Platform\)\n- and 1 more\n/);
  assert.match(md, /## Next week/);
  assert.match(statusDraft([], {}), /Nothing logged this week yet/);
});

test('dashboard: Coming up from every app\'s upcoming card, soonest first, two weeks ahead and a week late at most', async () => {
  const { upcomingRows, upcomingCard, dueLabel } = await import('../js/view.js');
  const today = '2026-11-10';
  const card = rows => new Map([['upcoming', { id: 'upcoming', kind: 'list', updatedAt: 1, rows }]]);
  const byApp = [
    { app: 'people', name: 'People', cards: card([{ id: 'a', title: '1:1 with Dev A', due: '2026-11-12', note: '1:1', route: '1on1s/p_a' }, { id: 'old', title: 'Long gone', due: '2026-10-01' }]) },
    { app: 'roadmaps', name: 'Roadmaps', cards: card([{ id: 'm', title: 'Search live', due: '2026-11-10', note: 'Platform' }, { id: 'far', title: 'Next year', due: '2027-03-01' }, { id: 'late', title: 'Slipped', due: '2026-11-07' }, { title: 'No date' }]) },
    { app: 'notes', name: 'Notes', cards: null }
  ];
  const rows = upcomingRows(byApp, today);
  assert.deepEqual(rows.map(r => r.title), ['Slipped', 'Search live', '1:1 with Dev A']);
  assert.equal(dueLabel('2026-11-10', today), 'Today');
  assert.equal(dueLabel('2026-11-11', today), 'Tomorrow');
  assert.equal(dueLabel('2026-11-07', today), '3 days late');
  const html = upcomingCard(rows, today);
  assert.match(html, /Coming up/);
  assert.match(html, /data-open="people" data-path="1on1s\/p_a"/);
  assert.match(html, /class="ud num late"/);
  assert.equal(upcomingCard([], today), '');
});

test('approvalRows: one row when changes wait in Approvals', async () => {
  const { approvalRows } = await import('../js/view.js');
  assert.deepEqual(approvalRows(2), [{ app: 'settings', appName: 'Approvals', id: 'approvals-waiting', title: '2 changes to approve', note: 'Tandem asked to change something outside this computer.', route: 'approvals', flag: '' }]);
  assert.equal(approvalRows(1)[0].title, '1 change to approve');
  assert.deepEqual(approvalRows(0), []);
  assert.deepEqual(approvalRows(undefined), []);
  const html = render({ now: new Date(2026, 10, 19, 9), inbox: [], connectorRows: approvalRows(1), blocking: [], upcoming: [], week: [] });
  assert.match(html, /data-open="settings" data-path="approvals"/);
  assert.match(html, /1 change to approve/);
});

test('the welcome card: what Workshop is, sample data through Settings, the README, and a close button', () => {
  const html = welcomeCard('owner/workshop');
  assert.match(html, /Welcome to Workshop/);
  assert.match(html, /data-welcome-sample/);
  assert.match(html, /data-welcome-close/);
  assert.match(html, /href="https:\/\/github\.com\/owner\/workshop#readme" target="_blank" rel="noopener"/);
  assert.ok(!welcomeCard('a"b').includes('a"b'), 'the repo is escaped');
});

test('AI apps today: only today\'s ai lines, repeats folded with a count, changes counted, See all opens Connected AI', () => {
  const now = new Date(2026, 11, 5, 15, 0);
  const at = h => new Date(2026, 11, 5, h, 0).toISOString();
  const recent = [
    { at: at(14), by: 'ai', client: 'Claude', action: 'task_add', kind: 'write', ok: true, summary: 'Added the task "Book the offsite"' },
    { at: at(13), by: 'ai', client: 'Claude', action: 'brief', kind: 'read', ok: true, summary: 'Read what needs you today' },
    { at: at(9), by: 'ai', client: 'Claude', action: 'brief', kind: 'read', ok: true, summary: 'Read what needs you today' },
    { at: at(8), by: 'agent', connector: 'cloudflare', action: 'x', ok: true },
    { at: new Date(2026, 11, 4, 9).toISOString(), by: 'ai', client: 'Claude', action: 'brief', kind: 'read', ok: true, summary: 'Yesterday' }
  ];
  const rows = aiRows(recent, now);
  assert.deepEqual(rows.map(r => [r.summary, r.count, r.write]), [['Added the task "Book the offsite"', 1, true], ['Read what needs you today', 2, false]]);
  const html = aiCard(rows);
  assert.match(html, /AI apps today/);
  assert.match(html, /data-open="settings" data-path="ai">1 change · See all/);
  assert.match(html, /<b>Claude<\/b> read what needs you today <span class="soft">×2<\/span>/);
  assert.equal(aiCard([]), '', 'nothing today: no card');
  assert.equal(aiRows(null, now).length, 0);
});

test('the welcome card says Workshop is the record Claude reads', () => {
  assert.match(welcomeCard('o/r'), /Claude does the talking; Workshop remembers/);
});
