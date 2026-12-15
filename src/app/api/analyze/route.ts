import { NextRequest, NextResponse } from 'next/server';
import { runOfflineFallback, runOfflineMergeFallback } from '@/lib/fallback';
import { runDualPassGeminiAnalysis, runGeminiTurnMerge } from '@/lib/gemini';
import { analyzeHinglishBrief, mergeVagueHits } from '@/lib/hinglish';
import { PROJECT_PRESETS, sanitizeCustomPillars } from '@/lib/presets';
import {
  MAX_INPUT_CHARS,
  normalizeInput,
  scanVagueTerms,
  tokenizeClauses,
} from '@/lib/tokenizer';
import { type BriefAnalysisResult, type PresetId } from '@/lib/types';

export const maxDuration = 60;

type LiveAnalysisResult = Awaited<ReturnType<typeof runDualPassGeminiAnalysis>>;

// Ordered by free-tier throughput and availability
const FALLBACK_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
] as const;

// Cap total cascade wait time so Vercel serverless functions never hit 504 timeout
const MAX_CASCADE_BUDGET_MS = 12_000;

// Lightweight in-memory sliding-window rate limiter (stateless-friendly, zero DB)
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 25;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (ipHits.get(ip) ?? []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  ipHits.set(ip, timestamps);
  return false;
}

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip')?.trim() || 'local';
}

function resolvePresetId(candidate: unknown): PresetId {
  if (typeof candidate === 'string' && candidate in PROJECT_PRESETS) {
    return candidate as PresetId;
  }
  return 'general';
}

function isValidPreviousAudit(value: unknown): value is BriefAnalysisResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.rawInput === 'string' &&
    rec.rawInput.trim().length > 0 &&
    Array.isArray(rec.clauses) &&
    Array.isArray(rec.requirements) &&
    Array.isArray(rec.missingDecisions) &&
    Array.isArray(rec.questions) &&
    Boolean(rec.clarity && typeof rec.clarity === 'object')
  );
}

function buildModelCandidates(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  const rawList = configured
    ? [configured, ...FALLBACK_MODEL_CHAIN]
    : [...FALLBACK_MODEL_CHAIN];
  return Array.from(new Set(rawList));
}

