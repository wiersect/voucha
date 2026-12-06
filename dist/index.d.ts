import type { IncomingMessage, Server, ServerResponse } from 'node:http';

export type RiskTier = 'low' | 'medium' | 'high' | 'bot';
export type VerificationMode = 'pow-checkbox' | 'hybrid-stepup';

export interface TelemetrySignals {
  webdriver?: boolean;
  headlessHints?: number;
  dwellMs?: number;
  pointerEvents?: number;
  pointerEntropy?: number;
  touchUsed?: boolean;
  keyboardUsed?: boolean;
  syntheticClick?: boolean;
  honeypotFilled?: boolean;
  demoMode?: 'auto' | 'low' | 'stepup' | 'high';
}

export interface RiskContext {
  baseDifficulty?: number;
  stepUpThreshold?: number;
  rateSoftLimit?: number;
  recentIpChallenges?: number;
  allowDemoOverride?: boolean;
  strictBlockBots?: boolean;
}

export interface RiskAssessment {
  riskScore: number;
  tier: RiskTier;
  reasons: string[];
  requirePuzzle: boolean;
  difficulty: number;
  tolerance: number;
  blocked: boolean;
}

export interface PublicPuzzlePayload {
  backgroundDataUrl: string;
  pieceDataUrl: string;
  canvasWidth: number;
  canvasHeight: number;
  pieceWidth: number;
}

export interface GeneratedPuzzle extends PublicPuzzlePayload {
  expectedSliderX: number;
}

export interface PuzzleSolution {
  sliderX: number;
  durationMs: number;
  pointsCount: number;
  yVariance?: number;
}

export interface SitekeyRecord {
  sitekey: string;
  secret: string;
  name: string;
  allowedOrigins: string[];
  baseDifficulty: number;
  stepUpThreshold: number;
  allowDemoOverride: boolean;
  createdAt: string;
}

export interface AnalyticsSnapshot {
  challengesIssued: number;
  stepUpsTriggered: number;
  verificationsPassed: number;
  verificationsFailed: number;
  siteverifyCalls: number;
  blockedBots: number;
  totalSolveMs: number;
  solveSamples: number;
  avgSolveMs: number;
  passRate: number;
  stepUpRate: number;
  activeReplayKeys: number;
  sitekeyCount: number;
  recentEvents: Array<Record<string, unknown>>;
}

export interface MemoryStoreOptions {
  persistPath?: string | null;
  seedDemo?: boolean;
}

export declare class MemoryStore {
  constructor(options?: MemoryStoreOptions);
  consumeOnce(key: string, ttlMs?: number): boolean;
  isConsumed(key: string): boolean;
  incrementIpRate(ip: string, windowMs?: number): number;
  listSitekeys(): SitekeyRecord[];
  getSitekey(sitekey: string): SitekeyRecord | null;
  findSitekeyBySecret(secret: string): SitekeyRecord | null;
  createSitekey(input?: Partial<SitekeyRecord>): SitekeyRecord;
  deleteSitekey(sitekey: string): boolean;
  recordEvent(event: Record<string, unknown>): void;
  getAnalytics(): AnalyticsSnapshot;
}

export interface RedisStoreOptions {
  url?: string;
  client?: Record<string, unknown>;
  prefix?: string;
  seedDemo?: boolean;
}

export declare class RespParser {
  feed(chunk: Buffer | Uint8Array | string): Array<{ value: unknown; isError: boolean }>;
}

export declare class RespRedisClient {
  constructor(urlStr?: string);
  connect(): Promise<void>;
  sendCommand(...args: Array<string | number | Buffer | Array<string | number | Buffer>>): Promise<unknown>;
  quit(): Promise<void>;
}

export declare class RedisStore {
  constructor(options?: RedisStoreOptions);
  init(): Promise<void>;
  consumeOnce(key: string, ttlMs?: number): Promise<boolean>;
  isConsumed(key: string): Promise<boolean>;
  incrementIpRate(ip: string, windowMs?: number): Promise<number>;
  listSitekeys(): Promise<SitekeyRecord[]>;
  getSitekey(sitekey: string): Promise<SitekeyRecord | null>;
  createSitekey(input?: Partial<SitekeyRecord>): Promise<SitekeyRecord>;
  deleteSitekey(sitekey: string): Promise<boolean>;
  incrementStat(field: string, delta?: number): Promise<void>;
  recordEvent(event: Record<string, unknown>): Promise<void>;
  getAnalytics(): Promise<AnalyticsSnapshot>;
  close(): Promise<void>;
}

export declare function encodeRespCommand(args: Array<string | number | Buffer>): Buffer;

export interface VouchaOptions {
  secret?: string;
  sitekey?: string;
  store?: MemoryStore | RedisStore;
  challengeTtlMs?: number;
  tokenTtlMs?: number;
  baseDifficulty?: number;
  stepUpThreshold?: number;
  allowDemoOverride?: boolean;
  strictBlockBots?: boolean;
}

