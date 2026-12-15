'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Gauge,
  Pencil,
  Quote,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import type { HighlightTone } from '@/components/SourcePane';
import { copyToClipboard, formatConfirmedScopeAsList } from '@/lib/exporter';
import {
  detectComplexitySignals,
  partitionConfirmedRequirements,
} from '@/lib/scopeSignals';
import type {
  ExtractedRequirement,
  MissingDecision,
  QuestionPriority,
} from '@/lib/types';

interface BucketSectionProps {
  requirements: ExtractedRequirement[];
  missingDecisions: MissingDecision[];
  activeClauseIds: number[];
  undoableReqIds?: string[];
  onUndoTriage?: (reqId: string) => void;
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
  onUpdateMissingDecision: (
    decisionId: string,
    nextValue: string,
    isResolved: boolean
  ) => void;
}

function PriorityDot({ priority }: { priority: QuestionPriority }) {
  if (priority === 'P1') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
        <span
          className="h-1.5 w-1.5 rounded-full bg-rose-500"
          aria-hidden="true"
        />
        Must confirm
      </span>
    );
  }
  if (priority === 'P2') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
        <span
          className="h-1.5 w-1.5 rounded-full bg-amber-500"
          aria-hidden="true"
        />
        Important
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
      <span
        className="h-1.5 w-1.5 rounded-full bg-zinc-400"
        aria-hidden="true"
      />
      Nice to know
    </span>
  );
}

