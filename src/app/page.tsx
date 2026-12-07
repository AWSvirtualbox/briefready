'use client';

import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  HelpCircle,
  Info,
  Layers,
} from 'lucide-react';
import Header from '@/components/Header';
import InputComposer from '@/components/InputComposer';
import SourcePane, { type HighlightTone } from '@/components/SourcePane';
import type { BriefAnalysisResult, PresetId, RequirementStatus } from '@/lib/types';

export default function HomePage() {
  const [rawInput, setRawInput] = useState('');
  const [presetId, setPresetId] = useState<PresetId>('marketing_site');
  const [result, setResult] = useState<BriefAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isComposerCollapsed, setIsComposerCollapsed] = useState(false);

  // Mobile split-screen tab switcher
  const [mobileTab, setMobileTab] = useState<'source' | 'review'>('review');

  // Evidence-anchor spotlight state
  const [activeClauseIds, setActiveClauseIds] = useState<number[]>([]);
  const [activeHighlightTone, setActiveHighlightTone] = useState<HighlightTone>('neutral');
  const [highlightNonce, setHighlightNonce] = useState(0);

  // Lightweight notice banner for Stage 6 placeholders
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const showTemporaryNotice = (message: string) => {
    setNoticeMessage(message);
    window.setTimeout(() => {
      setNoticeMessage((current) => (current === message ? null : current));
    }, 3500);
  };

  const handleAnalyze = async () => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setErrorMessage('Please paste a client request or choose one of the sample briefs first.');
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

  const handleNewBrief = () => {
    setResult(null);
    setRawInput('');
    setErrorMessage(null);
    setIsComposerCollapsed(false);
    setActiveClauseIds([]);
    setMobileTab('review');
  };

  const handleSpotlightClauses = (clauseIds: number[], tone: HighlightTone) => {
    if (clauseIds.length === 0) return;
    setActiveClauseIds(clauseIds);
    setActiveHighlightTone(tone);
    setHighlightNonce((n) => n + 1);

    // On mobile screens, switch to Original Request so user sees the spotlight immediately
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

  const renderStatusBadge = (status: RequirementStatus) => {
    if (status === 'Confirmed') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Confirmed
        </span>
      );
    }
    if (status === 'Unclear') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          Unclear
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-900 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-300">
        <HelpCircle className="h-3 w-3" aria-hidden="true" />
        Needs Your Call
      </span>
    );
  };

  const confirmedCount = result
    ? result.requirements.filter((r) => r.status === 'Confirmed').length
    : 0;
  const unclearCount = result
    ? result.requirements.filter((r) => r.status === 'Unclear').length
    : 0;
  const triageCount = result
    ? result.requirements.filter((r) => r.status === 'Needs_User_Call').length
    : 0;
  const missingCount = result ? result.missingDecisions.length : 0;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-slate-950">
      <Header
        presetId={presetId}
        onPresetChange={setPresetId}
        clarity={result ? result.clarity : null}
        hasResult={Boolean(result)}
        isAnalyzing={isAnalyzing}
        onNewBrief={handleNewBrief}
        onOpenAudit={() =>
          showTemporaryNotice('Verification Trace Inspector modal will be wired in Stage 6.')
        }
        onCopyBrief={() =>
          showTemporaryNotice('Copy Brief & Client Message exporters will be wired in Stage 6.')
        }
      />

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Stage 6 Placeholder Toast */}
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
        {result && (result.meta.mode === 'offline_fallback' || result.meta.warning) && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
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

              {/* Right Pane: Structured Brief Review (7 cols) — Stage 4 Shell + Interactive Anchor Test */}
              <section
                aria-label="Brief review workspace"
                className={`space-y-4 lg:col-span-7 ${
                  mobileTab === 'review' ? 'block' : 'hidden lg:block'
                }`}
              >
                {/* Run Metadata Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {result.meta.mode}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {result.meta.modelUsed}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 font-mono text-slate-500 dark:text-slate-400">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{(result.meta.latencyMs / 1000).toFixed(1)}s</span>
                  </div>
                </div>

                {/* High-Level Metric Summary (Color + Icon + Text) */}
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
                      {triageCount}
                    </p>
                  </div>

                  <div className="rounded-xl border border-rose-200 bg-white p-3 dark:border-rose-900/60 dark:bg-slate-900">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Missing</span>
                    </div>
                    <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                      {missingCount}
                    </p>
                  </div>
                </div>

                {/* Stage 4 Interactive Evidence-Anchor Preview (Replaced by Stage 5 Buckets & Triage) */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Evidence-Anchored Requirements (Stage 4 Split-Screen Check)
                      </h3>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Click any card or [C#] pill to spotlight left pane
                    </span>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    {result.requirements.map((req) => {
                      const isLinkedActive = req.clause_ids.some((id) =>
                        activeClauseIds.includes(id)
                      );
                      return (
                        <div
                          key={req.id}
                          onClick={() => handleSpotlightClauses(req.clause_ids, req.status)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSpotlightClauses(req.clause_ids, req.status);
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          className={`cursor-pointer rounded-lg border p-3 transition focus:outline-none focus:ring-2 focus:ring-blue-600/40 ${
                            isLinkedActive
                              ? 'border-blue-400 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/25'
                              : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {renderStatusBadge(req.status)}
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {req.category}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              {req.clause_ids.map((cid) => (
                                <button
                                  key={cid}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSpotlightClauses([cid], req.status);
                                  }}
                                  className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white transition hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:hover:bg-blue-600"
                                >
                                  [C{cid}]
                                </button>
                              ))}
                            </div>
                          </div>

                          <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                            {req.statement}
                          </p>
                          {req.risk_note && (
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                              {req.risk_note}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Stage 5 Slot Note */}
                  <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                    <strong>Next (Stage 5):</strong> Full HITL Triage Bar (Confirm / Ask Client +
                    Undo), grouped Confirmed/Unclear/Missing inline-editable buckets with live
                    Clarity Score recalculation, and Editable Deliverables Checklist will mount
                    here.
                  </div>
                </div>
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
                Pick one of the 3 sample briefs above or paste a client message to see the
                split-screen workspace: verbatim indexed clauses on the left, audited requirements
                and guardrail gaps on the right.
              </p>
            </section>
          )
        )}
      </main>

      {/* Subtle Non-Intrusive Footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white px-4 py-3 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Zero server storage (draft auto-saved locally) • BriefReady is a scoping aid, not legal
        counsel.
      </footer>
    </div>
  );
}