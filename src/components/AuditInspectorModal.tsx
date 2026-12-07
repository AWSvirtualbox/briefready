'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdversarialAuditAction,
  BriefAnalysisResult,
} from '@/lib/types';

interface AuditInspectorModalProps {
  isOpen: boolean;
  result: BriefAnalysisResult | null;
  onClose: () => void;
}

export default function AuditInspectorModal({
  isOpen,
  result,
  onClose,
}: AuditInspectorModalProps) {
  const [openLayers, setOpenLayers] = useState({
    layer1: true,
    layer2: true,
    layer3: true,
  });

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !result) return null;

  const toggleLayer = (key: 'layer1' | 'layer2' | 'layer3') => {
    setOpenLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderAuditActionBadge = (action: AdversarialAuditAction['action']) => {
    if (action === 'kept') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Kept
        </span>
      );
    }
    if (action === 'demoted_to_unclear') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          Demoted to Unclear
        </span>
      );
    }
    if (action === 'demoted_to_triage') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-900 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-300">
          <HelpCircle className="h-3 w-3" aria-hidden="true" />
          Demoted to Triage
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300">
        <XCircle className="h-3 w-3" aria-hidden="true" />
        Stripped (Assumption)
      </span>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-inspector-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="audit-inspector-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Three-Layer Verification Trace
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspect deterministic clause indexing, Pass 2 Adversarial Audit actions, and
                5-Pillar Guardrail scoring
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close verification trace modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Telemetry Summary Bar */}
        <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Mode
            </span>
            <span className="mt-0.5 inline-block font-mono font-bold text-slate-900 dark:text-slate-100">
              {result.meta.mode}
            </span>
          </div>

          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Model
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 font-mono font-semibold text-slate-800 dark:text-slate-200">
              <Cpu className="h-3 w-3 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              {result.meta.modelUsed}
            </span>
          </div>

          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Latency
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 font-mono font-semibold text-slate-800 dark:text-slate-200">
              <Clock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              {result.meta.latencyMs.toLocaleString()} ms
            </span>
          </div>

          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Pass 1 Extracted
            </span>
            <span className="mt-0.5 inline-block font-mono font-bold text-slate-900 dark:text-slate-100">
              {result.meta.pass1Count} items
            </span>
          </div>

          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Pass 2 Caught
            </span>
            <span className="mt-0.5 inline-block font-mono font-bold text-amber-700 dark:text-amber-300">
              {result.meta.pass2StrippedOrDemoted} stripped/demoted
            </span>
          </div>
        </div>

        {/* Scrollable Collapsible Layers */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {/* Layer 1: Deterministic Clause Index & Vague Pre-Scan */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => toggleLayer('layer1')}
              aria-expanded={openLayers.layer1}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <div className="flex items-center gap-2">
                {openLayers.layer1 ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                )}
                <span className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                  Layer 1
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Indexed Span Grounding & Vague Buzzword Pre-Scan
                </span>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {result.clauses.length} clauses • {result.vagueHits.length} vague hits
              </span>
            </button>

            {openLayers.layer1 && (
              <div className="space-y-4 border-t border-slate-200 p-4 dark:border-slate-800">
                {/* Indexed Clauses */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Deterministic Clause Offsets
                  </h4>
                  <div className="mt-2 space-y-1.5">
                    {result.clauses.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <span className="shrink-0 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-slate-700">
                          [C{c.id}]
                        </span>
                        <span className="flex-1 text-slate-800 dark:text-slate-200">
                          {c.text}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {c.startOffset}–{c.endOffset}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Vague Term Hits */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Deterministic Vague-Term Hits ({result.vagueHits.length})
                  </h4>
                  {result.vagueHits.length === 0 ? (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      No vague buzzwords matched during pre-scan.
                    </p>
                  ) : (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {result.vagueHits.map((hit, index) => (
                        <div
                          key={`${hit.clauseId}-${hit.startOffset}-${index}`}
                          className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-xs dark:border-amber-900/70 dark:bg-amber-950/30"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-amber-950 dark:text-amber-200">
                              &ldquo;{hit.term}&rdquo;
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-amber-900 ring-1 ring-amber-200 dark:bg-slate-900 dark:text-amber-300 dark:ring-amber-800">
                                {hit.category}
                              </span>
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-slate-700">
                                [C{hit.clauseId}]
                              </span>
                            </div>
                          </div>
                          <p className="mt-1 text-[11px] text-amber-900/90 dark:text-amber-200/80">
                            {hit.riskHint}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Layer 2: Pass 2 Adversarial Assumption Audit */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => toggleLayer('layer2')}
              aria-expanded={openLayers.layer2}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <div className="flex items-center gap-2">
                {openLayers.layer2 ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                )}
                <span className="text-xs font-bold uppercase tracking-wide text-purple-700 dark:text-purple-400">
                  Layer 2
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Pass 2 Adversarial Assumption Audit Log
                </span>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {result.auditLog.length} audited claims
              </span>
            </button>

            {openLayers.layer2 && (
              <div className="border-t border-slate-200 p-4 dark:border-slate-800">
                {result.auditLog.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No Pass 2 adversarial audit entries logged for this run.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {result.auditLog.map((entry, idx) => (
                      <div
                        key={`${entry.originalStatement}-${idx}`}
                        className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {renderAuditActionBadge(entry.action)}
                          <div className="flex flex-wrap items-center gap-1">
                            {entry.clause_ids.map((cid) => (
                              <span
                                key={cid}
                                className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-slate-700"
                              >
                                [C{cid}]
                              </span>
                            ))}
                          </div>
                        </div>
                        <p className="mt-2 font-semibold text-slate-900 dark:text-slate-100">
                          {entry.originalStatement}
                        </p>
                        <p className="mt-1 text-slate-600 dark:text-slate-400">
                          <span className="font-semibold">Audit reason: </span>
                          {entry.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Layer 3: 5-Pillar Guardrail & Deterministic Clarity Score */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => toggleLayer('layer3')}
              aria-expanded={openLayers.layer3}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <div className="flex items-center gap-2">
                {openLayers.layer3 ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
                )}
                <span className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  Layer 3
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  5-Pillar Guardrail & Live Clarity Score Breakdown
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                {result.clarity.score}/100 ({result.clarity.riskLevel})
              </span>
            </button>

            {openLayers.layer3 && (
              <div className="space-y-3 border-t border-slate-200 p-4 text-xs dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Confirmed Pillars
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {result.clarity.confirmedPillars} / {result.clarity.totalPillars}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Unclear Terms
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-bold text-amber-700 dark:text-amber-300">
                      {result.clarity.unclearCount}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Missing Blockers
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-bold text-rose-700 dark:text-rose-300">
                      {result.clarity.missingBlockers}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Pending Triage
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-bold text-purple-700 dark:text-purple-300">
                      {result.clarity.pendingTriageCount}
                    </span>
                  </div>
                </div>

                {result.meta.warning && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <span className="font-semibold">Pipeline Warning: </span>
                      <span>{result.meta.warning}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  {result.missingDecisions.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        [{m.priority}] {m.label}
                      </span>
                      {m.isResolved ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Resolved
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          To be confirmed
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <span className="font-mono text-[11px]">
            Analyzed: {new Date(result.meta.analyzedAt).toLocaleString()}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            Close Trace
          </button>
        </div>
      </div>
    </div>
  );
}