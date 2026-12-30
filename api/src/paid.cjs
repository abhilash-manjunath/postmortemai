'use strict';
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { readModelConfig, validateRequest, generateDraft, makeLimiter, reply } = require('./postmortem.cjs');

const TABLE = 'PostmortemDeveloper';
const ORG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY_ID = /^[a-f0-9]{16}$/;
const HASH = /^[a-f0-9]{64}$/;
const MAX_KEYS = 10;
const digest = value => createHash('sha256').update(value).digest('hex');
const monthOf = d => d.toISOString().slice(0, 7);
const conflict = error => [409, 412].includes(error?.statusCode);
const result = (status, message) => ({ status, message });

function issueKey(org) {
  if (!ORG.test(org)) throw new Error('Invalid organization identifier.');
  const id = randomBytes(8).toString('hex');
  const token = 'pm_' + org + '_' + id + '_' + randomBytes(32).toString('base64url');
  return { id, token, hash: digest(token) };
}
function parseBearer(header) {
  const match = /^Bearer (pm_([a-z0-9][a-z0-9-]{0,39})_([a-f0-9]{16})_[A-Za-z0-9_-]{43})$/i.exec(header || '');
  if (!match || !ORG.test(match[2]) || !KEY_ID.test(match[3])) return null;
  return { org: match[2], id: match[3], hash: digest(match[1]) };
}
function validateEntitlement(limit, until) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100000) throw new Error('Monthly attempt limit must be 1-100000.');
  if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error('Expiry must be YYYY-MM-DD (exclusive UTC).');
  const date = new Date(until + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== until) throw new Error('Invalid expiry date.');
  return date.toISOString();
}
function decodeOrg(row) {
  const keys = JSON.parse(row.keys);
  if (!Array.isArray(keys) || keys.length > MAX_KEYS ||
      keys.some(k => !KEY_ID.test(k.id) || !HASH.test(k.hash)) ||
      new Set(keys.map(k => k.id)).size !== keys.length ||
      !Number.isSafeInteger(row.monthlyLimit) || row.monthlyLimit < 1 || row.monthlyLimit > 100000 ||
      typeof row.activeUntil !== 'string' || !Number.isFinite(Date.parse(row.activeUntil)) ||
      typeof row.etag !== 'string' || !row.etag || row.etag === '*') throw new Error('Invalid organization record.');
  return keys;
}
function matchesKey(keys, credential) {
  const key = keys.find(k => k.id === credential.id);
  return !!key && timingSafeEqual(Buffer.from(key.hash, 'hex'), Buffer.from(credential.hash, 'hex'));
}
function stateFor(row, credential, now) {
  if (!row) return result(401, 'Invalid API key.');
  const keys = decodeOrg(row);
  if (!matchesKey(keys, credential)) return result(401, 'Invalid API key.');
  if (Date.parse(row.activeUntil) <= now.getTime()) return result(403, 'Organization access is inactive.');
  return { status: 200 };
}
function orgEntity(org, row, fields = {}) {
  return { partitionKey: org, rowKey: 'organization', keys: row.keys,
    monthlyLimit: row.monthlyLimit, activeUntil: row.activeUntil, ...fields };
}
function usageInfo(row, month, usage) {
  if (usage && (!Number.isSafeInteger(usage.attempts) || usage.attempts < 0 ||
      typeof usage.etag !== 'string' || !usage.etag || usage.etag === '*')) throw new Error('Invalid usage record.');
  const attempts = usage?.attempts ?? 0;
  return { month, attempts, limit: row.monthlyLimit, remaining: Math.max(0, row.monthlyLimit - attempts), activeUntil: row.activeUntil };
}

