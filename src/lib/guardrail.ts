import { getPresetById } from './presets';
import {
  AdversarialAuditAction,
  ClarityScoreBreakdown,
  ClientQuestion,
  DeliverableItem,
  ExtractedRequirement,
  IndexedClause,
  MissingDecision,
  PresetId,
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

const CONCRETE_TIME_ANCHOR_REGEX =
  /\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d+\s*(?:day|days|week|weeks|month|months|hrs|hours)|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|202\d|q[1-4]\b|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

const CONDITIONAL_STATEMENT_REGEX =
  /\b(maybe|if possible|if time permits|if time allows|if not too hard|probably|perhaps|optional|tentative|might|ideally)\b/i;

const PRIORITY_ORDER: Record<QuestionPriority, number> = {
  P1: 1,
  P2: 2,
  P3: 3,
};

/**
 * Pure deterministic Clarity / Ambiguity Risk Score (0–100).
 * Reused on the frontend so resolving HITL items or editing TBC fields
 * recalculates the score instantaneously with zero API calls.
 */
export function calculateClarityScore(
  requirements: ExtractedRequirement[],
  missingDecisions: MissingDecision[],
  presetId: PresetId
): ClarityScoreBreakdown {
  const preset = getPresetById(presetId);
  const totalPillars = preset.pillars.length;
  const missingBlockers = missingDecisions.filter((m) => !m.isResolved).length;
  const confirmedPillars = Math.max(0, totalPillars - missingBlockers);

  const unclearCount = requirements.filter((r) => r.status === 'Unclear').length;
  const pendingTriageCount = requirements.filter(
    (r) => r.status === 'Needs_User_Call' && (r.triage_decision ?? 'pending') === 'pending'
  ).length;
  const confirmedReqCount = requirements.filter((r) => r.status === 'Confirmed').length;

  // 70% weight: Preset pillar coverage; 30% weight: Absence of vague terms & unresolved triage
  const pillarPoints = totalPillars > 0 ? (confirmedPillars / totalPillars) * 70 : 0;
  const unclearPenalty = Math.min(20, unclearCount * 5);
  const triagePenalty = Math.min(10, pendingTriageCount * 5);
  const clarityBonus = Math.max(0, 30 - unclearPenalty - triagePenalty);

  // Prevent completely empty/unconfirmed inputs from getting a free 30/100 clarity bonus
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

function sanitizeClauseIds(ids: number[] | undefined, clauseMap: Map<number, IndexedClause>): number[] {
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
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministic Post-Processor running after LLM Pass 2 (or Offline Fallback):
 * 1. Validates every clause_id against [1..clauses.length]; drops ungrounded Confirmed claims.
 * 2. Reconstructs 100% verbatim quotes directly from clause offsets.
 * 3. Blocks subjective deadlines & conditional phrasing from Confirmed scope.
 * 4. Ensures pre-scanned vague terms are surfaced in Unclear.
 * 5. Audits all Preset Pillars and injects any unaddressed pillar as 'To be confirmed'.
 * 6. Normalizes Deliverables Checklist & P1/P2/P3 Client Questions.
 */
export function applyGuardrails(input: GuardrailInput): GuardrailOutput {
  const preset = getPresetById(input.presetId);
  const validPillarKeys = new Set(preset.pillars.map((p) => p.key));
  const clauseMap = new Map<number, IndexedClause>(input.clauses.map((c) => [c.id, c]));
  const conditionalClauseIds = new Set(
    input.vagueHits.filter((h) => h.category === 'conditional').map((h) => h.clauseId)
  );

  const auditLog: AdversarialAuditAction[] = [...input.auditLog];
  const requirements: ExtractedRequirement[] = [];
  const seenReqFingerprints = new Set<string>();

  let reqCounter = 1;

  for (const raw of input.rawRequirements) {
    const statement = (raw.statement ?? '').trim();
    if (!statement) continue;

    const validIds = sanitizeClauseIds(raw.clause_ids, clauseMap);

    // Invariant 1: Never allow an ungrounded Confirmed or Unclear requirement without valid clause pointers
    if (validIds.length === 0) {
      auditLog.push({
        originalStatement: statement,
        action: 'stripped',
        reason: 'Deterministic Guardrail dropped claim with zero valid source clause_ids.',
        clause_ids: [],
      });
      continue;
    }

    const quotes = validIds.map((id) => clauseMap.get(id)!.text);
    const combinedQuoteText = quotes.join(' ');
    let status: RequirementStatus = raw.status;
    let pillarKey = raw.pillarKey && validPillarKeys.has(raw.pillarKey) ? raw.pillarKey : undefined;
    let riskNote = raw.risk_note?.trim() || undefined;

    // Invariant 2: Block vague urgency ("ASAP", "quickly") from falsely satisfying the Deadline pillar
    if (
      status === 'Confirmed' &&
      (pillarKey === 'deadline' || raw.category === 'Timeline') &&
      !CONCRETE_TIME_ANCHOR_REGEX.test(combinedQuoteText)
    ) {
      status = 'Unclear';
      pillarKey = undefined;
      riskNote =
        riskNote ??
        'Urgency language detected without an exact calendar launch date or milestone duration.';
      auditLog.push({
        originalStatement: statement,
        action: 'demoted_to_unclear',
        reason: 'Guardrail blocked subjective urgency from satisfying concrete Deadline pillar.',
        clause_ids: validIds,
      });
    }

    // Invariant 3: Route conditional phrasing into HITL "Needs Your Call" instead of Confirmed
    const allClausesConditional = validIds.every((id) => conditionalClauseIds.has(id));
    if (
      status === 'Confirmed' &&
      (allClausesConditional || CONDITIONAL_STATEMENT_REGEX.test(statement))
    ) {
      status = 'Needs_User_Call';
      pillarKey = undefined;
      riskNote =
        riskNote ??
        'Conditional wording detected—decide whether to include in Phase 1 or confirm with the client.';
      auditLog.push({
        originalStatement: statement,
        action: 'demoted_to_triage',
        reason: 'Guardrail routed conditional phrasing to HITL Needs Your Call bar.',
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
              ? 'Borderline or tentative requirement—confirm scope boundary before quoting.'
              : 'Ambiguous wording that creates interpretation risk without concrete specs.'),
      assumption_audit_passed: raw.assumption_audit_passed ?? true,
      triage_decision: status === 'Needs_User_Call' ? 'pending' : undefined,
    });
  }

  // Step 4: Guarantee pre-scanned vague terms (non-conditional) are flagged in Unclear
  const coveredUnclearClauses = new Set<number>();
  for (const r of requirements) {
    if (r.status === 'Unclear') {
      for (const id of r.clause_ids) coveredUnclearClauses.add(id);
    }
  }

  const nonConditionalHits = input.vagueHits.filter((h) => h.category !== 'conditional');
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
    const clauseIds = Array.from(new Set(hits.map((h) => h.clauseId))).sort((a, b) => a - b);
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
      risk_note: hits[0]?.riskHint ?? 'Subjective wording requires concrete criteria before kickoff.',
      assumption_audit_passed: true,
    });
  }

  // Step 5: Deterministic Preset Pillar Auditor (5 Core Pillars + Domain Pillars)
  const confirmedPillarKeys = new Set(
    requirements
      .filter((r) => r.status === 'Confirmed' && r.pillarKey)
      .map((r) => r.pillarKey as string)
  );

  const missingDecisions: MissingDecision[] = [];
  for (const pillar of preset.pillars) {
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

  // Step 6: Build Clean Deliverables Checklist
  const deliverables: DeliverableItem[] = [];
  const seenDeliv = new Set<string>();
  let delivCounter = 1;

  for (const rawDeliv of input.rawDeliverables) {
    const title = (rawDeliv.title ?? '').trim();
    if (!title) continue;
    const validIds = sanitizeClauseIds(rawDeliv.clause_ids, clauseMap);
    // Do not mark a deliverable Confirmed if it lacks a valid source clause
    const safeStatus: 'Confirmed' | 'To be confirmed' =
      rawDeliv.status === 'Confirmed' && validIds.length > 0 ? 'Confirmed' : 'To be confirmed';

    const fp = normalizeFingerprint(title);
    if (seenDeliv.has(fp)) continue;
    seenDeliv.add(fp);

    deliverables.push({
      id: `deliv-${delivCounter++}`,
      title,
      status: safeStatus,
      completed: false,
      clause_ids: validIds,
      note: rawDeliv.note?.trim() || undefined,
    });
  }

  // Fallback backfill if deliverables list is empty or sparse
  if (deliverables.length === 0) {
    for (const req of requirements) {
      if (
        req.status === 'Confirmed' &&
        (req.category === 'Deliverable' || req.category === 'Feature' || req.category === 'Constraint')
      ) {
        const fp = normalizeFingerprint(req.statement);
        if (seenDeliv.has(fp)) continue;
        seenDeliv.add(fp);
        deliverables.push({
          id: `deliv-${delivCounter++}`,
          title: req.statement,
          status: 'Confirmed',
          completed: false,
          clause_ids: req.clause_ids,
        });
      }
    }
  }

  // Surface Needs_User_Call items as tentative checklist entries
  for (const req of requirements) {
    if (req.status === 'Needs_User_Call') {
      const fp = normalizeFingerprint(req.statement);
      if (!seenDeliv.has(fp)) {
        seenDeliv.add(fp);
        deliverables.push({
          id: `deliv-${delivCounter++}`,
          title: req.statement,
          status: 'To be confirmed',
          completed: false,
          clause_ids: req.clause_ids,
          note: 'Pending HITL decision (Phase 1 vs. Phase 2)',
        });
      }
    }
  }

  // Step 7: Normalize & Prioritize Client Questions (P1 -> P2 -> P3, max 8)
  const questions: ClientQuestion[] = [];
  const seenQuestions = new Set<string>();
  let qCounter = 1;

  for (const rawQ of input.rawQuestions) {
    const text = (rawQ.question ?? '').trim();
    if (!text) continue;
    const fp = normalizeFingerprint(text);
    if (seenQuestions.has(fp)) continue;
    seenQuestions.add(fp);

    questions.push({
      id: `q-${qCounter++}`,
      priority: rawQ.priority,
      categoryLabel: rawQ.categoryLabel?.trim() || defaultCategoryLabel(rawQ.priority),
      question: text,
      sourceRef: rawQ.sourceRef?.trim() || undefined,
    });
  }

  // Ensure every missing P1 pillar has coverage if question count is under 6
  const allQuestionTextLower = questions.map((q) => q.question.toLowerCase()).join(' ');
  for (const missing of missingDecisions) {
    if (questions.length >= 8) break;
    const pillarRule = preset.pillars.find((p) => p.key === missing.pillarKey);
    if (!pillarRule) continue;

    // Simple topical check so we don't duplicate a question the LLM already asked well
    const topicTokens = missing.label
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 5);
    const alreadyCovered = topicTokens.some((token) => allQuestionTextLower.includes(token));

    if (!alreadyCovered && (missing.priority === 'P1' || questions.length < 5)) {
      const fp = normalizeFingerprint(pillarRule.defaultQuestion);
      if (!seenQuestions.has(fp)) {
        seenQuestions.add(fp);
        questions.push({
          id: `q-${qCounter++}`,
          priority: pillarRule.priority,
          categoryLabel: pillarRule.categoryLabel,
          question: pillarRule.defaultQuestion,
          sourceRef: `Missing: ${pillarRule.label}`,
        });
      }
    }
  }

  questions.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
  const cappedQuestions = questions.slice(0, 8);

  const clarity = calculateClarityScore(requirements, missingDecisions, preset.id);

  return {
    requirements,
    missingDecisions,
    deliverables,
    questions: cappedQuestions,
    auditLog,
    clarity,
  };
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