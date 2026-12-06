// Workshop for Claude (docs/manager-mcp.md): the manager tools over a data folder, the access switches, and the
// stdio server as Claude desktop and Claude Code talk to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { allowedTools, readAccess, writeAccess, runTool, runLogged, callSummary, clientLabel, openFollowUps, AREAS } from '../lib/manager-tools.mjs';
import { Activity } from '../lib/activity.mjs';
import { aiAppsStatus } from '../lib/ai-apps.mjs';
import { serveStdio } from '../lib/mcp-stdio.mjs';
import { openData, addToClaudeDesktop, copySkillsTo, claudeDesktopConfig } from '../../workshop.mjs';

const NOW = new Date(2026, 11, 3, 10, 0, 0); // Thursday 2026-12-03, local
const TODAY = '2026-12-03';
const env = (schema, version, items, meta) => ({ schema, version, rev: 1, updatedAt: '2026-12-01T00:00:00.000Z', items, ...(meta ? { meta } : {}) });
const write = (dd, rel, value) => { const f = path.join(dd, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof value === 'string' ? value : JSON.stringify(value)); };

function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-mgr-'));
  const dd = path.join(home, 'data');
  write(dd, 'settings/people.json', env('settings.people', 2, [
    { id: 'p_me', kind: 'person', updatedAt: 1, name: 'Alex Manager', handle: 'alex', relation: 'self' },
    { id: 'p_sam', kind: 'person', updatedAt: 1, name: 'Sam Rivera', handle: 'sam', relation: 'report', role: 'Senior Engineer', owns: ['Billing'] },
    { id: 'p_pri', kind: 'person', updatedAt: 1, name: 'Priya Shah', handle: 'priya', relation: 'report', role: 'Engineer' },
    { id: 'p_old', kind: 'person', updatedAt: 1, name: 'Gone Person', handle: 'gone', relation: 'report', archived: true }
  ]));
  write(dd, 'tasks/tasks.json', env('tasks.tasks', 4, [
    { id: 't_1', updatedAt: 1, title: 'Finish the capacity plan', listId: 'l_main', value: 4, effort: 'L', done: false, rank: 1, focusOn: TODAY, due: '2026-12-01' },
    { id: 't_2', updatedAt: 1, title: 'Security review of export API', listId: 'l_main', value: 3, done: false, rank: 2, who: ['p_sam'], waiting: true, nudgeOn: '2026-12-02', due: '2026-12-05' },
    { id: 't_3', updatedAt: 1, title: 'Write incident review', listId: 'l_main', value: 3, done: true, doneAt: '2026-12-01', rank: 3 },
    { id: 't_4', updatedAt: 1, title: 'Dropped idea', listId: 'l_main', done: true, wontDo: true, doneAt: '2026-12-02', rank: 4 }
  ]));
  write(dd, 'people/entries.json', env('people.entries', 1, [
    { id: 'r_1', updatedAt: 1, date: '2026-11-28', about: 'p_sam', kind: 'win', text: 'Led the webhook redesign.' },
    { id: 'r_2', updatedAt: 1, date: '2026-11-29', about: 'p_sam', kind: 'concern', text: 'PRIVATE CONCERN' },
    { id: 'r_3', updatedAt: 1, date: '2026-10-01', about: 'p_sam', kind: 'growth', text: 'Old growth line.' }
  ]));
  write(dd, 'people/oneonones/people.json', env('people.oneonones/people', 1, [{ id: 'sam', updatedAt: 1, personId: 'p_sam', name: 'Sam Rivera', cadenceDays: 7 }]));
  write(dd, 'people/oneonones/notes/sam/2026-11-20.md', '# 1:1\n- [ ] old item\n');
  write(dd, 'people/oneonones/notes/sam/2026-11-26.md', '# 1:1 with Sam\n\n- [ ] Send promo packet feedback\n- [x] Book the offsite\n');
  write(dd, 'people/goals/p-sam/2026-q4.md', '# Sam, Q4 2026\n\n## Ship billing v2\n\n- Migrate accounts: 40% [at risk]\n');
  write(dd, 'roadmaps/index.json', env('roadmaps.index', 1, [{ id: 'm1', updatedAt: 1, title: 'Platform 2027' }]));
  write(dd, 'roadmaps/maps/m1.json', env('roadmaps.maps/m1', 1, [
    { id: 'l1', updatedAt: 1, kind: 'lane', title: 'Reliability', order: 0 },
    { id: 'i1', updatedAt: 1, kind: 'item', lane: 'l1', order: 0, title: 'Faster deploys', start: '2026-12-01', end: '2026-12-20', size: null, milestone: false, status: 'at-risk', color: null, notes: '', dependsOn: [], afterMissing: false, who: ['p_pri'] }
  ], { updatedAt: 1, goals: [{ date: '2027-03-31', text: 'Deploys under 15 min' }] }));
  write(dd, 'notes/products/billing.md', '# Billing\n\nRetries happen in the webhook worker.\n');
  write(dd, 'notes/team/handbook.md', '# Team handbook\n\nSprints are two weeks.\n');
  write(dd, 'notes/inbox/ideas.md', '# Ideas\n\nA quiet hour for focus.\n');
  write(dd, 'settings/products.json', env('settings.products', 1, [{ id: 'p_billing', updatedAt: 1, name: 'Billing', slug: 'billing', repos: ['billing-api'] }]));
  write(dd, 'settings/glossary.json', env('settings.glossary', 1, [{ id: 'g_charge', updatedAt: 1, term: 'Charge', code: 'Payment', productId: 'p_billing' }, { id: 'g_pr', updatedAt: 1, term: 'PR', code: 'pull request' }]));
  const { store, files } = openData(dd);
  return { home, dd, deps: { store, files, home, now: () => NOW } };
}
const run = (f, name, args, access = readAccess(f.home)) => runTool(name, args, { ...f.deps, access });
const done = f => fs.rmSync(f.home, { recursive: true, force: true });

