import { stripWhatsAppHeaders } from './hinglish';
import { PresetId, PresetPillarRule, ProjectPreset } from './types';

export interface BriefQuestionContext {
  presetId?: PresetId;
  features: string[];
  pages: string[];
  statedItems: string[];
  actors: string[];
  region?: string;
  urgencyHint?: string;
  designTerms: string[];
  hasRevisionQuestion?: boolean;
}

const CORE_FIVE_PILLARS: PresetPillarRule[] = [
  {
    key: 'pages_scope',
    label: 'Total Pages / Screens & Scope Boundary',
    description:
      'Exact sitemap, screen count, or explicit in-scope vs. out-of-scope boundaries.',
    priority: 'P1',
    categoryLabel: 'Scope & Deadline',
    defaultQuestion:
      'Which exact pages or screens do you need so we can lock in the scope?',
    detectionKeywords: [
      'sitemap',
      'pages total',
      '5 pages',
      '4 pages',
      '3 pages',
      'home, about',
      'landing page only',
      'single page',
      'screens:',
    ],
  },
  {
    key: 'core_features',
    label: 'Core Functional Behavior & Integrations',
    description:
      'Concrete user actions, form destinations, workflows, or required tool connections.',
    priority: 'P1',
    categoryLabel: 'Scope & Deadline',
    defaultQuestion:
      'When someone submits a form or inquiry, should it go to your email, WhatsApp, or another tool?',
    detectionKeywords: [
      'send to email',
      'webhook',
      'api endpoint',
      'integration with',
      'submissions go to',
      'connected to',
    ],
  },
  {
    key: 'content_owner',
    label: 'Content, Copy & Brand Asset Ownership',
    description:
      'Who supplies logos, photography, copywriting, product data, and brand guidelines.',
    priority: 'P2',
    categoryLabel: 'Content & Ownership',
    defaultQuestion:
      'Will you share the logo, text, and photos, or should I help create them?',
    detectionKeywords: [
      'will provide logo',
      'will supply photos',
      'assets ready',
      'copy is ready',
      'we have branding',
      'brand guidelines attached',
      'i will send text',
    ],
  },
  {
    key: 'deadline',
    label: 'Exact Target Launch Date & Milestones',
    description:
      'Concrete calendar launch date or milestone schedule (subjective terms like ASAP do not qualify).',
    priority: 'P1',
    categoryLabel: 'Scope & Deadline',
    defaultQuestion:
      'What target launch date are you aiming for so I can plan the schedule?',
    detectionKeywords: [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
      'by 202',
      'deadline is',
      'launch on',
      'weeks from',
    ],
  },
  {
    key: 'definition_of_done',
    label: 'Hosting, Domain & Definition of Done',
    description:
      'Deployment hosting credentials, domain ownership, revision limits, and final approval.',
    priority: 'P2',
    categoryLabel: 'Content & Ownership',
    defaultQuestion:
      'Do you already own your domain and hosting, and are two revision rounds enough?',
    detectionKeywords: [
      'domain already',
      'hosting account',
      'revision rounds',
      'acceptance criteria',
    ],
  },
];

