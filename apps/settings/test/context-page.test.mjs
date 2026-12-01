// Settings, Knowledge, opencode context (js/context-page.js): the pure row builders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STARTER, contextRows, repoRows, summary } from '../js/context-page.js';

const LIST = {
  layers: [
    { id: 'personal', label: 'Your preferences', path: '/h/.config/eng-agents/personal/AGENTS.md', exists: true, rules: 2 },
    { id: 'company', label: 'Company rules', path: '/h/.config/eng-agents/overlay/AGENTS.md', exists: false, rules: 0 },
    { id: 'memory', label: 'Rules for every repo (/memory -global)', path: '/h/.config/eng-agents/memory.md', exists: true, rules: 0 }
  ],
  tandem: true, workspace: '/h/work', map: '/h/work/AGENTS.md',
  repos: [{ folder: 'web', guide: null, remembered: 0 }, { folder: 'api', guide: 'AGENTS.md', remembered: 3 }]
};

test('contextRows adds what each file is for', () => {
  const rows = contextRows(LIST);
  assert.deepEqual(rows.map(r => r.id), ['personal', 'company', 'memory']);
  assert.match(rows[1].why, /Work computer only/);
  assert.deepEqual(contextRows(null), []);
});

test('repoRows sorts and offers Draft guide for a repo with none', () => {
  assert.deepEqual(repoRows(LIST).map(r => [r.folder, r.action]), [['api', 'edit'], ['web', 'draft']]);
});

test('summary', () => {
  assert.equal(summary({ exists: false }), 'Not created yet');
  assert.equal(summary({ exists: true, rules: 1 }), '1 rule');
  assert.equal(summary({ exists: true, rules: 0 }), 'No rules yet');
});

test('starters never hold a key, and a guide starter names the repo', () => {
  assert.ok(!/key\s*[:=]/i.test(STARTER.company));
  assert.match(STARTER.guide.replace('<repo>', 'api'), /^# api/);
});
