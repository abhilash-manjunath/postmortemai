'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { validateIncident, readConfig, makeHandler } = require('../src/postmortem.cjs');

const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
const spec = JSON.parse(read('openapi.json'));
const docs = read('api-docs.html');
const home = read('index.html');
const route = read('api/src/functions/postmortem.js');
const operation = spec.paths['/api/postmortem'].post;

test('OpenAPI documents the actual beta route, headers, body, and all response statuses', () => {
  assert.equal(spec.openapi, '3.1.0');
  assert.match(route, /route:\s*'postmortem'/);
  assert.match(route, /methods:\s*\['POST'\]/);
  assert.equal(spec.components.securitySchemes.PrivateBetaCode.name, 'X-Postmortem-Access-Code');
  assert.equal(spec.components.securitySchemes.PrivateBetaCode.in, 'header');
  assert.deepEqual(operation.security, [{ PrivateBetaCode: [] }]);
  assert.deepEqual(spec.components.schemas.PostmortemRequest.required, ['notes', 'consent']);
  assert.equal(spec.components.schemas.PostmortemRequest.properties.consent.const, true);
  assert.equal(spec.components.schemas.PostmortemRequest.properties.notes.maxLength, 12000);
  assert.deepEqual(Object.keys(operation.responses).sort(), ['200','400','403','413','415','429','503']);
  assert.deepEqual(spec.components.schemas.PostmortemResponse.required, ['markdown']);
  assert.deepEqual(spec.components.schemas.ErrorResponse.required, ['message']);
  const req = operation.requestBody.content['application/json'].example;
  assert.equal(validateIncident(req).ok, true);
  assert.equal(validateIncident({ ...req, consent: false }).ok, false);
});
test('documented examples and status messages match the existing contract', async () => {
  const sample = operation.responses['200'].content['application/json'].example;
  assert.match(sample.markdown, /NOT VERIFIED/);
  assert.match(docs, /POST<\/span><code>\/api\/postmortem/);
  for (const code of ['400','403','413','415','429','503']) {
    assert.match(docs, new RegExp('class="status">' + code + '</td>'));
  }
  assert.equal(readConfig({}), null);
  const handler = makeHandler({ getConfig: () => null });
  assert.equal((await handler({})).status, 503);
  assert.match(docs, /Paid API access is planned, not yet on sale/);
  assert.match(docs, /not a durable\/global limit or a billing cap/i);
});
test('homepage and documentation provide working local and public repo destinations', () => {
  const repo = 'https://github.com/abhilash-manjunath/postmortemai';
  assert.ok(home.includes('href="api-docs.html"'));
  assert.ok(home.includes('href="' + repo + '"'));
  assert.ok(docs.includes('href="' + repo + '"'));
  assert.ok(docs.includes('href="openapi.json"'));
  assert.ok(docs.includes('href="index.html#early-access"'));
  for (const match of docs.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(docs.includes('id="' + match[1] + '"'), 'Missing anchor: ' + match[1]);
  }
  for (const match of docs.matchAll(/data-copy="([^"]+)"/g)) {
    assert.ok(docs.includes('id="' + match[1] + '"'), 'Missing copy target: ' + match[1]);
  }
  assert.ok(docs.includes('src="api-docs.js"'));
});

test('developer v1 contract and favicon match the implemented routes', () => {
  const v1 = spec.paths['/api/v1/postmortem'].post;
  assert.equal(spec.components.securitySchemes.DeveloperKey.scheme, 'bearer');
  assert.deepEqual(v1.security, [{ DeveloperKey: [] }]);
  assert.deepEqual(Object.keys(v1.responses).sort(), ['200','400','401','403','413','415','429','503']);
  assert.deepEqual(spec.paths['/api/v1/usage'].get.security, [{ DeveloperKey: [] }]);
  assert.match(read('api/src/functions/developer.js'), /route: 'v1\/postmortem'/);
  assert.match(read('api/src/functions/developer.js'), /route: 'v1\/usage'/);
  assert.match(docs, /\/api\/v1\/usage/);
  for (const html of [home, docs]) assert.match(html, /rel="icon" type="image\/svg\+xml" href="favicon.svg"/);
  assert.match(read('favicon.svg'), /viewBox="0 0 64 64"/);
});
