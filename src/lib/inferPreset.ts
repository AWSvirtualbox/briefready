import { stripWhatsAppHeaders } from '@/lib/hinglish';
import type { PresetId } from '@/lib/types';

export interface PresetInferenceResult {
  presetId: PresetId;
  scores: Record<Exclude<PresetId, 'general'>, number>;
}

interface WeightedPattern {
  pattern: RegExp;
  weight: number;
  /** Primary anchor required to unlock domain-specific tie-breakers like payment gateways */
  anchor?: boolean;
}

const SERVICE_BOOKING_CLUSTER: readonly WeightedPattern[] = [
  // Strong venue / practice anchors
  {
    pattern:
      /\b(?:clinic|rehab(?:ilitation)?|physio(?:therapy|therapist)?|dentist|dental|doctor|doctors|hospital|opd|diagnostic(?:s)?|pathology|salon|spa|parlour|parlor|chiropractor|dermatologist|therapist|counsell?(?:or|ing)|astrologer|veterinary|vet\s+clinic)\b/,
    weight: 4,
    anchor: true,
  },
  // Strong appointment / slot booking anchors
  {
    pattern:
      /\b(?:slot\s+booking|appointment\s+booking|consultation\s+booking|book\s+(?:an?\s+)?(?:appointment|slot|session|consultation|visit)|time\s+slots?|online\s+booking|booking\s+slots?|consultation\s+fee|booking\s+fee|token\s+amount)\b/,
    weight: 5,
    anchor: true,
  },
  {
    pattern:
      /\b(?:appointments?|slots?|consultations?|reschedul(?:e|ing)|cancellation\s+policy|walk[- ]?in|booking\s+calendar|booking\s+form)\b/,
    weight: 3,
    anchor: true,
  },
  // Supporting service-booking signals
  {
    pattern:
      /\b(?:patients?|confirmations?|whatsapp\s+(?:and|aur|&)\s+pdf|pdf\s+(?:confirmation|receipt)|appointment\s+reminders?|marathi|hindi|bilingual|language\s+toggle)\b/,
    weight: 2,
  },
];

const ECOMMERCE_CLUSTER: readonly WeightedPattern[] = [
  // Strong physical/digital storefront anchors (at least one anchor required to classify as ecommerce)
  {
    pattern: /\b(?:online\s+store|e-?commerce|ecommerce|shopify|woocommerce)\b/,
    weight: 5,
    anchor: true,
  },
  {
    pattern:
      /\b(?:add\s+to\s+cart|shopping\s+cart|cash\s+on\s+delivery|\bcod\b)\b/,
    weight: 4,
    anchor: true,
  },
  {
    pattern:
      /\b(?:sku|skus|inventory|product\s+catalog|catalog|variants?|pick\s+sizes?|size\s+chart|products?\s+page|shop\s+page)\b/,
    weight: 3,
    anchor: true,
  },
  {
    pattern:
      /\b(?:shipping|courier|shiprocket|delhivery|bluedart|fulfillment|dispatch)\b/,
    weight: 3,
    anchor: true,
  },
  {
    pattern:
      /\b(?:buy\s+online|sell\s+online|browse\s+categories|store\s+for|coupon\s+codes?|hampers?|kurtis?|kurta|apparel|clothing\s+brand|jewellery|jewelry)\b/,
    weight: 3,
    anchor: true,
  },
];

const WEB_APP_CLUSTER: readonly WeightedPattern[] = [
  {
    pattern:
      /\b(?:web\s*app|saas|mvp|client\s+portal|student\s+portal|dashboard|admin\s+panel)\b/,
    weight: 4,
    anchor: true,
  },
  {
    pattern:
      /\b(?:log\s*in|login|sign\s*in|sign\s*up|auth(?:entication)?|oauth|user\s+roles?|rbac)\b/,
    weight: 3,
    anchor: true,
  },
  {
    pattern:
      /\b(?:track\s+(?:their\s+)?attendance|subscriptions?|crm|workflow|database|api|barcode\s+scanning|inventory\s+tracker)\b/,
    weight: 2,
  },
  {
    pattern:
      /\b(?:portal|members?\s+area|trainer|students?\s+can|users?\s+can|drivers?\s+can)\b/,
    weight: 2,
  },
];

