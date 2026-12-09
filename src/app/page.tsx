'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  HelpCircle,
  Info,
  ShieldCheck,
} from 'lucide-react';
import AuditInspectorModal from '@/components/AuditInspectorModal';
import BucketSection from '@/components/BucketSection';
import ClientQuestions from '@/components/ClientQuestions';
import DeliverablesChecklist from '@/components/DeliverablesChecklist';
import Header, { type CopyExportFormat } from '@/components/Header';
import HitleTriageBar from '@/components/HitleTriageBar';
import InputComposer from '@/components/InputComposer';
import SourcePane, { type HighlightTone } from '@/components/SourcePane';
import {
  copyToClipboard,
  formatBriefAsMarkdown,
  formatBriefAsPlainText,
  formatQuestionsForEmail,
  formatQuestionsForWhatsApp,
} from '@/lib/exporter';
import { calculateClarityScore } from '@/lib/guardrail';
import type {
  BriefAnalysisResult,
  ClientQuestion,
  DeliverableItem,
  ExtractedRequirement,
  PresetId,
  QuestionPriority,
} from '@/lib/types';

interface TriageUndoRecord {
  reqId: string;
  decision: 'confirmed' | 'ask_client';
  statement: string;
  originalRequirement: ExtractedRequirement;
  previousDeliverableStates: Array<{
    id: string;
    status: DeliverableItem['status'];
    note?: string;
  }>;
  addedDeliverableId?: string;
  addedQuestionId?: string;
}

interface PersistedWorkspaceState {
  version: 1;
  rawInput: string;
  presetId: PresetId;
  result: BriefAnalysisResult | null;
  triageUndoStack: TriageUndoRecord[];
  isComposerCollapsed: boolean;
  savedAt: string;
}

const WORKSPACE_STORAGE_KEY = 'briefready_workspace_v1';

