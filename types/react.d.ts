export interface VouchaVerifiedDetail {
  token: string;
  expiresAt: number;
  mode: 'pow-checkbox' | 'hybrid-stepup';
  riskScore: number;
  powMs: number;
  hashes: number;
  difficulty: number;
}

export interface VouchaStepUpDetail {
  challengeId: string;
  riskScore: number;
  riskTier: string;
  difficulty: number;
  powMs: number;
  hashes: number;
}

export interface VouchaCaptchaRef {
  reset(): void;
  execute(): void;
  getResponse(): string;
  isVerified(): boolean;
}

export interface VouchaCaptchaProps {
  sitekey?: string;
  endpoint?: string;
  theme?: 'auto' | 'dark' | 'light';
  lang?: string;
  name?: string;
  demoRisk?: 'auto' | 'low' | 'stepup' | 'high';
  className?: string;
  style?: Record<string, string | number>;
  onVerify?: (token: string, detail: VouchaVerifiedDetail) => void;
  onStepUp?: (detail: VouchaStepUpDetail) => void;
  onError?: (detail: { phase?: string; error?: string }) => void;
  onExpire?: () => void;
  onReset?: () => void;
  ref?: { current: VouchaCaptchaRef | null } | ((instance: VouchaCaptchaRef | null) => void);
}

export declare function createVouchaReactComponent(ReactModule: Record<string, unknown>): (props: VouchaCaptchaProps) => unknown;
export declare const VouchaCaptcha: (props: VouchaCaptchaProps) => unknown;
export default VouchaCaptcha;
