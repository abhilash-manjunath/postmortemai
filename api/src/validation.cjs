'use strict';
const EMAIL_RE = /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[^\s@<>]{2,}$/;
function validateSignup(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, message: 'Invalid request.' };
  if (typeof value.website === 'string' && value.website.trim()) return { ok: true, honeypot: true };
  const email = typeof value.email === 'string' ? value.email.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, message: 'Enter a valid email address.' };
  if (value.consent !== true) return { ok: false, message: 'Please agree to receive early-access updates.' };
  return { ok: true, email };
}
module.exports = { validateSignup };
