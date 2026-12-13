import type { ExtractedRequirement } from '@/lib/types';

export type ComplexitySignalId =
  | 'recurring_billing'
  | 'legacy_data_migration'
  | 'live_booking_payments'
  | 'multi_role_portal'
  | 'custom_integrations';

export interface ComplexitySignal {
  id: ComplexitySignalId;
  label: string;
  reason: string;
}

export interface PartitionedRequirements {
  included: ExtractedRequirement[];
  exclusions: ExtractedRequirement[];
}

const EXCLUSION_PHRASE_PATTERNS: readonly RegExp[] = [
  /\bout\s+of\s+scope\b/i,
  /\bnot\s+in\s+scope\b/i,
  /\bnot\s+(?:included|needed|required|wanted)\b/i,
  /\b(?:exclude|excludes|excluded|excluding)\b/i,
  /\b(?:omit|omitted|omitting)\b/i,
  /\b(?:do\s+not|don't|does\s+not|doesn't|will\s+not|won't)\s+(?:include|need|want|build|add|support|require)\b/i,
  /\bno\s+(?:international|overseas|global|mobile\s+app|native\s+app|blog|cms|online\s+store|e-?commerce|login|accounts?|payments?|checkout|backend|database|admin\s+panel|dashboard)\b/i,
  /\bdeferred?\s+to\s+(?:phase\s*2|v2|later|future)\b/i,
  /\b(?:phase\s*2|v2)\s+only\b/i,
];

const LEADING_OR_CLAUSE_NO_PATTERN =
  /(?:^|[;,:—–/-]\s*|\band\s+)no\s+(?!later\b|earlier\b|more\b|less\b|fewer\b|longer\b|shorter\b|greater\b|sooner\b)[a-z][a-z0-9-]*/i;

const WITHOUT_EXCLUSION_PATTERN =
  /\bwithout\s+(?:any\s+|a\s+|an\s+|the\s+)?(?!(?:lag|bugs?|errors?|issues?|downtime|delays?|friction|glitches?|crashes?|flicker|reloads?|page\s+reloads?)\b)[a-z][a-z0-9-]*/i;

const EXPLICIT_ONLY_BOUNDARY_PATTERN =
  /\b(?:india|indian|domestic|local|national|regional|web|browser|desktop|mobile|ios|android|english|hindi|static|read|view|inr|usd|cod|cash\s+on\s+delivery|upi|b2b|b2c|internal|staff|admin|mvp|phase\s*1|single[- ]language|one[- ]time)\s*[- ]?only\b/i;

const CONSTRAINT_TRAILING_ONLY_PATTERN =
  /^(?!only\b)(?!\d+\s)[a-z][a-z0-9\s/&+-]{1,40}\s+only\.?$/i;

const RECURRING_BILLING_PATTERN =
  /\b(recurring\s+(?:billing|payments?|charges?|invoices?|plans?|subscriptions?)|subscriptions?(?:\s+(?:billing|plans?|tiers?|model|payments?|management))?|auto[- ]?(?:debit|pay|renew(?:al)?)|e-?mandates?|membership\s+(?:billing|plans?|subscriptions?)|(?:monthly|weekly|quarterly|annual|yearly)\s+(?:billing|subscriptions?|auto[- ]?debit|recurring\s+payments?|membership\s+fees?))\b/i;

const LEGACY_DATA_MIGRATION_PATTERN =
  /\b(excel|xlsx?|csv|spreadsheets?|google\s+sheets?\s+(?:import|migration|data|records?)|data\s+(?:migration|import|transfer|cleanup)|migrat(?:e|ing|ion)\s+(?:existing|old|legacy|historical|current|past)?\s*(?:data|records?|database|files?|sheets?|users?|clients?|customers?|inventory)|import(?:ing)?\s+(?:existing|old|legacy|historical|past|\d+\s+years?\s+of)?\s*(?:data|records?|files?|sheets?|contacts?|clients?|customers?|orders?|inventory)|(?:existing|old|legacy|historical|\d+\s+years?\s+of)\s+(?:data|records?|files?|spreadsheets?|sheets?|entries|database))\b/i;

const DIRECT_PAID_BOOKING_PATTERN =
  /\b(paid\s+(?:bookings?|appointments?|sessions?|slots?|consultations?|classes?|reservations?)|booking\s+(?:checkout|payments?)|slot\s+payments?|pay[- ]to[- ]book)\b/i;

const BOOKING_CUE_PATTERN =
  /\b(bookings?|appointments?|time\s*slots?|slots?|session\s+scheduling|sessions?|reservations?|calendar\s+booking|schedul(?:e|ing)\s+(?:calls?|sessions?|appointments?|slots?|visits?|classes?))\b/i;

const PAYMENT_CUE_PATTERN =
  /\b(payments?|checkout|razorpay|stripe|paypal|cashfree|phonepe|upi|payment\s+gateway|online\s+pay|advance\s+fee|deposit|prepaid|paid\s+online|collect\s+fees?)\b/i;

const EXPLICIT_MULTI_ROLE_PATTERN =
  /\b(multi[- ]?role|role[- ]?based(?:\s+access(?:\s+control)?)?|rbac|separate\s+(?:portals?|dashboards?|panels?)|multiple\s+(?:user\s+)?(?:roles?|portals?|dashboards?)|roles?\s+(?:and|&)\s+permissions?|permission\s+(?:levels?|tiers?|matrix))\b/i;

const PORTAL_CUE_PATTERN =
  /\b(portals?|dashboards?|panels?|logins?|accounts?|views?|access|workspaces?|interfaces?)\b/i;

const ROLE_PATTERNS: readonly RegExp[] = [
  /\badmins?\b/i,
  /\bclients?\b/i,
  /\bcustomers?\b/i,
  /\bdoctors?\b/i,
  /\bpatients?\b/i,
  /\bvendors?\b/i,
  /\bsellers?\b/i,
  /\bmerchants?\b/i,
  /\bbuyers?\b/i,
  /\bstaff\b/i,
  /\bemployees?\b/i,
  /\bmanagers?\b/i,
  /\bteachers?\b/i,
  /\binstructors?\b/i,
  /\bstudents?\b/i,
  /\bpartners?\b/i,
  /\bagents?\b/i,
  /\bmembers?\b/i,
  /\bmoderators?\b/i,
  /\btrainers?\b/i,
  /\bowners?\b/i,
  /\breceptionists?\b/i,
  /\btherapists?\b/i,
];

const CUSTOM_INTEGRATIONS_PATTERN =
  /\b(erp|crm|salesforce|hubspot|zoho|tally|sap|whatsapp\s+(?:business\s+)?(?:api|automation|bot|integration|notifications?|webhooks?)|third[- ]?party\s+(?:sync|api|apis|integrations?|webhooks?)|external\s+(?:api|apis|system\s+sync|integrations?)|custom\s+(?:webhooks?|apis?|integrations?)|two[- ]?way\s+sync|real[- ]?time\s+sync|webhook\s+(?:integration|sync|handlers?)|api\s+integration|sms\s+(?:gateway|api))\b/i;

/**
 * Deterministically checks whether a requirement states an explicit negative
 * boundary or exclusion (e.g., "No mobile app", "India only", "Without CMS").
 * Evaluates req.statement only so sibling requirements sharing a clause are
 * never cross-contaminated.
 */
export function isExplicitExclusion(req: ExtractedRequirement): boolean {
  const statement = req.statement.trim();
  if (!statement) return false;

  for (const pattern of EXCLUSION_PHRASE_PATTERNS) {
    if (pattern.test(statement)) {
      return true;
    }
  }

  if (LEADING_OR_CLAUSE_NO_PATTERN.test(statement)) {
    return true;
  }

  if (WITHOUT_EXCLUSION_PATTERN.test(statement)) {
    return true;
  }

  if (EXPLICIT_ONLY_BOUNDARY_PATTERN.test(statement)) {
    return true;
  }

  if (
    req.category === 'Constraint' &&
    CONSTRAINT_TRAILING_ONLY_PATTERN.test(statement)
  ) {
    return true;
  }

  return false;
}

/**
 * Splits confirmed requirements into regular in-scope items and explicit
 * out-of-scope exclusions without mutating input items or creating duplicates.
 */
export function partitionConfirmedRequirements(
  confirmed: ExtractedRequirement[]
): PartitionedRequirements {
  const included: ExtractedRequirement[] = [];
  const exclusions: ExtractedRequirement[] = [];

  for (const req of confirmed) {
    if (isExplicitExclusion(req)) {
      exclusions.push(req);
    } else {
      included.push(req);
    }
  }

  return { included, exclusions };
}

/**
 * Deterministically detects hidden engineering complexity triggers inside a
 * confirmed requirement. Zero assumptions: never estimates prices or timelines.
 */
export function detectComplexitySignals(
  req: ExtractedRequirement
): ComplexitySignal[] {
  const statement = req.statement.trim();
  if (!statement || isExplicitExclusion(req)) {
    return [];
  }

  const signals: ComplexitySignal[] = [];

  if (RECURRING_BILLING_PATTERN.test(statement)) {
    signals.push({
      id: 'recurring_billing',
      label: 'Recurring Billing',
      reason:
        'Recurring payments add renewal states, failed-payment retries, cancellation flows, and regional compliance such as RBI e-mandate rules.',
    });
  }

  if (LEGACY_DATA_MIGRATION_PATTERN.test(statement)) {
    signals.push({
      id: 'legacy_data_migration',
      label: 'Legacy Data Migration',
      reason:
        'Importing spreadsheets or historical records requires schema mapping, deduplication, and cleaning inconsistent legacy data.',
    });
  }

  if (
    DIRECT_PAID_BOOKING_PATTERN.test(statement) ||
    (BOOKING_CUE_PATTERN.test(statement) && PAYMENT_CUE_PATTERN.test(statement))
  ) {
    signals.push({
      id: 'live_booking_payments',
      label: 'Live Booking + Payments',
      reason:
        'Combining real-time slot availability with payment capture requires concurrency locking, webhook verification, and refund or cancellation handling.',
    });
  }

  const matchedRoleCount = ROLE_PATTERNS.reduce(
    (count, pattern) => (pattern.test(statement) ? count + 1 : count),
    0
  );
  if (
    EXPLICIT_MULTI_ROLE_PATTERN.test(statement) ||
    (PORTAL_CUE_PATTERN.test(statement) && matchedRoleCount >= 2)
  ) {
    signals.push({
      id: 'multi_role_portal',
      label: 'Multi-Role Portal',
      reason:
        'Supporting multiple user roles multiplies permission rules, authentication guards, separate dashboard views, and access edge-case testing.',
    });
  }

  if (CUSTOM_INTEGRATIONS_PATTERN.test(statement)) {
    signals.push({
      id: 'custom_integrations',
      label: 'Custom Integrations',
      reason:
        'External APIs, ERPs, CRMs, or messaging integrations add third-party authentication, rate limits, webhook retries, and error-sync handling.',
    });
  }

  return signals;
}