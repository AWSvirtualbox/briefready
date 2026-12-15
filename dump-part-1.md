## src/lib/diffEngine.ts
```ts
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
```

## src/lib/exporter.ts
```ts
import { getPresetById } from '@/lib/presets';
import { partitionConfirmedRequirements } from '@/lib/scopeSignals';
import type {
  BriefAnalysisResult,
  ClientQuestion,
  ExtractedRequirement,
  PresetId,
  QuestionPriority,
} from '@/lib/types';

const BRIEF_QUESTION_HEADINGS: Record<QuestionPriority, string> = {
  P1: 'Must confirm before quoting',
  P2: 'Setup & Content',
  P3: 'Design References',
};

const CLIENT_OUTREACH_HEADINGS: Record<QuestionPriority, string> = {
  P1: 'Before we quote:',
  P2: 'Setup & Content:',
  P3: 'Design References:',
};

const PRIORITY_SEQUENCE: readonly QuestionPriority[] = ['P1', 'P2', 'P3'];

function formatClauseRefs(clauseIds: number[]): string {
  if (!clauseIds || clauseIds.length === 0) return '';
  return clauseIds.map((id) => `[C${id}]`).join(', ');
}

function groupQuestionsByPriority(questions: ClientQuestion[]) {
  return {
    P1: questions.filter((q) => q.priority === 'P1'),
    P2: questions.filter((q) => q.priority === 'P2'),
    P3: questions.filter((q) => q.priority === 'P3'),
  };
}

/**
 * Deterministically strips internal developer/audit tags ([C#], P1/P2/P3
 * priority labels, "Missing: ..." prefixes, and raw snake_case pillar slugs)
 * from client-facing outreach messages without altering question meaning.
 */
export function sanitizeClientQuestionText(rawText: string): string {
  let text = rawText.trim();
  if (!text) return '';

  // 1. Strip parenthesized/bracketed clause citations like (Source: [C3]), ([C1], [C2]), [C3]
  text = text.replace(
    /\(\s*(?:(?:source|ref|clause)\s*:\s*)?\[C\d+(?:\s*,\s*C?\d+)*\](?:\s*,\s*\[C\d+\])*\s*\)/gi,
    ' '
  );
  text = text.replace(/\[C\d+(?:\s*,\s*C?\d+)*\]/gi, ' ');

  // 2. Strip parenthesized or bracketed "Missing: ..." audit references
  text = text.replace(/\(\s*Missing\s*:[^)]*\)/gi, ' ');
  text = text.replace(/\[\s*Missing\s*:[^\]]*\]/gi, ' ');

  // 3. Strip leading, trailing, or slug-based "Missing: ..." tags
  text = text.replace(/^Missing\s*:\s*[^—–:|.;?\n-]{1,80}\s*[—–:|-]\s*/i, '');
  text = text.replace(
    /(?:\s*[—–|,-]\s*|([.?!])\s+)Missing\s*:\s*[^?!\n]{1,80}$/i,
    '$1'
  );
  text = text.replace(
    /\bMissing\s*:\s*[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gi,
    ' '
  );
  text = text.replace(/\bMissing\s*:\s*/g, ' ');

  // 4. Strip internal priority labels (P1 Blocker, P2 Important, P3, [P1], (P2), etc.)
  text = text.replace(
    /[\[(]\s*P[123](?:\s*[—–:-]?\s*(?:Blockers?|Important|Polish|Critical|Priority))?\s*[\])]/gi,
    ' '
  );
  text = text.replace(
    /\bP[123]\s*(?:[—–:-]\s*)?(?:Blockers?|Important|Polish|Critical|Priority)\b\s*[:—–-]?/gi,
    ' '
  );
  text = text.replace(/\bP[123]\b\s*[:—–-]?/g, ' ');

  // 5. Strip parenthesized, bracketed, leading, or trailing raw snake_case pillar slugs
  text = text.replace(
    /[\[(]\s*(?:pillar\s*:\s*)?[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*[\])]/gi,
    ' '
  );
  text = text.replace(
    /(?:^|\s*[—–|]\s*)[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*[:—–-]\s*/g,
    ' '
  );
  text = text.replace(
    /(?:\s*[—–|-]\s*|([.?!])\s+)[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*$/g,
    '$1'
  );

  // 6. Convert any remaining standalone inline snake_case slug into plain words
  // while leaving URL paths and email addresses intact
  text = text.replace(
    /(^|[\s"'(\[])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?=[\s"'.,;:!?)\]]|$)/g,
    (_match, prefix: string, slug: string) =>
      `${prefix}${slug.replace(/_/g, ' ')}`
  );

  // 7. Clean up empty wrappers, orphaned separators, and extra whitespace
  text = text.replace(/\(\s*[,;:\-—–]*\s*\)/g, ' ');
  text = text.replace(/\[\s*[,;:\-—–]*\s*\]/g, ' ');
  text = text.replace(/\s{2,}/g, ' ').trim();
  text = text.replace(/^[\s,;—–:-]+/, '').trim();
  text = text.replace(/\s+([?,.;:!])/g, '$1');
  text = text.replace(/\s*[—–:-]+$/, '').trim();

  if (text.length > 0) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  return text;
}

/**
 * Formats confirmed scope items (and explicit out-of-scope boundaries if present)
 * into a clean, proposal-ready list for one-click copying.
 */
export function formatConfirmedScopeAsList(
  requirements: ExtractedRequirement[]
): string {
  const confirmedAll = requirements.filter((r) => r.status === 'Confirmed');
  const { included, exclusions } = partitionConfirmedRequirements(confirmedAll);

  if (included.length === 0 && exclusions.length === 0) {
    return 'No confirmed scope items yet.';
  }

  const lines: string[] = [];

  if (included.length > 0) {
    lines.push('Confirmed Scope:');
    included.forEach((req) => {
      lines.push(`- ${req.statement}`);
    });
  }

  if (exclusions.length > 0) {
    if (lines.length > 0) lines.push('');
    lines.push('Out of Scope:');
    exclusions.forEach((req) => {
      lines.push(`- ${req.statement}`);
    });
  }

  return lines.join('\n');
}

/**
 * Generates a clean, evidence-anchored Markdown project brief with
 * continuous global question numbering.
 */
export function formatBriefAsMarkdown(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const titleSuffix = result.presetId !== 'general' ? ` — ${preset.name}` : '';
  const confirmedAll = result.requirements.filter(
    (r) => r.status === 'Confirmed'
  );
  const { included: confirmed, exclusions } =
    partitionConfirmedRequirements(confirmedAll);
  const unclear = result.requirements.filter((r) => r.status === 'Unclear');
  const pendingTriage = result.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );
  const groupedQuestions = groupQuestionsByPriority(result.questions);

  const lines: string[] = [];

  lines.push(`# Project Scope Brief${titleSuffix}`);
  lines.push('');
  lines.push(
    `- **Clarity Score:** ${result.clarity.score}/100 (${result.clarity.riskLevel})`
  );
  lines.push(
    `- **Core Details Covered:** ${result.clarity.confirmedPillars}/${result.clarity.totalPillars}`
  );
  lines.push(
    `- **Reviewed:** ${new Date(result.meta.analyzedAt).toLocaleString()}`
  );
  lines.push('');

  lines.push('## Confirmed Scope');
  if (confirmed.length === 0) {
    lines.push('_None explicitly confirmed yet._');
  } else {
    for (const req of confirmed) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `- **${req.category}:** ${req.statement}${refs ? ` _(${refs})_` : ''}`
      );
    }
  }
  lines.push('');

  if (exclusions.length > 0) {
    lines.push('## Out of Scope / Exclusions');
    for (const req of exclusions) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(`- ${req.statement}${refs ? ` _(${refs})_` : ''}`);
    }
    lines.push('');
  }

  lines.push('## Unclear Requests & Scope Risks');
  if (unclear.length === 0) {
    lines.push('_No unclear or subjective terms flagged._');
  } else {
    for (const req of unclear) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(`- ${req.statement}${refs ? ` _(${refs})_` : ''}`);
      if (req.risk_note) {
        lines.push(`  - _Risk:_ ${req.risk_note}`);
      }
    }
  }
  lines.push('');

  if (pendingTriage.length > 0) {
    lines.push('## Needs Your Call');
    for (const req of pendingTriage) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(`- ${req.statement}${refs ? ` _(${refs})_` : ''}`);
      if (req.risk_note) {
        lines.push(`  - _Note:_ ${req.risk_note}`);
      }
    }
    lines.push('');
  }

  lines.push('## Missing Details');
  if (result.missingDecisions.length === 0) {
    lines.push('_All core project details are covered._');
  } else {
    for (const item of result.missingDecisions) {
      const statusLabel = item.isResolved ? 'Resolved' : 'To be confirmed';
      lines.push(`- **${item.label}:** ${item.value} _(${statusLabel})_`);
    }
  }
  lines.push('');

  lines.push('## Open Client Questions');
  if (result.questions.length === 0) {
    lines.push('_No open client questions._');
    lines.push('');
  } else {
    let questionNumber = 1;
    PRIORITY_SEQUENCE.forEach((priority) => {
      const bucket = groupedQuestions[priority];
      if (bucket.length === 0) return;
      lines.push(`### ${BRIEF_QUESTION_HEADINGS[priority]}`);
      bucket.forEach((q) => {
        lines.push(
          `${questionNumber++}. ${sanitizeClientQuestionText(q.question)}`
        );
      });
      lines.push('');
    });
  }

  lines.push('---');
  lines.push('### Original Client Message');
  lines.push(
    result.rawInput.trim() ||
      '_Original client message transcript omitted in shared snapshot._'
  );
  lines.push('');
  lines.push('_Prepared with BriefReady._');

  return lines.join('\n');
}

