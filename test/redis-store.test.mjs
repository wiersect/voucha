import assert from 'node:assert/strict';
import net from 'node:net';
import test, { after, before } from 'node:test';
import { encodeRespCommand, RedisStore, RespParser } from '../core/redis-store.mjs';
import { createVouchaServer } from '../server/app.mjs';

function encodeBulk(val) {
  if (val === null || val === undefined) return Buffer.from('$-1\r\n', 'ascii');
  const buf = Buffer.from(String(val), 'utf8');
  return Buffer.concat([Buffer.from(`$${buf.length}\r\n`, 'ascii'), buf, Buffer.from('\r\n', 'ascii')]);
}

function encodeArray(items) {
  const parts = [Buffer.from(`*${items.length}\r\n`, 'ascii')];
  for (const item of items) parts.push(encodeBulk(item));
  return Buffer.concat(parts);
}

// Mock RESP2 TCP server
function createMockRedisServer() {
  const kv = new Map();
  const hashes = new Map();
  const lists = new Map();
  const sockets = new Set();

  const isExpired = (key) => {
    const entry = kv.get(key);
    if (!entry) return true;
    if (entry.exp !== null && Date.now() >= entry.exp) {
      kv.delete(key);
      return true;
    }
    return false;
  };

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    const parser = new RespParser();

    socket.on('data', (chunk) => {
      for (const frame of parser.feed(chunk)) {
        const args = frame.value;
        if (!Array.isArray(args) || args.length === 0) continue;
        const cmd = String(args[0]).toUpperCase();

        if (cmd === 'PING') {
          socket.write('+PONG\r\n');
        } else if (cmd === 'QUIT') {
          socket.write('+OK\r\n');
          socket.end();
        } else if (cmd === 'SET') {
          const [, key, val, ...rest] = args;
          let nx = false;
          let px = null;
          for (let i = 0; i < rest.length; i++) {
            const flag = String(rest[i]).toUpperCase();
            if (flag === 'NX') nx = true;
            else if (flag === 'PX') px = Number(rest[++i]);
          }
          if (nx && !isExpired(key)) {
            socket.write('$-1\r\n');
          } else {
            kv.set(key, { val: String(val), exp: px ? Date.now() + px : null });
            socket.write('+OK\r\n');
          }
        } else if (cmd === 'EXISTS') {
          socket.write(isExpired(args[1]) ? ':0\r\n' : ':1\r\n');
        } else if (cmd === 'INCR') {
          const key = args[1];
          const cur = isExpired(key) ? 0 : Number(kv.get(key).val) || 0;
          const next = cur + 1;
          kv.set(key, { val: String(next), exp: kv.get(key)?.exp ?? null });
          socket.write(`:${next}\r\n`);
        } else if (cmd === 'PEXPIRE') {
          const [, key, ms] = args;
          if (!isExpired(key)) {
            kv.get(key).exp = Date.now() + Number(ms);
            socket.write(':1\r\n');
          } else {
            socket.write(':0\r\n');
          }
        } else if (cmd === 'HSET' || cmd === 'HSETNX') {
          const [, key, field, val] = args;
          if (!hashes.has(key)) hashes.set(key, new Map());
          const h = hashes.get(key);
          if (cmd === 'HSETNX' && h.has(field)) {
            socket.write(':0\r\n');
          } else {
            const existed = h.has(field);
            h.set(field, String(val));
            socket.write(existed && cmd === 'HSET' ? ':0\r\n' : ':1\r\n');
          }
        } else if (cmd === 'HGET') {
          socket.write(encodeBulk(hashes.get(args[1])?.get(args[2]) ?? null));
        } else if (cmd === 'HVALS') {
          const h = hashes.get(args[1]);
          socket.write(encodeArray(h ? Array.from(h.values()) : []));
        } else if (cmd === 'HDEL') {
          const h = hashes.get(args[1]);
          socket.write(`:${h && h.delete(args[2]) ? 1 : 0}\r\n`);
        } else if (cmd === 'HLEN') {
          const h = hashes.get(args[1]);
          socket.write(`:${h ? h.size : 0}\r\n`);
        } else if (cmd === 'HINCRBY') {
          const [, key, field, delta] = args;
          if (!hashes.has(key)) hashes.set(key, new Map());
          const h = hashes.get(key);
          const next = (Number(h.get(field)) || 0) + Number(delta);
          h.set(field, String(next));
          socket.write(`:${next}\r\n`);
        } else if (cmd === 'HGETALL') {
          const h = hashes.get(args[1]);
          const flat = [];
          if (h) for (const [f, v] of h.entries()) flat.push(f, v);
          socket.write(encodeArray(flat));
        } else if (cmd === 'LPUSH') {
          const [, key, val] = args;
          if (!lists.has(key)) lists.set(key, []);
          const list = lists.get(key);
          list.unshift(String(val));
          socket.write(`:${list.length}\r\n`);
        } else if (cmd === 'LTRIM') {
          const [, key, start, stop] = args;
          lists.set(key, (lists.get(key) || []).slice(Number(start), Number(stop) + 1));
          socket.write('+OK\r\n');
        } else if (cmd === 'LRANGE') {
          const [, key, start, stop] = args;
          socket.write(encodeArray((lists.get(key) || []).slice(Number(start), Number(stop) + 1)));
        } else {
          socket.write(`-ERR unsupported command ${cmd}\r\n`);
        }
      }
    });
  });

  return {
    server,
    listen() {
      return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
      });
    },
    close() {
      for (const s of sockets) s.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

let mockRedis;
let redisUrl;

before(async () => {
  mockRedis = createMockRedisServer();
  const port = await mockRedis.listen();
  redisUrl = `redis://127.0.0.1:${port}`;
});

after(async () => {
  if (mockRedis) await mockRedis.close();
});

test('encodeRespCommand and RespParser handle UTF-8, nulls, errors, arrays, and split TCP chunks', () => {
  const wire = encodeRespCommand(['SET', 'voucha:utf8', 'hello-✓']);
  assert.equal(wire.toString('utf8'), '*3\r\n$3\r\nSET\r\n$11\r\nvoucha:utf8\r\n$9\r\nhello-✓\r\n');

  const parser = new RespParser();
  const full = Buffer.from('+OK\r\n:42\r\n$-1\r\n*2\r\n$4\r\nping\r\n$9\r\nhello-✓\r\n-ERR boom\r\n', 'utf8');
  const collected = [];
  for (let i = 0; i < full.length; i += 5) {
    collected.push(...parser.feed(full.subarray(i, i + 5)));
  }

  assert.equal(collected.length, 5);
  assert.deepEqual(collected[0], { value: 'OK', isError: false });
  assert.deepEqual(collected[1], { value: 42, isError: false });
  assert.deepEqual(collected[2], { value: null, isError: false });
  assert.deepEqual(collected[3], { value: ['ping', 'hello-✓'], isError: false });
  assert.equal(collected[4].isError, true);
  assert.equal(collected[4].value.message, 'ERR boom');
});

test('RedisStore performs atomic consumeOnce, rate limiting, sitekey CRUD, and analytics over TCP', async () => {
  const store = new RedisStore({ url: redisUrl, prefix: 'test1:' });
  try {
    assert.equal(await store.consumeOnce('replay-key-1', 60_000), true);
    assert.equal(await store.consumeOnce('replay-key-1', 60_000), false);
    assert.equal(await store.isConsumed('replay-key-1'), true);

    assert.equal(await store.incrementIpRate('10.0.0.1', 60_000), 1);
    assert.equal(await store.incrementIpRate('10.0.0.1', 60_000), 2);

    const demo = await store.getSitekey('vk_demo_public');
    assert.equal(demo?.sitekey, 'vk_demo_public');

    const created = await store.createSitekey({ name: 'Redis App ✓', baseDifficulty: 16 });
    assert.equal(created.sitekey.startsWith('vk_'), true);
    assert.equal((await store.getSitekey(created.sitekey))?.name, 'Redis App ✓');

    await store.incrementStat('challengesIssued', 3);
    await store.incrementStat('verificationsPassed', 2);
    await store.recordEvent({ type: 'challenge_verified', sitekey: created.sitekey, status: 'verified' });

    const analytics = await store.getAnalytics();
    assert.equal(analytics.challengesIssued, 3);
    assert.equal(analytics.verificationsPassed, 2);
    assert.equal(analytics.sitekeyCount, 2);
    assert.equal(analytics.recentEvents.length, 1);

    assert.equal(await store.deleteSitekey(created.sitekey), true);
    assert.equal(await store.getSitekey(created.sitekey), null);
  } finally {
    await store.close();
  }
});

test('RedisStore supports external ioredis-style client adapter via .call()', async () => {
  const seen = new Set();
  const mockIoRedis = {
    async call(cmd, ...args) {
      if (cmd === 'SET' && args.includes('NX')) {
        if (seen.has(args[0])) return null;
        seen.add(args[0]);
        return 'OK';
      }
      if (cmd === 'EXISTS') return seen.has(args[0]) ? 1 : 0;
      return 'OK';
    },
  };

  const store = new RedisStore({ client: mockIoRedis, prefix: 'ext:', seedDemo: false });
  assert.equal(await store.consumeOnce('abc', 5000), true);
  assert.equal(await store.consumeOnce('abc', 5000), false);
  assert.equal(await store.isConsumed('abc'), true);
});

test('createVouchaServer integrates RedisStore end-to-end for health, challenge init, and single-use siteverify', async () => {
  const app = createVouchaServer({
    port: 0,
    host: '127.0.0.1',
    secret: 'redis-server-secret',
    redisUrl,
  });
  const bound = await app.listen(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${bound.port}`;

  try {
    const health = await (await fetch(`${baseUrl}/api/v1/health`)).json();
    assert.equal(health.status, 'ok');
    assert.equal(health.storeBackend, 'redis');

    const challengeRes = await fetch(`${baseUrl}/api/v1/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sitekey: 'vk_demo_public', telemetry: { demoMode: 'stepup' } }),
    });
    assert.equal(challengeRes.status, 200);
    const raw = await challengeRes.text();
    assert.equal(raw.includes('expectedSliderX'), false);
    const ch = JSON.parse(raw);
    assert.equal(ch.requirePuzzle, true);

    const badVerify = await app.voucha.verifyChallengeAsync({ challengeToken: 'v1.bad.token.sig', powNonce: 0 });
    assert.equal(badVerify.verified, false);
    assert.equal(badVerify.error, 'INVALID_CHALLENGE_TOKEN');

    const issued = await app.voucha.issueVerificationTokenAsync({
      sitekey: 'vk_demo_public',
      challengeId: 'ch_redis_1',
      mode: 'hybrid-stepup',
      riskScore: 52,
    });

    const first = await (
      await fetch(`${baseUrl}/api/v1/siteverify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: 'sk_demo_secret_change_me', response: issued.token }),
      })
    ).json();
    assert.equal(first.success, true);
    assert.equal(first.mode, 'hybrid-stepup');

    const replay = await (
      await fetch(`${baseUrl}/api/v1/siteverify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: 'sk_demo_secret_change_me', response: issued.token }),
      })
    ).json();
    assert.equal(replay.success, false);
    assert.equal(replay.errorCodes.includes('TOKEN_ALREADY_USED'), true);
  } finally {
    await app.close();
  }
});
