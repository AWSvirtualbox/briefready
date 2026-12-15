import { compressToEncodedURIComponent } from 'lz-string';
import { describe, expect, it } from 'vitest';
import {
  decodeBriefFromHash,
  encodeBriefForShare,
  hasShareHash,
  SHARE_HASH_PREFIX,
  SHARE_PAYLOAD_VERSION,
  SHARE_URL_TIER1_MAX,
  SHARE_URL_TIER2_MAX,
} from '../src/lib/shareCodec';
import type { BriefAnalysisResult, ExtractedRequirement } from '../src/lib/types';

/**
 * Deterministic high-entropy text generator so lz-string compression sizes
 * are predictable across test runs without relying on Math.random().
 */
function generateHighEntropyText(length: number, seedStart = 1337): string {
  const alphabet =
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';
  let state = seedStart >>> 0;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    out += alphabet[state % alphabet.length];
  }
  return out;
}

function createSampleResult(): BriefAnalysisResult {
  const rawInput =
    'Need a clinic booking website with Razorpay 500 fee.\nMake it modern and clean asap.\nAlso add admin dashboard with analytics.';
  const c1 = 'Need a clinic booking website with Razorpay 500 fee.';
  const c2 = 'Make it modern and clean asap.';
  const c3 = 'Also add admin dashboard with analytics.';

  const start1 = rawInput.indexOf(c1);
  const start2 = rawInput.indexOf(c2);
  const start3 = rawInput.indexOf(c3);

  return {
    rawInput,
    presetId: 'service_booking',
    clauses: [
      { id: 1, text: c1, startOffset: start1, endOffset: start1 + c1.length },
      { id: 2, text: c2, startOffset: start2, endOffset: start2 + c2.length },
      { id: 3, text: c3, startOffset: start3, endOffset: start3 + c3.length },
    ],
    vagueHits: [
      {
        term: 'modern',
        clauseId: 2,
        startOffset: start2 + 8,
        endOffset: start2 + 14,
        category: 'subjective_design',
        riskHint: 'Subjective visual style term without reference links.',
      },
    ],
    requirements: [
      {
        id: 'req-1',
        category: 'Feature',
        pillarKey: 'payment_gateway',
        status: 'Confirmed',
        statement: 'Clinic slot booking with ₹500 Razorpay booking fee',
        clause_ids: [1],
        quotes: [c1],
        assumption_audit_passed: true,
        addedInTurn: 1,
      },
      {
        id: 'req-2',
        category: 'Constraint',
        status: 'Unclear',
        statement: 'Subjective design expectation ("modern and clean")',
        clause_ids: [2],
        quotes: [c2],
        risk_note:
          'INTERNAL FREELANCER WARNING: Client may demand unlimited visual revisions.',
        assumption_audit_passed: true,
        addedInTurn: 1,
      },
      {
        id: 'req-3',
        category: 'Feature',
        status: 'Unclear',
        statement: 'Admin Dashboard (added in Turn 2 without budget increase)',
        clause_ids: [3],
        quotes: [c3],
        risk_note:
          'Unpriced scope creep: quote as a paid add-on or defer to Phase 2.',
        assumption_audit_passed: true,
        addedInTurn: 2,
        isScopeCreep: true,
      },
    ],
    missingDecisions: [
      {
        id: 'md-1',
        pillarKey: 'deadline',
        label: 'Target Launch Date',
        value: '25 Jan 2027',
        isResolved: true,
        reason: 'Required to plan milestones.',
        priority: 'P1',
        resolutionStatus: 'resolved',
        evidenceQuote: 'Launch by 25 Jan 2027',
        resolvedInTurn: 2,
      },
      {
        id: 'md-2',
        pillarKey: 'content_owner',
        label: 'Logo & Clinic Photos',
        value: 'To be confirmed',
        isResolved: false,
        reason: 'Assets needed before design kickoff.',
        priority: 'P2',
        resolutionStatus: 'partial',
        evidenceQuote: 'Friday tak logo de dunga',
      },
    ],
    deliverables: [
      {
        id: 'del-1',
        title: 'Clinic Slot Booking Flow',
        status: 'Confirmed',
        completed: false,
        clause_ids: [1],
      },
      {
        id: 'del-2',
        title: 'Admin Dashboard',
        status: 'To be confirmed',
        completed: false,
        clause_ids: [3],
        note: 'Unpriced scope addition — confirm add-on pricing',
      },
    ],
    questions: [
      {
        id: 'q-1',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question:
          'P1 Blocker: Missing: booking_rules — What are your slot timings and rescheduling rules? [C1]',
        sourceRef: '[C1]',
        resolutionStatus: 'still_open',
      },
      {
        id: 'q-2',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question: 'Should we quote the admin dashboard as an add-on?',
        sourceRef: '[R1]',
        resolutionStatus: 'scope_creep',
      },
    ],
    auditLog: [
      {
        originalStatement: 'Hallucinated mobile app',
        action: 'stripped',
        reason: 'Pass 2 stripped unsupported feature.',
        clause_ids: [1],
      },
    ],
    clarity: {
      score: 64,
      riskLevel: 'Moderate Risk',
      confirmedPillars: 3,
      totalPillars: 5,
      unclearCount: 2,
      missingBlockers: 1,
      pendingTriageCount: 0,
    },
    meta: {
      mode: 'offline_fallback',
      modelUsed: 'deterministic-fallback',
      latencyMs: 18,
      pass1Count: 4,
      pass2StrippedOrDemoted: 1,
      warning: 'Internal fallback warning for freelancer.',
      analyzedAt: '2026-12-15T08:30:00.000Z',
    },
    turnNumber: 2,
    clientReply: 'Launch by 25 Jan 2027. Friday tak logo de dunga.',
    replyClauses: [
      {
        id: 1,
        text: 'Launch by 25 Jan 2027.',
        startOffset: 0,
        endOffset: 22,
      },
      {
        id: 2,
        text: 'Friday tak logo de dunga.',
        startOffset: 23,
        endOffset: 48,
      },
    ],
    diffSummary: {
      turnNumber: 2,
      previousScore: 34,
      newScore: 64,
      scoreDelta: 30,
      resolvedCount: 1,
      partialCount: 1,
      stillOpenCount: 0,
      conflictCount: 1,
      scopeCreepCount: 1,
      changes: [
        {
          id: 'diff-1',
          status: 'resolved',
          title: 'Target Launch Date',
          detail: 'Launch date locked to 25 Jan 2027.',
          evidenceQuote: 'Launch by 25 Jan 2027.',
          replyClauseIds: [1],
          previousValue: 'To be confirmed',
          newValue: '25 Jan 2027',
          pillarKey: 'deadline',
          priority: 'P1',
        },
        {
          id: 'diff-2',
          status: 'scope_creep',
          title: 'Unpriced Scope Addition: Admin Dashboard',
          detail: 'Added without budget increase.',
          evidenceQuote: 'Also add admin dashboard with analytics.',
          priority: 'P1',
        },
        {
          id: 'diff-3',
          status: 'conflict',
          title: 'Budget Conflict Detected',
          detail: 'Budget lowered from ₹18k to ₹12k.',
          previousValue: '₹18,000',
          newValue: '₹12,000',
          priority: 'P1',
        },
      ],
    },
  };
}