/**
 * Generates a clean plain-text project brief suitable for email, Notion, or Docs,
 * with continuous global question numbering.
 */
export function formatBriefAsPlainText(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const titleSuffix =
    result.presetId !== 'general' ? ` — ${preset.name.toUpperCase()}` : '';
  const confirmedAll = result.requirements.filter(
    (r) => r.status === 'Confirmed'
  );
  const { included: confirmed, exclusions } =
    partitionConfirmedRequirements(confirmedAll);
  const unclear = result.requirements.filter((r) => r.status === 'Unclear');
  const pendingTriage = result.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );
  const groupedQuestions = groupQuestionsByPriority(result.questions);

  const lines: string[] = [];

  lines.push(`PROJECT SCOPE BRIEF${titleSuffix}`);
  lines.push('='.repeat(48));
  lines.push(
    `Clarity Score: ${result.clarity.score}/100 (${result.clarity.riskLevel})`
  );
  lines.push(
    `Core Details Covered: ${result.clarity.confirmedPillars}/${result.clarity.totalPillars}`
  );
  lines.push('');

  lines.push('CONFIRMED SCOPE');
  lines.push('-'.repeat(20));
  if (confirmed.length === 0) {
    lines.push('None explicitly confirmed yet.');
  } else {
    confirmed.forEach((req, idx) => {
      lines.push(`${idx + 1}. [${req.category}] ${req.statement}`);
    });
  }
  lines.push('');

  if (exclusions.length > 0) {
    lines.push('OUT OF SCOPE / EXCLUSIONS');
    lines.push('-'.repeat(25));
    exclusions.forEach((req, idx) => {
      lines.push(`${idx + 1}. ${req.statement}`);
    });
    lines.push('');
  }

  lines.push('UNCLEAR REQUESTS & RISKS');
  lines.push('-'.repeat(24));
  if (unclear.length === 0) {
    lines.push('No unclear terms flagged.');
  } else {
    unclear.forEach((req, idx) => {
      lines.push(`${idx + 1}. ${req.statement}`);
      if (req.risk_note) {
        lines.push(`   Risk: ${req.risk_note}`);
      }
    });
  }
  lines.push('');

  if (pendingTriage.length > 0) {
    lines.push('NEEDS YOUR CALL');
    lines.push('-'.repeat(16));
    pendingTriage.forEach((req, idx) => {
      lines.push(`${idx + 1}. ${req.statement}`);
    });
    lines.push('');
  }

  lines.push('MISSING DETAILS');
  lines.push('-'.repeat(16));
  if (result.missingDecisions.length === 0) {
    lines.push('All core project details covered.');
  } else {
    result.missingDecisions.forEach((item) => {
      const badge = item.isResolved ? 'Resolved' : 'To be confirmed';
      lines.push(`- ${item.label}: ${item.value} (${badge})`);
    });
  }
  lines.push('');

  lines.push('CLIENT QUESTIONS');
  lines.push('-'.repeat(18));
  if (result.questions.length === 0) {
    lines.push('No open questions.');
    lines.push('');
  } else {
    let questionNumber = 1;
    PRIORITY_SEQUENCE.forEach((priority) => {
      const bucket = groupedQuestions[priority];
      if (bucket.length === 0) return;
      lines.push(`${BRIEF_QUESTION_HEADINGS[priority]}:`);
      bucket.forEach((q) => {
        lines.push(
          `  ${questionNumber++}. ${sanitizeClientQuestionText(q.question)}`
        );
      });
      lines.push('');
    });
  }

  lines.push('ORIGINAL CLIENT MESSAGE');
  lines.push('-'.repeat(23));
  lines.push(
    result.rawInput.trim() ||
      '(Original client message transcript omitted in shared snapshot.)'
  );

  return lines.join('\n');
}

/**
 * Generates a casual, jargon-free WhatsApp reply message.
 * Uses continuous global numbering and omits section headers when only one priority group is active.
 */
export function formatQuestionsForWhatsApp(
  questions: ClientQuestion[],
  presetId: PresetId = 'general'
): string {
  const preset = getPresetById(presetId);
  const projectLabel =
    presetId !== 'general' ? ` for the ${preset.shortLabel.toLowerCase()}` : '';
  const sanitizedQuestions = questions
    .map((q) => ({
      ...q,
      question: sanitizeClientQuestionText(q.question),
    }))
    .filter((q) => q.question.length > 0);

  if (sanitizedQuestions.length === 0) {
    return `Thanks for sharing the details${projectLabel}! Everything looks clear so far — ready to proceed once you give the final go-ahead.`;
  }

  const grouped = groupQuestionsByPriority(sanitizedQuestions);
  const activePriorities = PRIORITY_SEQUENCE.filter(
    (priority) => grouped[priority].length > 0
  );
  const showSectionHeaders = activePriorities.length >= 2;

  const lines: string[] = [];

  lines.push(
    'Thanks for sharing the details! Before I lock in an accurate quote and timeline, could you quickly confirm a few points?'
  );
  lines.push('');

  let questionNumber = 1;
  activePriorities.forEach((priority) => {
    const bucket = grouped[priority];
    if (showSectionHeaders) {
      lines.push(`*${CLIENT_OUTREACH_HEADINGS[priority]}*`);
    }
    bucket.forEach((q) => {
      lines.push(`${questionNumber++}. ${q.question}`);
    });
    lines.push('');
  });

  lines.push(
    'Feel free to reply inline with numbers (or send a quick voice note). Once confirmed, I will share the exact scope and schedule!'
  );

  return lines.join('\n');
}

/**
 * Generates a polished, jargon-free formal client email with Subject line.
 * Uses continuous global numbering and omits section headers when only one priority group is active.
 */
export function formatQuestionsForEmail(
  questions: ClientQuestion[],
  presetId: PresetId = 'general'
): string {
  const preset = getPresetById(presetId);
  const subjectSuffix = presetId !== 'general' ? ` — ${preset.name}` : '';
  const projectPhrase =
    presetId !== 'general' ? ` for the ${preset.name.toLowerCase()}` : '';
  const sanitizedQuestions = questions
    .map((q) => ({
      ...q,
      question: sanitizeClientQuestionText(q.question),
    }))
    .filter((q) => q.question.length > 0);

  const lines: string[] = [];

  lines.push(
    `Subject: Quick clarifications before finalizing scope${subjectSuffix}`
  );
  lines.push('');
  lines.push('Hi,');
  lines.push('');

  if (sanitizedQuestions.length === 0) {
    lines.push(
      `Thank you for sharing the details${projectPhrase}. Everything looks clear on my end, and I am ready to confirm the final scope and schedule.`
    );
    lines.push('');
    lines.push('Best regards,');
    return lines.join('\n');
  }

  lines.push(
    `Thank you for sharing your requirements${projectPhrase}. Before I lock in an accurate quote, scope, and timeline, could you please clarify the following points?`
  );
  lines.push('');

  const grouped = groupQuestionsByPriority(sanitizedQuestions);
  const activePriorities = PRIORITY_SEQUENCE.filter(
    (priority) => grouped[priority].length > 0
  );
  const showSectionHeaders = activePriorities.length >= 2;

  let questionNumber = 1;
  activePriorities.forEach((priority) => {
    const bucket = grouped[priority];
    if (showSectionHeaders) {
      lines.push(CLIENT_OUTREACH_HEADINGS[priority]);
    }
    bucket.forEach((q) => {
      const indent = showSectionHeaders ? '  ' : '';
      lines.push(`${indent}${questionNumber++}. ${q.question}`);
    });
    lines.push('');
  });

  lines.push(
    'Once you confirm these details, I will share the finalized scope and timeline.'
  );
  lines.push('');
  lines.push('Best regards,');

  return lines.join('\n');
}

