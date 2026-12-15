export type PresetId =
  | 'general'
  | 'marketing_site'
  | 'web_app_mvp'
  | 'ecommerce'
  | 'service_booking';

export type RequirementCategory =
  | 'Deliverable'
  | 'Feature'
  | 'Constraint'
  | 'Timeline'
  | 'Responsibility';

export type RequirementStatus = 'Confirmed' | 'Unclear' | 'Needs_User_Call';

export type ResolutionStatus =
  | 'resolved'
  | 'partial'
  | 'still_open'
  | 'conflict'
  | 'scope_creep';

export type QuestionPriority = 'P1' | 'P2' | 'P3';

export type VagueTermCategory =
  | 'subjective_design'
  | 'vague_urgency'
  | 'ambiguous_scope'
  | 'conditional';

export interface IndexedClause {
  /** Sequential 1-based clause index: 1, 2, 3... rendered as [C1], [C2]... */
  id: number;
  /** Exact unmodified substring sliced from rawInput */
  text: string;
  /** Exact start character index in rawInput */
  startOffset: number;
  /** Exact end character index in rawInput */
  endOffset: number;
}

export interface VagueTermHit {
  term: string;
  clauseId: number;
  startOffset: number;
  endOffset: number;
  category: VagueTermCategory;
  riskHint: string;
}

export interface InrBudgetMention {
  raw: string;
  formatted: string;
  minInr: number;
  maxInr: number;
  kind: 'project_budget' | 'fee_or_price';
  clauseId?: number;
}

export interface HinglishPendingCue {
  phrase: string;
  category:
    | 'assets_content'
    | 'kyc_payment'
    | 'domain_hosting'
    | 'pricing_timeline'
    | 'general';
  clauseId: number;
  clauseText: string;
}

export interface HinglishSignals {
  hasHinglish: boolean;
  hadWhatsAppNoise: boolean;
  cleanedText: string;
  budgets: InrBudgetMention[];
  pendingCues: HinglishPendingCue[];
  extraVagueHits: VagueTermHit[];
}

export interface ExtractedRequirement {
  id: string;
  category: RequirementCategory;
  /** Optional preset pillar key this item satisfies (e.g., 'pages_scope', 'deadline') */
  pillarKey?: string;
  status: RequirementStatus;
  /** Concise, strictly non-extrapolated summary */
  statement: string;
  /** Integer pointers ONLY — never free-typed LLM quote strings */
  clause_ids: number[];
  /** Deterministically reconstructed verbatim substrings from clauses[id].text */
  quotes: string[];
  /** Mandatory risk explanation when status is 'Unclear' or 'Needs_User_Call' */
  risk_note?: string;
  /** Verified by Pass 2 Adversarial Auditor */
  assumption_audit_passed: boolean;
  /** HITL user triage state for borderline items */
  triage_decision?: 'pending' | 'confirmed' | 'ask_client';
  /** 1-based turn number when this requirement was introduced (defaults to 1) */
  addedInTurn?: number;
  /** True when added in Turn 2+ without a matching budget increase */
  isScopeCreep?: boolean;
}

export interface MissingDecision {
  id: string;
  pillarKey: string;
  label: string;
  /** Defaults to 'To be confirmed'; editable inline by the user */
  value: string;
  isResolved: boolean;
  reason: string;
  priority: QuestionPriority;
  /** Turn 2+ reconciliation status */
  resolutionStatus?: ResolutionStatus;
  /** Verbatim quote from the client reply supporting resolved/partial status */
  evidenceQuote?: string;
  /** Turn number in which this missing decision was resolved */
  resolvedInTurn?: number;
}

export interface DeliverableItem {
  id: string;
  title: string;
  status: 'Confirmed' | 'To be confirmed';
  completed: boolean;
  clause_ids: number[];
  note?: string;
}

export interface ClientQuestion {
  id: string;
  priority: QuestionPriority;
  categoryLabel: string;
  question: string;
  /** Trace reference like "[C4]" or "Missing: Deadline" */
  sourceRef?: string;
  /** Linked requirement ID if added dynamically via HITL "Ask Client" */
  fromTriageId?: string;
  /** Turn 2+ reconciliation status so resolved questions can collapse cleanly */
  resolutionStatus?: ResolutionStatus;
  /** Verbatim quote from the client reply answering or partially answering this question */
  evidenceQuote?: string;
  /** Turn number in which this question was resolved */
  resolvedInTurn?: number;
}

export interface AdversarialAuditAction {
  originalStatement: string;
  action:
    | 'kept'
    | 'trimmed'
    | 'demoted_to_unclear'
    | 'demoted_to_triage'
    | 'stripped';
  reason: string;
  clause_ids: number[];
  /** Grounded replacement wording when Pass 2 trims Pass 1 extractor overreach */
  revisedStatement?: string;
}

