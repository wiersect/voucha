import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createVouchaServer } from '../server/app.mjs';

let app;
let baseUrl;

before(async () => {
  app = createVouchaServer({
    port: 0,
    host: '127.0.0.1',
    secret: 'integration-test-secret',
    adminKey: null,
    persistPath: null,
  });
  const bound = await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${bound.port}`;
});

after(async () => {
  if (app) await app.close();
});

test('GET /api/v1/health, /, /admin, and /dist/voucha-widget.min.js respond properly', async () => {
  const healthRes = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.service, 'voucha');

  const homeRes = await fetch(`${baseUrl}/`);
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.equal(homeHtml.includes('<voucha-widget'), true);

  const adminRes = await fetch(`${baseUrl}/admin`);
  assert.equal(adminRes.status, 200);
  const adminHtml = await adminRes.text();
  assert.equal(adminHtml.includes('Voucha Admin Dashboard'), true);

  const widgetRes = await fetch(`${baseUrl}/dist/voucha-widget.min.js`);
  assert.equal(widgetRes.status, 200);
  assert.equal((widgetRes.headers.get('content-type') || '').includes('javascript'), true);
  const widgetJs = await widgetRes.text();
  assert.equal(widgetJs.includes('voucha-widget'), true);
});

test('POST /api/v1/challenge initializes low-risk and step-up challenges without leaking expectedSliderX', async () => {
  const lowRes = await fetch(`${baseUrl}/api/v1/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sitekey: 'vk_demo_public',
      telemetry: { demoMode: 'low', dwellMs: 1200, pointerEvents: 18 },
    }),
  });
  assert.equal(lowRes.status, 200);
  const lowData = await lowRes.json();
  assert.equal(lowData.algorithm, 'SHA-256');
  assert.equal(lowData.requirePuzzle, false);
  assert.equal(lowData.puzzle, null);
  assert.equal(typeof lowData.challengeToken, 'string');

  const stepRes = await fetch(`${baseUrl}/api/v1/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sitekey: 'vk_demo_public',
      telemetry: { demoMode: 'stepup' },
    }),
  });
  assert.equal(stepRes.status, 200);
  const rawText = await stepRes.text();
  assert.equal(rawText.includes('expectedSliderX'), false);
  assert.equal(rawText.includes('targetX'), false);

  const stepData = JSON.parse(rawText);
  assert.equal(stepData.requirePuzzle, true);
  assert.equal(stepData.puzzle.canvasWidth, 300);
  assert.equal(stepData.puzzle.canvasHeight, 150);
  assert.equal(stepData.puzzle.pieceWidth, 62);
  assert.equal(stepData.puzzle.backgroundDataUrl.startsWith('data:image/png;base64,'), true);
  assert.equal(stepData.puzzle.pieceDataUrl.startsWith('data:image/png;base64,'), true);
});

test('POST /api/v1/siteverify rejects invalid tokens and enforces single-use on server-issued tokens', async () => {
  const missingRes = await fetch(`${baseUrl}/api/v1/siteverify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: 'sk_demo_secret_change_me' }),
  });
  const missingJson = await missingRes.json();
  assert.equal(missingJson.success, false);
  assert.equal(missingJson.errorCodes.includes('MISSING_INPUT_RESPONSE'), true);

  const issued = app.voucha.issueVerificationToken({
    sitekey: 'vk_demo_public',
    challengeId: 'ch_http_1',
    riskScore: 55,
    mode: 'hybrid-stepup',
  });

  const firstRes = await fetch(`${baseUrl}/api/v1/siteverify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      secret: 'sk_demo_secret_change_me',
      response: issued.token,
    }).toString(),
  });
  const firstJson = await firstRes.json();
  assert.equal(firstJson.success, true);
  assert.equal(firstJson.sitekey, 'vk_demo_public');
  assert.equal(firstJson.mode, 'hybrid-stepup');

  const replayRes = await fetch(`${baseUrl}/api/v1/siteverify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: 'sk_demo_secret_change_me',
      response: issued.token,
    }),
  });
  const replayJson = await replayRes.json();
  assert.equal(replayJson.success, false);
  assert.equal(replayJson.errorCodes.includes('TOKEN_ALREADY_USED'), true);
});

test('Admin sitekey CRUD & analytics endpoints work on local loopback', async () => {
  const createRes = await fetch(`${baseUrl}/api/v1/admin/sitekeys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Production App',
      baseDifficulty: 16,
      stepUpThreshold: 40,
    }),
  });
  assert.equal(createRes.status, 201);
  const { sitekey: created } = await createRes.json();
  assert.equal(created.sitekey.startsWith('vk_'), true);
  assert.equal(created.secret.startsWith('sk_'), true);

  const listRes = await fetch(`${baseUrl}/api/v1/admin/sitekeys`);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.sitekeys.some((s) => s.sitekey === created.sitekey), true);

  const statsRes = await fetch(`${baseUrl}/api/v1/admin/stats`);
  assert.equal(statsRes.status, 200);
  const stats = await statsRes.json();
  assert.equal(stats.challengesIssued >= 2, true);

  const delRes = await fetch(`${baseUrl}/api/v1/admin/sitekeys/${encodeURIComponent(created.sitekey)}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200);
  const delJson = await delRes.json();
  assert.equal(delJson.deleted, true);
});
