'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSignup } = require('../src/validation.cjs');

test('accepts and normalizes a valid consenting signup', () => {
  assert.deepEqual(validateSignup({ email: ' User@Example.COM ', consent: true }), { ok: true, email: 'user@example.com' });
});
test('requires consent', () => {
  assert.equal(validateSignup({ email: 'test@example.com', consent: false }).ok, false);
});
test('rejects invalid input', () => {
  for (const value of [null, [], {}, { email: 'not-email', consent: true }, { email: 'a@example.com', consent: 'true' }]) {
    assert.equal(validateSignup(value).ok, false);
  }
});
test('honeypot silently handles automated submissions', () => {
  assert.deepEqual(validateSignup({ website: 'https://spam.example' }), { ok: true, honeypot: true });
});
