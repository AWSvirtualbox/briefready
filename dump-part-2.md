## src/lib/guardrail.ts
```ts
import { stripWhatsAppLinePrefix } from './hinglish';
import {
  BriefQuestionContext,
  buildContextualPillarQuestion,
  doesQuestionCoverPillar,
  isPillarSatisfied,
  PILLAR_QUESTION_COVERAGE_PATTERNS,
  resolveActivePillars,
} from './presets';
import { hasRevisionTrap, scanRevisionTraps } from './tokenizer';
import {
  AdversarialAuditAction,
  ClarityScoreBreakdown,
  ClientQuestion,
  DeliverableItem,
  ExtractedRequirement,
  HinglishSignals,
  IndexedClause,
  MissingDecision,
  PresetId,
  PresetPillarRule,
  QuestionPriority,
  RequirementCategory,
  RequirementStatus,
  VagueTermHit,
} from './types';

export interface RawRequirementInput {
  id?: string;
  category: RequirementCategory;
  pillarKey?: string;
  status: RequirementStatus;
  statement: string;
  clause_ids: number[];
  risk_note?: string;
  assumption_audit_passed?: boolean;
}

export interface RawDeliverableInput {
  title: string;
  status: 'Confirmed' | 'To be confirmed';
  clause_ids?: number[];
  note?: string;
}

export interface RawQuestionInput {
  priority: QuestionPriority;
  categoryLabel: string;
  question: string;
  sourceRef?: string;
}

export interface GuardrailInput {
  presetId: PresetId;
  customPillars?: PresetPillarRule[];
  hinglishSignals?: HinglishSignals;
  clauses: IndexedClause[];
  vagueHits: VagueTermHit[];
  rawRequirements: RawRequirementInput[];
  rawDeliverables: RawDeliverableInput[];
  rawQuestions: RawQuestionInput[];
  auditLog: AdversarialAuditAction[];
}

export interface GuardrailOutput {
  requirements: ExtractedRequirement[];
  missingDecisions: MissingDecision[];
  deliverables: DeliverableItem[];
  questions: ClientQuestion[];
  auditLog: AdversarialAuditAction[];
  clarity: ClarityScoreBreakdown;
}

export type QuestionTopicKey =
  | 'visual_references'
  | 'deadline'
  | 'pages_scope'
  | 'core_features'
  | 'content_owner'
  | 'hosting_revisions'
  | 'auth_roles'
  | 'payment_gateway'
  | 'shipping_rules'
  | 'catalog_inventory'
  | 'data_ownership'
  | 'booking_rules'
  | 'confirmations_reminders';

export const DEFAULT_HITL_REASON =
  'Tentative request — decide whether to include this now or ask the client first.';

export const PENDING_HITL_NOTE = 'Pending HITL decision (Phase 1 vs. Phase 2)';

const EMPTY_REASON_REGEX =
  /^(?:none|n\/a|na|null|undefined|nil|empty|tbd|-+|—+|\.+)$/i;

const CONCRETE_TIME_ANCHOR_REGEX =
  /\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d+\s*(?:day|days|week|weeks|month|months|hrs|hours)|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|202\d|q[1-4]\b|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

const CONDITIONAL_STATEMENT_REGEX =
  /\b(maybe|if possible|if time permits|if time allows|if not too hard|probably|perhaps|optional|tentative|might|ideally)\b/i;

/**
 * Unverified client prerequisites / external access dependencies.
 * These belong in Missing Decisions / Dependencies + Client Questions,
 * NEVER in HITL scope triage or Deliverables.
 */
const CLIENT_PREREQUISITE_PATTERNS: RegExp[] = [
  /\b(?:registered|bought|purchased|set\s*up|created|managed|handled|owned)\s+by\s+(?:my\s+|our\s+|his\s+|her\s+|their\s+|a\s+|an\s+|the\s+)?(?:nephew|niece|cousin|brother|sister|friend|uncle|aunt|relative|family\s+member|freelancer|agency|vendor|old\s+dev(?:eloper)?|previous\s+dev(?:eloper)?|ex-?dev(?:eloper)?|it\s+(?:guy|person|team)|someone\s+else)\b/i,
  /\b(?:needs?\s+to\s+be\s+checked(?:\s+later)?|to\s+be\s+checked(?:\s+later)?|will\s+check\s+(?:with\b|later\b|on\s+that\b|and\s+(?:get\s+back|let\s+you\s+know|confirm|send|share))|need(?:s)?\s+to\s+check\s+(?:with\b|later\b|who\b|where\b|if\s+we\s+(?:have|own)|the\s+(?:domain|dns|hosting|login|credentials?|account|registrar)))\b/i,
  /\b(?:need(?:s)?\s+to\s+(?:find|locate|retrieve|recover|dig\s+up|track\s+down)|will\s+(?:send|share|confirm|provide|find|get)|don'?t\s+(?:have|know)|do\s+not\s+(?:have|know)|not\s+sure\s+(?:where|who|which))\b[^.!?;]{0,60}\b(?:login(?:s)?|credentials?|passwords?|dns(?:\s+records?)?|registrar|domain(?:\s+(?:access|account|details|login|info|name|registrar))?|hosting(?:\s+(?:access|account|details|login|info))?|cpanel|godaddy|cloudflare|namecheap|server\s+access|admin\s+access|api\s+keys?|access(?:\s+later)?)\b/i,
  /\b(?:domain|dns(?:\s+records?)?|hosting|registrar|login(?:s)?|credentials?|passwords?|cpanel|godaddy|cloudflare|namecheap|server\s+access|account\s+access|api\s+keys?)\b[^.!?;]{0,60}\b(?:needs?\s+to\s+be\s+checked|checked\s+later|will\s+check|check\s+later|need(?:s)?\s+to\s+find|find\s+later|will\s+(?:send|share|confirm|provide)\b[^.!?;]{0,25}\blater|confirm\s+access\s+later|send\s+access\s+later|not\s+sure|don'?t\s+know|waiting\s+on)\b/i,
  /\bwaiting\s+(?:on|for)\s+(?:my|our|the)?\s*(?:nephew|brother|sister|cousin|friend|team|agency|vendor|it\s+(?:guy|team)|previous\s+dev(?:eloper)?|photographer|designer|copywriter)\b/i,
];

/**
 * Strict P1 technical & schedule blockers: ALWAYS locked to P1 (even if AI emitted P2 or P3).
 */
const STRICT_P1_BLOCKER_REGEX =
  /\b(?:auth(?:entication|orization)?|login|log\s*in|sign[- ]?in|oauth|magic\s+link|rbac|roles?|permissions?|payment(?:s)?|billing|subscription(?:s)?|gateway|invoic(?:e|es|ing)|razorpay|stripe|paypal|merchant\s+account|kyc|migration|migrate|deadline|launch\s+date|target\s+date)\b/i;

/**
 * Broad P1 architectural & scope blockers: NEVER allowed in P3 (promoted to P1 from P3).
 */
const P3_TO_P1_BLOCKER_REGEX =
  /\b(?:database|backend|back-end|apis?|webhooks?|scope|sitemap|phase\s*1)\b/i;

/**
 * Operational / infrastructure / ownership blockers: NEVER allowed in P3 (at lowest P2).
 */
const P2_FLOOR_BLOCKER_REGEX =
  /\b(?:hosting|dns|domain|deploy(?:ment)?|server|cloud\s+account|vercel|netlify|aws|cloudflare|shipping|fulfillment|courier|revision(?:s)?|sign[- ]?off|catalog|sku(?:s)?|inventory)\b/i;

const REVISION_QUESTION_COVERAGE_REGEX =
  /\b(?:revision(?:s)?|sign[- ]?off|approval\s+milestone|feedback\s+rounds?|rounds?\s+of\s+(?:feedback|revisions?|changes?|edits?)|stakeholder\s+review|approve\s+the\s+design|design\s+approval|review\s+before\s+build)\b/i;

const TENTATIVE_SCOPE_QUESTION_REGEX =
  /\b(?:include\b[^?]{0,60}\b(?:now|this\s+(?:project|build|launch)|phase\s*1)|save\s+(?:it|that|this)\s+for\s+later|leave\s+(?:it|that|this)\s+(?:out\s+)?for\s+later|defer(?:red)?\s+to\s+(?:later|phase\s*2)|want\s+to\s+(?:include|add)\b[^?]{0,50}\bor\s+(?:skip|wait|save|leave))\b/i;

const PRIORITY_ORDER: Record<QuestionPriority, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
};

const HEDGING_AND_FILLER_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'for',
  'of',
  'to',
  'in',
  'on',
  'with',
  'by',
  'at',
  'from',
  'as',
  'be',
  'is',
  'are',
  'we',
  'our',
  'their',
  'this',
  'that',
  'add',
  'adding',
  'build',
  'building',
  'create',
  'creating',
  'include',
  'including',
  'implement',
  'implementing',
  'integrate',
  'integrating',
  'develop',
  'developing',
  'need',
  'needs',
  'want',
  'wants',
  'would',
  'like',
  'could',
  'should',
  'can',
  'will',
  'maybe',
  'possibly',
  'perhaps',
  'probably',
  'might',
  'optional',
  'tentative',
  'potential',
  'possible',
  'ideally',
  'if',
  'not',
  'too',
  'hard',
  'time',
  'permits',
  'allows',
  'budget',
  'later',
  'eventually',
  'phase',
  '1',
  '2',
  'feature',
  'features',
  'functionality',
  'option',
  'section',
  'module',
  'interactive',
  'custom',
  'basic',
  'simple',
  'pending',
  'hitl',
]);

const GENERIC_SHARED_CLAUSE_TOKENS = new Set([
  'page',
  'site',
  'website',
  'app',
  'store',
  'setup',
  'config',
  'configuration',
  'design',
  'support',
  'integration',
  'system',
  'tool',
]);

const HEDGING_TITLE_PREFIX_REGEX =
  /^\s*(?:maybe|possibly|perhaps|probably|optional|tentative|potential|might|ideally|if\s+possible|pending)\b/i;

const SENTENCE_OR_VERB_PHRASE_REGEX =
  /\b(?:should|must|will|would|could|can|need(?:s)?|want(?:s)?|able\s+to|customers?|users?|visitors?|patients?|clients?|we\b|they\b|i\b|launching|building|creating|making|running|browse|buy|sell|easily|quickly|online\s+store|handmade\s+[^,]{0,25}\bstore)\b/i;

const BARE_VERB_ONLY_REGEX =
  /^(?:buy|browse|shop|order|book|track|login|log\s*in|sign\s*up|upload|download|export|sync|search|filter|pay|pay\s+online|checkout|ship|deliver)(?:\s+(?:easily|quickly|online))?$/i;

const CURATED_FEATURE_PATTERNS: Array<{ pattern: RegExp; label?: string }> = [
  { pattern: /\bfree\s+trial\s+(?:booking\s+)?form\b/i },
  { pattern: /\btrial\s+booking\s+form\b/i },
  { pattern: /\bclass\s+booking\b/i },
  { pattern: /\bsession\s+booking\b/i },
  { pattern: /\bappointment\s+booking(?:\s+form)?\b/i },
  { pattern: /\bslot\s+booking\b/i },
  { pattern: /\btable\s+booking\b/i },
  { pattern: /\bonline\s+booking\b/i },
  { pattern: /\bbooking\s+(?:calendar|form)\b/i },
  { pattern: /\bautomated\s+invoic(?:es|ing)\b/i },
  { pattern: /\bauto[- ]?invoic(?:es|ing)\b/i },
  { pattern: /\bsubscription\s+billing\b/i },
  { pattern: /\brecurring\s+billing\b/i },
  { pattern: /\bwhatsapp\s+order(?:ing|\s+button)\b/i },
  { pattern: /\bwhatsapp\s+(?:button|chat)\b/i },
  { pattern: /\bcontact\s+form\b/i },
  { pattern: /\binquiry\s+form\b/i },
  { pattern: /\blead\s+form\b/i },
  { pattern: /\border\s+form\b/i },
  { pattern: /\bclient\s+progress\s+tracking\b/i },
  { pattern: /\bprogress\s+tracking\b/i },
  { pattern: /\battendance\s+tracking\b/i },
  { pattern: /\border\s+tracking\b/i },
  { pattern: /\bemail\s+notifications?\b/i },
  { pattern: /\bsms\s+reminders?\b/i },
  { pattern: /\bcalendar\s+sync\b/i },
  { pattern: /\bcsv\s+export\b/i },
  { pattern: /\bpdf\s+(?:generation|reports?|invoices?|confirmations?|receipts?)\b/i },
  { pattern: /\badmin\s+(?:panel|dashboard)\b/i },
  { pattern: /\bclient\s+portal\b/i },
  { pattern: /\bmember\s+portal\b/i },
  { pattern: /\bstudent\s+portal\b/i },
  { pattern: /\bshopping\s+cart\b/i },
  { pattern: /\bonline\s+checkout\b/i },
  { pattern: /\bcheckout\s+flow\b/i },
  { pattern: /\bproduct\s+catalog\b/i },
  { pattern: /\binventory\s+management\b/i },
  { pattern: /\buser\s+login\b/i },
  { pattern: /\bsearch\s+and\s+filter(?:ing)?\b/i },
  { pattern: /\bfile\s+uploads?\b/i },
  { pattern: /\bpush\s+notifications?\b/i },
  { pattern: /\blive\s+chat\b/i },
  { pattern: /\bbarcode\s+scanning\b/i },
  { pattern: /\bcoupon\s+codes?\b/i },
  { pattern: /\bgst\s+invoice(?:\s+pdf)?\b/i },
];

const CURATED_SECTION_PATTERNS: RegExp[] = [
  /\bclass\s+timings?\b/i,
  /\bclass\s+schedule\b/i,
  /\btrainer\s+profiles?\b/i,
  /\bteam\s+profiles?\b/i,
  /\bmembership\s+plans?\b/i,
  /\bpricing\s+plans?\b/i,
  /\bcake\s+menu\b/i,
  /\binstagram\s+(?:photos?|feed)\b/i,
  /\bphoto\s+galler(?:y|ies)\b/i,
  /\bcase\s+studies\b/i,
  /\bgoogle\s+maps?\s+location\b/i,
  /\bweekly\s+workout\s+pdfs?\b/i,
  /\bsize\s+chart\b/i,
];

const PAGE_PHRASE_PATTERNS: RegExp[] = [
  /\bhome\s+page\b/gi,
  /\bmenu\s+page\b/gi,
  /\blanding\s+page\b/gi,
  /\bpricing\s+page\b/gi,
  /\babout\s+page\b/gi,
  /\bservices?\s+page\b/gi,
  /\bcontact\s+page\b/gi,
  /\bcheckout\s+page\b/gi,
  /\bproduct\s+page\b/gi,
  /\bblog\s+section\b/gi,
  /\badmin\s+dashboard\b/gi,
  /\bclient\s+portal\b/gi,
];

const ACTOR_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bcoaches?\b/i, label: 'coaches' },
  { pattern: /\btrainers?\b/i, label: 'trainers' },
  { pattern: /\bclients?\b/i, label: 'clients' },
  { pattern: /\bstudents?\b/i, label: 'students' },
  { pattern: /\bteachers?\b/i, label: 'teachers' },
  { pattern: /\badmins?\b/i, label: 'admins' },
  { pattern: /\bcustomers?\b/i, label: 'customers' },
  { pattern: /\bmembers?\b/i, label: 'members' },
  { pattern: /\bvendors?\b/i, label: 'vendors' },
  { pattern: /\bsellers?\b/i, label: 'sellers' },
  { pattern: /\bpatients?\b/i, label: 'patients' },
  { pattern: /\bdoctors?\b/i, label: 'doctors' },
  { pattern: /\bstaff\b/i, label: 'staff' },
];

const REGION_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(?:pan[- ]?)?india\b/i, label: 'India' },
  { pattern: /\bpune\b/i, label: 'Pune' },
  { pattern: /\bmumbai\b/i, label: 'Mumbai' },
  { pattern: /\bdelhi\b/i, label: 'Delhi' },
  { pattern: /\bbangalore|bengaluru\b/i, label: 'Bengaluru' },
  { pattern: /\b(?:united\s+states|usa|\bus\b)\b/i, label: 'the US' },
  { pattern: /\b(?:united\s+kingdom|\buk\b)\b/i, label: 'the UK' },
  { pattern: /\beurope|\beu\b/i, label: 'Europe' },
];

const STAKEHOLDER_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bco-?founder\b/i, label: 'your co-founder' },
  { pattern: /\bpartner\b/i, label: 'your partner' },
  { pattern: /\bboss\b/i, label: 'your boss' },
  { pattern: /\bceo\b/i, label: 'the CEO' },
  { pattern: /\binvestors?\b/i, label: 'your investors' },
  { pattern: /\bboard\b/i, label: 'the board' },
  { pattern: /\bmanager\b/i, label: 'your manager' },
  { pattern: /\bstakeholders?\b/i, label: 'stakeholders' },
];

function lowercaseLeadingNonAcronym(phrase: string): string {
  if (!phrase) return phrase;
  if (
    /^(?:[A-Z]{2,}|WhatsApp|Instagram|Google|Figma|Razorpay|Stripe|Shiprocket|India)\b/.test(
      phrase
    )
  ) {
    return phrase;
  }
  return phrase.charAt(0).toLowerCase() + phrase.slice(1);
}

/**
 * Sanitizes AI/user reason strings so literal "None", "N/A", "null", or
 * whitespace-only strings are treated as empty rather than rendered to users.
 */
export function sanitizeRiskNote(
  note: string | undefined | null
): string | undefined {
  if (typeof note !== 'string') return undefined;
  const trimmed = note.trim();
  if (!trimmed) return undefined;
  const stripped = trimmed.replace(/[.!?:;,\s]+$/g, '').trim();
  if (!stripped || EMPTY_REASON_REGEX.test(stripped)) {
    return undefined;
  }
  return trimmed;
}

/**
 * Detects unverified client prerequisites / external access dependencies
 * (e.g., "domain registered by nephew and needs to be checked later",
 * "need to find login/DNS/credentials", "will confirm access later").
 */
export function isClientPrerequisite(text: string): boolean {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return false;
  return CLIENT_PREREQUISITE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function scanClientPrerequisites(
  clauses: IndexedClause[]
): IndexedClause[] {
  return clauses.filter((clause) => isClientPrerequisite(clause.text));
}

interface PrerequisiteMeta {
  slug: string;
  label: string;
  priority: QuestionPriority;
  categoryLabel: string;
  topic: QuestionTopicKey | null;
  coverageRegex: RegExp;
  buildQuestion: (snippet: string) => string;
}

function classifyPrerequisite(text: string): PrerequisiteMeta {
  if (
    /\b(?:domain|dns|registrar|godaddy|namecheap|cloudflare|hosting|cpanel|server)\b/i.test(
      text
    )
  ) {
    return {
      slug: 'domain_hosting_access',
      label: 'Client Dependency: Domain, DNS & Hosting Access',
      priority: 'P2',
      categoryLabel: 'Content & Ownership',
      topic: 'hosting_revisions',
      coverageRegex:
        /\b(?:domain|dns|registrar|hosting)\b[^?]{0,80}\b(?:access|ownership|own|login|check|credentials?|verify)\b/i,
      buildQuestion: () =>
        'Can you check who has your domain and hosting login so we can launch smoothly?',
    };
  }

  if (
    /\b(?:payment|stripe|razorpay|paypal|merchant|billing|bank|kyc)\b/i.test(text)
  ) {
    return {
      slug: 'payment_account_access',
      label: 'Client Dependency: Payment Account & KYC Readiness',
      priority: 'P1',
      categoryLabel: 'Scope & Deadline',
      topic: 'payment_gateway',
      coverageRegex:
        /\b(?:payment|merchant|stripe|razorpay|paypal|kyc)\b[^?]{0,80}\b(?:access|account|credentials?|login|verify|ready|approved|pending)\b/i,
      buildQuestion: () =>
        'Can you confirm your payment gateway KYC and account access are ready before we start?',
    };
  }

  if (
    /\b(?:login|credentials?|password|api\s+keys?|account|access)\b/i.test(text)
  ) {
    return {
      slug: 'account_credentials',
      label: 'Client Dependency: Account Access & Credentials',
      priority: 'P2',
      categoryLabel: 'Content & Ownership',
      topic: null,
      coverageRegex:
        /\b(?:logins?|credentials?|passwords?|api\s+keys?|account\s+access)\b/i,
      buildQuestion: () =>
        'Can you locate and confirm the account logins we need before we get started?',
    };
  }

  return {
    slug: 'external_prerequisite',
    label: 'Client Dependency: Unverified Prerequisite',
    priority: 'P2',
    categoryLabel: 'Content & Ownership',
    topic: null,
    coverageRegex: /\b(?:prerequisite|dependency|confirm\s+before\s+we\s+start)\b/i,
    buildQuestion: (snippet) => {
      const compact = snippet.replace(/[.!?]+$/, '').slice(0, 70);
      return `Can you confirm "${compact}" before we kick off the project?`;
    },
  };
}

/**
 * Pure deterministic Clarity / Ambiguity Risk Score (0–100).
 * Reused on the frontend so resolving HITL items or editing TBC fields
 * recalculates the score instantaneously with zero API calls.
 */
export function calculateClarityScore(
  requirements: ExtractedRequirement[],
  missingDecisions: MissingDecision[],
  presetId: PresetId,
  customPillars?: PresetPillarRule[]
): ClarityScoreBreakdown {
  const activePillars = resolveActivePillars(presetId, customPillars);
  const totalPillars = activePillars.length;
  const presetPillarMap = new Map(activePillars.map((p) => [p.key, p]));

  const unresolvedPresetKeys = new Set(
    missingDecisions
      .filter((m) => !m.isResolved && presetPillarMap.has(m.pillarKey))
      .map((m) => m.pillarKey)
  );
  const unresolvedPresetPillars = unresolvedPresetKeys.size;
  const unresolvedDependencies = missingDecisions.filter(
    (m) => !m.isResolved && !presetPillarMap.has(m.pillarKey)
  ).length;

  const missingBlockers = unresolvedPresetPillars + unresolvedDependencies;
  const confirmedPillars = Math.max(0, totalPillars - unresolvedPresetPillars);

  let totalWeight = 0;
  let confirmedWeight = 0;
  for (const pillar of activePillars) {
    const w =
      typeof pillar.weight === 'number' && Number.isFinite(pillar.weight)
        ? Math.max(1, Math.min(5, pillar.weight))
        : 1;
    totalWeight += w;
    if (!unresolvedPresetKeys.has(pillar.key)) {
      confirmedWeight += w;
    }
  }

  const unclearCount = requirements.filter((r) => r.status === 'Unclear').length;
  const pendingTriageCount = requirements.filter(
    (r) =>
      r.status === 'Needs_User_Call' &&
      (r.triage_decision ?? 'pending') === 'pending'
  ).length;
  const confirmedReqCount = requirements.filter(
    (r) => r.status === 'Confirmed'
  ).length;

  const pillarPoints =
    totalWeight > 0 ? (confirmedWeight / totalWeight) * 70 : 0;
  const unclearPenalty = Math.min(20, unclearCount * 5);
  const triagePenalty = Math.min(10, pendingTriageCount * 5);
  const dependencyPenalty = Math.min(10, unresolvedDependencies * 4);
  const clarityBonus = Math.max(
    0,
    30 - unclearPenalty - triagePenalty - dependencyPenalty
  );

  const baseScore =
    confirmedReqCount === 0 && confirmedPillars === 0
      ? Math.min(20, Math.round(clarityBonus * 0.5))
      : Math.round(pillarPoints + clarityBonus);

  const score = Math.max(0, Math.min(100, baseScore));

  let riskLevel: ClarityScoreBreakdown['riskLevel'] = 'High Scope Creep Risk';
  if (score >= 75) {
    riskLevel = 'Low Risk';
  } else if (score >= 45) {
    riskLevel = 'Moderate Risk';
  }

  return {
    score,
    riskLevel,
    confirmedPillars,
    totalPillars,
    unclearCount,
    missingBlockers,
    pendingTriageCount,
  };
}

function sanitizeClauseIds(
  ids: number[] | undefined,
  clauseMap: Map<number, IndexedClause>
): number[] {
  if (!Array.isArray(ids)) return [];
  const validSet = new Set<number>();
  for (const id of ids) {
    if (Number.isInteger(id) && clauseMap.has(id)) {
      validSet.add(id);
    }
  }
  return Array.from(validSet).sort((a, b) => a - b);
}

function normalizeFingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singularizeToken(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) {
    return `${token.slice(0, -3)}y`;
  }
  if (
    token.length > 3 &&
    token.endsWith('s') &&
    !token.endsWith('ss') &&
    !token.endsWith('us') &&
    !token.endsWith('is')
  ) {
    return token.slice(0, -1);
  }
  return token;
}

function extractCoreTokens(text: string): string[] {
  const words = normalizeFingerprint(text).split(' ').filter(Boolean);
  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const word of words) {
    if (HEDGING_AND_FILLER_STOPWORDS.has(word)) continue;
    const normalized = singularizeToken(word);
    if (HEDGING_AND_FILLER_STOPWORDS.has(normalized)) continue;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      tokens.push(normalized);
    }
  }

  return tokens;
}

/**
 * Deterministic near-duplicate matcher for deliverable titles and HITL statements.
 */
export function areDeliverableNamesNearDuplicate(a: string, b: string): boolean {
  const fpA = normalizeFingerprint(a);
  const fpB = normalizeFingerprint(b);
  if (!fpA || !fpB) return false;
  if (fpA === fpB) return true;

  const tokensA = extractCoreTokens(a);
  const tokensB = extractCoreTokens(b);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);

  let intersectionCount = 0;
  for (const t of setA) {
    if (setB.has(t)) intersectionCount++;
  }
  if (intersectionCount === 0) return false;

  if (setA.size === setB.size && intersectionCount === setA.size) {
    return true;
  }

  const minSize = Math.min(setA.size, setB.size);
  if (minSize >= 2 && intersectionCount === minSize) {
    return true;
  }

  const unionSize = setA.size + setB.size - intersectionCount;
  if (unionSize > 0 && intersectionCount / unionSize >= 0.7) {
    return true;
  }

  return false;
}

function shareMeaningfulNonGenericToken(a: string, b: string): boolean {
  const tokensA = extractCoreTokens(a).filter(
    (t) => !GENERIC_SHARED_CLAUSE_TOKENS.has(t)
  );
  const tokensB = new Set(
    extractCoreTokens(b).filter((t) => !GENERIC_SHARED_CLAUSE_TOKENS.has(t))
  );
  return tokensA.some((t) => tokensB.has(t));
}

function pickCleanerDeliverableTitle(titleA: string, titleB: string): string {
  const a = titleA.trim();
  const b = titleB.trim();
  if (!a) return b;
  if (!b) return a;

  const aHedged =
    HEDGING_TITLE_PREFIX_REGEX.test(a) || CONDITIONAL_STATEMENT_REGEX.test(a);
  const bHedged =
    HEDGING_TITLE_PREFIX_REGEX.test(b) || CONDITIONAL_STATEMENT_REGEX.test(b);

  if (aHedged && !bHedged) return b;
  if (bHedged && !aHedged) return a;

  const aWords = a.split(/\s+/).length;
  const bWords = b.split(/\s+/).length;
  if (aWords >= 2 && bWords >= 2) {
    return a.length <= b.length ? a : b;
  }
  return aWords >= bWords ? a : b;
}

function mergeClauseIdLists(a: number[], b: number[]): number[] {
  const merged = new Set<number>();
  for (const id of a) merged.add(id);
  for (const id of b) merged.add(id);
  return Array.from(merged).sort((x, y) => x - y);
}

/**
 * Deterministic deliverable deduplication & HITL reconciliation pass.
 * Kept intact for backwards-compatible BriefAnalysisResult & benchmark invariants.
 */
export function deduplicateDeliverables(
  deliverables: DeliverableItem[],
  requirements: ExtractedRequirement[]
): DeliverableItem[] {
  const pendingHitlReqs = requirements.filter(
    (r) =>
      r.status === 'Needs_User_Call' &&
      (r.triage_decision ?? 'pending') === 'pending'
  );

  const confirmedClauseIds = new Set<number>();
  for (const req of requirements) {
    if (req.status === 'Confirmed') {
      for (const cid of req.clause_ids) confirmedClauseIds.add(cid);
    }
  }

  const pendingHitlExclusiveClauseIds = new Set<number>();
  for (const req of pendingHitlReqs) {
    for (const cid of req.clause_ids) {
      if (!confirmedClauseIds.has(cid)) {
        pendingHitlExclusiveClauseIds.add(cid);
      }
    }
  }

  const findMatchingPendingHitl = (
    item: DeliverableItem
  ): ExtractedRequirement | undefined => {
    for (const req of pendingHitlReqs) {
      if (areDeliverableNamesNearDuplicate(item.title, req.statement)) {
        return req;
      }
    }

    for (const req of pendingHitlReqs) {
      const sharesClause = item.clause_ids.some((cid) =>
        req.clause_ids.includes(cid)
      );
      if (!sharesClause) continue;

      if (shareMeaningfulNonGenericToken(item.title, req.statement)) {
        return req;
      }

      const exclusivelyBoundToThisHitlClause =
        item.clause_ids.length > 0 &&
        item.clause_ids.every((cid) => req.clause_ids.includes(cid)) &&
        item.clause_ids.every((cid) => pendingHitlExclusiveClauseIds.has(cid));

      if (exclusivelyBoundToThisHitlClause) {
        return req;
      }
    }

    return undefined;
  };

  const mergedList: DeliverableItem[] = [];
  const mergedHitlIds: Array<string | undefined> = [];

  for (const rawItem of deliverables) {
    const cleanTitle = (rawItem.title ?? '').trim();
    if (!cleanTitle) continue;

    const cleanNote = sanitizeRiskNote(rawItem.note);
    const matchedHitl = findMatchingPendingHitl(rawItem);

    const normalizedIncoming: DeliverableItem = {
      ...rawItem,
      title: cleanTitle,
      clause_ids: matchedHitl
        ? mergeClauseIdLists(rawItem.clause_ids, matchedHitl.clause_ids)
        : [...rawItem.clause_ids].sort((a, b) => a - b),
      status: matchedHitl ? 'To be confirmed' : rawItem.status,
      note: matchedHitl ? PENDING_HITL_NOTE : cleanNote,
    };

    let duplicateIndex = -1;
    for (let i = 0; i < mergedList.length; i++) {
      const existing = mergedList[i];
      const existingHitlId = mergedHitlIds[i];

      const sameHitlReq = Boolean(
        matchedHitl && existingHitlId && matchedHitl.id === existingHitlId
      );
      const nearDuplicateName = areDeliverableNamesNearDuplicate(
        existing.title,
        normalizedIncoming.title
      );
      const sharesClauseAndTopic =
        existing.clause_ids.some((cid) =>
          normalizedIncoming.clause_ids.includes(cid)
        ) &&
        shareMeaningfulNonGenericToken(existing.title, normalizedIncoming.title);

      if (sameHitlReq || nearDuplicateName || sharesClauseAndTopic) {
        duplicateIndex = i;
        break;
      }
    }

    if (duplicateIndex === -1) {
      mergedList.push(normalizedIncoming);
      mergedHitlIds.push(matchedHitl?.id);
    } else {
      const existing = mergedList[duplicateIndex];
      const resolvedHitl =
        matchedHitl ??
        (mergedHitlIds[duplicateIndex]
          ? pendingHitlReqs.find((r) => r.id === mergedHitlIds[duplicateIndex])
          : undefined);

      const combinedClauseIds = mergeClauseIdLists(
        existing.clause_ids,
        normalizedIncoming.clause_ids
      );
      const bestTitle = pickCleanerDeliverableTitle(
        existing.title,
        normalizedIncoming.title
      );
      const combinedCompleted =
        existing.completed || normalizedIncoming.completed;

      let finalStatus: DeliverableItem['status'];
      let finalNote: string | undefined;

      if (resolvedHitl) {
        finalStatus = 'To be confirmed';
        finalNote = PENDING_HITL_NOTE;
      } else {
        const existingIsRiskHold = Boolean(
          existing.note &&
            /revision\s*\/\s*sign[- ]?off|awaiting\s+client/i.test(existing.note)
        );
        const incomingIsRiskHold = Boolean(
          normalizedIncoming.note &&
            /revision\s*\/\s*sign[- ]?off|awaiting\s+client/i.test(
              normalizedIncoming.note
            )
        );

        if (existingIsRiskHold || incomingIsRiskHold) {
          finalStatus = 'To be confirmed';
          finalNote = existingIsRiskHold
            ? existing.note
            : normalizedIncoming.note;
        } else if (
          existing.status === 'Confirmed' ||
          normalizedIncoming.status === 'Confirmed'
        ) {
          finalStatus = 'Confirmed';
          const candidateNote = existing.note ?? normalizedIncoming.note;
          finalNote =
            candidateNote && !/\bpending\s+hitl\b/i.test(candidateNote)
              ? candidateNote
              : undefined;
        } else {
          finalStatus = 'To be confirmed';
          finalNote = existing.note ?? normalizedIncoming.note;
        }
      }

      mergedList[duplicateIndex] = {
        ...existing,
        title: bestTitle,
        status: finalStatus,
        completed: combinedCompleted,
        clause_ids: combinedClauseIds,
        note: sanitizeRiskNote(finalNote),
      };
      mergedHitlIds[duplicateIndex] = resolvedHitl?.id;
    }
  }

  return mergedList;
}

function defaultCategoryLabel(priority: QuestionPriority): string {
  switch (priority) {
    case 'P1':
      return 'Scope & Deadline';
    case 'P2':
      return 'Content & Ownership';
    case 'P3':
      return 'Design & Polish';
  }
}

/**
 * Enforces deterministic priority floor so P1 technical/scope blockers and P2 infra/operational
 * questions NEVER leak into "P3 Design & Polish".
 */
function enforceQuestionPriorityFloor(
  priority: QuestionPriority,
  categoryLabel: string | undefined,
  question: string,
  sourceRef: string | undefined,
  missingDecisions: MissingDecision[]
): { priority: QuestionPriority; categoryLabel: string } {
  const combined = `${question} ${sourceRef ?? ''}`;
  let enforced: QuestionPriority = priority;

  if (STRICT_P1_BLOCKER_REGEX.test(combined)) {
    enforced = 'P1';
  } else if (enforced === 'P3' && P3_TO_P1_BLOCKER_REGEX.test(combined)) {
    enforced = 'P1';
  } else if (enforced === 'P3' && P2_FLOOR_BLOCKER_REGEX.test(combined)) {
    enforced = 'P2';
  }

  if (enforced !== 'P1') {
    const p1Missing = missingDecisions.filter(
      (m) => !m.isResolved && m.priority === 'P1'
    );
    const matchesP1Missing = p1Missing.some((m) => {
      if (
        sourceRef &&
        sourceRef.toLowerCase().includes(m.label.toLowerCase())
      ) {
        return true;
      }
      return (
        (m.pillarKey === 'payment_gateway' ||
          m.pillarKey === 'auth_roles' ||
          m.pillarKey === 'deadline' ||
          m.pillarKey === 'booking_rules') &&
        doesQuestionCoverPillar(question, m.pillarKey, sourceRef)
      );
    });
    if (matchesP1Missing) {
      enforced = 'P1';
    }
  }

  const trimmedLabel = (categoryLabel ?? '').trim();
  const isDesignPolishLabel = /^design\s*(&|and)\s*polish$/i.test(trimmedLabel);
  const safeLabel =
    !trimmedLabel || (enforced !== 'P3' && isDesignPolishLabel)
      ? defaultCategoryLabel(enforced)
      : trimmedLabel;

  return {
    priority: enforced,
    categoryLabel: safeLabel,
  };
}

function pillarKeyToTopic(pillarKey: string): QuestionTopicKey | null {
  switch (pillarKey) {
    case 'visual_references':
      return 'visual_references';
    case 'deadline':
      return 'deadline';
    case 'pages_scope':
      return 'pages_scope';
    case 'core_features':
      return 'core_features';
    case 'content_owner':
      return 'content_owner';
    case 'definition_of_done':
      return 'hosting_revisions';
    case 'auth_roles':
      return 'auth_roles';
    case 'payment_gateway':
      return 'payment_gateway';
    case 'shipping_rules':
      return 'shipping_rules';
    case 'catalog_inventory':
      return 'catalog_inventory';
    case 'data_ownership':
      return 'data_ownership';
    case 'booking_rules':
      return 'booking_rules';
    case 'confirmations_reminders':
      return 'confirmations_reminders';
    default:
      return null;
  }
}

function extractClauseIdsFromRef(sourceRef?: string): number[] {
  if (!sourceRef) return [];
  const matches = sourceRef.match(/\[C(\d+)\]/g);
  if (!matches) return [];
  return Array.from(
    new Set(
      matches
        .map((m) => Number(m.replace(/[^\d]/g, '')))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  );
}

/**
 * Classifies a client question into its canonical deduplication topic.
 * Returns null for distinct tentative-scope ("Needs your call") questions
 * so multiple optional features are never merged into one.
 */
export function classifyQuestionTopic(
  question: string,
  sourceRef?: string,
  context?: BriefQuestionContext,
  conditionalClauseIds?: Set<number>
): QuestionTopicKey | null {
  const refIds = extractClauseIdsFromRef(sourceRef);
  const citesConditionalClause =
    Boolean(conditionalClauseIds) &&
    refIds.length > 0 &&
    refIds.every((id) => conditionalClauseIds!.has(id));

  if (
    TENTATIVE_SCOPE_QUESTION_REGEX.test(question) ||
    (citesConditionalClause &&
      /\b(?:include|add|build|keep|later|now|skip|wait|phase)\b/i.test(question))
  ) {
    return null;
  }

  const refLower = (sourceRef ?? '').toLowerCase();
  if (refLower) {
    if (refLower.includes('visual references')) return 'visual_references';
    if (refLower.includes('target launch date') || refLower.includes('deadline')) {
      return 'deadline';
    }
    if (refLower.includes('total pages') || refLower.includes('pages_scope')) {
      return 'pages_scope';
    }
    if (refLower.includes('core functional') || refLower.includes('core_features')) {
      return 'core_features';
    }
    if (refLower.includes('content, copy') || refLower.includes('content_owner')) {
      return 'content_owner';
    }
    if (
      refLower.includes('hosting, domain') ||
      refLower.includes('domain, dns') ||
      refLower.includes('revision / sign-off') ||
      refLower.includes('definition_of_done')
    ) {
      return 'hosting_revisions';
    }
    if (refLower.includes('user roles') || refLower.includes('auth_roles')) {
      return 'auth_roles';
    }
    if (refLower.includes('payment') || refLower.includes('payment_gateway')) {
      return 'payment_gateway';
    }
    if (refLower.includes('shipping') || refLower.includes('shipping_rules')) {
      return 'shipping_rules';
    }
    if (refLower.includes('catalog') || refLower.includes('catalog_inventory')) {
      return 'catalog_inventory';
    }
    if (refLower.includes('database, api') || refLower.includes('data_ownership')) {
      return 'data_ownership';
    }
    if (refLower.includes('booking slots') || refLower.includes('booking_rules')) {
      return 'booking_rules';
    }
    if (
      refLower.includes('confirmations, reminders') ||
      refLower.includes('confirmations_reminders')
    ) {
      return 'confirmations_reminders';
    }
  }

  const orderedTopicChecks: Array<{
    topic: QuestionTopicKey;
    pillarKey: string;
  }> = [
    { topic: 'payment_gateway', pillarKey: 'payment_gateway' },
    { topic: 'auth_roles', pillarKey: 'auth_roles' },
    { topic: 'shipping_rules', pillarKey: 'shipping_rules' },
    { topic: 'catalog_inventory', pillarKey: 'catalog_inventory' },
    { topic: 'data_ownership', pillarKey: 'data_ownership' },
    { topic: 'booking_rules', pillarKey: 'booking_rules' },
    { topic: 'confirmations_reminders', pillarKey: 'confirmations_reminders' },
    { topic: 'visual_references', pillarKey: 'visual_references' },
    { topic: 'deadline', pillarKey: 'deadline' },
    { topic: 'hosting_revisions', pillarKey: 'definition_of_done' },
    { topic: 'content_owner', pillarKey: 'content_owner' },
    { topic: 'pages_scope', pillarKey: 'pages_scope' },
    { topic: 'core_features', pillarKey: 'core_features' },
  ];

  for (const entry of orderedTopicChecks) {
    if (
      entry.topic === 'hosting_revisions' &&
      REVISION_QUESTION_COVERAGE_REGEX.test(question)
    ) {
      return 'hosting_revisions';
    }
    const pattern = PILLAR_QUESTION_COVERAGE_PATTERNS[entry.pillarKey];
    if (pattern && pattern.test(question)) {
      return entry.topic;
    }
  }

  if (doesQuestionCoverPillar(question, 'core_features', sourceRef, context)) {
    return 'core_features';
  }

  return null;
}

function cleanStatedFragment(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(
      /^(?:a|an|the|our|my|your|full|new|basic|simple|modern|clean|sleek|fast|mobile[- ]friendly)\s+/i,
      ''
    )
    .replace(/[.!?:;]+$/, '')
    .trim();

  if (!cleaned || cleaned.length < 3 || cleaned.length > 36) return null;
  const words = cleaned.split(/\s+/);
  if (words.length > 4) return null;
  if (SENTENCE_OR_VERB_PHRASE_REGEX.test(cleaned)) return null;
  if (BARE_VERB_ONLY_REGEX.test(cleaned)) return null;
  if (
    /^(?:website|site|web\s*app|app|online\s+store|store|project|mobile\s+phones?)$/i.test(
      cleaned
    )
  ) {
    return null;
  }
  return lowercaseLeadingNonAcronym(cleaned);
}

/**
 * Extracts grounded feature/page/section/actor/region topics strictly from the user's
 * own clauses and confirmed requirements so questions acknowledge what the client
 * already stated without hallucinating or stuffing raw sentences.
 */
function extractBriefContext(
  presetId: PresetId,
  clauses: IndexedClause[],
  requirements: ExtractedRequirement[],
  vagueHits: VagueTermHit[]
): BriefQuestionContext {
  const confirmedReqs = requirements.filter((r) => r.status === 'Confirmed');
  const confirmedText = confirmedReqs.map((r) => r.statement).join(' ');
  const fullText = [
    ...clauses.map((c) => c.text),
    ...requirements.map((r) => r.statement),
  ].join(' ');

  const features: string[] = [];
  const seenFeatures = new Set<string>();
  const addFeature = (value: string) => {
    const normalized = lowercaseLeadingNonAcronym(
      value.trim().replace(/\s+/g, ' ')
    );
    const key = normalized.toLowerCase();
    if (!normalized || seenFeatures.has(key)) return;
    seenFeatures.add(key);
    features.push(normalized);
  };

  for (const entry of CURATED_FEATURE_PATTERNS) {
    const match =
      (confirmedText || fullText).match(entry.pattern) ??
      fullText.match(entry.pattern);
    if (match) {
      addFeature(entry.label ?? match[0]);
    }
    if (features.length >= 3) break;
  }

  if (features.length < 2) {
    const genericFeatureRegex =
      /\b([a-z]{3,14}\s+(?:booking|invoicing|invoices|billing|tracking|notifications|reminders|portal|dashboard|checkout|catalog|form|sync))\b/gi;
    const stopPrefixes = new Set([
      'need',
      'want',
      'with',
      'have',
      'that',
      'this',
      'some',
      'make',
      'build',
      'your',
      'our',
      'the',
      'and',
      'for',
    ]);
    let match: RegExpExecArray | null;
    while ((match = genericFeatureRegex.exec(fullText)) !== null) {
      const phrase = match[1].trim().replace(/\s+/g, ' ');
      const firstWord = phrase.split(' ')[0].toLowerCase();
      if (stopPrefixes.has(firstWord)) continue;
      addFeature(phrase);
      if (features.length >= 3) break;
    }
  }

  const pages: string[] = [];
  const seenPages = new Set<string>();
  for (const pattern of PAGE_PHRASE_PATTERNS) {
    const regex = new RegExp(pattern.source, 'gi');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(fullText)) !== null) {
      const phrase = lowercaseLeadingNonAcronym(
        match[0].trim().replace(/\s+/g, ' ')
      );
      const key = phrase.toLowerCase();
      if (!seenPages.has(key)) {
        seenPages.add(key);
        pages.push(phrase);
      }
      if (pages.length >= 3) break;
    }
    if (pages.length >= 3) break;
  }

  const statedItems: string[] = [];
  const seenStated = new Set<string>();
  const addStated = (value: string) => {
    const normalized = lowercaseLeadingNonAcronym(
      value.trim().replace(/\s+/g, ' ')
    );
    const key = normalized.toLowerCase();
    if (!normalized || seenStated.has(key)) return;
    seenStated.add(key);
    statedItems.push(normalized);
  };

  for (const pattern of CURATED_SECTION_PATTERNS) {
    const match =
      (confirmedText || fullText).match(pattern) ?? fullText.match(pattern);
    if (match) {
      addStated(match[0]);
    }
    if (statedItems.length >= 3) break;
  }

  for (const feat of features) {
    if (statedItems.length >= 3) break;
    addStated(feat);
  }

  if (statedItems.length < 3) {
    for (const req of confirmedReqs) {
      if (req.category !== 'Deliverable' && req.category !== 'Feature') continue;
      const afterLeadMatch = req.statement.match(
        /\b(?:with|showing|show|including|include|includes)\s+(.+)$/i
      );
      if (!afterLeadMatch) continue;
      const parts = afterLeadMatch[1].split(/\s*,\s*|\s+\band\b\s+|\s*\+\s*/i);
      for (const part of parts) {
        const cleaned = cleanStatedFragment(part);
        if (cleaned) {
          addStated(cleaned);
        }
        if (statedItems.length >= 3) break;
      }
      if (statedItems.length >= 3) break;
    }
  }

  const actors: string[] = [];
  const seenActors = new Set<string>();
  for (const actor of ACTOR_PATTERNS) {
    if (actor.pattern.test(fullText) && !seenActors.has(actor.label)) {
      seenActors.add(actor.label);
      actors.push(actor.label);
    }
    if (actors.length >= 3) break;
  }

  let region: string | undefined;
  for (const entry of REGION_PATTERNS) {
    if (entry.pattern.test(fullText)) {
      region = entry.label;
      break;
    }
  }

  const urgencyHit = vagueHits.find((h) => h.category === 'vague_urgency');
  const designTerms = Array.from(
    new Set(
      vagueHits
        .filter((h) => h.category === 'subjective_design')
        .map((h) => h.term.toLowerCase())
    )
  ).slice(0, 3);

  return {
    presetId,
    features,
    pages,
    statedItems,
    actors,
    region,
    urgencyHint: urgencyHit?.term,
    designTerms,
  };
}

function detectStakeholderPhrase(text: string): string | undefined {
  for (const entry of STAKEHOLDER_PATTERNS) {
    if (entry.pattern.test(text)) {
      return entry.label;
    }
  }
  return undefined;
}

function scoreQuestionSpecificity(
  question: string,
  sourceRef: string | undefined,
  origin: 'ai' | 'rule' | 'fallback',
  context: BriefQuestionContext
): number {
  let score = origin === 'ai' ? 30 : origin === 'rule' ? 15 : 5;
  const qLower = question.toLowerCase();

  if (sourceRef && /\[C\d+\]/.test(sourceRef)) {
    score += 10;
  }
  if (sourceRef && /^Missing:/i.test(sourceRef)) {
    score -= 10;
  }

  const briefNouns = [
    ...context.features,
    ...context.pages,
    ...context.statedItems,
    ...context.actors,
    ...(context.region ? [context.region] : []),
  ];
  for (const noun of briefNouns) {
    if (noun && qLower.includes(noun.toLowerCase())) {
      score += 6;
    }
  }

  return score;
}

/**
 * Deterministic Post-Processor running after LLM Pass 2 (or Offline Fallback):
 * 1. Validates every clause_id against [1..clauses.length]; drops ungrounded claims.
 * 2. Reconstructs 100% verbatim quotes directly from clause offsets.
 * 3. Routes unverified client prerequisites/external dependencies into Missing Decisions + Questions (never HITL or Deliverables).
 * 4. Flags late-stage stakeholder review / unlimited revision traps as Revision / Sign-Off Risk in Unclear.
 * 5. Blocks subjective deadlines & conditional phrasing from Confirmed scope; sanitizes HITL reason strings.
 * 6. Enforces multi-decision pillar satisfaction so broad single-keyword matches don't resolve complex pillars.
 * 7. Ensures pre-scanned vague terms are surfaced in Unclear.
 * 8. Audits all active Preset Pillars and injects any unaddressed pillar + detected client dependencies as 'To be confirmed'.
 * 9. Normalizes & deduplicates Deliverables Checklist across Pass 1 + HITL (kept backwards-compatible).
 * 10. Normalizes, topic-deduplicates, and prioritizes Client Questions (P1 -> P2 -> P3, max 8).
 */
export function applyGuardrails(input: GuardrailInput): GuardrailOutput {
  const activePillars = resolveActivePillars(
    input.presetId,
    input.customPillars
  );
  const activePillarMap = new Map(activePillars.map((p) => [p.key, p]));
  const validPillarKeys = new Set(activePillars.map((p) => p.key));
  const clauseMap = new Map<number, IndexedClause>(
    input.clauses.map((c) => [c.id, c])
  );
  const conditionalClauseIds = new Set(
    input.vagueHits
      .filter((h) => h.category === 'conditional')
      .map((h) => h.clauseId)
  );
  const revisionTraps = scanRevisionTraps(input.clauses);
  const revisionTrapClauseIds = new Set(revisionTraps.map((h) => h.clauseId));
  const prerequisiteClauses = scanClientPrerequisites(input.clauses);
  const prerequisiteClauseIds = new Set(prerequisiteClauses.map((c) => c.id));

  const auditLog: AdversarialAuditAction[] = [...input.auditLog];
  const requirements: ExtractedRequirement[] = [];
  const seenReqFingerprints = new Set<string>();

  const detectedPrerequisites = new Map<
    string,
    { meta: PrerequisiteMeta; clauseIds: Set<number>; snippets: string[] }
  >();

  const registerPrerequisite = (text: string, clauseIds: number[]) => {
    const meta = classifyPrerequisite(text);
    const existing = detectedPrerequisites.get(meta.slug);
    const cleanSnippet = text.trim().replace(/\s+/g, ' ').slice(0, 140);
    if (existing) {
      for (const cid of clauseIds) existing.clauseIds.add(cid);
      if (cleanSnippet && !existing.snippets.includes(cleanSnippet)) {
        existing.snippets.push(cleanSnippet);
      }
    } else {
      detectedPrerequisites.set(meta.slug, {
        meta,
        clauseIds: new Set(clauseIds),
        snippets: cleanSnippet ? [cleanSnippet] : [],
      });
    }
  };

  for (const clause of prerequisiteClauses) {
    registerPrerequisite(clause.text, [clause.id]);
  }

  if (input.hinglishSignals?.pendingCues) {
    for (const cue of input.hinglishSignals.pendingCues) {
      if (cue.category === 'kyc_payment') {
        registerPrerequisite(`Payment / KYC pending: ${cue.clauseText}`, [
          cue.clauseId,
        ]);
      } else if (cue.category === 'domain_hosting') {
        registerPrerequisite(`Domain / hosting access pending: ${cue.clauseText}`, [
          cue.clauseId,
        ]);
      }
    }
  }

  let reqCounter = 1;

  for (const raw of input.rawRequirements) {
    let statement = (raw.statement ?? '').trim();
    if (!statement) continue;

    const validIds = sanitizeClauseIds(raw.clause_ids, clauseMap);

    // Invariant 1: Never allow an ungrounded Confirmed or Unclear requirement without valid clause pointers
    if (validIds.length === 0) {
      auditLog.push({
        originalStatement: statement,
        action: 'stripped',
        reason:
          'Deterministic Guardrail dropped claim with zero valid source clause_ids.',
        clause_ids: [],
      });
      continue;
    }

    const quotes = validIds.map((id) => clauseMap.get(id)!.text);
    const combinedQuoteText = quotes.join(' ');
    const cleanedQuoteText =
      quotes
        .map((q) => stripWhatsAppLinePrefix(q).cleaned)
        .join(' ')
        .trim() || combinedQuoteText;

    // Invariant 2: Route unverified client prerequisites out of HITL & Deliverables
    const matchesClientPrerequisite =
      isClientPrerequisite(statement) ||
      (validIds.length > 0 &&
        validIds.every((id) => prerequisiteClauseIds.has(id))) ||
      (raw.status === 'Needs_User_Call' &&
        isClientPrerequisite(cleanedQuoteText));

    if (matchesClientPrerequisite) {
      registerPrerequisite(cleanedQuoteText || statement, validIds);
      auditLog.push({
        originalStatement: statement,
        action: 'stripped',
        reason:
          'Guardrail routed unverified client prerequisite/dependency to Missing Decisions & Client Questions instead of HITL scope triage or Deliverables.',
        clause_ids: validIds,
      });
      continue;
    }

    let status: RequirementStatus = raw.status;
    let pillarKey =
      raw.pillarKey && validPillarKeys.has(raw.pillarKey)
        ? raw.pillarKey
        : undefined;
    let riskNote = sanitizeRiskNote(raw.risk_note);

    // Invariant 2a: Catch late-stage stakeholder review / unlimited revision traps
    const isRevisionTrap =
      validIds.some((id) => revisionTrapClauseIds.has(id)) ||
      hasRevisionTrap(statement) ||
      hasRevisionTrap(cleanedQuoteText);

    if (isRevisionTrap && status === 'Confirmed') {
      const originalStatement = statement;
      status = 'Unclear';
      pillarKey = undefined;
      if (!/^revision\s*\/\s*sign[- ]?off\s*risk/i.test(statement)) {
        statement = `Revision / Sign-Off Risk: ${statement}`;
      }
      riskNote =
        riskNote && /revision\s*\/\s*sign[- ]?off\s*risk/i.test(riskNote)
          ? riskNote
          : 'Revision / Sign-Off Risk: Post-build stakeholder review or open-ended revision phrasing risks unpriced rework and missed deadlines unless revision caps and sign-off milestones are locked upfront.';
      auditLog.push({
        originalStatement,
        action: 'demoted_to_unclear',
        reason:
          'Guardrail flagged late-stage stakeholder review / unlimited revision trap as Revision / Sign-Off Risk instead of Confirmed.',
        clause_ids: validIds,
        revisedStatement: statement,
      });
    } else if (isRevisionTrap && status === 'Unclear') {
      if (
        !riskNote ||
        !/revision\s*\/\s*sign[- ]?off\s*risk/i.test(riskNote)
      ) {
        riskNote =
          'Revision / Sign-Off Risk: Post-build stakeholder review or open-ended revision phrasing risks unpriced rework unless revision caps and sign-off milestones are agreed upfront.';
      }
    }

    // Invariant 2b: Block vague urgency ("ASAP", "quickly", "jaldi") from falsely satisfying the Deadline pillar
    if (
      status === 'Confirmed' &&
      (pillarKey === 'deadline' || raw.category === 'Timeline') &&
      !CONCRETE_TIME_ANCHOR_REGEX.test(cleanedQuoteText)
    ) {
      status = 'Unclear';
      pillarKey = undefined;
      riskNote =
        riskNote ??
        'Urgency language detected without an exact calendar launch date or milestone duration.';
      auditLog.push({
        originalStatement: statement,
        action: 'demoted_to_unclear',
        reason:
          'Guardrail blocked subjective urgency from satisfying concrete Deadline pillar.',
        clause_ids: validIds,
      });
    }

    // Invariant 3: Route conditional phrasing into HITL "Needs Your Call" instead of Confirmed
    const allClausesConditional = validIds.every((id) =>
      conditionalClauseIds.has(id)
    );
    if (
      status === 'Confirmed' &&
      (allClausesConditional || CONDITIONAL_STATEMENT_REGEX.test(statement))
    ) {
      status = 'Needs_User_Call';
      pillarKey = undefined;
      riskNote = riskNote ?? DEFAULT_HITL_REASON;
      auditLog.push({
        originalStatement: statement,
        action: 'demoted_to_triage',
        reason:
          'Guardrail routed conditional phrasing to HITL Needs Your Call bar.',
        clause_ids: validIds,
      });
    }

    // Invariant 4: Prevent single broad keywords from falsely satisfying multi-decision pillars
    if (
      status === 'Confirmed' &&
      pillarKey &&
      !isPillarSatisfied(
        pillarKey,
        cleanedQuoteText,
        activePillarMap.get(pillarKey)
      )
    ) {
      const rejectedPillar = pillarKey;
      pillarKey = undefined;
      auditLog.push({
        originalStatement: statement,
        action: 'trimmed',
        reason: `Guardrail cleared false pillar satisfaction for "${rejectedPillar}" because required actionable sub-decisions are missing from bound source clauses.`,
        clause_ids: validIds,
      });
    }

    const fp = `${status}:${normalizeFingerprint(statement)}`;
    if (seenReqFingerprints.has(fp)) continue;
    seenReqFingerprints.add(fp);

    requirements.push({
      id: raw.id || `req-${reqCounter++}`,
      category: raw.category,
      pillarKey,
      status,
      statement,
      clause_ids: validIds,
      quotes,
      risk_note:
        status === 'Confirmed'
          ? undefined
          : riskNote ??
            (status === 'Needs_User_Call'
              ? DEFAULT_HITL_REASON
              : 'Ambiguous wording that creates interpretation risk without concrete specs.'),
      assumption_audit_passed: raw.assumption_audit_passed ?? true,
      triage_decision: status === 'Needs_User_Call' ? 'pending' : undefined,
    });
  }

  // Step 3b: Guarantee every detected revision/sign-off trap clause is surfaced in Unclear
  const coveredUnclearClauses = new Set<number>();
  for (const r of requirements) {
    if (r.status === 'Unclear') {
      for (const id of r.clause_ids) coveredUnclearClauses.add(id);
    }
  }

  const uncoveredRevisionTraps = revisionTraps.filter(
    (h) => !coveredUnclearClauses.has(h.clauseId)
  );
  if (uncoveredRevisionTraps.length > 0) {
    const trapClauseIds = Array.from(
      new Set(uncoveredRevisionTraps.map((h) => h.clauseId))
    ).sort((a, b) => a - b);
    const trapTerms = Array.from(
      new Set(uncoveredRevisionTraps.map((h) => `"${h.term}"`))
    ).slice(0, 3);
    const trapQuotes = trapClauseIds
      .map((id) => clauseMap.get(id)?.text)
      .filter((q): q is string => Boolean(q));

    requirements.push({
      id: `req-${reqCounter++}`,
      category: 'Responsibility',
      status: 'Unclear',
      statement: `Revision / Sign-Off Risk: Late-stage review or open-ended revision phrasing (${trapTerms.join(', ')})`,
      clause_ids: trapClauseIds,
      quotes: trapQuotes,
      risk_note:
        'Revision / Sign-Off Risk: Post-build stakeholder review or open-ended tweaks can cause unpriced rework and missed deadlines unless revision caps and sign-off milestones are agreed upfront.',
      assumption_audit_passed: true,
    });

    for (const id of trapClauseIds) {
      coveredUnclearClauses.add(id);
    }
  }

  // Step 4: Guarantee pre-scanned vague terms (non-conditional) are flagged in Unclear
  const nonConditionalHits = input.vagueHits.filter(
    (h) => h.category !== 'conditional'
  );
  const hitsByCategory = new Map<string, VagueTermHit[]>();
  for (const hit of nonConditionalHits) {
    if (!coveredUnclearClauses.has(hit.clauseId)) {
      const list = hitsByCategory.get(hit.category) ?? [];
      list.push(hit);
      hitsByCategory.set(hit.category, list);
    }
  }

  const categoryTitles: Record<string, string> = {
    subjective_design: 'Subjective visual/design terms',
    vague_urgency: 'Unanchored urgency phrasing',
    ambiguous_scope: 'Open-ended scope wording',
  };

  for (const [category, hits] of Array.from(hitsByCategory.entries())) {
    const uniqueTerms = Array.from(new Set(hits.map((h) => `"${h.term}"`)));
    const clauseIds = Array.from(new Set(hits.map((h) => h.clauseId))).sort(
      (a, b) => a - b
    );
    const quotes = clauseIds
      .map((id) => clauseMap.get(id)?.text)
      .filter((q): q is string => Boolean(q));

    requirements.push({
      id: `req-${reqCounter++}`,
      category: category === 'vague_urgency' ? 'Timeline' : 'Constraint',
      status: 'Unclear',
      statement: `${categoryTitles[category] ?? 'Ambiguous terms'}: ${uniqueTerms.join(', ')}`,
      clause_ids: clauseIds,
      quotes,
      risk_note:
        hits[0]?.riskHint ??
        'Subjective wording requires concrete criteria before kickoff.',
      assumption_audit_passed: true,
    });
  }

  // Step 5: Deterministic Preset Pillar Auditor + Unverified Client Dependencies
  const confirmedPillarKeys = new Set(
    requirements
      .filter((r) => r.status === 'Confirmed' && r.pillarKey)
      .map((r) => r.pillarKey as string)
  );

  const missingDecisions: MissingDecision[] = [];
  for (const pillar of activePillars) {
    if (!confirmedPillarKeys.has(pillar.key)) {
      missingDecisions.push({
        id: `missing-${pillar.key}`,
        pillarKey: pillar.key,
        label: pillar.label,
        value: 'To be confirmed',
        isResolved: false,
        reason: pillar.description,
        priority: pillar.priority,
      });
    }
  }

  for (const [slug, dep] of Array.from(detectedPrerequisites.entries())) {
    const sortedIds = Array.from(dep.clauseIds).sort((a, b) => a - b);
    const refs = sortedIds.map((id) => `[C${id}]`).join(', ');
    const snippet =
      dep.snippets[0] ?? 'External access/prerequisite requires client confirmation.';
    missingDecisions.push({
      id: `missing-dep-${slug}`,
      pillarKey: `client_dependency_${slug}`,
      label: dep.meta.label,
      value: 'To be confirmed',
      isResolved: false,
      reason: `Unverified client prerequisite${refs ? ` (${refs})` : ''}: "${snippet}" — confirm before kickoff.`,
      priority: dep.meta.priority,
    });
  }

  // Step 6: Build Clean Deliverables Checklist (kept backwards-compatible)
  const rawMergedDeliverables: DeliverableItem[] = [];
  let delivCounter = 1;

  for (const rawDeliv of input.rawDeliverables) {
    const title = (rawDeliv.title ?? '').trim();
    if (!title) continue;
    const validIds = sanitizeClauseIds(rawDeliv.clause_ids, clauseMap);

    const isPrerequisiteDeliverable =
      isClientPrerequisite(title) ||
      (validIds.length > 0 &&
        validIds.every((id) => prerequisiteClauseIds.has(id)));
    if (isPrerequisiteDeliverable) {
      registerPrerequisite(
        validIds.map((id) => clauseMap.get(id)?.text ?? '').join(' ') || title,
        validIds
      );
      continue;
    }

    const isTrapOnlyDeliverable =
      (validIds.length > 0 &&
        validIds.every((id) => revisionTrapClauseIds.has(id))) ||
      hasRevisionTrap(title);

    const safeStatus: 'Confirmed' | 'To be confirmed' =
      rawDeliv.status === 'Confirmed' &&
      validIds.length > 0 &&
      !isTrapOnlyDeliverable
        ? 'Confirmed'
        : 'To be confirmed';

    rawMergedDeliverables.push({
      id: `deliv-${delivCounter++}`,
      title,
      status: safeStatus,
      completed: false,
      clause_ids: validIds,
      note:
        sanitizeRiskNote(rawDeliv.note) ||
        (isTrapOnlyDeliverable
          ? 'Revision / Sign-Off Risk — confirm revision limits and approval milestones before kickoff'
          : undefined),
    });
  }

  if (rawMergedDeliverables.length === 0) {
    for (const req of requirements) {
      if (
        req.status === 'Confirmed' &&
        (req.category === 'Deliverable' ||
          req.category === 'Feature' ||
          req.category === 'Constraint')
      ) {
        rawMergedDeliverables.push({
          id: `deliv-${delivCounter++}`,
          title: req.statement,
          status: 'Confirmed',
          completed: false,
          clause_ids: req.clause_ids,
        });
      }
    }
  }

  for (const req of requirements) {
    if (req.status === 'Needs_User_Call') {
      rawMergedDeliverables.push({
        id: `deliv-${delivCounter++}`,
        title: req.statement,
        status: 'To be confirmed',
        completed: false,
        clause_ids: req.clause_ids,
        note: PENDING_HITL_NOTE,
      });
    }
  }

  const deliverables = deduplicateDeliverables(
    rawMergedDeliverables,
    requirements
  );

  // Step 7: Normalize, Topic-Deduplicate & Prioritize Client Questions (P1 -> P2 -> P3, max 8)
  const briefContext = extractBriefContext(
    input.presetId,
    input.clauses,
    requirements,
    input.vagueHits
  );

  interface TrackedQuestion {
    item: ClientQuestion;
    topic: QuestionTopicKey | null;
    origin: 'ai' | 'rule' | 'fallback';
    specificity: number;
  }

  const trackedQuestions: TrackedQuestion[] = [];
  const seenQuestions = new Set<string>();
  const topicIndexMap = new Map<QuestionTopicKey, number>();
  let qCounter = 1;

  const tryAddQuestion = (candidate: {
    priority: QuestionPriority;
    categoryLabel?: string;
    question: string;
    sourceRef?: string;
    origin: 'ai' | 'rule' | 'fallback';
    explicitTopic?: QuestionTopicKey | null;
    allowDuplicateHostingForRevision?: boolean;
  }): boolean => {
    const text = (candidate.question ?? '').trim();
    if (!text) return false;
    const fp = normalizeFingerprint(text);
    if (seenQuestions.has(fp)) return false;

    const sourceRef = candidate.sourceRef?.trim() || undefined;
    const floored = enforceQuestionPriorityFloor(
      candidate.priority,
      candidate.categoryLabel,
      text,
      sourceRef,
      missingDecisions
    );

    const topic =
      candidate.explicitTopic !== undefined
        ? candidate.explicitTopic
        : classifyQuestionTopic(
            text,
            sourceRef,
            briefContext,
            conditionalClauseIds
          );

    const specificity = scoreQuestionSpecificity(
      text,
      sourceRef,
      candidate.origin,
      briefContext
    );

    if (topic !== null && topicIndexMap.has(topic)) {
      const existingIdx = topicIndexMap.get(topic)!;
      const existing = trackedQuestions[existingIdx];

      const allowRevisionAlongsideHosting =
        candidate.allowDuplicateHostingForRevision &&
        topic === 'hosting_revisions' &&
        !REVISION_QUESTION_COVERAGE_REGEX.test(existing.item.question);

      if (!allowRevisionAlongsideHosting) {
        if (existing.origin === 'ai' && candidate.origin !== 'ai') {
          return false;
        }
        if (specificity > existing.specificity) {
          seenQuestions.add(fp);
          trackedQuestions[existingIdx] = {
            item: {
              id: existing.item.id,
              priority: floored.priority,
              categoryLabel: floored.categoryLabel,
              question: text,
              sourceRef,
            },
            topic,
            origin: candidate.origin,
            specificity,
          };
          return true;
        }
        return false;
      }
    }

    seenQuestions.add(fp);
    const nextIdx = trackedQuestions.length;
    trackedQuestions.push({
      item: {
        id: `q-${qCounter++}`,
        priority: floored.priority,
        categoryLabel: floored.categoryLabel,
        question: text,
        sourceRef,
      },
      topic,
      origin: candidate.origin,
      specificity,
    });
    if (topic !== null && !topicIndexMap.has(topic)) {
      topicIndexMap.set(topic, nextIdx);
    }
    return true;
  };

  // 7a. Ingest raw questions (AI Pass 1 or offline vague/conditional rules)
  for (const rawQ of input.rawQuestions) {
    tryAddQuestion({
      priority: rawQ.priority,
      categoryLabel: rawQ.categoryLabel,
      question: rawQ.question,
      sourceRef: rawQ.sourceRef,
      origin: 'ai',
    });
  }

  // 7b. Surface client questions for detected unverified client prerequisites
  for (const dep of Array.from(detectedPrerequisites.values())) {
    if (trackedQuestions.length >= 8) break;
    const sortedIds = Array.from(dep.clauseIds).sort((a, b) => a - b);
    const refs = sortedIds.map((id) => `[C${id}]`).join(', ');
    const alreadyCovered = trackedQuestions.some(
      ({ item }) =>
        dep.meta.coverageRegex.test(item.question) ||
        Boolean(
          refs &&
            item.sourceRef &&
            sortedIds.some((id) => item.sourceRef?.includes(`[C${id}]`))
        )
    );

    if (!alreadyCovered) {
      const snippet = dep.snippets[0] ?? 'pending prerequisite';
      tryAddQuestion({
        priority: dep.meta.priority,
        categoryLabel: dep.meta.categoryLabel,
        question: dep.meta.buildQuestion(snippet),
        sourceRef: refs || dep.meta.label,
        origin: 'rule',
        explicitTopic: dep.meta.topic,
      });
    }
  }

  // 7c. Ensure a clarifying question about revision rounds & pre-build approval is surfaced
  let hasRevisionQuestion = trackedQuestions.some(({ item }) =>
    REVISION_QUESTION_COVERAGE_REGEX.test(item.question)
  );
  if (
    revisionTraps.length > 0 &&
    !hasRevisionQuestion &&
    trackedQuestions.length < 8
  ) {
    const trapClauseIds = Array.from(
      new Set(revisionTraps.map((h) => h.clauseId))
    ).sort((a, b) => a - b);
    const trapText = trapClauseIds
      .map((id) => clauseMap.get(id)?.text ?? '')
      .join(' ');
    const stakeholder = detectStakeholderPhrase(trapText);
    const refs = trapClauseIds.map((id) => `[C${id}]`).join(', ');

    const revisionQuestionText = stakeholder
      ? `How many revision rounds should we include, and can ${stakeholder} approve the design before we build?`
      : 'How many revision rounds should we include, and can we lock design approval before building?';

    const added = tryAddQuestion({
      priority: 'P2',
      categoryLabel: 'Content & Ownership',
      question: revisionQuestionText,
      sourceRef: refs || 'Revision / Sign-Off Risk',
      origin: 'rule',
      explicitTopic: 'hosting_revisions',
      allowDuplicateHostingForRevision: true,
    });
    if (added) {
      hasRevisionQuestion = true;
    }
  }

  // 7d. Missing-pillar contextual fallbacks (ordered P1 -> P2 -> P3, topic-deduplicated)
  const orderedMissing = [...missingDecisions].sort(
    (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
  );

  const confirmedQuoteTexts = requirements
    .filter((r) => r.status === 'Confirmed')
    .map((r) => r.quotes.join(' '));

  const contextForFallbacks: BriefQuestionContext = {
    ...briefContext,
    hasRevisionQuestion,
  };

  for (const missing of orderedMissing) {
    if (trackedQuestions.length >= 8) break;
    const pillarRule = activePillarMap.get(missing.pillarKey);
    if (!pillarRule) continue;

    // Never ask a fallback question for something already answered concretely in confirmed client text
    const alreadyAnsweredInBrief =
      missing.pillarKey === 'core_features' &&
      confirmedQuoteTexts.some((qt) => isPillarSatisfied('core_features', qt));

    const pillarTopic = pillarKeyToTopic(missing.pillarKey);
    const alreadyCoveredByTopic =
      pillarTopic !== null && topicIndexMap.has(pillarTopic);
    const alreadyCoveredByPattern = trackedQuestions.some(({ item }) =>
      doesQuestionCoverPillar(
        item.question,
        missing.pillarKey,
        item.sourceRef,
        contextForFallbacks
      )
    );

    if (
      !alreadyAnsweredInBrief &&
      !alreadyCoveredByTopic &&
      !alreadyCoveredByPattern &&
      (missing.priority === 'P1' || trackedQuestions.length < 8)
    ) {
      const contextualQuestion = buildContextualPillarQuestion(
        pillarRule,
        contextForFallbacks
      );
      tryAddQuestion({
        priority: pillarRule.priority,
        categoryLabel: pillarRule.categoryLabel,
        question: contextualQuestion,
        sourceRef: `Missing: ${pillarRule.label}`,
        origin: 'fallback',
        explicitTopic: pillarTopic,
      });
    }
  }

  const questions = trackedQuestions
    .map((entry) => entry.item)
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])
    .slice(0, 8);

  const clarity = calculateClarityScore(
    requirements,
    missingDecisions,
    input.presetId,
    activePillars
  );

  return {
    requirements,
    missingDecisions,
    deliverables,
    questions,
    auditLog,
    clarity,
  };
}
```