// A single same-partition transaction conditionally updates the organization and
// increments its monthly counter. The org ETag prevents races with revocations,
// entitlement changes and concurrent calls across all function instances.
function makeStore(client, { now = () => new Date() } = {}) {
  async function get(org, rowKey) {
    try { return await client.getEntity(org, rowKey); }
    catch (error) { if (error.statusCode === 404) return null; throw error; }
  }
  async function inspect(credential) {
    const date = now();
    const row = await get(credential.org, 'organization');
    const state = stateFor(row, credential, date);
    if (state.status !== 200) return state;
    const month = monthOf(date);
    return { status: 200, usage: usageInfo(row, month, await get(credential.org, 'usage-' + month)) };
  }
  async function reserve(credential) {
    const org = credential.org;
    for (let attempt = 0; attempt < 5; attempt++) {
      const date = now();
      const row = await get(org, 'organization');
      const state = stateFor(row, credential, date);
      if (state.status !== 200) return state;
      const month = monthOf(date), rowKey = 'usage-' + month;
      const usage = await get(org, rowKey);
      const info = usageInfo(row, month, usage);
      if (!info.remaining) return result(429, 'Monthly generation attempt limit reached.');
      const next = { partitionKey: org, rowKey, attempts: info.attempts + 1 };
      try {
        await client.submitTransaction([
          ['update', orgEntity(org, row), 'Replace', { etag: row.etag }],
          usage ? ['update', next, 'Replace', { etag: usage.etag }] : ['create', next]
        ]);
        return { status: 200 };
      } catch (error) { if (!conflict(error)) throw error; }
    }
    throw new Error('Concurrent usage updates; retry later.');
  }
  async function edit(org, mutate) {
    if (!ORG.test(org)) throw new Error('Invalid organization identifier.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = await get(org, 'organization');
      if (row) decodeOrg(row);
      const next = mutate(row);
      try {
        if (row) await client.updateEntity(orgEntity(org, next), 'Replace', { etag: row.etag });
        else await client.createEntity(orgEntity(org, next));
        return;
      } catch (error) { if (!conflict(error)) throw error; }
    }
    throw new Error('Concurrent organization updates; retry later.');
  }
  return {
    inspect, reserve,
    async setEntitlement(org, limit, until) {
      const activeUntil = validateEntitlement(limit, until);
      await edit(org, row => ({ keys: row?.keys ?? '[]', monthlyLimit: limit, activeUntil }));
    },
    async createKey(org) {
      const key = issueKey(org);
      await edit(org, row => {
        if (!row) throw new Error('Set an entitlement first.');
        const keys = decodeOrg(row);
        if (keys.length >= MAX_KEYS) throw new Error('Revoke an existing key first (maximum 10).');
        return { ...row, keys: JSON.stringify([...keys, { id: key.id, hash: key.hash }]) };
      });
      return { id: key.id, token: key.token };
    },
    async revokeKey(org, id) {
      if (!KEY_ID.test(id)) throw new Error('Invalid key identifier.');
      await edit(org, row => {
        if (!row) throw new Error('Organization not found.');
        const keys = decodeOrg(row);
        if (!keys.some(k => k.id === id)) throw new Error('Key not found.');
        return { ...row, keys: JSON.stringify(keys.filter(k => k.id !== id)) };
      });
    },
    async adminUsage(org, month) {
      if (!ORG.test(org) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid organization or month.');
      const row = await get(org, 'organization');
      if (!row) throw new Error('Organization not found.');
      decodeOrg(row);
      const usage = await get(org, 'usage-' + month);
      return { month, attempts: usageInfo(row, month, usage).attempts };
    }
  };
}
function paidClient(env = process.env) {
  const connection = env.POSTMORTEM_DEVELOPER_STORAGE_CONNECTION_STRING;
  if (!connection) throw new Error('Developer storage not configured.');
  const { TableClient } = require('@azure/data-tables');
  // No retry of ambiguous non-idempotent writes at the SDK level.
  return TableClient.fromConnectionString(connection, TABLE, { retryOptions: { maxRetries: 0 } });
}
function paidEnabled(env = process.env) { return env.POSTMORTEM_DEVELOPER_API_ENABLED === 'true'; }
function makePaidHandler({ enabled = paidEnabled, getStore = () => makeStore(paidClient()),
  getConfig = readModelConfig, limiter = makeLimiter(), generate = generateDraft, usageOnly = false } = {}) {
  return async request => {
    if (!enabled()) return reply(503, { message: 'Developer API is not enabled.' });
    const credential = parseBearer(request.headers.get('authorization'));
    if (!credential) return reply(401, { message: 'Invalid API key.' }, { 'WWW-Authenticate': 'Bearer' });
    const failure = state => reply(state.status, { message: state.message },
      state.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {});
    let store, state;
    try {
      store = getStore();
      state = await store.inspect(credential);
    } catch { return reply(503, { message: 'Developer API temporarily unavailable.' }); }
    if (state.status !== 200) return failure(state);
    if (usageOnly) return reply(200, state.usage);
    const config = getConfig();
    if (!config) return reply(503, { message: 'AI generation is not enabled.' });
    const incident = await validateRequest(request);
    if (!incident.ok) return reply(incident.status, { message: incident.message });
    const release = limiter.acquire();
    if (!release) return reply(429, { message: 'Temporary generation limit reached. Try again later.' });
    try {
      const reservation = await store.reserve(credential);
      if (reservation.status !== 200) return failure(reservation);
      // An attempt is counted before provider invocation, even on provider failure.
      return reply(200, { markdown: await generate(incident.lines, config) });
    } catch {
      return reply(503, { message: 'Generation could not finish. Check usage before retrying.' });
    } finally { release(); }
  };
}
module.exports = { issueKey, parseBearer, validateEntitlement, makeStore, paidClient, paidEnabled, makePaidHandler, TABLE };
