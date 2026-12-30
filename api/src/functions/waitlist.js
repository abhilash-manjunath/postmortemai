'use strict';
const { app } = require('@azure/functions');
const { TableClient } = require('@azure/data-tables');
const { createHash } = require('node:crypto');
const { validateSignup } = require('../validation.cjs');

let tableReady;
function response(status, message) {
  return { status, jsonBody: { message }, headers: { 'Cache-Control': 'no-store' } };
}
async function table() {
  const connectionString = process.env.WAITLIST_STORAGE_CONNECTION_STRING;
  if (!connectionString) return null;
  const client = TableClient.fromConnectionString(connectionString, 'PostmortemWaitlist');
  if (!tableReady) {
    tableReady = client.createTable().catch((error) => {
      if (error.statusCode !== 409) { tableReady = undefined; throw error; }
    });
  }
  await tableReady;
  return client;
}
app.http('waitlist', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'waitlist',
  handler: async (request, context) => {
    try {
      const contentType = request.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) return response(415, 'Send JSON.');
      const raw = await request.text();
      if (raw.length > 2048) return response(413, 'Request too large.');
      let data;
      try { data = JSON.parse(raw); } catch { return response(400, 'Invalid JSON.'); }
      const result = validateSignup(data);
      if (!result.ok) return response(400, result.message);
      if (result.honeypot) return response(200, 'Thanks for your interest!');
      const client = await table();
      if (!client) return response(503, 'Registrations are temporarily unavailable.');
      const rowKey = createHash('sha256').update(result.email).digest('hex');
      try {
        await client.createEntity({
          partitionKey: 'signup',
          rowKey,
          email: result.email,
          createdAt: new Date().toISOString(),
          consent: true
        });
      } catch (error) {
        if (error.statusCode === 409) return response(200, 'You are already on the waitlist!');
        throw error;
      }
      return response(201, 'You are on the waitlist. Thanks for joining!');
    } catch (error) {
      context.error('Waitlist request failed', { statusCode: error.statusCode || 500 });
      return response(503, 'We could not save your registration. Please try again later.');
    }
  }
});