describe('shareCodec — Zero-Backend URL-Hash Sharing', () => {
  it('round-trips a full audit snapshot losslessly (clauses, diffSummary, warnings, auditLog)', () => {
    const sample = createSampleResult();
    const encoded = encodeBriefForShare(sample, {
      mode: 'full_audit',
      baseUrl: 'https://briefready.app/',
    });

    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    expect(encoded.tier).toBe(1);
    expect(encoded.transcriptTrimmed).toBe(false);
    expect(encoded.hash.startsWith(SHARE_HASH_PREFIX)).toBe(true);
    expect(encoded.length).toBeLessThan(SHARE_URL_TIER1_MAX);
    expect(hasShareHash(encoded.url)).toBe(true);

    const decoded = decodeBriefFromHash(encoded.url);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.version).toBe(SHARE_PAYLOAD_VERSION);
    expect(decoded.data.mode).toBe('full_audit');
    expect(decoded.data.transcriptTrimmed).toBe(false);

    const out = decoded.data.result;
    expect(out.presetId).toBe('service_booking');
    expect(out.rawInput).toBe(sample.rawInput);
    expect(out.clauses).toEqual(sample.clauses);
    expect(out.vagueHits).toEqual(sample.vagueHits);
    expect(out.auditLog).toEqual(sample.auditLog);
    expect(out.turnNumber).toBe(2);
    expect(out.clarity).toEqual(sample.clarity);
    expect(out.diffSummary).toEqual(sample.diffSummary);
    expect(out.requirements).toHaveLength(3);
    expect(out.requirements[1].risk_note).toContain('INTERNAL FREELANCER');
    expect(out.requirements[2].isScopeCreep).toBe(true);
    expect(out.meta.warning).toBe(sample.meta.warning);
  });

  it('defaults to Client-Safe View and redacts internal freelancer warnings, scope-creep alerts, and audit jargon', () => {
    const sample = createSampleResult();
    const encoded = encodeBriefForShare(sample, {
      baseUrl: 'https://briefready.app/',
    });

    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(encoded.mode).toBe('client_safe');

    const decoded = decodeBriefFromHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.mode).toBe('client_safe');
    const out = decoded.data.result;

    // Internal warnings, vague hits, audit logs, and scope-creep entries are stripped
    expect(out.vagueHits).toEqual([]);
    expect(out.auditLog).toEqual([]);
    expect(out.meta.warning).toBeUndefined();
    expect(out.requirements.some((r) => r.isScopeCreep)).toBe(false);
    expect(out.requirements.every((r) => r.risk_note === undefined)).toBe(true);
    expect(out.deliverables.some((d) => d.title === 'Admin Dashboard')).toBe(
      false
    );

    // Client-facing questions are sanitized of internal tags ([C1], P1 Blocker, Missing: booking_rules)
    expect(out.questions[0].question).not.toMatch(/\[C\d+\]|P1|booking_rules/i);
    expect(out.questions[0].sourceRef).toBeUndefined();
    expect(out.questions[1].resolutionStatus).toBe('still_open');

    // Diff summary preserves resolved changes but hides internal scope_creep / conflict warnings
    expect(out.diffSummary?.resolvedCount).toBe(1);
    expect(out.diffSummary?.conflictCount).toBe(0);
    expect(out.diffSummary?.scopeCreepCount).toBe(0);
    expect(
      out.diffSummary?.changes.some(
        (c) => c.status === 'scope_creep' || c.status === 'conflict'
      )
    ).toBe(false);
  });

  it('auto-drops raw message transcript in Tier 2 (3,800–6,500 chars) and sets warning flag', () => {
    const sample = createSampleResult();
    const hugeTranscript = generateHighEntropyText(4800, 42);
    const tier2Candidate: BriefAnalysisResult = {
      ...sample,
      rawInput: hugeTranscript,
      clauses: [
        {
          id: 1,
          text: hugeTranscript.slice(0, 100),
          startOffset: 0,
          endOffset: 100,
        },
      ],
      vagueHits: [],
    };

    const encoded = encodeBriefForShare(tier2Candidate, {
      mode: 'client_safe',
      baseUrl: 'https://briefready.app/',
    });

    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    expect(encoded.originalLength).toBeGreaterThanOrEqual(SHARE_URL_TIER1_MAX);
    expect(encoded.tier).toBe(2);
    expect(encoded.transcriptTrimmed).toBe(true);
    expect(encoded.length).toBeLessThanOrEqual(SHARE_URL_TIER2_MAX);
    expect(encoded.warning).toBeTruthy();

    const decoded = decodeBriefFromHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.transcriptTrimmed).toBe(true);
    expect(decoded.data.result.rawInput).toBe('');
    expect(decoded.data.result.clauses).toEqual([]);
    // Structured scope & open questions remain intact
    expect(decoded.data.result.requirements.length).toBeGreaterThan(0);
    expect(decoded.data.result.questions.length).toBeGreaterThan(0);
  });

  it('blocks link generation in Tier 3 (>6,500 chars even without transcript) and advises PDF export', () => {
    const sample = createSampleResult();
    const massiveRequirements: ExtractedRequirement[] = Array.from(
      { length: 160 },
      (_, idx) => ({
        id: `req-heavy-${idx}`,
        category: 'Feature',
        status: 'Confirmed',
        statement: `Feature ${idx}: ${generateHighEntropyText(72, 1000 + idx * 31)}`,
        clause_ids: [],
        quotes: [],
        assumption_audit_passed: true,
      })
    );

    const tier3Candidate: BriefAnalysisResult = {
      ...sample,
      rawInput: '',
      clauses: [],
      requirements: massiveRequirements,
    };

    const encoded = encodeBriefForShare(tier3Candidate, {
      mode: 'client_safe',
      baseUrl: 'https://briefready.app/',
    });

    expect(encoded.ok).toBe(false);
    if (encoded.ok) return;

    expect(encoded.tier).toBe(3);
    expect(encoded.length).toBeGreaterThan(SHARE_URL_TIER2_MAX);
    expect(encoded.error).toMatch(/pdf/i);
  });

  it('returns typed errors for missing, empty, truncated, corrupted, and invalid-schema hashes', () => {
    // 1. Missing #b= prefix
    const missing = decodeBriefFromHash('#other=123');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('missing_hash');

    // 2. Empty payload
    const empty = decodeBriefFromHash('#b=');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe('empty_payload');

    // 3. Truncated valid share hash (simulates messaging app cutting off long URL)
    const sample = createSampleResult();
    const encoded = encodeBriefForShare(sample, { mode: 'full_audit' });
    expect(encoded.ok).toBe(true);
    if (encoded.ok) {
      const truncated = encoded.hash.slice(
        0,
        Math.floor(encoded.hash.length * 0.45)
      );
      const truncatedResult = decodeBriefFromHash(truncated);
      expect(truncatedResult.ok).toBe(false);
      if (!truncatedResult.ok) {
        expect(['decompression_failed', 'invalid_json']).toContain(
          truncatedResult.error.code
        );
      }
    }

    // 4. Valid compression of non-JSON garbage
    const notJsonHash = `#b=${compressToEncodedURIComponent('not valid json {{{')}`;
    const invalidJson = decodeBriefFromHash(notJsonHash);
    expect(invalidJson.ok).toBe(false);
    if (!invalidJson.ok) expect(invalidJson.error.code).toBe('invalid_json');

    // 5. Unsupported payload version
    const badVersionHash = `#b=${compressToEncodedURIComponent(
      JSON.stringify({ v: 99, m: 'c', t: 0 })
    )}`;
    const badVersion = decodeBriefFromHash(badVersionHash);
    expect(badVersion.ok).toBe(false);
    if (!badVersion.ok) {
      expect(badVersion.error.code).toBe('unsupported_version');
    }

    // 6. Invalid schema (unknown preset / out-of-bounds clause offsets)
    const badSchemaHash = `#b=${compressToEncodedURIComponent(
      JSON.stringify({
        v: SHARE_PAYLOAD_VERSION,
        m: 'c',
        t: 0,
        s: '2026-12-15T00:00:00.000Z',
        p: 'nonexistent_preset',
        reqs: [],
        md: [],
        del: [],
        qs: [],
        cl: [50, 1, 1, 2, 0, 1, 0],
        mt: { m: 0, u: 'test', a: '2026-12-15T00:00:00.000Z' },
      })
    )}`;
    const badSchema = decodeBriefFromHash(badSchemaHash);
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) expect(badSchema.error.code).toBe('invalid_schema');
  });
});