## src/lib/hinglish.ts
```ts
import type {
  HinglishPendingCue,
  HinglishSignals,
  IndexedClause,
  InrBudgetMention,
  VagueTermHit,
} from './types';

// --- WhatsApp Metadata & Forwarded Header Stripping ---

const PURE_WHATSAPP_NOISE_LINE_REGEX =
  /^\s*(?:↪\s*)?(?:forwarded(?:\s+many\s+times)?|[-—]{2,}\s*forwarded\s+message\s*[-—]{2,}|<media omitted>|image omitted|video omitted|audio omitted|document omitted|sticker omitted|this message was deleted|you deleted this message)\s*$/i;

const WHATSAPP_LINE_PREFIX_PATTERNS: readonly RegExp[] = [
  // [10:41 PM] Raj:  OR  [13/12/26, 9:15:02 PM] Dr. Deshmukh:
  /^\s*\[\s*(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s*)?\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\s*\]\s*(?:~?\s*[^:\n]{1,45}:\s*)?/i,
  // 13/12/2026, 9:15 pm - Dr. Deshmukh:  OR  12/13/26, 21:15 - ~Rajesh:
  /^\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\s*[-–—]\s*(?:~?\s*[^:\n]{1,45}:\s*)?/i,
  // 9:15 PM - Raj:
  /^\s*\d{1,2}:\d{2}\s*(?:am|pm)\s*[-–—]\s*(?:~?\s*[^:\n]{1,45}:\s*)?/i,
  // Forwarded: ...
  /^\s*(?:↪\s*)?forwarded(?:\s+many\s+times)?\s*[:\-–—]\s*/i,
];

export function isPureWhatsAppMetadataLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return PURE_WHATSAPP_NOISE_LINE_REGEX.test(trimmed);
}

export function stripWhatsAppLinePrefix(line: string): {
  cleaned: string;
  prefixLength: number;
  stripped: boolean;
} {
  if (isPureWhatsAppMetadataLine(line)) {
    return { cleaned: '', prefixLength: line.length, stripped: true };
  }

  let current = line;
  let totalPrefix = 0;
  let stripped = false;

  for (const pattern of WHATSAPP_LINE_PREFIX_PATTERNS) {
    const match = current.match(pattern);
    if (match && match[0].length > 0) {
      totalPrefix += match[0].length;
      current = current.slice(match[0].length);
      stripped = true;
    }
  }

  return { cleaned: current, prefixLength: totalPrefix, stripped };
}

/**
 * Strips WhatsApp export timestamps, sender labels, and "Forwarded" headers
 * line-by-line without altering inline slot timings (e.g. "10 AM to 7 PM").
 */
export function stripWhatsAppMetadata(raw: string): {
  cleanedText: string;
  hadWhatsAppNoise: boolean;
} {
  if (!raw) return { cleanedText: '', hadWhatsAppNoise: false };

  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let hadWhatsAppNoise = false;
  const keptLines: string[] = [];

  for (const line of lines) {
    if (isPureWhatsAppMetadataLine(line)) {
      hadWhatsAppNoise = true;
      continue;
    }
    const { cleaned, stripped } = stripWhatsAppLinePrefix(line);
    if (stripped) {
      hadWhatsAppNoise = true;
    }
    const trimmed = cleaned.trim();
    if (trimmed) {
      keptLines.push(trimmed);
    }
  }

  return {
    cleanedText: keptLines.join('\n'),
    hadWhatsAppNoise,
  };
}

export function stripWhatsAppHeaders(raw: string): string {
  return stripWhatsAppMetadata(raw).cleanedText;
}

// --- INR Budget & Fee Parser ---

const NON_MONEY_UNIT_FOLLOW_REGEX =
  /^\s*(?:video|videos|resolution|display|screen|tv|uhd|hdr|px|pixels|mb|gb|tb|kb|ml|litre|litres|liter|liters|km|m|cm|kg|g|grams|followers|users|visitors|views|subscribers|skus?|products?|items?|patients?|clients?|orders?|downloads?|records?|rows?)\b/i;

const FEE_CONTEXT_REGEX =
  /\b(?:fee|fees|consultation|booking\s+fee|slot\s+fee|advance|token|per\s+(?:session|visit|slot|appointment|month|user)|monthly|razorpay|stripe|upi|charge|charges|ticket|entry|subscription|plan|delivery\s+(?:charge|fee)|shipping\s+(?:charge|fee)|deposit)\b/i;

const BUDGET_CONTEXT_REGEX =
  /\b(?:budget|total\s+(?:cost|price|budget)|project\s+(?:cost|budget)|overall\s+budget|approx(?:imate)?\s+budget|fixed\s+budget|estimate|estimated|max\s+budget|around\s+budget)\b/i;

function parseNumericUnit(numStr: string, unitRaw?: string): number {
  const base = Number(numStr.replace(/,/g, ''));
  if (!Number.isFinite(base) || base <= 0) return 0;
  const unit = (unitRaw ?? '').toLowerCase().trim();
  if (unit === 'k') return Math.round(base * 1_000);
  if (
    unit === 'l' ||
    unit === 'lac' ||
    unit === 'lacs' ||
    unit === 'lakh' ||
    unit === 'lakhs'
  ) {
    return Math.round(base * 100_000);
  }
  if (unit === 'cr' || unit === 'crore' || unit === 'crores') {
    return Math.round(base * 10_000_000);
  }
  return Math.round(base);
}

export function formatInrAmount(amount: number): string {
  try {
    return `₹${Math.round(amount).toLocaleString('en-IN')}`;
  } catch {
    return `₹${Math.round(amount)}`;
  }
}

function classifyMoneyKind(
  text: string,
  matchStart: number,
  matchEnd: number,
  minInr: number
): 'project_budget' | 'fee_or_price' {
  const windowStart = Math.max(0, matchStart - 36);
  const windowEnd = Math.min(text.length, matchEnd + 36);
  const context = text.slice(windowStart, windowEnd);

  const hasBudgetCue = BUDGET_CONTEXT_REGEX.test(context);
  const hasFeeCue = FEE_CONTEXT_REGEX.test(context);

  if (hasBudgetCue && !hasFeeCue) return 'project_budget';
  if (hasFeeCue && !hasBudgetCue) return 'fee_or_price';
  if (hasBudgetCue && hasFeeCue) {
    const tight = text.slice(
      Math.max(0, matchStart - 16),
      Math.min(text.length, matchEnd + 18)
    );
    if (FEE_CONTEXT_REGEX.test(tight) && !BUDGET_CONTEXT_REGEX.test(tight)) {
      return 'fee_or_price';
    }
    return 'project_budget';
  }

  return minInr >= 3_000 ? 'project_budget' : 'fee_or_price';
}

// Range: ₹15k-18k, 15k–18k, 15-18k, Rs 15,000 to 18,000, 1.2L - 1.5L, 1.2 lakh to 1.5 lakh
const INR_RANGE_REGEX =
  /(?<![$€£\w])(?:(?:₹|rs\.?|inr)\s*)?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?)?\s*(?:-|–|—|\bto\b)\s*(?:(?:₹|rs\.?|inr)\s*)?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?)?(?:\s*(?:rs\.?|inr|rupees?)(?!\w)|\/-)?/gi;

// Single with leading INR currency: ₹500, ₹500/-, Rs. 500, INR 45,000, ₹1.2L, ₹15k
const INR_PREFIX_SINGLE_REGEX =
  /(?<![$€£\w])(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?)?(?:\/-|(?!\w))/gi;

// Single with trailing Indian shorthand or rupee word: 15k, 1.2L, 1.5 lakhs, 500 rs, 500/-
const INR_SUFFIX_SINGLE_REGEX =
  /(?<![$€£\w])(\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?|rs\.?|inr|rupees?)(?!\w)|(?<![$€£\w])(\d{2,6})\/-/gi;

/**
 * Deterministically parses INR budgets and transactional fees (e.g. "15k-18k",
 * "₹500", "1.2L", "INR 45,000") while ignoring USD/EUR amounts and non-money units.
 */
export function parseInrBudgets(
  text: string,
  clauseId?: number
): InrBudgetMention[] {
  if (!text.trim()) return [];

  const results: InrBudgetMention[] = [];
  const occupiedRanges: Array<[number, number]> = [];

  const overlapsOccupied = (start: number, end: number) =>
    occupiedRanges.some(([s, e]) => start < e && end > s);

  const hasNonInrCurrencyBefore = (start: number): boolean => {
    const before = text.slice(Math.max(0, start - 6), start);
    return /(?:[$€£]|\b(?:usd|eur|gbp))\s*$/i.test(before);
  };

  // 1. Ranges first so "15k-18k" isn't split into two singletons
  let match: RegExpExecArray | null;
  const rangeRegex = new RegExp(INR_RANGE_REGEX.source, 'gi');
  while ((match = rangeRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index;
    const end = start + match[0].length;
    if (hasNonInrCurrencyBefore(start) || overlapsOccupied(start, end)) continue;

    const hasCurrencyToken = /(?:₹|\brs\.?|\binr\b|\brupees?\b|\/-)/i.test(raw);
    const unit1 = match[2];
    const unit2 = match[4];
    const effectiveUnit1 = unit1 || unit2;
    const effectiveUnit2 = unit2 || unit1;

    if (!hasCurrencyToken && !effectiveUnit1 && !effectiveUnit2) continue;

    const after = text.slice(end, end + 24);
    if (!hasCurrencyToken && NON_MONEY_UNIT_FOLLOW_REGEX.test(after)) continue;

    const val1 = parseNumericUnit(match[1], effectiveUnit1);
    const val2 = parseNumericUnit(match[3], effectiveUnit2);
    if (val1 <= 0 || val2 <= 0) continue;

    const minInr = Math.min(val1, val2);
    const maxInr = Math.max(val1, val2);

    occupiedRanges.push([start, end]);
    results.push({
      raw,
      formatted: `${formatInrAmount(minInr)}–${formatInrAmount(maxInr)}`,
      minInr,
      maxInr,
      kind: classifyMoneyKind(text, start, end, minInr),
      clauseId,
    });
  }

  // 2. Prefix currency singletons (₹500, INR 45,000, Rs. 15,000)
  const prefixRegex = new RegExp(INR_PREFIX_SINGLE_REGEX.source, 'gi');
  while ((match = prefixRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index;
    const end = start + match[0].length;
    if (hasNonInrCurrencyBefore(start) || overlapsOccupied(start, end)) continue;

    const val = parseNumericUnit(match[1], match[2]);
    if (val <= 0) continue;

    occupiedRanges.push([start, end]);
    results.push({
      raw,
      formatted: formatInrAmount(val),
      minInr: val,
      maxInr: val,
      kind: classifyMoneyKind(text, start, end, val),
      clauseId,
    });
  }

  // 3. Suffix shorthand singletons (15k, 1.2L, 500 rs, 500/-)
  const suffixRegex = new RegExp(INR_SUFFIX_SINGLE_REGEX.source, 'gi');
  while ((match = suffixRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index;
    const end = start + match[0].length;
    if (hasNonInrCurrencyBefore(start) || overlapsOccupied(start, end)) continue;

    const after = text.slice(end, end + 24);
    if (NON_MONEY_UNIT_FOLLOW_REGEX.test(after)) continue;

    const numPart = match[1] ?? match[3];
    const unitPart = match[2];

    if (unitPart && /^l$/i.test(unitPart)) {
      const hasDecimal = numPart.includes('.');
      const nearWindow = text.slice(
        Math.max(0, start - 24),
        Math.min(text.length, end + 24)
      );
      if (
        !hasDecimal &&
        !/(?:budget|cost|price|inr|rs|₹|lakhs?|fees?)/i.test(nearWindow)
      ) {
        continue;
      }
    }

    if (unitPart && /^k$/i.test(unitPart) && /^(?:2|4|8)$/.test(numPart)) {
      const nearWindow = text.slice(
        Math.max(0, start - 24),
        Math.min(text.length, end + 24)
      );
      if (
        !/(?:budget|cost|price|inr|rs|₹|fees?|charge|pay)/i.test(nearWindow)
      ) {
        continue;
      }
    }

    const val = parseNumericUnit(numPart, unitPart);
    if (val <= 0) continue;

    occupiedRanges.push([start, end]);
    results.push({
      raw,
      formatted: formatInrAmount(val),
      minInr: val,
      maxInr: val,
      kind: classifyMoneyKind(text, start, end, val),
      clauseId,
    });
  }

  return results;
}

// --- Hinglish Pending-Asset & Client-Dependency Detection ---

const PENDING_CUE_PATTERNS: readonly RegExp[] = [
  /\b(?:kal|parso)\s+tak\b(?:\s+(?:bhej|share|de|send)\s+(?:dunga|dungi|denge|kar\s+(?:dunga|dungi|denge)))?/gi,
  /\b(?:bhej|de)\s+(?:dunga|dungi|denge)\b/gi,
  /\bshare\s+kar\s+(?:dunga|dungi|denge)\b/gi,
  /\b(?:abhi\s+)?(?:ready\s+nahi(?:\s+hai)?|nahi\s+ready|taiyar\s+nahi(?:\s+hai)?)\b/gi,
  /\b(?:abhi\s+)?(?:pending\s+hai|still\s+pending|is\s+pending|are\s+pending|bhi\s+pending(?:\s+hai)?)\b/gi,
  /\b(?:kyc|approval|verification|domain(?:\s+access)?|hosting(?:\s+access)?|assets?|logo|photos?|content)\s+(?:is\s+|are\s+|abhi\s+|bhi\s+)?pending\b/gi,
  /\b(?:baad\s+m(?:ein|e)|call\s+(?:pe|par))\s+(?:bhej(?:unga|ungi|enge)?|share|discuss|decide|batata|bataunga|bataungi|confirm)\w*\b/gi,
  /\b(?:confirm|check|soch)\s+karke\s+(?:batata|bataunga|bataungi|bata\s+dunga|bata\s+dungi)\b/gi,
  /\b(?:abhi\s+)?final\s+nahi(?:\s+hua)?\b/gi,
  /\b(?:ban\s+raha\s+hai|process\s+m(?:ein|e)\s+hai|under\s+process)\b/gi,
  /\b(?:will\s+decide\s+on\s+call|decide\s+on\s+call\s+tomorrow)\b/gi,
];

function inferPendingCategories(
  clauseText: string
): Array<HinglishPendingCue['category']> {
  const categories: Array<HinglishPendingCue['category']> = [];

  if (
    /\b(?:logo|photos?|images?|pictures?|videos?|copy|content|text|branding|assets?|brochure|menu\s+items?|clinic\s+photos?)\b/i.test(
      clauseText
    )
  ) {
    categories.push('assets_content');
  }
  if (
    /\b(?:kyc|razorpay|stripe|payment|merchant|bank|upi|gateway|gst)\b/i.test(
      clauseText
    )
  ) {
    categories.push('kyc_payment');
  }
  if (
    /\b(?:domain|dns|hosting|registrar|godaddy|namecheap|cloudflare|server|cpanel|access)\b/i.test(
      clauseText
    )
  ) {
    categories.push('domain_hosting');
  }
  if (
    /\b(?:budget|pricing|price|cost|timeline|deadline|launch\s+date|date)\b/i.test(
      clauseText
    )
  ) {
    categories.push('pricing_timeline');
  }

  return categories.length > 0 ? categories : ['general'];
}

export function detectHinglishPendingCues(
  clauses: IndexedClause[]
): HinglishPendingCue[] {
  const cues: HinglishPendingCue[] = [];
  const seen = new Set<string>();

  for (const clause of clauses) {
    const { cleaned } = stripWhatsAppLinePrefix(clause.text);
    if (!cleaned.trim()) continue;

    let firstMatchedPhrase: string | null = null;
    for (const pattern of PENDING_CUE_PATTERNS) {
      const regex = new RegExp(pattern.source, 'gi');
      const match = regex.exec(cleaned);
      if (match) {
        firstMatchedPhrase = match[0].trim();
        break;
      }
    }

    if (!firstMatchedPhrase) continue;

    const categories = inferPendingCategories(cleaned);
    for (const category of categories) {
      const key = `${clause.id}:${category}`;
      if (seen.has(key)) continue;
      seen.add(key);

      cues.push({
        phrase: firstMatchedPhrase,
        category,
        clauseId: clause.id,
        clauseText: cleaned.trim(),
      });
    }
  }

  return cues;
}

// --- Hinglish Vague / Tentative Cues (Exact Offset Preserving) ---

interface HinglishVagueRule {
  category: VagueTermHit['category'];
  riskHint: string;
  pattern: RegExp;
}

const HINGLISH_VAGUE_RULES: readonly HinglishVagueRule[] = [
  {
    category: 'vague_urgency',
    riskHint:
      'Hinglish urgency phrasing without a concrete calendar launch date or milestone.',
    pattern:
      /\b(?:jitna\s+jaldi\s+ho\s+sake|jaldi\s+(?:chahiye|karna\s+hai|se|bana\s+do|live\s+karna)|jaldi|fatafat|turant|thoda\s+urgent)\b/gi,
  },
  {
    category: 'conditional',
    riskHint:
      'Tentative Hinglish scope phrasing — confirm whether to include this in Phase 1 or defer to Phase 2.',
    pattern:
      /\b(?:shayad|agar\s+possible\s+ho|agar\s+ho\s+sake|ho\s+sake\s+toh?|baad\s+m(?:ein|e)\s+(?:add|dekh\s+lenge)|dekhte\s+hai)\b/gi,
  },
  {
    category: 'subjective_design',
    riskHint:
      'Subjective visual/UX phrasing without concrete reference URLs or brand guidelines.',
    pattern:
      /\b(?:ekdum\s+(?:clean|simple|modern|mast|premium)|(?:mast|badiya|royal|classy|sundar)\s+(?:look|design|ui|website|site)|(?:clean|simple|attractive)\s+sa)\b/gi,
  },
];

const HINGLISH_LEXICON_REGEX =
  /\b(?:chahiye|ke\s+liye|kar\s+sake|hona\s+chahiye|nahi|abhi|kal\s+tak|parso\s+tak|baad\s+m(?:ein|e)|bhej\s+(?:dunga|dungi|denge)|pending\s+hai|jaldi|fatafat|turant|bhai|aur|bhi|karenge|karna\s+hai|wala|wali|shayad|ekdum|badiya|mast)\b/i;

export function scanHinglishVagueHits(clauses: IndexedClause[]): VagueTermHit[] {
  const hits: VagueTermHit[] = [];

  for (const clause of clauses) {
    const { cleaned, prefixLength } = stripWhatsAppLinePrefix(clause.text);
    if (!cleaned.trim()) continue;

    for (const rule of HINGLISH_VAGUE_RULES) {
      const regex = new RegExp(rule.pattern.source, 'gi');
      let match: RegExpExecArray | null;
      while ((match = regex.exec(cleaned)) !== null) {
        const localStart = prefixLength + match.index;
        const localEnd = localStart + match[0].length;
        const startOffset = clause.startOffset + localStart;
        const endOffset = clause.startOffset + localEnd;

        hits.push({
          term: clause.text.slice(localStart, localEnd),
          clauseId: clause.id,
          startOffset,
          endOffset,
          category: rule.category,
          riskHint: rule.riskHint,
        });
      }
    }
  }

  return mergeVagueHits([], hits);
}

/**
 * Merges base tokenizer VagueTermHits with Hinglish VagueTermHits without
 * overlapping character spans (preferring longer matches when starts tie).
 */
export function mergeVagueHits(
  baseHits: VagueTermHit[],
  extraHits: VagueTermHit[]
): VagueTermHit[] {
  const combined = [...baseHits, ...extraHits];
  combined.sort((a, b) => {
    if (a.startOffset !== b.startOffset) return a.startOffset - b.startOffset;
    return b.endOffset - b.startOffset - (a.endOffset - a.startOffset);
  });

  const nonOverlapping: VagueTermHit[] = [];
  let lastEnd = -1;
  for (const hit of combined) {
    if (hit.startOffset >= lastEnd) {
      nonOverlapping.push(hit);
      lastEnd = hit.endOffset;
    }
  }

  return nonOverlapping;
}

/**
 * Runs deterministic WhatsApp cleanup, INR budget/fee parsing, Hinglish pending-asset
 * detection, and exact-offset Hinglish vague-term scanning in < 1ms.
 */
export function analyzeHinglishBrief(clauses: IndexedClause[]): HinglishSignals {
  const rawJoined = clauses.map((c) => c.text).join('\n');
  const { cleanedText, hadWhatsAppNoise } = stripWhatsAppMetadata(rawJoined);

  const budgets: InrBudgetMention[] = [];
  for (const clause of clauses) {
    const { cleaned } = stripWhatsAppLinePrefix(clause.text);
    if (!cleaned.trim()) continue;
    budgets.push(...parseInrBudgets(cleaned, clause.id));
  }

  const pendingCues = detectHinglishPendingCues(clauses);
  const extraVagueHits = scanHinglishVagueHits(clauses);

  const hasHinglish =
    HINGLISH_LEXICON_REGEX.test(cleanedText) ||
    pendingCues.length > 0 ||
    extraVagueHits.length > 0;

  return {
    hasHinglish,
    hadWhatsAppNoise,
    cleanedText,
    budgets,
    pendingCues,
    extraVagueHits,
  };
}

/**
 * Formats extracted Hinglish, WhatsApp, and INR signals for Pass 1 LLM grounding.
 * Returns empty string for standard English briefs without WhatsApp/INR/pending cues.
 */
export function formatHinglishSignalsForPrompt(signals: HinglishSignals): string {
  const lines: string[] = [];

  if (signals.hadWhatsAppNoise) {
    lines.push(
      '- WhatsApp timestamps/forwarded headers detected: ignore speaker prefixes and "Forwarded" labels when summarizing requirements, but keep all clause_ids anchored to the provided [C#] indices.'
    );
  }

  if (signals.hasHinglish) {
    lines.push(
      '- Hinglish (Hindi-English code-mixed) message detected: write concise, clean English requirement summaries and client questions without dropping Hindi-nuanced caveats.'
    );
  }

  if (signals.budgets.length > 0) {
    const budgetText = signals.budgets
      .map(
        (b) =>
          `${b.formatted} (${b.kind === 'project_budget' ? 'Project Budget' : 'Fee / Transactional Price'}${b.clauseId ? `, [C${b.clauseId}]` : ''})`
      )
      .join('; ');
    lines.push(
      `- Parsed INR amounts (preserve Project Budget vs. Fee distinction): ${budgetText}`
    );
  }

  if (signals.pendingCues.length > 0) {
    const pendingText = signals.pendingCues
      .map(
        (p) =>
          `"${p.phrase}" (${p.category.replace(/_/g, ' ')}, [C${p.clauseId}])`
      )
      .join('; ');
    lines.push(
      `- Pending client assets / prerequisites (DO NOT mark as Confirmed ready assets or satisfied pillars): ${pendingText}`
    );
  }

  return lines.join('\n');
}
```

