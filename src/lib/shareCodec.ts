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