test('access: People and writes switch; People is off until turned on', async () => {
  const f = fixture();
  try {
    assert.equal(readAccess(f.home).people, false);
    assert.deepEqual(readAccess(f.home), { ...AREAS });
    assert.ok(!allowedTools(readAccess(f.home)).some(t => t.area === 'people'));
    await assert.rejects(run(f, 'person', { person: 'sam' }), /People .* is off for Claude.*workshop mcp access people on/);
    await writeAccess(f.home, 'people', true);
    assert.ok(allowedTools(readAccess(f.home)).some(t => t.name === 'person'));
    await writeAccess(f.home, 'writes', false);
    assert.ok(!allowedTools(readAccess(f.home)).some(t => t.write));
    await assert.rejects(run(f, 'task_add', { title: 'x' }), /Changes are off/);
    await assert.rejects(writeAccess(f.home, 'nope', true), /no area "nope"/);
  } finally { done(f); }
});

test('brief: today, overdue, due this week, follow-ups due, done this week, and 1:1s due when People is on', async () => {
  const f = fixture();
  try {
    let b = await run(f, 'brief', {});
    assert.equal(b.today, TODAY);
    assert.deepEqual(b.todaysPicks.map(t => t.id), ['t_1']);
    assert.deepEqual(b.overdue.map(t => t.id), ['t_1']);
    assert.deepEqual(b.dueThisWeek.map(t => t.id), ['t_2']);
    assert.deepEqual(b.followUpsDue.map(t => t.who), [['Sam Rivera']]);
    assert.deepEqual(b.doneThisWeek, ['Write incident review'], 'wont-do is not done');
    assert.match(b.oneOnOnesDue, /People is off/);
    await writeAccess(f.home, 'people', true);
    b = await run(f, 'brief', {});
    assert.deepEqual(b.oneOnOnesDue, [{ person: 'Sam Rivera', last: '2026-11-26', due: '2026-12-03' }]);
  } finally { done(f); }
});

test('tasks_list: views, person (by handle or first name) and text', async () => {
  const f = fixture();
  try {
    assert.deepEqual((await run(f, 'tasks_list', {})).tasks.map(t => t.id), ['t_1', 't_2']);
    assert.deepEqual((await run(f, 'tasks_list', { view: 'waiting' })).tasks.map(t => t.id), ['t_2']);
    assert.deepEqual((await run(f, 'tasks_list', { view: 'done', since: '2026-11-30' })).tasks.map(t => t.id), ['t_3']);
    assert.deepEqual((await run(f, 'tasks_list', { person: '@sam' })).tasks.map(t => t.id), ['t_2']);
    assert.deepEqual((await run(f, 'tasks_list', { person: 'priya' })).tasks, []);
    assert.deepEqual((await run(f, 'tasks_list', { query: 'capacity' })).tasks.map(t => t.id), ['t_1']);
    await assert.rejects(run(f, 'tasks_list', { person: 'nobody' }), /No one in the directory/);
  } finally { done(f); }
});

