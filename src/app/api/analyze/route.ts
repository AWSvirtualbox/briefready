import { NextRequest, NextResponse } from 'next/server';
import { runOfflineFallback } from '@/lib/fallback';
import { runDualPassGeminiAnalysis } from '@/lib/gemini';
import { PROJECT_PRESETS } from '@/lib/presets';
import { MAX_INPUT_CHARS, normalizeInput, scanVagueTerms, tokenizeClauses } from '@/lib/tokenizer';
import { type PresetId } from '@/lib/types';

//export const runtime = 'nodejs';

// Lightweight in-memory sliding-window rate limiter (stateless-friendly, zero DB)
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 25;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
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

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'BriefReady Analyze API',
    mockMode: process.env.MOCK_AI === 'true',
    modelConfigured: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    maxChars: MAX_INPUT_CHARS,
  });
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const clientIp = getClientIp(request);

  if (isRateLimited(clientIp)) {
    return NextResponse.json(
      { error: 'Too many requests. Please wait a minute before analyzing again.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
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
      { error: 'Request is too short. Paste at least a short sentence (5+ characters).' },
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

  // Zero-credit local UI development switch
  if (process.env.MOCK_AI === 'true') {
    const mockResult = runOfflineFallback(normalizedInput, presetId, {
      mode: 'mock',
      startedAt,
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
      warning: 'GEMINI_API_KEY is not configured; ran deterministic offline guardrail.',
      startedAt,
    });
    return NextResponse.json(fallbackResult, { status: 200 });
  }

  // Layer 1 Deterministic Pre-Processing
  const clauses = tokenizeClauses(normalizedInput);
  const vagueHits = scanVagueTerms(clauses);

  try {
    const liveResult = await runDualPassGeminiAnalysis({
      normalizedInput,
      presetId,
      clauses,
      vagueHits,
      startedAt,
    });
    return NextResponse.json(liveResult, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Gemini API error';
    console.error('[BriefReady /api/analyze] Falling back to offline guardrail:', message);

    const fallbackResult = runOfflineFallback(normalizedInput, presetId, {
      mode: 'offline_fallback',
      warning: `Live AI temporarily unavailable (${message.slice(0, 120)}). Completed via deterministic offline guardrail.`,
      startedAt,
    });
    return NextResponse.json(fallbackResult, { status: 200 });
  }
}