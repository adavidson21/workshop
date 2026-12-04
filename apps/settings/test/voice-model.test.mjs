// Tests for js/voice-model.js (Settings, Writing). Synthetic text only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../js/voice-model.js';

test('defaults round-trip through an envelope; a bad file falls back', () => {
  const env = V.toEnvelope(null, V.defaults(), 5);
  assert.equal(env.schema, 'settings.writing');
  const { value, saved } = V.fromEnvelope(env);
  assert.equal(saved, true);
  assert.deepEqual(value.audiences.map(a => a.id), ['leadership', 'business']);
  assert.equal(V.fromEnvelope({ schema: 'other' }).saved, false);
  assert.equal(V.fromEnvelope({ schema: 'settings.writing', meta: { audiences: 'x', rules: [{ text: 'a', status: 'weird' }] } }).value.rules[0].status, 'proposed');
});

test('pasted samples split on --- or blank lines, skip short bits and duplicates', () => {
  const t = 'First message that is long enough.\n---\nSecond message that is long enough.\n\n\n\nThird message that is long enough.\n---\nok';
  const s = V.splitSamples(t);
  assert.equal(s.length, 3);
  let v = V.addSamples(V.defaults(), 'leadership', s, 'you', 1);
  v = V.addSamples(v, 'leadership', [s[0]], 'you', 2);
  assert.equal(V.sampleCount(v, 'leadership'), 3);
  assert.equal(V.totalSamples(v), 3);
});

test('over the cap, oldest sent drafts go first and your own samples stay', () => {
  let v = V.addSamples(V.defaults(), 'business', Array.from({ length: V.MAX_SAMPLES - 1 }, (_, i) => `mine number ${i}`), 'you', 1);
  v = V.addSamples(v, 'business', ['approved one'], 'approved', 2);
  assert.equal(V.sampleCount(v, 'business'), V.MAX_SAMPLES);
  v = V.addSamples(v, 'business', ['approved two'], 'approved', 3);
  const texts = v.samples.business.map(s => s.text);
  assert.ok(!texts.includes('approved one'));
  assert.ok(texts.includes('approved two'));
  v = V.addSamples(v, 'business', ['mine extra one', 'mine extra two'], 'you', 4);
  assert.equal(v.samples.business.filter(x => x.from === 'you').length, V.MAX_SAMPLES + 1, 'samples you pasted are never dropped automatically');
});

test('the style guide prompt carries the samples, fenced; Rewrite a draft and its learn step are gone', () => {
  const v = V.addSamples(V.defaults(), 'leadership', ['A sample I sent to leadership.'], 'you', 1);
  const p = V.stylePrompt(v);
  assert.match(p, /Samples for Leadership/);
  assert.ok(p.includes('<<<SAMPLE_1\nA sample I sent to leadership.\nSAMPLE_1>>>'));
  assert.ok(!/\u2014/.test(p), 'no em dashes');
  for (const gone of ['rewritePrompt', 'learnPrompt', 'applyFeedback', 'applyPending', 'FEEDBACK']) assert.equal(V[gone], undefined, gone);
});

test('audiences: add with a unique id', () => {
  let v = V.addAudience(V.defaults(), 'Leadership');
  assert.equal(v.audiences[2].id, 'leadership-2');
  assert.deepEqual(V.lines(' a \n\n b '), ['a', 'b']);
});

test('voice.md for Tandem: style, shared and learned rules, audiences, banned words; no samples', async () => {
  const V = await import('../js/voice-model.js');
  const v = V.defaults();
  v.style = 'Short and plain.';
  v.samples = { leadership: [{ id: 's1', text: 'SECRET SAMPLE', from: 'you', at: 1 }] };
  v.rules = [
    { id: 'r1', text: 'Say the ask first.', status: 'active', audience: 'leadership', reader: '' },
    { id: 'r2', text: 'Never rejected.', status: 'rejected', audience: '', reader: '' },
    { id: 'r3', text: 'Use first names.', status: 'pinned', audience: '', reader: '' }
  ];
  const md = V.voiceMd(v);
  assert.ok(md.startsWith(V.VOICE_MARKER));
  assert.match(md, /## Style guide\n\nShort and plain\./);
  assert.match(md, /## Always\n\n- No em dashes\.[\s\S]*- Use first names\./);
  assert.match(md, /## For Leadership\n\n- At most 4 sentences\.[\s\S]*- Say the ask first\./);
  assert.match(md, /## Words I never use\n\nleverage/);
  assert.doesNotMatch(md, /SECRET SAMPLE|Never rejected/);
  assert.doesNotMatch(md, /—/);
});
