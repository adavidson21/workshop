// The Claude plugin (docs/manager-mcp.md): the marketplace and plugin manifests, the skills, and how the plugin's
// MCP launcher finds Workshop on a computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findWorkshop } from '../../plugin/server/find-workshop.mjs';

test('the plugin and marketplace manifests point at each other and every skill has a name and description', () => {
  const root = path.resolve(import.meta.dirname, '..', '..');
  const market = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.equal(market.plugins[0].source, './plugin');
  const plugin = JSON.parse(fs.readFileSync(path.join(root, 'plugin', '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(plugin.name, market.plugins[0].name);
  const mcp = JSON.parse(fs.readFileSync(path.join(root, 'plugin', '.mcp.json'), 'utf8'));
  assert.deepEqual(mcp.mcpServers.workshop.args, ['${CLAUDE_PLUGIN_ROOT}/server/workshop-mcp.mjs']);
  for (const name of fs.readdirSync(path.join(root, 'plugin', 'skills'))) {
    const text = fs.readFileSync(path.join(root, 'plugin', 'skills', name, 'SKILL.md'), 'utf8');
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .{40,}\\n---\\n`), name);
    assert.ok(!text.includes(String.fromCharCode(0x2014)), `${name} has no em dash`);
  }
});

test('the launcher finds Workshop from the installed workshop command, or WORKSHOP_REPO', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-plugin-'));
  try {
    const repo = path.join(home, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'workshop.mjs'), '');
    fs.mkdirSync(path.join(home, '.workshop', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(home, '.workshop', 'bin', 'workshop'), `#!/bin/sh\nexec "/usr/bin/node" "${repo}/workshop.mjs" "$@"\n`);
    assert.equal(findWorkshop({ WORKSHOP_HOME: path.join(home, '.workshop') }), `${repo}/workshop.mjs`);
    assert.equal(findWorkshop({ WORKSHOP_HOME: path.join(home, 'none') }), null);
    assert.equal(findWorkshop({ WORKSHOP_REPO: repo }), path.join(repo, 'workshop.mjs'));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