function classifyGeminiError(err: unknown): {
  retryable: boolean;
  cleanReason: string;
} {
  const record =
    err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
  const status = Number(record.status ?? record.code ?? 0);
  const rawMessage =
    err instanceof Error ? err.message : String(err ?? 'Unknown error');

  if (
    status === 429 ||
    rawMessage.includes('429') ||
    /quota|rate.?limit/i.test(rawMessage)
  ) {
    return { retryable: true, cleanReason: '429 rate limit' };
  }
  if (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    rawMessage.includes('503') ||
    /unavailable|high demand|overloaded|timeout/i.test(rawMessage)
  ) {
    return { retryable: true, cleanReason: '503 high demand' };
  }
  if (
    status === 401 ||
    status === 403 ||
    /api key|permission/i.test(rawMessage)
  ) {
    return { retryable: false, cleanReason: 'API key authentication error' };
  }
  return { retryable: false, cleanReason: 'upstream model error' };
}

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'BriefReady Analyze API',
    mockMode: process.env.MOCK_AI === 'true',
    modelConfigured: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    maxChars: MAX_INPUT_CHARS,
  });
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const clientIp = getClientIp(request);

  if (isRateLimited(clientIp)) {
    return NextResponse.json(
      {
        error:
          'Too many requests. Please wait a minute before analyzing again.',
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const rawInputValue =
    body && typeof body === 'object' && 'rawInput' in body
      ? (body as { rawInput: unknown }).rawInput
      : undefined;

  if (typeof rawInputValue !== 'string') {
    return NextResponse.json(
      { error: 'Please paste a client project request as text.' },
      { status: 400 }
    );
  }

  const normalizedInput = normalizeInput(rawInputValue);
  if (normalizedInput.length < 5) {
    return NextResponse.json(
      {
        error:
          'Request is too short. Paste at least a short sentence (5+ characters).',
      },
      { status: 400 }
    );
  }

  if (normalizedInput.length > MAX_INPUT_CHARS) {
    return NextResponse.json(
      {
        error: `Request exceeds the ${MAX_INPUT_CHARS.toLocaleString()} character safety limit. Trim extra email threads and try again.`,
      },
      { status: 400 }
    );
  }

  const presetId = resolvePresetId(
    body && typeof body === 'object' && 'presetId' in body
      ? (body as { presetId: unknown }).presetId
      : undefined
  );

  const customPillars = sanitizeCustomPillars(
    body && typeof body === 'object' && 'customPillars' in body
      ? (body as { customPillars: unknown }).customPillars
      : undefined
  );

  // --- TURN 2+ CLIENT-REPLY MERGE PATH ---
  const hasPreviousAuditField =
    body && typeof body === 'object' && 'previousAudit' in body
      ? (body as { previousAudit: unknown }).previousAudit !== undefined &&
        (body as { previousAudit: unknown }).previousAudit !== null
      : false;

  if (hasPreviousAuditField) {
    const rawPrev = (body as { previousAudit: unknown }).previousAudit;
    if (!isValidPreviousAudit(rawPrev)) {
      return NextResponse.json(
        { error: 'Invalid previousAudit payload for multi-turn merge.' },
        { status: 400 }
      );
    }

    const requestedTurn =
      body &&
      typeof body === 'object' &&
      'turnNumber' in body &&
      typeof (body as { turnNumber: unknown }).turnNumber === 'number'
        ? Math.floor((body as { turnNumber: number }).turnNumber)
        : undefined;

    const effectiveCustomPillars =
      customPillars ?? sanitizeCustomPillars(rawPrev.activePillars);

    const safePreviousAudit: BriefAnalysisResult = {
      ...rawPrev,
      presetId: resolvePresetId(
        body && typeof body === 'object' && 'presetId' in body
          ? (body as { presetId: unknown }).presetId
          : rawPrev.presetId
      ),
      deliverables: Array.isArray(rawPrev.deliverables)
        ? rawPrev.deliverables
        : [],
      vagueHits: Array.isArray(rawPrev.vagueHits) ? rawPrev.vagueHits : [],
      auditLog: Array.isArray(rawPrev.auditLog) ? rawPrev.auditLog : [],
    };

    if (process.env.MOCK_AI === 'true') {
      const mockMerged = runOfflineMergeFallback(
        safePreviousAudit,
        normalizedInput,
        {
          mode: 'mock',
          startedAt,
          turnNumber: requestedTurn,
          customPillars: effectiveCustomPillars,
        }
      );
      return NextResponse.json(mockMerged, { status: 200 });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const hasRealKey =
      Boolean(apiKey) &&
      apiKey !== 'your_gemini_api_key_here' &&
      apiKey !== 'paste_your_real_google_ai_studio_key_here';

    if (!hasRealKey) {
      const fallbackMerged = runOfflineMergeFallback(
        safePreviousAudit,
        normalizedInput,
        {
          mode: 'offline_fallback',
          warning:
            'GEMINI_API_KEY is not configured; ran deterministic offline merge.',
          startedAt,
          turnNumber: requestedTurn,
          customPillars: effectiveCustomPillars,
        }
      );
      return NextResponse.json(fallbackMerged, { status: 200 });
    }

    const candidates = buildModelCandidates();
    let liveMerged: BriefAnalysisResult | null = null;
    let lastReason = 'upstream model error';

    try {
      for (let i = 0; i < candidates.length; i++) {
        const model = candidates[i];
        if (i > 0 && Date.now() - startedAt > MAX_CASCADE_BUDGET_MS) {
          lastReason = 'live AI latency budget exceeded';
          break;
        }

        try {
          liveMerged = await runGeminiTurnMerge({
            previousAudit: safePreviousAudit,
            clientReply: normalizedInput,
            turnNumber: requestedTurn,
            customPillars: effectiveCustomPillars,
            startedAt,
            model,
          });
          break;
        } catch (err) {
          const { retryable, cleanReason } = classifyGeminiError(err);
          lastReason = cleanReason;
          if (retryable && i < candidates.length - 1) {
            console.warn(
              `[BriefReady /api/analyze merge] ${model} failed (${cleanReason}), trying ${candidates[i + 1]}...`
            );
            continue;
          }
          throw err;
        }
      }

      if (!liveMerged) {
        throw new Error(lastReason);
      }

      return NextResponse.json(liveMerged, { status: 200 });
    } catch (err) {
      const { cleanReason } = classifyGeminiError(err);
      const finalReason =
        lastReason !== 'upstream model error' ? lastReason : cleanReason;
      console.error(
        '[BriefReady /api/analyze merge] Falling back to offline merge:',
        finalReason
      );

      const fallbackMerged = runOfflineMergeFallback(
        safePreviousAudit,
        normalizedInput,
        {
          mode: 'offline_fallback',
          warning: `Live AI temporarily unavailable (${finalReason}). Completed via deterministic offline merge.`,
          startedAt,
          turnNumber: requestedTurn,
          customPillars: effectiveCustomPillars,
        }
      );
      return NextResponse.json(fallbackMerged, { status: 200 });
    }
  }

  // --- TURN 1 INITIAL ANALYSIS PATH ---
  // Zero-credit local UI development switch
  if (process.env.MOCK_AI === 'true') {
    const mockResult = runOfflineFallback(normalizedInput, presetId, {
      mode: 'mock',
      startedAt,
      customPillars,
    });
    return NextResponse.json(mockResult, { status: 200 });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const hasRealKey =
    Boolean(apiKey) &&
    apiKey !== 'your_gemini_api_key_here' &&
    apiKey !== 'paste_your_real_google_ai_studio_key_here';

  if (!hasRealKey) {
    const fallbackResult = runOfflineFallback(normalizedInput, presetId, {
      mode: 'offline_fallback',
      warning:
        'GEMINI_API_KEY is not configured; ran deterministic offline guardrail.',
      startedAt,
      customPillars,
    });
    return NextResponse.json(fallbackResult, { status: 200 });
  }

  // Layer 1 Deterministic Pre-Processing
  const clauses = tokenizeClauses(normalizedInput);
  const hinglishSignals = analyzeHinglishBrief(clauses);
  const vagueHits = mergeVagueHits(
    scanVagueTerms(clauses),
    hinglishSignals.extraVagueHits
  );

  // Explicit, race-condition-free model cascade across live Gemini endpoints
  const candidates = buildModelCandidates();
  let liveResult: LiveAnalysisResult | null = null;
  let lastReason = 'upstream model error';

  try {
    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];

      if (i > 0 && Date.now() - startedAt > MAX_CASCADE_BUDGET_MS) {
        lastReason = 'live AI latency budget exceeded';
        break;
      }

      try {
        liveResult = await runDualPassGeminiAnalysis({
          normalizedInput,
          presetId,
          customPillars,
          hinglishSignals,
          clauses,
          vagueHits,
          startedAt,
          model,
        });
        break;
      } catch (err) {
        const { retryable, cleanReason } = classifyGeminiError(err);
        lastReason = cleanReason;

        if (retryable && i < candidates.length - 1) {
          console.warn(
            `[BriefReady /api/analyze] ${model} failed (${cleanReason}), trying ${candidates[i + 1]}...`
          );
          continue;
        }
        throw err;
      }
    }

    if (!liveResult) {
      throw new Error(lastReason);
    }

    return NextResponse.json(liveResult, { status: 200 });
  } catch (err) {
    const { cleanReason } = classifyGeminiError(err);
    const finalReason =
      lastReason !== 'upstream model error' ? lastReason : cleanReason;
    console.error(
      '[BriefReady /api/analyze] Falling back to offline guardrail:',
      finalReason
    );

    const fallbackResult = runOfflineFallback(normalizedInput, presetId, {
      mode: 'offline_fallback',
      warning: `Live AI temporarily unavailable (${finalReason}). Completed via deterministic offline guardrail.`,
      startedAt,
      customPillars,
    });
    return NextResponse.json(fallbackResult, { status: 200 });
  }
}