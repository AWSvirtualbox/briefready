import { describe, expect, it } from 'vitest';
import { runOfflineFallback } from '@/lib/fallback';
import { calculateClarityScore } from '@/lib/guardrail';
import { getPresetById, PRESET_LIST } from '@/lib/presets';
import { SAMPLE_BRIEFS } from '@/lib/samples';
import {
  formatIndexedClausesForPrompt,
  MAX_INPUT_CHARS,
  normalizeInput,
  scanVagueTerms,
  tokenizeClauses,
} from '@/lib/tokenizer';
import type { ExtractedRequirement, MissingDecision } from '@/lib/types';

describe('Tokenizer & Indexed Span Grounding', () => {
  it('enforces the 8,000-character input limit constant', () => {
    expect(MAX_INPUT_CHARS).toBe(8000);
  });

  it('guarantees exact character-offset slicing across messy multi-line input', () => {
    const raw =
      'Hey bro!! Need a website for our bakery.\r\n\r\n' +
      '- Home page + Menu + WhatsApp order button\r\n' +
      '- Make it modern, clean, and premium\r\n' +
      'Launch ASAP before Diwali; maybe add blog later if budget allows.';

    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);

    expect(clauses.length).toBeGreaterThanOrEqual(4);

    clauses.forEach((clause, index) => {
      expect(clause.id).toBe(index + 1);
      expect(clause.startOffset).toBeGreaterThanOrEqual(0);
      expect(clause.endOffset).toBeGreaterThan(clause.startOffset);
      expect(clause.endOffset).toBeLessThanOrEqual(normalized.length);
      expect(normalized.slice(clause.startOffset, clause.endOffset)).toBe(clause.text);
    });
  });

  it('formats sequential [C#] prompt blocks preserving verbatim clause text', () => {
    const normalized = normalizeInput('Build a 3-page site. Launch on 20 Dec.');
    const clauses = tokenizeClauses(normalized);
    const formatted = formatIndexedClausesForPrompt(clauses);

    for (const clause of clauses) {
      expect(formatted).toContain(`[C${clause.id}]`);
      expect(formatted).toContain(clause.text);
    }
  });

  it('detects vague urgency, subjective design, ambiguous scope, and conditional phrasing with valid offsets', () => {
    const normalized = normalizeInput(
      'Make it modern and sleek like Apple, etc. Launch ASAP. Maybe add dark mode if possible.'
    );
    const clauses = tokenizeClauses(normalized);
    const clauseIds = new Set(clauses.map((c) => c.id));
    const hits = scanVagueTerms(clauses);

    expect(hits.length).toBeGreaterThan(0);

    for (const hit of hits) {
      expect(clauseIds.has(hit.clauseId)).toBe(true);
      expect(hit.startOffset).toBeGreaterThanOrEqual(0);
      expect(hit.endOffset).toBeGreaterThan(hit.startOffset);
      expect(hit.endOffset).toBeLessThanOrEqual(normalized.length);
      expect(hit.riskHint.trim().length).toBeGreaterThan(0);
    }

    const categories = new Set(hits.map((h) => h.category));
    expect(categories.has('vague_urgency')).toBe(true);
    expect(categories.has('conditional')).toBe(true);
  });
});

