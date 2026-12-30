'use strict';
const { app } = require('@azure/functions');
const { makeWaitlistHandler } = require('../waitlist.cjs');
app.http('waitlist', {
  methods: ['POST'], authLevel: 'anonymous', route: 'waitlist',
  handler: makeWaitlistHandler()
});