## src/lib/inferPreset.ts
```ts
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
```

## src/lib/presetStore.ts
```ts
import {
  getPresetById,
  PROJECT_PRESETS,
  sanitizeCustomPillars,
} from './presets';
import type { PresetId, PresetPillarRule, QuestionPriority } from './types';

export const PRESET_STORE_KEY = 'briefready:presets:v1';
export const PRESET_STORE_VERSION = 1 as const;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface StoredPresetRubrics {
  version: typeof PRESET_STORE_VERSION;
  presets: Partial<Record<PresetId, PresetPillarRule[]>>;
  updatedAt: string;
}

export interface LoadPresetStoreResult {
  store: StoredPresetRubrics;
  recovered: boolean;
}

export interface CreateCustomPillarInput {
  label: string;
  description?: string;
  priority: QuestionPriority;
  weight?: number;
  defaultQuestion?: string;
  detectionKeywords?: string[];
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidPresetId(value: string): value is PresetId {
  return value in PROJECT_PRESETS;
}

function clonePillarWithDefaults(pillar: PresetPillarRule): PresetPillarRule {
  const rawWeight =
    typeof pillar.weight === 'number' && Number.isFinite(pillar.weight)
      ? pillar.weight
      : 1;
  return {
    key: pillar.key,
    label: pillar.label,
    description: pillar.description,
    priority: pillar.priority,
    categoryLabel: pillar.categoryLabel,
    defaultQuestion: pillar.defaultQuestion,
    detectionKeywords: [...pillar.detectionKeywords],
    weight: Math.max(1, Math.min(5, Math.round(rawWeight))),
    enabled: pillar.enabled !== false,
    isCustom: Boolean(pillar.isCustom),
  };
}

/**
 * Pure, prerender-safe empty preset store (no `new Date()` during SSR/prerender).
 */
export function createEmptyPresetStore(): StoredPresetRubrics {
  return {
    version: PRESET_STORE_VERSION,
    presets: {},
    updatedAt: '',
  };
}

function validateStoredPillars(raw: unknown): PresetPillarRule[] | null {
  const sanitized = sanitizeCustomPillars(raw);
  if (!sanitized || sanitized.length === 0) return null;

  const hasAtLeastOneEnabled = sanitized.some((p) => p.enabled !== false);
  if (!hasAtLeastOneEnabled) return null;

  return sanitized.map(clonePillarWithDefaults);
}

/**
 * Loads versioned custom preset rubrics from localStorage with strict schema
 * validation and automatic recovery from corrupted JSON or malformed payloads.
 */
export function loadPresetStoreWithStatus(
  storageOverride?: StorageLike | null
): LoadPresetStoreResult {
  const storage =
    storageOverride !== undefined ? storageOverride : getDefaultStorage();
  if (!storage) {
    return { store: createEmptyPresetStore(), recovered: false };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(PRESET_STORE_KEY);
  } catch {
    return { store: createEmptyPresetStore(), recovered: false };
  }

  if (rawText === null || rawText.trim() === '') {
    return { store: createEmptyPresetStore(), recovered: false };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Preset store root must be an object.');
    }

    const record = parsed as Record<string, unknown>;
    if (record.version !== PRESET_STORE_VERSION) {
      throw new Error('Unsupported preset store version.');
    }

    if (
      !record.presets ||
      typeof record.presets !== 'object' ||
      Array.isArray(record.presets)
    ) {
      throw new Error('Invalid presets map.');
    }

    const rawPresets = record.presets as Record<string, unknown>;
    const cleanPresets: Partial<Record<PresetId, PresetPillarRule[]>> = {};
    let hadInvalidEntries = false;

    for (const [presetKey, rawPillars] of Object.entries(rawPresets)) {
      if (!isValidPresetId(presetKey)) {
        hadInvalidEntries = true;
        continue;
      }
      const validPillars = validateStoredPillars(rawPillars);
      if (!validPillars) {
        hadInvalidEntries = true;
        continue;
      }
      cleanPresets[presetKey] = validPillars;
    }

    const cleanStore: StoredPresetRubrics = {
      version: PRESET_STORE_VERSION,
      presets: cleanPresets,
      updatedAt:
        typeof record.updatedAt === 'string' && record.updatedAt.trim()
          ? record.updatedAt
          : '',
    };

    if (hadInvalidEntries) {
      savePresetStore(cleanStore, storage);
    }

    return { store: cleanStore, recovered: hadInvalidEntries };
  } catch {
    // Corrupted JSON or invalid schema: recover cleanly and reset storage key
    try {
      storage.removeItem(PRESET_STORE_KEY);
    } catch {
      // Ignore storage write errors
    }
    return { store: createEmptyPresetStore(), recovered: true };
  }
}

export function loadPresetStore(
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  return loadPresetStoreWithStatus(storageOverride).store;
}

export function savePresetStore(
  store: StoredPresetRubrics,
  storageOverride?: StorageLike | null
): boolean {
  const storage =
    storageOverride !== undefined ? storageOverride : getDefaultStorage();
  if (!storage) return false;

  try {
    const hasAnyOverrides = Object.keys(store.presets).length > 0;
    if (!hasAnyOverrides) {
      storage.removeItem(PRESET_STORE_KEY);
      return true;
    }
    storage.setItem(PRESET_STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the full editable list of pillars (enabled + disabled) for a preset.
 */
export function getEditablePillarsForPreset(
  presetId: PresetId,
  store: StoredPresetRubrics
): PresetPillarRule[] {
  const override = store.presets[presetId];
  if (override && override.length > 0) {
    return override.map(clonePillarWithDefaults);
  }
  return getPresetById(presetId).pillars.map(clonePillarWithDefaults);
}

/**
 * Returns only enabled pillars for analysis & clarity scoring.
 * Always guarantees at least one enabled pillar by falling back to built-in defaults.
 */
export function getActivePillarsForPreset(
  presetId: PresetId,
  store: StoredPresetRubrics
): PresetPillarRule[] {
  const editable = getEditablePillarsForPreset(presetId, store);
  const enabled = editable.filter((p) => p.enabled !== false);
  if (enabled.length > 0) {
    return enabled;
  }
  return getPresetById(presetId).pillars.map(clonePillarWithDefaults);
}

export function isPresetCustomized(
  presetId: PresetId,
  store: StoredPresetRubrics
): boolean {
  const override = store.presets[presetId];
  if (!override || override.length === 0) return false;

  const defaults = getPresetById(presetId).pillars.map(clonePillarWithDefaults);
  if (override.length !== defaults.length) return true;

  for (let i = 0; i < defaults.length; i++) {
    const a = override[i];
    const b = defaults[i];
    if (
      a.key !== b.key ||
      a.label !== b.label ||
      a.description !== b.description ||
      a.priority !== b.priority ||
      a.defaultQuestion !== b.defaultQuestion ||
      (a.weight ?? 1) !== (b.weight ?? 1) ||
      (a.enabled !== false) !== (b.enabled !== false) ||
      a.detectionKeywords.join('|') !== b.detectionKeywords.join('|')
    ) {
      return true;
    }
  }

  return false;
}

export function savePresetPillars(
  presetId: PresetId,
  pillars: PresetPillarRule[],
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  const current = loadPresetStore(storageOverride);
  const validated = validateStoredPillars(pillars);

  if (!validated) {
    return current;
  }

  const nextPresets: Partial<Record<PresetId, PresetPillarRule[]>> = {
    ...current.presets,
    [presetId]: validated,
  };

  const nextStore: StoredPresetRubrics = {
    version: PRESET_STORE_VERSION,
    presets: nextPresets,
    updatedAt: new Date().toISOString(),
  };

  if (!isPresetCustomized(presetId, nextStore)) {
    delete nextStore.presets[presetId];
  }

  savePresetStore(nextStore, storageOverride);
  return nextStore;
}

export function resetPresetPillars(
  presetId: PresetId,
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  const current = loadPresetStore(storageOverride);
  const nextPresets = { ...current.presets };
  delete nextPresets[presetId];

  const nextStore: StoredPresetRubrics = {
    version: PRESET_STORE_VERSION,
    presets: nextPresets,
    updatedAt: new Date().toISOString(),
  };

  savePresetStore(nextStore, storageOverride);
  return nextStore;
}

export function resetAllPresetPillars(
  storageOverride?: StorageLike | null
): StoredPresetRubrics {
  const empty = createEmptyPresetStore();
  savePresetStore(empty, storageOverride);
  return empty;
}

export function createCustomPillar(
  input: CreateCustomPillarInput,
  existingKeys: Iterable<string> = []
): PresetPillarRule {
  const label = input.label.trim().slice(0, 100);
  const baseSlug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || 'custom_check';

  const used = new Set(Array.from(existingKeys));
  let key = `custom_${baseSlug}`;
  let suffix = 2;
  while (used.has(key) || key === 'none') {
    key = `custom_${baseSlug}_${suffix++}`;
  }

  const priority = input.priority;
  const categoryLabel =
    priority === 'P1'
      ? 'Scope & Deadline'
      : priority === 'P2'
        ? 'Content & Ownership'
        : 'Design & Polish';

  const weight = Math.max(
    1,
    Math.min(5, Math.round(input.weight ?? (priority === 'P1' ? 2 : 1)))
  );

  const description =
    input.description?.trim().slice(0, 240) ||
    `Verify client requirements for ${label}.`;

  const defaultQuestion =
    input.defaultQuestion?.trim().slice(0, 220) ||
    `Can you confirm your expectations for ${label.toLowerCase()} before we start?`;

  const detectionKeywords = (input.detectionKeywords ?? [])
    .map((kw) => kw.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 15);

  return {
    key,
    label,
    description,
    priority,
    categoryLabel,
    defaultQuestion,
    detectionKeywords,
    weight,
    enabled: true,
    isCustom: true,
  };
}
```

