import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFlows, flowLine, nextId, flowFromSentence, setFlows } from '../acceptance-flows.js';

const NOTE = `---
title: Portal
---
# Portal

## Business rules

- A refund needs a reason.

## Acceptance flows

Checked before every release.

- FLOW-1: Orders list. Given a customer with orders, when they open Orders, then each order shows. Pages: /orders
- FLOW-3: Refund with a reason. Given a paid order, when they refund it, then it shows Refunded. (2026-12-06, the engineer)
- not a flow line

## Gotchas

- FLOW-9: not in the section.
`;

test('parseFlows reads the section only, with pages and without Tandem stamps', () => {
  const f = parseFlows(NOTE);
  assert.deepEqual(f.map(x => x.id), ['FLOW-1', 'FLOW-3']);
  assert.deepEqual(f[0], { id: 'FLOW-1', n: 1, name: 'Orders list', steps: 'Given a customer with orders, when they open Orders, then each order shows.', pages: ['/orders'] });
  assert.equal(f[1].steps, 'Given a paid order, when they refund it, then it shows Refunded.');
  assert.deepEqual(f[1].pages, []);
  assert.deepEqual(parseFlows(''), []);
});

test('flowLine and parseFlows round-trip', () => {
  const f = { id: 'FLOW-2', name: 'Open an order', steps: 'Given a paid order, when opened, then lines show', pages: ['/orders/:id'] };
  const line = flowLine(f);
  assert.equal(line, 'FLOW-2: Open an order. Given a paid order, when opened, then lines show. Pages: /orders/:id');
  assert.deepEqual(parseFlows(`## Acceptance flows\n\n- ${line}\n`)[0].pages, ['/orders/:id']);
});

test('nextId never reuses a number', () => {
  assert.equal(nextId(parseFlows(NOTE)), 'FLOW-4');
  assert.equal(nextId([]), 'FLOW-1');
});

test('flowFromSentence takes one sentence', () => {
  const a = flowFromSentence('Refund with a reason: given a paid order, when the customer refunds it, then it shows Refunded', parseFlows(NOTE));
  assert.equal(a.id, 'FLOW-4');
  assert.equal(a.name, 'Refund with a reason');
  assert.equal(a.steps, 'Given a paid order, when the customer refunds it, then it shows Refunded');
  const b = flowFromSentence('given a draft page, when the editor publishes it, then readers see it. Pages: /pages, /pages/:id');
  assert.equal(b.name, 'A draft page');
  assert.deepEqual(b.pages, ['/pages', '/pages/:id']);
  const c = flowFromSentence('Export: the CSV has every column');
  assert.equal(c.name, 'Export');
  assert.equal(flowFromSentence('  '), null);
});

test('setFlows replaces the section and keeps the rest, including an intro line', () => {
  const out = setFlows(NOTE, [{ id: 'FLOW-1', name: 'Orders list', steps: 'Given orders, when opened, then listed.', pages: [] }]);
  assert.match(out, /## Acceptance flows\n\nChecked before every release\.\n- not a flow line\n\n- FLOW-1: Orders list\. Given orders, when opened, then listed\.\n\n## Gotchas/);
  assert.doesNotMatch(out, /FLOW-3/);
  assert.match(out, /FLOW-9: not in the section/);
  assert.match(out, /A refund needs a reason/);
});

test('setFlows adds the section after Business rules when there is none', () => {
  const out = setFlows('# P\n\n## Summary\n\n## Business rules\n\n- One rule.\n\n## Gotchas\n', [{ id: 'FLOW-1', name: 'A', steps: 'Given x, when y, then z.', pages: [] }]);
  assert.match(out, /- One rule\.\n\n## Acceptance flows\n\n- FLOW-1: A\. Given x, when y, then z\.\n\n## Gotchas/);
  assert.deepEqual(parseFlows(out).map(x => x.id), ['FLOW-1']);
});
