'use client';

import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  MessageSquarePlus,
  Undo2,
} from 'lucide-react';
import type { ExtractedRequirement } from '@/lib/types';
import type { HighlightTone } from '@/components/SourcePane';

export interface TriageHistoryItem {
  reqId: string;
  decision: 'confirmed' | 'ask_client';
  statement: string;
}

interface HitleTriageBarProps {
  pendingItems: ExtractedRequirement[];
  historyItems: TriageHistoryItem[];
  activeClauseIds: number[];
  onConfirmItem: (reqId: string) => void;
  onAskClientItem: (reqId: string) => void;
  onUndoItem: (reqId: string) => void;
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
}

export default function HitleTriageBar({
  pendingItems,
  historyItems,
  activeClauseIds,
  onConfirmItem,
  onAskClientItem,
  onUndoItem,
  onSpotlightClauses,
}: HitleTriageBarProps) {
  if (pendingItems.length === 0 && historyItems.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Human-in-the-loop triage"
      className="rounded-xl border border-purple-200 bg-purple-50/70 p-4 shadow-xs dark:border-purple-900/70 dark:bg-purple-950/30"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-purple-300 bg-purple-100 px-2.5 py-0.5 text-xs font-bold text-purple-900 dark:border-purple-700 dark:bg-purple-900/60 dark:text-purple-200">
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Needs Your Call
          </span>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {pendingItems.length > 0
              ? `${pendingItems.length} borderline ${
                  pendingItems.length === 1 ? 'item requires' : 'items require'
                } your scoping call`
              : 'All borderline items triaged'}
          </h3>
        </div>
        <span className="text-[11px] text-purple-900/80 dark:text-purple-200/80">
          Confirm to lock into scope, or Ask Client to generate a P1 question
        </span>
      </div>

      {/* Pending Items */}
      {pendingItems.length > 0 && (
        <div className="mt-3 space-y-2.5">
          {pendingItems.map((req) => {
            const isLinkedActive = req.clause_ids.some((id) =>
              activeClauseIds.includes(id)
            );

            return (
              <div
                key={req.id}
                onClick={() => onSpotlightClauses(req.clause_ids, 'Needs_User_Call')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSpotlightClauses(req.clause_ids, 'Needs_User_Call');
                  }
                }}
                role="button"
                tabIndex={0}
                className={`cursor-pointer rounded-lg border bg-white p-3.5 transition focus:outline-none focus:ring-2 focus:ring-purple-500/40 dark:bg-slate-900 ${
                  isLinkedActive
                    ? 'border-purple-500 ring-1 ring-purple-500/30'
                    : 'border-purple-200 hover:border-purple-400 dark:border-purple-800/80 dark:hover:border-purple-600'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-900 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                      <HelpCircle className="h-3 w-3" aria-hidden="true" />
                      Needs Your Call
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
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
                          onSpotlightClauses([cid], 'Needs_User_Call');
                        }}
                        className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white transition hover:bg-purple-600 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:bg-slate-700 dark:hover:bg-purple-600"
                      >
                        [C{cid}]
                      </button>
                    ))}
                  </div>
                </div>

                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {req.statement}
                </p>

                {req.risk_note && (
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {req.risk_note}
                  </p>
                )}

                {/* HITL Action Buttons */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onConfirmItem(req.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 dark:focus:ring-offset-slate-900"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Confirm (In Scope)</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAskClientItem(req.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-1 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60 dark:focus:ring-offset-slate-900"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ask Client (Add P1 Question)</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Decisions with One-Click Undo */}
      {historyItems.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-purple-200/80 pt-3 dark:border-purple-800/60">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-purple-900/80 dark:text-purple-300/80">
            Recent Triage Decisions
          </span>
          {historyItems.map((item) => (
            <div
              key={item.reqId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/80"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {item.decision === 'confirmed' ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Confirmed
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Ask Client (P1)
                  </span>
                )}
                <span className="truncate text-slate-700 dark:text-slate-300">
                  {item.statement}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onUndoItem(item.reqId)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
                <span>Undo</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}