'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('../src/server.cjs');
const { makeWaitlistHandler } = require('../src/waitlist.cjs');
const { makeHandler } = require('../src/postmortem.cjs');
const { makePaidHandler } = require('../src/paid.cjs');

async function fixture(t) {
  let saved;
  const waitlist = makeWaitlistHandler({ getTable: async () => ({
    async createEntity(value) {
      if (saved) throw Object.assign(new Error('duplicate'), { statusCode: 409 });
      saved = value;
    }
  }) });
  const { server, drain } = createServer({
    waitlist,
    beta: makeHandler({ getConfig: () => null }),
    developer: makePaidHandler({ enabled: () => false }),
    usage: makePaidHandler({ enabled: () => false, usageOnly: true })
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  return { base, drain, saved: () => saved };
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
test('standalone server serves UI, static assets and security headers without serving private files', async t => {
  const { base } = await fixture(t);
  for (const [route, pattern, mime] of [
    ['/', /PostmortemAI/, /text\/html/],
    ['/api-docs.html', /Developer API v1/, /text\/html/],
    ['/postmortem.js', /function/, /javascript/],
    ['/api-docs.js', /function/, /javascript/],
    ['/openapi.json', /\/api\/v1\/postmortem/, /application\/json/],
    ['/favicon.svg', /<svg/, /image\/svg\+xml/]
  ]) {
    const r = await fetch(base + route);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), mime);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await r.text(), pattern);
  }
  for (const url of ['/api/local.settings.json', '/.env', '/.git/config', '/api/src/paid.cjs', '/api/package.json', '/%2e%2e%2fapi%2fsrc%2fpaid.cjs']) {
    assert.equal((await fetch(base + url)).status, 404);
  }
  const head = await fetch(base + '/favicon.svg', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
test('standalone server uses shared waitlist handler, validates and deduplicates signups', async t => {
  const { base, saved } = await fixture(t);
  assert.equal((await post(base + '/api/waitlist', { email: 'invalid', consent: true })).status, 400);
  assert.equal((await post(base + '/api/waitlist', { website: 'bot' })).status, 200);
  assert.equal(saved(), undefined);
  const result = await post(base + '/api/waitlist', { email: ' Person@Example.com ', consent: true });
  assert.equal(result.status, 201);
  assert.equal(saved().email, 'person@example.com');
  assert.equal(saved().consent, true);
  assert.equal((await post(base + '/api/waitlist', { email: 'person@example.com', consent: true })).status, 200);
});
test('standalone API methods, disabled model, and oversized declared/chunked bodies', async t => {
  const { base } = await fixture(t);
  for (const route of ['/api/postmortem', '/api/v1/postmortem']) {
    assert.equal((await post(base + route, {})).status, 503);
    const get = await fetch(base + route);
    assert.equal(get.status, 405);
    assert.equal(get.headers.get('allow'), 'POST');
  }
  assert.equal((await fetch(base + '/api/v1/usage')).status, 503);
  assert.equal((await post(base + '/api/v1/usage', {})).status, 405);
  assert.equal((await post(base + '/api/waitlist', { notes: 'x'.repeat(3000) })).status, 413);
  assert.equal((await post(base + '/api/postmortem', { notes: 'x'.repeat(51000) })).status, 413);
  const status = await new Promise((resolve, reject) => {
    const req = http.request(base + '/api/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' } }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.write('x'.repeat(1200)); req.end('x'.repeat(1200));
  });
  assert.equal(status, 413);
});
test('Kubernetes health/readiness probes distinguish running and draining', async t => {
  const { base, drain } = await fixture(t);
  assert.equal((await fetch(base + '/healthz')).status, 200);
  assert.equal((await fetch(base + '/readyz')).status, 200);
  drain();
  assert.equal((await fetch(base + '/healthz')).status, 200);
  assert.equal((await fetch(base + '/readyz')).status, 503);
  assert.equal((await post(base + '/api/waitlist', {})).status, 503);
});
test('waitlist storage failure returns generic 503 without leaking provider details', async () => {
  const handler = makeWaitlistHandler({ getTable: async () => { throw new Error('sensitive provider response'); } });
  const r = await handler({ headers: new Headers({ 'Content-Type': 'application/json' }), text: async () => JSON.stringify({ email: 'person@example.com', consent: true }) });
  assert.equal(r.status, 503);
  assert.doesNotMatch(JSON.stringify(r), /sensitive provider response/);
});

test('container lock matches the managed API package manifest', () => {
  const manifest = require('../package.json');
  const lock = require('../../container/package-lock.json');
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
});