/**
 * Safe cross-browser clipboard write helper.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
```

## src/lib/fallback.ts
```ts
import { computeTurnMerge } from './diffEngine';
import {
  applyGuardrails,
  RawDeliverableInput,
  RawQuestionInput,
  RawRequirementInput,
} from './guardrail';
import {
  analyzeHinglishBrief,
  isPureWhatsAppMetadataLine,
  mergeVagueHits,
  stripWhatsAppLinePrefix,
} from './hinglish';
import { resolveActivePillars } from './presets';
import { normalizeInput, scanVagueTerms, tokenizeClauses } from './tokenizer';
import {
  AdversarialAuditAction,
  BriefAnalysisResult,
  PresetId,
  PresetPillarRule,
  RequirementCategory,
} from './types';

const DELIVERABLE_CUES =
  /\b(website|site|web app|app|store|shop|portal|dashboard|landing page|menu page|contact form|trial form|checkout|cart|blog|admin panel|pdf|pdfs|login|log in|attendance|catalog|categories|mobile|responsive|online order|orders|payment|razorpay|stripe|upi|cod|instagram|whatsapp|email|booking|slot|slots|appointment|appointments|confirmation|confirmations|receipt|calendar|timings|schedule|profiles?|pricing|gallery|testimonials?|marathi|hindi|english|bilingual|toggle|language)\b/i;

const CONSTRAINT_CUES =
  /\b(mobile|phone|phones|responsive|fast|accessible|wcag|browser|ios|android|offline|budget|under \$|under ₹|₹\s*\d|rs\.?\s*\d|inr\s*\d|\d+\s*k\s*[-–]\s*\d+\s*k|pune|india|marathi|bilingual)\b/i;

const TIMELINE_CUES =
  /\b(\d{1,2}[/-]\d{1,2}|\d+\s*(?:days|weeks|months)|january|february|march|april|may|june|july|august|september|october|november|december|deadline|launch on|by next|go live|before the next)\b/i;

function inferCategory(text: string): RequirementCategory {
  if (
    CONSTRAINT_CUES.test(text) &&
    !/\b(page|form|panel|store|app|website|booking|slot|confirmation|toggle)\b/i.test(
      text
    )
  ) {
    return 'Constraint';
  }
  if (TIMELINE_CUES.test(text) && !DELIVERABLE_CUES.test(text)) {
    return 'Timeline';
  }
  if (
    /\b(form|login|log in|track|browse|pick sizes|buy|checkout|reminders|sync|filter|search|booking|slot|slots|appointment|razorpay|upi|confirmation|toggle|pdf)\b/i.test(
      text
    )
  ) {
    return 'Feature';
  }
  return 'Deliverable';
}

function inferPillarKey(
  text: string,
  activePillars: PresetPillarRule[]
): string | undefined {
  const lower = text.toLowerCase();
  for (const pillar of activePillars) {
    for (const kw of pillar.detectionKeywords) {
      if (lower.includes(kw.toLowerCase())) {
        return pillar.key;
      }
    }
  }
  return undefined;
}

/**
 * Extracts a concise, natural subject phrase from a tentative clause so
 * client questions stay under ~18 words without quoting messy raw chat verbatim.
 */
