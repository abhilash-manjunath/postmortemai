'use strict';
const { app } = require('@azure/functions');
const { makeHandler } = require('../postmortem.cjs');

app.http('postmortem', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'postmortem',
  handler: makeHandler()
});