test('person and one_on_one_notes: follow-ups from the last note, receipts since then, never concerns', async () => {
  const f = fixture();
  try {
    await writeAccess(f.home, 'people', true);
    const p = await run(f, 'person', { person: 'Sam' });
    assert.equal(p.person.name, 'Sam Rivera');
    assert.deepEqual(p.oneOnOnes, { cadenceDays: 7, last: '2026-11-26', count: 2, openFollowUps: ['Send promo packet feedback'] });
    assert.deepEqual(p.receipts.map(r => r.text), ['Led the webhook redesign.']);
    assert.ok(!JSON.stringify(p).includes('PRIVATE CONCERN'));
    assert.deepEqual(p.openTasksWithThem.map(t => t.id), ['t_2']);
    assert.match(p.goals.markdown, /at risk/);
    const n = await run(f, 'one_on_one_notes', { person: 'sam', count: 2 });
    assert.deepEqual(n.notes.map(x => x.date), ['2026-11-26', '2026-11-20']);
    assert.deepEqual(openFollowUps('- [ ] a\n  * [ ] b\n- [x] c\n'), ['a', 'b']);
  } finally { done(f); }
});

test('people_list, roadmaps, notes and knowledge', async () => {
  const f = fixture();
  try {
    assert.deepEqual((await run(f, 'people_list', { relation: 'report' })).people.map(p => p.name), ['Sam Rivera', 'Priya Shah']);
    assert.deepEqual((await run(f, 'roadmaps_list', {})).roadmaps, [{ id: 'm1', title: 'Platform 2027', items: 1 }]);
    const m = await run(f, 'roadmap', { roadmap: 'platform' });
    assert.equal(m.goals[0].text, 'Deploys under 15 min');
    assert.deepEqual(m.lanes[0].items[0], { title: 'Faster deploys', start: '2026-12-01', end: '2026-12-20', status: 'at-risk', owners: ['Priya Shah'] });
    const s = await run(f, 'notes_search', { query: 'webhook' });
    assert.deepEqual(s.notes.map(x => [x.path, x.title]), [['products/billing.md', 'Billing']]);
    assert.equal((await run(f, 'note_read', { path: 'inbox/ideas.md' })).title, 'Ideas');
    await assert.rejects(run(f, 'note_read', { path: '../people/entries.json' }), /lowercase/);
    const k = await run(f, 'knowledge', {});
    assert.deepEqual(k.products.map(p => p.name), ['Billing']);
    const b = await run(f, 'knowledge', { product: 'billing' });
    assert.deepEqual(b.glossary.map(g => g.term), ['Charge', 'PR']);
    assert.deepEqual(b.owners.map(o => o.name), ['Sam Rivera']);
    assert.match(b.note, /webhook worker/);
    assert.match(b.handbook, /two weeks/);
  } finally { done(f); }
});

test('writes: task_add, task_done, note_append, receipt_log keep the data format (rev, stamps, other items)', async () => {
  const f = fixture();
  try {
    const a = await run(f, 'task_add', { title: 'Follow up on hiring plan', waitingOn: 'priya', due: '2026-12-10', today: true });
    const tasks = JSON.parse(fs.readFileSync(path.join(f.dd, 'tasks/tasks.json'), 'utf8'));
    assert.equal(tasks.rev, 2);
    assert.equal(tasks.items.length, 5);
    const t = tasks.items.find(x => x.id === a.added.id);
    assert.deepEqual([t.title, t.who, t.waiting, t.due, t.focusOn, t.rank, t.listId, t.done], ['Follow up on hiring plan', ['p_pri'], true, '2026-12-10', TODAY, 5, 'l_main', false]);
    assert.equal(t.updatedAt, NOW.getTime());
    await run(f, 'task_done', { id: 't_1' });
    const after = JSON.parse(fs.readFileSync(path.join(f.dd, 'tasks/tasks.json'), 'utf8'));
    assert.deepEqual([after.rev, after.items.find(x => x.id === 't_1').doneAt], [3, TODAY]);
    await assert.rejects(run(f, 'task_done', { id: 't_nope' }), /no task t_nope/);

    assert.deepEqual(await run(f, 'note_append', { path: 'today', text: '- Talked to Sam' }), { appended: `daily/${TODAY}.md`, created: true });
    await run(f, 'note_append', { path: 'today', text: '- And Priya' });
    assert.equal(fs.readFileSync(path.join(f.dd, `notes/daily/${TODAY}.md`), 'utf8'), `# ${TODAY}\n\n- Talked to Sam\n\n- And Priya\n`);
    await assert.rejects(run(f, 'note_append', { path: 'templates/daily.md', text: 'x' }), /does not write templates/);

    await assert.rejects(run(f, 'receipt_log', { about: 'sam', kind: 'win', text: 'x' }), /People .* is off/);
    await writeAccess(f.home, 'people', true);
    const r = await run(f, 'receipt_log', { about: 'sam', kind: 'win', text: 'Closed the export review.' });
    assert.equal(r.logged.about, 'Sam Rivera');
    const me = await run(f, 'receipt_log', { about: 'Alex Manager', kind: 'note', text: 'Learned a thing.' });
    assert.equal(me.logged.about, 'me');
    await assert.rejects(run(f, 'receipt_log', { about: 'sam', kind: 'concern', text: 'x' }), /kind is/);
    const entries = JSON.parse(fs.readFileSync(path.join(f.dd, 'people/entries.json'), 'utf8'));
    assert.equal(entries.items.length, 5);
  } finally { done(f); }
});

