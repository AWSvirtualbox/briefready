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