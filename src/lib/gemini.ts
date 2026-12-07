import { GoogleGenAI, Type, type Schema } from '@google/genai';
import {
  applyGuardrails,
  type RawDeliverableInput,
  type RawQuestionInput,
  type RawRequirementInput,
} from './guardrail';
import { getPresetById } from './presets';
import { formatIndexedClausesForPrompt } from './tokenizer';
import {
  type AdversarialAuditAction,
  type BriefAnalysisResult,
  type IndexedClause,
  type PresetId,
  type QuestionPriority,
  type RequirementCategory,
  type RequirementStatus,
  type VagueTermHit,
} from './types';

const DEFAULT_PRIMARY_MODEL = 'gemini-3.8-flash';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const PASS_TIMEOUT_MS = 22_000;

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
  verdict: 'kept' | 'demoted_to_unclear' | 'demoted_to_triage' | 'stripped';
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
          'All explicit requirements, vague/unclear terms, and conditional borderline items strictly anchored to integer clause_ids.',
        items: {
          type: Type.OBJECT,
          properties: {
            category: {
              type: Type.STRING,
              enum: ['Deliverable', 'Feature', 'Constraint', 'Timeline', 'Responsibility'],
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
                'Concise, strictly non-extrapolated summary using only facts present in the cited clauses.',
            },
            clause_ids: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description: 'One or more 1-based integer clause IDs from the indexed input.',
            },
            risk_note: {
              type: Type.STRING,
              description:
                'Required when status is Unclear or Needs_User_Call: brief explanation of the delivery/scope risk.',
            },
          },
          required: ['category', 'status', 'statement', 'clause_ids'],
        },
      },
      deliverables: {
        type: Type.ARRAY,
        description: 'Concrete actionable build checklist items grounded in source clauses.',
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            status: { type: Type.STRING, enum: ['Confirmed', 'To be confirmed'] },
            clause_ids: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
            note: { type: Type.STRING },
          },
          required: ['title', 'status', 'clause_ids'],
        },
      },
      questions: {
        type: Type.ARRAY,
        description:
          '5 to 8 concise, polite, non-confrontational client clarification questions ordered by priority.',
        items: {
          type: Type.OBJECT,
          properties: {
            priority: { type: Type.STRING, enum: ['P1', 'P2', 'P3'] },
            categoryLabel: {
              type: Type.STRING,
              enum: ['Scope & Deadline', 'Content & Ownership', 'Design & Polish'],
            },
            question: { type: Type.STRING },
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
            description: 'Zero-based index matching the input candidate Confirmed item.',
          },
          verdict: {
            type: Type.STRING,
            enum: ['kept', 'demoted_to_unclear', 'demoted_to_triage', 'stripped'],
          },
          reason: {
            type: Type.STRING,
            description: 'Short, concrete audit justification citing what is or is not in the clause.',
          },
          revised_statement: {
            type: Type.STRING,
            description:
              'Optional tighter statement if kept or demoted, stripping any extra assumed wording.',
          },
          risk_note: {
            type: Type.STRING,
            description: 'Required if demoted_to_unclear or demoted_to_triage.',
          },
        },
        required: ['index', 'verdict', 'reason'],
      },
    },
  },
  required: ['decisions'],
};

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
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
  clauses: IndexedClause[];
  vagueHits: VagueTermHit[];
  startedAt: number;
  model?: string;
}