export default function BucketSection({
  requirements,
  missingDecisions,
  activeClauseIds,
  undoableReqIds = [],
  onUndoTriage,
  onSpotlightClauses,
  onUpdateMissingDecision,
}: BucketSectionProps) {
  const [editingDecisionId, setEditingDecisionId] = useState<string | null>(
    null
  );
  const [draftValue, setDraftValue] = useState('');
  const [showResolvedMissing, setShowResolvedMissing] = useState(false);
  const [copiedScope, setCopiedScope] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const allConfirmedReqs = requirements.filter((r) => r.status === 'Confirmed');
  const { included: confirmedReqs, exclusions: excludedReqs } =
    partitionConfirmedRequirements(allConfirmedReqs);
  const unclearReqs = requirements.filter((r) => r.status === 'Unclear');

  const unresolvedMissing = missingDecisions.filter((m) => !m.isResolved);
  const resolvedMissing = missingDecisions.filter((m) => m.isResolved);

  const handleCopyConfirmedScope = async () => {
    const ok = await copyToClipboard(formatConfirmedScopeAsList(requirements));
    if (ok) {
      setCopiedScope(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedScope(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const startEditingDecision = (decision: MissingDecision) => {
    setEditingDecisionId(decision.id);
    setDraftValue(decision.isResolved ? decision.value : '');
  };

  const cancelEditingDecision = () => {
    setEditingDecisionId(null);
    setDraftValue('');
  };

  const commitDecisionEdit = (decisionId: string) => {
    const trimmed = draftValue.trim();
    if (!trimmed || trimmed.toLowerCase() === 'to be confirmed') {
      onUpdateMissingDecision(decisionId, 'To be confirmed', false);
    } else {
      onUpdateMissingDecision(decisionId, trimmed, true);
    }
    setEditingDecisionId(null);
    setDraftValue('');
  };

  const renderMissingDecisionRow = (decision: MissingDecision) => {
    const isEditing = editingDecisionId === decision.id;

    return (
      <div key={decision.id} className="px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {decision.label}
            </h4>
            {decision.resolutionStatus === 'partial' && !decision.isResolved && (
              <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                Promised later
              </span>
            )}
            {decision.isResolved && decision.resolvedInTurn && (
              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                Turn {decision.resolvedInTurn}
              </span>
            )}
          </div>
          {!decision.isResolved && <PriorityDot priority={decision.priority} />}
        </div>

        <p className="mt-1 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
          {decision.reason}
        </p>

        {decision.evidenceQuote && !isEditing && (
          <p className="mt-1.5 text-xs italic text-zinc-500 dark:text-zinc-400">
            Client wrote: &ldquo;{decision.evidenceQuote}&rdquo;
          </p>
        )}

        <div className="mt-2.5">
          {isEditing ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                autoFocus
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitDecisionEdit(decision.id);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditingDecision();
                  }
                }}
                placeholder="Type what was agreed (e.g. Launch Jan 20, client provides photos)…"
                className="w-full flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-zinc-500"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => commitDecisionEdit(decision.id)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={cancelEditingDecision}
                  aria-label="Cancel edit"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : decision.isResolved ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => startEditingDecision(decision)}
                className="group inline-flex max-w-full items-center gap-2 rounded-lg bg-emerald-50/70 px-3 py-1.5 text-left text-[13px] font-medium text-emerald-900 transition hover:bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/60"
              >
                <Check
                  className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="truncate">{decision.value}</span>
                <Pencil
                  className="h-3 w-3 shrink-0 opacity-0 transition group-hover:opacity-70"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateMissingDecision(decision.id, 'To be confirmed', false)
                }
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
                title="Mark as unresolved"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => startEditingDecision(decision)}
              className="group inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-3 py-1.5 text-[13px] text-zinc-500 transition hover:border-zinc-400 hover:bg-zinc-50 hover:text-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:bg-zinc-800/50 dark:hover:text-zinc-200"
            >
              <span>Know this already? Add answer…</span>
              <Pencil
                className="h-3 w-3 opacity-50 transition group-hover:opacity-100"
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Missing Details (Highest Leverage First) */}
      {missingDecisions.length > 0 && (
        <section
          aria-label="Missing details"
          className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  unresolvedMissing.length > 0
                    ? 'bg-rose-500'
                    : 'bg-emerald-500'
                }`}
                aria-hidden="true"
              />
              <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Missing details
              </h3>
              <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
                {unresolvedMissing.length > 0
                  ? `${unresolvedMissing.length} open`
                  : 'All covered'}
              </span>
            </div>
            <span className="hidden text-xs text-zinc-400 sm:inline dark:text-zinc-500">
              Fill in what you already know to raise clarity
            </span>
          </div>

          {unresolvedMissing.length > 0 && (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {unresolvedMissing.map(renderMissingDecisionRow)}
            </div>
          )}

          {/* Collapsible Resolved Items */}
          {resolvedMissing.length > 0 && (
            <div
              className={
                unresolvedMissing.length > 0
                  ? 'border-t border-zinc-100 dark:border-zinc-800/80'
                  : ''
              }
            >
              <button
                type="button"
                onClick={() => setShowResolvedMissing((prev) => !prev)}
                aria-expanded={showResolvedMissing}
                className="flex w-full items-center justify-between px-5 py-3 text-left text-xs font-medium text-zinc-500 transition hover:bg-zinc-50/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800/30 dark:hover:text-zinc-200"
              >
                <span className="inline-flex items-center gap-1.5">
                  {showResolvedMissing ? (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {resolvedMissing.length}{' '}
                    {resolvedMissing.length === 1
                      ? 'detail resolved'
                      : 'details resolved'}
                  </span>
                </span>
              </button>

              {showResolvedMissing && (
                <div className="divide-y divide-zinc-100 border-t border-zinc-100 bg-zinc-50/40 dark:divide-zinc-800/80 dark:border-zinc-800/80 dark:bg-zinc-950/30">
                  {resolvedMissing.map(renderMissingDecisionRow)}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. Vague & Risky Requests */}
      {unclearReqs.length > 0 && (
        <section
          aria-label="Vague and risky requests"
          className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                aria-hidden="true"
              />
              <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Vague &amp; risky requests
              </h3>
              <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
                {unclearReqs.length}
              </span>
            </div>
            <span className="hidden text-xs text-zinc-400 sm:inline dark:text-zinc-500">
              Click any item to highlight it in the message
            </span>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {unclearReqs.map((req) => {
              const isLinkedActive = req.clause_ids.some((id) =>
                activeClauseIds.includes(id)
              );
              const canUndo =
                Boolean(onUndoTriage) && undoableReqIds.includes(req.id);

              return (
                <div
                  key={req.id}
                  onClick={() => onSpotlightClauses(req.clause_ids, 'Unclear')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSpotlightClauses(req.clause_ids, 'Unclear');
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className={`group cursor-pointer px-5 py-3.5 transition focus:outline-none focus:ring-2 focus:ring-inset focus:ring-zinc-900/15 dark:focus:ring-zinc-100/20 ${
                    isLinkedActive
                      ? 'bg-amber-50/60 dark:bg-amber-950/20'
                      : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium leading-snug text-zinc-900 dark:text-zinc-100">
                        {req.statement}
                      </p>
                      {req.isScopeCreep && (
                        <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                          Scope creep
                        </span>
                      )}
                      {(req.addedInTurn ?? 1) > 1 && !req.isScopeCreep && (
                        <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                          Turn {req.addedInTurn}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {canUndo && onUndoTriage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUndoTriage(req.id);
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                          title="Undo your decision"
                        >
                          <Undo2 className="h-3 w-3" aria-hidden="true" />
                          <span>Undo</span>
                        </button>
                      )}
                      {req.clause_ids.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSpotlightClauses(req.clause_ids, 'Unclear');
                          }}
                          title="Highlight in client message"
                          aria-label="Highlight in client message"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        >
                          <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {req.risk_note && (
                    <p
                      className={`mt-1.5 border-l-2 pl-2.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400 ${
                        req.isScopeCreep
                          ? 'border-rose-400/80 dark:border-rose-500/60'
                          : 'border-amber-400/70 dark:border-amber-500/60'
                      }`}
                    >
                      {req.risk_note}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Confirmed Scope */}
      <section
        aria-label="Confirmed scope"
        className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
            <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Confirmed scope
            </h3>
            <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
              {confirmedReqs.length}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {allConfirmedReqs.length > 0 ? (
              <button
                type="button"
                onClick={handleCopyConfirmedScope}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                {copiedScope ? (
                  <>
                    <Check
                      className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy list</span>
                  </>
                )}
              </button>
            ) : (
              <span className="hidden text-xs text-zinc-400 sm:inline dark:text-zinc-500">
                Explicitly stated in the message
              </span>
            )}
          </div>
        </div>

        {confirmedReqs.length === 0 ? (
          <p className="px-5 py-5 text-[13px] text-zinc-500 dark:text-zinc-400">
            Nothing explicitly confirmed yet. Confirm an item above or edit the
            message with more specifics.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {confirmedReqs.map((req) => {
              const isLinkedActive = req.clause_ids.some((id) =>
                activeClauseIds.includes(id)
              );
              const complexitySignals = detectComplexitySignals(req);
              const canUndo =
                Boolean(onUndoTriage) && undoableReqIds.includes(req.id);

              return (
                <div
                  key={req.id}
                  onClick={() => onSpotlightClauses(req.clause_ids, 'Confirmed')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSpotlightClauses(req.clause_ids, 'Confirmed');
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className={`group cursor-pointer px-5 py-3.5 transition focus:outline-none focus:ring-2 focus:ring-inset focus:ring-zinc-900/15 dark:focus:ring-zinc-100/20 ${
                    isLinkedActive
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                      : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium leading-snug text-zinc-900 dark:text-zinc-100">
                          {req.statement}
                        </p>
                        {(req.addedInTurn ?? 1) > 1 && (
                          <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Turn {req.addedInTurn}
                          </span>
                        )}
                      </div>

                      {complexitySignals.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {complexitySignals.map((signal) => (
                            <span
                              key={signal.id}
                              title={signal.reason}
                              className="inline-flex cursor-help items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                            >
                              <Gauge
                                className="h-3 w-3 shrink-0 text-zinc-400"
                                aria-hidden="true"
                              />
                              <span>{signal.label}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {canUndo && onUndoTriage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUndoTriage(req.id);
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                          title="Undo your decision"
                        >
                          <Undo2 className="h-3 w-3" aria-hidden="true" />
                          <span>Undo</span>
                        </button>
                      )}
                      {req.clause_ids.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSpotlightClauses(req.clause_ids, 'Confirmed');
                          }}
                          title="Highlight in client message"
                          aria-label="Highlight in client message"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        >
                          <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Explicit Out-of-Scope Boundaries */}
        {excludedReqs.length > 0 && (
          <div className="border-t border-zinc-200/80 bg-zinc-50/50 dark:border-zinc-800 dark:bg-zinc-950/30">
            <div className="flex items-center gap-2 border-b border-zinc-100 px-5 py-2.5 dark:border-zinc-800/80">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-zinc-400"
                aria-hidden="true"
              />
              <h4 className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Out of scope
              </h4>
              <span className="font-mono text-xs tabular-nums text-zinc-400">
                {excludedReqs.length}
              </span>
            </div>

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {excludedReqs.map((req) => {
                const isLinkedActive = req.clause_ids.some((id) =>
                  activeClauseIds.includes(id)
                );
                return (
                  <div
                    key={req.id}
                    onClick={() =>
                      onSpotlightClauses(req.clause_ids, 'Confirmed')
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSpotlightClauses(req.clause_ids, 'Confirmed');
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    className={`flex cursor-pointer items-start justify-between gap-3 px-5 py-3 transition ${
                      isLinkedActive
                        ? 'bg-zinc-100 dark:bg-zinc-800/70'
                        : 'hover:bg-zinc-100/60 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <p className="text-sm text-zinc-600 dark:text-zinc-300">
                      {req.statement}
                    </p>
                    {req.clause_ids.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSpotlightClauses(req.clause_ids, 'Confirmed');
                        }}
                        title="Highlight in client message"
                        aria-label="Highlight in client message"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                      >
                        <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}