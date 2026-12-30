'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { makeWaitlistHandler } = require('./waitlist.cjs');
const { makeHandler } = require('./postmortem.cjs');
const { makePaidHandler } = require('./paid.cjs');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY'
};
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/api-docs.html': ['api-docs.html', 'text/html; charset=utf-8'],
  '/api-docs.js': ['api-docs.js', 'text/javascript; charset=utf-8'],
  '/postmortem.js': ['postmortem.js', 'text/javascript; charset=utf-8'],
  '/openapi.json': ['openapi.json', 'application/json; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml']
};
const json = (status, message) => ({ status, jsonBody: { message }, headers: { 'Cache-Control': 'no-store' } });

function writeJson(res, result, extra = {}) {
  const body = Buffer.from(JSON.stringify(result.jsonBody));
  res.writeHead(result.status, {
    ...SECURITY_HEADERS, 'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length, ...result.headers, ...extra
  });
  res.end(body);
}

// Bound the incoming stream before allocating or parsing it. Close oversized
// connections rather than buffering the rest. Never log request bodies/headers.
function boundedBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0, done = false;
    const finish = value => { if (!done) { done = true; resolve(value); } };
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      req.on('error', () => {}); req.resume(); finish(null); return;
    }
    req.on('data', chunk => {
      if (done) return;
      total += chunk.length;
      if (total > limit) { chunks.length = 0; finish(null); return; }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!done) finish(Buffer.concat(chunks, total).toString('utf8')); });
    req.on('error', error => { if (!done) { done = true; reject(error); } });
    req.on('aborted', () => { if (!done) { done = true; reject(new Error('Request aborted')); } });
  });
}
function createServer({ staticRoot = path.resolve(__dirname, '../..'),
  waitlist = makeWaitlistHandler(), beta = makeHandler(),
  developer = makePaidHandler(), usage = makePaidHandler({ usageOnly: true }) } = {}) {
  const assets = new Map(Object.entries(FILES).map(([url, [file, type]]) =>
    [url, { body: fs.readFileSync(path.join(staticRoot, file)), type }]));
  const routes = new Map([
    ['/api/waitlist', { method: 'POST', limit: 2048, handler: waitlist }],
    ['/api/postmortem', { method: 'POST', limit: 50000, handler: beta }],
    ['/api/v1/postmortem', { method: 'POST', limit: 50000, handler: developer }],
    ['/api/v1/usage', { method: 'GET', limit: 0, handler: usage }]
  ]);
  let ready = true;
  const server = http.createServer({ requestTimeout: 30000, headersTimeout: 10000, maxHeaderSize: 16384 }, async (req, res) => {
    try {
      const url = (req.url || '').split('?')[0];
      if (url === '/healthz' || url === '/readyz') {
        if (req.method !== 'GET') { req.resume(); return writeJson(res, json(405, 'Method not allowed.'), { Allow: 'GET' }); }
        req.resume();
        const healthy = url === '/healthz' || ready;
        return writeJson(res, { status: healthy ? 200 : 503, jsonBody: { status: healthy ? 'ok' : 'draining' } });
      }
      const route = routes.get(url);
      if (route) {
        if (req.method !== route.method) { req.resume(); return writeJson(res, json(405, 'Method not allowed.'), { Allow: route.method }); }
        if (!ready) { req.resume(); return writeJson(res, json(503, 'Server is draining.'), { Connection: 'close' }); }
        const raw = await boundedBody(req, route.limit);
        if (raw === null) return writeJson(res, json(413, 'Request too large.'), { Connection: 'close' });
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers)) {
          if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const result = await route.handler({ headers, text: async () => raw });
        if (!res.destroyed) writeJson(res, result);
        return;
      }
      const asset = assets.get(url);
      req.resume();
      if (!asset) return writeJson(res, json(404, 'Not found.'));
      if (req.method !== 'GET' && req.method !== 'HEAD') return writeJson(res, json(405, 'Method not allowed.'), { Allow: 'GET, HEAD' });
      res.writeHead(200, {
        ...SECURITY_HEADERS, 'Cache-Control': 'no-cache',
        'Content-Type': asset.type, 'Content-Length': asset.body.length
      });
      res.end(req.method === 'HEAD' ? undefined : asset.body);
    } catch {
      if (!res.destroyed && !res.headersSent) writeJson(res, json(500, 'Unexpected server error.'));
      else if (!res.destroyed) res.destroy();
    }
  });
  server.keepAliveTimeout = 5000;
  return { server, drain: () => { ready = false; } };
}
if (require.main === module) {
  const port = Number(process.env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
  const host = process.env.HOST || '0.0.0.0';
  const { server, drain } = createServer();
  server.listen(port, host, () => console.log('PostmortemAI HTTP server ready on port ' + port));
  let stopping = false;
  function shutdown() {
    if (stopping) return;
    stopping = true;
    drain();
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => { server.closeAllConnections(); process.exit(1); }, 35000).unref();
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
module.exports = { createServer };
