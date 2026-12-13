import { describe, expect, it } from 'vitest';
import {
  formatBriefAsMarkdown,
  formatBriefAsPlainText,
  formatConfirmedScopeAsList,
  formatQuestionsForEmail,
  formatQuestionsForWhatsApp,
} from '@/lib/exporter';
import { runOfflineFallback } from '@/lib/fallback';
import {
  applyGuardrails,
  areDeliverableNamesNearDuplicate,
  calculateClarityScore,
  deduplicateDeliverables,
  DEFAULT_HITL_REASON,
  isClientPrerequisite,
  PENDING_HITL_NOTE,
  sanitizeRiskNote,
} from '@/lib/guardrail';
import {
  doesQuestionCoverPillar,
  getPresetById,
  isPillarSatisfied,
  PRESET_LIST,
} from '@/lib/presets';
import { SAMPLE_BRIEFS } from '@/lib/samples';
import {
  formatIndexedClausesForPrompt,
  hasRevisionTrap,
  MAX_INPUT_CHARS,
  normalizeInput,
  scanRevisionTraps,
  scanVagueTerms,
  tokenizeClauses,
} from '@/lib/tokenizer';
import type {
  ClientQuestion,
  DeliverableItem,
  ExtractedRequirement,
  MissingDecision,
} from '@/lib/types';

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
      expect(normalized.slice(clause.startOffset, clause.endOffset)).toBe(
        clause.text
      );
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

      for (const clause of result.clauses) {
        expect(result.rawInput.slice(clause.startOffset, clause.endOffset)).toBe(
          clause.text
        );
      }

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
          expect(sanitizeRiskNote(req.risk_note)).toBeDefined();
        }
      }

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
      const citesConditional = req.clause_ids.some((id) =>
        conditionalClauseIds.has(id)
      );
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
      const missingPillars = new Set(
        result.missingDecisions.map((m) => m.pillarKey)
      );

      for (const pillar of preset.pillars) {
        const isAccountedFor =
          confirmedPillars.has(pillar.key) || missingPillars.has(pillar.key);
        expect(isAccountedFor).toBe(true);
      }

      for (const missing of result.missingDecisions) {
        expect(missing.value).toBe('To be confirmed');
        expect(missing.isResolved).toBe(false);
      }

      expect(result.questions.length).toBeGreaterThan(0);
      for (const q of result.questions) {
        expect(['P1', 'P2', 'P3']).toContain(q.priority);
        expect(q.question.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe('Batch 2 Guardrail Bug Fixes', () => {
  it('Bug 1: locks technical, auth, payment, billing, API, database, hosting/DNS, and deadline/scope questions out of P3 Design & Polish', () => {
    const raw =
      'Build a SaaS MVP with session booking, subscription billing, automated invoices, and user accounts.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const guarded = applyGuardrails({
      presetId: 'web_app_mvp',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Deliverable',
          status: 'Confirmed',
          statement:
            'SaaS MVP with session booking, subscription billing, and automated invoices',
          clause_ids: [1],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question:
            'Which payment gateway should handle subscription billing and automated invoices?',
          sourceRef: '[C1]',
        },
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question:
            'What authentication method and user roles/permissions are needed at launch?',
          sourceRef: '[C1]',
        },
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question:
            'Where will the database, backend API, and data migration run?',
          sourceRef: '[C1]',
        },
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question: 'Who owns the hosting account and DNS records for launch?',
          sourceRef: '[C1]',
        },
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question: 'What is the target deadline and full launch scope?',
          sourceRef: '[C1]',
        },
      ],
      auditLog: [],
    });

    expect(guarded.questions.filter((q) => q.priority === 'P3')).toHaveLength(
      0
    );

    const paymentQ = guarded.questions.find((q) =>
      /payment gateway/i.test(q.question)
    );
    const authQ = guarded.questions.find((q) =>
      /authentication method/i.test(q.question)
    );
    const dbQ = guarded.questions.find((q) =>
      /database, backend api/i.test(q.question)
    );
    const hostingQ = guarded.questions.find((q) =>
      /hosting account and dns/i.test(q.question)
    );
    const deadlineQ = guarded.questions.find((q) =>
      /target deadline/i.test(q.question)
    );

    expect(paymentQ?.priority).toBe('P1');
    expect(paymentQ?.categoryLabel).not.toMatch(/design & polish/i);
    expect(authQ?.priority).toBe('P1');
    expect(authQ?.categoryLabel).not.toMatch(/design & polish/i);
    expect(dbQ?.priority).toBe('P1');
    expect(hostingQ?.priority).toBe('P2');
    expect(hostingQ?.categoryLabel).not.toMatch(/design & polish/i);
    expect(deadlineQ?.priority).toBe('P1');
  });

  it('Bug 4a: deduplicates fallback pillar questions when specific AI questions already address those pillars', () => {
    const raw =
      'Build a coaching web app MVP with session booking and automated invoices for coaches and clients.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const guarded = applyGuardrails({
      presetId: 'web_app_mvp',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Feature',
          status: 'Confirmed',
          statement:
            'Session booking and automated invoices for coaches and clients',
          clause_ids: [1],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [
        {
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question:
            'How should session booking and automated invoices trigger calendar invites and payment receipts?',
          sourceRef: '[C1]',
        },
        {
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question:
            'How should coaches and clients log in (Google OAuth vs. Email/Password) and what permissions differ?',
          sourceRef: '[C1]',
        },
      ],
      auditLog: [],
    });

    const coreFeatureFallback = guarded.questions.filter(
      (q) => q.sourceRef === 'Missing: Core Functional Behavior & Integrations'
    );
    const authFallback = guarded.questions.filter(
      (q) => q.sourceRef === 'Missing: User Roles & Authentication Method'
    );

    expect(coreFeatureFallback).toHaveLength(0);
    expect(authFallback).toHaveLength(0);
  });

  it('Bug 4b: interpolates extracted brief topics into fallback pillar questions instead of robotic generic wording', () => {
    const raw =
      'Build a coaching web app MVP with session booking and automated invoices for coaches and clients.';
    const result = runOfflineFallback(raw, 'web_app_mvp');

    const coreFeatureQ = result.questions.find(
      (q) => q.sourceRef === 'Missing: Core Functional Behavior & Integrations'
    );
    const authQ = result.questions.find(
      (q) => q.sourceRef === 'Missing: User Roles & Authentication Method'
    );

    expect(coreFeatureQ).toBeDefined();
    expect(coreFeatureQ!.question.toLowerCase()).toContain('session booking');
    expect(coreFeatureQ!.question.toLowerCase()).toContain('automated invoices');
    expect(coreFeatureQ!.question.toLowerCase()).not.toContain(
      'such as forms or workflows'
    );
    // Must use app-workflow phrasing rather than contact-form phrasing for invoices
    expect(coreFeatureQ!.question.toLowerCase()).toContain('inside the app');
    expect(coreFeatureQ!.question.toLowerCase()).not.toContain('whatsapp');

    expect(authQ).toBeDefined();
    expect(authQ!.question.toLowerCase()).toContain('coaches');
    expect(authQ!.question.toLowerCase()).toContain('clients');
  });

  it('Bug 6a: catches late-stage stakeholder review / unlimited revision traps in both live AI guardrails and offline fallback', () => {
    const raw =
      "Build a coaching portal with session booking in 2 weeks. My co-founder will review everything once it's up and running so we can tweak the flow.";
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const traps = scanRevisionTraps(clauses);
    expect(traps.length).toBeGreaterThan(0);
    expect(hasRevisionTrap(clauses[1].text)).toBe(true);
    expect(
      hasRevisionTrap(
        'We agreed on 2 revision rounds on Figma before coding starts.'
      )
    ).toBe(false);

    const guarded = applyGuardrails({
      presetId: 'web_app_mvp',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Responsibility',
          pillarKey: 'definition_of_done',
          status: 'Confirmed',
          statement:
            "Co-founder will review everything once it's up and running so we can tweak the flow",
          clause_ids: [2],
        },
      ],
      rawDeliverables: [
        {
          title: 'Co-founder post-build review and flow tweaks',
          status: 'Confirmed',
          clause_ids: [2],
        },
      ],
      rawQuestions: [],
      auditLog: [],
    });

    const confirmedFromTrap = guarded.requirements.filter(
      (r) => r.status === 'Confirmed' && r.clause_ids.includes(2)
    );
    expect(confirmedFromTrap).toHaveLength(0);

    const unclearTrapReq = guarded.requirements.find(
      (r) => r.status === 'Unclear' && r.clause_ids.includes(2)
    );
    expect(unclearTrapReq).toBeDefined();
    expect(unclearTrapReq!.statement).toMatch(/Revision \/ Sign-Off Risk/i);
    expect(unclearTrapReq!.risk_note).toMatch(/Revision \/ Sign-Off Risk/i);

    const revisionQuestion = guarded.questions.find((q) =>
      /revision rounds|sign-off/i.test(q.question)
    );
    expect(revisionQuestion).toBeDefined();
    expect(revisionQuestion!.priority).not.toBe('P3');

    const offline = runOfflineFallback(raw, 'web_app_mvp');
    const offlineTrapUnclear = offline.requirements.find(
      (r) =>
        r.status === 'Unclear' &&
        /Revision \/ Sign-Off Risk/i.test(r.statement)
    );
    expect(offlineTrapUnclear).toBeDefined();
    expect(
      offline.questions.some((q) =>
        /revision rounds|sign-off/i.test(q.question)
      )
    ).toBe(true);
  });

  it('Bug 6b: rejects single broad keyword matches (like "shipping across India only") from falsely resolving multi-decision pillars', () => {
    const raw =
      'Build an e-commerce store for handmade candles. We are shipping across India only. Users can log in to view accounts.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    expect(
      isPillarSatisfied('shipping_rules', 'We are shipping across India only.')
    ).toBe(false);
    expect(isPillarSatisfied('shipping_rules', 'Pan India shipping.')).toBe(
      false
    );
    expect(
      isPillarSatisfied(
        'shipping_rules',
        'Shipping across India via Shiprocket with flat-rate ₹99 shipping and prepaid + COD.'
      )
    ).toBe(true);
    expect(
      isPillarSatisfied(
        'shipping_rules',
        'Shipping across India with free shipping above ₹999.'
      )
    ).toBe(true);

    expect(isPillarSatisfied('auth_roles', 'Users can log in.')).toBe(false);
    expect(
      isPillarSatisfied('auth_roles', 'Admin panel and user dashboard.')
    ).toBe(false);
    expect(
      isPillarSatisfied(
        'auth_roles',
        'Email and password login with Admin and Member roles.'
      )
    ).toBe(true);

    expect(
      isPillarSatisfied('payment_gateway', 'Accept online payments at checkout.')
    ).toBe(false);
    expect(
      isPillarSatisfied(
        'payment_gateway',
        'Razorpay integration with UPI and GST invoice.'
      )
    ).toBe(true);

    expect(
      isPillarSatisfied(
        'catalog_inventory',
        'Product catalog with multiple variants.'
      )
    ).toBe(false);
    expect(
      isPillarSatisfied(
        'catalog_inventory',
        '50 SKUs provided via our CSV inventory spreadsheet.'
      )
    ).toBe(true);

    expect(isPillarSatisfied('definition_of_done', 'Host on Vercel.')).toBe(
      false
    );
    expect(
      isPillarSatisfied(
        'definition_of_done',
        'Domain already on GoDaddy, host on our Vercel account, 2 revision rounds before sign-off.'
      )
    ).toBe(true);

    const guarded = applyGuardrails({
      presetId: 'ecommerce',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Constraint',
          pillarKey: 'shipping_rules',
          status: 'Confirmed',
          statement: 'Shipping across India only',
          clause_ids: [2],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [],
      auditLog: [],
    });

    const indiaConstraint = guarded.requirements.find((r) =>
      r.clause_ids.includes(2)
    );
    expect(indiaConstraint?.status).toBe('Confirmed');
    expect(indiaConstraint?.pillarKey).toBeUndefined();

    const missingShipping = guarded.missingDecisions.find(
      (m) => m.pillarKey === 'shipping_rules'
    );
    expect(missingShipping).toBeDefined();
    expect(missingShipping?.isResolved).toBe(false);

    const offline = runOfflineFallback(raw, 'ecommerce');
    expect(
      offline.missingDecisions.some((m) => m.pillarKey === 'shipping_rules')
    ).toBe(true);
    const shippingQ = offline.questions.find(
      (q) => q.sourceRef === 'Missing: Shipping Zones & Order Fulfillment Rules'
    );
    expect(shippingQ).toBeDefined();
    expect(shippingQ!.question).toContain('India');
  });
});