test('a write that meets a conflict reads again and keeps the other change', async () => {
  const f = fixture();
  try {
    let first = true;
    const store = {
      get: (a, c) => f.deps.store.get(a, c),
      put: async (a, c, body) => {
        if (first) { first = false; const cur = await f.deps.store.get(a, c); await f.deps.store.put(a, c, { ...cur, items: [...cur.items, { id: 't_other', updatedAt: 5, title: 'From another window' }] }); }
        return f.deps.store.put(a, c, body);
      }
    };
    await runTool('task_add', { title: 'Mine' }, { ...f.deps, store, access: readAccess(f.home) });
    const titles = JSON.parse(fs.readFileSync(path.join(f.dd, 'tasks/tasks.json'), 'utf8')).items.map(t => t.title);
    assert.ok(titles.includes('From another window') && titles.includes('Mine'));
  } finally { done(f); }
});

test('stdio: initialize, tools/list and tools/call, one JSON message per line', async () => {
  const f = fixture();
  try {
    const input = new PassThrough(), output = new PassThrough();
    let out = '';
    output.on('data', d => { out += d; });
    const served = serveStdio({ ...f.deps, version: '9.9.9' }, { input, output, errors: new PassThrough() });
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'tasks_list', arguments: { view: 'today' } } })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'person', arguments: { person: 'sam' } } })}\n`);
    input.write('not json\n');
    input.end();
    await served;
    const msgs = out.trim().split('\n').map(l => JSON.parse(l));
    assert.deepEqual(msgs.map(m => m.id), [1, 2, 3, 4, null]);
    assert.equal(msgs[0].result.serverInfo.name, 'workshop');
    assert.equal(msgs[0].result.protocolVersion, '2025-06-18');
    const names = msgs[1].result.tools.map(t => t.name);
    assert.ok(names.includes('brief') && !names.includes('person'));
    assert.equal(msgs[1].result.tools.find(t => t.name === 'task_add').annotations.readOnlyHint, false);
    assert.deepEqual(JSON.parse(msgs[2].result.content[0].text).tasks.map(t => t.id), ['t_1']);
    assert.equal(msgs[3].result.isError, true);
    assert.equal(msgs[4].error.code, -32700);
  } finally { done(f); }
});

test('setup: Claude desktop config keeps other servers; skills copy to opencode', async () => {
  const f = fixture();
  try {
    const file = path.join(f.home, 'Claude', 'claude_desktop_config.json');
    write(f.home, 'Claude/claude_desktop_config.json', { mcpServers: { other: { command: 'x' } }, theme: 'dark' });
    await addToClaudeDesktop(file, { command: '/usr/bin/node', args: ['/w/workshop.mjs', 'mcp', 'serve'] });
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(cfg.mcpServers), ['other', 'workshop']);
    assert.equal(cfg.theme, 'dark');
    fs.writeFileSync(file, '{bad');
    await assert.rejects(addToClaudeDesktop(file, {}), /not valid JSON/);
    assert.match(claudeDesktopConfig({ HOME: '/h' }, 'darwin'), /Library\/Application Support\/Claude\/claude_desktop_config\.json$/);
    assert.equal(claudeDesktopConfig({ USERPROFILE: 'C:\\Users\\a', APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'win32'), 'C:\\Users\\a\\AppData\\Roaming\\Claude\\claude_desktop_config.json');

    const skills = copySkillsTo(path.join(f.home, 'oc-skills'));
    assert.deepEqual(skills.map(s => path.basename(s)).sort(), ['workshop-one-on-one-prep', 'workshop-ship-check', 'workshop-standup', 'workshop-weekly-status']);
    assert.match(fs.readFileSync(path.join(skills[0], 'SKILL.md'), 'utf8'), /^name: workshop-/m);

  } finally { done(f); }
});

test('activity: every tool call is logged by ai with the app\'s name and one plain line, never the arguments', async () => {
  const f = fixture();
  try {
    const lines = [];
    const activity = { record: e => lines.push(e) };
    const deps = { ...f.deps, activity, client: 'Claude', access: { ...readAccess(f.home), people: true } };
    await runLogged('person', { person: 'sam' }, deps);
    await runLogged('task_add', { title: 'Book the offsite', notes: 'secret notes' }, deps);
    await assert.rejects(runLogged('person', { person: 'nobody' }, deps));
    assert.deepEqual(lines.map(l => [l.by, l.client, l.connector, l.action, l.kind, l.ok]), [
      ['ai', 'Claude', 'workshop', 'person', 'read', true], ['ai', 'Claude', 'workshop', 'task_add', 'write', true], ['ai', 'Claude', 'workshop', 'person', 'read', false]]);
    assert.equal(lines[0].summary, "Read Sam Rivera's 1:1 prep");
    assert.equal(lines[1].summary, 'Added the task "Book the offsite"');
    assert.ok(!JSON.stringify(lines).includes('secret notes'), 'arguments stay out of the log');
    assert.match(lines[2].error, /No one/);
    const tasks = JSON.parse(fs.readFileSync(path.join(f.dd, 'tasks', 'tasks.json'), 'utf8')).items;
    assert.equal(tasks.find(t => t.title === 'Book the offsite').from.app, 'claude');
    await runLogged('task_add', { title: 'From opencode' }, { ...deps, client: 'opencode' });
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.dd, 'tasks', 'tasks.json'), 'utf8')).items.find(t => t.title === 'From opencode').from.app, 'opencode');
    assert.equal(callSummary('tasks_list', { view: 'done' }), 'Read your finished tasks');
    assert.equal(callSummary('note_append', { path: 'today' }, { appended: 'daily/2026-12-03.md', created: true }), 'Started daily/2026-12-03.md');
    assert.equal(clientLabel('claude-ai'), 'Claude');
    assert.equal(clientLabel('claude-code'), 'Claude Code');
    assert.equal(clientLabel(''), 'An AI app');
  } finally { done(f); }
});

test('stdio names the client from initialize and writes the activity log in the data folder', async () => {
  const f = fixture();
  try {
    const input = new PassThrough(), output = new PassThrough();
    output.on('data', () => {});
    const activity = new Activity({ dataDir: f.dd });
    const served = serveStdio({ ...f.deps, version: '9.9.9', activity }, { input, output, errors: new PassThrough() });
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } } })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'brief', arguments: {} } })}\n`);
    input.end();
    await served;
    const got = activity.recent({ by: 'ai' });
    assert.equal(got.length, 1);
    assert.equal(got[0].client, 'Claude Code');
    assert.equal(got[0].summary, 'Read what needs you today');
  } finally { done(f); }
});