## src/lib/presets.ts
```ts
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
```

## src/lib/samples.ts
```ts
import { SampleBrief } from './types';

export const SAMPLE_BRIEFS: SampleBrief[] = [
  {
    id: 'bakery-whatsapp',
    title: 'Local Bakery Website',
    badge: 'Marketing Site',
    presetId: 'marketing_site',
    description: 'Classic 4-sentence WhatsApp message packed with subjective buzzwords and tentative scope.',
    rawText:
      'Hey, need a modern website quickly for my bakery. Keep it simple and clean with a full menu page and contact form. Maybe online orders ASAP if possible. Make sure it works well on mobile phones.',
  },
  {
    id: 'saas-mvp-email',
    title: 'Client Portal MVP',
    badge: 'Web App / MVP',
    presetId: 'web_app_mvp',
    description: 'Founder email requesting a dashboard MVP with missing auth, hosting, and borderline feature creep.',
    rawText:
      'Hi! We want to build a sleek web app for our coaching studio where students can log in, view weekly workout PDFs, and track their attendance. Keep the UX super intuitive and fast. Ideally we should also have automated WhatsApp reminders and maybe a trainer admin panel if time permits. Looking to launch very soon before the next batch starts.',
  },
  {
    id: 'ecommerce-dm',
    title: 'Handmade Apparel Store',
    badge: 'E-Commerce',
    presetId: 'ecommerce',
    description: 'Casual Instagram/WhatsApp DM omitting SKU counts, payment provider approval, and shipping rules.',
    rawText:
      'Hello, I run a handmade cotton kurta brand in Pune and need a clean aesthetic online store ASAP. Customers should be able to browse categories, pick sizes, and buy online easily. Probably need COD and Instagram feed synced on the homepage if not too hard. Please let me know cost and when we can go live.',
  },
];
```

