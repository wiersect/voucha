import {
  base64UrlDecode,
  base64UrlEncode,
  hasLeadingZeroBits,
  hmacSign,
  hmacVerify,
  randomId,
  sealJson,
  sha256Buffer,
  unsealJson,
} from './crypto.mjs';
import { checkPuzzleAlignment, generateJigsawPuzzle } from './puzzle.mjs';
import { assessRisk } from './risk.mjs';
import { MemoryStore } from './store.mjs';

export class Voucha {
  constructor(options = {}) {
    this.secret = options.secret || process.env.VOUCHA_SECRET || 'voucha_dev_master_secret_change_in_prod';
    this.defaultSitekey = options.sitekey || null;
    this.store = options.store || new MemoryStore({ seedDemo: !options.sitekey });
    this.challengeTtlMs = options.challengeTtlMs ?? 180_000;
    this.tokenTtlMs = options.tokenTtlMs ?? 120_000;
    this.baseDifficulty = options.baseDifficulty ?? 15;
    this.stepUpThreshold = options.stepUpThreshold ?? 35;
    this.allowDemoOverride = options.allowDemoOverride ?? false;
    this.strictBlockBots = options.strictBlockBots ?? true;
  }

  _resolveSiteConfig(sitekey) {
    if (this.store && sitekey) {
      const fromStore = this.store.getSitekey(sitekey);
      if (fromStore) return fromStore;
    }
    if (!sitekey || (this.defaultSitekey && sitekey === this.defaultSitekey)) {
      return {
        sitekey: this.defaultSitekey || 'vk_default',
        secret: this.secret,
        name: 'Default',
        baseDifficulty: this.baseDifficulty,
        stepUpThreshold: this.stepUpThreshold,
        allowDemoOverride: this.allowDemoOverride,
      };
    }
    return null;
  }

  createChallenge({ sitekey, telemetry = {}, clientIp = '127.0.0.1' } = {}) {
    const site = this._resolveSiteConfig(sitekey);
    if (!site) {
      return {
        error: 'INVALID_SITEKEY',
        message: 'Unknown or revoked sitekey',
      };
    }

    const recentIpChallenges = this.store.incrementIpRate(clientIp, 60_000);
    const risk = assessRisk(telemetry, {
      baseDifficulty: site.baseDifficulty,
      stepUpThreshold: site.stepUpThreshold,
      allowDemoOverride: site.allowDemoOverride,
      recentIpChallenges,
      strictBlockBots: this.strictBlockBots,
    });

    this.store.stats.challengesIssued += 1;

    if (risk.blocked) {
      this.store.stats.blockedBots += 1;
      this.store.recordEvent({
        type: 'challenge_blocked',
        sitekey: site.sitekey,
        mode: 'blocked',
        riskScore: risk.riskScore,
        status: 'blocked',
        reasons: risk.reasons,
      });
      return {
        error: 'BOT_DETECTED',
        message: 'Automated interaction blocked',
        riskTier: risk.tier,
      };
    }

    const challengeId = randomId('ch_', 12);
    const salt = randomId('', 16);
    const issuedAt = Date.now();
    const expiresAt = issuedAt + this.challengeTtlMs;

    let puzzlePublic = null;
    let expectedSliderX = null;

    if (risk.requirePuzzle) {
      this.store.stats.stepUpsTriggered += 1;
      const generated = generateJigsawPuzzle({ width: 300, height: 150 });
      expectedSliderX = generated.expectedSliderX;
      puzzlePublic = {
        backgroundDataUrl: generated.backgroundDataUrl,
        pieceDataUrl: generated.pieceDataUrl,
        canvasWidth: generated.canvasWidth,
        canvasHeight: generated.canvasHeight,
        pieceWidth: generated.pieceWidth,
      };
    }

    const challengeToken = sealJson(
      {
        challengeId,
        sitekey: site.sitekey,
        salt,
        difficulty: risk.difficulty,
        requirePuzzle: risk.requirePuzzle,
        expectedSliderX,
        tolerance: risk.tolerance,
        riskScore: risk.riskScore,
        riskTier: risk.tier,
        issuedAt,
        expiresAt,
      },
      this.secret
    );

    this.store.recordEvent({
      type: 'challenge_issued',
      sitekey: site.sitekey,
      mode: risk.requirePuzzle ? 'hybrid-stepup' : 'pow-checkbox',
      riskScore: risk.riskScore,
      status: 'issued',
      reasons: risk.reasons,
    });

    return {
      challengeId,
      algorithm: 'SHA-256',
      salt,
      difficulty: risk.difficulty,
      expiresAt,
      requirePuzzle: risk.requirePuzzle,
      riskTier: risk.tier,
      riskScore: risk.riskScore,
      challengeToken,
      puzzle: puzzlePublic,
    };
  }