describe('Batch 3 Guardrail Bug Fixes (Bug 3)', () => {
  it('Bug 3a: sanitizes literal "None", "N/A", "null", and whitespace-only HITL reason strings', () => {
    expect(sanitizeRiskNote('None')).toBeUndefined();
    expect(sanitizeRiskNote('none.')).toBeUndefined();
    expect(sanitizeRiskNote('N/A')).toBeUndefined();
    expect(sanitizeRiskNote('null')).toBeUndefined();
    expect(sanitizeRiskNote('   ')).toBeUndefined();
    expect(sanitizeRiskNote(undefined)).toBeUndefined();
    expect(sanitizeRiskNote('Confirm if Phase 1 or Phase 2.')).toBe(
      'Confirm if Phase 1 or Phase 2.'
    );

    const raw =
      'Build a skincare storefront. Maybe add a skin quiz later. Wholesale portal if possible.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const guarded = applyGuardrails({
      presetId: 'ecommerce',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Maybe add a skin quiz',
          clause_ids: [2],
          risk_note: 'None',
        },
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Wholesale portal if possible',
          clause_ids: [3],
          risk_note: '  N/A  ',
        },
      ],
      rawDeliverables: [
        {
          title: 'Skincare storefront',
          status: 'Confirmed',
          clause_ids: [1],
          note: 'None',
        },
      ],
      rawQuestions: [],
      auditLog: [],
    });

    const hitlItems = guarded.requirements.filter(
      (r) => r.status === 'Needs_User_Call'
    );
    expect(hitlItems).toHaveLength(2);
    for (const item of hitlItems) {
      expect(item.risk_note).toBe(DEFAULT_HITL_REASON);
      expect(item.risk_note?.toLowerCase()).not.toBe('none');
      expect(item.risk_note?.toLowerCase()).not.toBe('n/a');
    }

    const storefront = guarded.deliverables.find((d) =>
      /storefront/i.test(d.title)
    );
    expect(storefront?.note).toBeUndefined();
  });

  it('Bug 3b: routes unverified client prerequisites to Missing Decisions & Client Questions, never into HITL or Deliverables', () => {
    expect(
      isClientPrerequisite(
        'Domain was registered by nephew last year and needs to be checked later.'
      )
    ).toBe(true);
    expect(
      isClientPrerequisite(
        'We will check with our IT guy and send DNS access later.'
      )
    ).toBe(true);
    expect(
      isClientPrerequisite(
        'Need to find GoDaddy login credentials before launch.'
      )
    ).toBe(true);
    expect(isClientPrerequisite('Maybe add a skin quiz if time permits.')).toBe(
      false
    );
    expect(isClientPrerequisite('Wholesale portal if possible.')).toBe(false);

    const raw =
      'Build an online skincare store with domain setup and hosting configuration. Domain was registered by nephew last year and needs to be checked later. Maybe add a skin quiz if time permits.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const guarded = applyGuardrails({
      presetId: 'ecommerce',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Deliverable',
          status: 'Confirmed',
          statement:
            'Online skincare store with domain setup and hosting configuration',
          clause_ids: [1],
        },
        {
          category: 'Responsibility',
          status: 'Needs_User_Call',
          statement:
            'Domain was registered by nephew last year and needs to be checked later',
          clause_ids: [2],
          risk_note: 'None',
        },
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Maybe add a skin quiz if time permits',
          clause_ids: [3],
          risk_note: 'None',
        },
      ],
      rawDeliverables: [
        {
          title: 'Domain setup and hosting configuration',
          status: 'Confirmed',
          clause_ids: [1],
        },
        {
          title:
            'Domain was registered by nephew last year and needs to be checked later',
          status: 'To be confirmed',
          clause_ids: [2],
          note: PENDING_HITL_NOTE,
        },
      ],
      rawQuestions: [],
      auditLog: [],
    });

    const hitlItems = guarded.requirements.filter(
      (r) => r.status === 'Needs_User_Call'
    );
    expect(
      hitlItems.some((r) => /nephew|checked later/i.test(r.statement))
    ).toBe(false);
    expect(hitlItems.some((r) => /skin quiz/i.test(r.statement))).toBe(true);
    expect(
      guarded.deliverables.some((d) => /nephew|checked later/i.test(d.title))
    ).toBe(false);

    const domainDependency = guarded.missingDecisions.find(
      (m) => m.pillarKey === 'client_dependency_domain_hosting_access'
    );
    expect(domainDependency).toBeDefined();
    expect(domainDependency?.value).toBe('To be confirmed');
    expect(domainDependency?.isResolved).toBe(false);

    const domainQuestion = guarded.questions.find((q) =>
      /domain and hosting login|domain registrar|dns\/hosting/i.test(q.question)
    );
    expect(domainQuestion).toBeDefined();
    expect(domainQuestion?.priority).not.toBe('P3');

    const offline = runOfflineFallback(raw, 'ecommerce');
    expect(
      offline.requirements.some(
        (r) =>
          r.status === 'Needs_User_Call' &&
          /nephew|checked later/i.test(r.statement)
      )
    ).toBe(false);
    expect(
      offline.deliverables.some((d) => /nephew|checked later/i.test(d.title))
    ).toBe(false);
    expect(
      offline.missingDecisions.some(
        (m) => m.pillarKey === 'client_dependency_domain_hosting_access'
      )
    ).toBe(true);
  });

  it('Bug 3c: deduplicates Pass 1 + HITL deliverables and blocks simultaneous Confirmed + Pending HITL states', () => {
    expect(
      areDeliverableNamesNearDuplicate(
        'Wholesale portal',
        'Maybe add a wholesale portal if possible'
      )
    ).toBe(true);
    expect(
      areDeliverableNamesNearDuplicate(
        'Skin quiz',
        'Optional interactive skin quiz feature'
      )
    ).toBe(true);
    expect(
      areDeliverableNamesNearDuplicate('Product catalog', 'Wholesale portal')
    ).toBe(false);

    const raw =
      'Build a skincare storefront with product catalog. Maybe add a skin quiz if time permits. Add a wholesale portal if possible.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const guarded = applyGuardrails({
      presetId: 'ecommerce',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Deliverable',
          status: 'Confirmed',
          statement: 'Skincare storefront with product catalog',
          clause_ids: [1],
        },
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Maybe add a skin quiz if time permits',
          clause_ids: [2],
          risk_note: 'None',
        },
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Wholesale portal if possible',
          clause_ids: [3],
          risk_note: 'None',
        },
      ],
      rawDeliverables: [
        {
          title: 'Product catalog',
          status: 'Confirmed',
          clause_ids: [1],
        },
        {
          title: 'Wholesale portal',
          status: 'Confirmed',
          clause_ids: [3],
        },
        {
          title: 'Skin quiz',
          status: 'To be confirmed',
          clause_ids: [2],
        },
        {
          title: 'Interactive skin quiz feature',
          status: 'To be confirmed',
          clause_ids: [2],
        },
      ],
      rawQuestions: [],
      auditLog: [],
    });

    const wholesaleItems = guarded.deliverables.filter((d) =>
      /wholesale\s+portal/i.test(d.title)
    );
    expect(wholesaleItems).toHaveLength(1);
    expect(wholesaleItems[0].status).toBe('To be confirmed');
    expect(wholesaleItems[0].note).toBe(PENDING_HITL_NOTE);

    const skinQuizItems = guarded.deliverables.filter((d) =>
      /skin\s+quiz/i.test(d.title)
    );
    expect(skinQuizItems).toHaveLength(1);
    expect(skinQuizItems[0].status).toBe('To be confirmed');
    expect(skinQuizItems[0].note).toBe(PENDING_HITL_NOTE);

    const wholesaleReq = guarded.requirements.find((r) =>
      /wholesale/i.test(r.statement)
    )!;
    const afterConfirmReqs: ExtractedRequirement[] = guarded.requirements.map(
      (r) =>
        r.id === wholesaleReq.id
          ? { ...r, status: 'Confirmed', triage_decision: 'confirmed' }
          : r
    );
    const afterConfirmDelivs: DeliverableItem[] = deduplicateDeliverables(
      guarded.deliverables.map((d) =>
        d.id === wholesaleItems[0].id
          ? {
              ...d,
              status: 'Confirmed',
              note: 'Confirmed in scope via HITL triage.',
            }
          : d
      ),
      afterConfirmReqs
    );

    const confirmedWholesale = afterConfirmDelivs.filter((d) =>
      /wholesale\s+portal/i.test(d.title)
    );
    expect(confirmedWholesale).toHaveLength(1);
    expect(confirmedWholesale[0].status).toBe('Confirmed');

    const afterUndoDelivs = deduplicateDeliverables(
      afterConfirmDelivs.map((d) =>
        d.id === wholesaleItems[0].id
          ? { ...d, status: 'To be confirmed', note: PENDING_HITL_NOTE }
          : d
      ),
      guarded.requirements
    );
    const undoneWholesale = afterUndoDelivs.filter((d) =>
      /wholesale\s+portal/i.test(d.title)
    );
    expect(undoneWholesale).toHaveLength(1);
    expect(undoneWholesale[0].status).toBe('To be confirmed');
    expect(undoneWholesale[0].note).toBe(PENDING_HITL_NOTE);
  });
});

