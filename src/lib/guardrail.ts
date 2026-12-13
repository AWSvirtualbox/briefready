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