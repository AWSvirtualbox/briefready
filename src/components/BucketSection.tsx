'use client';

import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ExtractedRequirement, MissingDecision, QuestionPriority } from '@/lib/types';
import type { HighlightTone } from '@/components/SourcePane';

interface BucketSectionProps {
  requirements: ExtractedRequirement[];
  missingDecisions: MissingDecision[];
  activeClauseIds: number[];
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
  onUpdateMissingDecision: (
    decisionId: string,
    nextValue: string,
    isResolved: boolean
  ) => void;
}

function PriorityBadge({ priority }: { priority: QuestionPriority }) {
  if (priority === 'P1') {
    return (
      <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300">
        P1 Blocker
      </span>
    );
  }
  if (priority === 'P2') {
    return (
      <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
        P2 Important
      </span>
    );
  }
  return (
    <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      P3 Polish
    </span>
  );
}

export default function BucketSection({
  requirements,
  missingDecisions,
  activeClauseIds,
  onSpotlightClauses,
  onUpdateMissingDecision,
}: BucketSectionProps) {
  const [editingDecisionId, setEditingDecisionId] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');

  const confirmedReqs = requirements.filter((r) => r.status === 'Confirmed');
  const unclearReqs = requirements.filter((r) => r.status === 'Unclear');
  const resolvedMissingCount = missingDecisions.filter((m) => m.isResolved).length;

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

  return (
    <div className="space-y-4">
      {/* 1. Confirmed Requirements */}
      <section
        aria-label="Confirmed requirements"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Confirmed
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Confirmed Requirements
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {confirmedReqs.length}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Explicitly backed by verbatim clauses
          </span>
        </div>

        {confirmedReqs.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No confirmed requirements yet. Confirm a borderline item above or re-analyze with
            more specific details.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {confirmedReqs.map((req) => {
              const isLinkedActive = req.clause_ids.some((id) =>
                activeClauseIds.includes(id)
              );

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
                  className={`cursor-pointer rounded-lg border p-3 transition focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                    isLinkedActive
                      ? 'border-emerald-500 bg-emerald-50/50 dark:border-emerald-500 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-slate-50/40 hover:border-emerald-300 hover:bg-emerald-50/20 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-emerald-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Confirmed
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {req.category}
                      </span>
                      {req.triage_decision === 'confirmed' && (
                        <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                          Confirmed via Triage
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {req.clause_ids.map((cid) => (
                        <button
                          key={cid}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSpotlightClauses([cid], 'Confirmed');
                          }}
                          className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white transition hover:bg-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-slate-700 dark:hover:bg-emerald-600"
                        >
                          [C{cid}]
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {req.statement}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Unclear Terms & Buzzwords */}
      <section
        aria-label="Unclear terms and risks"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Unclear
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Unclear Terms & Scope Risks
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {unclearReqs.length}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Subjective adjectives, vague urgency, or unverified claims
          </span>
        </div>

        {unclearReqs.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No unclear or vague terms flagged in this request.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {unclearReqs.map((req) => {
              const isLinkedActive = req.clause_ids.some((id) =>
                activeClauseIds.includes(id)
              );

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
                  className={`cursor-pointer rounded-lg border p-3 transition focus:outline-none focus:ring-2 focus:ring-amber-500/40 ${
                    isLinkedActive
                      ? 'border-amber-500 bg-amber-50/60 dark:border-amber-500 dark:bg-amber-950/35'
                      : 'border-slate-200 bg-slate-50/40 hover:border-amber-300 hover:bg-amber-50/25 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-amber-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Unclear
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {req.category}
                      </span>
                      {req.triage_decision === 'ask_client' && (
                        <span className="rounded border border-amber-300 bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-200">
                          Added to P1 Questions
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {req.clause_ids.map((cid) => (
                        <button
                          key={cid}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSpotlightClauses([cid], 'Unclear');
                          }}
                          className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white transition hover:bg-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:bg-slate-700 dark:hover:bg-amber-600"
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
                    <div className="mt-2 rounded-md border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
                      <span className="font-semibold">Risk note: </span>
                      {req.risk_note}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Missing Decisions (5-Pillar Guardrail — Inline Editable) */}
      <section
        aria-label="Missing decisions"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              To be confirmed
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Missing Decisions
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {resolvedMissingCount}/{missingDecisions.length} resolved
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Click any field to fill in confirmed answers & live-update Clarity Score
          </span>
        </div>

        {missingDecisions.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-emerald-200 bg-emerald-50/40 px-3 py-4 text-center text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-300">
            All required project pillars are covered in this brief.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {missingDecisions.map((decision) => {
              const isEditing = editingDecisionId === decision.id;

              return (
                <div
                  key={decision.id}
                  className={`rounded-lg border p-3 transition ${
                    decision.isResolved
                      ? 'border-emerald-200 bg-emerald-50/35 dark:border-emerald-900/70 dark:bg-emerald-950/20'
                      : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <PriorityBadge priority={decision.priority} />
                      <h4 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                        {decision.label}
                      </h4>
                    </div>

                    {decision.isResolved ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Resolved
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300">
                        <AlertCircle className="h-3 w-3" aria-hidden="true" />
                        To be confirmed
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {decision.reason}
                  </p>

                  {/* Inline Value Editor */}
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
                          placeholder="Enter confirmed decision (e.g., Launch on Jan 20, client supplies photos)"
                          className="w-full flex-1 rounded-lg border border-blue-400 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-blue-500 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => commitDecisionEdit(decision.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={cancelEditingDecision}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => startEditingDecision(decision)}
                          className={`group inline-flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
                            decision.isResolved
                              ? 'border-emerald-300 bg-white font-medium text-slate-900 hover:border-emerald-500 dark:border-emerald-800 dark:bg-slate-900 dark:text-slate-100'
                              : 'border-dashed border-slate-300 bg-white font-medium text-slate-600 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:text-blue-300'
                          }`}
                        >
                          <span className="truncate">
                            {decision.isResolved
                              ? decision.value
                              : 'To be confirmed — click to enter decision'}
                          </span>
                          <Pencil
                            className="h-3 w-3 shrink-0 opacity-60 transition group-hover:opacity-100"
                            aria-hidden="true"
                          />
                        </button>

                        {decision.isResolved && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateMissingDecision(decision.id, 'To be confirmed', false)
                            }
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-300"
                            title="Reset back to To be confirmed"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Reset</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}