function buildTentativeScopeQuestion(clauseText: string): string {
  const cleaned = clauseText
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(
      /^(?:and\s+|also\s+|plus\s+)?(?:ideally|maybe|possibly|perhaps|probably|might|optionally|optional|would\s+be\s+great\s+if|shayad|agar\s+possible\s+ho)\s+/i,
      ''
    )
    .replace(
      /^(?:we\s+)?(?:should\s+also\s+have|might\s+want(?:\s+to\s+add)?|could\s+also\s+(?:add|have|include)|want\s+to\s+(?:add|include)|need\s+to\s+(?:add|include)|need|add|include|have)\s+/i,
      ''
    )
    .replace(
      /\s+(?:asap|if\s+possible|if\s+time\s+permits|if\s+time\s+allows|if\s+not\s+too\s+hard|if\s+budget\s+allows|if\s+it\s+works\s+well|if\s+users\s+like\s+it|if\s+we\s+expand|depending\s+on\s+cost|later\s+on|later|baad\s+m(?:ein|e))\b.*$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(/\s+/).filter(Boolean);
  const subject =
    words.length > 0 && words.length <= 8
      ? cleaned.charAt(0).toLowerCase() + cleaned.slice(1)
      : words.slice(0, 7).join(' ').toLowerCase();

  if (!subject) {
    return 'Do you want to include this optional request now, or save it for later?';
  }

  return `Do you want to include ${subject} now, or save it for later?`;
}

/**
 * Deterministic Offline Fallback & Local Mock Analyzer.
 * Runs in < 5ms with zero LLM calls, sharing the exact same Guardrail,
 * Active Pillar Auditor, Hinglish Pre-Scanner, and Clarity Score engine as live Gemini mode.
 */
export function runOfflineFallback(
  rawInput: string,
  presetId: PresetId,
  options?: {
    mode?: 'offline_fallback' | 'mock';
    warning?: string;
    startedAt?: number;
    customPillars?: PresetPillarRule[];
  }
): BriefAnalysisResult {
  const startedAt = options?.startedAt ?? Date.now();
  const normalized = normalizeInput(rawInput);
  const clauses = tokenizeClauses(normalized);
  const hinglishSignals = analyzeHinglishBrief(clauses);
  const vagueHits = mergeVagueHits(
    scanVagueTerms(clauses),
    hinglishSignals.extraVagueHits
  );
  const activePillars = resolveActivePillars(presetId, options?.customPillars);

  const conditionalClauseIds = new Set(
    vagueHits.filter((h) => h.category === 'conditional').map((h) => h.clauseId)
  );
  const pendingClauseIds = new Set(
    hinglishSignals.pendingCues.map((c) => c.clauseId)
  );

  const rawRequirements: RawRequirementInput[] = [];
  const rawDeliverables: RawDeliverableInput[] = [];
  const rawQuestions: RawQuestionInput[] = [];
  const auditLog: AdversarialAuditAction[] = [];

  for (const clause of clauses) {
    if (isPureWhatsAppMetadataLine(clause.text)) {
      continue;
    }

    const { cleaned } = stripWhatsAppLinePrefix(clause.text);
    const statementText = cleaned.trim() || clause.text;
    const isConditional = conditionalClauseIds.has(clause.id);
    const isPendingAssetOrDepClause = pendingClauseIds.has(clause.id);
    const hasDeliverableOrScopeCue =
      DELIVERABLE_CUES.test(statementText) ||
      CONSTRAINT_CUES.test(statementText);

    if (isConditional) {
      const condTerms = vagueHits
        .filter((h) => h.clauseId === clause.id && h.category === 'conditional')
        .map((h) => `"${h.term}"`);

      rawRequirements.push({
        category: inferCategory(statementText),
        status: 'Needs_User_Call',
        statement: statementText,
        clause_ids: [clause.id],
        risk_note: `Tentative wording (${condTerms.join(', ')}) — decide whether to include this now or ask the client first.`,
        assumption_audit_passed: true,
      });

      rawQuestions.push({
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question: buildTentativeScopeQuestion(statementText),
        sourceRef: `[C${clause.id}]`,
      });
      continue;
    }

    // Pending asset/KYC/domain/TBD clauses belong in Missing Decisions / Dependencies, not Confirmed Deliverables
    if (
      isPendingAssetOrDepClause &&
      !/\b(?:website|booking|slot|appointment|confirmation|toggle)\b/i.test(
        statementText
      )
    ) {
      continue;
    }

    if (hasDeliverableOrScopeCue) {
      const pillarKey = inferPillarKey(statementText, activePillars);
      const category = inferCategory(statementText);

      rawRequirements.push({
        category,
        pillarKey,
        status: 'Confirmed',
        statement: statementText,
        clause_ids: [clause.id],
        assumption_audit_passed: true,
      });

      rawDeliverables.push({
        title: statementText,
        status: 'Confirmed',
        clause_ids: [clause.id],
      });

      auditLog.push({
        originalStatement: statementText,
        action: 'kept',
        reason:
          'Directly grounded in unmodified source clause (deterministic offline check).',
        clause_ids: [clause.id],
      });
    }
  }

  // Ensure parsed INR project budgets are explicitly captured even if phrased minimally (e.g. "Budget 15k-18k")
  for (const budget of hinglishSignals.budgets) {
    if (budget.kind !== 'project_budget' || !budget.clauseId) continue;
    const alreadyCovered = rawRequirements.some(
      (r) => r.clause_ids.includes(budget.clauseId!) && r.status === 'Confirmed'
    );
    if (!alreadyCovered) {
      rawRequirements.push({
        category: 'Constraint',
        status: 'Confirmed',
        statement: `Stated project budget: ${budget.formatted}`,
        clause_ids: [budget.clauseId],
        assumption_audit_passed: true,
      });
    }
  }

  // Generate crisp design reference question if subjective visual buzzwords were caught
  const designHits = vagueHits.filter((h) => h.category === 'subjective_design');
  if (designHits.length > 0) {
    const terms = Array.from(new Set(designHits.map((h) => `'${h.term}'`))).slice(
      0,
      2
    );
    const refs = Array.from(
      new Set(designHits.map((h) => `[C${h.clauseId}]`))
    ).join(', ');
    rawQuestions.push({
      priority: 'P3',
      categoryLabel: 'Design & Polish',
      question: `Can you share 1–2 websites that match the ${terms.join(' / ')} look you have in mind?`,
      sourceRef: refs,
    });
  }

  // Generate crisp deadline question if vague urgency terms were caught
  const urgencyHits = vagueHits.filter((h) => h.category === 'vague_urgency');
  if (urgencyHits.length > 0) {
    const terms = Array.from(
      new Set(urgencyHits.map((h) => `'${h.term}'`))
    ).slice(0, 2);
    const refs = Array.from(
      new Set(urgencyHits.map((h) => `[C${h.clauseId}]`))
    ).join(', ');
    rawQuestions.push({
      priority: 'P1',
      categoryLabel: 'Scope & Deadline',
      question: `You mentioned ${terms.join(' / ')} — what exact launch date are you aiming for?`,
      sourceRef: refs,
    });
  }

  // Pass through the exact same deterministic guardrail used by Live AI mode
  const guarded = applyGuardrails({
    presetId,
    customPillars: activePillars,
    hinglishSignals,
    clauses,
    vagueHits,
    rawRequirements,
    rawDeliverables,
    rawQuestions,
    auditLog,
  });

  const mode = options?.mode ?? 'offline_fallback';

  return {
    rawInput: normalized,
    presetId,
    activePillars,
    hinglishSignals,
    clauses,
    vagueHits,
    requirements: guarded.requirements,
    missingDecisions: guarded.missingDecisions,
    deliverables: guarded.deliverables,
    questions: guarded.questions,
    auditLog: guarded.auditLog,
    clarity: guarded.clarity,
    meta: {
      mode,
      modelUsed:
        mode === 'mock'
          ? 'deterministic-mock-v1'
          : 'deterministic-offline-guardrail',
      latencyMs: Math.max(1, Date.now() - startedAt),
      pass1Count: rawRequirements.length,
      pass2StrippedOrDemoted: guarded.auditLog.filter(
        (a) => a.action !== 'kept'
      ).length,
      warning:
        options?.warning ??
        (mode === 'mock'
          ? 'Running in local MOCK_AI mode (zero API credits used).'
          : 'Live AI was unavailable or rate-limited; deterministic offline audit completed with zero assumptions.'),
      analyzedAt: new Date().toISOString(),
    },
  };
}

export interface OfflineMergeFallbackOptions {
  mode?: 'offline_fallback' | 'mock';
  warning?: string;
  startedAt?: number;
  turnNumber?: number;
  customPillars?: PresetPillarRule[];
}

/**
 * Deterministic Offline Fallback & Local Mock Multi-Turn Merger.
 * Reconciles a Turn 2+ client reply against the previous audit in < 5ms
 * with zero LLM calls, strict verbatim quote anchoring, Hinglish partial-promise
 * guards, conflict checks, and unpriced scope-creep detection.
 */
export function runOfflineMergeFallback(
  previousAudit: BriefAnalysisResult,
  clientReply: string,
  options?: OfflineMergeFallbackOptions
): BriefAnalysisResult {
  const startedAt = options?.startedAt ?? Date.now();
  const mode = options?.mode ?? 'offline_fallback';

  const { mergedResult } = computeTurnMerge({
    previousAudit,
    clientReply,
    turnNumber: options?.turnNumber,
    customPillars: options?.customPillars,
  });

  return {
    ...mergedResult,
    meta: {
      ...mergedResult.meta,
      mode,
      modelUsed:
        mode === 'mock'
          ? 'deterministic-mock-merge-v1'
          : 'deterministic-offline-merge',
      latencyMs: Math.max(1, Date.now() - startedAt),
      warning:
        options?.warning ??
        (mode === 'mock'
          ? 'Running in local MOCK_AI mode (zero API credits used).'
          : 'Live AI was unavailable or rate-limited; deterministic offline merge completed with verbatim quotes.'),
      analyzedAt: new Date().toISOString(),
    },
  };
}
```

## src/lib/gemini.ts
```ts
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import {
  computeTurnMerge,
  formatReplyClausesForPrompt,
  type AiMergeProposal,
} from './diffEngine';
import {
  applyGuardrails,
  type RawDeliverableInput,
  type RawQuestionInput,
  type RawRequirementInput,
} from './guardrail';
import {
  analyzeHinglishBrief,
  formatHinglishSignalsForPrompt,
  mergeVagueHits,
} from './hinglish';
import { getPresetById, resolveActivePillars } from './presets';
import {
  formatIndexedClausesForPrompt,
  normalizeInput,
  tokenizeClauses,
} from './tokenizer';
import {
  type AdversarialAuditAction,
  type BriefAnalysisResult,
  type HinglishSignals,
  type IndexedClause,
  type PresetId,
  type PresetPillarRule,
  type QuestionPriority,
  type RequirementCategory,
  type RequirementStatus,
  type VagueTermHit,
} from './types';

const DEFAULT_PRIMARY_MODEL = 'gemini-3.8-flash';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const PASS_TIMEOUT_MS = 22_000;

/**
 * Deterministic safety net catching Pass 2 notes that describe Pass 1 extractor
 * overreach/hallucination rather than client-authored ambiguity.
 */
const EXTRACTOR_OVERREACH_PATTERNS: RegExp[] = [
  /\bpass\s*1\b/i,
  /\bextractor\b/i,
  /\boverreach\b/i,
  /\bhallucinat\w*\b/i,
  /\bextrapolat\w*\b/i,
  /\binvent(?:ed|s|ing)?\b/i,
  /\bfabricat(?:ed|es|ing)?\b/i,
  /\b(?:specifies|assumes|assumed|adds|added|introduces|introduced|claims|claimed)\b.{0,80}\b(?:not\s+(?:explicitly\s+)?(?:stated|mentioned|detailed|specified|present|supported)|unstated|source\s+text|cited\s+clause)/i,
  /\b(?:form\s+factors?|tech\s+stack|platform\s+targets?)\b.{0,60}\b(?:not\s+(?:explicitly\s+)?(?:stated|mentioned|detailed|specified)|unstated)/i,
];

function isExtractorOverreachAuditNote(
  reason: string,
  riskNote?: string
): boolean {
  const combined = `${reason} ${riskNote ?? ''}`.trim();
  if (!combined) return false;
  return EXTRACTOR_OVERREACH_PATTERNS.some((pattern) => pattern.test(combined));
}

function normalizeComparable(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

interface Pass1SchemaResponse {
  requirements?: Array<{
    category: RequirementCategory;
    pillarKey?: string;
    status: RequirementStatus;
    statement: string;
    clause_ids: number[];
    risk_note?: string;
  }>;
  deliverables?: Array<{
    title: string;
    status: 'Confirmed' | 'To be confirmed';
    clause_ids?: number[];
    note?: string;
  }>;
  questions?: Array<{
    priority: QuestionPriority;
    categoryLabel: string;
    question: string;
    sourceRef?: string;
  }>;
}

interface Pass2AuditDecision {
  index: number;
  verdict:
    | 'kept'
    | 'trimmed'
    | 'demoted_to_unclear'
    | 'demoted_to_triage'
    | 'stripped';
  reason: string;
  revised_statement?: string;
  risk_note?: string;
}

interface Pass2SchemaResponse {
  decisions?: Pass2AuditDecision[];
}

function buildPass1Schema(validPillarKeys: string[]): Schema {
  return {
    type: Type.OBJECT,
    properties: {
      requirements: {
        type: Type.ARRAY,
        description:
          'All explicit requirements, vague/unclear terms, and tentative borderline items strictly anchored to integer clause_ids.',
        items: {
          type: Type.OBJECT,
          properties: {
            category: {
              type: Type.STRING,
              enum: [
                'Deliverable',
                'Feature',
                'Constraint',
                'Timeline',
                'Responsibility',
              ],
            },
            pillarKey: {
              type: Type.STRING,
              enum: ['none', ...validPillarKeys],
              description:
                'Use a specific pillarKey ONLY if status is Confirmed AND the client explicitly provides a concrete decision for that pillar. Otherwise use "none".',
            },
            status: {
              type: Type.STRING,
              enum: ['Confirmed', 'Unclear', 'Needs_User_Call'],
            },
            statement: {
              type: Type.STRING,
              description:
                'Concise, strictly non-extrapolated summary using only facts present in the cited clauses. Never add unstated form factors, platforms, or tech stacks.',
            },
            clause_ids: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'One or more 1-based integer clause IDs from the indexed input.',
            },
            risk_note: {
              type: Type.STRING,
              description:
                'Required when status is Unclear or Needs_User_Call: brief explanation of the client-side delivery/scope risk.',
            },
          },
          required: ['category', 'status', 'statement', 'clause_ids'],
        },
      },
      deliverables: {
        type: Type.ARRAY,
        description:
          'Actionable build items anchored strictly to valid integer clause_ids explicitly stating each page or feature.',
        items: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description:
                'Concise title for ONE specific page, feature, or data migration explicitly stated in the cited clauses.',
            },
            status: {
              type: Type.STRING,
              enum: ['Confirmed', 'To be confirmed'],
            },
            clause_ids: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description:
                'One or more 1-based integer clause IDs explicitly mentioning this item.',
            },
            note: { type: Type.STRING },
          },
          required: ['title', 'status', 'clause_ids'],
        },
      },
      questions: {
        type: Type.ARRAY,
        description:
          '5 to 7 concise, friendly, jargon-free client clarification questions ordered by priority (one question per topic, roughly 12–20 words each).',
        items: {
          type: Type.OBJECT,
          properties: {
            priority: { type: Type.STRING, enum: ['P1', 'P2', 'P3'] },
            categoryLabel: {
              type: Type.STRING,
              enum: [
                'Scope & Deadline',
                'Content & Ownership',
                'Design & Polish',
              ],
            },
            question: {
              type: Type.STRING,
              description:
                'One crisp, friendly, phone-scannable sentence (roughly 12–20 words). Acknowledge what the client already stated, offer simple A/B choices where helpful, and avoid all developer jargon.',
            },
            sourceRef: {
              type: Type.STRING,
              description: 'Short reference such as "[C4]" or "Missing: Deadline".',
            },
          },
          required: ['priority', 'categoryLabel', 'question'],
        },
      },
    },
    required: ['requirements', 'deliverables', 'questions'],
  };
}