export default function HomePage() {
  const [rawInput, setRawInput] = useState('');
  const [presetId, setPresetId] = useState<PresetId>('marketing_site');
  const [result, setResult] = useState<BriefAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isComposerCollapsed, setIsComposerCollapsed] = useState(false);
  const [hasHydratedStorage, setHasHydratedStorage] = useState(false);

  // Mobile split-screen tab switcher
  const [mobileTab, setMobileTab] = useState<'source' | 'review'>('review');

  // Evidence-anchor spotlight state
  const [activeClauseIds, setActiveClauseIds] = useState<number[]>([]);
  const [activeHighlightTone, setActiveHighlightTone] =
    useState<HighlightTone>('neutral');
  const [highlightNonce, setHighlightNonce] = useState(0);

  // Lossless per-item HITL triage Undo stack
  const [triageUndoStack, setTriageUndoStack] = useState<TriageUndoRecord[]>([]);

  // Stage 6: Audit Inspector Modal + Toast feedback
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const showTemporaryNotice = (message: string) => {
    setNoticeMessage(message);
    window.setTimeout(() => {
      setNoticeMessage((current) => (current === message ? null : current));
    }, 3000);
  };

  // --- Stage 6: Hydrate from localStorage on mount (deferred to avoid synchronous setState in effect) ---
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as Partial<PersistedWorkspaceState>;
          if (parsed.version === 1) {
            if (typeof parsed.rawInput === 'string') setRawInput(parsed.rawInput);
            if (parsed.presetId) setPresetId(parsed.presetId);
            if (parsed.result) setResult(parsed.result);
            if (Array.isArray(parsed.triageUndoStack)) {
              setTriageUndoStack(parsed.triageUndoStack);
            }
            if (typeof parsed.isComposerCollapsed === 'boolean') {
              setIsComposerCollapsed(parsed.isComposerCollapsed);
            }
          }
        }
      } catch {
        // Ignore malformed storage data
      } finally {
        setHasHydratedStorage(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  // --- Stage 6: Auto-save workspace state to localStorage ---
  useEffect(() => {
    if (!hasHydratedStorage) return;

    try {
      if (!result && rawInput.trim().length === 0) {
        window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
        return;
      }

      const payload: PersistedWorkspaceState = {
        version: 1,
        rawInput,
        presetId,
        result,
        triageUndoStack,
        isComposerCollapsed,
        savedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(
        WORKSPACE_STORAGE_KEY,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore quota / privacy mode storage errors
    }
  }, [
    hasHydratedStorage,
    rawInput,
    presetId,
    result,
    triageUndoStack,
    isComposerCollapsed,
  ]);

  const handleAnalyze = async () => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setErrorMessage(
        'Please paste a client request or choose one of the sample briefs first.'
      );
      return;
    }

    setErrorMessage(null);
    setIsAnalyzing(true);
    setActiveClauseIds([]);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawInput: trimmed, presetId }),
      });

      const data = await response.json();

      if (!response.ok) {
        setErrorMessage(
          typeof data?.error === 'string'
            ? data.error
            : `Analysis failed with status ${response.status}. Please try again.`
        );
        return;
      }

      setResult(data as BriefAnalysisResult);
      setTriageUndoStack([]);
      setIsComposerCollapsed(true);
      setMobileTab('review');
    } catch {
      setErrorMessage(
        'Could not reach /api/analyze. Check that your local dev server is running and try again.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleClearLocalData = () => {
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setResult(null);
    setRawInput('');
    setErrorMessage(null);
    setIsComposerCollapsed(false);
    setActiveClauseIds([]);
    setTriageUndoStack([]);
    setIsAuditModalOpen(false);
    setMobileTab('review');
    showTemporaryNotice('Local draft cleared from this browser.');
  };

  const handleCopyExport = async (format: CopyExportFormat): Promise<boolean> => {
    if (!result) return false;

    let text = '';
    let label = '';

    if (format === 'markdown') {
      text = formatBriefAsMarkdown(result);
      label = 'Markdown brief copied to clipboard.';
    } else if (format === 'plaintext') {
      text = formatBriefAsPlainText(result);
      label = 'Plain-text brief copied to clipboard.';
    } else if (format === 'whatsapp') {
      text = formatQuestionsForWhatsApp(result.questions, result.presetId);
      label = 'WhatsApp client questions copied to clipboard.';
    } else {
      text = formatQuestionsForEmail(result.questions, result.presetId);
      label = 'Email client questions copied to clipboard.';
    }

    const ok = await copyToClipboard(text);
    if (ok) {
      showTemporaryNotice(label);
    }
    return ok;
  };

  const handleSpotlightClauses = (clauseIds: number[], tone: HighlightTone) => {
    if (clauseIds.length === 0) return;
    setActiveClauseIds(clauseIds);
    setActiveHighlightTone(tone);
    setHighlightNonce((n) => n + 1);

    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('source');
    }
  };

  const handleSelectSourceClause = (clauseId: number) => {
    const isAlreadySingleSelected =
      activeClauseIds.length === 1 && activeClauseIds[0] === clauseId;
    if (isAlreadySingleSelected) {
      setActiveClauseIds([]);
      return;
    }
    setActiveClauseIds([clauseId]);
    setActiveHighlightTone('neutral');
    setHighlightNonce((n) => n + 1);
  };

  // --- HITL Triage Mutations + Live Clarity Recalculation ---

  const handleTriageDecision = (
    reqId: string,
    decision: 'confirmed' | 'ask_client'
  ) => {
    if (!result) return;

    const targetReq = result.requirements.find((r) => r.id === reqId);
    if (!targetReq) return;

    const nextRequirements: ExtractedRequirement[] = result.requirements.map(
      (req) => {
        if (req.id !== reqId) return req;
        return {
          ...req,
          status: decision === 'confirmed' ? 'Confirmed' : 'Unclear',
          triage_decision: decision,
        };
      }
    );

    const previousDeliverableStates: TriageUndoRecord['previousDeliverableStates'] =
      [];
    let addedDeliverableId: string | undefined;
    let nextDeliverables: DeliverableItem[] = result.deliverables;

    if (decision === 'confirmed') {
      const matchingPendingDeliverables = result.deliverables.filter(
        (d) =>
          d.status === 'To be confirmed' &&
          d.clause_ids.some((cid) => targetReq.clause_ids.includes(cid))
      );

      if (matchingPendingDeliverables.length > 0) {
        const matchIds = new Set(matchingPendingDeliverables.map((d) => d.id));
        nextDeliverables = result.deliverables.map((d) => {
          if (!matchIds.has(d.id)) return d;
          previousDeliverableStates.push({
            id: d.id,
            status: d.status,
            note: d.note,
          });
          return {
            ...d,
            status: 'Confirmed',
            note: 'Confirmed in scope via HITL triage.',
          };
        });
      } else {
        addedDeliverableId = `deliv-triage-${targetReq.id}`;
        nextDeliverables = [
          ...result.deliverables,
          {
            id: addedDeliverableId,
            title: targetReq.statement,
            status: 'Confirmed',
            completed: false,
            clause_ids: [...targetReq.clause_ids],
            note: 'Added from HITL triage confirmation.',
          },
        ];
      }
    }

    let addedQuestionId: string | undefined;
    let nextQuestions: ClientQuestion[] = result.questions;

    if (decision === 'ask_client') {
      const alreadyExists = result.questions.some(
        (q) => q.fromTriageId === reqId
      );
      if (!alreadyExists) {
        addedQuestionId = `q-triage-${reqId}`;
        const cleanStatement = targetReq.statement.replace(/\.$/, '');
        const newQuestion: ClientQuestion = {
          id: addedQuestionId,
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question: `Please clarify scope for "${cleanStatement}" — should this be included in Phase 1 or deferred to a later phase?`,
          sourceRef: targetReq.clause_ids.map((cid) => `[C${cid}]`).join(', '),
          fromTriageId: reqId,
        };
        nextQuestions = [newQuestion, ...result.questions];
      }
    }

    const nextClarity = calculateClarityScore(
      nextRequirements,
      result.missingDecisions,
      result.presetId
    );

    setResult({
      ...result,
      requirements: nextRequirements,
      deliverables: nextDeliverables,
      questions: nextQuestions,
      clarity: nextClarity,
    });

    setTriageUndoStack((prev) => [
      {
        reqId,
        decision,
        statement: targetReq.statement,
        originalRequirement: targetReq,
        previousDeliverableStates,
        addedDeliverableId,
        addedQuestionId,
      },
      ...prev.filter((item) => item.reqId !== reqId),
    ]);
  };

  const handleUndoTriage = (reqId: string) => {
    if (!result) return;
    const record = triageUndoStack.find((item) => item.reqId === reqId);
    if (!record) return;

    const nextRequirements = result.requirements.map((req) =>
      req.id === reqId ? record.originalRequirement : req
    );

    const prevDeliverableMap = new Map(
      record.previousDeliverableStates.map((d) => [d.id, d])
    );

    const nextDeliverables = result.deliverables
      .filter((d) => d.id !== record.addedDeliverableId)
      .map((d) => {
        const snapshot = prevDeliverableMap.get(d.id);
        if (!snapshot) return d;
        return {
          ...d,
          status: snapshot.status,
          note: snapshot.note,
        };
      });

    const nextQuestions = result.questions.filter(
      (q) => q.id !== record.addedQuestionId && q.fromTriageId !== reqId
    );

    const nextClarity = calculateClarityScore(
      nextRequirements,
      result.missingDecisions,
      result.presetId
    );

    setResult({
      ...result,
      requirements: nextRequirements,
      deliverables: nextDeliverables,
      questions: nextQuestions,
      clarity: nextClarity,
    });

    setTriageUndoStack((prev) => prev.filter((item) => item.reqId !== reqId));
  };

  // --- Missing Decisions Inline Resolution + Live Clarity Recalculation ---

  const handleUpdateMissingDecision = (
    decisionId: string,
    nextValue: string,
    isResolved: boolean
  ) => {
    if (!result) return;

    const nextMissingDecisions = result.missingDecisions.map((decision) =>
      decision.id === decisionId
        ? { ...decision, value: nextValue, isResolved }
        : decision
    );

    const nextClarity = calculateClarityScore(
      result.requirements,
      nextMissingDecisions,
      result.presetId
    );

    setResult({
      ...result,
      missingDecisions: nextMissingDecisions,
      clarity: nextClarity,
    });
  };

  // --- Deliverables Checklist Mutations ---

  const handleToggleDeliverableComplete = (id: string) => {
    if (!result) return;
    setResult({
      ...result,
      deliverables: result.deliverables.map((d) =>
        d.id === id ? { ...d, completed: !d.completed } : d
      ),
    });
  };

  const handleUpdateDeliverable = (
    id: string,
    updates: {
      title: string;
      status: DeliverableItem['status'];
      note?: string;
    }
  ) => {
    if (!result) return;
    setResult({
      ...result,
      deliverables: result.deliverables.map((d) =>
        d.id === id ? { ...d, ...updates } : d
      ),
    });
  };

  const handleAddDeliverable = (item: {
    title: string;
    status: DeliverableItem['status'];
    note?: string;
  }) => {
    if (!result) return;
    const customDeliverable: DeliverableItem = {
      id: `deliv-custom-${Date.now()}`,
      title: item.title,
      status: item.status,
      completed: false,
      clause_ids: [],
      note: item.note,
    };
    setResult({
      ...result,
      deliverables: [...result.deliverables, customDeliverable],
    });
  };

  const handleDeleteDeliverable = (id: string) => {
    if (!result) return;
    setResult({
      ...result,
      deliverables: result.deliverables.filter((d) => d.id !== id),
    });
  };

  // --- Stage 6: Client Questions Mutations ---

  const handleUpdateQuestion = (
    id: string,
    updates: { question: string; priority: QuestionPriority }
  ) => {
    if (!result) return;
    setResult({
      ...result,
      questions: result.questions.map((q) =>
        q.id === id ? { ...q, ...updates } : q
      ),
    });
  };

  const handleDeleteQuestion = (id: string) => {
    if (!result) return;
    setResult({
      ...result,
      questions: result.questions.filter((q) => q.id !== id),
    });
  };

  const handleAddQuestion = (item: {
    question: string;
    priority: QuestionPriority;
  }) => {
    if (!result) return;
    const categoryLabel =
      item.priority === 'P1'
        ? 'Scope & Deadline'
        : item.priority === 'P2'
          ? 'Content & Ownership'
          : 'Design & Polish';

    const customQuestion: ClientQuestion = {
      id: `q-custom-${Date.now()}`,
      priority: item.priority,
      categoryLabel,
      question: item.question,
      sourceRef: 'Custom question',
    };

    setResult({
      ...result,
      questions: [...result.questions, customQuestion],
    });
  };

  // Derived counts
  const confirmedCount = result
    ? result.requirements.filter((r) => r.status === 'Confirmed').length
    : 0;
  const unclearCount = result
    ? result.requirements.filter((r) => r.status === 'Unclear').length
    : 0;
  const pendingTriageItems = result
    ? result.requirements.filter((r) => r.status === 'Needs_User_Call')
    : [];
  const unresolvedMissingCount = result
    ? result.missingDecisions.filter((m) => !m.isResolved).length
    : 0;

  const hasLocalData = Boolean(result) || rawInput.trim().length > 0;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-slate-950">
      <Header
        presetId={presetId}
        onPresetChange={setPresetId}
        clarity={result ? result.clarity : null}
        hasResult={Boolean(result)}
        hasLocalData={hasLocalData}
        isAnalyzing={isAnalyzing}
        onClearLocalData={handleClearLocalData}
        onOpenAudit={() => setIsAuditModalOpen(true)}
        onCopyExport={handleCopyExport}
      />

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Feedback Toast */}
        {noticeMessage && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-200"
          >
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{noticeMessage}</span>
          </div>
        )}

        {/* Input Composer (Expanded initially, collapsible once analyzed) */}
        <InputComposer
          rawInput={rawInput}
          onRawInputChange={setRawInput}
          presetId={presetId}
          onPresetChange={setPresetId}
          isAnalyzing={isAnalyzing}
          hasResult={Boolean(result)}
          isCollapsed={isComposerCollapsed}
          onToggleCollapse={() => setIsComposerCollapsed((prev) => !prev)}
          onAnalyze={handleAnalyze}
          errorMessage={errorMessage}
        />

        {/* Honest Mode / Warning Banner */}
        {result &&
          (result.meta.mode === 'offline_fallback' || result.meta.warning) && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">
                  {result.meta.mode === 'offline_fallback'
                    ? 'Offline Guardrail Mode Active'
                    : 'Analysis Notice'}
                </p>
                <p className="mt-0.5 text-amber-900/90 dark:text-amber-200/90">
                  {result.meta.warning ||
                    'Live AI was unavailable, so BriefReady ran deterministic clause indexing and 5-Pillar Guardrail checks locally.'}
                </p>
              </div>
            </div>
          )}

        {/* Split-Screen Workspace when Result Exists */}
        {result ? (
          <div className="space-y-4">
            {/* Mobile Tab Switcher */}
            <div
              role="tablist"
              aria-label="Workspace view"
              className="grid grid-cols-2 rounded-lg border border-slate-200 bg-white p-1 lg:hidden dark:border-slate-800 dark:bg-slate-900"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'source'}
                onClick={() => setMobileTab('source')}
                className={`rounded-md px-3 py-2 text-xs font-semibold transition ${
                  mobileTab === 'source'
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Original Request ({result.clauses.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'review'}
                onClick={() => setMobileTab('review')}
                className={`rounded-md px-3 py-2 text-xs font-semibold transition ${
                  mobileTab === 'review'
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Brief Review ({result.requirements.length})
              </button>
            </div>

            {/* Desktop 12-Col Split-Screen */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Left Pane: Sticky Scrollable SourcePane (5 cols) */}
              <div
                className={`lg:col-span-5 ${
                  mobileTab === 'source' ? 'block' : 'hidden lg:block'
                }`}
              >
                <SourcePane
                  clauses={result.clauses}
                  vagueHits={result.vagueHits}
                  requirements={result.requirements}
                  activeClauseIds={activeClauseIds}
                  activeHighlightTone={activeHighlightTone}
                  highlightNonce={highlightNonce}
                  onSelectClause={handleSelectSourceClause}
                  onClearSelection={() => setActiveClauseIds([])}
                />
              </div>

              {/* Right Pane: Interactive Brief Review (7 cols) */}
              <section
                aria-label="Brief review workspace"
                className={`space-y-4 lg:col-span-7 ${
                  mobileTab === 'review' ? 'block' : 'hidden lg:block'
                }`}
              >
                {/* Run Metadata Strip with Quick Audit Trace Trigger */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {result.meta.mode}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {result.meta.modelUsed}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-slate-500 dark:text-slate-400">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {(result.meta.latencyMs / 1000).toFixed(1)}s
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsAuditModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 transition hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Inspect Audit Trace ({result.auditLog.length} checks)
                    </span>
                  </button>
                </div>

                {/* Live Metric Summary Cards (Color + Icon + Text) */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-emerald-200 bg-white p-3 dark:border-emerald-900/60 dark:bg-slate-900">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Confirmed</span>
                    </div>
                    <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                      {confirmedCount}
                    </p>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-white p-3 dark:border-amber-900/60 dark:bg-slate-900">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unclear</span>
                    </div>
                    <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                      {unclearCount}
                    </p>
                  </div>

                  <div className="rounded-xl border border-purple-200 bg-white p-3 dark:border-purple-900/60 dark:bg-slate-900">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-800 dark:text-purple-400">
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Needs Call</span>
                    </div>
                    <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                      {pendingTriageItems.length}
                    </p>
                  </div>

                  <div className="rounded-xl border border-rose-200 bg-white p-3 dark:border-rose-900/60 dark:bg-slate-900">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unresolved</span>
                    </div>
                    <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                      {unresolvedMissingCount}
                    </p>
                  </div>
                </div>

                {/* HITL Triage Top Bar */}
                <HitleTriageBar
                  pendingItems={pendingTriageItems}
                  historyItems={triageUndoStack.map((item) => ({
                    reqId: item.reqId,
                    decision: item.decision,
                    statement: item.statement,
                  }))}
                  activeClauseIds={activeClauseIds}
                  onConfirmItem={(reqId) =>
                    handleTriageDecision(reqId, 'confirmed')
                  }
                  onAskClientItem={(reqId) =>
                    handleTriageDecision(reqId, 'ask_client')
                  }
                  onUndoItem={handleUndoTriage}
                  onSpotlightClauses={handleSpotlightClauses}
                />

                {/* Confirmed, Unclear & Inline-Editable Missing Decisions */}
                <BucketSection
                  requirements={result.requirements}
                  missingDecisions={result.missingDecisions}
                  activeClauseIds={activeClauseIds}
                  onSpotlightClauses={handleSpotlightClauses}
                  onUpdateMissingDecision={handleUpdateMissingDecision}
                />

                {/* Editable Deliverables Checklist */}
                <DeliverablesChecklist
                  deliverables={result.deliverables}
                  activeClauseIds={activeClauseIds}
                  onSpotlightClauses={handleSpotlightClauses}
                  onToggleComplete={handleToggleDeliverableComplete}
                  onUpdateDeliverable={handleUpdateDeliverable}
                  onAddDeliverable={handleAddDeliverable}
                  onDeleteDeliverable={handleDeleteDeliverable}
                />

                {/* Stage 6: Copy-Ready Client Questions (P1/P2/P3 + WhatsApp/Email) */}
                <ClientQuestions
                  questions={result.questions}
                  presetId={result.presetId}
                  onUpdateQuestion={handleUpdateQuestion}
                  onDeleteQuestion={handleDeleteQuestion}
                  onAddQuestion={handleAddQuestion}
                  onSpotlightClauses={handleSpotlightClauses}
                />
              </section>
            </div>
          </div>
        ) : (
          /* Empty State Guidance before first analysis */
          !isAnalyzing && (
            <section className="rounded-xl border border-dashed border-slate-300 bg-white/70 p-6 text-center dark:border-slate-800 dark:bg-slate-900/50">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <FileSearch className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                Ready for Evidence-Anchored Scoping
              </h3>
              <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Pick one of the 3 sample briefs above or paste a client message to
                see the split-screen workspace: verbatim indexed clauses on the
                left, audited requirements, guardrail gaps, and copy-ready client
                questions on the right.
              </p>
            </section>
          )
        )}
      </main>

      {/* Stage 6: Three-Layer Verification Trace Modal */}
      <AuditInspectorModal
        isOpen={isAuditModalOpen}
        result={result}
        onClose={() => setIsAuditModalOpen(false)}
      />

      {/* Subtle Non-Intrusive Footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white px-4 py-3 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Zero server storage (draft auto-saved locally) • BriefReady is a scoping
        aid, not legal counsel.
      </footer>
    </div>
  );
}