  verifyChallenge({ challengeToken, powNonce, puzzleSolution, solveMs } = {}) {
    const state = unsealJson(challengeToken, this.secret);
    if (!state || !state.challengeId || !state.salt) {
      this.store.stats.verificationsFailed += 1;
      return { verified: false, error: 'INVALID_CHALLENGE_TOKEN' };
    }

    const now = Date.now();
    if (now > state.expiresAt) {
      this.store.stats.verificationsFailed += 1;
      return { verified: false, error: 'CHALLENGE_EXPIRED' };
    }

    const consumed = this.store.consumeOnce(`challenge:${state.challengeId}`, Math.max(5000, state.expiresAt - now + 30_000));
    if (!consumed) {
      this.store.stats.verificationsFailed += 1;
      return { verified: false, error: 'CHALLENGE_ALREADY_USED' };
    }

    const nonceStr = String(powNonce ?? '');
    if (!/^\d{1,16}$/.test(nonceStr)) {
      this.store.stats.verificationsFailed += 1;
      return { verified: false, error: 'INVALID_POW_NONCE' };
    }

    const digest = sha256Buffer(`${state.salt}:${nonceStr}`);
    if (!hasLeadingZeroBits(digest, state.difficulty)) {
      this.store.stats.verificationsFailed += 1;
      this.store.recordEvent({
        type: 'challenge_failed',
        sitekey: state.sitekey,
        mode: state.requirePuzzle ? 'hybrid-stepup' : 'pow-checkbox',
        riskScore: state.riskScore,
        status: 'failed',
        reasons: ['POW_INSUFFICIENT'],
      });
      return { verified: false, error: 'POW_VERIFICATION_FAILED' };
    }

    if (state.requirePuzzle) {
      const check = checkPuzzleAlignment({
        expectedSliderX: state.expectedSliderX,
        tolerance: state.tolerance ?? 6,
        solution: puzzleSolution,
      });
      if (!check.valid) {
        this.store.stats.verificationsFailed += 1;
        this.store.recordEvent({
          type: 'challenge_failed',
          sitekey: state.sitekey,
          mode: 'hybrid-stepup',
          riskScore: state.riskScore,
          status: 'failed',
          reasons: [check.reason || 'PUZZLE_FAILED'],
        });
        return { verified: false, error: check.reason || 'PUZZLE_VERIFICATION_FAILED' };
      }
    }

    const mode = state.requirePuzzle ? 'hybrid-stepup' : 'pow-checkbox';
    const issued = this.issueVerificationToken({
      sitekey: state.sitekey,
      challengeId: state.challengeId,
      riskScore: state.riskScore,
      mode,
    });

    this.store.stats.verificationsPassed += 1;
    const elapsed = Number.isFinite(Number(solveMs)) ? Math.max(0, Math.min(60_000, Number(solveMs))) : now - state.issuedAt;
    this.store.stats.totalSolveMs += elapsed;
    this.store.stats.solveSamples += 1;

    this.store.recordEvent({
      type: 'challenge_verified',
      sitekey: state.sitekey,
      mode,
      riskScore: state.riskScore,
      status: 'verified',
      solveMs: elapsed,
    });

    return {
      verified: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      mode,
      riskScore: state.riskScore,
    };
  }

