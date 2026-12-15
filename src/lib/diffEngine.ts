import {
  calculateClarityScore,
  classifyQuestionTopic,
  deduplicateDeliverables,
  type QuestionTopicKey,
} from './guardrail';
import {
  analyzeHinglishBrief,
  isPureWhatsAppMetadataLine,
  mergeVagueHits,
  parseInrBudgets,
  stripWhatsAppHeaders,
  stripWhatsAppLinePrefix,
} from './hinglish';
import {
  doesQuestionCoverPillar,
  isPillarSatisfied,
  resolveActivePillars,
} from './presets';
import {
  normalizeInput,
  scanVagueTerms,
  tokenizeClauses,
} from './tokenizer';
import type {
  AdversarialAuditAction,
  AuditTurn,
  BriefAnalysisResult,
  ClientQuestion,
  DeliverableItem,
  DiffChange,
  ExtractedRequirement,
  IndexedClause,
  MergeDiffSummary,
  MissingDecision,
  PresetPillarRule,
  QuestionPriority,
  RequirementCategory,
  RequirementStatus,
  ResolutionStatus,
  VagueTermHit,
} from './types';

export interface AiProposedResolution {
  targetPillarKey?: string;
  targetQuestionId?: string;
  status: 'resolved' | 'partial';
  summary: string;
  resolvedValue?: string;
  evidenceQuote: string;
  replyClauseIds?: number[];
}

export interface AiProposedConflict {
  kind: 'budget' | 'timeline' | 'scope';
  title: string;
  detail: string;
  previousValue?: string;
  newValue?: string;
  evidenceQuote: string;
  replyClauseIds?: number[];
}

export interface AiProposedScopeCreep {
  featureTitle: string;
  detail: string;
  evidenceQuote: string;
  replyClauseIds?: number[];
}

export interface AiProposedNewRequirement {
  category: RequirementCategory;
  status: RequirementStatus;
  statement: string;
  evidenceQuote: string;
  replyClauseIds?: number[];
  riskNote?: string;
}

export interface AiProposedTriageResolution {
  targetReqId: string;
  decision: 'confirmed' | 'deferred';
  evidenceQuote: string;
  replyClauseIds?: number[];
}

export interface AiMergeProposal {
  resolutions?: AiProposedResolution[];
  conflicts?: AiProposedConflict[];
  scopeCreep?: AiProposedScopeCreep[];
  newRequirements?: AiProposedNewRequirement[];
  triageResolutions?: AiProposedTriageResolution[];
}

export interface ComputeTurnMergeParams {
  previousAudit: BriefAnalysisResult;
  clientReply: string;
  turnNumber?: number;
  customPillars?: PresetPillarRule[];
  aiProposedMerge?: AiMergeProposal;
}

export interface TurnMergeOutput {
  mergedResult: BriefAnalysisResult;
  diffSummary: MergeDiffSummary;
  turn: AuditTurn;
}

interface ParsedBudgetValue {
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  min: number;
  max: number;
  formatted: string;
  raw: string;
  kind: 'project_budget' | 'fee_or_price';
  clauseId?: number;
}

// --- Constants & Deterministic Patterns ---

const PRIORITY_RANK: Record<QuestionPriority, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
};

const DIFF_STATUS_RANK: Record<ResolutionStatus, number> = {
  scope_creep: 1,
  conflict: 2,
  resolved: 3,
  partial: 4,
  still_open: 5,
};

/**
 * Hinglish & English deferred-promise / still-pending cues.
 * Any asset/KYC/domain reply matching these MUST stay `partial`, never `resolved`.
 */
const PARTIAL_PROMISE_REGEX =
  /\b(?:(?:kal|parso|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|next\s+week|agle\s+hafte|is\s+hafte|\d{1,2}\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*)\s+tak\b|(?:bhej|de|send\s+kar|share\s+kar)\s+(?:dunga|dungi|denge)\b|(?:abhi\s+)?(?:pending(?:\s+hai)?|ready\s+nahi(?:\s+hai)?|nahi\s+ready|taiyar\s+nahi|final\s+nahi|not\s+ready(?:\s+yet)?|still\s+pending|under\s+(?:review|process)|process\s+m(?:ein|e)|ban\s+raha\s+hai)|(?:confirm|check|soch)\s+karke\s+(?:batata|bataunga|bataungi|bata\s+(?:dunga|dungi))|(?:baad\s+m(?:ein|e)|call\s+(?:pe|par))\s+(?:batata|bataunga|bataungi|decide|discuss|share|bhej)\w*|will\s+(?:send|share|give|provide|confirm|check|arrange|locate|find)\b[^.!?\n]{0,45}\b(?:by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next\s+week|end\s+of\s+week|\d{1,2})|tomorrow|later|soon|this\s+week|next\s+week)|waiting\s+(?:for|on)\s+(?:kyc|approval|verification|logo|photos|content|domain|hosting|login|access))\b/i;

const LAUNCH_DEADLINE_CONTEXT_REGEX =
  /\b(?:launch|go[- ]?live|live\s+(?:date|karna|hona|chahiye)|deadline|target\s+date|delivery\s+date|finish\s+(?:by|date)|complete\s+by|ready\s+by|ship\s+by|release\s+(?:date|on|by)|website\s+ready|project\s+(?:deadline|launch|delivery))\b/i;

const ASSET_OR_PREREQ_SUBJECT_REGEX =
  /\b(?:logo|photos?|images?|pictures?|videos?|copy|content|text|branding|assets?|brochure|kyc|razorpay|stripe|merchant|domain|dns|hosting|godaddy|namecheap|login|credentials?|access)\b/i;

const CONCRETE_DATE_OR_DURATION_REGEX =
  /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+202\d)?|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+202\d)?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d+\s*(?:day|days|din|week|weeks|hafta|hafte|month|months|mahine))\b/i;

const BUDGET_INCREASE_CUE_REGEX =
  /\b(?:increase(?:d|ing)?\s+(?:the\s+)?budget|raise(?:d|ing)?\s+(?:the\s+)?budget|extra\s+(?:budget|cost|charge|charges|fee|fees|payment)|additional\s+(?:budget|cost|charge|fee)|separate\s+(?:quote|budget|cost|charge)|willing\s+to\s+pay\s+(?:extra|more)|can\s+pay\s+(?:extra|more)|budget\s+(?:badha|increase|stretch|flexible)|extra\s+(?:paise|charge|budget)\s+(?:de\s+denge|chalega|theek|ok|fine)|quoted?\s+separately)\b/i;