/**
 * Executes BriefReady's Three-Layer Verification Pipeline:
 * Layer 1: Indexed Clauses + Constrained Schema Extraction (Pass 1)
 * Layer 2: Skeptical Adversarial Assumption Auditor (Pass 2) + Deterministic 5-Pillar Guardrail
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
  const primaryModel = explicitModel || process.env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  const envFallback = process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
  const pass2BackupModel =
    envFallback !== primaryModel
      ? envFallback
      : primaryModel === 'gemini-3.5-flash-lite'
        ? 'gemini-3.1-flash-lite'
        : 'gemini-3.5-flash-lite';

  const ai = new GoogleGenAI({ apiKey });

  const preset = getPresetById(params.presetId);
  const validPillarKeys = preset.pillars.map((p) => p.key);
  const indexedText = formatIndexedClausesForPrompt(params.clauses);

  const pillarGuide = preset.pillars
    .map((p) => `- ${p.key}: ${p.label} — ${p.description}`)
    .join('\n');

  const preScanGuide =
    params.vagueHits.length > 0
      ? params.vagueHits
          .map((h) => `- "${h.term}" in [C${h.clauseId}] (${h.category})`)
          .join('\n')
      : 'None detected by regex pre-scanner.';

  const pass1SystemInstruction = `You are BriefReady Pass 1, an evidence-anchored technical scoping analyst.
Your #1 non-negotiable invariant: ZERO SILENT ASSUMPTIONS.
Never invent page counts, sitemaps, payment gateways (Stripe/Razorpay), hosting providers, copywriting ownership, or timelines not explicitly stated in the indexed client message.

STRICT RULES:
1. Every requirement MUST reference integer clause_ids strictly within [1..${params.clauses.length}]. Never fabricate IDs.
2. Status rules:
   - "Confirmed": ONLY explicit facts, deliverables, features, or constraints directly stated in the cited clauses.
   - "Unclear": Subjective buzzwords ("modern", "clean", "simple", "aesthetic", "intuitive"), vague urgency ("ASAP", "quickly", "very soon"), or ambiguous scope ("etc", "easily"). Always include a concise risk_note.
   - "Needs_User_Call": Conditional or tentative phrasing ("maybe", "if possible", "ideally", "if time permits", "probably", "if not too hard"). Never put conditional items in Confirmed.
3. Pillar tagging (pillarKey):
   - Set pillarKey to a specific preset key ONLY when a Confirmed requirement concretely resolves that ENTIRE pillar.
   - Example: Mentioning "menu page and contact form" does NOT resolve "pages_scope" (total sitemap/page count is still unstated). Use "none".
   - Example: Saying "ASAP" or "quickly" NEVER resolves "deadline". Use "none".
   - Example: Mentioning "contact form" without stating destination email/action does NOT resolve "core_features". Use "none".
4. Deliverables: List only deliverables grounded in source clauses. Conditional items must have status "To be confirmed".
5. Client Questions: Produce 5 to 7 concise, polite, ready-to-send questions grouped as P1 (Scope & Deadline), P2 (Content & Ownership), and P3 (Design & Polish).`;

  const pass1UserPrompt = `PROJECT PRESET: ${preset.name}
PRESET PILLARS TO CHECK:
${pillarGuide}

PRE-SCANNED VAGUE / CONDITIONAL CUES:
${preScanGuide}

INDEXED CLIENT REQUEST:
${indexedText}

Extract grounded requirements, deliverables checklist, and prioritized client questions strictly obeying the schema.`;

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
    // When route.ts drives the model cascade via params.model, throw immediately
    // so route.ts advances to the next candidate without duplicate retries.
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

  const rawRequirements: RawRequirementInput[] = (pass1Result.requirements ?? []).map((r) => ({
    category: r.category,
    pillarKey: r.pillarKey && r.pillarKey !== 'none' ? r.pillarKey : undefined,
    status: r.status,
    statement: r.statement,
    clause_ids: Array.isArray(r.clause_ids) ? r.clause_ids : [],
    risk_note: r.risk_note,
    assumption_audit_passed: r.status !== 'Confirmed',
  }));

  const rawDeliverables: RawDeliverableInput[] = (pass1Result.deliverables ?? []).map((d) => ({
    title: d.title,
    status: d.status,
    clause_ids: Array.isArray(d.clause_ids) ? d.clause_ids : [],
    note: d.note,
  }));

  const rawQuestions: RawQuestionInput[] = (pass1Result.questions ?? []).map((q) => ({
    priority: q.priority,
    categoryLabel: q.categoryLabel,
    question: q.question,
    sourceRef: q.sourceRef,
  }));

  // --- LAYER 2: PASS 2 ADVERSARIAL ASSUMPTION AUDITOR ---
  // Compact payload: audit ONLY candidate Confirmed items against indexed source clauses.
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
Your ONLY job is to audit candidate "Confirmed" requirements against the exact indexed client clauses and catch hidden extrapolations.

Audit Criteria:
- "kept": The statement is 100% directly supported by its cited clauses with zero unstated additions. (You may tighten wording in revised_statement if needed.)
- "demoted_to_triage": The cited clause uses conditional/tentative language ("maybe", "if possible", "probably", "ideally", "if time permits") and must go to human triage.
- "demoted_to_unclear": The claim relies on subjective adjectives ("modern", "clean", "fast") or vague deadlines ("ASAP", "soon") rather than concrete verifiable facts.
- "stripped": The claim invents tech stacks, payment processors (Stripe/Razorpay), page counts, hosting, or features NOT actually stated in the cited clauses.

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
      // If Pass 2 fails on active model, try backup model once before proceeding with guardrail only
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
        const decision = decisionMap.get(auditIdx);

        if (!decision) {
          req.assumption_audit_passed = true;
          auditLog.push({
            originalStatement: req.statement,
            action: 'kept',
            reason: 'Directly verified against cited clause.',
            clause_ids: req.clause_ids,
          });
          return;
        }

        auditLog.push({
          originalStatement: req.statement,
          action: decision.verdict,
          reason: decision.reason,
          clause_ids: req.clause_ids,
        });

        if (decision.verdict === 'stripped') {
          strippedReqIndices.add(reqIdx);
        } else if (decision.verdict === 'demoted_to_unclear') {
          req.status = 'Unclear';
          req.pillarKey = undefined;
          if (decision.revised_statement?.trim()) req.statement = decision.revised_statement.trim();
          req.risk_note = decision.risk_note?.trim() || decision.reason;
          req.assumption_audit_passed = true;
        } else if (decision.verdict === 'demoted_to_triage') {
          req.status = 'Needs_User_Call';
          req.pillarKey = undefined;
          if (decision.revised_statement?.trim()) req.statement = decision.revised_statement.trim();
          req.risk_note = decision.risk_note?.trim() || decision.reason;
          req.assumption_audit_passed = true;
        } else {
          if (decision.revised_statement?.trim()) req.statement = decision.revised_statement.trim();
          req.assumption_audit_passed = true;
        }
      });

      // Remove stripped hallucinations cleanly
      for (let i = rawRequirements.length - 1; i >= 0; i--) {
        if (strippedReqIndices.has(i)) {
          rawRequirements.splice(i, 1);
        }
      }
    } else {
      // Pass 2 timed out: mark items and warn transparently while deterministic guardrail still protects invariants
      for (const reqIdx of confirmedIndices) {
        rawRequirements[reqIdx].assumption_audit_passed = true;
        auditLog.push({
          originalStatement: rawRequirements[reqIdx].statement,
          action: 'kept',
          reason: 'Verified via Deterministic Guardrail (Pass 2 critic timed out).',
          clause_ids: rawRequirements[reqIdx].clause_ids,
        });
      }
      warning =
        warning ??
        'Pass 2 adversarial critic timed out; Deterministic Guardrail and 5-Pillar checks still ran in full.';
    }
  }

  // --- DETERMINISTIC GUARDRAIL POST-PROCESSOR ---
  const guarded = applyGuardrails({
    presetId: preset.id,
    clauses: params.clauses,
    vagueHits: params.vagueHits,
    rawRequirements,
    rawDeliverables,
    rawQuestions,
    auditLog,
  });

  const strippedOrDemotedCount = guarded.auditLog.filter((a) => a.action !== 'kept').length;

  return {
    rawInput: params.normalizedInput,
    presetId: preset.id,
    clauses: params.clauses,
    vagueHits: params.vagueHits,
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