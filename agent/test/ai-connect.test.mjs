// Connected AI (docs/agent-api.md, Connected AI): GET /api/ai, the area switches and the connect buttons, from this
// computer only; and the manager tools' activity lines (by: ai) that it lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createAgent } from '../server.mjs';
import { readAccess, ACCESS_FILE } from '../lib/manager-tools.mjs';
import { tempHome, rmHome, get, put, post, dataDirOf } from './helpers.mjs';

function setup() {
  const home = tempHome();
  const desktopFile = path.join(path.dirname(home), 'Claude', 'claude_desktop_config.json');
  const skillsDir = path.join(path.dirname(home), 'opencode', 'skills');
  fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
  fs.mkdirSync(path.dirname(skillsDir), { recursive: true });
  return { home, desktopFile, skillsDir };
}

test('GET /api/ai: the switches, each app and what AI apps did; PUT and connect change them', async () => {
  const { home, desktopFile, skillsDir } = setup();
  const agent = await createAgent({ home, port: 0, dataDir: dataDirOf(home), aiApps: { desktopFile, skillsDir } });
  try {
    let r = await get(agent, '/api/ai');
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.areas.people, false, 'People is off until turned on');
    assert.equal(r.json.apps.claudeDesktop.installed, true);
    assert.equal(r.json.apps.claudeDesktop.connected, false);
    assert.deepEqual(r.json.recent, []);

    r = await put(agent, '/api/ai/access/people', { on: true });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.areas.people, true);
    assert.equal(readAccess(home).people, true, 'saved where `workshop mcp access` keeps it');
    assert.equal((await put(agent, '/api/ai/access/nope', { on: true })).status, 404);
    assert.equal((await put(agent, '/api/ai/access/people', { on: 'yes' })).status, 400);

    r = await post(agent, '/api/ai/connect/claude-desktop', {});
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.apps.claudeDesktop.connected, true);
    assert.match(r.json.message, /reopen Claude desktop/);
    const cfg = JSON.parse(fs.readFileSync(desktopFile, 'utf8'));
    assert.deepEqual(cfg.mcpServers.workshop.args.slice(-2), ['mcp', 'serve']);

    r = await post(agent, '/api/ai/connect/opencode', {});
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.apps.opencode.missing, []);
    assert.equal((await post(agent, '/api/ai/connect/nope', {})).status, 404);

    // A manager tool used through /api/mcp (opencode) shows in recent.
    const mcp = await fetch(`${agent.url}/api/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workshop-Agent-Token': fs.readFileSync(path.join(home, 'agent-token'), 'utf8').trim() },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'workshop__brief', arguments: {} } }) });
    assert.equal(mcp.status, 200);
    r = await get(agent, '/api/ai');
    assert.equal(r.json.recent.length, 1);
    assert.deepEqual([r.json.recent[0].by, r.json.recent[0].client, r.json.recent[0].summary], ['ai', 'opencode', 'Read what needs you today']);
    const act = await get(agent, '/api/activity?by=ai');
    assert.equal(act.json.entries.length, 1, 'the same line is in the activity log');
  } finally { await agent.stop(); rmHome(home); }
});

test('a paired site can read Connected AI but not change it', async () => {
  const { home, desktopFile, skillsDir } = setup();
  const site = 'https://workshop.example.org';
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configVersion: 1, allowedOrigins: [site], features: { hostedMode: true } }));
  const agent = await createAgent({ home, port: 0, dataDir: dataDirOf(home), aiApps: { desktopFile, skillsDir } });
  try {
    assert.equal((await get(agent, '/api/ai', { origin: site })).status, 200);
    const w = await put(agent, '/api/ai/access/people', { on: true }, { origin: site });
    assert.equal(w.status, 403);
    assert.equal(w.json.code, 'local_only');
    assert.equal((await post(agent, '/api/ai/connect/claude-desktop', {}, { origin: site })).status, 403);
    assert.equal(fs.existsSync(path.join(home, ACCESS_FILE)), false, 'nothing was saved');
    assert.equal(fs.existsSync(desktopFile), false);
  } finally { await agent.stop(); rmHome(home); }
});
