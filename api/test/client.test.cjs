'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../../postmortem.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');

function fixture(fetch, clipboard = { writeText: async () => {} }) {
  const ids = ['notes','report','generate-local','generate-ai','ai-consent','beta-code','generate-status','copy-status','copy','download'];
  const elements = Object.fromEntries(ids.map(id => {
    assert.match(html, new RegExp('id="' + id + '"'));
    const el = { value: '', textContent: '', checked: false, disabled: false, listeners: {},
      addEventListener(event, handler) { this.listeners[event] = handler; }, focus() {}, select() {} };
    return [id, el];
  }));
  const actions = [];
  const context = {
    document: {
      getElementById: id => elements[id],
      createElement: () => ({ click() { actions.push(this.download); }, remove() {} }),
      body: { append() {} }
    },
    navigator: { clipboard }, fetch, AbortController,
    setTimeout: () => 1, clearTimeout: () => {},
    Blob, URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} }
  };
  vm.runInNewContext(source, context);
  return { e: elements, actions };
}
test('local preview edits and downloads without network; copy includes edits', async () => {
  let copied;
  const { e, actions } = fixture(() => { throw new Error('network must not be called'); }, { writeText: async value => { copied = value; } });
  e.notes.value = '14:30 - Example deploy\nImpact: unknown';
  e['generate-local'].listeners.click();
  assert.match(e.report.value, /local preview/);
  assert.match(e.report.value, /14:30 - Example deploy/);
  e.report.value += '\nEdited by engineer';
  await e.copy.listeners.click();
  assert.match(copied, /Edited by engineer/);
  e.download.listeners.click();
  assert.deepEqual(actions, ['postmortem-draft.md']);
});
test('AI requires consent and access code; sends only sanitized input, returns editable Markdown', async () => {
  const calls = [];
  const { e } = fixture(async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ markdown: '# AI Draft' }) };
  });
  e.notes.value = 'Incident timeline has a verified synthetic rollback.';
  await e['generate-ai'].listeners.click();
  assert.equal(calls.length, 0);
  e['beta-code'].value = 'beta-test-code';
  await e['generate-ai'].listeners.click();
  assert.equal(calls.length, 0);
  e['ai-consent'].checked = true;
  await e['generate-ai'].listeners.click();
  assert.equal(calls[0].url, '/api/postmortem');
  assert.equal(calls[0].options.headers['X-Postmortem-Access-Code'], 'beta-test-code');
  assert.deepEqual(JSON.parse(calls[0].options.body), { notes: e.notes.value, consent: true });
  assert.equal(e.report.value, '# AI Draft');
  assert.equal(e['beta-code'].value, '');
  assert.equal(e['ai-consent'].checked, false);
});
test('unavailable model preserves the existing edited draft', async () => {
  const { e } = fixture(async () => ({ ok: false, json: async () => ({ message: 'AI unavailable' }) }));
  e.notes.value = 'Incident timeline has a verified synthetic rollback.';
  e['beta-code'].value = 'beta-test-code';
  e['ai-consent'].checked = true;
  e.report.value = 'Existing edits';
  await e['generate-ai'].listeners.click();
  assert.equal(e.report.value, 'Existing edits');
  assert.equal(e['generate-status'].textContent, 'AI unavailable');
  assert.equal(e['generate-ai'].disabled, false);
});