describe('Deterministic Clarity Score Math', () => {
  it('returns Low Risk and high score when all preset pillars are confirmed with zero ambiguity', () => {
    const preset = getPresetById('marketing_site');
    const allConfirmed: ExtractedRequirement[] = preset.pillars.map(
      (pillar, i) => ({
        id: `req-${i + 1}`,
        category: 'Deliverable',
        pillarKey: pillar.key,
        status: 'Confirmed',
        statement: `Confirmed ${pillar.label}`,
        clause_ids: [i + 1],
        quotes: [`Confirmed ${pillar.label}`],
        assumption_audit_passed: true,
      })
    );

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
        risk_note: 'Tentative scope item',
        assumption_audit_passed: true,
        triage_decision: 'pending',
      },
    ];

    const clarity = calculateClarityScore(
      unclearAndTriage,
      missing,
      'web_app_mvp'
    );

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

    const twentyUnclear: ExtractedRequirement[] = Array.from(
      { length: 20 },
      (_, i) => ({
        id: `stress-${i}`,
        category: 'Feature',
        status: 'Unclear',
        statement: `Ambiguous requirement ${i}`,
        clause_ids: [1],
        quotes: ['Ambiguous'],
        risk_note: 'Vague',
        assumption_audit_passed: true,
      })
    );
    const stressed = calculateClarityScore(
      twentyUnclear,
      unresolved,
      'ecommerce'
    );
    expect(stressed.score).toBeGreaterThanOrEqual(0);
    expect(stressed.score).toBeLessThanOrEqual(100);
  });
});

