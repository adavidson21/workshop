// Settings, Connected AI (js/ai-page.js, docs/manager-mcp.md): the apps, the switches and what AI apps did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appsHtml, areasHtml, recentHtml, AREA_INFO } from '../js/ai-page.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const APPS = {
  claudeDesktop: { installed: true, connected: false, file: '/h/Claude/claude_desktop_config.json' },
  claudeCode: { commands: ['/plugin marketplace add owner/workshop', '/plugin install workshop@workshop'] },
  opencode: { installed: true, dir: '/h/.config/opencode/skills', skills: [], missing: ['standup'] }
};

test('apps: Connect buttons for Claude desktop and opencode, the Claude Code commands to copy; none from a hosted page', () => {
  const html = appsHtml(APPS, esc);
  assert.match(html, /data-ai-connect="claude-desktop">Connect</);
  assert.match(html, /data-ai-connect="opencode">Connect</);
  assert.match(html, /\/plugin marketplace add owner\/workshop\n\/plugin install workshop@workshop/);
  assert.match(html, /Not connected/);
  const on = appsHtml({ ...APPS, claudeDesktop: { ...APPS.claudeDesktop, connected: true }, opencode: { ...APPS.opencode, skills: ['standup'], missing: [] } }, esc);
  assert.match(on, /data-on="yes">Connected/);
  assert.match(on, />Connect again</);
  assert.ok(!appsHtml(APPS, esc, { local: false }).includes('data-ai-connect'), 'hosted: no buttons that would fail');
  assert.match(appsHtml({ ...APPS, claudeDesktop: { installed: false } }, esc), /Not installed/);
  assert.match(appsHtml({ ...APPS, claudeDesktop: { installed: true, problem: 'x is not valid JSON.' } }, esc), /Needs a fix[\s\S]*not valid JSON/);
});

test('areas: one switch per area, People off, disabled from a hosted page', () => {
  const areas = { tasks: true, notes: true, roadmaps: true, knowledge: true, people: false, writes: true };
  const html = areasHtml(areas, esc);
  assert.equal((html.match(/data-ai-area=/g) || []).length, AREA_INFO.length);
  assert.match(html, /data-ai-area="people" aria-label="People for AI apps">/);
  assert.match(html, /data-ai-area="tasks" aria-label="Tasks for AI apps" checked>/);
  assert.match(html, /Concerns never leave People/);
  const hosted = areasHtml(areas, esc, { local: false });
  assert.match(hosted, /disabled/);
  assert.match(hosted, /from Workshop on this computer/);
});

test('lately: the app, the line, changes tagged, failures said; an empty state that says where it shows', () => {
  assert.match(recentHtml([], esc), /Nothing yet/);
  const html = recentHtml([
    { at: new Date().toISOString(), by: 'ai', client: 'Claude', action: 'task_add', kind: 'write', ok: true, summary: 'Added the task "<b>x</b>"' },
    { at: new Date().toISOString(), by: 'ai', client: 'opencode', action: 'person', kind: 'read', ok: false, error: 'People is off', summary: "Read Sam's 1:1 prep" }
  ], esc);
  assert.match(html, /<b>Claude<\/b> Added the task &quot;&lt;b&gt;x&lt;\/b&gt;&quot; <span class="ai-tag">change<\/span>/);
  assert.match(html, /class="warn"[\s\S]*People is off/);
});
