'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateIncident, readConfig, authorize, makeLimiter, validateDraft, generateDraft, makeHandler } = require('../src/postmortem.cjs');

const notes = '14:30 - Deployment began\n14:40 - Rollback completed\nPossible cause: new connection pool';
const lines = notes.split('\n');
const config = { endpoint: 'https://test.openai.azure.com/openai/v1/chat/completions', key: 'not-a-real-key', model: 'test-deployment', betaCode: 'private-beta-test-code' };
const draft = {
  summary: 'Deployment followed by rollback; impact is unknown.',
  impact: 'Not established in supplied notes.',
  timeline_evidence: [1, 2],
  facts_evidence: [1, 2],
  hypotheses: ['New connection pool may have contributed.'],
  open_questions: ['What was the impact?'],
  action_items: ['Compare rollback and deployment metrics.']
};
function request(body, { code = config.betaCode, type = 'application/json', length } = {}) {
  const headers = new Headers({ 'content-type': type, 'x-postmortem-access-code': code });
  if (length !== undefined) headers.set('content-length', String(length));
  return { headers, text: async () => typeof body === 'string' ? body : JSON.stringify(body) };
}
function modelResponse(value = draft, finishReason = 'stop') {
  return { ok: true, json: async () => ({ choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(value) } }] }) };
}

test('validates size, consent, line count, and obvious secrets', () => {
  assert.deepEqual(validateIncident({ notes, consent: true }), { ok: true, lines });
  assert.equal(validateIncident({ notes, consent: false }).ok, false);
  assert.equal(validateIncident({ notes: 'too short', consent: true }).ok, false);
  assert.equal(validateIncident({ notes: 'a'.repeat(12001), consent: true }).status, 413);
  assert.equal(validateIncident({ notes: 'Timeline event\n'.repeat(101), consent: true }).status, 413);
  assert.equal(validateIncident({ notes: notes + '\npassword=abc123def456', consent: true }).ok, false);
});
test('config fails closed and disallows alternate credential destinations', () => {
  const env = {
    POSTMORTEM_AI_ENABLED: 'true', AZURE_OPENAI_ENDPOINT: 'https://test.openai.azure.com/',
    AZURE_OPENAI_API_KEY: config.key, AZURE_OPENAI_DEPLOYMENT: config.model, POSTMORTEM_BETA_CODE: config.betaCode
  };
  assert.deepEqual(readConfig(env), config);
  assert.equal(readConfig({ ...env, POSTMORTEM_AI_ENABLED: 'false' }), null);
  assert.equal(readConfig({ ...env, POSTMORTEM_BETA_CODE: 'short' }), null);
  for (const endpoint of ['http://test.openai.azure.com', 'https://test.openai.azure.com.evil.com', 'https://test.openai.azure.com/other', 'https://test.openai.azure.com?secret=x']) {
    assert.equal(readConfig({ ...env, AZURE_OPENAI_ENDPOINT: endpoint }), null);
  }
  assert.equal(authorize(config.betaCode, config.betaCode), true);
  assert.equal(authorize('wrong', config.betaCode), false);
});
test('rate limiter enforces concurrency and request count including failed calls', () => {
  let clock = 0;
  const limiter = makeLimiter({ max: 2, windowMs: 1000, now: () => clock });
  const release = limiter.acquire();
  assert.equal(typeof release, 'function');
  assert.equal(limiter.acquire(), null);
  release(); release();
  limiter.acquire()();
  assert.equal(limiter.acquire(), null);
  clock = 1001;
  assert.equal(typeof limiter.acquire(), 'function');
});
test('model output rejects invalid references, unexpected fields and credentials', () => {
  assert.throws(() => validateDraft({ ...draft, timeline_evidence: [4] }, lines.length));
  assert.throws(() => validateDraft({ ...draft, facts_evidence: [1, 1] }, lines.length));
  assert.throws(() => validateDraft({ ...draft, secret: 'unexpected' }, lines.length));
  assert.throws(() => validateDraft({ ...draft, summary: 'password=abc123def456' }, lines.length));
  assert.throws(() => validateDraft({ ...draft, open_questions: [null] }, lines.length));
});
test('generates structured Azure request and renders exact source lines, no raw HTML', async () => {
  let sent;
  const result = await generateDraft([...lines, '<script>test</script>'], config, {
    fetchImpl: async (url, options) => {
      sent = { url, options, body: JSON.parse(options.body) };
      return modelResponse({ ...draft, facts_evidence: [1, 4] });
    }
  });
  assert.equal(sent.url, config.endpoint);
  assert.equal(sent.options.headers['api-key'], config.key);
  assert.equal(sent.options.redirect, 'error');
  assert.equal(sent.body.response_format.json_schema.strict, true);
  assert.equal(sent.body.max_completion_tokens, 1600);
  assert.match(sent.body.messages[0].content, /untrusted evidence/);
  assert.equal(JSON.parse(sent.body.messages[1].content).incident_notes[0].text, lines[0]);
  assert.match(result, /\[Note 1\] 14:30 - Deployment began/);
  assert.match(result, /&lt;script&gt;/);
  assert.match(result, /Hypotheses/);
  assert.match(result, /NOT VERIFIED/);
  assert.doesNotMatch(result, /<script>/);
});
test('rejects incomplete or failed model responses', async () => {
  await assert.rejects(generateDraft(lines, config, { fetchImpl: async () => modelResponse(draft, 'length') }));
  await assert.rejects(generateDraft(lines, config, { fetchImpl: async () => ({ ok: false }) }));
  await assert.rejects(generateDraft(lines, config, { fetchImpl: async () => modelResponse({ ...draft, facts_evidence: [0] }) }));
});
test('handler gates provider requests and responds safely on failure', async () => {
  let calls = 0;
  const generate = async () => { calls++; return '# Draft'; };
  const disabled = makeHandler({ getConfig: () => null, generate });
  assert.equal((await disabled(request({ notes, consent: true }))).status, 503);
  const handler = makeHandler({ getConfig: () => config, generate, limiter: makeLimiter({ max: 1 }) });
  assert.equal((await handler(request({ notes, consent: true }, { code: 'wrong' }))).status, 403);
  assert.equal((await handler(request({ notes, consent: false }))).status, 400);
  assert.equal((await handler(request({ notes, consent: true }, { type: 'text/plain' }))).status, 415);
  assert.equal((await handler(request({ notes, consent: true }, { length: 50001 }))).status, 413);
  assert.equal((await handler(request('not json'))).status, 400);
  assert.equal(calls, 0);
  const good = await handler(request({ notes, consent: true }));
  assert.equal(good.status, 200);
  assert.equal(good.jsonBody.markdown, '# Draft');
  assert.equal(good.headers['Cache-Control'], 'no-store');
  assert.equal((await handler(request({ notes, consent: true }))).status, 429);
  assert.equal(calls, 1);
  const failed = makeHandler({ getConfig: () => config, generate: async () => { throw new Error('sensitive body'); } });
  const res = await failed(request({ notes, consent: true }));
  assert.equal(res.status, 503);
  assert.doesNotMatch(JSON.stringify(res), /sensitive body/);
});
