import net from 'node:net';
import tls from 'node:tls';
import { randomId } from './crypto.mjs';

const INCOMPLETE = Symbol('INCOMPLETE');

const DEFAULT_DEMO_SITEKEY = {
  sitekey: 'vk_demo_public',
  secret: 'sk_demo_secret_change_me',
  name: 'Local Playground',
  allowedOrigins: ['*'],
  baseDifficulty: 15,
  stepUpThreshold: 35,
  allowDemoOverride: true,
  createdAt: new Date().toISOString(),
};

export function encodeRespCommand(args) {
  const parts = [Buffer.from(`*${args.length}\r\n`, 'ascii')];
  for (let i = 0; i < args.length; i++) {
    const item = args[i];
    const buf = Buffer.isBuffer(item) ? item : Buffer.from(String(item), 'utf8');
    parts.push(Buffer.from(`$${buf.length}\r\n`, 'ascii'), buf, Buffer.from('\r\n', 'ascii'));
  }
  return Buffer.concat(parts);
}

// Streaming RESP2 parser
export class RespParser {
  constructor() {
    this.buf = Buffer.alloc(0);
  }

  feed(chunk) {
    const incoming = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    this.buf = this.buf.length === 0 ? incoming : Buffer.concat([this.buf, incoming]);
    const results = [];

    while (this.buf.length > 0) {
      const parsed = this._parseAt(0);
      if (parsed === INCOMPLETE) break;
      this.buf = this.buf.subarray(parsed.nextOffset);
      results.push({ value: parsed.value, isError: parsed.isError });
    }

    return results;
  }

  _parseAt(offset) {
    if (offset >= this.buf.length) return INCOMPLETE;
    const crlf = this.buf.indexOf('\r\n', offset);
    if (crlf === -1) return INCOMPLETE;

    const prefix = this.buf[offset];
    const header = this.buf.subarray(offset + 1, crlf).toString('utf8');

    if (prefix === 0x2b) {
      return { value: header, isError: false, nextOffset: crlf + 2 };
    }
    if (prefix === 0x2d) {
      return { value: new Error(header), isError: true, nextOffset: crlf + 2 };
    }
    if (prefix === 0x3a) {
      return { value: Number(header), isError: false, nextOffset: crlf + 2 };
    }
    if (prefix === 0x24) {
      const len = Number(header);
      if (len === -1) return { value: null, isError: false, nextOffset: crlf + 2 };
      const start = crlf + 2;
      const end = start + len;
      if (end + 2 > this.buf.length) return INCOMPLETE;
      return {
        value: this.buf.subarray(start, end).toString('utf8'),
        isError: false,
        nextOffset: end + 2,
      };
    }
    if (prefix === 0x2a) {
      const count = Number(header);
      if (count === -1) return { value: null, isError: false, nextOffset: crlf + 2 };
      const arr = [];
      let cur = crlf + 2;
      for (let i = 0; i < count; i++) {
        const elem = this._parseAt(cur);
        if (elem === INCOMPLETE) return INCOMPLETE;
        arr.push(elem.value);
        cur = elem.nextOffset;
      }
      return { value: arr, isError: false, nextOffset: cur };
    }

    throw new Error(`Unexpected RESP2 prefix byte: 0x${prefix.toString(16)}`);
  }
}