export interface ChallengeResponse {
  challengeId?: string;
  algorithm?: 'SHA-256';
  salt?: string;
  difficulty?: number;
  expiresAt?: number;
  requirePuzzle?: boolean;
  riskTier?: RiskTier;
  riskScore?: number;
  challengeToken?: string;
  puzzle?: PublicPuzzlePayload | null;
  error?: string;
  message?: string;
}

export interface VerifyResult {
  verified: boolean;
  token?: string;
  expiresAt?: number;
  mode?: VerificationMode;
  riskScore?: number;
  error?: string;
}

export interface SiteverifyResult {
  success: boolean;
  challengeTs?: string;
  sitekey?: string;
  mode?: VerificationMode;
  riskScore?: number;
  errorCodes: string[];
}

export declare class Voucha {
  store: MemoryStore | RedisStore;
  constructor(options?: VouchaOptions);
  createChallenge(params?: {
    sitekey?: string;
    telemetry?: TelemetrySignals;
    clientIp?: string;
  }): ChallengeResponse;
  createChallengeAsync(params?: {
    sitekey?: string;
    telemetry?: TelemetrySignals;
    clientIp?: string;
  }): Promise<ChallengeResponse>;
  verifyChallenge(params: {
    challengeToken: string;
    powNonce: number | string;
    puzzleSolution?: PuzzleSolution | null;
    solveMs?: number;
    clientIp?: string;
  }): VerifyResult;
  verifyChallengeAsync(params: {
    challengeToken: string;
    powNonce: number | string;
    puzzleSolution?: PuzzleSolution | null;
    solveMs?: number;
    clientIp?: string;
  }): Promise<VerifyResult>;
  issueVerificationToken(params?: {
    sitekey?: string;
    challengeId?: string;
    riskScore?: number;
    mode?: VerificationMode;
    ttlMs?: number;
    secret?: string;
  }): { token: string; expiresAt: number; jti: string };
  issueVerificationTokenAsync(params?: {
    sitekey?: string;
    challengeId?: string;
    riskScore?: number;
    mode?: VerificationMode;
    ttlMs?: number;
    secret?: string;
  }): Promise<{ token: string; expiresAt: number; jti: string }>;
  siteverify(params?: {
    token?: string;
    response?: string;
    secret?: string;
    sitekey?: string;
    remoteip?: string;
  }): SiteverifyResult;
  siteverifyAsync(params?: {
    token?: string;
    response?: string;
    secret?: string;
    sitekey?: string;
    remoteip?: string;
  }): Promise<SiteverifyResult>;
  middleware(options?: {
    field?: string;
    secret?: string;
    sitekey?: string;
  }): (req: IncomingMessage & { body?: Record<string, unknown>; voucha?: SiteverifyResult }, res: ServerResponse, next: () => void) => void;
  middlewareAsync(options?: {
    field?: string;
    secret?: string;
    sitekey?: string;
  }): (req: IncomingMessage & { body?: Record<string, unknown>; voucha?: SiteverifyResult }, res: ServerResponse, next: (err?: unknown) => void) => Promise<void>;
  fetchVerify(
    request: Request,
    options?: { field?: string; secret?: string; sitekey?: string }
  ): Promise<SiteverifyResult>;
}

export interface VouchaServerOptions {
  port?: number;
  host?: string;
  secret?: string;
  adminKey?: string | null;
  persistPath?: string | null;
  redisUrl?: string | null;
  store?: MemoryStore | RedisStore;
  voucha?: Voucha;
}

export interface VouchaServerHandle {
  server: Server;
  voucha: Voucha;
  store: MemoryStore | RedisStore;
  listen(port?: number, host?: string): Promise<{ host: string; port: number }>;
  close(): Promise<void>;
}

export declare function assessRisk(telemetry?: TelemetrySignals, context?: RiskContext): RiskAssessment;
export declare function encodePngRgba(width: number, height: number, rgba: Uint8Array): Buffer;
export declare function generateJigsawPuzzle(options?: { width?: number; height?: number }): GeneratedPuzzle;
export declare function checkPuzzleAlignment(params: {
  expectedSliderX: number;
  tolerance?: number;
  solution?: PuzzleSolution | null;
}): { valid: boolean; deltaX: number; reason?: string };
export declare function hasLeadingZeroBits(digestBuffer: Buffer | Uint8Array, difficultyBits: number): boolean;
export declare function hmacSign(payloadStr: string | Buffer, secret: string | Buffer): string;
export declare function hmacVerify(payloadStr: string | Buffer, signatureB64Url: string, secret: string | Buffer): boolean;
export declare function sealJson(dataObj: unknown, secret: string | Buffer): string;
export declare function unsealJson<T = Record<string, unknown>>(tokenStr: string, secret: string | Buffer): T | null;
export declare function createVouchaServer(options?: VouchaServerOptions): VouchaServerHandle;