## src/lib/scopeSignals.ts
```ts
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
```

## src/lib/shareCodec.ts
```ts
import {
  compressToEncodedURIComponent,
  decompressFromEncodedURIComponent,
} from 'lz-string';
import { sanitizeClientQuestionText } from './exporter';
import type {
  AdversarialAuditAction,
  AnalysisMeta,
  BriefAnalysisResult,
  ClarityScoreBreakdown,
  ClientQuestion,
  DeliverableItem,
  DiffChange,
  ExtractedRequirement,
  IndexedClause,
  MergeDiffSummary,
  MissingDecision,
  PresetId,
  QuestionPriority,
  RequirementCategory,
  RequirementStatus,
  ResolutionStatus,
  VagueTermCategory,
  VagueTermHit,
} from './types';

export const SHARE_HASH_PREFIX = '#b=';
export const SHARE_PAYLOAD_VERSION = 1 as const;
export const SHARE_URL_TIER1_MAX = 3800;
export const SHARE_URL_TIER2_MAX = 6500;
const MAX_DECOMPRESSED_LENGTH = 512_000;

export type ShareMode = 'client_safe' | 'full_audit';
export type ShareBudgetTier = 1 | 2 | 3;

export type ShareDecodeErrorCode =
  | 'missing_hash'
  | 'empty_payload'
  | 'decompression_failed'
  | 'invalid_json'
  | 'unsupported_version'
  | 'invalid_schema';

export interface ShareDecodeError {
  code: ShareDecodeErrorCode;
  message: string;
}

export interface DecodedSharedBrief {
  version: typeof SHARE_PAYLOAD_VERSION;
  mode: ShareMode;
  transcriptTrimmed: boolean;
  sharedAt: string;
  result: BriefAnalysisResult;
}

export type ShareDecodeResult =
  | { ok: true; data: DecodedSharedBrief }
  | { ok: false; error: ShareDecodeError };

export interface ShareEncodeOptions {
  mode?: ShareMode;
  /** Optional origin + pathname (without hash) used when budgeting full URL length */
  baseUrl?: string;
}

export type ShareEncodeResult =
  | {
      ok: true;
      tier: 1 | 2;
      mode: ShareMode;
      url: string;
      hash: string;
      length: number;
      originalLength: number;
      transcriptTrimmed: boolean;
      warning?: string;
    }
  | {
      ok: false;
      tier: 3;
      mode: ShareMode;
      length: number;
      originalLength: number;
      error: string;
    };

// --- Compact Lookup Tables ---

const PRESET_IDS: readonly PresetId[] = [
  'general',
  'marketing_site',
  'web_app_mvp',
  'ecommerce',
  'service_booking',
];

const REQ_CATEGORIES: readonly RequirementCategory[] = [
  'Deliverable',
  'Feature',
  'Constraint',
  'Timeline',
  'Responsibility',
];

const REQ_STATUSES: readonly RequirementStatus[] = [
  'Confirmed',
  'Unclear',
  'Needs_User_Call',
];

const RESOLUTION_STATUSES: readonly ResolutionStatus[] = [
  'resolved',
  'partial',
  'still_open',
  'conflict',
  'scope_creep',
];

const PRIORITIES: readonly QuestionPriority[] = ['P1', 'P2', 'P3'];

const VAGUE_CATEGORIES: readonly VagueTermCategory[] = [
  'subjective_design',
  'vague_urgency',
  'ambiguous_scope',
  'conditional',
];

const AUDIT_ACTIONS: readonly AdversarialAuditAction['action'][] = [
  'kept',
  'trimmed',
  'demoted_to_unclear',
  'demoted_to_triage',
  'stripped',
];

const RISK_LEVELS: readonly ClarityScoreBreakdown['riskLevel'][] = [
  'Low Risk',
  'Moderate Risk',
  'High Scope Creep Risk',
];

const META_MODES: readonly AnalysisMeta['mode'][] = [
  'live_ai',
  'offline_fallback',
  'mock',
];

// --- Compact Wire Schema (v1) ---

type CompactClauseTuple = [id: number, startOffset: number, endOffset: number];

type CompactVagueHitTuple = [
  term: string,
  clauseId: number,
  startOffset: number,
  endOffset: number,
  categoryIdx: number,
  riskHint: string,
];

interface CompactRequirement {
  id: string;
  c: number;
  s: number;
  st: string;
  pk?: string;
  ci?: number[];
  q?: string[];
  rn?: string;
  td?: 'p' | 'c' | 'a';
  at?: number;
  sc?: 1;
}

interface CompactMissingDecision {
  id: string;
  pk: string;
  l: string;
  v: string;
  r: 0 | 1;
  re: string;
  pr: number;
  rs?: number;
  eq?: string;
  rt?: number;
}

interface CompactDeliverable {
  id: string;
  t: string;
  s: 0 | 1;
  c: 0 | 1;
  ci?: number[];
  n?: string;
}

interface CompactQuestion {
  id: string;
  pr: number;
  cl: string;
  q: string;
  sr?: string;
  ft?: string;
  rs?: number;
  eq?: string;
  rt?: number;
}

interface CompactAuditAction {
  os: string;
  a: number;
  re: string;
  ci?: number[];
  rv?: string;
}

interface CompactDiffChange {
  id: string;
  s: number;
  t: string;
  d: string;
  eq?: string;
  rci?: number[];
  pv?: string;
  nv?: string;
  pk?: string;
  qid?: string;
  pr?: number;
}

interface CompactDiffSummary {
  tn: number;
  ps: number;
  ns: number;
  sd: number;
  rc: number;
  pc: number;
  oc: number;
  cc: number;
  sc: number;
  ch: CompactDiffChange[];
}

interface CompactSharePayloadV1 {
  v: typeof SHARE_PAYLOAD_VERSION;
  m: 'c' | 'f';
  t: 0 | 1;
  s: string;
  p: PresetId;
  tn?: number;
  raw?: string;
  cls?: CompactClauseTuple[];
  cr?: string;
  rcls?: CompactClauseTuple[];
  vh?: CompactVagueHitTuple[];
  reqs: CompactRequirement[];
  md: CompactMissingDecision[];
  del: CompactDeliverable[];
  qs: CompactQuestion[];
  al?: CompactAuditAction[];
  cl: [
    score: number,
    riskLevelIdx: number,
    confirmedPillars: number,
    totalPillars: number,
    unclearCount: number,
    missingBlockers: number,
    pendingTriageCount: number,
  ];
  mt: {
    m: number;
    u: string;
    a: string;
    p1?: number;
    p2?: number;
    w?: string;
  };
  df?: CompactDiffSummary;
}

// --- Client-Safe Redaction ---

/**
 * Strips internal freelancer risk warnings, scope-creep pricing alerts,
 * vague-term risk hints, audit trail logs, and internal clause/pillar tags
 * while preserving clean scope, open decisions, and client questions.
 */
export function redactResultForClientSafe(
  result: BriefAnalysisResult
): BriefAnalysisResult {
  const safeRequirements: ExtractedRequirement[] = result.requirements
    .filter((req) => !req.isScopeCreep)
    .map((req) => ({
      ...req,
      risk_note: undefined,
      isScopeCreep: undefined,
    }));

  const safeDeliverables: DeliverableItem[] = result.deliverables
    .filter((del) => !/\bunpriced\s+scope\b/i.test(del.note ?? ''))
    .map((del) => ({
      ...del,
      note: undefined,
    }));

  const safeQuestions: ClientQuestion[] = result.questions.map((q) => ({
    ...q,
    question: sanitizeClientQuestionText(q.question) || q.question.trim(),
    sourceRef: undefined,
    fromTriageId: undefined,
    resolutionStatus:
      q.resolutionStatus === 'scope_creep' ? 'still_open' : q.resolutionStatus,
  }));

  let safeDiffSummary: MergeDiffSummary | undefined;
  if (result.diffSummary) {
    const safeChanges = result.diffSummary.changes.filter(
      (change) => change.status !== 'scope_creep' && change.status !== 'conflict'
    );
    safeDiffSummary = {
      ...result.diffSummary,
      resolvedCount: safeChanges.filter((c) => c.status === 'resolved').length,
      partialCount: safeChanges.filter((c) => c.status === 'partial').length,
      stillOpenCount: safeChanges.filter((c) => c.status === 'still_open')
        .length,
      conflictCount: 0,
      scopeCreepCount: 0,
      changes: safeChanges,
    };
  }

  return {
    ...result,
    hinglishSignals: undefined,
    vagueHits: [],
    auditLog: [],
    requirements: safeRequirements,
    deliverables: safeDeliverables,
    questions: safeQuestions,
    diffSummary: safeDiffSummary,
    meta: {
      ...result.meta,
      warning: undefined,
    },
  };
}

// --- Compact Packing ---

function encodeTriageDecision(
  td: ExtractedRequirement['triage_decision']
): 'p' | 'c' | 'a' | undefined {
  if (td === 'pending') return 'p';
  if (td === 'confirmed') return 'c';
  if (td === 'ask_client') return 'a';
  return undefined;
}

function decodeTriageDecision(
  td: unknown
): ExtractedRequirement['triage_decision'] {
  if (td === 'p') return 'pending';
  if (td === 'c') return 'confirmed';
  if (td === 'a') return 'ask_client';
  return undefined;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function packPayload(
  sourceResult: BriefAnalysisResult,
  mode: ShareMode,
  omitTranscript: boolean,
  sharedAt: string
): CompactSharePayloadV1 {
  const prepared =
    mode === 'client_safe'
      ? redactResultForClientSafe(sourceResult)
      : sourceResult;

  const isClientSafe = mode === 'client_safe';
  const hasTranscript = !omitTranscript && prepared.rawInput.length > 0;
  const clauseTextMap = new Map(prepared.clauses.map((c) => [c.id, c.text]));

  const compactReqs: CompactRequirement[] = prepared.requirements.map((req) => {
    const item: CompactRequirement = {
      id: req.id,
      c: Math.max(0, REQ_CATEGORIES.indexOf(req.category)),
      s: Math.max(0, REQ_STATUSES.indexOf(req.status)),
      st: req.statement,
    };

    if (req.pillarKey) item.pk = req.pillarKey;

    if (hasTranscript && req.clause_ids.length > 0) {
      item.ci = req.clause_ids;
      const reconstructedQuotes = req.clause_ids
        .map((cid) => clauseTextMap.get(cid))
        .filter((q): q is string => typeof q === 'string');
      if (
        req.quotes.length > 0 &&
        !areStringArraysEqual(req.quotes, reconstructedQuotes)
      ) {
        item.q = req.quotes;
      }
    }

    if (!isClientSafe && req.risk_note) {
      item.rn = req.risk_note;
    }

    const encodedTd = encodeTriageDecision(req.triage_decision);
    if (encodedTd) item.td = encodedTd;

    if (typeof req.addedInTurn === 'number' && req.addedInTurn > 1) {
      item.at = req.addedInTurn;
    }

    if (!isClientSafe && req.isScopeCreep) {
      item.sc = 1;
    }

    return item;
  });

  const compactMissing: CompactMissingDecision[] =
    prepared.missingDecisions.map((md) => {
      const item: CompactMissingDecision = {
        id: md.id,
        pk: md.pillarKey,
        l: md.label,
        v: md.value,
        r: md.isResolved ? 1 : 0,
        re: md.reason,
        pr: Math.max(0, PRIORITIES.indexOf(md.priority)),
      };
      if (md.resolutionStatus) {
        const rsIdx = RESOLUTION_STATUSES.indexOf(md.resolutionStatus);
        if (rsIdx >= 0) item.rs = rsIdx;
      }
      if (md.evidenceQuote) item.eq = md.evidenceQuote;
      if (typeof md.resolvedInTurn === 'number') item.rt = md.resolvedInTurn;
      return item;
    });

  const compactDeliverables: CompactDeliverable[] = prepared.deliverables.map(
    (del) => {
      const item: CompactDeliverable = {
        id: del.id,
        t: del.title,
        s: del.status === 'Confirmed' ? 0 : 1,
        c: del.completed ? 1 : 0,
      };
      if (hasTranscript && del.clause_ids.length > 0) {
        item.ci = del.clause_ids;
      }
      if (!isClientSafe && del.note) {
        item.n = del.note;
      }
      return item;
    }
  );

  const compactQuestions: CompactQuestion[] = prepared.questions.map((q) => {
    const item: CompactQuestion = {
      id: q.id,
      pr: Math.max(0, PRIORITIES.indexOf(q.priority)),
      cl: q.categoryLabel,
      q: q.question,
    };
    if (!isClientSafe && q.sourceRef) item.sr = q.sourceRef;
    if (!isClientSafe && q.fromTriageId) item.ft = q.fromTriageId;
    if (q.resolutionStatus) {
      const rsIdx = RESOLUTION_STATUSES.indexOf(q.resolutionStatus);
      if (rsIdx >= 0) item.rs = rsIdx;
    }
    if (q.evidenceQuote) item.eq = q.evidenceQuote;
    if (typeof q.resolvedInTurn === 'number') item.rt = q.resolvedInTurn;
    return item;
  });

  const payload: CompactSharePayloadV1 = {
    v: SHARE_PAYLOAD_VERSION,
    m: isClientSafe ? 'c' : 'f',
    t: omitTranscript ? 1 : 0,
    s: sharedAt,
    p: prepared.presetId,
    reqs: compactReqs,
    md: compactMissing,
    del: compactDeliverables,
    qs: compactQuestions,
    cl: [
      prepared.clarity.score,
      Math.max(0, RISK_LEVELS.indexOf(prepared.clarity.riskLevel)),
      prepared.clarity.confirmedPillars,
      prepared.clarity.totalPillars,
      prepared.clarity.unclearCount,
      prepared.clarity.missingBlockers,
      prepared.clarity.pendingTriageCount,
    ],
    mt: {
      m: Math.max(0, META_MODES.indexOf(prepared.meta.mode)),
      u: prepared.meta.modelUsed,
      a: prepared.meta.analyzedAt,
      ...(typeof prepared.meta.pass1Count === 'number'
        ? { p1: prepared.meta.pass1Count }
        : {}),
      ...(typeof prepared.meta.pass2StrippedOrDemoted === 'number'
        ? { p2: prepared.meta.pass2StrippedOrDemoted }
        : {}),
      ...(!isClientSafe && prepared.meta.warning
        ? { w: prepared.meta.warning }
        : {}),
    },
  };

  if (typeof prepared.turnNumber === 'number' && prepared.turnNumber > 1) {
    payload.tn = prepared.turnNumber;
  }

  if (hasTranscript) {
    payload.raw = prepared.rawInput;
    if (prepared.clauses.length > 0) {
      payload.cls = prepared.clauses.map((c) => [
        c.id,
        c.startOffset,
        c.endOffset,
      ]);
    }
    if (prepared.clientReply) {
      payload.cr = prepared.clientReply;
      if (prepared.replyClauses && prepared.replyClauses.length > 0) {
        payload.rcls = prepared.replyClauses.map((rc) => [
          rc.id,
          rc.startOffset,
          rc.endOffset,
        ]);
      }
    }
    if (!isClientSafe && prepared.vagueHits.length > 0) {
      payload.vh = prepared.vagueHits.map((vh) => [
        vh.term,
        vh.clauseId,
        vh.startOffset,
        vh.endOffset,
        Math.max(0, VAGUE_CATEGORIES.indexOf(vh.category)),
        vh.riskHint,
      ]);
    }
  }

  if (!isClientSafe && !omitTranscript && prepared.auditLog.length > 0) {
    payload.al = prepared.auditLog.map((entry) => ({
      os: entry.originalStatement,
      a: Math.max(0, AUDIT_ACTIONS.indexOf(entry.action)),
      re: entry.reason,
      ...(entry.clause_ids.length > 0 ? { ci: entry.clause_ids } : {}),
      ...(entry.revisedStatement ? { rv: entry.revisedStatement } : {}),
    }));
  }

  if (prepared.diffSummary) {
    payload.df = {
      tn: prepared.diffSummary.turnNumber,
      ps: prepared.diffSummary.previousScore,
      ns: prepared.diffSummary.newScore,
      sd: prepared.diffSummary.scoreDelta,
      rc: prepared.diffSummary.resolvedCount,
      pc: prepared.diffSummary.partialCount,
      oc: prepared.diffSummary.stillOpenCount,
      cc: prepared.diffSummary.conflictCount,
      sc: prepared.diffSummary.scopeCreepCount,
      ch: prepared.diffSummary.changes.map((ch) => {
        const compactChange: CompactDiffChange = {
          id: ch.id,
          s: Math.max(0, RESOLUTION_STATUSES.indexOf(ch.status)),
          t: ch.title,
          d: ch.detail,
        };
        if (ch.evidenceQuote) compactChange.eq = ch.evidenceQuote;
        if (
          hasTranscript &&
          ch.replyClauseIds &&
          ch.replyClauseIds.length > 0
        ) {
          compactChange.rci = ch.replyClauseIds;
        }
        if (ch.previousValue) compactChange.pv = ch.previousValue;
        if (ch.newValue) compactChange.nv = ch.newValue;
        if (ch.pillarKey) compactChange.pk = ch.pillarKey;
        if (ch.questionId) compactChange.qid = ch.questionId;
        if (ch.priority) {
          const prIdx = PRIORITIES.indexOf(ch.priority);
          if (prIdx >= 0) compactChange.pr = prIdx;
        }
        return compactChange;
      }),
    };
  }

  return payload;
}

// --- Public Encode API (3-Tier URL Length Budgeter) ---

function normalizeBaseUrl(baseUrl?: string): string {
  if (!baseUrl) return '';
  return baseUrl.split('#')[0] ?? '';
}

export function encodeBriefForShare(
  result: BriefAnalysisResult,
  options: ShareEncodeOptions = {}
): ShareEncodeResult {
  const mode: ShareMode = options.mode ?? 'client_safe';
  const cleanBaseUrl = normalizeBaseUrl(options.baseUrl);
  const sharedAt = new Date().toISOString();

  // Tier 1 attempt: full compact snapshot including raw message transcript
  const fullPayload = packPayload(result, mode, false, sharedAt);
  const fullEncoded = compressToEncodedURIComponent(
    JSON.stringify(fullPayload)
  );
  const fullHash = `${SHARE_HASH_PREFIX}${fullEncoded}`;
  const fullUrl = `${cleanBaseUrl}${fullHash}`;
  const fullLength = fullUrl.length;

  if (fullLength < SHARE_URL_TIER1_MAX) {
    return {
      ok: true,
      tier: 1,
      mode,
      url: fullUrl,
      hash: fullHash,
      length: fullLength,
      originalLength: fullLength,
      transcriptTrimmed: false,
    };
  }

  // Tier 2 attempt: auto-drop raw message transcript (+ clauses/vagueHits/auditLog)
  const trimmedPayload = packPayload(result, mode, true, sharedAt);
  const trimmedEncoded = compressToEncodedURIComponent(
    JSON.stringify(trimmedPayload)
  );
  const trimmedHash = `${SHARE_HASH_PREFIX}${trimmedEncoded}`;
  const trimmedUrl = `${cleanBaseUrl}${trimmedHash}`;
  const trimmedLength = trimmedUrl.length;

  if (trimmedLength <= SHARE_URL_TIER2_MAX) {
    return {
      ok: true,
      tier: 2,
      mode,
      url: trimmedUrl,
      hash: trimmedHash,
      length: trimmedLength,
      originalLength: fullLength,
      transcriptTrimmed: true,
      warning:
        'Raw client message transcript was omitted to keep the share link within the 3,800–6,500 character budget.',
    };
  }

  // Tier 3: block link generation and advise PDF export
  return {
    ok: false,
    tier: 3,
    mode,
    length: trimmedLength,
    originalLength: fullLength,
    error:
      'This brief exceeds the 6,500-character shareable link limit even without the raw transcript. Export as a Print-Ready A4 PDF instead.',
  };
}

// --- Defensive Validation & Decode API ---

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveIntArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => typeof item === 'number' && Number.isInteger(item) && item > 0
    )
  );
}

function getIndexedValue<T>(list: readonly T[], index: unknown): T | null {
  if (
    typeof index !== 'number' ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= list.length
  ) {
    return null;
  }
  return list[index];
}

function decodeClauses(
  rawText: string,
  rawTuples: unknown
): IndexedClause[] | null {
  if (rawTuples === undefined) return [];
  if (!Array.isArray(rawTuples)) return null;

  const clauses: IndexedClause[] = [];
  for (const tuple of rawTuples) {
    if (!Array.isArray(tuple) || tuple.length !== 3) return null;
    const [id, start, end] = tuple;
    if (
      typeof id !== 'number' ||
      !Number.isInteger(id) ||
      id <= 0 ||
      !isNonNegativeInt(start) ||
      !isNonNegativeInt(end) ||
      end < start ||
      end > rawText.length
    ) {
      return null;
    }
    clauses.push({
      id,
      text: rawText.slice(start, end),
      startOffset: start,
      endOffset: end,
    });
  }
  return clauses;
}

export function hasShareHash(hashOrUrl: string): boolean {
  if (!hashOrUrl) return false;
  return hashOrUrl.indexOf(SHARE_HASH_PREFIX) !== -1;
}

export function extractShareHashPayload(hashOrUrl: string): string | null {
  if (!hashOrUrl || typeof hashOrUrl !== 'string') return null;
  const trimmed = hashOrUrl.trim();
  const prefixIdx = trimmed.indexOf(SHARE_HASH_PREFIX);
  if (prefixIdx !== -1) {
    return trimmed.slice(prefixIdx + SHARE_HASH_PREFIX.length);
  }
  if (trimmed.startsWith('b=')) {
    return trimmed.slice(2);
  }
  return null;
}

function failDecode(
  code: ShareDecodeErrorCode,
  message: string
): ShareDecodeResult {
  return { ok: false, error: { code, message } };
}

export function decodeBriefFromHash(hashOrUrl: string): ShareDecodeResult {
  const encoded = extractShareHashPayload(hashOrUrl);
  if (encoded === null) {
    return failDecode(
      'missing_hash',
      'No shared brief payload (#b=...) was found in this link.'
    );
  }

  if (encoded.trim().length === 0) {
    return failDecode(
      'empty_payload',
      'This shared brief link is empty or incomplete.'
    );
  }

  let decompressed: string | null = null;
  try {
    decompressed = decompressFromEncodedURIComponent(encoded);
  } catch {
    return failDecode(
      'decompression_failed',
      'This shared brief link appears corrupted or truncated. Ask the sender to re-copy the full link or export a PDF.'
    );
  }

  if (
    !decompressed ||
    decompressed.trim().length === 0 ||
    decompressed.length > MAX_DECOMPRESSED_LENGTH
  ) {
    return failDecode(
      'decompression_failed',
      'This shared brief link could not be decoded — it may have been truncated by a messaging app.'
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decompressed);
  } catch {
    return failDecode(
      'invalid_json',
      'The shared brief data was truncated or malformed before finishing download.'
    );
  }

  if (!isPlainRecord(parsed)) {
    return failDecode(
      'invalid_schema',
      'Shared brief payload is not a valid structured object.'
    );
  }

  if (parsed.v !== SHARE_PAYLOAD_VERSION) {
    return failDecode(
      'unsupported_version',
      `Unsupported shared brief format version (${String(parsed.v ?? 'unknown')}).`
    );
  }

  if (parsed.m !== 'c' && parsed.m !== 'f') {
    return failDecode('invalid_schema', 'Invalid share mode in brief link.');
  }
  const mode: ShareMode = parsed.m === 'c' ? 'client_safe' : 'full_audit';

  if (parsed.t !== 0 && parsed.t !== 1) {
    return failDecode(
      'invalid_schema',
      'Invalid transcript flag in brief link.'
    );
  }
  const transcriptTrimmed = parsed.t === 1;

  if (typeof parsed.s !== 'string' || parsed.s.length === 0) {
    return failDecode('invalid_schema', 'Missing share timestamp in brief link.');
  }

  if (
    typeof parsed.p !== 'string' ||
    !PRESET_IDS.includes(parsed.p as PresetId)
  ) {
    return failDecode('invalid_schema', 'Invalid project preset in brief link.');
  }
  const presetId = parsed.p as PresetId;

  const rawInput = typeof parsed.raw === 'string' ? parsed.raw : '';
  if (parsed.raw !== undefined && typeof parsed.raw !== 'string') {
    return failDecode('invalid_schema', 'Invalid raw transcript field.');
  }

  const clauses = decodeClauses(rawInput, parsed.cls);
  if (clauses === null) {
    return failDecode('invalid_schema', 'Corrupted clause indices in brief link.');
  }
  const clauseTextMap = new Map(clauses.map((c) => [c.id, c.text]));

  let clientReply: string | undefined;
  let replyClauses: IndexedClause[] | undefined;
  if (parsed.cr !== undefined) {
    if (typeof parsed.cr !== 'string') {
      return failDecode('invalid_schema', 'Invalid client reply field.');
    }
    clientReply = parsed.cr;
    const decodedReplyClauses = decodeClauses(clientReply, parsed.rcls);
    if (decodedReplyClauses === null) {
      return failDecode(
        'invalid_schema',
        'Corrupted reply clause indices in brief link.'
      );
    }
    replyClauses = decodedReplyClauses;
  }

  // Validate vagueHits
  const vagueHits: VagueTermHit[] = [];
  if (parsed.vh !== undefined) {
    if (!Array.isArray(parsed.vh)) {
      return failDecode('invalid_schema', 'Invalid vague hits array.');
    }
    for (const vh of parsed.vh) {
      if (!Array.isArray(vh) || vh.length !== 6) {
        return failDecode('invalid_schema', 'Corrupted vague hit entry.');
      }
      const [term, clauseId, startOffset, endOffset, catIdx, riskHint] = vh;
      const category = getIndexedValue(VAGUE_CATEGORIES, catIdx);
      if (
        typeof term !== 'string' ||
        typeof clauseId !== 'number' ||
        !Number.isInteger(clauseId) ||
        clauseId <= 0 ||
        !isNonNegativeInt(startOffset) ||
        !isNonNegativeInt(endOffset) ||
        endOffset < startOffset ||
        !category ||
        typeof riskHint !== 'string'
      ) {
        return failDecode('invalid_schema', 'Corrupted vague hit values.');
      }
      vagueHits.push({
        term,
        clauseId,
        startOffset,
        endOffset,
        category,
        riskHint,
      });
    }
  }

  // Validate requirements
  if (!Array.isArray(parsed.reqs)) {
    return failDecode('invalid_schema', 'Missing requirements list in link.');
  }
  const requirements: ExtractedRequirement[] = [];
  for (const rawReq of parsed.reqs) {
    if (!isPlainRecord(rawReq)) {
      return failDecode('invalid_schema', 'Corrupted requirement entry.');
    }
    const category = getIndexedValue(REQ_CATEGORIES, rawReq.c);
    const status = getIndexedValue(REQ_STATUSES, rawReq.s);
    if (
      typeof rawReq.id !== 'string' ||
      !category ||
      !status ||
      typeof rawReq.st !== 'string'
    ) {
      return failDecode('invalid_schema', 'Invalid requirement fields.');
    }

    let clauseIds: number[] = [];
    if (rawReq.ci !== undefined) {
      if (!isPositiveIntArray(rawReq.ci)) {
        return failDecode('invalid_schema', 'Invalid requirement clause IDs.');
      }
      clauseIds = rawReq.ci;
    }

    let quotes: string[] = [];
    if (rawReq.q !== undefined) {
      if (
        !Array.isArray(rawReq.q) ||
        !rawReq.q.every((q) => typeof q === 'string')
      ) {
        return failDecode('invalid_schema', 'Invalid requirement quotes.');
      }
      quotes = rawReq.q;
    } else if (clauseIds.length > 0) {
      quotes = clauseIds
        .map((cid) => clauseTextMap.get(cid))
        .filter((text): text is string => typeof text === 'string');
    }

    requirements.push({
      id: rawReq.id,
      category,
      pillarKey: typeof rawReq.pk === 'string' ? rawReq.pk : undefined,
      status,
      statement: rawReq.st,
      clause_ids: clauseIds,
      quotes,
      risk_note: typeof rawReq.rn === 'string' ? rawReq.rn : undefined,
      assumption_audit_passed: true,
      triage_decision: decodeTriageDecision(rawReq.td),
      addedInTurn:
        typeof rawReq.at === 'number' &&
        Number.isInteger(rawReq.at) &&
        rawReq.at >= 1
          ? rawReq.at
          : undefined,
      isScopeCreep: rawReq.sc === 1 ? true : undefined,
    });
  }

  // Validate missingDecisions
  if (!Array.isArray(parsed.md)) {
    return failDecode(
      'invalid_schema',
      'Missing decisions list is absent or corrupted.'
    );
  }
  const missingDecisions: MissingDecision[] = [];
  for (const rawMd of parsed.md) {
    if (!isPlainRecord(rawMd)) {
      return failDecode('invalid_schema', 'Corrupted missing decision entry.');
    }
    const priority = getIndexedValue(PRIORITIES, rawMd.pr);
    if (
      typeof rawMd.id !== 'string' ||
      typeof rawMd.pk !== 'string' ||
      typeof rawMd.l !== 'string' ||
      typeof rawMd.v !== 'string' ||
      (rawMd.r !== 0 && rawMd.r !== 1) ||
      typeof rawMd.re !== 'string' ||
      !priority
    ) {
      return failDecode('invalid_schema', 'Invalid missing decision fields.');
    }

    const resStatus =
      rawMd.rs !== undefined
        ? getIndexedValue(RESOLUTION_STATUSES, rawMd.rs)
        : undefined;
    if (rawMd.rs !== undefined && !resStatus) {
      return failDecode('invalid_schema', 'Invalid decision resolution status.');
    }

    missingDecisions.push({
      id: rawMd.id,
      pillarKey: rawMd.pk,
      label: rawMd.l,
      value: rawMd.v,
      isResolved: rawMd.r === 1,
      reason: rawMd.re,
      priority,
      resolutionStatus: resStatus ?? undefined,
      evidenceQuote: typeof rawMd.eq === 'string' ? rawMd.eq : undefined,
      resolvedInTurn:
        typeof rawMd.rt === 'number' &&
        Number.isInteger(rawMd.rt) &&
        rawMd.rt >= 1
          ? rawMd.rt
          : undefined,
    });
  }

  // Validate deliverables
  if (!Array.isArray(parsed.del)) {
    return failDecode('invalid_schema', 'Missing deliverables list in link.');
  }
  const deliverables: DeliverableItem[] = [];
  for (const rawDel of parsed.del) {
    if (!isPlainRecord(rawDel)) {
      return failDecode('invalid_schema', 'Corrupted deliverable entry.');
    }
    if (
      typeof rawDel.id !== 'string' ||
      typeof rawDel.t !== 'string' ||
      (rawDel.s !== 0 && rawDel.s !== 1) ||
      (rawDel.c !== 0 && rawDel.c !== 1)
    ) {
      return failDecode('invalid_schema', 'Invalid deliverable fields.');
    }
    if (rawDel.ci !== undefined && !isPositiveIntArray(rawDel.ci)) {
      return failDecode('invalid_schema', 'Invalid deliverable clause IDs.');
    }
    deliverables.push({
      id: rawDel.id,
      title: rawDel.t,
      status: rawDel.s === 0 ? 'Confirmed' : 'To be confirmed',
      completed: rawDel.c === 1,
      clause_ids: rawDel.ci ?? [],
      note: typeof rawDel.n === 'string' ? rawDel.n : undefined,
    });
  }

  // Validate questions
  if (!Array.isArray(parsed.qs)) {
    return failDecode('invalid_schema', 'Missing client questions list.');
  }
  const questions: ClientQuestion[] = [];
  for (const rawQ of parsed.qs) {
    if (!isPlainRecord(rawQ)) {
      return failDecode('invalid_schema', 'Corrupted question entry.');
    }
    const priority = getIndexedValue(PRIORITIES, rawQ.pr);
    if (
      typeof rawQ.id !== 'string' ||
      !priority ||
      typeof rawQ.cl !== 'string' ||
      typeof rawQ.q !== 'string'
    ) {
      return failDecode('invalid_schema', 'Invalid question fields.');
    }
    const resStatus =
      rawQ.rs !== undefined
        ? getIndexedValue(RESOLUTION_STATUSES, rawQ.rs)
        : undefined;
    if (rawQ.rs !== undefined && !resStatus) {
      return failDecode('invalid_schema', 'Invalid question resolution status.');
    }

    questions.push({
      id: rawQ.id,
      priority,
      categoryLabel: rawQ.cl,
      question: rawQ.q,
      sourceRef: typeof rawQ.sr === 'string' ? rawQ.sr : undefined,
      fromTriageId: typeof rawQ.ft === 'string' ? rawQ.ft : undefined,
      resolutionStatus: resStatus ?? undefined,
      evidenceQuote: typeof rawQ.eq === 'string' ? rawQ.eq : undefined,
      resolvedInTurn:
        typeof rawQ.rt === 'number' &&
        Number.isInteger(rawQ.rt) &&
        rawQ.rt >= 1
          ? rawQ.rt
          : undefined,
    });
  }

  // Validate auditLog
  const auditLog: AdversarialAuditAction[] = [];
  if (parsed.al !== undefined) {
    if (!Array.isArray(parsed.al)) {
      return failDecode('invalid_schema', 'Invalid audit log array.');
    }
    for (const rawAl of parsed.al) {
      if (!isPlainRecord(rawAl)) {
        return failDecode('invalid_schema', 'Corrupted audit log entry.');
      }
      const action = getIndexedValue(AUDIT_ACTIONS, rawAl.a);
      if (
        typeof rawAl.os !== 'string' ||
        !action ||
        typeof rawAl.re !== 'string'
      ) {
        return failDecode('invalid_schema', 'Invalid audit log fields.');
      }
      if (rawAl.ci !== undefined && !isPositiveIntArray(rawAl.ci)) {
        return failDecode('invalid_schema', 'Invalid audit log clause IDs.');
      }
      auditLog.push({
        originalStatement: rawAl.os,
        action,
        reason: rawAl.re,
        clause_ids: rawAl.ci ?? [],
        revisedStatement: typeof rawAl.rv === 'string' ? rawAl.rv : undefined,
      });
    }
  }

  // Validate clarity breakdown
  if (!Array.isArray(parsed.cl) || parsed.cl.length !== 7) {
    return failDecode('invalid_schema', 'Corrupted clarity score breakdown.');
  }
  const [
    score,
    riskLevelIdx,
    confirmedPillars,
    totalPillars,
    unclearCount,
    missingBlockers,
    pendingTriageCount,
  ] = parsed.cl;
  const riskLevel = getIndexedValue(RISK_LEVELS, riskLevelIdx);
  if (
    typeof score !== 'number' ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 100 ||
    !riskLevel ||
    !isNonNegativeInt(confirmedPillars) ||
    !isNonNegativeInt(totalPillars) ||
    !isNonNegativeInt(unclearCount) ||
    !isNonNegativeInt(missingBlockers) ||
    !isNonNegativeInt(pendingTriageCount)
  ) {
    return failDecode('invalid_schema', 'Invalid clarity score metrics.');
  }
  const clarity: ClarityScoreBreakdown = {
    score: Math.round(score),
    riskLevel,
    confirmedPillars,
    totalPillars,
    unclearCount,
    missingBlockers,
    pendingTriageCount,
  };

  // Validate meta
  if (!isPlainRecord(parsed.mt)) {
    return failDecode('invalid_schema', 'Missing analysis metadata.');
  }
  const metaMode = getIndexedValue(META_MODES, parsed.mt.m);
  if (
    !metaMode ||
    typeof parsed.mt.u !== 'string' ||
    typeof parsed.mt.a !== 'string'
  ) {
    return failDecode('invalid_schema', 'Invalid analysis metadata fields.');
  }
  const meta: AnalysisMeta = {
    mode: metaMode,
    modelUsed: parsed.mt.u,
    latencyMs: 0,
    pass1Count: isNonNegativeInt(parsed.mt.p1) ? parsed.mt.p1 : 0,
    pass2StrippedOrDemoted: isNonNegativeInt(parsed.mt.p2) ? parsed.mt.p2 : 0,
    warning: typeof parsed.mt.w === 'string' ? parsed.mt.w : undefined,
    analyzedAt: parsed.mt.a,
  };

  // Validate optional diffSummary
  let diffSummary: MergeDiffSummary | undefined;
  if (parsed.df !== undefined) {
    if (!isPlainRecord(parsed.df)) {
      return failDecode('invalid_schema', 'Corrupted diff summary payload.');
    }
    const df = parsed.df;
    const rawChanges = df.ch;
    if (!Array.isArray(rawChanges)) {
      return failDecode('invalid_schema', 'Corrupted diff summary changes.');
    }
    if (
      !isNonNegativeInt(df.tn) ||
      typeof df.ps !== 'number' ||
      typeof df.ns !== 'number' ||
      typeof df.sd !== 'number' ||
      !isNonNegativeInt(df.rc) ||
      !isNonNegativeInt(df.pc) ||
      !isNonNegativeInt(df.oc) ||
      !isNonNegativeInt(df.cc) ||
      !isNonNegativeInt(df.sc)
    ) {
      return failDecode('invalid_schema', 'Invalid diff summary metrics.');
    }

    const changes: DiffChange[] = [];
    for (const rawCh of rawChanges) {
      if (!isPlainRecord(rawCh)) {
        return failDecode('invalid_schema', 'Corrupted diff change item.');
      }
      const chStatus = getIndexedValue(RESOLUTION_STATUSES, rawCh.s);
      if (
        typeof rawCh.id !== 'string' ||
        !chStatus ||
        typeof rawCh.t !== 'string' ||
        typeof rawCh.d !== 'string'
      ) {
        return failDecode('invalid_schema', 'Invalid diff change fields.');
      }
      if (rawCh.rci !== undefined && !isPositiveIntArray(rawCh.rci)) {
        return failDecode('invalid_schema', 'Invalid diff reply clause IDs.');
      }
      const chPriority =
        rawCh.pr !== undefined
          ? getIndexedValue(PRIORITIES, rawCh.pr)
          : undefined;
      if (rawCh.pr !== undefined && !chPriority) {
        return failDecode('invalid_schema', 'Invalid diff change priority.');
      }

      changes.push({
        id: rawCh.id,
        status: chStatus,
        title: rawCh.t,
        detail: rawCh.d,
        evidenceQuote: typeof rawCh.eq === 'string' ? rawCh.eq : undefined,
        replyClauseIds: rawCh.rci,
        previousValue: typeof rawCh.pv === 'string' ? rawCh.pv : undefined,
        newValue: typeof rawCh.nv === 'string' ? rawCh.nv : undefined,
        pillarKey: typeof rawCh.pk === 'string' ? rawCh.pk : undefined,
        questionId: typeof rawCh.qid === 'string' ? rawCh.qid : undefined,
        priority: chPriority ?? undefined,
      });
    }

    diffSummary = {
      turnNumber: df.tn,
      previousScore: df.ps,
      newScore: df.ns,
      scoreDelta: df.sd,
      resolvedCount: df.rc,
      partialCount: df.pc,
      stillOpenCount: df.oc,
      conflictCount: df.cc,
      scopeCreepCount: df.sc,
      changes,
    };
  }

  const reconstructed: BriefAnalysisResult = {
    rawInput,
    presetId,
    clauses,
    vagueHits,
    requirements,
    missingDecisions,
    deliverables,
    questions,
    auditLog,
    clarity,
    meta,
    turnNumber:
      typeof parsed.tn === 'number' &&
      Number.isInteger(parsed.tn) &&
      parsed.tn >= 1
        ? parsed.tn
        : 1,
    clientReply,
    replyClauses,
    diffSummary,
  };

  // Defense-in-depth: re-enforce Client-Safe redaction on decode if mode is client_safe
  const finalResult =
    mode === 'client_safe'
      ? redactResultForClientSafe(reconstructed)
      : reconstructed;

  return {
    ok: true,
    data: {
      version: SHARE_PAYLOAD_VERSION,
      mode,
      transcriptTrimmed,
      sharedAt: parsed.s,
      result: finalResult,
    },
  };
}
```

