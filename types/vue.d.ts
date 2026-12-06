export interface VouchaCaptchaVueProps {
  sitekey?: string;
  endpoint?: string;
  theme?: 'auto' | 'dark' | 'light';
  lang?: string;
  name?: string;
  demoRisk?: 'auto' | 'low' | 'stepup' | 'high';
  modelValue?: string;
}

export interface VouchaCaptchaVueExpose {
  reset(): void;
  execute(): void;
  getResponse(): string;
  isVerified(): boolean;
}

export declare function createVouchaVueComponent(VueModule: Record<string, unknown>): Record<string, unknown>;
export declare const VouchaCaptcha: Record<string, unknown>;
export default VouchaCaptcha;
