import {
  applyGuardrails,
  RawDeliverableInput,
  RawQuestionInput,
  RawRequirementInput,
} from './guardrail';
import { getPresetById } from './presets';
import { normalizeInput, scanVagueTerms, tokenizeClauses } from './tokenizer';
import {
  AdversarialAuditAction,
  BriefAnalysisResult,
  PresetId,
  RequirementCategory,
} from './types';

const DELIVERABLE_CUES =
  /\b(website|site|web app|app|store|shop|portal|dashboard|landing page|menu page|contact form|trial form|checkout|cart|blog|admin panel|pdf|pdfs|login|log in|attendance|catalog|categories|mobile|responsive|online order|orders|payment|cod|instagram|whatsapp|email|booking|calendar|timings|schedule|profiles?|pricing|gallery|testimonials?)\b/i;

const CONSTRAINT_CUES =
  /\b(mobile|phone|phones|responsive|fast|accessible|wcag|browser|ios|android|offline|budget|under \$|under ₹|pune|india)\b/i;

const TIMELINE_CUES =
  /\b(\d{1,2}[/-]\d{1,2}|\d+\s*(?:days|weeks|months)|january|february|march|april|may|june|july|august|september|october|november|december|deadline|launch on|by next|go live|before the next)\b/i;

function inferCategory(text: string): RequirementCategory {
  if (
    CONSTRAINT_CUES.test(text) &&
    !/\b(page|form|panel|store|app|website)\b/i.test(text)
  ) {
    return 'Constraint';
  }
  if (TIMELINE_CUES.test(text) && !DELIVERABLE_CUES.test(text)) {
    return 'Timeline';
  }
  if (
    /\b(form|login|log in|track|browse|pick sizes|buy|checkout|reminders|sync|filter|search)\b/i.test(
      text
    )
  ) {
    return 'Feature';
  }
  return 'Deliverable';
}

function inferPillarKey(text: string, presetId: PresetId): string | undefined {
  const lower = text.toLowerCase();
  const preset = getPresetById(presetId);
  for (const pillar of preset.pillars) {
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
      /^(?:and\s+|also\s+|plus\s+)?(?:ideally|maybe|possibly|perhaps|probably|might|optionally|optional|would\s+be\s+great\s+if)\s+/i,
      ''
    )
    .replace(
      /^(?:we\s+)?(?:should\s+also\s+have|might\s+want(?:\s+to\s+add)?|could\s+also\s+(?:add|have|include)|want\s+to\s+(?:add|include)|need\s+to\s+(?:add|include)|need|add|include|have)\s+/i,
      ''
    )
    .replace(
      /\s+(?:asap|if\s+possible|if\s+time\s+permits|if\s+time\s+allows|if\s+not\s+too\s+hard|if\s+budget\s+allows|if\s+it\s+works\s+well|if\s+users\s+like\s+it|if\s+we\s+expand|depending\s+on\s+cost|later\s+on|later)\b.*$/i,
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
 * 5-Pillar Auditor, and Clarity Score engine as live Gemini mode.
 */
export function runOfflineFallback(
  rawInput: string,
  presetId: PresetId,
  options?: {
    mode?: 'offline_fallback' | 'mock';
    warning?: string;
    startedAt?: number;
  }
): BriefAnalysisResult {
  const startedAt = options?.startedAt ?? Date.now();
  const normalized = normalizeInput(rawInput);
  const clauses = tokenizeClauses(normalized);
  const vagueHits = scanVagueTerms(clauses);
  const preset = getPresetById(presetId);

  const conditionalClauseIds = new Set(
    vagueHits.filter((h) => h.category === 'conditional').map((h) => h.clauseId)
  );

  const rawRequirements: RawRequirementInput[] = [];
  const rawDeliverables: RawDeliverableInput[] = [];
  const rawQuestions: RawQuestionInput[] = [];
  const auditLog: AdversarialAuditAction[] = [];

  for (const clause of clauses) {
    const isConditional = conditionalClauseIds.has(clause.id);
    const hasDeliverableOrScopeCue =
      DELIVERABLE_CUES.test(clause.text) || CONSTRAINT_CUES.test(clause.text);

    if (isConditional) {
      const condTerms = vagueHits
        .filter((h) => h.clauseId === clause.id && h.category === 'conditional')
        .map((h) => `"${h.term}"`);

      rawRequirements.push({
        category: inferCategory(clause.text),
        status: 'Needs_User_Call',
        statement: clause.text,
        clause_ids: [clause.id],
        risk_note: `Tentative wording (${condTerms.join(', ')}) — decide whether to include this now or ask the client first.`,
        assumption_audit_passed: true,
      });

      rawQuestions.push({
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question: buildTentativeScopeQuestion(clause.text),
        sourceRef: `[C${clause.id}]`,
      });
      continue;
    }

    if (hasDeliverableOrScopeCue) {
      const pillarKey = inferPillarKey(clause.text, presetId);
      const category = inferCategory(clause.text);

      rawRequirements.push({
        category,
        pillarKey,
        status: 'Confirmed',
        statement: clause.text,
        clause_ids: [clause.id],
        assumption_audit_passed: true,
      });

      rawDeliverables.push({
        title: clause.text,
        status: 'Confirmed',
        clause_ids: [clause.id],
      });

      auditLog.push({
        originalStatement: clause.text,
        action: 'kept',
        reason:
          'Directly grounded in unmodified source clause (deterministic offline check).',
        clause_ids: [clause.id],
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
    presetId: preset.id,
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
    presetId: preset.id,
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