const DEFERRAL_CUE_REGEX =
  /\b(?:skip|leave\s+(?:it\s+)?(?:out|for\s+later)|save\s+(?:it\s+)?for\s+later|phase\s*2|later\s+phase|not\s+needed(?:\s+now)?|don'?t\s+need|no\s+need|drop\s+(?:it|that)|remove\s+(?:it|that)|abhi\s+nahi(?:\s+chahiye)?|baad\s+m(?:ein|e)\s+(?:karenge|dekh\s+lenge|add\s+karenge))\b/i;

const AFFIRMATIVE_CONFIRM_CUE_REGEX =
  /\b(?:yes|yeah|yep|haan|ha\b|include\s+(?:it|that)|keep\s+(?:it|that)|confirmed?|definitely|sure|let'?s\s+(?:include|add|build)|zaroor|chahiye\s+hi)\b/i;

interface ScopeCreepCatalogEntry {
  key: string;
  label: string;
  pattern: RegExp;
  priorPresencePattern: RegExp;
  reason: string;
}

const SCOPE_CREEP_CATALOG: readonly ScopeCreepCatalogEntry[] = [
  {
    key: 'admin_dashboard',
    label: 'Admin Dashboard / Panel',
    pattern:
      /\b(?:admin\s+(?:dashboard|panel|portal|console|backend)|back[- ]?office\s+(?:dashboard|panel)|staff\s+(?:dashboard|panel)|doctor\s+(?:dashboard|panel)|management\s+dashboard)\b/i,
    priorPresencePattern:
      /\b(?:admin\s+(?:dashboard|panel|portal|console|backend)|back[- ]?office|staff\s+(?:dashboard|panel)|doctor\s+(?:dashboard|panel)|management\s+dashboard)\b/i,
    reason:
      'An admin dashboard adds authentication, role permissions, CRUD screens, and backend maintenance not scoped in Turn 1.',
  },
  {
    key: 'analytics_reporting',
    label: 'Analytics & Reporting Module',
    pattern:
      /\b(?:analytics\s+(?:dashboard|panel|reports?|module)|revenue\s+reports?|custom\s+reports?|reporting\s+dashboard|export\s+(?:analytics|reports?))\b/i,
    priorPresencePattern:
      /\b(?:analytics|reporting\s+dashboard|revenue\s+reports?|custom\s+reports?)\b/i,
    reason:
      'Analytics and reporting views require data aggregation queries, charts, and role protection outside the original quote.',
  },
  {
    key: 'mobile_app',
    label: 'Native / Mobile App (iOS / Android)',
    pattern:
      /\b(?:mobile\s+app|ios\s+app|android\s+app|play\s+store\s+app|app\s+store\s+app|flutter\s+app|react\s+native\s+app)\b/i,
    priorPresencePattern:
      /\b(?:mobile\s+app|ios\s+app|android\s+app|flutter|react\s+native)\b/i,
    reason:
      'A dedicated mobile app is a separate platform build with store submission overhead.',
  },
  {
    key: 'user_portal',
    label: 'Client / Patient / Member Portal',
    pattern:
      /\b(?:patient\s+portal|client\s+portal|customer\s+portal|member\s+portal|vendor\s+portal|student\s+portal|doctor\s+portal)\b/i,
    priorPresencePattern:
      /\b(?:patient\s+portal|client\s+portal|customer\s+portal|member\s+portal|vendor\s+portal|student\s+portal|doctor\s+portal)\b/i,
    reason:
      'A logged-in portal adds user accounts, session management, and private data views beyond Turn 1 scope.',
  },
  {
    key: 'crm_erp_sync',
    label: 'CRM / ERP / Accounting Integration',
    pattern:
      /\b(?:crm\s+integration|sync\s+with\s+(?:crm|erp|tally|zoho|hubspot|salesforce)|zoho\s+crm|hubspot|salesforce|tally\s+integration|erp\s+integration)\b/i,
    priorPresencePattern:
      /\b(?:crm|erp|tally|zoho|hubspot|salesforce)\b/i,
    reason:
      'Third-party CRM/ERP sync requires API auth, webhook error handling, and field mapping not included in Turn 1.',
  },
  {
    key: 'ai_chatbot',
    label: 'AI Chatbot / Automated Assistant',
    pattern:
      /\b(?:ai\s+(?:chatbot|chat\s*bot|assistant)|chatbot|whatsapp\s+bot|auto[- ]?reply\s+bot)\b/i,
    priorPresencePattern:
      /\b(?:chatbot|chat\s*bot|ai\s+assistant|whatsapp\s+bot)\b/i,
    reason:
      'An automated bot adds conversational flows, API costs, and edge-case moderation not scoped in Turn 1.',
  },
  {
    key: 'teleconsultation_video',
    label: 'Video Consultation / Live Call System',
    pattern:
      /\b(?:video\s+(?:call|calls|consultation|consultations)|teleconsultation|telemedicine|live\s+video\s+sessions?)\b/i,
    priorPresencePattern:
      /\b(?:video\s+(?:call|consultation)|teleconsultation|telemedicine)\b/i,
    reason:
      'Video calling requires WebRTC/SDK integration, room scheduling, and bandwidth testing.',
  },
  {
    key: 'multi_vendor',
    label: 'Multi-Vendor Marketplace',
    pattern:
      /\b(?:multi[- ]?vendor|marketplace|seller\s+(?:onboarding|dashboard|portal)|vendor\s+payouts?)\b/i,
    priorPresencePattern: /\b(?:multi[- ]?vendor|marketplace|seller\s+portal)\b/i,
    reason:
      'Multi-vendor functionality multiplies user roles, payout splits, and catalog moderation complexity.',
  },
  {
    key: 'inventory_pos',
    label: 'Inventory Management / POS Sync',
    pattern:
      /\b(?:inventory\s+(?:management|tracking|system)|stock\s+management|pos\s+(?:sync|integration)|warehouse\s+sync)\b/i,
    priorPresencePattern: /\b(?:inventory|stock\s+management|pos\s+sync)\b/i,
    reason:
      'Real-time inventory or POS synchronization introduces complex state and race-condition handling.',
  },
  {
    key: 'loyalty_referral',
    label: 'Loyalty / Referral / Affiliate Program',
    pattern:
      /\b(?:loyalty\s+(?:program|points)|referral\s+(?:system|program)|affiliate\s+(?:system|program)|reward\s+points)\b/i,
    priorPresencePattern:
      /\b(?:loyalty|referral\s+program|affiliate|reward\s+points)\b/i,
    reason:
      'Reward/referral programs require ledger tracking, fraud guards, and redemption logic.',
  },
  {
    key: 'subscription_billing',
    label: 'Recurring Subscriptions / Membership Tiers',
    pattern:
      /\b(?:subscription\s+(?:billing|plans?|tiers?)|recurring\s+(?:billing|payments?)|auto[- ]?debit|membership\s+billing)\b/i,
    priorPresencePattern:
      /\b(?:subscription|recurring\s+(?:billing|payments?)|membership\s+billing)\b/i,
    reason:
      'Recurring billing adds webhook lifecycle states (renewals, failures, cancellations, proration).',
  },
  {
    key: 'blog_cms',
    label: 'Blog / CMS Engine',
    pattern:
      /\b(?:blog\s+(?:section|system|cms)|full\s+cms|content\s+management\s+system|article\s+editor)\b/i,
    priorPresencePattern: /\b(?:blog|cms|content\s+management)\b/i,
    reason:
      'Adding a CMS/blog editor introduces publishing workflows and content schemas beyond Turn 1.',
  },
  {
    key: 'multilingual',
    label: 'Additional Language / Multilingual Support',
    pattern:
      /\b(?:multi[- ]?lingual|multi[- ]?language|hindi\s+and\s+english|marathi\s+and\s+english|language\s+toggle|regional\s+language)\b/i,
    priorPresencePattern:
      /\b(?:multi[- ]?lingual|multi[- ]?language|marathi|hindi|bilingual|language\s+toggle)\b/i,
    reason:
      'Adding multilingual support requires translation management, localized layouts, and QA across languages.',
  },
  {
    key: 'gst_invoicing',
    label: 'Automated GST / Tax Invoicing',
    pattern:
      /\b(?:gst\s+(?:invoic(?:e|es|ing)|billing)|automated\s+invoic(?:es|ing)|tax\s+invoic(?:e|es|ing))\b/i,
    priorPresencePattern: /\b(?:gst\s+invoice|tax\s+invoice|automated\s+invoic)\b/i,
    reason:
      'Automated GST/tax invoicing requires tax-rate calculation, sequential invoice numbering, and PDF templating.',
  },
];

// --- Utility Helpers ---

export function formatReplyClausesForPrompt(clauses: IndexedClause[]): string {
  return clauses.map((c) => `[R${c.id}] ${c.text}`).join('\n');
}

function normalizeComparable(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function stripOuterQuotes(text: string): string {
  return text
    .trim()
    .replace(/^["""'']+/, '')
    .replace(/["""'']+$/, '')
    .trim();
}

function findOverlappingReplyClauseIds(
  startOffset: number,
  endOffset: number,
  replyClauses: IndexedClause[]
): number[] {
  const ids: number[] = [];
  for (const clause of replyClauses) {
    if (clause.startOffset < endOffset && clause.endOffset > startOffset) {
      ids.push(clause.id);
    }
  }
  return ids;
}

/**
 * Strictly verifies that an evidence quote is an exact verbatim substring of the
 * Turn 2+ client reply. If the AI paraphrased a quote, falls back to exact clause
 * slicing ONLY when valid replyClauseIds are supplied; otherwise returns null.
 */
export function verifyVerbatimEvidenceQuote(
  candidateQuote: string | undefined,
  replyText: string,
  replyClauses: IndexedClause[],
  replyClauseIds?: number[]
): { quote: string; clauseIds: number[] } | null {
  const clauseMap = new Map(replyClauses.map((c) => [c.id, c]));
  const cleanedCandidate = candidateQuote
    ? stripOuterQuotes(candidateQuote)
    : '';

  if (cleanedCandidate.length >= 3) {
    const exactIdx = replyText.indexOf(cleanedCandidate);
    if (exactIdx !== -1) {
      const exactSlice = replyText.slice(
        exactIdx,
        exactIdx + cleanedCandidate.length
      );
      const ids = findOverlappingReplyClauseIds(
        exactIdx,
        exactIdx + exactSlice.length,
        replyClauses
      );
      return {
        quote: exactSlice,
        clauseIds:
          ids.length > 0
            ? ids
            : (replyClauseIds ?? []).filter((id) => clauseMap.has(id)),
      };
    }

    // Case-insensitive match, still returning the exact original casing from replyText
    const lowerReply = replyText.toLowerCase();
    const lowerCandidate = cleanedCandidate.toLowerCase();
    const ciIdx = lowerReply.indexOf(lowerCandidate);
    if (ciIdx !== -1) {
      const exactSlice = replyText.slice(ciIdx, ciIdx + cleanedCandidate.length);
      const ids = findOverlappingReplyClauseIds(
        ciIdx,
        ciIdx + exactSlice.length,
        replyClauses
      );
      return {
        quote: exactSlice,
        clauseIds:
          ids.length > 0
            ? ids
            : (replyClauseIds ?? []).filter((id) => clauseMap.has(id)),
      };
    }
  }

  // Fallback: reconstruct verbatim text strictly from valid replyClauseIds
  if (Array.isArray(replyClauseIds) && replyClauseIds.length > 0) {
    const validClauses = Array.from(new Set(replyClauseIds))
      .filter((id) => Number.isInteger(id) && clauseMap.has(id))
      .sort((a, b) => a - b)
      .map((id) => clauseMap.get(id)!);

    if (validClauses.length > 0) {
      const primary = validClauses[0];
      const { cleaned } = stripWhatsAppLinePrefix(primary.text);
      const verbatim =
        cleaned.trim() && replyText.includes(cleaned.trim())
          ? cleaned.trim()
          : primary.text;
      return {
        quote: verbatim,
        clauseIds: validClauses.map((c) => c.id),
      };
    }
  }

  return null;
}

function getVerbatimClauseQuote(clause: IndexedClause): string {
  const { cleaned } = stripWhatsAppLinePrefix(clause.text);
  return cleaned.trim() || clause.text;
}

function isPartialPromiseClause(text: string): boolean {
  return PARTIAL_PROMISE_REGEX.test(text);
}

/**
 * Checks whether a date/weekday mention in a clause is ONLY a promise to deliver
 * client assets/KYC/domain (e.g., "Friday tak logo de dunga"), NOT a project launch date.
 */
function isAssetDeliveryPromiseNotLaunchDate(text: string): boolean {
  if (LAUNCH_DEADLINE_CONTEXT_REGEX.test(text)) {
    return false;
  }
  return (
    ASSET_OR_PREREQ_SUBJECT_REGEX.test(text) && isPartialPromiseClause(text)
  );
}

// --- Budget & Timeline Parsing (INR + USD/EUR/GBP) ---

const FOREIGN_BUDGET_REGEX =
  /([$€£])\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k)?(?:\s*(?:-|–|—|\bto\b)\s*[$€£]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k)?)?/gi;

function parseAllBudgets(
  text: string,
  clauseId?: number
): ParsedBudgetValue[] {
  const results: ParsedBudgetValue[] = [];

  for (const inr of parseInrBudgets(text, clauseId)) {
    results.push({
      currency: 'INR',
      min: inr.minInr,
      max: inr.maxInr,
      formatted: inr.formatted,
      raw: inr.raw,
      kind: inr.kind,
      clauseId: inr.clauseId,
    });
  }

  const foreignRegex = new RegExp(FOREIGN_BUDGET_REGEX.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = foreignRegex.exec(text)) !== null) {
    const symbol = match[1];
    const currency: ParsedBudgetValue['currency'] =
      symbol === '€' ? 'EUR' : symbol === '£' ? 'GBP' : 'USD';
    const rawNum1 = Number(match[2].replace(/,/g, ''));
    if (!Number.isFinite(rawNum1) || rawNum1 <= 0) continue;

    const unit1 = match[3] || match[5];
    const val1 = Math.round(rawNum1 * (unit1 ? 1_000 : 1));

    let val2 = val1;
    if (match[4]) {
      const rawNum2 = Number(match[4].replace(/,/g, ''));
      if (Number.isFinite(rawNum2) && rawNum2 > 0) {
        const unit2 = match[5] || match[3];
        val2 = Math.round(rawNum2 * (unit2 ? 1_000 : 1));
      }
    }

    const min = Math.min(val1, val2);
    const max = Math.max(val1, val2);
    const fmt = (n: number) => `${symbol}${n.toLocaleString('en-US')}`;

    const windowCtx = text.slice(
      Math.max(0, match.index - 32),
      Math.min(text.length, match.index + match[0].length + 32)
    );
    const isFee =
      /\b(?:fee|per\s+(?:session|month|user|slot)|monthly|booking\s+fee|shipping|delivery)\b/i.test(
        windowCtx
      ) && !/\b(?:budget|total|project|fixed)\b/i.test(windowCtx);

    results.push({
      currency,
      min,
      max,
      formatted: min === max ? fmt(min) : `${fmt(min)}–${fmt(max)}`,
      raw: match[0].trim(),
      kind: isFee ? 'fee_or_price' : 'project_budget',
      clauseId,
    });
  }

  return results;
}

