import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPuzzleAlignment, generateJigsawPuzzle } from '../core/puzzle.mjs';
import { assessRisk } from '../core/risk.mjs';
import { MemoryStore } from '../core/store.mjs';
import { Voucha } from '../core/voucha.mjs';

test('assessRisk classifies clean humans, suspicious signals, bots, and demo overrides', () => {
  const clean = assessRisk(
    { webdriver: false, dwellMs: 1400, pointerEvents: 24, pointerEntropy: 0.45 },
    { baseDifficulty: 15, stepUpThreshold: 35 }
  );
  assert.equal(clean.tier, 'low');
  assert.equal(clean.requirePuzzle, false);
  assert.equal(clean.difficulty, 15);
  assert.equal(clean.blocked, false);

  const suspicious = assessRisk(
    { webdriver: true, dwellMs: 900, pointerEvents: 10, pointerEntropy: 0.3 },
    { baseDifficulty: 15, stepUpThreshold: 35 }
  );
  assert.equal(suspicious.tier, 'medium');
  assert.equal(suspicious.requirePuzzle, true);
  assert.equal(suspicious.difficulty, 16);

  const bot = assessRisk(
    { honeypotFilled: true, webdriver: true, dwellMs: 20, pointerEvents: 0 },
    { baseDifficulty: 15, stepUpThreshold: 35 }
  );
  assert.equal(bot.tier, 'bot');
  assert.equal(bot.blocked, true);

  const demoStepUp = assessRisk({ demoMode: 'stepup' }, { allowDemoOverride: true });
  assert.equal(demoStepUp.requirePuzzle, true);
  assert.equal(demoStepUp.tier, 'medium');

  const demoIgnored = assessRisk(
    { demoMode: 'stepup', dwellMs: 1500, pointerEvents: 20, pointerEntropy: 0.4 },
    { allowDemoOverride: false }
  );
  assert.equal(demoIgnored.requirePuzzle, false);
});

test('generateJigsawPuzzle produces valid RGBA PNG binaries with exact IHDR dimensions', () => {
  const puzzle = generateJigsawPuzzle({ width: 300, height: 150 });

  assert.equal(puzzle.canvasWidth, 300);
  assert.equal(puzzle.canvasHeight, 150);
  assert.equal(puzzle.pieceWidth, 62);
  assert.equal(puzzle.expectedSliderX >= 0 && puzzle.expectedSliderX <= 300 - 62, true);
  assert.equal(puzzle.backgroundDataUrl.startsWith('data:image/png;base64,'), true);
  assert.equal(puzzle.pieceDataUrl.startsWith('data:image/png;base64,'), true);

  const bgBuf = Buffer.from(puzzle.backgroundDataUrl.replace('data:image/png;base64,', ''), 'base64');
  const pieceBuf = Buffer.from(puzzle.pieceDataUrl.replace('data:image/png;base64,', ''), 'base64');

  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(bgBuf.subarray(0, 8), pngSig);
  assert.deepEqual(pieceBuf.subarray(0, 8), pngSig);

  assert.equal(bgBuf.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(bgBuf.readUInt32BE(16), 300);
  assert.equal(bgBuf.readUInt32BE(20), 150);

  assert.equal(pieceBuf.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(pieceBuf.readUInt32BE(16), 62);
  assert.equal(pieceBuf.readUInt32BE(20), 150);
});

test('checkPuzzleAlignment validates tolerance and human drag timing deterministically', () => {
  const pass = checkPuzzleAlignment({
    expectedSliderX: 150,
    tolerance: 6,
    solution: { sliderX: 153, durationMs: 820, pointsCount: 16, yVariance: 2.1 },
  });
  assert.equal(pass.valid, true);
  assert.equal(pass.deltaX, 3);

  const misaligned = checkPuzzleAlignment({
    expectedSliderX: 150,
    tolerance: 6,
    solution: { sliderX: 120, durationMs: 900, pointsCount: 14 },
  });
  assert.equal(misaligned.valid, false);
  assert.equal(misaligned.reason, 'PUZZLE_MISALIGNED');

  const roboticFast = checkPuzzleAlignment({
    expectedSliderX: 150,
    tolerance: 6,
    solution: { sliderX: 150, durationMs: 12, pointsCount: 10 },
  });
  assert.equal(roboticFast.valid, false);
  assert.equal(roboticFast.reason, 'PUZZLE_TIMING_ANOMALY');

  const shortTrail = checkPuzzleAlignment({
    expectedSliderX: 150,
    tolerance: 6,
    solution: { sliderX: 150, durationMs: 600, pointsCount: 1 },
  });
  assert.equal(shortTrail.valid, false);
  assert.equal(shortTrail.reason, 'PUZZLE_TRAJECTORY_TOO_SHORT');
});

test('MemoryStore enforces single-use replay prevention and sitekey CRUD', () => {
  const store = new MemoryStore({ seedDemo: true });
  assert.equal(store.consumeOnce('tok:1', 60_000), true);
  assert.equal(store.consumeOnce('tok:1', 60_000), false);
  assert.equal(store.isConsumed('tok:1'), true);

  const created = store.createSitekey({ name: 'Checkout Form', baseDifficulty: 16, stepUpThreshold: 40 });
  assert.equal(created.sitekey.startsWith('vk_'), true);
  assert.equal(created.secret.startsWith('sk_'), true);
  assert.equal(store.getSitekey(created.sitekey)?.name, 'Checkout Form');
  assert.equal(store.deleteSitekey(created.sitekey), true);
  assert.equal(store.getSitekey(created.sitekey), null);
});

test('Voucha SDK siteverify validates issued tokens, rejects replays, expiration, and wrong secrets', () => {
  const voucha = new Voucha({ secret: 'unit-test-master-secret' });

  const issued = voucha.issueVerificationToken({
    sitekey: 'vk_demo_public',
    challengeId: 'ch_test_1',
    riskScore: 42,
    mode: 'hybrid-stepup',
    ttlMs: 60_000,
  });

  const wrongSecret = voucha.siteverify({ token: issued.token, secret: 'sk_wrong' });
  assert.equal(wrongSecret.success, false);
  assert.equal(wrongSecret.errorCodes.includes('INVALID_INPUT_SECRET'), true);

  const wrongSite = voucha.siteverify({ token: issued.token, sitekey: 'vk_other' });
  assert.equal(wrongSite.success, false);
  assert.equal(wrongSite.errorCodes.includes('SITEKEY_MISMATCH'), true);

  const ok = voucha.siteverify({
    token: issued.token,
    secret: 'sk_demo_secret_change_me',
    sitekey: 'vk_demo_public',
  });
  assert.equal(ok.success, true);
  assert.equal(ok.mode, 'hybrid-stepup');
  assert.equal(ok.riskScore, 42);

  const replay = voucha.siteverify({
    token: issued.token,
    secret: 'sk_demo_secret_change_me',
  });
  assert.equal(replay.success, false);
  assert.equal(replay.errorCodes.includes('TOKEN_ALREADY_USED'), true);

  const expired = voucha.issueVerificationToken({
    sitekey: 'vk_demo_public',
    ttlMs: -5000,
  });
  const expRes = voucha.siteverify({ token: expired.token, secret: 'sk_demo_secret_change_me' });
  assert.equal(expRes.success, false);
  assert.equal(expRes.errorCodes.includes('TOKEN_EXPIRED'), true);

  const badChallenge = voucha.verifyChallenge({ challengeToken: 'v1.invalid.token.data', powNonce: 0 });
  assert.equal(badChallenge.verified, false);
  assert.equal(badChallenge.error, 'INVALID_CHALLENGE_TOKEN');
});
