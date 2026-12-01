// The guide to opencode on your repos (shared/opencode-guide.js): install commands per computer, paths per OS,
// copy boxes, and the rule that keys are only ever environment variables.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY_PROVIDER, guideHtml, guideSteps, installCommand, paths, platformOf, whereThingsGo } from '../opencode-guide.js';

const SITE = 'https://workshop.example.org';

test('installCommand: personal and work mode, Windows and Mac', () => {
  assert.equal(installCommand({ platform: 'win', site: SITE }), `irm ${SITE}/install.ps1 | iex`);
  assert.equal(installCommand({ platform: 'mac', site: SITE }), `curl -fsSL ${SITE}/install.sh | bash`);
  assert.equal(installCommand({ platform: 'linux', site: SITE }), `curl -fsSL ${SITE}/install.sh | bash`);
  // Work mode leaves coding agents out unless asked, so the command asks for them.
  assert.equal(installCommand({ platform: 'win', workMode: true, site: SITE }), `$env:WORKSHOP_DISPATCH='1'; irm ${SITE}/install-work.ps1 | iex`);
  assert.equal(installCommand({ platform: 'mac', workMode: true, site: SITE }), `curl -fsSL ${SITE}/install-work.sh | WORKSHOP_DISPATCH=1 bash`);
});

test('paths: Windows backslashes, Mac slashes', () => {
  assert.equal(paths('win').personal, '~\\.config\\eng-agents\\personal\\AGENTS.md');
  assert.equal(paths('mac').personal, '~/.config/eng-agents/personal/AGENTS.md');
  assert.equal(paths('mac').map, '~/work/AGENTS.md');
});

test('the steps, in order', () => {
  assert.deepEqual(guideSteps({ platform: 'mac' }).map(s => s.id), ['install', 'model', 'repos', 'onboard', 'map', 'memory', 'personal', 'company']);
});

test('guideHtml: every command is a copy box, and copies line up with their buttons', () => {
  const { html, copies } = guideHtml({ platform: 'mac', site: SITE, status: { ready: false, why: 'opencode is not installed.' } });
  assert.ok(copies.includes(`curl -fsSL ${SITE}/install.sh | bash`));
  assert.ok(copies.includes('opencode auth login'));
  assert.ok(copies.includes('/onboard-repo <repo>'));
  assert.ok(copies.includes('/memory -global <rule>'));
  for (let i = 0; i < copies.length; i++) assert.ok(html.includes(`data-guide-copy="${i}"`), `button ${i}`);
  assert.match(html, /opencode is not installed\. Start with step 1\./);
  assert.match(html, /data-guide-open="settings" data-guide-path="repo-map"/);
});

test('guideHtml: ready says so; Windows saves a company key with workshop pat', () => {
  const { html, copies } = guideHtml({ platform: 'win', site: SITE, status: { ready: true } });
  assert.match(html, /opencode is connected/);
  assert.ok(copies.includes('workshop pat COMPANY_AI_KEY'));
  assert.ok(copies.includes('workshop restart --opencode'));
});

test('keys only come from environment variables', () => {
  assert.match(COMPANY_PROVIDER, /"apiKey": "\{env:COMPANY_AI_KEY\}"/);
  assert.doesNotThrow(() => JSON.parse(COMPANY_PROVIDER));
  assert.ok(whereThingsGo('mac').some(([what, where]) => what === 'Keys' && /\{env:NAME\}/.test(where)));
});

test('no em dashes in the guide', () => {
  for (const platform of ['win', 'mac']) for (const workMode of [false, true]) {
    assert.ok(!guideHtml({ platform, workMode, status: {} }).html.includes('—'));
  }
});

test('platformOf', () => {
  assert.equal(platformOf({ platform: 'Win32' }), 'win');
  assert.equal(platformOf({ userAgentData: { platform: 'macOS' } }), 'mac');
  assert.equal(platformOf({ platform: 'Linux x86_64' }), 'linux');
});