function extractBudgetsFromClauses(
  clauses: IndexedClause[]
): ParsedBudgetValue[] {
  const all: ParsedBudgetValue[] = [];
  for (const clause of clauses) {
    const text = getVerbatimClauseQuote(clause);
    if (!text) continue;
    all.push(...parseAllBudgets(text, clause.id));
  }
  return all;
}

function extractDeadlineAnchor(
  text: string
): { anchor: string; normalized: string } | null {
  if (isAssetDeliveryPromiseNotLaunchDate(text)) return null;
  const cleaned = stripWhatsAppHeaders(text);
  const match = cleaned.match(CONCRETE_DATE_OR_DURATION_REGEX);
  if (!match) return null;
  const anchor = match[1].trim();
  return {
    anchor,
    normalized: anchor.toLowerCase().replace(/\s+/g, ' '),
  };
}

// --- Pillar Evaluation Against Reply Clauses ---

interface PillarReplyEvaluation {
  status: 'resolved' | 'partial';
  resolvedValue: string;
  evidenceQuote: string;
  replyClauseIds: number[];
  detail: string;
}

function evaluatePillarInReply(
  pillarKey: string,
  pillarRule: PresetPillarRule | undefined,
  replyClauses: IndexedClause[],
  combinedReplyText: string
): PillarReplyEvaluation | null {
  const validClauses = replyClauses.filter(
    (c) => !isPureWhatsAppMetadataLine(c.text)
  );

  // 1. Handle client dependency missing decisions (e.g. client_dependency_payment_account_access)
  if (pillarKey.startsWith('client_dependency_')) {
    const isPaymentDep = pillarKey.includes('payment');
    const isDomainDep = pillarKey.includes('domain');

    for (const clause of validClauses) {
      const text = getVerbatimClauseQuote(clause);
      const matchesTopic = isPaymentDep
        ? /\b(?:kyc|razorpay|stripe|merchant|payment|upi|gateway)\b/i.test(text)
        : isDomainDep
          ? /\b(?:domain|dns|hosting|godaddy|namecheap|cloudflare|vercel|netlify|cpanel|server)\b/i.test(
              text
            )
          : /\b(?:login|credentials?|access|account|api\s+keys?)\b/i.test(text);

      if (!matchesTopic) continue;

      if (isPartialPromiseClause(text)) {
        return {
          status: 'partial',
          resolvedValue: text,
          evidenceQuote: text,
          replyClauseIds: [clause.id],
          detail: `Client gave a tentative promise rather than confirmed access/approval ("${text}"). Keep as a kickoff dependency.`,
        };
      }

      if (
        /\b(?:approved|done|ready|verified|active|shared|sent|owned|already\s+have|ho\s+gaya|mil\s+gaya|available|pay\s+at\s+(?:clinic|venue))\b/i.test(
          text
        )
      ) {
        return {
          status: 'resolved',
          resolvedValue: text,
          evidenceQuote: text,
          replyClauseIds: [clause.id],
          detail: 'Client confirmed prerequisite readiness in reply.',
        };
      }
    }
    return null;
  }

  // 2. Specialized checks for nuanced pillars (preventing false resolutions on partial Hinglish promises)
  switch (pillarKey) {
    case 'deadline': {
      // First pass: clauses explicitly mentioning launch/deadline/go-live + concrete date/duration
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        if (isAssetDeliveryPromiseNotLaunchDate(text)) continue;
        const anchor = extractDeadlineAnchor(text);
        if (anchor && LAUNCH_DEADLINE_CONTEXT_REGEX.test(text)) {
          return {
            status: 'resolved',
            resolvedValue: anchor.anchor,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: `Target launch date/timeline locked to "${anchor.anchor}".`,
          };
        }
      }

      // Second pass: concise reply stating a concrete date/duration that is NOT an asset promise
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        if (
          isAssetDeliveryPromiseNotLaunchDate(text) ||
          ASSET_OR_PREREQ_SUBJECT_REGEX.test(text)
        ) {
          continue;
        }
        const anchor = extractDeadlineAnchor(text);
        if (anchor && !isPartialPromiseClause(text)) {
          return {
            status: 'resolved',
            resolvedValue: anchor.anchor,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: `Concrete timeline "${anchor.anchor}" provided in client reply.`,
          };
        }
      }
      return null;
    }

    case 'content_owner': {
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        const mentionsAssets =
          /\b(?:logo|photos?|images?|pictures?|copy|copywriting|text|content|branding|assets?|brand\s+guidelines?|drive\s+link|google\s+drive|stock\s+photos?)\b/i.test(
            text
          );
        if (!mentionsAssets) continue;

        if (isPartialPromiseClause(text)) {
          return {
            status: 'partial',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: `Client promised assets later ("${text}") — not handed over yet; keep content readiness tracked.`,
          };
        }

        const isConfirmedReadyOrAssigned =
          isPillarSatisfied('content_owner', text, pillarRule) ||
          /\b(?:ready\s+(?:hai|hain|now)|already\s+(?:ready|shared|sent)|attached|drive\s+link|you\s+(?:write|create|handle|use\s+stock)|aap\s+(?:likh|bana)\s+do|stock\s+photos?\s+(?:use|ok|fine|chalega))\b/i.test(
            text
          );

        if (isConfirmedReadyOrAssigned) {
          return {
            status: 'resolved',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: 'Content and brand asset ownership confirmed.',
          };
        }
      }
      return null;
    }

    case 'payment_gateway': {
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        const mentionsPayment =
          /\b(?:razorpay|stripe|paypal|cashfree|payu|upi|kyc|payment|gateway|merchant|cod|cash\s+on\s+delivery|pay\s+at\s+(?:clinic|venue))\b/i.test(
            text
          );
        if (!mentionsPayment) continue;

        if (isPartialPromiseClause(text)) {
          return {
            status: 'partial',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: `Payment/KYC is still in progress ("${text}") — confirm fallback or launch readiness.`,
          };
        }

        if (
          isPillarSatisfied('payment_gateway', text, pillarRule) ||
          /\b(?:kyc\s+(?:done|approved|verified|ready|ho\s+gaya)|razorpay\s+(?:ready|active|approved|chal\s+raha)|pay\s+at\s+(?:clinic|venue))\b/i.test(
            text
          )
        ) {
          return {
            status: 'resolved',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: 'Payment gateway and KYC status confirmed.',
          };
        }
      }
      return null;
    }

    case 'booking_rules': {
      const relevantClauses = validClauses.filter((c) => {
        const t = getVerbatimClauseQuote(c);
        return /\b(?:slot|slots|mins?|minutes?|hours?|working\s+hours|\d{1,2}\s*(?:am|pm)|reschedul|cancel|refund|no[- ]?show|buffer)\b/i.test(
          t
        );
      });
      if (relevantClauses.length === 0) return null;

      const joined = relevantClauses
        .map((c) => getVerbatimClauseQuote(c))
        .join(' ');
      if (isPillarSatisfied('booking_rules', joined, pillarRule)) {
        const primary = relevantClauses[0];
        return {
          status: 'resolved',
          resolvedValue: joined.slice(0, 140),
          evidenceQuote: getVerbatimClauseQuote(primary),
          replyClauseIds: relevantClauses.map((c) => c.id),
          detail: 'Slot schedule and rescheduling/cancellation rules confirmed.',
        };
      }

      const primary = relevantClauses[0];
      return {
        status: 'partial',
        resolvedValue: getVerbatimClauseQuote(primary),
        evidenceQuote: getVerbatimClauseQuote(primary),
        replyClauseIds: [primary.id],
        detail:
          'Partial booking details received — still confirm both slot timings and reschedule/refund rules.',
      };
    }

    case 'confirmations_reminders': {
      const relevantClauses = validClauses.filter((c) => {
        const t = getVerbatimClauseQuote(c);
        return /\b(?:whatsapp|wati|interakt|aisensy|twilio|msg91|email\s+confirmation|pdf\s+(?:receipt|confirmation)|sms|reminder|manual\s+whatsapp)\b/i.test(
          t
        );
      });
      if (relevantClauses.length === 0) return null;

      const joined = relevantClauses
        .map((c) => getVerbatimClauseQuote(c))
        .join(' ');
      if (
        isPillarSatisfied('confirmations_reminders', joined, pillarRule) ||
        /\b(?:manual\s+whatsapp|email\s*(?:\+|and)\s*pdf|email\s+only|whatsapp\s+business\s+api)\b/i.test(
          joined
        )
      ) {
        const primary = relevantClauses[0];
        return {
          status: 'resolved',
          resolvedValue: getVerbatimClauseQuote(primary),
          evidenceQuote: getVerbatimClauseQuote(primary),
          replyClauseIds: relevantClauses.map((c) => c.id),
          detail: 'Confirmation and receipt channel locked in.',
        };
      }
      return null;
    }

    case 'definition_of_done': {
      const relevantClauses = validClauses.filter((c) => {
        const t = getVerbatimClauseQuote(c);
        return /\b(?:domain|hosting|godaddy|namecheap|cloudflare|vercel|netlify|aws|hostinger|cpanel|revision|revisions|sign[- ]?off|acceptance)\b/i.test(
          t
        );
      });
      if (relevantClauses.length === 0) return null;

      const nonPendingClauses = relevantClauses.filter(
        (c) => !isPartialPromiseClause(getVerbatimClauseQuote(c))
      );
      const joined = nonPendingClauses
        .map((c) => getVerbatimClauseQuote(c))
        .join(' ');

      if (joined && isPillarSatisfied('definition_of_done', joined, pillarRule)) {
        const primary = nonPendingClauses[0];
        return {
          status: 'resolved',
          resolvedValue: joined.slice(0, 140),
          evidenceQuote: getVerbatimClauseQuote(primary),
          replyClauseIds: nonPendingClauses.map((c) => c.id),
          detail: 'Domain, hosting, and revision expectations confirmed.',
        };
      }

      const primary = relevantClauses[0];
      return {
        status: 'partial',
        resolvedValue: getVerbatimClauseQuote(primary),
        evidenceQuote: getVerbatimClauseQuote(primary),
        replyClauseIds: [primary.id],
        detail:
          'Partial hosting/domain/revision update — confirm remaining ownership or revision cap.',
      };
    }

    case 'pages_scope': {
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        if (
          isPillarSatisfied('pages_scope', text, pillarRule) ||
          /\b(?:no\s+other\s+pages|only\s+(?:these|those)\s+pages|bas\s+itne\s+hi\s+pages|sirf\s+\d+\s+pages|just\s+\d+\s+pages)\b/i.test(
            text
          )
        ) {
          return {
            status: 'resolved',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: 'Exact page/screen scope boundary confirmed.',
          };
        }
      }
      return null;
    }

    case 'core_features': {
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        if (
          isPillarSatisfied('core_features', text, pillarRule) ||
          /\b(?:(?:whatsapp|email|gmail|sheet|sheets|crm)\s+(?:pe|par)\s+(?:aaye|aayega|bhej|send|save)|send\s+(?:inquiries|leads|bookings|orders|forms?)\s+to\b)\b/i.test(
            text
          )
        ) {
          return {
            status: 'resolved',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: 'Core workflow and submission destination confirmed.',
          };
        }
      }
      return null;
    }

    default: {
      for (const clause of validClauses) {
        const text = getVerbatimClauseQuote(clause);
        if (isPillarSatisfied(pillarKey, text, pillarRule)) {
          if (isPartialPromiseClause(text)) {
            return {
              status: 'partial',
              resolvedValue: text,
              evidenceQuote: text,
              replyClauseIds: [clause.id],
              detail: `Client provided a tentative/pending update ("${text}").`,
            };
          }
          return {
            status: 'resolved',
            resolvedValue: text,
            evidenceQuote: text,
            replyClauseIds: [clause.id],
            detail: `${pillarRule?.label ?? pillarKey} confirmed by client reply.`,
          };
        }
      }

      if (
        pillarKey !== 'visual_references' &&
        !isPartialPromiseClause(combinedReplyText) &&
        isPillarSatisfied(pillarKey, combinedReplyText, pillarRule)
      ) {
        const anchorClause =
          validClauses.find((c) => {
            const t = getVerbatimClauseQuote(c).toLowerCase();
            return (pillarRule?.detectionKeywords ?? []).some((kw) =>
              t.includes(kw.toLowerCase())
            );
          }) ?? validClauses[0];
        if (anchorClause) {
          const quote = getVerbatimClauseQuote(anchorClause);
          return {
            status: 'resolved',
            resolvedValue: quote,
            evidenceQuote: quote,
            replyClauseIds: [anchorClause.id],
            detail: `${pillarRule?.label ?? pillarKey} confirmed across client reply.`,
          };
        }
      }

      return null;
    }
  }
}