const PASS2_AUDIT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    decisions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          index: {
            type: Type.INTEGER,
            description:
              'Zero-based index matching the input candidate Confirmed item.',
          },
          verdict: {
            type: Type.STRING,
            enum: [
              'kept',
              'trimmed',
              'demoted_to_unclear',
              'demoted_to_triage',
              'stripped',
            ],
            description:
              'Use "demoted_to_unclear" ONLY for ambiguity written by the client. Use "trimmed" or "stripped" whenever Pass 1 invented or extrapolated wording not in the cited clause.',
          },
          reason: {
            type: Type.STRING,
            description:
              'Short, concrete audit justification citing what is or is not in the clause.',
          },
          revised_statement: {
            type: Type.STRING,
            description:
              'REQUIRED when verdict is "trimmed": strictly grounded replacement statement containing ONLY facts present in the cited [C#] clauses, with all Pass 1 additions removed. Optional for kept/demoted.',
          },
          risk_note: {
            type: Type.STRING,
            description:
              'Required ONLY if verdict is "demoted_to_unclear" or "demoted_to_triage". Must describe the client-authored ambiguity or tentative phrasing—never Pass 1 overreach.',
          },
        },
        required: ['index', 'verdict', 'reason'],
      },
    },
  },
  required: ['decisions'],
};

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms
    );
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseJsonSafely<T>(rawText: string | undefined, label: string): T {
  if (!rawText || !rawText.trim()) {
    throw new Error(`${label} returned empty response text.`);
  }
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  return JSON.parse(cleaned) as T;
}

async function generateStructured<T>(params: {
  ai: GoogleGenAI;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  schema: Schema;
  label: string;
}): Promise<T> {
  const response = await withTimeout(
    params.ai.models.generateContent({
      model: params.model,
      contents: params.userPrompt,
      config: {
        systemInstruction: params.systemInstruction,
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: params.schema,
      },
    }),
    PASS_TIMEOUT_MS,
    params.label
  );

  return parseJsonSafely<T>(response.text, params.label);
}

export interface DualPassParams {
  normalizedInput: string;
  presetId: PresetId;
  customPillars?: PresetPillarRule[];
  hinglishSignals?: HinglishSignals;
  clauses: IndexedClause[];
  vagueHits: VagueTermHit[];
  startedAt: number;
  model?: string;
}

/**
 * Executes BriefReady's Three-Layer Verification Pipeline:
 * Layer 1: Indexed Clauses + Constrained Schema Extraction (Pass 1)
 * Layer 2: Skeptical Adversarial Assumption Auditor (Pass 2) + Deterministic Pillar Guardrail
 * Layer 3: Confidence-Gated HITL Triage classification
 */
