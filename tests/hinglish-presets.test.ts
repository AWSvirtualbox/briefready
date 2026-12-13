import { describe, expect, it } from 'vitest';
import { runOfflineFallback } from '@/lib/fallback';
import { applyGuardrails, calculateClarityScore } from '@/lib/guardrail';
import {
  analyzeHinglishBrief,
  detectHinglishPendingCues,
  formatHinglishSignalsForPrompt,
  mergeVagueHits,
  parseInrBudgets,
  stripWhatsAppHeaders,
  stripWhatsAppMetadata,
} from '@/lib/hinglish';
import { inferPresetFromText, inferPresetWithScores } from '@/lib/inferPreset';
import {
  getPresetById,
  isPillarSatisfied,
  resolveActivePillars,
} from '@/lib/presets';
import {
  createCustomPillar,
  getActivePillarsForPreset,
  isPresetCustomized,
  loadPresetStoreWithStatus,
  PRESET_STORE_KEY,
  resetPresetPillars,
  savePresetPillars,
  type StorageLike,
} from '@/lib/presetStore';
import { normalizeInput, scanVagueTerms, tokenizeClauses } from '@/lib/tokenizer';
import type { ExtractedRequirement, MissingDecision } from '@/lib/types';

function createMemoryStorage(
  initial: Record<string, string> = {}
): StorageLike & { dump: () => Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

const HINGLISH_CLINIC_WHATSAPP_BRIEF = [
  'Forwarded',
  '[13/12/26, 9:15 PM] Dr. Deshmukh: Bhai ek clinic website chahiye Pune me physiotherapy aur rehab ke liye.',
  '[13/12/26, 9:16 PM] Dr. Deshmukh: Patients online slot booking kar sake aur ₹500 consultation fee Razorpay/UPI se pay kar sake, par Razorpay KYC abhi pending hai.',
  '[13/12/26, 9:17 PM] Dr. Deshmukh: WhatsApp aur PDF confirmation chahiye, aur shayad Marathi language toggle bhi if possible.',
  '[13/12/26, 9:18 PM] Dr. Deshmukh: Clinic photos aur logo kal tak bhej dunga, abhi ready nahi hai.',
  '[13/12/26, 9:19 PM] Dr. Deshmukh: Budget 15k-18k hai aur launch jaldi chahiye.',
].join('\n');

describe('Hinglish & WhatsApp Pre-Scanner (src/lib/hinglish.ts)', () => {
  it('strips WhatsApp timestamps, sender prefixes, and forwarded headers without mangling inline timings', () => {
    const raw = [
      'Forwarded',
      '[13/12/26, 9:15 PM] Dr. Deshmukh: Clinic timing 10 AM to 7 PM rahega.',
      '13/12/2026, 9:16 pm - ~Reception: Slot booking chahiye.',
      '<Media omitted>',
    ].join('\n');

    const { cleanedText, hadWhatsAppNoise } = stripWhatsAppMetadata(raw);

    expect(hadWhatsAppNoise).toBe(true);
    expect(cleanedText).toContain('Clinic timing 10 AM to 7 PM rahega.');
    expect(cleanedText).toContain('Slot booking chahiye.');
    expect(cleanedText).not.toContain('Forwarded');
    expect(cleanedText).not.toContain('Dr. Deshmukh:');
    expect(cleanedText).not.toContain('<Media omitted>');
    expect(stripWhatsAppHeaders(raw)).toBe(cleanedText);
  });

  it('parses INR ranges, fees, and lakh shorthand while ignoring non-INR currency and non-money units', () => {
    const parsed = parseInrBudgets(
      'Budget 15k-18k hai, consultation fee ₹500 rahegi, aur phase 2 ke liye 1.2L tak ja sakte hai. Also 4k video and 10k users, plus $2,500 reference.'
    );

    expect(parsed).toHaveLength(3);

    const range = parsed.find((b) => b.minInr === 15_000 && b.maxInr === 18_000);
    const fee = parsed.find((b) => b.minInr === 500 && b.maxInr === 500);
    const lakh = parsed.find((b) => b.minInr === 120_000 && b.maxInr === 120_000);

    expect(range).toBeDefined();
    expect(range?.formatted).toBe('₹15,000–₹18,000');
    expect(range?.kind).toBe('project_budget');

    expect(fee).toBeDefined();
    expect(fee?.formatted).toBe('₹500');
    expect(fee?.kind).toBe('fee_or_price');

    expect(lakh).toBeDefined();
    expect(lakh?.formatted).toBe('₹1,20,000');
    expect(lakh?.kind).toBe('project_budget');
  });

  it('detects Hinglish pending-asset, KYC, and vague urgency cues with exact offsets', () => {
    const normalized = normalizeInput(HINGLISH_CLINIC_WHATSAPP_BRIEF);
    const clauses = tokenizeClauses(normalized);
    const signals = analyzeHinglishBrief(clauses);

    expect(signals.hasHinglish).toBe(true);
    expect(signals.hadWhatsAppNoise).toBe(true);

    const pendingCues = detectHinglishPendingCues(clauses);
    const categories = new Set(pendingCues.map((c) => c.category));
    expect(categories.has('kyc_payment')).toBe(true);
    expect(categories.has('assets_content')).toBe(true);

    // Verify exact character-offset slicing on Hinglish vague hits
    for (const hit of signals.extraVagueHits) {
      expect(normalized.slice(hit.startOffset, hit.endOffset)).toBe(hit.term);
    }

    const vagueCategories = new Set(signals.extraVagueHits.map((h) => h.category));
    expect(vagueCategories.has('vague_urgency')).toBe(true);
    expect(vagueCategories.has('conditional')).toBe(true);

    const promptNotes = formatHinglishSignalsForPrompt(signals);
    expect(promptNotes).toContain('₹15,000–₹18,000');
    expect(promptNotes).toContain('₹500');
    expect(promptNotes).toContain('Pending client assets');
  });
});

describe('Weighted Domain Intent Classifier (src/lib/inferPreset.ts)', () => {
  it('classifies Hinglish clinic booking brief with Razorpay/UPI as service_booking and NEVER ecommerce', () => {
    const inferred = inferPresetWithScores(HINGLISH_CLINIC_WHATSAPP_BRIEF);

    expect(inferred.presetId).toBe('service_booking');
    expect(inferred.scores.service_booking).toBeGreaterThan(0);
    expect(inferred.scores.ecommerce).toBe(0);
  });

  it('never classifies a salon/doctor consultation brief as ecommerce just because payment keywords appear', () => {
    const salonBrief =
      'Need appointment booking website for our hair salon in Mumbai. Customers should pay ₹300 advance via UPI or Razorpay payment gateway to confirm slots.';
    expect(inferPresetFromText(salonBrief)).toBe('service_booking');
  });

  it('still accurately classifies real e-commerce, web app, and marketing briefs', () => {
    const ecomBrief =
      'Launching an online store for handmade kurtis with 200 SKUs, shopping cart, Razorpay UPI, COD, and Shiprocket shipping.';
    const saasBrief =
      'Building a SaaS web app MVP with Google OAuth login, user roles, client portal dashboard, and admin panel.';
    const marketingBrief =
      'Need a clean company website and landing page for our architecture firm with about page, gallery, and contact form.';

    expect(inferPresetFromText(ecomBrief)).toBe('ecommerce');
    expect(inferPresetFromText(saasBrief)).toBe('web_app_mvp');
    expect(inferPresetFromText(marketingBrief)).toBe('marketing_site');
  });
});

describe('Service & Booking Audit Parity (Normal Guardrail & Offline Fallback Modes)', () => {
  it('handles Hinglish clinic brief cleanly in offline fallback mode with zero false pillar resolutions', () => {
    const inferredPreset = inferPresetFromText(HINGLISH_CLINIC_WHATSAPP_BRIEF);
    expect(inferredPreset).toBe('service_booking');

    const result = runOfflineFallback(
      HINGLISH_CLINIC_WHATSAPP_BRIEF,
      inferredPreset
    );

    expect(result.presetId).toBe('service_booking');
    expect(result.hinglishSignals?.hasHinglish).toBe(true);
    expect(result.hinglishSignals?.budgets.length).toBeGreaterThanOrEqual(2);

    // Exact offset integrity on all clauses & vague hits
    for (const clause of result.clauses) {
      expect(result.rawInput.slice(clause.startOffset, clause.endOffset)).toBe(
        clause.text
      );
    }
    for (const hit of result.vagueHits) {
      expect(result.rawInput.slice(hit.startOffset, hit.endOffset)).toBe(
        hit.term
      );
    }

    // Pending Razorpay KYC & pending photos MUST NOT satisfy payment_gateway or content_owner
    const missingKeys = new Set(result.missingDecisions.map((m) => m.pillarKey));
    expect(missingKeys.has('payment_gateway')).toBe(true);
    expect(missingKeys.has('content_owner')).toBe(true);
    expect(missingKeys.has('booking_rules')).toBe(true);
    expect(missingKeys.has('deadline')).toBe(true);
    expect(missingKeys.has('client_dependency_payment_account_access')).toBe(
      true
    );

    // Hinglish vague urgency ("jaldi chahiye") must never leak into Confirmed Timeline
    expect(
      result.requirements.some(
        (r) => r.category === 'Timeline' && r.status === 'Confirmed'
      )
    ).toBe(false);

    // Tentative Marathi toggle ("shayad ... if possible") must go to Needs_User_Call
    const marathiReq = result.requirements.find((r) =>
      /marathi/i.test(r.statement)
    );
    expect(marathiReq?.status).toBe('Needs_User_Call');
  });

  it('enforces the exact same rubric inside applyGuardrails (live AI post-processor path)', () => {
    const normalized = normalizeInput(HINGLISH_CLINIC_WHATSAPP_BRIEF);
    const clauses = tokenizeClauses(normalized);
    const hinglishSignals = analyzeHinglishBrief(clauses);
    const vagueHits = mergeVagueHits(
      scanVagueTerms(clauses),
      hinglishSignals.extraVagueHits
    );

    const kycClause = clauses.find((c) => /razorpay kyc/i.test(c.text));
    const photosClause = clauses.find((c) => /photos aur logo/i.test(c.text));
    const budgetClause = clauses.find((c) => /15k-18k/i.test(c.text));

    expect(kycClause).toBeDefined();
    expect(photosClause).toBeDefined();
    expect(budgetClause).toBeDefined();

    // Simulate an over-eager Pass 1 LLM falsely claiming payment_gateway & content_owner are Confirmed
    const guarded = applyGuardrails({
      presetId: 'service_booking',
      hinglishSignals,
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Feature',
          pillarKey: 'payment_gateway',
          status: 'Confirmed',
          statement: 'Razorpay/UPI ₹500 consultation fee payment',
          clause_ids: [kycClause!.id],
        },
        {
          category: 'Responsibility',
          pillarKey: 'content_owner',
          status: 'Confirmed',
          statement: 'Client will provide clinic photos and logo',
          clause_ids: [photosClause!.id],
        },
        {
          category: 'Timeline',
          pillarKey: 'deadline',
          status: 'Confirmed',
          statement: 'Launch soon',
          clause_ids: [budgetClause!.id],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [],
      auditLog: [],
    });

    // Guardrail must reject pending KYC & pending photos from resolving those pillars
    const missingKeys = new Set(guarded.missingDecisions.map((m) => m.pillarKey));
    expect(missingKeys.has('payment_gateway')).toBe(true);
    expect(missingKeys.has('content_owner')).toBe(true);
    expect(missingKeys.has('deadline')).toBe(true);
    expect(missingKeys.has('booking_rules')).toBe(true);
    expect(missingKeys.has('confirmations_reminders')).toBe(true);

    // Direct isPillarSatisfied checks for pending cues
    expect(
      isPillarSatisfied(
        'payment_gateway',
        'Razorpay/UPI se pay kar sake, par Razorpay KYC abhi pending hai'
      )
    ).toBe(false);
    expect(
      isPillarSatisfied(
        'content_owner',
        'Client will share photos and logo, abhi ready nahi hai'
      )
    ).toBe(false);
  });
});

describe('Custom Scoping Pillar Presets & Corrupted localStorage Recovery (src/lib/presetStore.ts)', () => {
  it('recovers safely from corrupted JSON, wrong schema versions, and all-disabled pillars', () => {
    // 1. Corrupted JSON string
    const badJsonStorage = createMemoryStorage({
      [PRESET_STORE_KEY]: '{not valid json!!!',
    });
    const r1 = loadPresetStoreWithStatus(badJsonStorage);
    expect(r1.recovered).toBe(true);
    expect(r1.store.presets).toEqual({});
    expect(badJsonStorage.getItem(PRESET_STORE_KEY)).toBeNull();

    // 2. Wrong version number
    const wrongVerStorage = createMemoryStorage({
      [PRESET_STORE_KEY]: JSON.stringify({
        version: 99,
        presets: { general: [] },
      }),
    });
    const r2 = loadPresetStoreWithStatus(wrongVerStorage);
    expect(r2.recovered).toBe(true);
    expect(r2.store.presets).toEqual({});

    // 3. Valid version but all pillars disabled for a preset -> drops invalid preset entry
    const defaults = getPresetById('service_booking').pillars.map((p) => ({
      ...p,
      enabled: false,
    }));
    const allDisabledStorage = createMemoryStorage({
      [PRESET_STORE_KEY]: JSON.stringify({
        version: 1,
        presets: {
          service_booking: defaults,
          unknown_preset: defaults,
        },
        updatedAt: '2026-12-13T00:00:00.000Z',
      }),
    });
    const r3 = loadPresetStoreWithStatus(allDisabledStorage);
    expect(r3.recovered).toBe(true);
    expect(r3.store.presets.service_booking).toBeUndefined();
    expect(
      getActivePillarsForPreset('service_booking', r3.store).length
    ).toBe(getPresetById('service_booking').pillars.length);
  });

  it('persists custom pillars, weights, toggles, and resets cleanly to defaults', () => {
    const storage = createMemoryStorage();
    const basePillars = getPresetById('service_booking').pillars;

    const marathiPillar = createCustomPillar(
      {
        label: 'Marathi & English Translation Ownership',
        description: 'Confirm who provides verified Marathi copy for clinic pages.',
        priority: 'P1',
        weight: 4,
        defaultQuestion:
          'Will you provide the Marathi translations, or should we launch in English first?',
        detectionKeywords: ['marathi copy ready', 'marathi translation provided'],
      },
      basePillars.map((p) => p.key)
    );

    const editedPillars = [
      ...basePillars.map((p) =>
        p.key === 'confirmations_reminders' ? { ...p, enabled: false } : p
      ),
      marathiPillar,
    ];

    const saved = savePresetPillars('service_booking', editedPillars, storage);
    expect(isPresetCustomized('service_booking', saved)).toBe(true);

    // Reload from storage and verify persistence under versioned key
    const reloaded = loadPresetStoreWithStatus(storage);
    expect(reloaded.recovered).toBe(false);
    const active = getActivePillarsForPreset('service_booking', reloaded.store);

    expect(active.some((p) => p.key === marathiPillar.key)).toBe(true);
    expect(active.some((p) => p.key === 'confirmations_reminders')).toBe(false);

    // Offline fallback uses the exact custom pillar rubric
    const analysis = runOfflineFallback(
      HINGLISH_CLINIC_WHATSAPP_BRIEF,
      'service_booking',
      { customPillars: active }
    );
    expect(
      analysis.missingDecisions.some((m) => m.pillarKey === marathiPillar.key)
    ).toBe(true);
    expect(
      analysis.missingDecisions.some(
        (m) => m.pillarKey === 'confirmations_reminders'
      )
    ).toBe(false);

    // Weighted clarity score reflects higher weight on the custom pillar
    const confirmedDummy: ExtractedRequirement[] = [
      {
        id: 'req-1',
        category: 'Feature',
        status: 'Confirmed',
        statement: 'Clinic slot booking',
        clause_ids: [1],
        quotes: ['Clinic slot booking'],
        assumption_audit_passed: true,
      },
    ];
    const resolvedAllExceptCustom: MissingDecision[] = [
      {
        id: `missing-${marathiPillar.key}`,
        pillarKey: marathiPillar.key,
        label: marathiPillar.label,
        value: 'To be confirmed',
        isResolved: false,
        reason: marathiPillar.description,
        priority: 'P1',
      },
    ];
    const resolvedAllExceptWeight1: MissingDecision[] = [
      {
        id: 'missing-deadline',
        pillarKey: 'deadline',
        label: 'Deadline',
        value: 'To be confirmed',
        isResolved: false,
        reason: 'Target date',
        priority: 'P1',
      },
    ];

    const scoreMissingWeight4 = calculateClarityScore(
      confirmedDummy,
      resolvedAllExceptCustom,
      'service_booking',
      active
    );
    const scoreMissingWeight1 = calculateClarityScore(
      confirmedDummy,
      resolvedAllExceptWeight1,
      'service_booking',
      active
    );
    expect(scoreMissingWeight4.score).toBeLessThan(scoreMissingWeight1.score);

    // Resetting restores built-in defaults and cleans storage
    const resetStore = resetPresetPillars('service_booking', storage);
    expect(isPresetCustomized('service_booking', resetStore)).toBe(false);
    expect(storage.getItem(PRESET_STORE_KEY)).toBeNull();
    expect(resolveActivePillars('service_booking').length).toBe(
      getPresetById('service_booking').pillars.length
    );
  });
});