export interface ClarityScoreBreakdown {
  /** 0 to 100 deterministic clarity score */
  score: number;
  riskLevel: 'Low Risk' | 'Moderate Risk' | 'High Scope Creep Risk';
  confirmedPillars: number;
  totalPillars: number;
  unclearCount: number;
  missingBlockers: number;
  pendingTriageCount: number;
}

export interface AnalysisMeta {
  mode: 'live_ai' | 'offline_fallback' | 'mock';
  modelUsed: string;
  latencyMs: number;
  pass1Count: number;
  pass2StrippedOrDemoted: number;
  warning?: string;
  analyzedAt: string;
}

export interface DiffChange {
  id: string;
  status: ResolutionStatus;
  /** Short human-readable heading for the diff card */
  title: string;
  /** Concise explanation of the resolution, partial promise, conflict, or scope creep */
  detail: string;
  /** Verbatim substring sliced from the Turn 2+ client reply */
  evidenceQuote?: string;
  /** 1-based [R#] clause indices inside the Turn 2+ client reply */
  replyClauseIds?: number[];
  /** Previous turn claim/value (populated for conflicts or updates) */
  previousValue?: string;
  /** New turn claim/value */
  newValue?: string;
  /** Linked pillar key when tied to a preset or custom pillar */
  pillarKey?: string;
  /** Linked Turn 1 ClientQuestion ID when tied to a specific question */
  questionId?: string;
  /** Severity/ordering priority */
  priority?: QuestionPriority;
}

export interface MergeDiffSummary {
  turnNumber: number;
  previousScore: number;
  newScore: number;
  scoreDelta: number;
  resolvedCount: number;
  partialCount: number;
  stillOpenCount: number;
  conflictCount: number;
  scopeCreepCount: number;
  changes: DiffChange[];
}

export interface BriefAnalysisResult {
  rawInput: string;
  presetId: PresetId;
  /** Active pillar rubric used during analysis (built-in or user-customized) */
  activePillars?: PresetPillarRule[];
  /** Deterministic Hinglish / WhatsApp / INR pre-scan signals */
  hinglishSignals?: HinglishSignals;
  clauses: IndexedClause[];
  vagueHits: VagueTermHit[];
  requirements: ExtractedRequirement[];
  missingDecisions: MissingDecision[];
  deliverables: DeliverableItem[];
  questions: ClientQuestion[];
  auditLog: AdversarialAuditAction[];
  clarity: ClarityScoreBreakdown;
  meta: AnalysisMeta;
  /** 1-based audit turn number (undefined or 1 for Turn 1) */
  turnNumber?: number;
  /** Latest pasted client reply text (Turn 2+ only) */
  clientReply?: string;
  /** 1-based [R#] indexed clauses sliced from clientReply (Turn 2+ only) */
  replyClauses?: IndexedClause[];
  /** Visual diff summary comparing this turn against the previous turn (Turn 2+ only) */
  diffSummary?: MergeDiffSummary;
}

export interface AuditTurn {
  turnNumber: number;
  /** Raw client message pasted in this turn (Turn 1 = initial brief, Turn 2+ = client reply) */
  rawInput: string;
  /** Full analysis snapshot produced for this turn */
  result: BriefAnalysisResult;
  /** Visual diff reconciliation against the prior turn (undefined for Turn 1) */
  diff?: MergeDiffSummary;
  createdAt: string;
}

export interface AnalyzeRequestPayload {
  rawInput: string;
  presetId: PresetId;
  /** Optional active pillar overrides from localStorage preset store */
  customPillars?: PresetPillarRule[];
  /** Previous turn's audit result when merging a Turn 2+ client reply */
  previousAudit?: BriefAnalysisResult;
  /** Optional explicit 1-based turn number (defaults to previousAudit.turnNumber + 1) */
  turnNumber?: number;
}

export interface PresetPillarRule {
  key: string;
  label: string;
  description: string;
  priority: QuestionPriority;
  categoryLabel: string;
  defaultQuestion: string;
  /** Deterministic keyword cues used by offline fallback & guardrail checks */
  detectionKeywords: string[];
  /** Relative clarity score weight (default: 1, clamped 1–5) */
  weight?: number;
  /** Whether this pillar is active in user-customized presets (default: true) */
  enabled?: boolean;
  /** True for user-created custom pillars */
  isCustom?: boolean;
}

export interface ProjectPreset {
  id: PresetId;
  name: string;
  shortLabel: string;
  description: string;
  pillars: PresetPillarRule[];
}

export interface SampleBrief {
  id: string;
  title: string;
  badge: string;
  presetId: PresetId;
  description: string;
  rawText: string;
}