export async function runDualPassGeminiAnalysis(
  params: DualPassParams
): Promise<BriefAnalysisResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing.');
  }

  const explicitModel = params.model?.trim();
  const primaryModel =
    explicitModel || process.env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  const envFallback =
    process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
  const pass2BackupModel =
    envFallback !== primaryModel
      ? envFallback
      : primaryModel === 'gemini-3.5-flash-lite'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-3.5-flash-lite';

  const ai = new GoogleGenAI({ apiKey });

  const preset = getPresetById(params.presetId);
  const activePillars = resolveActivePillars(
    params.presetId,
    params.customPillars
  );
  const hinglishSignals =
    params.hinglishSignals ?? analyzeHinglishBrief(params.clauses);
  const mergedVagueHits = mergeVagueHits(
    params.vagueHits,
    hinglishSignals.extraVagueHits
  );
  const validPillarKeys = activePillars.map((p) => p.key);
  const indexedText = formatIndexedClausesForPrompt(params.clauses);

  const pillarGuide = activePillars
    .map((p) => `- ${p.key}: ${p.label} — ${p.description}`)
    .join('\n');

  const preScanGuide =
    mergedVagueHits.length > 0
      ? mergedVagueHits
          .map((h) => `- "${h.term}" in [C${h.clauseId}] (${h.category})`)
          .join('\n')
      : 'None detected by regex pre-scanner.';

  const hinglishPromptNotes = formatHinglishSignalsForPrompt(hinglishSignals);

  const pass1SystemInstruction = `You are BriefReady Pass 1, an evidence-anchored project scoping analyst.
Your #1 non-negotiable invariant: ZERO SILENT ASSUMPTIONS.
Never invent page counts, sitemaps, form factors ("desktop and mobile web"), payment gateways (Stripe/Razorpay), hosting providers, copywriting ownership, tech stacks, or timelines not explicitly stated in the indexed client message.

STRICT RULES:
1. Every requirement MUST reference integer clause_ids strictly within [1..${params.clauses.length}]. Never fabricate IDs.
2. Status rules:
   - "Confirmed": ONLY explicit facts, deliverables, features, or constraints directly stated in the cited clauses. Use strictly grounded wording—never embellish with unstated qualifiers or platforms.
   - "Unclear": Subjective buzzwords actually written by the client ("modern", "clean", "simple", "aesthetic", "intuitive"), vague urgency ("ASAP", "quickly", "very soon", "jaldi"), or ambiguous scope ("etc", "easily"). Always include a concise risk_note.
   - "Needs_User_Call": Tentative phrasing ("maybe", "if possible", "ideally", "if time permits", "probably", "if not too hard", "shayad"). Never put tentative items in Confirmed.
3. Pillar tagging (pillarKey):
   - Set pillarKey to a specific preset key ONLY when a Confirmed requirement concretely resolves that ENTIRE pillar.
   - Example: Mentioning "menu page and contact form" does NOT resolve "pages_scope" (total sitemap/page count is still unstated). Use "none".
   - Example: Saying "ASAP", "quickly", or "jaldi" NEVER resolves "deadline". Use "none".
   - Example: Mentioning "contact form" without stating where inquiries go does NOT resolve "core_features". Use "none".
   - Example: Saying assets or KYC are pending ("kal tak bhej dunga", "pending hai", "abhi ready nahi") NEVER resolves "content_owner" or "payment_gateway". Use "none".
4. Deliverables:
   - List ONE item per distinct page or feature explicitly stated in the cited clauses, anchored to valid integer clause_ids.
   - Tentative items ("maybe", "if possible", "if time permits") must have status "To be confirmed".
5. Client Questions (Mobile-Friendly, Human & Jargon-Free):
   - Produce 5 to 7 concise, warm, ready-to-send questions grouped as P1 (Scope & Deadline — quote blockers & tentative features), P2 (Content & Ownership — text/photos, domain/hosting, revisions), and P3 (Design & Polish — visual references/style).
   - ONE crisp, phone-scannable sentence per question (roughly 12–20 words). Never write multi-sentence paragraphs.
   - NEVER repeat the same topic twice (e.g., ask at most ONE question about visual references, ONE about deadline, ONE about hosting/revisions).
   - BAN ALL DEVELOPER JARGON: Never use phrases like "conditional", "module", "submission destinations", "sign-off criteria", "third-party integrations", "acceptance criteria", "user workflows", or "Phase 1 launch vs deferred to Phase 2".
   - ACKNOWLEDGE WHAT THE CLIENT ALREADY SAID: Reference their stated pages or features naturally (e.g., "Besides class timings, trainer profiles, and the free trial form, do you need any other pages?").
   - OFFER SIMPLE A/B CHOICES WHERE HELPFUL: Make replies effortless on a phone (e.g., "When someone books a free trial, should it go to your email, WhatsApp, or a booking tool you already use?").`;

  const pass1UserPrompt = `PROJECT PRESET: ${preset.name}
PRESET PILLARS TO CHECK:
${pillarGuide}

PRE-SCANNED VAGUE / TENTATIVE CUES:
${preScanGuide}${
    hinglishPromptNotes
      ? `\n\nHINGLISH / CHAT / INR PRE-SCAN SIGNALS:\n${hinglishPromptNotes}`
      : ''
  }

INDEXED CLIENT REQUEST:
${indexedText}

Extract grounded requirements, deliverables, and concise, jargon-free client questions strictly obeying the schema.`;

  const pass1Schema = buildPass1Schema(validPillarKeys);

  let modelUsed = primaryModel;
  let pass1Result: Pass1SchemaResponse;
  let warning: string | undefined;

  try {
    pass1Result = await generateStructured<Pass1SchemaResponse>({
      ai,
      model: primaryModel,
      systemInstruction: pass1SystemInstruction,
      userPrompt: pass1UserPrompt,
      schema: pass1Schema,
      label: `Pass 1 (${primaryModel})`,
    });
  } catch (primaryErr) {
    if (explicitModel || envFallback === primaryModel) {
      throw primaryErr;
    }
    modelUsed = envFallback;
    pass1Result = await generateStructured<Pass1SchemaResponse>({
      ai,
      model: envFallback,
      systemInstruction: pass1SystemInstruction,
      userPrompt: pass1UserPrompt,
      schema: pass1Schema,
      label: `Pass 1 Fallback (${envFallback})`,
    });
    warning = `Primary model (${primaryModel}) was busy; completed smoothly using ${envFallback}.`;
  }

  const rawRequirements: RawRequirementInput[] = (
    pass1Result.requirements ?? []
  ).map((r) => ({
    category: r.category,
    pillarKey: r.pillarKey && r.pillarKey !== 'none' ? r.pillarKey : undefined,
    status: r.status,
    statement: r.statement,
    clause_ids: Array.isArray(r.clause_ids) ? r.clause_ids : [],
    risk_note: r.risk_note,
    assumption_audit_passed: r.status !== 'Confirmed',
  }));

  const rawDeliverables: RawDeliverableInput[] = (
    pass1Result.deliverables ?? []
  ).map((d) => ({
    title: d.title,
    status: d.status,
    clause_ids: Array.isArray(d.clause_ids) ? d.clause_ids : [],
    note: d.note,
  }));

  const rawQuestions: RawQuestionInput[] = (pass1Result.questions ?? []).map(
    (q) => ({
      priority: q.priority,
      categoryLabel: q.categoryLabel,
      question: q.question,
      sourceRef: q.sourceRef,
    })
  );

  // --- LAYER 2: PASS 2 ADVERSARIAL ASSUMPTION AUDITOR ---
  const confirmedIndices: number[] = [];
  rawRequirements.forEach((req, idx) => {
    if (req.status === 'Confirmed') confirmedIndices.push(idx);
  });

  const auditLog: AdversarialAuditAction[] = [];

  if (confirmedIndices.length > 0) {
    const candidatePayload = confirmedIndices.map((reqIdx, auditIdx) => ({
      index: auditIdx,
      statement: rawRequirements[reqIdx].statement,
      pillarKey: rawRequirements[reqIdx].pillarKey ?? 'none',
      clause_ids: rawRequirements[reqIdx].clause_ids,
    }));

    const pass2SystemInstruction = `You are BriefReady Pass 2, a skeptical Adversarial Assumption Auditor.
Your ONLY job is to audit Pass 1's candidate "Confirmed" requirements against the exact indexed client clauses and strictly separate CLIENT AMBIGUITY from PASS 1 EXTRACTOR OVERREACH.

CRITICAL DISTINCTION:
- NEVER use "demoted_to_unclear" when Pass 1 invented or extrapolated details not present in the cited [C#] clause (e.g., Pass 1 wrote "desktop and mobile web", "Stripe", or "React" when the client never said that). Showing Pass 1's own hallucination as a client-facing Unclear risk card misleads freelancers into thinking the client said it.
- Instead, handle Pass 1 overreach silently via "trimmed" (if a grounded core exists) or "stripped" (if the entire claim is fabricated).

Audit Verdicts:
1. "kept": The statement is 100% directly supported by its cited [C#] clauses with zero unstated additions and zero client-side vagueness or tentative wording.
2. "trimmed": PASS 1 EXTRACTOR OVERREACH (salvageable core). The core requirement IS in the cited [C#] clauses, but Pass 1 added unstated wording, form factors (e.g., "desktop and mobile web"), platforms, or tech assumptions. You MUST supply a concise "revised_statement" containing ONLY what is explicitly grounded in the cited [C#] clauses, and explain the removed Pass 1 overreach in "reason".
3. "stripped": PASS 1 EXTRACTOR HALLUCINATION (no grounded core). The claim invents tech stacks, payment processors (Stripe/Razorpay), page counts, hosting, or features NOT actually stated in the cited [C#] clauses.
4. "demoted_to_unclear": CLIENT AMBIGUITY ONLY. Use ONLY when the client themselves wrote subjective adjectives ("modern", "clean", "sleek", "fast"), vague urgency ("ASAP", "soon", "jaldi"), or open-ended scope ("etc.") in the cited [C#] clauses. The "risk_note" must explain the client's ambiguity—never Pass 1's wording.
5. "demoted_to_triage": CLIENT TENTATIVE PHRASING ONLY. Use ONLY when the cited [C#] clause itself uses tentative language ("maybe", "if possible", "probably", "ideally", "if time permits", "shayad") and needs human triage.

Return one decision for EVERY candidate index.`;

    const pass2UserPrompt = `INDEXED CLIENT REQUEST:
${indexedText}

CANDIDATE CONFIRMED CLAIMS TO AUDIT:
${JSON.stringify(candidatePayload, null, 2)}`;

    let pass2Result: Pass2SchemaResponse | null = null;
    try {
      pass2Result = await generateStructured<Pass2SchemaResponse>({
        ai,
        model: modelUsed,
        systemInstruction: pass2SystemInstruction,
        userPrompt: pass2UserPrompt,
        schema: PASS2_AUDIT_SCHEMA,
        label: `Pass 2 Audit (${modelUsed})`,
      });
    } catch {
      if (modelUsed !== pass2BackupModel) {
        try {
          pass2Result = await generateStructured<Pass2SchemaResponse>({
            ai,
            model: pass2BackupModel,
            systemInstruction: pass2SystemInstruction,
            userPrompt: pass2UserPrompt,
            schema: PASS2_AUDIT_SCHEMA,
            label: `Pass 2 Audit Fallback (${pass2BackupModel})`,
          });
        } catch {
          pass2Result = null;
        }
      }
    }

    if (pass2Result?.decisions && pass2Result.decisions.length > 0) {
      const decisionMap = new Map<number, Pass2AuditDecision>();
      for (const d of pass2Result.decisions) {
        if (Number.isInteger(d.index)) {
          decisionMap.set(d.index, d);
        }
      }

      const strippedReqIndices = new Set<number>();

      confirmedIndices.forEach((reqIdx, auditIdx) => {
        const req = rawRequirements[reqIdx];
        const originalStatement = req.statement;
        const decision = decisionMap.get(auditIdx);

        if (!decision) {
          req.assumption_audit_passed = true;
          auditLog.push({
            originalStatement,
            action: 'kept',
            reason: 'Directly verified against cited clause.',
            clause_ids: req.clause_ids,
          });
          return;
        }

        const revised = decision.revised_statement?.trim() || undefined;
        const hasDifferentRevision =
          Boolean(revised) &&
          normalizeComparable(revised!) !==
            normalizeComparable(originalStatement);

        let effectiveVerdict: AdversarialAuditAction['action'] =
          decision.verdict;
        if (
          effectiveVerdict === 'demoted_to_unclear' &&
          isExtractorOverreachAuditNote(decision.reason, decision.risk_note)
        ) {
          effectiveVerdict = hasDifferentRevision ? 'trimmed' : 'stripped';
        } else if (
          effectiveVerdict === 'kept' &&
          hasDifferentRevision &&
          isExtractorOverreachAuditNote(decision.reason)
        ) {
          effectiveVerdict = 'trimmed';
        }

        if (effectiveVerdict === 'trimmed') {
          if (revised) {
            req.statement = revised;
            req.risk_note = undefined;
            req.assumption_audit_passed = true;
            auditLog.push({
              originalStatement,
              action: 'trimmed',
              revisedStatement: revised,
              reason: decision.reason,
              clause_ids: req.clause_ids,
            });
          } else {
            strippedReqIndices.add(reqIdx);
            auditLog.push({
              originalStatement,
              action: 'stripped',
              reason: decision.reason,
              clause_ids: req.clause_ids,
            });
          }
          return;
        }

        if (effectiveVerdict === 'stripped') {
          strippedReqIndices.add(reqIdx);
          auditLog.push({
            originalStatement,
            action: 'stripped',
            reason: decision.reason,
            clause_ids: req.clause_ids,
          });
          return;
        }

        if (effectiveVerdict === 'demoted_to_unclear') {
          req.status = 'Unclear';
          req.pillarKey = undefined;
          if (revised) req.statement = revised;
          req.risk_note = decision.risk_note?.trim() || decision.reason;
          req.assumption_audit_passed = true;
          auditLog.push({
            originalStatement,
            action: 'demoted_to_unclear',
            revisedStatement: hasDifferentRevision ? revised : undefined,
            reason: decision.reason,
            clause_ids: req.clause_ids,
          });
          return;
        }

        if (effectiveVerdict === 'demoted_to_triage') {
          req.status = 'Needs_User_Call';
          req.pillarKey = undefined;
          if (revised) req.statement = revised;
          req.risk_note = decision.risk_note?.trim() || decision.reason;
          req.assumption_audit_passed = true;
          auditLog.push({
            originalStatement,
            action: 'demoted_to_triage',
            revisedStatement: hasDifferentRevision ? revised : undefined,
            reason: decision.reason,
            clause_ids: req.clause_ids,
          });
          return;
        }

        if (revised) req.statement = revised;
        req.assumption_audit_passed = true;
        auditLog.push({
          originalStatement,
          action: 'kept',
          revisedStatement: hasDifferentRevision ? revised : undefined,
          reason: decision.reason,
          clause_ids: req.clause_ids,
        });
      });

      for (let i = rawRequirements.length - 1; i >= 0; i--) {
        if (strippedReqIndices.has(i)) {
          rawRequirements.splice(i, 1);
        }
      }
    } else {
      for (const reqIdx of confirmedIndices) {
        rawRequirements[reqIdx].assumption_audit_passed = true;
        auditLog.push({
          originalStatement: rawRequirements[reqIdx].statement,
          action: 'kept',
          reason:
            'Verified via Deterministic Guardrail (Pass 2 critic timed out).',
          clause_ids: rawRequirements[reqIdx].clause_ids,
        });
      }
      warning =
        warning ??
        'Pass 2 adversarial critic timed out; Deterministic Guardrail and Pillar checks still ran in full.';
    }
  }

  // --- DETERMINISTIC GUARDRAIL POST-PROCESSOR ---
  const guarded = applyGuardrails({
    presetId: preset.id,
    customPillars: activePillars,
    hinglishSignals,
    clauses: params.clauses,
    vagueHits: mergedVagueHits,
    rawRequirements,
    rawDeliverables,
    rawQuestions,
    auditLog,
  });

  const strippedOrDemotedCount = guarded.auditLog.filter(
    (a) => a.action !== 'kept'
  ).length;

  return {
    rawInput: params.normalizedInput,
    presetId: preset.id,
    activePillars,
    hinglishSignals,
    clauses: params.clauses,
    vagueHits: mergedVagueHits,
    requirements: guarded.requirements,
    missingDecisions: guarded.missingDecisions,
    deliverables: guarded.deliverables,
    questions: guarded.questions,
    auditLog: guarded.auditLog,
    clarity: guarded.clarity,
    meta: {
      mode: 'live_ai',
      modelUsed,
      latencyMs: Math.max(1, Date.now() - params.startedAt),
      pass1Count: pass1Result.requirements?.length ?? 0,
      pass2StrippedOrDemoted: strippedOrDemotedCount,
      warning,
      analyzedAt: new Date().toISOString(),
    },
  };
}