// Built-in TCP client
export class RespRedisClient {
  constructor(urlStr = 'redis://127.0.0.1:6379') {
    const parsed = new URL(urlStr);
    this.useTls = parsed.protocol === 'rediss:';
    this.host = parsed.hostname || '127.0.0.1';
    this.port = parsed.port ? Number(parsed.port) : 6379;
    this.username = parsed.username ? decodeURIComponent(parsed.username) : null;
    this.password = parsed.password ? decodeURIComponent(parsed.password) : null;
    const dbSegment = (parsed.pathname || '').replace(/^\//, '');
    this.db = dbSegment && /^\d+$/.test(dbSegment) ? Number(dbSegment) : 0;

    this.socket = null;
    this.parser = new RespParser();
    this.queue = [];
    this.connectPromise = null;
  }

  async connect() {
    if (this.socket && !this.socket.destroyed) return;
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = new Promise((resolve, reject) => {
      const onError = (err) => {
        this._rejectAll(err);
        this.connectPromise = null;
        reject(err);
      };

      const sock = this.useTls
        ? tls.connect({ host: this.host, port: this.port, servername: this.host })
        : net.createConnection({ host: this.host, port: this.port });

      const onConnect = async () => {
        sock.off('error', onError);
        this.socket = sock;
        this.parser = new RespParser();

        sock.on('data', (chunk) => {
          let frames;
          try {
            frames = this.parser.feed(chunk);
          } catch (err) {
            this._rejectAll(err);
            sock.destroy();
            return;
          }
          for (const frame of frames) {
            const pending = this.queue.shift();
            if (!pending) continue;
            if (frame.isError) pending.reject(frame.value);
            else pending.resolve(frame.value);
          }
        });

        sock.on('error', (err) => this._rejectAll(err));
        sock.on('close', () => {
          this.socket = null;
          this.connectPromise = null;
          this._rejectAll(new Error('Redis connection closed'));
        });

        try {
          if (this.password) {
            if (this.username) {
              await this._sendRaw(['AUTH', this.username, this.password]);
            } else {
              await this._sendRaw(['AUTH', this.password]);
            }
          }
          if (this.db > 0) {
            await this._sendRaw(['SELECT', String(this.db)]);
          }
          resolve();
        } catch (err) {
          sock.destroy();
          this.socket = null;
          this.connectPromise = null;
          reject(err);
        }
      };

      sock.once('error', onError);
      sock.once(this.useTls ? 'secureConnect' : 'connect', onConnect);
    });

    return this.connectPromise;
  }

  _sendRaw(args) {
    return new Promise((resolve, reject) => {
      if (!this.socket || this.socket.destroyed) {
        reject(new Error('Redis socket not connected'));
        return;
      }
      this.queue.push({ resolve, reject });
      this.socket.write(encodeRespCommand(args));
    });
  }

  async sendCommand(...rawArgs) {
    const args = rawArgs.length === 1 && Array.isArray(rawArgs[0]) ? rawArgs[0] : rawArgs;
    await this.connect();
    return this._sendRaw(args);
  }

  async quit() {
    if (!this.socket || this.socket.destroyed) return;
    try {
      await this._sendRaw(['QUIT']);
    } catch {
      // Ignore close error
    } finally {
      if (this.socket && !this.socket.destroyed) {
        this.socket.end();
        this.socket.destroy();
      }
      this.socket = null;
      this.connectPromise = null;
    }
  }

  _rejectAll(err) {
    while (this.queue.length > 0) {
      this.queue.shift().reject(err);
    }
  }
}

export class RedisStore {
  constructor(options = {}) {
    this.prefix = options.prefix ?? 'voucha:';
    this.seedDemo = options.seedDemo !== false;
    this.ownsClient = !options.client;
    this.client = options.client || new RespRedisClient(options.url || process.env.REDIS_URL || 'redis://127.0.0.1:6379');
    this._initPromise = null;
  }

  _k(suffix) {
    return `${this.prefix}${suffix}`;
  }

  async _exec(...args) {
    const strArgs = args.map((a) => String(a));
    const c = this.client;

    if (typeof c.sendCommand === 'function') return c.sendCommand(strArgs);
    if (typeof c.call === 'function') return c.call(...strArgs);

    const cmd = strArgs[0].toLowerCase();
    const rest = strArgs.slice(1);
    if (typeof c[cmd] === 'function') return c[cmd](...rest);
    throw new Error(`Unsupported Redis command: ${strArgs[0]}`);
  }

  async init() {
    if (!this._initPromise) {
      this._initPromise = (async () => {
        if (this.seedDemo) {
          await this._exec(
            'HSETNX',
            this._k('sitekeys'),
            DEFAULT_DEMO_SITEKEY.sitekey,
            JSON.stringify(DEFAULT_DEMO_SITEKEY)
          );
        }
      })().catch((err) => {
        this._initPromise = null;
        throw err;
      });
    }
    return this._initPromise;
  }

  async consumeOnce(key, ttlMs = 300_000) {
    const px = Math.max(1000, Math.round(ttlMs));
    const res = await this._exec('SET', this._k(`consumed:${key}`), '1', 'PX', px, 'NX');
    return res === 'OK' || res === true;
  }

  async isConsumed(key) {
    const res = await this._exec('EXISTS', this._k(`consumed:${key}`));
    return Number(res) === 1;
  }

  async incrementIpRate(ip, windowMs = 60_000) {
    const safeIp = ip || 'unknown';
    const bucket = Math.floor(Date.now() / windowMs);
    const key = this._k(`rate:${safeIp}:${bucket}`);
    const count = Number(await this._exec('INCR', key));
    if (count === 1) {
      await this._exec('PEXPIRE', key, Math.max(2000, Math.round(windowMs * 2)));
    }
    return count;
  }

