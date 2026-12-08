import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockingRows, heldInbox, render } from '../js/view.js';

const rows = [{ app: 'builds', appName: 'Builds', title: 'Decide on X', note: '', route: '', flag: '' }, { app: 'people', appName: 'People', title: '1:1 due', note: '', route: '', flag: 'waiting' }];
const card = new Map([['blocking', { id: 'blocking', kind: 'list', title: 'PRs blocked on you', rows: [{ id: 't1', title: 'PR 12: Fix login', route: 'task/t1', flag: 'urgent' }] }]]);

test('Needs you outside a block, and with focus hours off: unchanged', () => {
  assert.deepEqual(heldInbox(rows, null), { rows, held: 0, until: '' });
  assert.deepEqual(heldInbox(rows, { state: 'off' }), { rows, held: 0, until: '' });
});

test('focus never hides what needs you (Workshop 1.37.0): blocking PRs lead, the rest still shows, alerts wait', () => {
  const blocking = blockingRows(card);
  assert.equal(blocking[0].title, 'PR 12: Fix login');
  assert.equal(blocking[0].route, 'task/t1');
  for (const focus of [{ state: 'focus', until: '12:00', span: { end: '13:00' } }, { state: 'lunch', until: '13:00', span: { end: '13:00' } }, { state: 'dayDone', source: 'end', until: null, span: { end: null } }]) {
    const f = heldInbox(rows, focus, blocking);
    assert.equal(f.rows.length, rows.length + blocking.length, focus.state + ': nothing hidden');
    assert.deepEqual(f.rows[0], blocking[0], focus.state + ': blocking first');
    assert.equal(f.held, 0); assert.equal(f.quiet, true);
  }
  assert.equal(heldInbox(rows, { state: 'focus', until: '12:00', span: { end: '13:00' } }, blocking).until, '13:00');
  assert.deepEqual(blockingRows(null), []);
});

test('the page says alerts wait, and still lists everything', () => {
  const v = { now: new Date(2026, 10, 9, 10), profile: {}, board: null, boardNote: 'x', inbox: rows, blocking: blockingRows(card), focus: { state: 'focus', until: '12:00', span: { end: '12:00' } }, agents: { state: 'off' } };
  const html = render(v);
  assert.match(html, /Focus: alerts wait until 12:00\. This list does not\./);
  assert.match(html, /PR 12: Fix login/);
  assert.match(html, /Decide on X/);
  assert.match(render(Object.assign({}, v, { focus: { state: 'dayDone', source: 'end', until: null, span: { end: null } } })), /Day is done: alerts wait until morning/);
  assert.match(render(Object.assign({}, v, { focus: { state: 'lunch', until: '13:00', span: { end: '13:00' } } })), /Lunch: alerts wait until 1:00/);
  const off = render(Object.assign({}, v, { focus: { state: 'off' } }));
  assert.match(off, /Decide on X/);
  assert.doesNotMatch(off, /alerts wait/);
});