// --- MULTI-TURN CLIENT-REPLY MERGE PIPELINE (TURN 2+) ---

function buildTurnMergeSchema(validPillarKeys: string[]): Schema {
  return {
    type: Type.OBJECT,
    properties: {
      resolutions: {
        type: Type.ARRAY,
        description:
          'Turn 1 missing decisions or open questions answered (fully or partially) by the client reply. Every item MUST include an exact verbatim evidenceQuote copied character-for-character from the [R#] client reply.',
        items: {
          type: Type.OBJECT,
          properties: {
            targetPillarKey: {
              type: Type.STRING,
              enum: validPillarKeys.length > 0 ? validPillarKeys : ['none'],
              description:
                'Exact pillarKey from the unresolved Turn 1 missing decisions list.',
            },
            targetQuestionId: {
              type: Type.STRING,
              description: 'Optional Turn 1 question ID answered by this quote.',
            },
            status: {
              type: Type.STRING,
              enum: ['resolved', 'partial'],
              description:
                'Use "partial" for any deferred promise ("Friday tak logo de dunga", "kal tak bhej dunga", "KYC pending") or half-answered pillar. Use "resolved" ONLY when concretely decided and ready.',
            },
            summary: {
              type: Type.STRING,
              description:
                'Short, factual explanation of what was decided or promised.',
            },
            resolvedValue: {
              type: Type.STRING,
              description:
                'Concise agreed value (e.g., "Launch Jan 25", "Razorpay KYC approved").',
            },
            evidenceQuote: {
              type: Type.STRING,
              description:
                'REQUIRED verbatim substring copied EXACTLY from the new client reply.',
            },
            replyClauseIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description: '1-based [R#] clause IDs from the new client reply.',
            },
          },
          required: [
            'targetPillarKey',
            'status',
            'summary',
            'evidenceQuote',
            'replyClauseIds',
          ],
        },
      },
      conflicts: {
        type: Type.ARRAY,
        description:
          'Contradictions against Turn 1 (e.g., lowered budget, shifted deadline, or reversed constraint).',
        items: {
          type: Type.OBJECT,
          properties: {
            kind: {
              type: Type.STRING,
              enum: ['budget', 'timeline', 'scope'],
            },
            title: { type: Type.STRING },
            detail: { type: Type.STRING },
            previousValue: { type: Type.STRING },
            newValue: { type: Type.STRING },
            evidenceQuote: {
              type: Type.STRING,
              description:
                'REQUIRED verbatim substring copied EXACTLY from the new client reply.',
            },
            replyClauseIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
          required: ['kind', 'title', 'detail', 'evidenceQuote', 'replyClauseIds'],
        },
      },
      scopeCreep: {
        type: Type.ARRAY,
        description:
          'Net-new features/deliverables introduced in the reply that were NOT in Turn 1 and have NO matching budget increase (e.g., "admin dashboard", "mobile app", "analytics").',
        items: {
          type: Type.OBJECT,
          properties: {
            featureTitle: { type: Type.STRING },
            detail: { type: Type.STRING },
            evidenceQuote: {
              type: Type.STRING,
              description:
                'REQUIRED verbatim substring copied EXACTLY from the new client reply.',
            },
            replyClauseIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
          required: ['featureTitle', 'detail', 'evidenceQuote', 'replyClauseIds'],
        },
      },
      triageResolutions: {
        type: Type.ARRAY,
        description:
          'Turn 1 tentative Needs_User_Call items that the client explicitly confirmed or deferred.',
        items: {
          type: Type.OBJECT,
          properties: {
            targetReqId: { type: Type.STRING },
            decision: {
              type: Type.STRING,
              enum: ['confirmed', 'deferred'],
            },
            evidenceQuote: {
              type: Type.STRING,
              description:
                'REQUIRED verbatim substring copied EXACTLY from the new client reply.',
            },
            replyClauseIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
          required: [
            'targetReqId',
            'decision',
            'evidenceQuote',
            'replyClauseIds',
          ],
        },
      },
      newRequirements: {
        type: Type.ARRAY,
        description:
          'Other concrete non-creep constraints or details explicitly stated in the reply.',
        items: {
          type: Type.OBJECT,
          properties: {
            category: {
              type: Type.STRING,
              enum: [
                'Deliverable',
                'Feature',
                'Constraint',
                'Timeline',
                'Responsibility',
              ],
            },
            status: {
              type: Type.STRING,
              enum: ['Confirmed', 'Unclear', 'Needs_User_Call'],
            },
            statement: { type: Type.STRING },
            evidenceQuote: {
              type: Type.STRING,
              description:
                'REQUIRED verbatim substring copied EXACTLY from the new client reply.',
            },
            replyClauseIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
            riskNote: { type: Type.STRING },
          },
          required: [
            'category',
            'status',
            'statement',
            'evidenceQuote',
            'replyClauseIds',
          ],
        },
      },
    },
    required: ['resolutions', 'conflicts', 'scopeCreep'],
  };
}

export interface TurnMergeGeminiParams {
  previousAudit: BriefAnalysisResult;
  clientReply: string;
  turnNumber?: number;
  customPillars?: PresetPillarRule[];
  startedAt: number;
  model?: string;
}

/**
 * Executes Turn 2+ live Gemini reconciliation against a previous BriefReady audit,
 * then runs the output through deterministic `computeTurnMerge` to verify every
 * verbatim evidenceQuote, enforce Hinglish partial-promise guards, catch budget/timeline
 * conflicts & unpriced scope creep, and compute exact clarity score deltas.
 */
export async function runGeminiTurnMerge(
  params: TurnMergeGeminiParams
): Promise<BriefAnalysisResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing.');
  }

  const explicitModel = params.model?.trim();
  const primaryModel =
    explicitModel || process.env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  const envFallback =
    process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;

  const ai = new GoogleGenAI({ apiKey });

  const normalizedReply = normalizeInput(params.clientReply);
  const replyClauses = tokenizeClauses(normalizedReply);
  const replyHinglish = analyzeHinglishBrief(replyClauses);
  const hinglishNotes = formatHinglishSignalsForPrompt(replyHinglish);

  const unresolvedDecisions = params.previousAudit.missingDecisions.filter(
    (m) => !m.isResolved
  );
  const validPillarKeys = Array.from(
    new Set(unresolvedDecisions.map((m) => m.pillarKey))
  );
  const openQuestions = params.previousAudit.questions.filter(
    (q) => q.resolutionStatus !== 'resolved'
  );
  const pendingTriage = params.previousAudit.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );

  const systemInstruction = `You are BriefReady Multi-Turn Scope Reconciler.
Compare a Turn 2+ client reply (indexed [R1]..[R${replyClauses.length}]) against the previous audit state.

NON-NEGOTIABLE INVARIANTS:
1. VERBATIM QUOTES ONLY: Every evidenceQuote MUST be copied character-for-character from the new client reply. Never paraphrase, translate, or fabricate quotes.
2. PARTIAL PROMISES ARE NOT RESOLVED: Hinglish or English promises to send assets/KYC/domain later (e.g., "Friday tak logo de dunga", "kal tak bhej dunga", "KYC pending hai", "will send photos next week") MUST be marked status="partial", NEVER "resolved". And a weekday in an asset-delivery promise ("Friday tak logo de dunga") NEVER resolves the "deadline" (launch date) pillar.
3. UNPRICED SCOPE CREEP: Any net-new feature or deliverable in the reply that was NOT in the Turn 1 brief (e.g., "admin dashboard", "mobile app", "analytics", "CRM integration") without a matching budget increase MUST be placed in scopeCreep (never silently confirmed).
4. CONFLICTS: Flag any lowered budget, shortened/contradictory deadline, or reversed constraint against Turn 1 in conflicts.
5. IGNORED BLOCKERS STAY OPEN: Do NOT emit resolutions for Turn 1 questions or missing decisions that the client ignored.`;

  const userPrompt = `PREVIOUS BRIEF (TURN ${params.previousAudit.turnNumber ?? 1}):
${params.previousAudit.rawInput}

UNRESOLVED MISSING DECISIONS:
${
  unresolvedDecisions.length > 0
    ? unresolvedDecisions
        .map((m) => `- pillarKey="${m.pillarKey}" | ${m.label} (${m.priority})`)
        .join('\n')
    : 'None'
}

OPEN CLIENT QUESTIONS:
${
  openQuestions.length > 0
    ? openQuestions
        .map((q) => `- id="${q.id}" [${q.priority}]: ${q.question}`)
        .join('\n')
    : 'None'
}

PENDING TENTATIVE ITEMS (Needs_User_Call):
${
  pendingTriage.length > 0
    ? pendingTriage
        .map((r) => `- id="${r.id}": ${r.statement}`)
        .join('\n')
    : 'None'
}${
    hinglishNotes
      ? `\n\nHINGLISH / CHAT / INR SIGNALS IN NEW REPLY:\n${hinglishNotes}`
      : ''
  }

NEW CLIENT REPLY (INDEXED [R#]):
${formatReplyClausesForPrompt(replyClauses)}

Reconcile the new reply strictly against the previous audit.`;

  const mergeSchema = buildTurnMergeSchema(validPillarKeys);

  let modelUsed = primaryModel;
  let aiProposal: AiMergeProposal;
  let warning: string | undefined;

  try {
    aiProposal = await generateStructured<AiMergeProposal>({
      ai,
      model: primaryModel,
      systemInstruction,
      userPrompt,
      schema: mergeSchema,
      label: `Turn Merge (${primaryModel})`,
    });
  } catch (primaryErr) {
    if (explicitModel || envFallback === primaryModel) {
      throw primaryErr;
    }
    modelUsed = envFallback;
    aiProposal = await generateStructured<AiMergeProposal>({
      ai,
      model: envFallback,
      systemInstruction,
      userPrompt,
      schema: mergeSchema,
      label: `Turn Merge Fallback (${envFallback})`,
    });
    warning = `Primary model (${primaryModel}) was busy; reconciled smoothly using ${envFallback}.`;
  }

  const { mergedResult } = computeTurnMerge({
    previousAudit: params.previousAudit,
    clientReply: normalizedReply,
    turnNumber: params.turnNumber,
    customPillars: params.customPillars,
    aiProposedMerge: aiProposal,
  });

  return {
    ...mergedResult,
    meta: {
      ...mergedResult.meta,
      mode: 'live_ai',
      modelUsed,
      latencyMs: Math.max(1, Date.now() - params.startedAt),
      warning,
      analyzedAt: new Date().toISOString(),
    },
  };
}
```

