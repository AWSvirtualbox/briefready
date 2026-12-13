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
  Scissors,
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
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
          Kept
        </span>
      );
    }
    if (action === 'trimmed') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
          <Scissors aria-hidden="true" className="h-3 w-3" />
          Trimmed
        </span>
      );
    }
    if (action === 'demoted_to_unclear') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertTriangle aria-hidden="true" className="h-3 w-3" />
          Moved to unclear
        </span>
      );
    }
    if (action === 'demoted_to_triage') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
          <HelpCircle aria-hidden="true" className="h-3 w-3" />
          Needs your call
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
        <XCircle aria-hidden="true" className="h-3 w-3" />
        Removed (ungrounded)
      </span>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-inspector-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
              <ShieldCheck aria-hidden="true" className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="audit-inspector-title"
                className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100"
              >
                How this brief was verified
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Clause grounding, assumption checks, and clarity score breakdown
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close verification details"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Telemetry Summary Bar */}
        <div className="grid grid-cols-2 gap-3 border-b border-zinc-200/80 bg-zinc-50/80 px-5 py-3 text-xs sm:grid-cols-5 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
              Mode
            </span>
            <span className="mt-0.5 inline-block font-mono font-semibold text-zinc-900 dark:text-zinc-100">
              {result.meta.mode}
            </span>
          </div>

          <div>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
              Model
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 font-mono font-medium text-zinc-800 dark:text-zinc-200">
              <Cpu aria-hidden="true" className="h-3 w-3 text-zinc-400" />
              {result.meta.modelUsed}
            </span>
          </div>

          <div>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
              Latency
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 font-mono font-medium tabular-nums text-zinc-800 dark:text-zinc-200">
              <Clock aria-hidden="true" className="h-3 w-3 text-zinc-400" />
              {(result.meta.latencyMs / 1000).toFixed(1)}s
            </span>
          </div>

          <div>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
              Extracted
            </span>
            <span className="mt-0.5 inline-block font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
              {result.meta.pass1Count} items
            </span>
          </div>

          <div>
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
              Caught in audit
            </span>
            <span className="mt-0.5 inline-block font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-300">
              {result.meta.pass2StrippedOrDemoted}
            </span>
          </div>
        </div>

        {/* Scrollable Collapsible Layers */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {/* Layer 1 */}
          <div className="overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => toggleLayer('layer1')}
              aria-expanded={openLayers.layer1}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
            >
              <div className="flex items-center gap-2">
                {openLayers.layer1 ? (
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 text-zinc-400"
                  />
                ) : (
                  <ChevronRight
                    aria-hidden="true"
                    className="h-4 w-4 text-zinc-400"
                  />
                )}
                <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                  1. Indexed clauses &amp; vague phrase scan
                </span>
              </div>
              <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                {result.clauses.length} clauses · {result.vagueHits.length} vague
              </span>
            </button>

            {openLayers.layer1 && (
              <div className="space-y-4 border-t border-zinc-100 p-4 dark:border-zinc-800">
                <div className="space-y-1.5">
                  {result.clauses.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-start gap-2.5 rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-950/60"
                    >
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        [C{c.id}]
                      </span>
                      <span className="flex-1 text-zinc-800 dark:text-zinc-200">
                        {c.text}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">
                        {c.startOffset}–{c.endOffset}
                      </span>
                    </div>
                  ))}
                </div>

                {result.vagueHits.length > 0 && (
                  <div>
                    <h4 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      Vague phrases caught ({result.vagueHits.length})
                    </h4>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {result.vagueHits.map((hit, index) => (
                        <div
                          key={`${hit.clauseId}-${hit.startOffset}-${index}`}
                          className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-amber-800 dark:text-amber-300">
                              &ldquo;{hit.term}&rdquo;
                            </span>
                            <span className="font-mono text-[11px] text-zinc-400">
                              [C{hit.clauseId}]
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                            {hit.riskHint}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Layer 2 */}
          <div className="overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => toggleLayer('layer2')}
              aria-expanded={openLayers.layer2}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
            >
              <div className="flex items-center gap-2">
                {openLayers.layer2 ? (
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 text-zinc-400"
                  />
                ) : (
                  <ChevronRight
                    aria-hidden="true"
                    className="h-4 w-4 text-zinc-400"
                  />
                )}
                <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                  2. Assumption audit log
                </span>
              </div>
              <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                {result.auditLog.length} checked
              </span>
            </button>

            {openLayers.layer2 && (
              <div className="border-t border-zinc-100 p-4 dark:border-zinc-800">
                {result.auditLog.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    No assumption audit entries logged for this run.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {result.auditLog.map((entry, idx) => (
                      <div
                        key={`${entry.originalStatement}-${idx}`}
                        className="py-3 text-xs first:pt-0 last:pb-0"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {renderAuditActionBadge(entry.action)}
                          <div className="flex items-center gap-1">
                            {entry.clause_ids.map((cid) => (
                              <span
                                key={cid}
                                className="font-mono text-[11px] text-zinc-400"
                              >
                                [C{cid}]
                              </span>
                            ))}
                          </div>
                        </div>
                        <p className="mt-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                          {entry.originalStatement}
                        </p>
                        {entry.revisedStatement && (
                          <p className="mt-1 text-sky-800 dark:text-sky-300">
                            Revised: {entry.revisedStatement}
                          </p>
                        )}
                        <p className="mt-1 text-zinc-500 dark:text-zinc-400">
                          {entry.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Layer 3 */}
          <div className="overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => toggleLayer('layer3')}
              aria-expanded={openLayers.layer3}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
            >
              <div className="flex items-center gap-2">
                {openLayers.layer3 ? (
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 text-zinc-400"
                  />
                ) : (
                  <ChevronRight
                    aria-hidden="true"
                    className="h-4 w-4 text-zinc-400"
                  />
                )}
                <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                  3. Checklist coverage &amp; clarity score
                </span>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-zinc-700 dark:text-zinc-300">
                {result.clarity.score}/100
              </span>
            </button>

            {openLayers.layer3 && (
              <div className="space-y-3 border-t border-zinc-100 p-4 text-xs dark:border-zinc-800">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
                    <span className="block text-[11px] text-zinc-500">
                      Covered basics
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {result.clarity.confirmedPillars} /{' '}
                      {result.clarity.totalPillars}
                    </span>
                  </div>
                  <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
                    <span className="block text-[11px] text-zinc-500">
                      Unclear items
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                      {result.clarity.unclearCount}
                    </span>
                  </div>
                  <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
                    <span className="block text-[11px] text-zinc-500">
                      Missing blockers
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                      {result.clarity.missingBlockers}
                    </span>
                  </div>
                  <div className="rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
                    <span className="block text-[11px] text-zinc-500">
                      Needs your call
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-violet-700 dark:text-violet-300">
                      {result.clarity.pendingTriageCount}
                    </span>
                  </div>
                </div>

                {result.meta.warning && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 p-3 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <ShieldAlert
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>{result.meta.warning}</span>
                  </div>
                )}

                {result.missingDecisions.length > 0 && (
                  <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200/80 dark:divide-zinc-800 dark:border-zinc-800">
                    {result.missingDecisions.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">
                          {m.label}
                        </span>
                        {m.isResolved ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                            Resolved
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-400">
                            <AlertCircle
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                            Open
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-200/80 bg-zinc-50/80 px-5 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
          <span className="font-mono text-[11px]">
            {new Date(result.meta.analyzedAt).toLocaleString()}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}