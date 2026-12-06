const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function assessRisk(telemetry = {}, context = {}) {
  const safeTelemetry = telemetry && typeof telemetry === 'object' ? telemetry : {};
  const baseDifficulty = clamp(Number(context.baseDifficulty ?? 15) || 15, 10, 22);
  const stepUpThreshold = clamp(Number(context.stepUpThreshold ?? 35) || 35, 10, 85);
  const rateSoftLimit = Number(context.rateSoftLimit ?? 15) || 15;
  const strictBlockBots = context.strictBlockBots ?? true;

  // Demo overrides
  if (context.allowDemoOverride === true && typeof safeTelemetry.demoMode === 'string') {
    if (safeTelemetry.demoMode === 'low') {
      return {
        riskScore: 8,
        tier: 'low',
        reasons: ['demo_low_risk_requested'],
        requirePuzzle: false,
        difficulty: baseDifficulty,
        tolerance: 6,
        blocked: false,
      };
    }
    if (safeTelemetry.demoMode === 'stepup') {
      return {
        riskScore: 55,
        tier: 'medium',
        reasons: ['demo_stepup_requested'],
        requirePuzzle: true,
        difficulty: Math.min(22, baseDifficulty + 1),
        tolerance: 6,
        blocked: false,
      };
    }
    if (safeTelemetry.demoMode === 'high') {
      return {
        riskScore: 78,
        tier: 'high',
        reasons: ['demo_high_risk_requested'],
        requirePuzzle: true,
        difficulty: Math.min(22, baseDifficulty + 2),
        tolerance: 5,
        blocked: false,
      };
    }
  }

  let score = 0;
  const reasons = [];

  if (safeTelemetry.honeypotFilled === true) {
    score += 85;
    reasons.push('honeypot_triggered');
  }

  if (safeTelemetry.webdriver === true) {
    score += 45;
    reasons.push('webdriver_detected');
  }

  const headlessHints = Number(safeTelemetry.headlessHints ?? 0);
  if (Number.isFinite(headlessHints) && headlessHints > 0) {
    score += Math.min(35, Math.round(headlessHints) * 15);
    reasons.push('headless_environment');
  }

  if (typeof safeTelemetry.dwellMs === 'number' && Number.isFinite(safeTelemetry.dwellMs) && safeTelemetry.dwellMs < 120) {
    score += 30;
    reasons.push('instant_interaction');
  }

  if (safeTelemetry.syntheticClick === true) {
    score += 25;
    reasons.push('synthetic_click');
  }

  const pointerEvents = Number(safeTelemetry.pointerEvents ?? 0);
  if (pointerEvents === 0 && !safeTelemetry.touchUsed && !safeTelemetry.keyboardUsed) {
    score += 20;
    reasons.push('no_input_trail');
  }

  const pointerEntropy = safeTelemetry.pointerEntropy;
  if (typeof pointerEntropy === 'number' && Number.isFinite(pointerEntropy) && pointerEntropy < 0.08 && pointerEvents > 4) {
    score += 20;
    reasons.push('linear_robotic_pointer');
  }

  const recentIpChallenges = Number(context.recentIpChallenges ?? 0);
  if (Number.isFinite(recentIpChallenges) && recentIpChallenges > rateSoftLimit) {
    score += 30;
    reasons.push('ip_burst_rate');
  }

  const riskScore = clamp(Math.round(score), 0, 100);

  if (riskScore >= 90) {
    const blocked = strictBlockBots && (riskScore >= 95 || safeTelemetry.honeypotFilled === true);
    return {
      riskScore,
      tier: 'bot',
      reasons,
      requirePuzzle: true,
      difficulty: Math.min(24, baseDifficulty + 4),
      tolerance: 4,
      blocked,
    };
  }

  if (riskScore >= 65) {
    return {
      riskScore,
      tier: 'high',
      reasons,
      requirePuzzle: true,
      difficulty: Math.min(22, baseDifficulty + 2),
      tolerance: 5,
      blocked: false,
    };
  }

  if (riskScore >= stepUpThreshold) {
    return {
      riskScore,
      tier: 'medium',
      reasons,
      requirePuzzle: true,
      difficulty: Math.min(22, baseDifficulty + 1),
      tolerance: 6,
      blocked: false,
    };
  }

  return {
    riskScore,
    tier: 'low',
    reasons,
    requirePuzzle: false,
    difficulty: baseDifficulty,
    tolerance: 6,
    blocked: false,
  };
}