test('Connected AI status: Claude desktop connected or not, opencode skills copied or missing', async () => {
  const f = fixture();
  try {
    const desktopFile = path.join(f.home, 'Claude', 'claude_desktop_config.json');
    const skillsDir = path.join(f.home, 'opencode', 'skills');
    let st = aiAppsStatus({ desktopFile, skillsDir });
    assert.deepEqual([st.claudeDesktop.installed, st.claudeDesktop.connected, st.opencode.installed], [false, false, false]);
    fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
    fs.mkdirSync(skillsDir, { recursive: true });
    st = aiAppsStatus({ desktopFile, skillsDir });
    assert.deepEqual([st.claudeDesktop.installed, st.claudeDesktop.connected, st.opencode.skills.length], [true, false, 0]);
    assert.equal(st.opencode.missing.length, 4);
    await addToClaudeDesktop(desktopFile, { command: 'node', args: [] });
    copySkillsTo(skillsDir);
    st = aiAppsStatus({ desktopFile, skillsDir });
    assert.equal(st.claudeDesktop.connected, true);
    assert.deepEqual(st.opencode.missing, []);
    assert.match(st.claudeCode.commands[0], /^\/plugin marketplace add /);
    fs.writeFileSync(desktopFile, '{bad');
    assert.match(aiAppsStatus({ desktopFile, skillsDir }).claudeDesktop.problem, /not valid JSON/);
  } finally { done(f); }
});
