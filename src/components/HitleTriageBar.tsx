'use client';

import { Check, MessageSquare, Quote } from 'lucide-react';
import { DEFAULT_HITL_REASON, sanitizeRiskNote } from '@/lib/guardrail';
import type { ExtractedRequirement } from '@/lib/types';
import type { HighlightTone } from '@/components/SourcePane';

interface HitleTriageBarProps {
  pendingItems: ExtractedRequirement[];
  activeClauseIds: number[];
  onConfirmItem: (reqId: string) => void;
  onAskClientItem: (reqId: string) => void;
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
}

export default function HitleTriageBar({
  pendingItems,
  activeClauseIds,
  onConfirmItem,
  onAskClientItem,
  onSpotlightClauses,
}: HitleTriageBarProps) {
  if (pendingItems.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Needs your call"
      className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
        <div className="flex items-center gap-2">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-violet-500"
            aria-hidden="true"
          />
          <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
            Needs your call
          </h3>
          <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
            {pendingItems.length}
          </span>
        </div>
        <span className="hidden text-xs text-zinc-400 sm:inline dark:text-zinc-500">
          Optional or tentative requests
        </span>
      </div>

      {/* Flat Action Queue */}
      <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
        {pendingItems.map((req) => {
          const isLinkedActive = req.clause_ids.some((id) =>
            activeClauseIds.includes(id)
          );
          const displayReason =
            sanitizeRiskNote(req.risk_note) ?? DEFAULT_HITL_REASON;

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
              className={`group cursor-pointer px-5 py-4 transition focus:outline-none focus:ring-2 focus:ring-inset focus:ring-zinc-900/15 dark:focus:ring-zinc-100/20 ${
                isLinkedActive
                  ? 'bg-violet-50/50 dark:bg-violet-950/20'
                  : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium leading-snug text-zinc-900 dark:text-zinc-100">
                  {req.statement}
                </p>

                {req.clause_ids.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSpotlightClauses(req.clause_ids, 'Needs_User_Call');
                    }}
                    title="Highlight in client message"
                    aria-label="Highlight in client message"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                  >
                    <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <p className="mt-1 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                {displayReason}
              </p>

              {/* Calm Decision Buttons */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onConfirmItem(req.id);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-[13px] font-medium text-white transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Include in scope</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAskClientItem(req.id);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-[13px] font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ask client</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}