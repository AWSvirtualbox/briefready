import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST } from '@/app/api/analyze/route';
import {
  computeTurnMerge,
  verifyVerbatimEvidenceQuote,
} from '@/lib/diffEngine';
import { runOfflineFallback, runOfflineMergeFallback } from '@/lib/fallback';
import { tokenizeClauses } from '@/lib/tokenizer';
import type { BriefAnalysisResult } from '@/lib/types';

function makeJsonRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('BriefReady Multi-Turn Client-Reply Merge Engine & Visual Diff', () => {
  const originalMockAi = process.env.MOCK_AI;

  beforeEach(() => {
    process.env.MOCK_AI = 'true';
  });

  afterEach(() => {
    if (originalMockAi === undefined) {
      delete process.env.MOCK_AI;
    } else {
      process.env.MOCK_AI = originalMockAi;
    }
  });

  it('computes a positive deterministic readiness score delta and anchors verbatim quotes on Turn 1 -> Turn 2 resolution', () => {
    const turn1Brief =
      'Hi, we need a modern website for our dental clinic with a services page and contact form. Budget is ₹25,000.';
    const turn1 = runOfflineFallback(turn1Brief, 'marketing_site', {
      mode: 'mock',
    });

    expect(turn1.clarity.score).toBeLessThan(40);
    expect(turn1.missingDecisions.some((m) => !m.isResolved)).toBe(true);

    const turn2Reply =
      'Target launch date is 25 Jan 2027. We have 4 pages total: Home, Services, About, and Contact. Form inquiries should go to email clinic@example.com. We will provide logo and photos, and look should match https://smilecare.example.com.';

    const { mergedResult, diffSummary, turn } = computeTurnMerge({
      previousAudit: turn1,
      clientReply: turn2Reply,
    });

    expect(turn.turnNumber).toBe(2);
    expect(mergedResult.turnNumber).toBe(2);
    expect(diffSummary.turnNumber).toBe(2);
    expect(diffSummary.previousScore).toBe(turn1.clarity.score);
    expect(diffSummary.newScore).toBe(mergedResult.clarity.score);
    expect(diffSummary.scoreDelta).toBe(
      mergedResult.clarity.score - turn1.clarity.score
    );
    expect(diffSummary.scoreDelta).toBeGreaterThanOrEqual(40);
    expect(diffSummary.resolvedCount).toBeGreaterThanOrEqual(5);

    const resolvedChanges = diffSummary.changes.filter(
      (c) => c.status === 'resolved'
    );
    expect(resolvedChanges.length).toBeGreaterThanOrEqual(5);

    // Every resolved diff item must carry an exact verbatim substring from the Turn 2 reply
    for (const change of resolvedChanges) {
      expect(change.evidenceQuote).toBeTruthy();
      expect(turn2Reply.includes(change.evidenceQuote!)).toBe(true);
    }

    // Resolved questions collapse cleanly while keeping verbatim evidence
    const resolvedQuestions = mergedResult.questions.filter(
      (q) => q.resolutionStatus === 'resolved'
    );
    expect(resolvedQuestions.length).toBeGreaterThan(0);
    for (const q of resolvedQuestions) {
      expect(q.resolvedInTurn).toBe(2);
      expect(q.evidenceQuote).toBeTruthy();
      expect(turn2Reply.includes(q.evidenceQuote!)).toBe(true);
    }
  });

  it('treats Hinglish deferred asset promises ("Friday tak logo de dunga") as partial and does not falsely resolve launch deadline', () => {
    const turn1Brief =
      'Need a website for my bakery with a menu page and contact form.';
    const turn1 = runOfflineFallback(turn1Brief, 'general', { mode: 'mock' });

    const hinglishReply = 'Friday tak logo de dunga';
    const merged = runOfflineMergeFallback(turn1, hinglishReply, {
      mode: 'mock',
    });

    expect(merged.diffSummary).toBeDefined();
    expect(merged.diffSummary!.partialCount).toBe(1);
    expect(merged.diffSummary!.resolvedCount).toBe(0);

    // Content ownership must stay unresolved with `partial` status and exact Hinglish quote
    const contentDecision = merged.missingDecisions.find(
      (m) => m.pillarKey === 'content_owner'
    );
    expect(contentDecision).toBeDefined();
    expect(contentDecision!.isResolved).toBe(false);
    expect(contentDecision!.resolutionStatus).toBe('partial');
    expect(contentDecision!.evidenceQuote).toBe('Friday tak logo de dunga');

    // "Friday" in an asset promise must NOT satisfy the project launch `deadline` pillar
    const deadlineDecision = merged.missingDecisions.find(
      (m) => m.pillarKey === 'deadline'
    );
    expect(deadlineDecision).toBeDefined();
    expect(deadlineDecision!.isResolved).toBe(false);
    expect(deadlineDecision!.resolutionStatus).toBe('still_open');

    // Even if an AI proposal mistakenly marks it resolved, deterministic guardrails downgrade it to partial
    const guardedAgainstAiOverreach = computeTurnMerge({
      previousAudit: turn1,
      clientReply: hinglishReply,
      aiProposedMerge: {
        resolutions: [
          {
            targetPillarKey: 'content_owner',
            status: 'resolved',
            summary: 'Client will provide logo',
            resolvedValue: 'Logo by Friday',
            evidenceQuote: 'Friday tak logo de dunga',
            replyClauseIds: [1],
          },
          {
            targetPillarKey: 'deadline',
            status: 'resolved',
            summary: 'Friday deadline',
            resolvedValue: 'Friday',
            evidenceQuote: 'Friday tak logo de dunga',
            replyClauseIds: [1],
          },
        ],
      },
    });

    const guardedContent =
      guardedAgainstAiOverreach.mergedResult.missingDecisions.find(
        (m) => m.pillarKey === 'content_owner'
      );
    const guardedDeadline =
      guardedAgainstAiOverreach.mergedResult.missingDecisions.find(
        (m) => m.pillarKey === 'deadline'
      );
    expect(guardedContent!.isResolved).toBe(false);
    expect(guardedContent!.resolutionStatus).toBe('partial');
    expect(guardedDeadline!.isResolved).toBe(false);
  });

  it('keeps ignored Turn 1 blockers open in both missingDecisions, diffSummary, and client questions', () => {
    const turn1Brief = 'We want an online store for handmade soaps.';
    const turn1 = runOfflineFallback(turn1Brief, 'ecommerce', {
      mode: 'mock',
    });

    // Reply only answers payment gateway and shipping rules, ignoring deadline, pages, catalog, content, and hosting
    const partialReply =
      'We will use Razorpay with KYC approved, and flat-rate shipping via Shiprocket with COD enabled.';
    const merged = runOfflineMergeFallback(turn1, partialReply, {
      mode: 'mock',
    });

    const paymentDecision = merged.missingDecisions.find(
      (m) => m.pillarKey === 'payment_gateway'
    );
    const shippingDecision = merged.missingDecisions.find(
      (m) => m.pillarKey === 'shipping_rules'
    );
    expect(paymentDecision?.isResolved).toBe(true);
    expect(paymentDecision?.resolutionStatus).toBe('resolved');
    expect(shippingDecision?.isResolved).toBe(true);
    expect(shippingDecision?.resolutionStatus).toBe('resolved');

    const ignoredKeys = [
      'deadline',
      'pages_scope',
      'core_features',
      'content_owner',
      'definition_of_done',
      'catalog_inventory',
    ];
    for (const key of ignoredKeys) {
      const decision = merged.missingDecisions.find((m) => m.pillarKey === key);
      expect(decision).toBeDefined();
      expect(decision!.isResolved).toBe(false);
      expect(decision!.resolutionStatus).toBe('still_open');
    }

    expect(merged.diffSummary!.stillOpenCount).toBe(ignoredKeys.length);
    const openQuestions = merged.questions.filter(
      (q) => q.resolutionStatus !== 'resolved'
    );
    expect(openQuestions.length).toBeGreaterThanOrEqual(4);
    expect(
      openQuestions.every((q) => q.resolutionStatus === 'still_open')
    ).toBe(true);
  });

  it('flags unpriced "admin dashboard" added in Turn 2 as scope_creep without inflating confirmed scope', () => {
    const turn1Brief =
      'Need a 4-page clinic website (Home, About, Services, Contact) with a contact form. Budget is ₹20,000.';
    const turn1 = runOfflineFallback(turn1Brief, 'marketing_site', {
      mode: 'mock',
    });

    const turn2Reply =
      'Launch date is 15 Feb 2027. Also please add an admin dashboard so our receptionist can manage everything.';
    const merged = runOfflineMergeFallback(turn1, turn2Reply, {
      mode: 'mock',
    });

    expect(merged.diffSummary).toBeDefined();
    expect(merged.diffSummary!.scopeCreepCount).toBe(1);

    const creepChange = merged.diffSummary!.changes.find(
      (c) => c.status === 'scope_creep'
    );
    expect(creepChange).toBeDefined();
    expect(creepChange!.title).toMatch(/Admin Dashboard/i);
    expect(creepChange!.evidenceQuote).toBe(
      'Also please add an admin dashboard so our receptionist can manage everything.'
    );
    expect(turn2Reply.includes(creepChange!.evidenceQuote!)).toBe(true);

    // Must be quarantined in Unclear with isScopeCreep=true, never silently Confirmed
    const creepReq = merged.requirements.find((r) => r.isScopeCreep);
    expect(creepReq).toBeDefined();
    expect(creepReq!.status).toBe('Unclear');
    expect(creepReq!.addedInTurn).toBe(2);

    // Follow-up questions must include a P1 add-on vs Phase 2 question
    const creepQuestion = merged.questions.find(
      (q) => q.resolutionStatus === 'scope_creep'
    );
    expect(creepQuestion).toBeDefined();
    expect(creepQuestion!.priority).toBe('P1');
    expect(creepQuestion!.question).toMatch(/admin dashboard/i);

    // Conversely, if the client increases budget in the same reply, do not flag unpriced scope creep
    const paidAddonReply =
      'Also please add an admin dashboard, we can increase the budget to ₹35,000.';
    const paidMerged = runOfflineMergeFallback(turn1, paidAddonReply, {
      mode: 'mock',
    });
    expect(paidMerged.diffSummary!.scopeCreepCount).toBe(0);
  });

  it('detects lowered budget conflicts and rejects paraphrased AI evidence quotes', () => {
    const turn1Brief =
      'Need a 5-page business website with contact form. Budget is ₹30,000.';
    const turn1 = runOfflineFallback(turn1Brief, 'general', { mode: 'mock' });

    const conflictReply =
      'Actually our budget is ₹15,000 max now, and launch by 10 March 2027.';
    const merged = runOfflineMergeFallback(turn1, conflictReply, {
      mode: 'mock',
    });

    expect(merged.diffSummary!.conflictCount).toBe(1);
    const budgetConflict = merged.diffSummary!.changes.find(
      (c) => c.status === 'conflict'
    );
    expect(budgetConflict).toBeDefined();
    expect(budgetConflict!.previousValue).toBe('₹30,000');
    expect(budgetConflict!.newValue).toBe('₹15,000');

    // Verify strict verbatim quote checker drops paraphrased strings lacking clause fallback
    const replyClauses = tokenizeClauses(conflictReply);
    const rejectedParaphrase = verifyVerbatimEvidenceQuote(
      'The client reduced the budget to fifteen thousand rupees',
      conflictReply,
      replyClauses
    );
    expect(rejectedParaphrase).toBeNull();
  });

  it('supports Turn 2+ merge via /api/analyze and supports multi-turn Turn 1 -> Turn 2 -> Turn 3 chaining', async () => {
    const turn1Res = await POST(
      makeJsonRequest({
        rawInput:
          'Need a landing page for my fitness studio with a free trial form.',
        presetId: 'marketing_site',
      })
    );
    expect(turn1Res.status).toBe(200);
    const turn1Audit = (await turn1Res.json()) as BriefAnalysisResult;

    const turn2Res = await POST(
      makeJsonRequest({
        rawInput:
          'Launch on 20 Feb 2027. Trial form inquiries should go to email coach@fitstudio.in.',
        presetId: 'marketing_site',
        previousAudit: turn1Audit,
        turnNumber: 2,
      })
    );
    expect(turn2Res.status).toBe(200);
    const turn2Audit = (await turn2Res.json()) as BriefAnalysisResult;

    expect(turn2Audit.turnNumber).toBe(2);
    expect(turn2Audit.diffSummary).toBeDefined();
    expect(turn2Audit.diffSummary!.scoreDelta).toBeGreaterThan(0);

    // Chain Turn 3 onto Turn 2
    const turn3Res = await POST(
      makeJsonRequest({
        rawInput:
          'Single page only. We will provide logo and photos, and look should match https://fitstudio.example.com.',
        presetId: 'marketing_site',
        previousAudit: turn2Audit,
      })
    );
    expect(turn3Res.status).toBe(200);
    const turn3Audit = (await turn3Res.json()) as BriefAnalysisResult;

    expect(turn3Audit.turnNumber).toBe(3);
    expect(turn3Audit.clarity.score).toBeGreaterThan(turn2Audit.clarity.score);

    // Reject malformed previousAudit payload with HTTP 400
    const badMergeRes = await POST(
      makeJsonRequest({
        rawInput: 'Launch on 20 Feb 2027.',
        presetId: 'general',
        previousAudit: { invalid: true },
      })
    );
    expect(badMergeRes.status).toBe(400);
  });
});