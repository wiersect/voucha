import fs from 'node:fs';
import { randomId } from './crypto.mjs';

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

export class MemoryStore {
  constructor(options = {}) {
    this.persistPath = options.persistPath ?? null;
    this.consumed = new Map();
    this.ipWindows = new Map();
    this.sitekeys = new Map();
    this.stats = {
      challengesIssued: 0,
      stepUpsTriggered: 0,
      verificationsPassed: 0,
      verificationsFailed: 0,
      siteverifyCalls: 0,
      blockedBots: 0,
      totalSolveMs: 0,
      solveSamples: 0,
    };
    this.recentEvents = [];

    if (this.persistPath) {
      this._loadFromDisk();
    }

    if (options.seedDemo !== false && !this.sitekeys.has(DEFAULT_DEMO_SITEKEY.sitekey)) {
      this.sitekeys.set(DEFAULT_DEMO_SITEKEY.sitekey, { ...DEFAULT_DEMO_SITEKEY });
    }
  }

  consumeOnce(key, ttlMs = 300_000) {
    const now = Date.now();
    this._sweepExpired(now);
    const existing = this.consumed.get(key);
    if (existing !== undefined && existing > now) return false;
    this.consumed.set(key, now + Math.max(1000, ttlMs));
    return true;
  }

  isConsumed(key) {
    const exp = this.consumed.get(key);
    return exp !== undefined && exp > Date.now();
  }

  incrementIpRate(ip, windowMs = 60_000) {
    const key = ip || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = this.ipWindows.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);
    active.push(now);
    this.ipWindows.set(key, active);
    if (this.ipWindows.size > 2000) {
      for (const [k, list] of this.ipWindows.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.ipWindows.delete(k);
        }
      }
    }
    return active.length;
  }

  listSitekeys() {
    return Array.from(this.sitekeys.values());
  }

  getSitekey(sitekey) {
    return this.sitekeys.get(sitekey) || null;
  }

  findSitekeyBySecret(secret) {
    for (const rec of this.sitekeys.values()) {
      if (rec.secret === secret) return rec;
    }
    return null;
  }

  createSitekey({
    name = 'Untitled Site',
    allowedOrigins = ['*'],
    baseDifficulty = 15,
    stepUpThreshold = 35,
    allowDemoOverride = false,
  } = {}) {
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
    this.sitekeys.set(record.sitekey, record);
    this._saveToDisk();
    return record;
  }

  deleteSitekey(sitekey) {
    const deleted = this.sitekeys.delete(sitekey);
    if (deleted) this._saveToDisk();
    return deleted;
  }

  recordEvent(event) {
    const entry = {
      id: randomId('ev_', 6),
      timestamp: new Date().toISOString(),
      ...event,
    };
    this.recentEvents.unshift(entry);
    if (this.recentEvents.length > 100) this.recentEvents.length = 100;
    this._saveToDisk();
  }

  getAnalytics() {
    const avgSolveMs =
      this.stats.solveSamples > 0 ? Math.round(this.stats.totalSolveMs / this.stats.solveSamples) : 0;
    const totalAttempts = this.stats.verificationsPassed + this.stats.verificationsFailed;
    const passRate = totalAttempts > 0 ? Number(((this.stats.verificationsPassed / totalAttempts) * 100).toFixed(1)) : 100;
    const stepUpRate =
      this.stats.challengesIssued > 0
        ? Number(((this.stats.stepUpsTriggered / this.stats.challengesIssued) * 100).toFixed(1))
        : 0;

    return {
      ...this.stats,
      avgSolveMs,
      passRate,
      stepUpRate,
      activeReplayKeys: this.consumed.size,
      sitekeyCount: this.sitekeys.size,
      recentEvents: this.recentEvents.slice(0, 40),
    };
  }

  _sweepExpired(now) {
    if (this.consumed.size < 256) return;
    for (const [k, exp] of this.consumed.entries()) {
      if (exp <= now) this.consumed.delete(k);
    }
  }

  _loadFromDisk() {
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      if (Array.isArray(raw.sitekeys)) {
        for (const sk of raw.sitekeys) {
          if (sk && sk.sitekey && sk.secret) this.sitekeys.set(sk.sitekey, sk);
        }
      }
      if (raw.stats && typeof raw.stats === 'object') {
        this.stats = { ...this.stats, ...raw.stats };
      }
      if (Array.isArray(raw.recentEvents)) {
        this.recentEvents = raw.recentEvents.slice(0, 100);
      }
    } catch {
      // Ignore corrupt local file
    }
  }

  _saveToDisk() {
    if (!this.persistPath) return;
    try {
      const payload = {
        sitekeys: this.listSitekeys(),
        stats: this.stats,
        recentEvents: this.recentEvents.slice(0, 100),
      };
      fs.writeFileSync(this.persistPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Ignore write error
    }
  }
}