  async listSitekeys() {
    await this.init();
    const raw = await this._exec('HVALS', this._k('sitekeys'));
    if (!Array.isArray(raw)) return [];
    const list = [];
    for (const item of raw) {
      try {
        list.push(typeof item === 'string' ? JSON.parse(item) : item);
      } catch {
        // Skip invalid entry
      }
    }
    return list;
  }

  async getSitekey(sitekey) {
    await this.init();
    if (!sitekey) return null;
    const raw = await this._exec('HGET', this._k('sitekeys'), sitekey);
    if (!raw) return null;
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return null;
    }
  }

  async createSitekey({
    name = 'Untitled Site',
    allowedOrigins = ['*'],
    baseDifficulty = 15,
    stepUpThreshold = 35,
    allowDemoOverride = false,
  } = {}) {
    await this.init();
    const record = {
      sitekey: randomId('vk_', 12),
      secret: randomId('sk_', 20),
      name: String(name).trim() || 'Untitled Site',
      allowedOrigins: Array.isArray(allowedOrigins) && allowedOrigins.length > 0 ? allowedOrigins : ['*'],
      baseDifficulty: Math.max(10, Math.min(22, Number(baseDifficulty) || 15)),
      stepUpThreshold: Math.max(10, Math.min(85, Number(stepUpThreshold) || 35)),
      allowDemoOverride: Boolean(allowDemoOverride),
      createdAt: new Date().toISOString(),
    };
    await this._exec('HSET', this._k('sitekeys'), record.sitekey, JSON.stringify(record));
    return record;
  }

  async deleteSitekey(sitekey) {
    await this.init();
    const deleted = await this._exec('HDEL', this._k('sitekeys'), sitekey);
    return Number(deleted) > 0;
  }

  async incrementStat(field, delta = 1) {
    await this._exec('HINCRBY', this._k('stats'), field, Math.round(delta));
  }

  async recordEvent(event) {
    const entry = {
      id: randomId('ev_', 6),
      timestamp: new Date().toISOString(),
      ...event,
    };
    await this._exec('LPUSH', this._k('events'), JSON.stringify(entry));
    await this._exec('LTRIM', this._k('events'), 0, 99);
  }

  async getAnalytics() {
    await this.init();
    const [rawStats, sitekeyCountRaw, rawEvents] = await Promise.all([
      this._exec('HGETALL', this._k('stats')),
      this._exec('HLEN', this._k('sitekeys')),
      this._exec('LRANGE', this._k('events'), 0, 39),
    ]);

    const statsObj = {};
    if (Array.isArray(rawStats)) {
      for (let i = 0; i < rawStats.length; i += 2) {
        statsObj[rawStats[i]] = Number(rawStats[i + 1]) || 0;
      }
    } else if (rawStats && typeof rawStats === 'object') {
      for (const [k, v] of Object.entries(rawStats)) {
        statsObj[k] = Number(v) || 0;
      }
    }

    const challengesIssued = statsObj.challengesIssued || 0;
    const stepUpsTriggered = statsObj.stepUpsTriggered || 0;
    const verificationsPassed = statsObj.verificationsPassed || 0;
    const verificationsFailed = statsObj.verificationsFailed || 0;
    const siteverifyCalls = statsObj.siteverifyCalls || 0;
    const blockedBots = statsObj.blockedBots || 0;
    const totalSolveMs = statsObj.totalSolveMs || 0;
    const solveSamples = statsObj.solveSamples || 0;

    const avgSolveMs = solveSamples > 0 ? Math.round(totalSolveMs / solveSamples) : 0;
    const totalAttempts = verificationsPassed + verificationsFailed;
    const passRate = totalAttempts > 0 ? Number(((verificationsPassed / totalAttempts) * 100).toFixed(1)) : 100;
    const stepUpRate = challengesIssued > 0 ? Number(((stepUpsTriggered / challengesIssued) * 100).toFixed(1)) : 0;

    const recentEvents = [];
    if (Array.isArray(rawEvents)) {
      for (const item of rawEvents) {
        try {
          recentEvents.push(typeof item === 'string' ? JSON.parse(item) : item);
        } catch {
          // Skip invalid entry
        }
      }
    }

    return {
      challengesIssued,
      stepUpsTriggered,
      verificationsPassed,
      verificationsFailed,
      siteverifyCalls,
      blockedBots,
      totalSolveMs,
      solveSamples,
      avgSolveMs,
      passRate,
      stepUpRate,
      activeReplayKeys: 0,
      sitekeyCount: Number(sitekeyCountRaw) || 0,
      recentEvents,
    };
  }

  async close() {
    if (this.ownsClient && typeof this.client.quit === 'function') {
      await this.client.quit();
    }
  }
}