const MARKETING_CLUSTER: readonly WeightedPattern[] = [
  {
    pattern:
      /\b(?:landing\s+page|portfolio|business\s+website|company\s+website|marketing\s+site)\b/,
    weight: 4,
    anchor: true,
  },
  {
    pattern: /\b(?:website|site)\b/,
    weight: 2,
  },
  {
    pattern:
      /\b(?:menu\s+page|about\s+page|services?\s+page|contact\s+form|gallery|testimonials?|brochure|case\s+studies)\b/,
    weight: 2,
    anchor: true,
  },
  {
    pattern: /\b(?:bakery|restaurant|agency|studio|cafe|hotel|architecture\s+firm)\b/,
    weight: 2,
  },
];

// Payment-neutral cue: NEVER triggers E-Commerce on its own; only boosts an already-anchored domain
const PAYMENT_NEUTRAL_PATTERN =
  /\b(?:razorpay|stripe|upi|cashfree|payu|phonepe|paytm|payment\s+gateway|online\s+payment|checkout|gst\s+invoice)\b/;

function scoreCluster(
  text: string,
  cluster: readonly WeightedPattern[]
): { score: number; hasAnchor: boolean } {
  let score = 0;
  let hasAnchor = false;
  for (const rule of cluster) {
    if (rule.pattern.test(text)) {
      score += rule.weight;
      if (rule.anchor) hasAnchor = true;
    }
  }
  return { score, hasAnchor };
}

/**
 * Classifies raw client text into the best-matching project preset using
 * weighted domain intent clusters after stripping WhatsApp noise.
 */
export function inferPresetWithScores(rawInput: string): PresetInferenceResult {
  const cleaned = stripWhatsAppHeaders(rawInput).toLowerCase().trim();
  if (!cleaned) {
    return {
      presetId: 'general',
      scores: {
        service_booking: 0,
        ecommerce: 0,
        web_app_mvp: 0,
        marketing_site: 0,
      },
    };
  }

  const service = scoreCluster(cleaned, SERVICE_BOOKING_CLUSTER);
  const ecom = scoreCluster(cleaned, ECOMMERCE_CLUSTER);
  const webApp = scoreCluster(cleaned, WEB_APP_CLUSTER);
  const marketing = scoreCluster(cleaned, MARKETING_CLUSTER);

  // Payment keywords only assist an anchored domain; they NEVER manufacture an e-commerce match
  if (PAYMENT_NEUTRAL_PATTERN.test(cleaned)) {
    if (service.hasAnchor) service.score += 1;
    if (ecom.hasAnchor) ecom.score += 1;
  }

  // Hard guard: without a true e-commerce anchor (store, cart, SKU, shipping, COD, etc.), zero out ecommerce
  const ecommerceScore = ecom.hasAnchor ? ecom.score : 0;
  const serviceBookingScore = service.hasAnchor ? service.score : 0;
  const webAppScore = webApp.score;
  const marketingScore = marketing.score;

  const scores = {
    service_booking: serviceBookingScore,
    ecommerce: ecommerceScore,
    web_app_mvp: webAppScore,
    marketing_site: marketingScore,
  };

  const maxScore = Math.max(
    serviceBookingScore,
    ecommerceScore,
    webAppScore,
    marketingScore
  );

  if (maxScore < 2) {
    return { presetId: 'general', scores };
  }

  if (
    serviceBookingScore >= ecommerceScore &&
    serviceBookingScore >= webAppScore &&
    serviceBookingScore >= marketingScore
  ) {
    return { presetId: 'service_booking', scores };
  }

  if (ecommerceScore >= webAppScore && ecommerceScore >= marketingScore) {
    return { presetId: 'ecommerce', scores };
  }

  if (webAppScore >= marketingScore) {
    return { presetId: 'web_app_mvp', scores };
  }

  return { presetId: 'marketing_site', scores };
}

/**
 * Silently infers the closest project checklist from raw client text so
 * users never have to configure presets before pasting a message.
 */
export function inferPresetFromText(rawInput: string): PresetId {
  return inferPresetWithScores(rawInput).presetId;
}