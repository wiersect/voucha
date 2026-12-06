import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RedisStore } from '../core/redis-store.mjs';
import { MemoryStore } from '../core/store.mjs';
import { Voucha } from '../core/voucha.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendFile(res, filePath, contentType, extraHeaders = {}) {
  if (!fs.existsSync(filePath)) {
    sendJson(res, 404, { error: 'NOT_FOUND' });
    return;
  }
  const content = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    ...extraHeaders,
  });
  res.end(content);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('PAYLOAD_TOO_LARGE'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!raw.trim()) {
        resolve({});
        return;
      }
      if (ct.includes('application/x-www-form-urlencoded')) {
        resolve(Object.fromEntries(new URLSearchParams(raw).entries()));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('INVALID_JSON'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function isLoopbackIp(ip) {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

export function createVouchaServer(options = {}) {
  const startedAt = Date.now();
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 3000;
  const adminKey = options.adminKey !== undefined ? options.adminKey : process.env.VOUCHA_ADMIN_KEY || null;
  const redisUrl = options.redisUrl !== undefined ? options.redisUrl : process.env.REDIS_URL || null;

  const store =
    options.voucha?.store ||
    options.store ||
    (redisUrl ? new RedisStore({ url: redisUrl }) : new MemoryStore({ persistPath: options.persistPath ?? null }));
  const storeBackend = store.constructor?.name === 'RedisStore' ? 'redis' : 'memory';
  const voucha =
    options.voucha ||
    new Voucha({
      secret: options.secret || process.env.VOUCHA_SECRET,
      store,
    });

  const publicCors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Voucha-Token',
  };

  function checkAdminAuth(req) {
    if (adminKey) {
      const provided = String(req.headers['x-admin-key'] || '');
      return provided.length > 0 && provided === adminKey;
    }
    return isLoopbackIp(req.socket?.remoteAddress || '');
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204, publicCors);
      res.end();
      return;
    }

    try {
      // Static assets
      if (method === 'GET' && pathname === '/') {
        sendFile(res, path.join(ROOT_DIR, 'dashboard', 'playground.html'), 'text/html; charset=utf-8');
        return;
      }

      if (method === 'GET' && pathname === '/admin') {
        sendFile(res, path.join(ROOT_DIR, 'dashboard', 'admin.html'), 'text/html; charset=utf-8');
        return;
      }

      if (method === 'GET' && (pathname === '/dist/voucha-widget.min.js' || pathname === '/dist/voucha-widget.js')) {
        const distPath = path.join(ROOT_DIR, pathname.slice(1));
        const fallbackSrc = path.join(ROOT_DIR, 'widget', 'voucha-widget.js');
        const target = fs.existsSync(distPath) ? distPath : fallbackSrc;
        sendFile(res, target, 'application/javascript; charset=utf-8', {
          ...publicCors,
          'Cache-Control': 'public, max-age=300',
        });
        return;
      }

      // Public endpoints
      if (method === 'GET' && pathname === '/api/v1/health') {
        sendJson(
          res,
          200,
          {
            status: 'ok',
            service: 'voucha',
            version: '0.1.0',
            storeBackend,
            uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          },
          publicCors
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/challenge') {
        const body = await readRequestBody(req);
        const result = await voucha.createChallengeAsync({
          sitekey: body.sitekey,
          telemetry: body.telemetry,
          clientIp: getClientIp(req),
        });
        const status = result.error ? (result.error === 'BOT_DETECTED' ? 403 : 400) : 200;
        sendJson(res, status, result, publicCors);
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/challenge/verify') {
        const body = await readRequestBody(req);
        const result = await voucha.verifyChallengeAsync({
          challengeToken: body.challengeToken,
          powNonce: body.powNonce,
          puzzleSolution: body.puzzleSolution,
          solveMs: body.solveMs,
          clientIp: getClientIp(req),
        });
        sendJson(res, result.verified ? 200 : 400, result, publicCors);
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/siteverify') {
        const body = await readRequestBody(req);
        const result = await voucha.siteverifyAsync({
          token: body.token || body.response || body['voucha-token'],
          secret: body.secret,
          sitekey: body.sitekey,
          remoteip: body.remoteip || getClientIp(req),
        });
        sendJson(res, 200, result, publicCors);
        return;
      }

      if (method === 'POST' && pathname === '/api/v1/demo/submit') {
        const body = await readRequestBody(req);
        const token = body['voucha-token'] || body.token || '';
        const sitekey = body.sitekey || 'vk_demo_public';
        const site = await store.getSitekey(sitekey);
        const verifyResult = await voucha.siteverifyAsync({
          token,
          secret: site ? site.secret : undefined,
          sitekey,
          remoteip: getClientIp(req),
        });
        sendJson(
          res,
          verifyResult.success ? 200 : 403,
          {
            accepted: verifyResult.success,
            message: verifyResult.success
              ? 'Form verified by Voucha backend (/siteverify)!'
              : 'CAPTCHA verification failed or token already used.',
            submittedEmail: body.email || null,
            siteverify: verifyResult,
          },
          publicCors
        );
        return;
      }

      // Admin endpoints
      if (pathname.startsWith('/api/v1/admin/')) {
        if (!checkAdminAuth(req)) {
          sendJson(res, 401, { error: 'UNAUTHORIZED', message: 'Valid x-admin-key header required' });
          return;
        }

        if (method === 'GET' && pathname === '/api/v1/admin/stats') {
          const analytics = await store.getAnalytics();
          sendJson(res, 200, {
            authMode: adminKey ? 'admin-key' : 'local-dev',
            storeBackend,
            ...analytics,
          });
          return;
        }

        if (method === 'GET' && pathname === '/api/v1/admin/sitekeys') {
          const sitekeys = await store.listSitekeys();
          sendJson(res, 200, {
            authMode: adminKey ? 'admin-key' : 'local-dev',
            sitekeys,
          });
          return;
        }

        if (method === 'POST' && pathname === '/api/v1/admin/sitekeys') {
          const body = await readRequestBody(req);
          const created = await store.createSitekey({
            name: body.name,
            allowedOrigins: body.allowedOrigins,
            baseDifficulty: body.baseDifficulty,
            stepUpThreshold: body.stepUpThreshold,
            allowDemoOverride: body.allowDemoOverride,
          });
          sendJson(res, 201, { sitekey: created });
          return;
        }

        if (method === 'DELETE' && pathname.startsWith('/api/v1/admin/sitekeys/')) {
          const key = decodeURIComponent(pathname.slice('/api/v1/admin/sitekeys/'.length));
          if (key === 'vk_demo_public') {
            sendJson(res, 400, { error: 'CANNOT_DELETE_DEMO_SITEKEY' });
            return;
          }
          const deleted = await store.deleteSitekey(key);
          sendJson(res, deleted ? 200 : 404, { deleted, sitekey: key });
          return;
        }
      }

      sendJson(res, 404, { error: 'NOT_FOUND', path: pathname });
    } catch (err) {
      const code = err?.statusCode || 500;
      sendJson(res, code, { error: err?.message || 'INTERNAL_SERVER_ERROR' });
    }
  });

  return {
    server,
    voucha,
    store,
    listen(customPort = port, customHost = host) {
      return new Promise((resolve) => {
        server.listen(customPort, customHost, () => {
          const addr = server.address();
          resolve({
            host: customHost,
            port: typeof addr === 'object' && addr ? addr.port : customPort,
          });
        });
      });
    },
    async close() {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      if (typeof store.close === 'function') {
        await store.close();
      }
    },
  };
}