describe('Client Reply Pipeline Polish & 2-Tab Scope Exports', () => {
  it('deduplicates questions by topic, fixes plural regex variants, keeps brief-specific AI questions, and preserves distinct tentative-scope questions', () => {
    expect(
      doesQuestionCoverPillar(
        'Can you share 1–2 websites that match the look you want?',
        'visual_references'
      )
    ).toBe(true);
    expect(
      doesQuestionCoverPillar(
        'Do you have brand guidelines or color palettes we should follow?',
        'visual_references'
      )
    ).toBe(true);

    const raw =
      'Need a modern website for our fitness studio with class timings and a free trial form ASAP. Maybe add a 3D tour if possible. Possibly add a blog later.';
    const normalized = normalizeInput(raw);
    const clauses = tokenizeClauses(normalized);
    const vagueHits = scanVagueTerms(clauses);

    const guarded = applyGuardrails({
      presetId: 'marketing_site',
      clauses,
      vagueHits,
      rawRequirements: [
        {
          category: 'Deliverable',
          status: 'Confirmed',
          statement: 'Website with class timings and free trial form',
          clause_ids: [1],
        },
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Maybe add a 3D tour if possible',
          clause_ids: [2],
        },
        {
          category: 'Feature',
          status: 'Needs_User_Call',
          statement: 'Possibly add a blog later',
          clause_ids: [3],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question:
            'Can you share 1–2 fitness studio websites or brand guidelines showing the style you like?',
          sourceRef: '[C1]',
        },
        {
          priority: 'P3',
          categoryLabel: 'Design & Polish',
          question: 'Do you have any color palettes or style guides to share?',
          sourceRef: 'Missing: visual_references',
        },
        {
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question: 'Do you want to include a 3D tour now, or save it for later?',
          sourceRef: '[C2]',
        },
        {
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question: 'Do you want to include a blog now, or save it for later?',
          sourceRef: '[C3]',
        },
      ],
      auditLog: [],
    });

    const visualQuestions = guarded.questions.filter((q) =>
      /websites|brand guidelines|color palettes|style guides/i.test(q.question)
    );
    expect(visualQuestions).toHaveLength(1);
    expect(visualQuestions[0].question).toContain('fitness studio websites');

    expect(guarded.questions.some((q) => /3D tour/i.test(q.question))).toBe(
      true
    );
    expect(guarded.questions.some((q) => /blog/i.test(q.question))).toBe(true);
  });

  it('numbers questions continuously across all export formats and hides section headers when only one priority group is active', () => {
    const p1Only: ClientQuestion[] = [
      {
        id: 'q1',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question: 'What target launch date are you aiming for?',
      },
      {
        id: 'q2',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        question: 'Besides the menu page, do you need any other pages?',
      },
    ];

    const mixedGroups: ClientQuestion[] = [
      ...p1Only,
      {
        id: 'q3',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        question: 'Will you share the logo, text, and photos, or should I help?',
      },
      {
        id: 'q4',
        priority: 'P3',
        categoryLabel: 'Design & Polish',
        question: 'Can you share 1–2 websites showing the look you like?',
      },
    ];

    const waSingle = formatQuestionsForWhatsApp(p1Only, 'marketing_site');
    expect(waSingle).not.toContain('*Before we quote:*');
    expect(waSingle).not.toContain('*Setup & Content:*');
    expect(waSingle).toContain('1. What target launch date are you aiming for?');
    expect(waSingle).toContain(
      '2. Besides the menu page, do you need any other pages?'
    );

    const emailSingle = formatQuestionsForEmail(p1Only, 'marketing_site');
    expect(emailSingle).not.toContain('Before we quote:');
    expect(emailSingle).toContain(
      '1. What target launch date are you aiming for?'
    );
    expect(emailSingle).toContain(
      '2. Besides the menu page, do you need any other pages?'
    );

    const waMulti = formatQuestionsForWhatsApp(mixedGroups, 'marketing_site');
    expect(waMulti).toContain('*Before we quote:*');
    expect(waMulti).toContain('*Setup & Content:*');
    expect(waMulti).toContain('*Design References:*');
    expect(waMulti).toContain('1. What target launch date are you aiming for?');
    expect(waMulti).toContain(
      '3. Will you share the logo, text, and photos, or should I help?'
    );
    expect(waMulti).toContain(
      '4. Can you share 1–2 websites showing the look you like?'
    );

    const emailMulti = formatQuestionsForEmail(mixedGroups, 'marketing_site');
    expect(emailMulti).toContain('Before we quote:');
    expect(emailMulti).toContain('Setup & Content:');
    expect(emailMulti).toContain('Design References:');
    expect(emailMulti).toContain(
      '  3. Will you share the logo, text, and photos, or should I help?'
    );
    expect(emailMulti).toContain(
      '  4. Can you share 1–2 websites showing the look you like?'
    );

    const sampleResult = runOfflineFallback(
      'Build a gym website with class timings and free trial form. Make it modern and ASAP.',
      'marketing_site'
    );
    const resultWithMixed = { ...sampleResult, questions: mixedGroups };

    const md = formatBriefAsMarkdown(resultWithMixed);
    expect(md).toContain('1. What target launch date');
    expect(md).toContain('3. Will you share the logo');
    expect(md).toContain('4. Can you share 1–2 websites');
    expect(md).not.toContain('## Deliverables');

    const plain = formatBriefAsPlainText(resultWithMixed);
    expect(plain).toContain('  1. What target launch date');
    expect(plain).toContain('  3. Will you share the logo');
    expect(plain).toContain('  4. Can you share 1–2 websites');
    expect(plain).not.toContain('\nDELIVERABLES\n');
  });

  it('keeps templates free of developer jargon and acknowledges stated scope with simple A/B choices', () => {
    const BANNED_JARGON =
      /\b(?:conditional|module|submission\s+destinations?|sign[- ]?off\s+criteria|third[- ]?party\s+integrations?|acceptance\s+criteria|user\s+workflows?|phase\s*1\s+launch|deferred\s+to\s+phase\s*2)\b/i;

    for (const preset of PRESET_LIST) {
      for (const pillar of preset.pillars) {
        expect(pillar.defaultQuestion).not.toMatch(BANNED_JARGON);
      }
    }

    for (const sample of SAMPLE_BRIEFS) {
      const result = runOfflineFallback(sample.rawText, sample.presetId);
      for (const q of result.questions) {
        expect(q.question).not.toMatch(BANNED_JARGON);
      }
    }

    const gymBrief =
      'Build a website with class timings, trainer profiles, and a free trial form. Make it modern and fast.';
    const gymResult = runOfflineFallback(gymBrief, 'marketing_site');

    const pagesQ = gymResult.questions.find(
      (q) => q.sourceRef === 'Missing: Total Pages / Screens & Scope Boundary'
    );
    expect(pagesQ).toBeDefined();
    expect(pagesQ!.question.toLowerCase()).toContain('class timings');
    expect(pagesQ!.question.toLowerCase()).toContain('trainer profiles');
    expect(pagesQ!.question.toLowerCase()).toContain('free trial form');

    const featuresQ = gymResult.questions.find(
      (q) => q.sourceRef === 'Missing: Core Functional Behavior & Integrations'
    );
    expect(featuresQ).toBeDefined();
    expect(featuresQ!.question.toLowerCase()).toContain('free trial form');
    expect(featuresQ!.question).toMatch(/email,\s*whatsapp/i);
  });

  it('prevents real-world live-AI collision bugs: stated inquiry emails, rounds of feedback, dental inquiry overlap, and e-commerce sentence/form fallbacks', () => {
    // 1. Stated inquiry email satisfies core_features and blocks redundant form-destination fallback
    expect(
      isPillarSatisfied(
        'core_features',
        'Contact form inquiries should go to clinic@apexdental.in.'
      )
    ).toBe(true);

    const apexRaw =
      'Need a 3-page website for Apex Dental (Home, Treatments, Contact) launching on January 25, 2027. Contact form inquiries should go to clinic@apexdental.in.';
    const apexClauses = tokenizeClauses(normalizeInput(apexRaw));
    const apexGuarded = applyGuardrails({
      presetId: 'marketing_site',
      clauses: apexClauses,
      vagueHits: scanVagueTerms(apexClauses),
      rawRequirements: [
        {
          category: 'Feature',
          status: 'Confirmed',
          statement: 'Contact form inquiries routed to clinic@apexdental.in',
          clause_ids: [2],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [
        {
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question:
            'For the contact form sending inquiries to clinic@apexdental.in, should visitors see a confirmation message or email?',
          sourceRef: '[C2]',
        },
      ],
      auditLog: [],
    });
    expect(
      apexGuarded.questions.some((q) =>
        /should it go to your email, whatsapp/i.test(q.question)
      )
    ).toBe(false);

    // 2. Dental clinic booking vs. email inquiry question blocks duplicate core_features fallback
    const dentalRaw = 'Need a clean website for my dental clinic ASAP.';
    const dentalClauses = tokenizeClauses(normalizeInput(dentalRaw));
    const dentalGuarded = applyGuardrails({
      presetId: 'marketing_site',
      clauses: dentalClauses,
      vagueHits: scanVagueTerms(dentalClauses),
      rawRequirements: [
        {
          category: 'Deliverable',
          status: 'Confirmed',
          statement: 'Website for dental clinic',
          clause_ids: [1],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [
        {
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question:
            'Should patients be able to book appointments online, or simply send an email inquiry or call?',
          sourceRef: '[C1]',
        },
      ],
      auditLog: [],
    });
    expect(
      dentalGuarded.questions.some((q) =>
        /submits a form or inquiry/i.test(q.question)
      )
    ).toBe(false);

    // 3. "rounds of feedback" prevents duplicate co-founder revision question
    const coachingRaw =
      "We need a client portal MVP with session booking and automated invoices. Also my co-founder will review everything once it's built so we can tweak the flow.";
    const coachingClauses = tokenizeClauses(normalizeInput(coachingRaw));
    const coachingGuarded = applyGuardrails({
      presetId: 'web_app_mvp',
      clauses: coachingClauses,
      vagueHits: scanVagueTerms(coachingClauses),
      rawRequirements: [
        {
          category: 'Feature',
          status: 'Confirmed',
          statement: 'Session booking and automated invoices',
          clause_ids: [1],
        },
      ],
      rawDeliverables: [],
      rawQuestions: [
        {
          priority: 'P2',
          categoryLabel: 'Content & Ownership',
          question:
            'How many rounds of feedback would you like to include when your co-founder reviews the app?',
          sourceRef: '[C2]',
        },
      ],
      auditLog: [],
    });
    const feedbackQuestions = coachingGuarded.questions.filter((q) =>
      /rounds of feedback|revision rounds/i.test(q.question)
    );
    expect(feedbackQuestions).toHaveLength(1);

    // 4. E-commerce candles brief avoids raw-sentence stuffing and uses order-alert fallback instead of contact form
    const candlesRaw =
      'Hi! Launching my handmade scented candles store online soon. Customers should browse categories and buy easily. Shipping across India only.';
    const candlesResult = runOfflineFallback(candlesRaw, 'ecommerce');
    const candlesPagesQ = candlesResult.questions.find(
      (q) => q.sourceRef === 'Missing: Total Pages / Screens & Scope Boundary'
    );
    expect(candlesPagesQ).toBeDefined();
    expect(candlesPagesQ!.question).not.toMatch(/customers should browse/i);

    const candlesFeaturesQ = candlesResult.questions.find(
      (q) => q.sourceRef === 'Missing: Core Functional Behavior & Integrations'
    );
    expect(candlesFeaturesQ).toBeDefined();
    expect(candlesFeaturesQ!.question).toMatch(/places an order/i);
    expect(candlesFeaturesQ!.question).not.toMatch(/submits a form/i);
  });

  it('formats confirmed scope and explicit out-of-scope boundaries via formatConfirmedScopeAsList', () => {
    expect(formatConfirmedScopeAsList([])).toBe(
      'No confirmed scope items yet.'
    );

    const reqs: ExtractedRequirement[] = [
      {
        id: 'r1',
        category: 'Deliverable',
        status: 'Confirmed',
        statement: 'Home page, menu page, and contact form',
        clause_ids: [1],
        quotes: ['Home page, menu page, and contact form'],
        assumption_audit_passed: true,
      },
      {
        id: 'r2',
        category: 'Constraint',
        status: 'Confirmed',
        statement: 'No mobile app',
        clause_ids: [2],
        quotes: ['No mobile app'],
        assumption_audit_passed: true,
      },
      {
        id: 'r3',
        category: 'Feature',
        status: 'Unclear',
        statement: 'Make it modern and clean',
        clause_ids: [3],
        quotes: ['Make it modern and clean'],
        risk_note: 'Subjective',
        assumption_audit_passed: true,
      },
    ];

    const formatted = formatConfirmedScopeAsList(reqs);
    expect(formatted).toContain('Confirmed Scope:');
    expect(formatted).toContain('- Home page, menu page, and contact form');
    expect(formatted).toContain('Out of Scope:');
    expect(formatted).toContain('- No mobile app');
    expect(formatted).not.toContain('Make it modern and clean');
  });
});