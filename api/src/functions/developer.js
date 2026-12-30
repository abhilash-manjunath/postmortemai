'use strict';
const { app } = require('@azure/functions');
const { makePaidHandler } = require('../paid.cjs');
app.http('developerPostmortem', {
  methods: ['POST'], authLevel: 'anonymous', route: 'v1/postmortem',
  handler: makePaidHandler()
});
app.http('developerUsage', {
  methods: ['GET'], authLevel: 'anonymous', route: 'v1/usage',
  handler: makePaidHandler({ usageOnly: true })
});