export const PROJECT_PRESETS: Record<PresetId, ProjectPreset> = {
  general: {
    id: 'general',
    name: 'General Project',
    shortLabel: 'General',
    description:
      'Audits the 5 universal project pillars: Scope, Features, Content Ownership, Deadline, and Definition of Done.',
    pillars: CORE_FIVE_PILLARS,
  },

  marketing_site: {
    id: 'marketing_site',
    name: 'Marketing Website',
    shortLabel: 'Marketing Site',
    description:
      'Tailored for business sites, portfolios, and landing pages—adds visual references and inquiry destination checks.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'visual_references',
        label: 'Visual References & Brand Style',
        description:
          'Concrete reference websites, Figma links, or color/typography rules replacing subjective adjectives.',
        priority: 'P3',
        categoryLabel: 'Design & Polish',
        defaultQuestion:
          'Can you share 1–2 websites or a style guide showing the look you like?',
        detectionKeywords: [
          'figma',
          'reference site',
          'like https://',
          'brand guide',
          'color palette',
          'style guide',
        ],
      },
    ],
  },

  web_app_mvp: {
    id: 'web_app_mvp',
    name: 'Web App / SaaS MVP',
    shortLabel: 'Web App / MVP',
    description:
      'Adds technical MVP guardrails: User Roles & Authentication Method, plus Database & Infrastructure Ownership.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'auth_roles',
        label: 'User Roles & Authentication Method',
        description:
          'Exact login mechanism (Email/Password, Google OAuth, Magic Link) and role permissions (Admin vs. Member).',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        defaultQuestion:
          'Should users log in with email/password or Google, and do you need an admin role?',
        detectionKeywords: [
          'google oauth',
          'magic link',
          'email and password',
          'rbac',
          'admin and user roles',
          'clerk',
          'supabase auth',
          'firebase auth',
        ],
      },
      {
        key: 'data_ownership',
        label: 'Database, API Keys & Account Ownership',
        description:
          'Clarifies whose cloud/database/API accounts will host production data and pay recurring usage bills.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Should we host the database under your own cloud account, or should I help set one up?',
        detectionKeywords: [
          'our aws account',
          'client cloud',
          'client aws',
          'our supabase account',
          'our firebase account',
          'gdpr',
        ],
      },
    ],
  },

  ecommerce: {
    id: 'ecommerce',
    name: 'E-Commerce Store',
    shortLabel: 'E-Commerce',
    description:
      'Adds commerce-critical guardrails: Product Catalog Size, Payment Gateway, and Shipping & Fulfillment Rules.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'catalog_inventory',
        label: 'Product Catalog Size & Inventory Ownership',
        description:
          'Number of SKUs/variants at launch and who uploads product descriptions, prices, and stock levels.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Roughly how many products will you launch with, and do you have a price sheet ready?',
        detectionKeywords: [
          'skus',
          'products total',
          'csv of products',
          'inventory spreadsheet',
        ],
      },
      {
        key: 'payment_gateway',
        label: 'Payment Gateway & Tax / Checkout Rules',
        description:
          'Specific payment processor (Razorpay, Stripe, UPI, COD) and GST/tax invoice requirements.',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        defaultQuestion:
          'Should we set up Razorpay, Stripe, UPI, or Cash on Delivery, and is your account ready?',
        detectionKeywords: [
          'stripe',
          'razorpay',
          'paypal',
          'cashfree',
          'payu',
          'merchant account',
          'gst invoice',
        ],
      },
      {
        key: 'shipping_rules',
        label: 'Shipping Zones & Order Fulfillment Rules',
        description:
          'Delivery regions, flat-rate vs. weight-based shipping, courier integration, and COD vs. prepaid rules.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Will you charge flat-rate or free shipping, use a courier like Shiprocket, and allow COD?',
        detectionKeywords: [
          'shiprocket',
          'delhivery',
          'bluedart',
          'flat rate shipping',
          'flat-rate shipping',
          'free shipping above',
          'free shipping over',
          'weight-based shipping',
          'pickup only',
          'courier integration',
        ],
      },
    ],
  },

  service_booking: {
    id: 'service_booking',
    name: 'Service & Booking',
    shortLabel: 'Service & Booking',
    description:
      'Tailored for clinics, salons, consultants, and studios—checks slot rules, booking fees & KYC, and automated confirmations.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'booking_rules',
        label: 'Booking Slots, Rescheduling & Cancellation Rules',
        description:
          'Working hours, slot duration, staff/doctor capacity, and reschedule or refund/no-show policies.',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        defaultQuestion:
          'What are your slot timings and duration, and can clients reschedule or get refunds on cancellations?',
        detectionKeywords: [
          'slot duration',
          'working hours',
          'reschedule policy',
          'cancellation policy',
          'no-show policy',
          'buffer time',
          'slot capacity',
        ],
      },
      {
        key: 'payment_gateway',
        label: 'Booking Fee, Payment Gateway & KYC Readiness',
        description:
          'Payment processor (Razorpay, UPI, Stripe, pay-at-venue), KYC/merchant approval status, and refund/receipt rules.',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        defaultQuestion:
          'Is your Razorpay or UPI merchant KYC approved for booking fees, or should we allow pay-at-visit at launch?',
        detectionKeywords: [
          'razorpay',
          'stripe',
          'cashfree',
          'payu',
          'merchant account',
          'kyc approved',
          'pay at clinic',
          'pay at venue',
        ],
      },
      {
        key: 'confirmations_reminders',
        label: 'Confirmations, Reminders & Receipt Automation',
        description:
          'Delivery channel for confirmations/reminders (official WhatsApp Business API vs. manual link, SMS, Email) and PDF receipt requirements.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Should confirmations use official WhatsApp Business API (which has monthly fees) or email/PDF with a manual WhatsApp button?',
        detectionKeywords: [
          'whatsapp business api',
          'wati',
          'interakt',
          'aisensy',
          'twilio',
          'msg91',
          'email confirmation',
          'manual whatsapp',
        ],
      },
    ],
  },
};

