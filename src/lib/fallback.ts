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