// --- Main Deterministic Turn Merge & Visual Diff Reconciliation Engine ---

export function computeTurnMerge(params: ComputeTurnMergeParams): TurnMergeOutput {
  const { previousAudit, aiProposedMerge } = params;
  const turnNumber =
    typeof params.turnNumber === 'number' && params.turnNumber >= 2
      ? Math.floor(params.turnNumber)
      : (previousAudit.turnNumber ?? 1) + 1;

  const normalizedReply = normalizeInput(params.clientReply);
  const replyClauses = tokenizeClauses(normalizedReply);
  const replyHinglish = analyzeHinglishBrief(replyClauses);
  const replyVagueHits = mergeVagueHits(
    scanVagueTerms(replyClauses),
    replyHinglish.extraVagueHits
  );

  const activePillars = resolveActivePillars(
    previousAudit.presetId,
    params.customPillars ?? previousAudit.activePillars
  );
  const activePillarMap = new Map(activePillars.map((p) => [p.key, p]));

  // Build combined multi-turn source text & offset-shifted clauses so Turn 1 & Turn 2+ spotlights both work
  const turnSeparator = `\n\n--- Client Reply (Turn ${turnNumber}) ---\n`;
  const combinedRawInput = `${previousAudit.rawInput}${turnSeparator}${normalizedReply}`;
  const offsetShift = previousAudit.rawInput.length + turnSeparator.length;
  const maxPrevClauseId = previousAudit.clauses.reduce(
    (max, c) => Math.max(max, c.id),
    0
  );

  const shiftedReplyClauses: IndexedClause[] = replyClauses.map((rc) => ({
    id: maxPrevClauseId + rc.id,
    text: rc.text,
    startOffset: rc.startOffset + offsetShift,
    endOffset: rc.endOffset + offsetShift,
  }));
  const replyToCombinedClauseId = (replyClauseId: number) =>
    maxPrevClauseId + replyClauseId;

  const shiftedReplyVagueHits: VagueTermHit[] = replyVagueHits.map((hit) => ({
    ...hit,
    clauseId: replyToCombinedClauseId(hit.clauseId),
    startOffset: hit.startOffset + offsetShift,
    endOffset: hit.endOffset + offsetShift,
  }));

  const combinedClauses: IndexedClause[] = [
    ...previousAudit.clauses,
    ...shiftedReplyClauses,
  ];
  const combinedVagueHits: VagueTermHit[] = mergeVagueHits(
    previousAudit.vagueHits,
    shiftedReplyVagueHits
  );

  // Clone mutable copies of Turn N-1 state
  const nextRequirements: ExtractedRequirement[] = previousAudit.requirements.map(
    (r) => ({ ...r, clause_ids: [...r.clause_ids], quotes: [...r.quotes] })
  );
  const nextMissingDecisions: MissingDecision[] =
    previousAudit.missingDecisions.map((m) => ({ ...m }));
  const nextDeliverables: DeliverableItem[] = previousAudit.deliverables.map(
    (d) => ({ ...d, clause_ids: [...d.clause_ids] })
  );
  const nextQuestions: ClientQuestion[] = previousAudit.questions.map((q) => ({
    ...q,
  }));
  const nextAuditLog: AdversarialAuditAction[] = [...previousAudit.auditLog];

  const diffChanges: DiffChange[] = [];
  let diffCounter = 1;
  let reqCounter =
    nextRequirements.reduce((max, r) => {
      const m = r.id.match(/(\d+)$/);
      return Math.max(max, m ? Number(m[1]) : 0);
    }, nextRequirements.length) + 1;
  let qCounter =
    nextQuestions.reduce((max, q) => {
      const m = q.id.match(/(\d+)$/);
      return Math.max(max, m ? Number(m[1]) : 0);
    }, nextQuestions.length) + 1;

  const resolvedPillarKeys = new Set<string>();
  const partialPillarKeys = new Set<string>();
  const resolvedPillarEvidence = new Map<
    string,
    { status: 'resolved' | 'partial'; quote: string; replyClauseIds: number[] }
  >();

  // --- STEP 1: Budget & Timeline Conflict Detection ---
  const prevBudgets = extractBudgetsFromClauses(previousAudit.clauses).filter(
    (b) => b.kind === 'project_budget'
  );
  const replyBudgets = extractBudgetsFromClauses(replyClauses).filter(
    (b) => b.kind === 'project_budget'
  );

  let budgetIncreased = BUDGET_INCREASE_CUE_REGEX.test(normalizedReply);

  if (prevBudgets.length > 0 && replyBudgets.length > 0) {
    const prevB = prevBudgets[prevBudgets.length - 1];
    const nextB = replyBudgets[replyBudgets.length - 1];

    if (prevB.currency === nextB.currency) {
      if (nextB.max > prevB.max) {
        budgetIncreased = true;
      }
      if (nextB.max < prevB.min) {
        const matchedClause = nextB.clauseId
          ? replyClauses.find((c) => c.id === nextB.clauseId)
          : replyClauses[0];
        const quote = matchedClause
          ? getVerbatimClauseQuote(matchedClause)
          : nextB.raw;
        const clauseIds = matchedClause ? [matchedClause.id] : [];

        diffChanges.push({
          id: `diff-${diffCounter++}`,
          status: 'conflict',
          title: 'Budget Conflict Detected',
          detail: `Client lowered budget from ${prevB.formatted} to ${nextB.formatted} without reducing scope.`,
          evidenceQuote: quote,
          replyClauseIds: clauseIds,
          previousValue: prevB.formatted,
          newValue: nextB.formatted,
          priority: 'P1',
        });

        nextRequirements.push({
          id: `req-t${turnNumber}-${reqCounter++}`,
          category: 'Constraint',
          status: 'Unclear',
          statement: `Budget conflict: ${prevB.formatted} -> ${nextB.formatted}`,
          clause_ids: clauseIds.map(replyToCombinedClauseId),
          quotes: [quote],
          risk_note: `Client reduced the stated project budget from ${prevB.formatted} to ${nextB.formatted} in Turn ${turnNumber}. Re-align scope before quoting.`,
          assumption_audit_passed: true,
          addedInTurn: turnNumber,
        });
      }
    }
  }

  // Timeline conflict: Turn 1 already had a concrete deadline and Turn 2 states a different launch date/duration
  const prevDeadlineReq = previousAudit.requirements.find(
    (r) =>
      r.status === 'Confirmed' &&
      (r.pillarKey === 'deadline' || r.category === 'Timeline')
  );
  const prevDeadlineDecision = previousAudit.missingDecisions.find(
    (m) => m.pillarKey === 'deadline' && m.isResolved
  );
  const prevDeadlineSource =
    prevDeadlineDecision?.value ?? prevDeadlineReq?.quotes.join(' ') ?? '';
  const prevDeadlineAnchor = prevDeadlineSource
    ? extractDeadlineAnchor(prevDeadlineSource)
    : null;

  if (prevDeadlineAnchor) {
    for (const clause of replyClauses) {
      const text = getVerbatimClauseQuote(clause);
      if (isAssetDeliveryPromiseNotLaunchDate(text)) continue;
      const nextAnchor = extractDeadlineAnchor(text);
      if (
        nextAnchor &&
        nextAnchor.normalized !== prevDeadlineAnchor.normalized &&
        (LAUNCH_DEADLINE_CONTEXT_REGEX.test(text) ||
          !ASSET_OR_PREREQ_SUBJECT_REGEX.test(text))
      ) {
        diffChanges.push({
          id: `diff-${diffCounter++}`,
          status: 'conflict',
          title: 'Timeline Conflict Detected',
          detail: `Launch timeline shifted from "${prevDeadlineAnchor.anchor}" to "${nextAnchor.anchor}". Confirm whether scope or expedite pricing changes.`,
          evidenceQuote: text,
          replyClauseIds: [clause.id],
          previousValue: prevDeadlineAnchor.anchor,
          newValue: nextAnchor.anchor,
          pillarKey: 'deadline',
          priority: 'P1',
        });

        nextRequirements.push({
          id: `req-t${turnNumber}-${reqCounter++}`,
          category: 'Timeline',
          status: 'Unclear',
          statement: `Timeline conflict: "${prevDeadlineAnchor.anchor}" -> "${nextAnchor.anchor}"`,
          clause_ids: [replyToCombinedClauseId(clause.id)],
          quotes: [text],
          risk_note: `Client changed the target timeline from "${prevDeadlineAnchor.anchor}" to "${nextAnchor.anchor}" in Turn ${turnNumber}.`,
          assumption_audit_passed: true,
          addedInTurn: turnNumber,
        });
        break;
      }
    }
  }

  // Ingest AI-proposed conflicts (strictly verified against verbatim reply text)
  if (aiProposedMerge?.conflicts) {
    for (const aiConflict of aiProposedMerge.conflicts) {
      const verified = verifyVerbatimEvidenceQuote(
        aiConflict.evidenceQuote,
        normalizedReply,
        replyClauses,
        aiConflict.replyClauseIds
      );
      if (!verified) {
        nextAuditLog.push({
          originalStatement: aiConflict.title,
          action: 'stripped',
          reason:
            'Merge Guardrail dropped AI conflict claim lacking a verbatim quote in the client reply.',
          clause_ids: [],
        });
        continue;
      }

      const alreadyFlagged = diffChanges.some(
        (d) =>
          d.status === 'conflict' &&
          (normalizeComparable(d.title) ===
            normalizeComparable(aiConflict.title) ||
            (aiConflict.kind === 'budget' && /budget/i.test(d.title)) ||
            (aiConflict.kind === 'timeline' && /timeline/i.test(d.title)))
      );
      if (alreadyFlagged) continue;

      diffChanges.push({
        id: `diff-${diffCounter++}`,
        status: 'conflict',
        title: aiConflict.title.trim() || 'Scope / Constraint Conflict',
        detail: aiConflict.detail.trim(),
        evidenceQuote: verified.quote,
        replyClauseIds: verified.clauseIds,
        previousValue: aiConflict.previousValue?.trim() || undefined,
        newValue: aiConflict.newValue?.trim() || undefined,
        priority: 'P1',
      });
    }
  }

  // --- STEP 2: Reconcile AI-Proposed Resolutions (with Partial-Promise & Deadline Guardrails) ---
  if (aiProposedMerge?.resolutions) {
    for (const aiRes of aiProposedMerge.resolutions) {
      const pillarKey = aiRes.targetPillarKey?.trim();
      if (!pillarKey) continue;

      const targetDecision = nextMissingDecisions.find(
        (m) => m.pillarKey === pillarKey && !m.isResolved
      );
      if (!targetDecision) continue;

      const verified = verifyVerbatimEvidenceQuote(
        aiRes.evidenceQuote,
        normalizedReply,
        replyClauses,
        aiRes.replyClauseIds
      );
      if (!verified) {
        nextAuditLog.push({
          originalStatement: `Resolve ${pillarKey}: ${aiRes.summary}`,
          action: 'stripped',
          reason:
            'Merge Guardrail rejected AI resolution without a verbatim quote from the Turn 2+ reply.',
          clause_ids: [],
        });
        continue;
      }

      // Guardrail A: Never let an asset-delivery promise ("Friday tak logo de dunga") resolve `deadline`
      if (
        pillarKey === 'deadline' &&
        isAssetDeliveryPromiseNotLaunchDate(verified.quote)
      ) {
        nextAuditLog.push({
          originalStatement: `Resolve deadline from "${verified.quote}"`,
          action: 'stripped',
          reason:
            'Merge Guardrail blocked asset-delivery promise from falsely resolving target launch deadline.',
          clause_ids: verified.clauseIds.map(replyToCombinedClauseId),
        });
        continue;
      }

      // Guardrail B: Downgrade Hinglish/English pending promises to `partial`
      let effectiveStatus: 'resolved' | 'partial' = aiRes.status;
      if (
        effectiveStatus === 'resolved' &&
        isPartialPromiseClause(verified.quote)
      ) {
        effectiveStatus = 'partial';
        nextAuditLog.push({
          originalStatement: `Resolve ${pillarKey}: "${verified.quote}"`,
          action: 'demoted_to_unclear',
          reason:
            'Merge Guardrail downgraded deferred/pending promise to partial so blocker stays tracked.',
          clause_ids: verified.clauseIds.map(replyToCombinedClauseId),
        });
      }

      // Guardrail C: For deadline, require a concrete date/duration anchor
      if (
        pillarKey === 'deadline' &&
        effectiveStatus === 'resolved' &&
        !extractDeadlineAnchor(verified.quote)
      ) {
        effectiveStatus = 'partial';
      }

      const resolvedVal =
        aiRes.resolvedValue?.trim() || verified.quote.slice(0, 120);

      if (effectiveStatus === 'resolved') {
        targetDecision.isResolved = true;
        targetDecision.value = resolvedVal;
        targetDecision.resolutionStatus = 'resolved';
        targetDecision.evidenceQuote = verified.quote;
        targetDecision.resolvedInTurn = turnNumber;
        resolvedPillarKeys.add(pillarKey);
      } else {
        targetDecision.isResolved = false;
        targetDecision.resolutionStatus = 'partial';
        targetDecision.evidenceQuote = verified.quote;
        partialPillarKeys.add(pillarKey);
      }

      resolvedPillarEvidence.set(pillarKey, {
        status: effectiveStatus,
        quote: verified.quote,
        replyClauseIds: verified.clauseIds,
      });

      diffChanges.push({
        id: `diff-${diffCounter++}`,
        status: effectiveStatus,
        title: targetDecision.label,
        detail:
          aiRes.summary?.trim() ||
          (effectiveStatus === 'resolved'
            ? 'Resolved via client reply.'
            : 'Partial promise received — still requires final handoff/confirmation.'),
        evidenceQuote: verified.quote,
        replyClauseIds: verified.clauseIds,
        previousValue: 'To be confirmed',
        newValue: resolvedVal,
        pillarKey,
        questionId: aiRes.targetQuestionId,
        priority: targetDecision.priority,
      });

      if (effectiveStatus === 'resolved') {
        nextRequirements.push({
          id: `req-t${turnNumber}-${reqCounter++}`,
          category: pillarKey === 'deadline' ? 'Timeline' : 'Constraint',
          pillarKey: activePillarMap.has(pillarKey) ? pillarKey : undefined,
          status: 'Confirmed',
          statement: `${targetDecision.label}: ${resolvedVal}`,
          clause_ids: verified.clauseIds.map(replyToCombinedClauseId),
          quotes: [verified.quote],
          assumption_audit_passed: true,
          addedInTurn: turnNumber,
        });
      }
    }
  }

  // --- STEP 3: Deterministic Pillar & Dependency Reconciliation (Covers Offline Mode + Anything AI Missed) ---
  for (const decision of nextMissingDecisions) {
    if (
      decision.isResolved ||
      resolvedPillarKeys.has(decision.pillarKey) ||
      partialPillarKeys.has(decision.pillarKey)
    ) {
      continue;
    }

    const pillarRule = activePillarMap.get(decision.pillarKey);
    const evaluation = evaluatePillarInReply(
      decision.pillarKey,
      pillarRule,
      replyClauses,
      normalizedReply
    );

    if (!evaluation) continue;

    if (evaluation.status === 'resolved') {
      decision.isResolved = true;
      decision.value = evaluation.resolvedValue;
      decision.resolutionStatus = 'resolved';
      decision.evidenceQuote = evaluation.evidenceQuote;
      decision.resolvedInTurn = turnNumber;
      resolvedPillarKeys.add(decision.pillarKey);

      nextRequirements.push({
        id: `req-t${turnNumber}-${reqCounter++}`,
        category: decision.pillarKey === 'deadline' ? 'Timeline' : 'Constraint',
        pillarKey: pillarRule ? decision.pillarKey : undefined,
        status: 'Confirmed',
        statement: `${decision.label}: ${evaluation.resolvedValue}`,
        clause_ids: evaluation.replyClauseIds.map(replyToCombinedClauseId),
        quotes: [evaluation.evidenceQuote],
        assumption_audit_passed: true,
        addedInTurn: turnNumber,
      });
    } else {
      decision.isResolved = false;
      decision.resolutionStatus = 'partial';
      decision.evidenceQuote = evaluation.evidenceQuote;
      partialPillarKeys.add(decision.pillarKey);
    }

    resolvedPillarEvidence.set(decision.pillarKey, {
      status: evaluation.status,
      quote: evaluation.evidenceQuote,
      replyClauseIds: evaluation.replyClauseIds,
    });

    diffChanges.push({
      id: `diff-${diffCounter++}`,
      status: evaluation.status,
      title: decision.label,
      detail: evaluation.detail,
      evidenceQuote: evaluation.evidenceQuote,
      replyClauseIds: evaluation.replyClauseIds,
      previousValue: 'To be confirmed',
      newValue: evaluation.resolvedValue,
      pillarKey: decision.pillarKey,
      priority: decision.priority,
    });
  }

  // --- STEP 4: Clear Turn 1 Vague-Urgency / Subjective-Design Risks If Now Concretely Resolved ---
  if (resolvedPillarKeys.has('deadline')) {
    const deadlineEv = resolvedPillarEvidence.get('deadline');
    for (const req of nextRequirements) {
      if (
        req.status === 'Unclear' &&
        req.addedInTurn !== turnNumber &&
        (req.category === 'Timeline' ||
          /unanchored\s+urgency|asap|quickly|jaldi|urgent/i.test(
            `${req.statement} ${req.risk_note ?? ''}`
          ))
      ) {
        req.status = 'Confirmed';
        req.risk_note = undefined;
        req.statement = deadlineEv
          ? `Target launch timeline confirmed (${deadlineEv.quote})`
          : req.statement;
      }
    }
  }

  if (resolvedPillarKeys.has('visual_references')) {
    const refEv = resolvedPillarEvidence.get('visual_references');
    for (const req of nextRequirements) {
      if (
        req.status === 'Unclear' &&
        req.addedInTurn !== turnNumber &&
        /subjective\s+visual|design\s+terms|modern|clean|sleek|aesthetic/i.test(
          `${req.statement} ${req.risk_note ?? ''}`
        )
      ) {
        req.status = 'Confirmed';
        req.risk_note = undefined;
        req.statement = refEv
          ? `Visual direction anchored to client references (${refEv.quote})`
          : req.statement;
      }
    }
  }

  // --- STEP 5: Reconcile Turn 1 Pending HITL Tentative Items ---
  const handledTriageIds = new Set<string>();

  if (aiProposedMerge?.triageResolutions) {
    for (const tr of aiProposedMerge.triageResolutions) {
      const targetReq = nextRequirements.find(
        (r) => r.id === tr.targetReqId && r.status === 'Needs_User_Call'
      );
      if (!targetReq) continue;

      const verified = verifyVerbatimEvidenceQuote(
        tr.evidenceQuote,
        normalizedReply,
        replyClauses,
        tr.replyClauseIds
      );
      if (!verified) continue;

      handledTriageIds.add(targetReq.id);
      if (tr.decision === 'confirmed') {
        targetReq.status = 'Confirmed';
        targetReq.triage_decision = 'confirmed';
        targetReq.risk_note = undefined;
      } else {
        targetReq.status = 'Confirmed';
        targetReq.triage_decision = 'confirmed';
        targetReq.risk_note = undefined;
        targetReq.statement = `Out of scope (deferred by client): ${targetReq.statement}`;
      }

      diffChanges.push({
        id: `diff-${diffCounter++}`,
        status: 'resolved',
        title: `Tentative Item ${tr.decision === 'confirmed' ? 'Included' : 'Deferred'}`,
        detail:
          tr.decision === 'confirmed'
            ? `Client confirmed including "${targetReq.statement}".`
            : 'Client agreed to defer this item out of Phase 1.',
        evidenceQuote: verified.quote,
        replyClauseIds: verified.clauseIds,
        priority: 'P1',
      });
    }
  }

  // Deterministic fallback check for pending HITL items explicitly confirmed or deferred in reply
  for (const req of nextRequirements) {
    if (req.status !== 'Needs_User_Call' || handledTriageIds.has(req.id)) {
      continue;
    }
    const keywords = req.statement
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(
        (w) =>
          w.length >= 4 &&
          !/^(?:maybe|possibly|ideally|would|could|should|need|want|have|with|that|this)$/.test(
            w
          )
      );
    if (keywords.length === 0) continue;

    for (const clause of replyClauses) {
      const text = getVerbatimClauseQuote(clause);
      const lower = text.toLowerCase();
      const matched = keywords.some((kw) => lower.includes(kw));
      if (!matched) continue;

      if (DEFERRAL_CUE_REGEX.test(text)) {
        req.status = 'Confirmed';
        req.triage_decision = 'confirmed';
        req.risk_note = undefined;
        req.statement = `Out of scope (deferred): ${req.statement}`;
        diffChanges.push({
          id: `diff-${diffCounter++}`,
          status: 'resolved',
          title: 'Tentative Request Deferred',
          detail: `Client agreed to defer "${req.statement}" out of Phase 1.`,
          evidenceQuote: text,
          replyClauseIds: [clause.id],
          priority: 'P1',
        });
        break;
      }

      if (AFFIRMATIVE_CONFIRM_CUE_REGEX.test(text)) {
        req.status = 'Confirmed';
        req.triage_decision = 'confirmed';
        req.risk_note = undefined;
        diffChanges.push({
          id: `diff-${diffCounter++}`,
          status: 'resolved',
          title: 'Tentative Request Confirmed',
          detail: `Client confirmed including "${req.statement}" in scope.`,
          evidenceQuote: text,
          replyClauseIds: [clause.id],
          priority: 'P1',
        });
        break;
      }
    }
  }

  // --- STEP 6: Unpriced Scope Creep Detection ---
  const priorRawText = previousAudit.rawInput;
  const detectedCreepKeys = new Set<string>();
  const detectedCreepQuotes = new Set<string>();

  const registerScopeCreep = (entry: {
    key?: string;
    label: string;
    detail: string;
    evidenceQuote: string;
    replyClauseIds: number[];
  }) => {
    if (budgetIncreased) return;
    if (entry.key && detectedCreepKeys.has(entry.key)) return;
    const normTitle = normalizeComparable(entry.label);
    if (
      diffChanges.some(
        (d) =>
          d.status === 'scope_creep' &&
          normalizeComparable(d.title).includes(normTitle)
      )
    ) {
      return;
    }

    if (entry.key) detectedCreepKeys.add(entry.key);
    detectedCreepQuotes.add(normalizeComparable(entry.evidenceQuote));

    const combinedIds = entry.replyClauseIds.map(replyToCombinedClauseId);
    const title = `Unpriced Scope Addition: ${entry.label}`;

    diffChanges.push({
      id: `diff-${diffCounter++}`,
      status: 'scope_creep',
      title,
      detail: entry.detail,
      evidenceQuote: entry.evidenceQuote,
      replyClauseIds: entry.replyClauseIds,
      newValue: entry.label,
      priority: 'P1',
    });

    nextRequirements.push({
      id: `req-t${turnNumber}-${reqCounter++}`,
      category: 'Feature',
      status: 'Unclear',
      statement: `${entry.label} (added in Turn ${turnNumber} without budget increase)`,
      clause_ids: combinedIds,
      quotes: [entry.evidenceQuote],
      risk_note: `Unpriced scope creep: "${entry.label}" was not in the original brief and no extra budget was offered. Confirm whether to quote as an add-on or defer to Phase 2.`,
      assumption_audit_passed: true,
      addedInTurn: turnNumber,
      isScopeCreep: true,
    });

    nextDeliverables.push({
      id: `deliv-t${turnNumber}-${nextDeliverables.length + 1}`,
      title: entry.label,
      status: 'To be confirmed',
      completed: false,
      clause_ids: combinedIds,
      note: 'Unpriced scope addition — confirm add-on pricing or Phase 2 deferral',
    });

    const alreadyHasCreepQuestion = nextQuestions.some(
      (q) =>
        q.resolutionStatus !== 'resolved' &&
        q.question
          .toLowerCase()
          .includes(entry.label.toLowerCase().split('/')[0].trim())
    );
    if (!alreadyHasCreepQuestion) {
      const cleanLabel = entry.label.split('/')[0].trim().toLowerCase();
      nextQuestions.unshift({
        id: `q-t${turnNumber}-${qCounter++}`,
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question: `Since the ${cleanLabel} wasn't in our initial scope, should I quote it as a paid add-on or keep it for Phase 2?`,
        sourceRef: entry.replyClauseIds.map((id) => `[R${id}]`).join(', '),
        resolutionStatus: 'scope_creep',
        evidenceQuote: entry.evidenceQuote,
      });
    }
  };

  // 6a. Deterministic catalog scan for unpriced net-new high-effort features
  if (!budgetIncreased) {
    for (const clause of replyClauses) {
      if (isPureWhatsAppMetadataLine(clause.text)) continue;
      const text = getVerbatimClauseQuote(clause);
      if (DEFERRAL_CUE_REGEX.test(text)) continue;

      for (const item of SCOPE_CREEP_CATALOG) {
        if (!item.pattern.test(text)) continue;
        if (item.priorPresencePattern.test(priorRawText)) continue;

        const budgetNote =
          prevBudgets.length > 0
            ? ` No budget increase was offered above ${prevBudgets[prevBudgets.length - 1].formatted}.`
            : ' No additional budget or timeline adjustment was mentioned.';

        registerScopeCreep({
          key: item.key,
          label: item.label,
          detail: `${item.reason}${budgetNote}`,
          evidenceQuote: text,
          replyClauseIds: [clause.id],
        });
      }
    }
  }

  // 6b. Ingest AI-proposed scope creep (strictly verbatim-verified + guarded against Turn 1 presence)
  if (aiProposedMerge?.scopeCreep && !budgetIncreased) {
    for (const aiCreep of aiProposedMerge.scopeCreep) {
      const verified = verifyVerbatimEvidenceQuote(
        aiCreep.evidenceQuote,
        normalizedReply,
        replyClauses,
        aiCreep.replyClauseIds
      );
      if (!verified) {
        nextAuditLog.push({
          originalStatement: `Scope creep: ${aiCreep.featureTitle}`,
          action: 'stripped',
          reason:
            'Merge Guardrail dropped AI scope-creep alert lacking a verbatim quote in the reply.',
          clause_ids: [],
        });
        continue;
      }

      if (DEFERRAL_CUE_REGEX.test(verified.quote)) continue;
      if (
        priorRawText
          .toLowerCase()
          .includes(aiCreep.featureTitle.trim().toLowerCase())
      ) {
        continue;
      }

      const alreadyCaughtQuote = detectedCreepQuotes.has(
        normalizeComparable(verified.quote)
      );
      if (alreadyCaughtQuote) continue;

      registerScopeCreep({
        label: aiCreep.featureTitle.trim(),
        detail: aiCreep.detail.trim(),
        evidenceQuote: verified.quote,
        replyClauseIds: verified.clauseIds,
      });
    }
  }

  // --- STEP 7: Ingest Grounded New Requirements From AI (Non-Creep Additions) ---
  if (aiProposedMerge?.newRequirements) {
    for (const newReq of aiProposedMerge.newRequirements) {
      const verified = verifyVerbatimEvidenceQuote(
        newReq.evidenceQuote,
        normalizedReply,
        replyClauses,
        newReq.replyClauseIds
      );
      if (!verified) continue;

      const normStmt = normalizeComparable(newReq.statement);
      const alreadyPresent = nextRequirements.some(
        (r) => normalizeComparable(r.statement) === normStmt
      );
      if (alreadyPresent) continue;

      const isCreepClause = detectedCreepQuotes.has(
        normalizeComparable(verified.quote)
      );
      if (isCreepClause && newReq.status === 'Confirmed') continue;

      nextRequirements.push({
        id: `req-t${turnNumber}-${reqCounter++}`,
        category: newReq.category,
        status: newReq.status,
        statement: newReq.statement.trim(),
        clause_ids: verified.clauseIds.map(replyToCombinedClauseId),
        quotes: [verified.quote],
        risk_note:
          newReq.status === 'Confirmed'
            ? undefined
            : newReq.riskNote?.trim() || undefined,
        assumption_audit_passed: true,
        addedInTurn: turnNumber,
      });
    }
  }

  // --- STEP 8: Reconcile Turn 1 Client Questions (Resolved vs. Partial vs. Still Open) ---
  const topicToPillarKey: Record<QuestionTopicKey, string> = {
    visual_references: 'visual_references',
    deadline: 'deadline',
    pages_scope: 'pages_scope',
    core_features: 'core_features',
    content_owner: 'content_owner',
    hosting_revisions: 'definition_of_done',
    auth_roles: 'auth_roles',
    payment_gateway: 'payment_gateway',
    shipping_rules: 'shipping_rules',
    catalog_inventory: 'catalog_inventory',
    data_ownership: 'data_ownership',
    booking_rules: 'booking_rules',
    confirmations_reminders: 'confirmations_reminders',
  };

  for (const q of nextQuestions) {
    if (
      q.resolutionStatus === 'resolved' ||
      q.resolutionStatus === 'scope_creep'
    ) {
      continue;
    }

    const directChange = diffChanges.find(
      (d) =>
        d.questionId === q.id &&
        (d.status === 'resolved' || d.status === 'partial')
    );
    if (directChange) {
      q.resolutionStatus = directChange.status;
      q.evidenceQuote = directChange.evidenceQuote;
      if (directChange.status === 'resolved') {
        q.resolvedInTurn = turnNumber;
      }
      continue;
    }

    const topic = classifyQuestionTopic(q.question, q.sourceRef);
    const matchedPillarKey = topic ? topicToPillarKey[topic] : undefined;

    let resolvedByKey: string | undefined;
    let partialByKey: string | undefined;

    if (matchedPillarKey) {
      if (resolvedPillarKeys.has(matchedPillarKey)) {
        resolvedByKey = matchedPillarKey;
      } else if (partialPillarKeys.has(matchedPillarKey)) {
        partialByKey = matchedPillarKey;
      }
    }

    if (!resolvedByKey && !partialByKey) {
      for (const pk of Array.from(resolvedPillarKeys)) {
        if (
          doesQuestionCoverPillar(q.question, pk, q.sourceRef) ||
          (pk.includes('payment') &&
            doesQuestionCoverPillar(
              q.question,
              'payment_gateway',
              q.sourceRef
            )) ||
          (pk.includes('domain') &&
            doesQuestionCoverPillar(
              q.question,
              'definition_of_done',
              q.sourceRef
            ))
        ) {
          resolvedByKey = pk;
          break;
        }
      }
    }

    if (!resolvedByKey && !partialByKey) {
      for (const pk of Array.from(partialPillarKeys)) {
        if (
          doesQuestionCoverPillar(q.question, pk, q.sourceRef) ||
          (pk.includes('payment') &&
            doesQuestionCoverPillar(
              q.question,
              'payment_gateway',
              q.sourceRef
            )) ||
          (pk.includes('domain') &&
            doesQuestionCoverPillar(
              q.question,
              'definition_of_done',
              q.sourceRef
            ))
        ) {
          partialByKey = pk;
          break;
        }
      }
    }

    if (resolvedByKey) {
      const ev = resolvedPillarEvidence.get(resolvedByKey);
      q.resolutionStatus = 'resolved';
      q.evidenceQuote = ev?.quote;
      q.resolvedInTurn = turnNumber;
      const linkedDiff = diffChanges.find(
        (d) => d.pillarKey === resolvedByKey && !d.questionId
      );
      if (linkedDiff) linkedDiff.questionId = q.id;
    } else if (partialByKey) {
      const ev = resolvedPillarEvidence.get(partialByKey);
      q.resolutionStatus = 'partial';
      q.evidenceQuote = ev?.quote;
      const linkedDiff = diffChanges.find(
        (d) => d.pillarKey === partialByKey && !d.questionId
      );
      if (linkedDiff) linkedDiff.questionId = q.id;
    } else {
      q.resolutionStatus = 'still_open';
    }
  }

  // --- STEP 9: Record Unanswered Blockers as `still_open` in DiffSummary ---
  for (const decision of nextMissingDecisions) {
    if (decision.isResolved) continue;
    if (partialPillarKeys.has(decision.pillarKey)) continue;

    decision.resolutionStatus = 'still_open';
    const linkedQ = nextQuestions.find(
      (q) =>
        q.resolutionStatus !== 'resolved' &&
        doesQuestionCoverPillar(q.question, decision.pillarKey, q.sourceRef)
    );

    diffChanges.push({
      id: `diff-${diffCounter++}`,
      status: 'still_open',
      title: decision.label,
      detail: `Not answered in Turn ${turnNumber} reply — still blocking a firm quote.`,
      pillarKey: decision.pillarKey,
      questionId: linkedQ?.id,
      priority: decision.priority,
    });
  }

  const finalDeliverables = deduplicateDeliverables(
    nextDeliverables,
    nextRequirements
  );

  const newClarity = calculateClarityScore(
    nextRequirements,
    nextMissingDecisions,
    previousAudit.presetId,
    activePillars
  );

  const previousScore = previousAudit.clarity.score;
  const newScore = newClarity.score;
  const scoreDelta = newScore - previousScore;

  diffChanges.sort((a, b) => {
    const statusDiff = DIFF_STATUS_RANK[a.status] - DIFF_STATUS_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;
    const pA = PRIORITY_RANK[a.priority ?? 'P2'];
    const pB = PRIORITY_RANK[b.priority ?? 'P2'];
    return pA - pB;
  });

  const diffSummary: MergeDiffSummary = {
    turnNumber,
    previousScore,
    newScore,
    scoreDelta,
    resolvedCount: diffChanges.filter((c) => c.status === 'resolved').length,
    partialCount: diffChanges.filter((c) => c.status === 'partial').length,
    stillOpenCount: diffChanges.filter((c) => c.status === 'still_open').length,
    conflictCount: diffChanges.filter((c) => c.status === 'conflict').length,
    scopeCreepCount: diffChanges.filter((c) => c.status === 'scope_creep')
      .length,
    changes: diffChanges,
  };

  const mergedHinglishSignals = {
    hasHinglish:
      Boolean(previousAudit.hinglishSignals?.hasHinglish) ||
      replyHinglish.hasHinglish,
    hadWhatsAppNoise:
      Boolean(previousAudit.hinglishSignals?.hadWhatsAppNoise) ||
      replyHinglish.hadWhatsAppNoise,
    cleanedText: [
      previousAudit.hinglishSignals?.cleanedText ?? previousAudit.rawInput,
      replyHinglish.cleanedText,
    ]
      .filter(Boolean)
      .join('\n'),
    budgets: [
      ...(previousAudit.hinglishSignals?.budgets ?? []),
      ...replyHinglish.budgets.map((b) => ({
        ...b,
        clauseId: b.clauseId ? replyToCombinedClauseId(b.clauseId) : undefined,
      })),
    ],
    pendingCues: [
      ...(previousAudit.hinglishSignals?.pendingCues ?? []),
      ...replyHinglish.pendingCues.map((p) => ({
        ...p,
        clauseId: replyToCombinedClauseId(p.clauseId),
      })),
    ],
    extraVagueHits: mergeVagueHits(
      previousAudit.hinglishSignals?.extraVagueHits ?? [],
      replyHinglish.extraVagueHits.map((h) => ({
        ...h,
        clauseId: replyToCombinedClauseId(h.clauseId),
        startOffset: h.startOffset + offsetShift,
        endOffset: h.endOffset + offsetShift,
      }))
    ),
  };

  const orderedQuestions = [...nextQuestions].sort((a, b) => {
    const aResolved = a.resolutionStatus === 'resolved' ? 1 : 0;
    const bResolved = b.resolutionStatus === 'resolved' ? 1 : 0;
    if (aResolved !== bResolved) return aResolved - bResolved;
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  });

  const nowIso = new Date().toISOString();

  const mergedResult: BriefAnalysisResult = {
    rawInput: combinedRawInput,
    presetId: previousAudit.presetId,
    activePillars,
    hinglishSignals: mergedHinglishSignals,
    clauses: combinedClauses,
    vagueHits: combinedVagueHits,
    requirements: nextRequirements,
    missingDecisions: nextMissingDecisions,
    deliverables: finalDeliverables,
    questions: orderedQuestions,
    auditLog: nextAuditLog,
    clarity: newClarity,
    meta: {
      ...previousAudit.meta,
      analyzedAt: nowIso,
    },
    turnNumber,
    clientReply: normalizedReply,
    replyClauses,
    diffSummary,
  };

  const turn: AuditTurn = {
    turnNumber,
    rawInput: normalizedReply,
    result: mergedResult,
    diff: diffSummary,
    createdAt: nowIso,
  };

  return { mergedResult, diffSummary, turn };
}