export const PRESET_LIST: ProjectPreset[] = Object.values(PROJECT_PRESETS);

export function getPresetById(id: PresetId): ProjectPreset {
  return PROJECT_PRESETS[id] ?? PROJECT_PRESETS.general;
}

const VALID_PRIORITIES = new Set(['P1', 'P2', 'P3']);
const VALID_CATEGORIES = new Set([
  'Scope & Deadline',
  'Content & Ownership',
  'Design & Polish',
]);

/**
 * Validates and sanitizes custom pillar overrides (e.g. from API request or localStorage)
 * so untrusted or malformed payloads can never break Gemini schemas or clarity scoring.
 */
export function sanitizeCustomPillars(
  raw: unknown
): PresetPillarRule[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;

  const cleaned: PresetPillarRule[] = [];
  const seenKeys = new Set<string>();

  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const rawKey =
      typeof rec.key === 'string' ? rec.key.trim().toLowerCase() : '';
    const key = rawKey
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 48);
    if (!key || key === 'none' || seenKeys.has(key)) continue;

    const label =
      typeof rec.label === 'string' ? rec.label.trim().slice(0, 100) : '';
    if (!label) continue;

    const description =
      typeof rec.description === 'string' && rec.description.trim()
        ? rec.description.trim().slice(0, 240)
        : label;

    const priority =
      typeof rec.priority === 'string' && VALID_PRIORITIES.has(rec.priority)
        ? (rec.priority as PresetPillarRule['priority'])
        : 'P2';

    const categoryLabel =
      typeof rec.categoryLabel === 'string' &&
      VALID_CATEGORIES.has(rec.categoryLabel)
        ? rec.categoryLabel
        : priority === 'P1'
          ? 'Scope & Deadline'
          : priority === 'P2'
            ? 'Content & Ownership'
            : 'Design & Polish';

    const defaultQuestion =
      typeof rec.defaultQuestion === 'string' && rec.defaultQuestion.trim()
        ? rec.defaultQuestion.trim().slice(0, 220)
        : `Can you confirm your requirements for ${label.toLowerCase()}?`;

    const detectionKeywords = Array.isArray(rec.detectionKeywords)
      ? rec.detectionKeywords
          .filter(
            (kw): kw is string =>
              typeof kw === 'string' && kw.trim().length > 0
          )
          .map((kw) => kw.trim().toLowerCase().slice(0, 60))
          .slice(0, 15)
      : [];

    const rawWeight =
      typeof rec.weight === 'number' && Number.isFinite(rec.weight)
        ? rec.weight
        : 1;
    const weight = Math.max(1, Math.min(5, Math.round(rawWeight)));
    const enabled = rec.enabled !== false;

    seenKeys.add(key);
    cleaned.push({
      key,
      label,
      description,
      priority,
      categoryLabel,
      defaultQuestion,
      detectionKeywords,
      weight,
      enabled,
      isCustom: Boolean(rec.isCustom),
    });
  }

  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Resolves the active enabled pillar rubric for a preset, falling back safely
 * to the built-in preset pillars if no enabled custom pillars are provided.
 */
export function resolveActivePillars(
  presetId: PresetId,
  customPillars?: PresetPillarRule[]
): PresetPillarRule[] {
  const sanitized = sanitizeCustomPillars(customPillars);
  if (sanitized) {
    const enabled = sanitized.filter((p) => p.enabled !== false);
    if (enabled.length > 0) {
      return enabled;
    }
  }
  return getPresetById(presetId).pillars;
}

const CONCRETE_DEADLINE_REGEX =
  /\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d+\s*(?:day|days|week|weeks|month|months|hrs|hours)|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|202\d|q[1-4]\b|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

const PAGE_ENUM_TOKEN_REGEX =
  /\b(home|about|services|pricing|contact|menu|blog|faq|shop|store|cart|checkout|dashboard|portal|login|signup|profile|settings|gallery|portfolio|terms|privacy)\b/gi;

