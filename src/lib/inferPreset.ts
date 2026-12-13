import type { PresetId } from '@/lib/types';

/**
 * Silently infers the closest project checklist from raw client text so
 * users never have to configure presets before pasting a message.
 */
export function inferPresetFromText(rawInput: string): PresetId {
  const text = rawInput.toLowerCase();
  if (!text.trim()) return 'general';

  let ecommerceScore = 0;
  let webAppScore = 0;
  let marketingScore = 0;

  // Strong e-commerce signals
  const ecommercePatterns: Array<[RegExp, number]> = [
    [/\b(?:online\s+store|e-?commerce|ecommerce|shopify|woocommerce)\b/, 4],
    [/\b(?:add\s+to\s+cart|shopping\s+cart|checkout|cash\s+on\s+delivery|\bcod\b)\b/, 3],
    [/\b(?:sku|skus|inventory|product\s+catalog|catalog|variants?|pick\s+sizes?|size\s+chart)\b/, 3],
    [/\b(?:shipping|courier|shiprocket|delhivery|bluedart|fulfillment)\b/, 2],
    [/\b(?:buy\s+online|sell\s+online|shop\s+page|browse\s+categories)\b/, 2],
    [/\b(?:razorpay|stripe|upi|payment\s+gateway)\b/, 1],
  ];

  // Strong web app / SaaS / portal signals
  const webAppPatterns: Array<[RegExp, number]> = [
    [/\b(?:web\s*app|saas|mvp|client\s+portal|student\s+portal|dashboard|admin\s+panel)\b/, 4],
    [/\b(?:log\s*in|login|sign\s*in|sign\s*up|auth(?:entication)?|oauth|user\s+roles?|rbac)\b/, 3],
    [/\b(?:track\s+(?:their\s+)?attendance|subscriptions?|billing|crm|workflow|database|api)\b/, 2],
    [/\b(?:portal|members?\s+area|trainer|students?\s+can|users?\s+can)\b/, 2],
  ];

  // Marketing / business website signals
  const marketingPatterns: Array<[RegExp, number]> = [
    [/\b(?:landing\s+page|portfolio|business\s+website|company\s+website|marketing\s+site)\b/, 4],
    [/\b(?:website|site)\b/, 2],
    [/\b(?:menu\s+page|about\s+page|services?\s+page|contact\s+form|gallery|testimonials?|brochure)\b/, 2],
    [/\b(?:bakery|restaurant|clinic|salon|agency|studio|cafe|hotel)\b/, 1],
  ];

  for (const [pattern, weight] of ecommercePatterns) {
    if (pattern.test(text)) ecommerceScore += weight;
  }
  for (const [pattern, weight] of webAppPatterns) {
    if (pattern.test(text)) webAppScore += weight;
  }
  for (const [pattern, weight] of marketingPatterns) {
    if (pattern.test(text)) marketingScore += weight;
  }

  const maxScore = Math.max(ecommerceScore, webAppScore, marketingScore);
  if (maxScore < 2) {
    return 'general';
  }

  if (ecommerceScore >= webAppScore && ecommerceScore >= marketingScore) {
    return 'ecommerce';
  }
  if (webAppScore >= marketingScore) {
    return 'web_app_mvp';
  }
  return 'marketing_site';
}