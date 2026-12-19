// The public interest form: shape and validation, shared by the landing page and the Worker.

export type WouldUse = 'yes' | 'maybe' | 'looking';
export type PayModel = 'free' | 'one_time' | 'monthly';

export interface InterestPayload {
  would_use: WouldUse;
  pay_model: PayModel;
  price_usd: number | null;
  price_other: string | null;
  worth_it: string | null;
  email: string;
  website?: string; // honeypot: real people never fill this in
}

export const PRICES: Record<PayModel, number[]> = {
  free: [],
  one_time: [3, 5, 10],
  monthly: [1, 2, 4],
};

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254;

export function validateInterest(p: any): string[] {
  const e: string[] = [];
  if (!p || typeof p !== 'object') return ['body must be a JSON object'];
  if (!['yes', 'maybe', 'looking'].includes(p.would_use)) e.push('Choose whether you would use it.');
  if (!['free', 'one_time', 'monthly'].includes(p.pay_model)) e.push('Choose how you would pay.');
  if (p.price_usd !== null && (typeof p.price_usd !== 'number' || p.price_usd < 0 || p.price_usd > 1000)) e.push('Price must be between 0 and 1000.');
  if (p.price_other !== null && (typeof p.price_other !== 'string' || p.price_other.length > 100)) e.push('Other price must be up to 100 characters.');
  if (p.worth_it !== null && (typeof p.worth_it !== 'string' || p.worth_it.length > 1000)) e.push('Keep the answer under 1000 characters.');
  if (typeof p.email !== 'string' || !isEmail(p.email.trim())) e.push('Enter a valid email.');
  return e;
}