const PENDING_NOT_READY_REGEX =
  /\b(?:pending(?:\s+hai)?|not\s+ready|abhi\s+ready\s+nahi|ready\s+nahi|under\s+(?:review|process)|waiting\s+(?:for|on)\s+(?:kyc|approval|verification))\b/i;

/**
 * Deterministic multi-decision pillar satisfaction validator.
 * Strips WhatsApp export prefixes before matching so chat timestamps never satisfy deadline checks,
 * and prevents a single broad keyword or pending KYC cue from falsely resolving complex pillars.
 */
export function isPillarSatisfied(
  pillarKey: string,
  sourceText: string,
  customPillarRule?: PresetPillarRule
): boolean {
  const text = stripWhatsAppHeaders(sourceText).trim();
  if (!text) return false;

  switch (pillarKey) {
    case 'shipping_rules': {
      if (
        /\b(?:(?:store|local)\s+pickup\s+only|pickup\s+only|no\s+shipping|digital\s+delivery\s+only)\b/i.test(
          text
        )
      ) {
        return true;
      }

      const hasPricing =
        /\b(?:flat[- ]?rate|free\s+shipping(?:\s+(?:above|over|for|on))?|weight[- ]?based|shipping\s+(?:rate|rates|fee|fees|charge|charges|cost|costs)|delivery\s+(?:fee|fees|charge|charges|rate|rates)|calculated\s+at\s+checkout|(?:₹|rs\.?|inr|\$)\s*\d+\s*(?:shipping|delivery|flat))\b/i.test(
          text
        );
      const hasCourier =
        /\b(?:shiprocket|delhivery|bluedart|blue\s*dart|dtdc|fedex|dhl|ups|usps|porter|dunzo|borzo|xpressbees|ecom\s+express|courier\s+(?:partner|api|integration|service)|self[- ]?deliver(?:y|ed)|in[- ]?house\s+delivery|live\s+courier)\b/i.test(
          text
        );
      const hasCodPolicy =
        /\b(?:cod\s*(?:vs\.?|and|or|\/)\s*prepaid|prepaid\s*(?:vs\.?|and|or|\/)\s*cod|prepaid\s+only|no\s+cod|cod\s+(?:enabled|available|allowed|fee|charge|charges|limit)|cash\s+on\s+delivery)\b/i.test(
          text
        );
      const hasShippingContext =
        /\b(?:shipping|ship\b|delivery|fulfillment|dispatch|courier|logistics)\b/i.test(
          text
        );

      if (hasPricing || hasCourier) {
        return true;
      }
      if (hasCodPolicy && hasShippingContext) {
        return true;
      }
      return false;
    }

    case 'payment_gateway': {
      if (PENDING_NOT_READY_REGEX.test(text)) {
        return false;
      }
      const hasConcreteProcessor =
        /\b(?:stripe|razorpay|paypal|cashfree|payu|phonepe\s+(?:pg|gateway)|paytm\s+(?:pg|gateway)|square|paddle|lemon\s*squeezy|shopify\s+payments|instamojo|ccavenue|braintree|authorize\.net|bank\s+transfer|pay\s+at\s+(?:clinic|venue))\b/i.test(
          text
        );
      const hasMerchantOrTaxRule =
        /\b(?:merchant\s+account|kyc\s+(?:approved|done|ready|verified)|gst\s+invoice|tax\s+invoice|vat\s+invoice|cash\s+on\s+delivery|prepaid\s+only)\b/i.test(
          text
        );
      const hasUpi = /\bupi\b/i.test(text);

      return hasConcreteProcessor || (hasUpi && hasMerchantOrTaxRule);
    }

    case 'booking_rules': {
      const hasScheduleOrDuration =
        /\b(?:\d+\s*(?:min|mins|minutes|hr|hrs|hour|hours)\s*(?:slot|slots|session|sessions|appointment)|working\s+hours|\d{1,2}\s*(?:am|pm)\s*(?:to|-|–)\s*\d{1,2}\s*(?:am|pm)|slot\s+(?:duration|timings?|capacity))\b/i.test(
          text
        );
      const hasChangePolicy =
        /\b(?:reschedul(?:e|ing)|cancellation\s+(?:policy|rules?|window)|no[- ]?show|refund\s+(?:policy|rules?)|non[- ]?refundable|free\s+cancellation)\b/i.test(
          text
        );
      return hasScheduleOrDuration && hasChangePolicy;
    }

    case 'confirmations_reminders': {
      const hasChannelSetup =
        /\b(?:whatsapp\s+business\s+api|wati|interakt|aisensy|twilio|msg91|resend|sendgrid|postmark|manual\s+whatsapp|email\s+(?:only|confirmation\s+via)|sms\s+gateway)\b/i.test(
          text
        );
      const hasTriggerOrArtifact =
        /\b(?:confirmation|reminder|receipt|pdf\s+(?:receipt|confirmation|invoice)|automated|instant|24\s*hours?\s+before)\b/i.test(
          text
        );
      return hasChannelSetup && hasTriggerOrArtifact;
    }

    case 'auth_roles': {
      const hasAuthMethod =
        /\b(?:email(?:\s+and\s+|\s*\/\s*|\s*&\s*)password|google\s+(?:oauth|login|sign[- ]?in)|oauth\s*2?\.?0?|magic\s+link|passwordless|phone\s+otp|otp\s+(?:login|auth|verification)|sso|saml|clerk|auth0|supabase\s+auth|firebase\s+auth|nextauth|passkey)\b/i.test(
          text
        );
      const hasRolesOrPermissions =
        /\b(?:rbac|role[- ]?based|roles?|permissions?|admin(?:s)?|member(?:s)?|standard\s+user(?:s)?|coach(?:es)?|client(?:s)?|student(?:s)?|teacher(?:s)?|staff|vendor(?:s)?|viewer(?:s)?|editor(?:s)?|single[- ]?role|no\s+admin)\b/i.test(
          text
        );

      return hasAuthMethod && hasRolesOrPermissions;
    }

    case 'catalog_inventory': {
      const hasCountOrScale =
        /\b(?:\d+\+?\s*(?:skus?|products?|items?|listings?|variants?)|single[- ]?product|one\s+product)\b/i.test(
          text
        );
      const hasInventoryOwnership =
        /\b(?:csv|spreadsheet|excel|google\s+sheet|airtable|shopify\s+sync|erp\s+sync|pos\s+sync|(?:we|i|client|team)\s+(?:will\s+)?(?:upload|provide|supply|manage|maintain)\s+[^.!?\n]{0,35}\b(?:products?|skus?|catalog|inventory|stock|prices?)|inventory\s+managed\s+by)\b/i.test(
          text
        );

      return hasCountOrScale && hasInventoryOwnership;
    }

    case 'definition_of_done': {
      let subDecisionCount = 0;
      if (
        /\b(?:vercel|netlify|aws|render|railway|cloudflare\s+pages|digitalocean|fly\.io|hostinger|cpanel|vps|hosting\s+account|own\s+hosting)\b/i.test(
          text
        )
      ) {
        subDecisionCount++;
      }
      if (
        /\b(?:domain\s+(?:already|owned|registered|bought|purchased|ready)|(?:we|i|client)\s+own\s+the\s+domain|godaddy|namecheap|cloudflare\s+dns|route\s*53)\b/i.test(
          text
        )
      ) {
        subDecisionCount++;
      }
      if (
        /\b(?:\d+\s*(?:revision|feedback)\s*rounds?|revision\s+limit|max(?:imum)?\s+\d+\s+revisions?|acceptance\s+criteria|definition\s+of\s+done|staging\s+sign[- ]?off|uat\s+sign[- ]?off|milestone\s+sign[- ]?off)\b/i.test(
          text
        )
      ) {
        subDecisionCount++;
      }
      return subDecisionCount >= 2;
    }

    case 'pages_scope': {
      if (
        /\b(?:\d+\s*(?:pages?|screens?|views?|tabs?)|(?:single|one|1)[- ]?page|landing\s+page\s+only|sitemap|out[- ]?of[- ]?scope|phase\s*1\s+(?:includes|only|is\s+limited\s+to))\b/i.test(
          text
        )
      ) {
        return true;
      }
      const uniquePages = new Set(
        Array.from(text.matchAll(PAGE_ENUM_TOKEN_REGEX)).map((m) =>
          m[0].toLowerCase()
        )
      );
      return uniquePages.size >= 3;
    }

    case 'core_features': {
      const hasConcreteDestination =
        /\b(?:go(?:es)?\s+to|send(?:s|ing|t)?\s+to|rout(?:e|ed|ing)\s+to|forward(?:s|ed|ing)?\s+to|deliver(?:s|ed|ing)?\s+to)\b[^.!?\n]{0,30}(?:[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b(?:email|gmail|whatsapp|slack|crm|sheets?)\b)/i.test(
          text
        );
      const hasConcreteWorkflow =
        /\b(?:submissions?|inquiries|leads?|bookings?|forms?)\s+(?:should\s+)?(?:go|send|route)\s+to\b|\b(?:webhook|api\s+endpoint|rest\s+api|graphql|integrat(?:e|ed|es|ion)\s+with|connected?\s+to|sync(?:s|ed|ing)?\s+with|triggers?\s+(?:an?\s+)?(?:email|webhook|notification|invoice|sms)|stores?\s+in\s+(?:postgres|supabase|firebase|mongodb|database|airtable|sheets?)|exports?\s+(?:to\s+)?(?:csv|pdf))\b/i.test(
          text
        );
      return hasConcreteDestination || hasConcreteWorkflow;
    }

    case 'content_owner': {
      if (PENDING_NOT_READY_REGEX.test(text)) {
        return false;
      }
      return /\b(?:(?:we|i|client|team)\s+(?:will\s+)?(?:provide|supply|send|deliver|share|write|have)\s+[^.!?\n]{0,45}\b(?:logo|copy|copywriting|text|photos?|images?|photography|assets?|branding|brand\s+guidelines?|content)|(?:assets|copy|branding|photos|content)\s+(?:are|is)\s+ready|brand\s+guidelines?\s+(?:attached|ready|provided))\b/i.test(
        text
      );
    }

    case 'data_ownership': {
      const hasDataOrInfra =
        /\b(?:postgres(?:ql)?|mongodb|mysql|supabase|firebase|firestore|dynamodb|database|api\s+keys?|cloud\s+account|aws|gcp|azure)\b/i.test(
          text
        );
      const hasOwnershipOrCompliance =
        /\b(?:(?:our|client(?:'s)?|my|your)\s+(?:own\s+)?(?:aws|gcp|azure|cloud|supabase|firebase|mongodb|postgres|account)|under\s+(?:our|client|my)\s+account|recurring\s+(?:bills?|costs?)|gdpr|hipaa|data\s+(?:privacy|export|ownership|residency))\b/i.test(
          text
        );
      return hasDataOrInfra && hasOwnershipOrCompliance;
    }

    case 'visual_references': {
      return /\b(?:figma|brand\s+guid(?:e|es|elines?)|style\s+guid(?:e|es|elines?)|design\s+systems?|color\s+palettes?|reference\s+(?:sites?|websites?|urls?|links?)|wireframes?|mockups?)\b|https?:\/\/|#[0-9a-f]{3,6}\b/i.test(
        text
      );
    }

    case 'deadline': {
      return CONCRETE_DEADLINE_REGEX.test(text);
    }

    default: {
      if (customPillarRule && customPillarRule.detectionKeywords.length > 0) {
        const lower = text.toLowerCase();
        return customPillarRule.detectionKeywords.some((kw) =>
          lower.includes(kw.toLowerCase())
        );
      }
      return true;
    }
  }
}

export const PILLAR_QUESTION_COVERAGE_PATTERNS: Record<string, RegExp> = {
  pages_scope:
    /\b(?:pages?|screens?|views?|sitemap|sections?|in[- ]?scope|out[- ]?of[- ]?scope|scope\s+boundar(?:y|ies)|phase\s*1\s+(?:scope|deliverables?|pages?|screens?)|exact\s+list)\b/i,
  core_features:
    /\b(?:workflows?|submissions?|interactive|integrations?|webhooks?|triggers?|destinations?|user\s+actions?|end[- ]to[- ]end|connect(?:ed|ing)?\s+to|sync(?:ed|ing)?\s+with|booking\s+tool|email\s+inquir(?:y|ies)|book\s+(?:appointments?|sessions?|classes?|trials?)\s+online|confirmation\s+(?:message|email)|places?\s+an?\s+order|alerts?\s+go\s+to|how\s+should\s+[^?]{0,50}\bwork|should\s+(?:it|they|submissions?|bookings?|inquiries|alerts?)\s+go\s+to|(?:contact|trial|booking|inquiry)\s+form\b[^?]{0,60}\b(?:send(?:ing)?|inquir(?:y|ies)|confirmation|email|whatsapp)|inside\s+the\s+app\s+or\s+connect)\b/i,
  content_owner:
    /\b(?:logos?|copywriting|\bcopy\b|text\s+content|photos?|images?|photography|brand\s+assets?|assets?|media\s+files?|share\s+the\s+(?:logo|text|photos?|images?)|who\s+(?:will\s+)?(?:provide|supply|write|create|send|share))\b/i,
  deadline:
    /\b(?:deadlines?|launch\s+dates?|target\s+(?:launch\s+)?dates?|go[- ]?live|delivery\s+dates?|calendar\s+dates?|timelines?|milestones?|due\s+dates?|by\s+when|finish\s+dates?)\b/i,
  definition_of_done:
    /\b(?:domains?|hosting|dns|deploy(?:ment)?|vercel|netlify|aws|cloudflare|servers?|definition\s+of\s+done|acceptance\s+criteria|handover|handoff|revision\s+rounds?)\b/i,
  visual_references:
    /\b(?:reference\s+(?:sites?|websites?|urls?|links?)|example\s+(?:sites?|websites?|links?)|1[–-]2\s+(?:sites?|websites?)|inspirations?|figma|mood\s*boards?|style\s+guid(?:e|es|elines?)|brand\s+guid(?:e|es|elines?)|color\s+palettes?|visual\s+(?:styles?|directions?|references?)|look\s+(?:you\s+(?:like|want|have\s+in\s+mind)|and\s+feel))\b/i,
  auth_roles:
    /\b(?:auth(?:entication|orization)?|logins?|log\s*in|sign[- ]?in|sign[- ]?up|oauth|google\s+login|magic\s+links?|email(?:\s*\/\s*|\s+and\s+)password|clerk|supabase\s+auth|user\s+roles?|admin\s+roles?|roles?\b|permissions?|rbac|different\s+screens?)\b/i,
  data_ownership:
    /\b(?:databases?|postgres|mongodb|supabase|firebase|cloud\s+accounts?|api\s+keys?|aws\s+accounts?|recurring\s+(?:costs?|bills?|usage)|data\s+(?:ownership|privacy|export)|gdpr)\b/i,
  catalog_inventory:
    /\b(?:catalogs?|catalogues?|skus?|variants?|how\s+many\s+products?|product\s+counts?|inventory|stock\s+(?:levels?|counts?|management)|upload(?:ing)?\s+products?|spreadsheets?|price\s+sheets?|csvs?)\b/i,
  payment_gateway:
    /\b(?:payments?|gateways?|razorpay|stripe|paypal|cashfree|upi|kyc|cash\s+on\s+delivery|\bcod\b|checkout|billing|subscriptions?|merchant\s+accounts?|gst|tax\s+invoices?|invoic(?:e|es|ing))\b/i,
  shipping_rules:
    /\b(?:shipping|delivery\s+(?:zones?|charges?|fees?|rates?)|fulfillment|couriers?|shiprocket|delhivery|bluedart|flat[- ]?rate|weight[- ]?based|free\s+shipping|local\s+pickup|prepaid\s+vs\.?\s+cod|cod\s+vs\.?\s+prepaid)\b/i,
  booking_rules:
    /\b(?:slot\s+(?:timings?|duration|length|capacity|rules?)|working\s+hours|reschedul(?:e|ing)|cancellation|no[- ]?show|refund\s+policy|buffer\s+time|appointment\s+(?:rules?|hours|slots?))\b/i,
  confirmations_reminders:
    /\b(?:whatsapp\s+(?:business\s+)?api|wati|interakt|aisensy|twilio|sms\s+reminders?|email\s+confirmations?|automated\s+(?:confirmations?|reminders?)|pdf\s+(?:receipts?|confirmations?)|manual\s+whatsapp)\b/i,
};

/**
 * Checks whether an existing client question already addresses a given preset pillar,
 * preventing robotic fallback questions from duplicating specific AI questions.
 */
export function doesQuestionCoverPillar(
  question: string,
  pillarKey: string,
  sourceRef?: string,
  context?: BriefQuestionContext
): boolean {
  const qLower = question.toLowerCase();
  const refLower = (sourceRef ?? '').toLowerCase();

  if (refLower && refLower.includes(pillarKey.replace(/_/g, ' '))) {
    return true;
  }

  const pattern = PILLAR_QUESTION_COVERAGE_PATTERNS[pillarKey];
  if (pattern && pattern.test(question)) {
    return true;
  }

  if (pillarKey === 'core_features' && context && context.features.length > 0) {
    const mentionsFeature = context.features.some((feat) =>
      qLower.includes(feat.toLowerCase())
    );
    const asksBehavior =
      /\b(?:how\s+should|where\s+should|what\s+happens|trigger|handle|send|process|automate|work|flow|rule|rules|go\s+to|connect|confirmation)\b/i.test(
        question
      );
    if (mentionsFeature && asksBehavior) {
      return true;
    }
  }

  return false;
}

function formatNaturalList(items: string[], maxItems = 3): string {
  const unique = Array.from(
    new Set(items.map((i) => i.trim()).filter(Boolean))
  ).slice(0, maxItems);
  if (unique.length === 0) return '';
  if (unique.length === 1) return unique[0];
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique.slice(0, -1).join(', ')}, and ${unique[unique.length - 1]}`;
}

/**
 * Builds a concise, jargon-free, brief-grounded question (roughly 12–20 words)
 * for a missing pillar by acknowledging concrete items already stated by the client.
 */
export function buildContextualPillarQuestion(
  pillar: PresetPillarRule,
  context: BriefQuestionContext
): string {
  const featureList = formatNaturalList(context.features, 2);
  const pageList = formatNaturalList(context.pages, 3);
  const statedScopeList = formatNaturalList(
    context.pages.length > 0 ? context.pages : context.statedItems,
    3
  );
  const actorList = formatNaturalList(context.actors, 2);
  const designList = formatNaturalList(
    context.designTerms.map((t) => `'${t}'`),
    2
  );

  switch (pillar.key) {
    case 'core_features': {
      if (featureList) {
        const isFormOrBookingOnly =
          /\b(form|trial|inquiry|lead|booking|appointment)\b/i.test(
            featureList
          ) &&
          !/\b(invoic(?:e|es|ing)|billing|subscription|portal|tracking|checkout|catalog)\b/i.test(
            featureList
          );

        if (isFormOrBookingOnly) {
          return `When someone uses the ${featureList}, should it go to your email, WhatsApp, or a tool you already use?`;
        }
        return `For ${featureList}, should everything run inside the app or connect to a tool you already use?`;
      }
      if (context.presetId === 'ecommerce') {
        return 'When someone places an order, should alerts go to your email, WhatsApp, or an admin dashboard?';
      }
      return pillar.defaultQuestion;
    }

    case 'pages_scope':
      if (statedScopeList) {
        return `Besides ${statedScopeList}, do you need any other pages or sections?`;
      }
      return pillar.defaultQuestion;

    case 'auth_roles':
      if (actorList) {
        return `Should ${actorList} log in with email/password or Google, and should they see different screens?`;
      }
      return pillar.defaultQuestion;

    case 'shipping_rules':
      if (context.region) {
        return `For ${context.region} shipping, will you use flat-rate or free shipping, Shiprocket, and COD?`;
      }
      return pillar.defaultQuestion;

    case 'booking_rules':
      return pillar.defaultQuestion;

    case 'confirmations_reminders':
      return pillar.defaultQuestion;

    case 'payment_gateway':
      if (context.presetId === 'service_booking') {
        return 'Is your Razorpay or UPI merchant KYC approved for booking fees, and what is your refund rule on cancellations?';
      }
      if (
        featureList &&
        /\b(invoic(?:e|es|ing)|billing|subscription|booking|checkout|order)\b/i.test(
          featureList
        )
      ) {
        return `For ${featureList}, should we connect Razorpay, Stripe, or UPI, and is your account ready?`;
      }
      return pillar.defaultQuestion;

    case 'deadline':
      if (context.urgencyHint) {
        return `You mentioned "${context.urgencyHint}" — what exact launch date are you aiming for?`;
      }
      return pillar.defaultQuestion;

    case 'visual_references':
      if (designList) {
        return `Can you share 1–2 websites that match the ${designList} look you have in mind?`;
      }
      return pillar.defaultQuestion;

    case 'definition_of_done':
      if (context.hasRevisionQuestion) {
        return 'Do you already own your domain and hosting, or should I help set them up?';
      }
      return pillar.defaultQuestion;

    case 'content_owner':
      if (pageList) {
        return `Will you share the text and photos for ${pageList}, or should I help create them?`;
      }
      return pillar.defaultQuestion;

    case 'data_ownership':
      if (featureList) {
        return `Should we set up the database and tools for ${featureList} under your own account?`;
      }
      return pillar.defaultQuestion;

    default:
      return pillar.defaultQuestion;
  }
}