  issueVerificationToken({
    sitekey = this.defaultSitekey || 'vk_demo_public',
    challengeId = randomId('ch_', 8),
    riskScore = 0,
    mode = 'pow-checkbox',
    ttlMs = this.tokenTtlMs,
    secret,
  } = {}) {
    const site = this._resolveSiteConfig(sitekey);
    const signingSecret = secret || (site ? site.secret : this.secret);
    const iat = Date.now();
    const exp = iat + ttlMs;

    const payload = {
      jti: randomId('vt_', 12),
      sub: challengeId,
      sk: sitekey,
      score: riskScore,
      mode,
      iat,
      exp,
    };

    const payloadB64 = base64UrlEncode(JSON.stringify(payload));
    const sigB64 = hmacSign(`vt_v1.${payloadB64}`, signingSecret);

    return {
      token: `vt_v1.${payloadB64}.${sigB64}`,
      expiresAt: exp,
      jti: payload.jti,
    };
  }

  siteverify({ token, response, secret, sitekey } = {}) {
    this.store.stats.siteverifyCalls += 1;
    const rawToken = token || response;

    if (typeof rawToken !== 'string' || !rawToken.trim()) {
      return { success: false, errorCodes: ['MISSING_INPUT_RESPONSE'] };
    }

    const parts = rawToken.trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'vt_v1') {
      return { success: false, errorCodes: ['INVALID_INPUT_RESPONSE'] };
    }

    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
    } catch {
      return { success: false, errorCodes: ['MALFORMED_TOKEN'] };
    }

    if (!payload || !payload.jti || !payload.sk || !payload.exp) {
      return { success: false, errorCodes: ['MALFORMED_TOKEN'] };
    }

    if (sitekey && payload.sk !== sitekey) {
      return { success: false, errorCodes: ['SITEKEY_MISMATCH'] };
    }

    const siteFromStore = this.store.getSitekey(payload.sk);
    const verifySecret = secret || (siteFromStore ? siteFromStore.secret : this.secret);

    if (secret && siteFromStore && siteFromStore.secret !== secret) {
      return { success: false, errorCodes: ['INVALID_INPUT_SECRET'] };
    }

    if (!hmacVerify(`vt_v1.${parts[1]}`, parts[2], verifySecret)) {
      return { success: false, errorCodes: ['INVALID_SIGNATURE'] };
    }

    const now = Date.now();
    if (now > payload.exp) {
      return { success: false, errorCodes: ['TOKEN_EXPIRED'] };
    }

    const fresh = this.store.consumeOnce(`verify:${payload.jti}`, Math.max(5000, payload.exp - now + 30_000));
    if (!fresh) {
      return { success: false, errorCodes: ['TOKEN_ALREADY_USED'] };
    }

    return {
      success: true,
      challengeTs: new Date(payload.iat).toISOString(),
      sitekey: payload.sk,
      mode: payload.mode,
      riskScore: payload.score,
      errorCodes: [],
    };
  }

  middleware(options = {}) {
    const field = options.field || 'voucha-token';
    return (req, res, next) => {
      const token =
        (req.body && req.body[field]) ||
        (req.headers && (req.headers['x-voucha-token'] || req.headers['X-Voucha-Token'])) ||
        '';
      const result = this.siteverify({
        token: Array.isArray(token) ? token[0] : token,
        secret: options.secret,
        sitekey: options.sitekey,
      });
      if (!result.success) {
        if (typeof res.status === 'function' && typeof res.json === 'function') {
          return res.status(403).json({ error: 'CAPTCHA_VERIFICATION_FAILED', ...result });
        }
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'CAPTCHA_VERIFICATION_FAILED', ...result }));
        return;
      }
      req.voucha = result;
      return next();
    };
  }

  // Async API
  async _resolveSiteConfigAsync(sitekey) {
    if (this.store && sitekey) {
      const fromStore = await this.store.getSitekey(sitekey);
      if (fromStore) return fromStore;
    }
    if (!sitekey || (this.defaultSitekey && sitekey === this.defaultSitekey)) {
      return {
        sitekey: this.defaultSitekey || 'vk_default',
        secret: this.secret,
        name: 'Default',
        baseDifficulty: this.baseDifficulty,
        stepUpThreshold: this.stepUpThreshold,
        allowDemoOverride: this.allowDemoOverride,
      };
    }
    return null;
  }

  async _incStatAsync(field, delta = 1) {
    if (typeof this.store.incrementStat === 'function') {
      await this.store.incrementStat(field, delta);
    } else if (this.store.stats) {
      this.store.stats[field] = (this.store.stats[field] || 0) + delta;
    }
  }

  async createChallengeAsync({ sitekey, telemetry = {}, clientIp = '127.0.0.1' } = {}) {
    const site = await this._resolveSiteConfigAsync(sitekey);
    if (!site) {
      return {
        error: 'INVALID_SITEKEY',
        message: 'Unknown or revoked sitekey',
      };
    }

    const recentIpChallenges = await this.store.incrementIpRate(clientIp, 60_000);
    const risk = assessRisk(telemetry, {
      baseDifficulty: site.baseDifficulty,
      stepUpThreshold: site.stepUpThreshold,
      allowDemoOverride: site.allowDemoOverride,
      recentIpChallenges,
      strictBlockBots: this.strictBlockBots,
    });

    await this._incStatAsync('challengesIssued', 1);

    if (risk.blocked) {
      await this._incStatAsync('blockedBots', 1);
      await this.store.recordEvent({
        type: 'challenge_blocked',
        sitekey: site.sitekey,
        mode: 'blocked',
        riskScore: risk.riskScore,
        status: 'blocked',
        reasons: risk.reasons,
      });
      return {
        error: 'BOT_DETECTED',
        message: 'Automated interaction blocked',
        riskTier: risk.tier,
      };
    }

    const challengeId = randomId('ch_', 12);
    const salt = randomId('', 16);
    const issuedAt = Date.now();
    const expiresAt = issuedAt + this.challengeTtlMs;

    let puzzlePublic = null;
    let expectedSliderX = null;

    if (risk.requirePuzzle) {
      await this._incStatAsync('stepUpsTriggered', 1);
      const generated = generateJigsawPuzzle({ width: 300, height: 150 });
      expectedSliderX = generated.expectedSliderX;
      puzzlePublic = {
        backgroundDataUrl: generated.backgroundDataUrl,
        pieceDataUrl: generated.pieceDataUrl,
        canvasWidth: generated.canvasWidth,
        canvasHeight: generated.canvasHeight,
        pieceWidth: generated.pieceWidth,
      };
    }

    const challengeToken = sealJson(
      {
        challengeId,
        sitekey: site.sitekey,
        salt,
        difficulty: risk.difficulty,
        requirePuzzle: risk.requirePuzzle,
        expectedSliderX,
        tolerance: risk.tolerance,
        riskScore: risk.riskScore,
        riskTier: risk.tier,
        issuedAt,
        expiresAt,
      },
      this.secret
    );

    await this.store.recordEvent({
      type: 'challenge_issued',
      sitekey: site.sitekey,
      mode: risk.requirePuzzle ? 'hybrid-stepup' : 'pow-checkbox',
      riskScore: risk.riskScore,
      status: 'issued',
      reasons: risk.reasons,
    });

    return {
      challengeId,
      algorithm: 'SHA-256',
      salt,
      difficulty: risk.difficulty,
      expiresAt,
      requirePuzzle: risk.requirePuzzle,
      riskTier: risk.tier,
      riskScore: risk.riskScore,
      challengeToken,
      puzzle: puzzlePublic,
    };
  }

  async verifyChallengeAsync({ challengeToken, powNonce, puzzleSolution, solveMs } = {}) {
    const state = unsealJson(challengeToken, this.secret);
    if (!state || !state.challengeId || !state.salt) {
      await this._incStatAsync('verificationsFailed', 1);
      return { verified: false, error: 'INVALID_CHALLENGE_TOKEN' };
    }

    const now = Date.now();
    if (now > state.expiresAt) {
      await this._incStatAsync('verificationsFailed', 1);
      return { verified: false, error: 'CHALLENGE_EXPIRED' };
    }

    const consumed = await this.store.consumeOnce(
      `challenge:${state.challengeId}`,
      Math.max(5000, state.expiresAt - now + 30_000)
    );
    if (!consumed) {
      await this._incStatAsync('verificationsFailed', 1);
      return { verified: false, error: 'CHALLENGE_ALREADY_USED' };
    }

    const nonceStr = String(powNonce ?? '');
    if (!/^\d{1,16}$/.test(nonceStr)) {
      await this._incStatAsync('verificationsFailed', 1);
      return { verified: false, error: 'INVALID_POW_NONCE' };
    }

    const digest = sha256Buffer(`${state.salt}:${nonceStr}`);
    if (!hasLeadingZeroBits(digest, state.difficulty)) {
      await this._incStatAsync('verificationsFailed', 1);
      await this.store.recordEvent({
        type: 'challenge_failed',
        sitekey: state.sitekey,
        mode: state.requirePuzzle ? 'hybrid-stepup' : 'pow-checkbox',
        riskScore: state.riskScore,
        status: 'failed',
        reasons: ['POW_INSUFFICIENT'],
      });
      return { verified: false, error: 'POW_VERIFICATION_FAILED' };
    }

    if (state.requirePuzzle) {
      const check = checkPuzzleAlignment({
        expectedSliderX: state.expectedSliderX,
        tolerance: state.tolerance ?? 6,
        solution: puzzleSolution,
      });
      if (!check.valid) {
        await this._incStatAsync('verificationsFailed', 1);
        await this.store.recordEvent({
          type: 'challenge_failed',
          sitekey: state.sitekey,
          mode: 'hybrid-stepup',
          riskScore: state.riskScore,
          status: 'failed',
          reasons: [check.reason || 'PUZZLE_FAILED'],
        });
        return { verified: false, error: check.reason || 'PUZZLE_VERIFICATION_FAILED' };
      }
    }

    const mode = state.requirePuzzle ? 'hybrid-stepup' : 'pow-checkbox';
    const issued = await this.issueVerificationTokenAsync({
      sitekey: state.sitekey,
      challengeId: state.challengeId,
      riskScore: state.riskScore,
      mode,
    });

    await this._incStatAsync('verificationsPassed', 1);
    const elapsed = Number.isFinite(Number(solveMs)) ? Math.max(0, Math.min(60_000, Number(solveMs))) : now - state.issuedAt;
    await this._incStatAsync('totalSolveMs', elapsed);
    await this._incStatAsync('solveSamples', 1);

    await this.store.recordEvent({
      type: 'challenge_verified',
      sitekey: state.sitekey,
      mode,
      riskScore: state.riskScore,
      status: 'verified',
      solveMs: elapsed,
    });

    return {
      verified: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      mode,
      riskScore: state.riskScore,
    };
  }

  async issueVerificationTokenAsync({
    sitekey = this.defaultSitekey || 'vk_demo_public',
    challengeId = randomId('ch_', 8),
    riskScore = 0,
    mode = 'pow-checkbox',
    ttlMs = this.tokenTtlMs,
    secret,
  } = {}) {
    const site = await this._resolveSiteConfigAsync(sitekey);
    const signingSecret = secret || (site ? site.secret : this.secret);
    const iat = Date.now();
    const exp = iat + ttlMs;

    const payload = {
      jti: randomId('vt_', 12),
      sub: challengeId,
      sk: sitekey,
      score: riskScore,
      mode,
      iat,
      exp,
    };

    const payloadB64 = base64UrlEncode(JSON.stringify(payload));
    const sigB64 = hmacSign(`vt_v1.${payloadB64}`, signingSecret);

    return {
      token: `vt_v1.${payloadB64}.${sigB64}`,
      expiresAt: exp,
      jti: payload.jti,
    };
  }

  async siteverifyAsync({ token, response, secret, sitekey } = {}) {
    await this._incStatAsync('siteverifyCalls', 1);
    const rawToken = token || response;

    if (typeof rawToken !== 'string' || !rawToken.trim()) {
      return { success: false, errorCodes: ['MISSING_INPUT_RESPONSE'] };
    }

    const parts = rawToken.trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'vt_v1') {
      return { success: false, errorCodes: ['INVALID_INPUT_RESPONSE'] };
    }

    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
    } catch {
      return { success: false, errorCodes: ['MALFORMED_TOKEN'] };
    }

    if (!payload || !payload.jti || !payload.sk || !payload.exp) {
      return { success: false, errorCodes: ['MALFORMED_TOKEN'] };
    }

    if (sitekey && payload.sk !== sitekey) {
      return { success: false, errorCodes: ['SITEKEY_MISMATCH'] };
    }

    const siteFromStore = await this.store.getSitekey(payload.sk);
    const verifySecret = secret || (siteFromStore ? siteFromStore.secret : this.secret);

    if (secret && siteFromStore && siteFromStore.secret !== secret) {
      return { success: false, errorCodes: ['INVALID_INPUT_SECRET'] };
    }

    if (!hmacVerify(`vt_v1.${parts[1]}`, parts[2], verifySecret)) {
      return { success: false, errorCodes: ['INVALID_SIGNATURE'] };
    }

    const now = Date.now();
    if (now > payload.exp) {
      return { success: false, errorCodes: ['TOKEN_EXPIRED'] };
    }

    const fresh = await this.store.consumeOnce(`verify:${payload.jti}`, Math.max(5000, payload.exp - now + 30_000));
    if (!fresh) {
      return { success: false, errorCodes: ['TOKEN_ALREADY_USED'] };
    }

    return {
      success: true,
      challengeTs: new Date(payload.iat).toISOString(),
      sitekey: payload.sk,
      mode: payload.mode,
      riskScore: payload.score,
      errorCodes: [],
    };
  }

  middlewareAsync(options = {}) {
    const field = options.field || 'voucha-token';
    return async (req, res, next) => {
      try {
        const token =
          (req.body && req.body[field]) ||
          (req.headers && (req.headers['x-voucha-token'] || req.headers['X-Voucha-Token'])) ||
          '';
        const result = await this.siteverifyAsync({
          token: Array.isArray(token) ? token[0] : token,
          secret: options.secret,
          sitekey: options.sitekey,
        });
        if (!result.success) {
          if (typeof res.status === 'function' && typeof res.json === 'function') {
            return res.status(403).json({ error: 'CAPTCHA_VERIFICATION_FAILED', ...result });
          }
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'CAPTCHA_VERIFICATION_FAILED', ...result }));
          return;
        }
        req.voucha = result;
        return next();
      } catch (err) {
        return next(err);
      }
    };
  }

  async fetchVerify(request, options = {}) {
    const field = options.field || 'voucha-token';
    let token = request.headers.get('x-voucha-token') || '';
    if (!token) {
      const ct = request.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const cloned = await request.clone().json().catch(() => ({}));
        token = cloned?.[field] || '';
      } else if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
        const form = await request.clone().formData().catch(() => null);
        token = form ? String(form.get(field) || '') : '';
      }
    }
    return this.siteverifyAsync({
      token,
      secret: options.secret,
      sitekey: options.sitekey,
    });
  }
}
