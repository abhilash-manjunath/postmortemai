'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeStore, makePaidHandler, parseBearer, issueKey, validateEntitlement } = require('../src/paid.cjs');
const { makeLimiter, readModelConfig, readConfig, validateIncident } = require('../src/postmortem.cjs');

// Models the Azure Table ETag and same-partition atomic transaction contract.
// No credentials, network calls or paid model usage.
class FakeTable {
  rows = new Map();
  version = 0;
  id(partition, row) { return partition + '/' + row; }
  error(statusCode) { return Object.assign(new Error('mock storage error'), { statusCode }); }
  async getEntity(p, r) {
    const entity = this.rows.get(this.id(p, r));
    if (!entity) throw this.error(404);
    return structuredClone(entity);
  }
  apply(rows, action) {
    const [kind, entity, mode, options] = action;
    const id = this.id(entity.partitionKey, entity.rowKey), previous = rows.get(id);
    if (kind === 'create' && previous) throw this.error(409);
    if (kind === 'update' && (!previous || options?.etag !== previous.etag)) throw this.error(412);
    rows.set(id, { ...entity, etag: 'v' + ++this.version });
  }
  async createEntity(entity) { this.apply(this.rows, ['create', entity]); }
  async updateEntity(entity, mode, options) { this.apply(this.rows, ['update', entity, mode, options]); }
  async submitTransaction(actions) {
    if (this.beforeTransaction) await this.beforeTransaction();
    assert.equal(new Set(actions.map(a => a[1].partitionKey)).size, 1);
    const copy = new Map(this.rows);
    for (const action of actions) this.apply(copy, action);
    this.rows = copy;
  }
}
async function setup(limit = 2) {
  const table = new FakeTable();
  let date = new Date('2026-12-30T00:00:00Z');
  const store = makeStore(table, { now: () => date });
  await store.setEntitlement('acme', limit, '2027-02-01');
  await store.setEntitlement('other', 4, '2027-02-01');
  const key = await store.createKey('acme');
  const second = await store.createKey('other');
  return { table, store, key, second, credential: parseBearer('Bearer ' + key.token), setDate: value => { date = new Date(value); } };
}
function req(key, body = { notes: '14:30 deployment began; 14:40 rollback completed.', consent: true }) {
  return { headers: new Headers({ 'authorization': key ? 'Bearer ' + key : '', 'content-type': 'application/json' }), text: async () => JSON.stringify(body) };
}
test('keys use a random 256-bit secret and malformed credentials fail', () => {
  const key = issueKey('acme-sre');
  assert.match(key.token, /^pm_acme-sre_[a-f0-9]{16}_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(key.token, issueKey('acme-sre').token);
  assert.equal(parseBearer(key.token), null);
  assert.equal(parseBearer('Bearer ' + key.token + 'x'), null);
  assert.equal(parseBearer('Bearer ' + key.token).hash, key.hash);
  assert.throws(() => issueKey('acme/other'));
  assert.throws(() => validateEntitlement(0, '2027-01-01'));
  assert.throws(() => validateEntitlement(1, '2027-02-30'));
  assert.equal(validateIncident({ notes: 'Accidental credential ' + key.token, consent: true }).ok, false);
});
test('keys are hashed, tenant isolated, rotatable and revoked immediately', async () => {
  const { table, store, key, second, credential } = await setup();
  const row = await table.getEntity('acme', 'organization');
  assert.doesNotMatch(JSON.stringify(row), new RegExp(key.token));
  assert.match(row.keys, /^[\s\S]*"hash":"[a-f0-9]{64}"/);
  assert.equal((await store.inspect(credential)).status, 200);
  assert.equal((await store.inspect({ ...credential, org: 'other' })).status, 401);
  assert.equal((await store.inspect({ ...credential, hash: 'a'.repeat(64) })).status, 401);
  const replacement = await store.createKey('acme');
  await store.revokeKey('acme', key.id);
  assert.equal((await store.reserve(credential)).status, 401);
  assert.equal((await store.reserve(parseBearer('Bearer ' + replacement.token))).status, 200);
  assert.equal((await store.inspect(parseBearer('Bearer ' + second.token))).usage.attempts, 0);
});
test('concurrent reservations across store instances cannot exceed organization quota', async () => {
  const { table, store, credential, second } = await setup(2);
  const otherInstance = makeStore(table, { now: () => new Date('2026-12-30T00:00:00Z') });
  const responses = await Promise.all([store, otherInstance, store, otherInstance].map(s => s.reserve(credential)));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 429, 429]);
  assert.equal((await otherInstance.inspect(credential)).usage.attempts, 2);
  assert.equal((await store.inspect(parseBearer('Bearer ' + second.token))).usage.remaining, 4);
});
test('revocation racing reservation is checked again after ETag conflict', async () => {
  const { table, store, credential, key } = await setup();
  table.beforeTransaction = async () => {
    table.beforeTransaction = null;
    await store.revokeKey('acme', key.id);
  };
  assert.equal((await store.reserve(credential)).status, 401);
  assert.equal((await store.adminUsage('acme', '2026-12')).attempts, 0);
});
test('UTC rollover preserves history; entitlement changes preserve current attempts and expiry is exclusive', async () => {
  const { store, credential, setDate } = await setup();
  await store.reserve(credential);
  await store.setEntitlement('acme', 1, '2027-02-01');
  assert.equal((await store.reserve(credential)).status, 429);
  setDate('2027-01-01T00:00:00Z');
  assert.equal((await store.inspect(credential)).usage.remaining, 1);
  assert.equal((await store.adminUsage('acme', '2026-12')).attempts, 1);
  await store.reserve(credential);
  setDate('2027-02-01T00:00:00Z');
  assert.equal((await store.reserve(credential)).status, 403);
});
test('developer model configuration is independent of shared beta code', () => {
  const env = { POSTMORTEM_AI_ENABLED: 'true', AZURE_OPENAI_ENDPOINT: 'https://test.openai.azure.com', AZURE_OPENAI_API_KEY: 'fake', AZURE_OPENAI_DEPLOYMENT: 'mock' };
  assert.ok(readModelConfig(env));
  assert.equal(readConfig(env), null);
  assert.equal(readModelConfig({ ...env, POSTMORTEM_AI_ENABLED: 'false' }), null);
});
test('handlers gate AI, reserve before invocation, count failures, and never meter usage reads', async () => {
  const { store, key, credential } = await setup(2);
  let calls = 0;
  const shared = { enabled: () => true, getStore: () => store, limiter: makeLimiter({ max: 100 }), getConfig: () => ({ model: 'mock' }),
    generate: async () => {
      calls++;
      assert.equal((await store.inspect(credential)).usage.attempts, calls);
      if (calls === 2) throw new Error('sensitive');
      return '# Draft';
    } };
  assert.equal((await makePaidHandler({ enabled: () => false })(req(key.token))).status, 503);
  const post = makePaidHandler(shared), usage = makePaidHandler({ ...shared, usageOnly: true, getConfig: () => null });
  assert.equal((await post(req('wrong'))).status, 401);
  assert.equal((await makePaidHandler({ ...shared, getConfig: () => null })(req(key.token))).status, 503);
  assert.equal((await post(req(key.token, { notes: 'short', consent: true }))).status, 400);
  assert.equal((await usage(req(key.token))).jsonBody.attempts, 0);
  assert.equal((await post(req(key.token))).jsonBody.markdown, '# Draft');
  const failed = await post(req(key.token));
  assert.equal(failed.status, 503);
  assert.doesNotMatch(JSON.stringify(failed), /sensitive/);
  assert.equal((await post(req(key.token))).status, 429);
  assert.equal((await usage(req(key.token))).jsonBody.attempts, 2);
  assert.equal(calls, 2);
});
test('storage failure or invalid stored state fails closed without calling model', async () => {
  const { store, table, key } = await setup();
  let called = false;
  const handler = makePaidHandler({ enabled: () => true, getStore: () => store, getConfig: () => ({}), generate: async () => { called = true; } });
  table.beforeTransaction = async () => { throw table.error(500); };
  assert.equal((await handler(req(key.token))).status, 503);
  assert.equal(called, false);
  assert.equal((await store.adminUsage('acme', '2026-12')).attempts, 0);
});