describe('Deterministic Guardrails & Zero-Hallucination Invariants', () => {
  it('maintains 0% invalid clause_ids and 100% verbatim quote grounding across all sample briefs', () => {
    for (const sample of SAMPLE_BRIEFS) {
      const result = runOfflineFallback(sample.rawText, sample.presetId);
      const clauseMap = new Map(result.clauses.map((c) => [c.id, c.text]));

      // Every clause must slice cleanly from result.rawInput
      for (const clause of result.clauses) {
        expect(result.rawInput.slice(clause.startOffset, clause.endOffset)).toBe(clause.text);
      }

      // Every requirement must reference valid clause IDs and verbatim quotes only
      for (const req of result.requirements) {
        expect(req.clause_ids.length).toBeGreaterThan(0);
        for (const cid of req.clause_ids) {
          expect(clauseMap.has(cid)).toBe(true);
        }
        for (const quote of req.quotes) {
          expect(quote.trim().length).toBeGreaterThan(0);
          const groundedInBoundClause = req.clause_ids.some((cid) =>
            Boolean(clauseMap.get(cid)?.includes(quote))
          );
          expect(groundedInBoundClause).toBe(true);
        }
        if (req.status === 'Unclear' || req.status === 'Needs_User_Call') {
          expect(req.risk_note && req.risk_note.trim().length > 0).toBe(true);
        }
      }

      // Every deliverable with clause pointers must only reference valid clause IDs
      for (const deliv of result.deliverables) {
        for (const cid of deliv.clause_ids) {
          expect(clauseMap.has(cid)).toBe(true);
        }
      }
    }
  });

  it('blocks vague deadlines from ever entering Confirmed status', () => {
    const vagueDeadlineInput =
      'We need a marketing site for our dental clinic. Please deliver ASAP, super urgent, sometime next month works.';
    const result = runOfflineFallback(vagueDeadlineInput, 'marketing_site');

    const confirmedTimelines = result.requirements.filter(
      (r) => r.category === 'Timeline' && r.status === 'Confirmed'
    );
    expect(confirmedTimelines).toHaveLength(0);

    const vagueUrgencyClauseIds = new Set(
      result.vagueHits
        .filter((h) => h.category === 'vague_urgency')
        .map((h) => h.clauseId)
    );
    expect(vagueUrgencyClauseIds.size).toBeGreaterThan(0);
  });

  it('never promotes conditional clauses ("maybe / if possible / might") to Confirmed', () => {
    const conditionalInput =
      'Build a 3-page landing site with a contact form. Maybe add a blog later if budget allows. Possibly integrate WhatsApp chat if possible.';
    const result = runOfflineFallback(conditionalInput, 'marketing_site');

    const conditionalClauseIds = new Set(
      result.vagueHits
        .filter((h) => h.category === 'conditional')
        .map((h) => h.clauseId)
    );
    expect(conditionalClauseIds.size).toBeGreaterThan(0);

    for (const req of result.requirements) {
      const citesConditional = req.clause_ids.some((id) => conditionalClauseIds.has(id));
      if (citesConditional) {
        expect(req.status).not.toBe('Confirmed');
      }
    }
  });

  it('injects 100% of uncovered preset pillars as "To be confirmed" across all 4 presets', () => {
    const ultraVagueInput = 'Need a clean website soon.';

    for (const preset of PRESET_LIST) {
      const result = runOfflineFallback(ultraVagueInput, preset.id);

      const confirmedPillars = new Set(
        result.requirements
          .filter((r) => r.status === 'Confirmed' && r.pillarKey)
          .map((r) => r.pillarKey)
      );
      const missingPillars = new Set(result.missingDecisions.map((m) => m.pillarKey));

      for (const pillar of preset.pillars) {
        const isAccountedFor =
          confirmedPillars.has(pillar.key) || missingPillars.has(pillar.key);
        expect(isAccountedFor).toBe(true);
      }

      for (const missing of result.missingDecisions) {
        expect(missing.value).toBe('To be confirmed');
        expect(missing.isResolved).toBe(false);
      }

      // Must generate prioritized questions for missing decisions
      expect(result.questions.length).toBeGreaterThan(0);
      for (const q of result.questions) {
        expect(['P1', 'P2', 'P3']).toContain(q.priority);
        expect(q.question.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe('Deterministic Clarity Score Math', () => {
  it('returns Low Risk and high score when all preset pillars are confirmed with zero ambiguity', () => {
    const preset = getPresetById('marketing_site');
    const allConfirmed: ExtractedRequirement[] = preset.pillars.map((pillar, i) => ({
      id: `req-${i + 1}`,
      category: 'Deliverable',
      pillarKey: pillar.key,
      status: 'Confirmed',
      statement: `Confirmed ${pillar.label}`,
      clause_ids: [i + 1],
      quotes: [`Confirmed ${pillar.label}`],
      assumption_audit_passed: true,
    }));

    const clarity = calculateClarityScore(allConfirmed, [], 'marketing_site');

    expect(clarity.score).toBeGreaterThanOrEqual(80);
    expect(clarity.score).toBeLessThanOrEqual(100);
    expect(clarity.riskLevel).toBe('Low Risk');
    expect(clarity.confirmedPillars).toBe(preset.pillars.length);
    expect(clarity.totalPillars).toBe(preset.pillars.length);
    expect(clarity.missingBlockers).toBe(0);
    expect(clarity.unclearCount).toBe(0);
    expect(clarity.pendingTriageCount).toBe(0);
  });

  it('returns High Scope Creep Risk when pillars are missing and ambiguity/triage items pile up', () => {
    const preset = getPresetById('web_app_mvp');
    const missing: MissingDecision[] = preset.pillars.map((pillar, i) => ({
      id: `miss-${i + 1}`,
      pillarKey: pillar.key,
      label: pillar.label,
      value: 'To be confirmed',
      isResolved: false,
      reason: 'Not mentioned in client message.',
      priority: pillar.priority,
    }));

    const unclearAndTriage: ExtractedRequirement[] = [
      {
        id: 'u-1',
        category: 'Feature',
        status: 'Unclear',
        statement: 'Make it modern and intuitive',
        clause_ids: [1],
        quotes: ['Make it modern and intuitive'],
        risk_note: 'Subjective design adjective',
        assumption_audit_passed: true,
      },
      {
        id: 'u-2',
        category: 'Timeline',
        status: 'Unclear',
        statement: 'Deliver ASAP',
        clause_ids: [2],
        quotes: ['Deliver ASAP'],
        risk_note: 'Vague deadline',
        assumption_audit_passed: true,
      },
      {
        id: 't-1',
        category: 'Feature',
        status: 'Needs_User_Call',
        statement: 'Maybe add Stripe billing later',
        clause_ids: [3],
        quotes: ['Maybe add Stripe billing later'],
        risk_note: 'Conditional scope item',
        assumption_audit_passed: true,
        triage_decision: 'pending',
      },
    ];

    const clarity = calculateClarityScore(unclearAndTriage, missing, 'web_app_mvp');

    expect(clarity.score).toBeGreaterThanOrEqual(0);
    expect(clarity.score).toBeLessThan(50);
    expect(clarity.riskLevel).toBe('High Scope Creep Risk');
    expect(clarity.confirmedPillars).toBe(0);
    expect(clarity.unclearCount).toBe(2);
    expect(clarity.pendingTriageCount).toBe(1);
  });

  it('clamps score strictly to [0, 100] and increases or preserves score when missing decisions are resolved', () => {
    const preset = getPresetById('ecommerce');
    const unresolved: MissingDecision[] = preset.pillars.map((pillar, i) => ({
      id: `m-${i + 1}`,
      pillarKey: pillar.key,
      label: pillar.label,
      value: 'To be confirmed',
      isResolved: false,
      reason: 'Missing',
      priority: pillar.priority,
    }));

    const resolved: MissingDecision[] = unresolved.map((item) => ({
      ...item,
      value: 'Confirmed by client on call',
      isResolved: true,
    }));

    const before = calculateClarityScore([], unresolved, 'ecommerce');
    const after = calculateClarityScore([], resolved, 'ecommerce');

    expect(before.score).toBeGreaterThanOrEqual(0);
    expect(after.score).toBeLessThanOrEqual(100);
    expect(after.score).toBeGreaterThanOrEqual(before.score);

    // Extreme penalty stress test must never drop below 0
    const twentyUnclear: ExtractedRequirement[] = Array.from({ length: 20 }, (_, i) => ({
      id: `stress-${i}`,
      category: 'Feature',
      status: 'Unclear',
      statement: `Ambiguous requirement ${i}`,
      clause_ids: [1],
      quotes: ['Ambiguous'],
      risk_note: 'Vague',
      assumption_audit_passed: true,
    }));
    const stressed = calculateClarityScore(twentyUnclear, unresolved, 'ecommerce');
    expect(stressed.score).toBeGreaterThanOrEqual(0);
    expect(stressed.score).toBeLessThanOrEqual(100);
  });
});