// worker/index.js: security headers on every response (docs/security.md, Page security headers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { SECURITY_HEADERS } from '../index.js';

const SITE = 'https://workshop.alexisdavidson.org';
const env = { ASSETS: { fetch: async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }) } };
const get = (p, headers = {}) => worker.fetch(new Request(new URL(p, SITE), { headers }), env);

test('pages, installers and redirects all carry the security headers', async () => {
  const responses = [
    await get('/'),
    await get('/install.sh'),
    await get('/apps/tasks/', { 'Sec-Fetch-Dest': 'document' }),
    await worker.fetch(new Request('https://dispatch.alexisdavidson.org/'), env)
  ];
  for (const res of responses)
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(res.headers.get(k), v, `${res.status} ${k}`);
});

test('no other site may frame it, but the shell can frame its own apps', () => {
  assert.equal(SECURITY_HEADERS['X-Frame-Options'], 'SAMEORIGIN');
  assert.equal(SECURITY_HEADERS['Content-Security-Policy'], "frame-ancestors 'self'");
});

test('a page keeps what it was served with', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'text/html');
  assert.equal(await res.text(), '<!doctype html>');
});
