'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Quote,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { HighlightTone } from '@/components/SourcePane';
import type { DiffChange, MergeDiffSummary } from '@/lib/types';

interface DiffSummaryPanelProps {
  diffSummary: MergeDiffSummary;
  /** Offset to convert 1-based [R#] reply clause IDs into combined SourcePane clause IDs */
  replyClauseIdOffset: number;
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
}

export default function DiffSummaryPanel({
  diffSummary,
  replyClauseIdOffset,
  onSpotlightClauses,
}: DiffSummaryPanelProps) {
  const [showStillOpen, setShowStillOpen] = useState(false);

  const scopeCreepChanges = diffSummary.changes.filter(
    (c) => c.status === 'scope_creep'
  );
  const conflictChanges = diffSummary.changes.filter(
    (c) => c.status === 'conflict'
  );
  const resolvedChanges = diffSummary.changes.filter(
    (c) => c.status === 'resolved'
  );
  const partialChanges = diffSummary.changes.filter(
    (c) => c.status === 'partial'
  );
  const stillOpenChanges = diffSummary.changes.filter(
    (c) => c.status === 'still_open'
  );

  const deltaPositive = diffSummary.scoreDelta > 0;
  const deltaNegative = diffSummary.scoreDelta < 0;

  const spotlightChange = (change: DiffChange, tone: HighlightTone) => {
    if (!change.replyClauseIds || change.replyClauseIds.length === 0) return;
    const mappedIds = change.replyClauseIds
      .map((id) => replyClauseIdOffset + id)
      .filter((id) => id > 0);
    if (mappedIds.length > 0) {
      onSpotlightClauses(mappedIds, tone);
    }
  };

  const renderQuoteButton = (change: DiffChange, tone: HighlightTone) => {
    if (!change.evidenceQuote) return null;
    const hasClauses =
      Boolean(change.replyClauseIds) && change.replyClauseIds!.length > 0;

    return (
      <button
        type="button"
        disabled={!hasClauses}
        onClick={() => spotlightChange(change, tone)}
        title={
          hasClauses
            ? 'Click to highlight quote in client reply'
            : 'Verbatim quote from client reply'
        }
        className="mt-1.5 inline-flex max-w-full items-start gap-1.5 rounded-lg border border-black/5 bg-white/80 px-2.5 py-1 text-left text-xs text-zinc-700 transition hover:bg-white disabled:cursor-default dark:border-white/10 dark:bg-zinc-900/70 dark:text-zinc-300 dark:hover:bg-zinc-900"
      >
        <Quote
          className="mt-0.5 h-3 w-3 shrink-0 opacity-60"
          aria-hidden="true"
        />
        <span className="italic">&ldquo;{change.evidenceQuote}&rdquo;</span>
      </button>
    );
  };

  return (
    <section
      aria-label={`Turn ${diffSummary.turnNumber} diff reconciliation`}
      className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white dark:border-zinc-800 dark:bg-zinc-900"
    >
      {/* Header: Turn Badge + Score Delta Pill + Counts */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center rounded-md bg-zinc-900 px-2 py-0.5 text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-950">
            Turn {diffSummary.turnNumber} Diff
          </span>

          {/* Readiness Score Delta: e.g. 34 -> 74 (+40) */}
          <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums dark:border-zinc-700 dark:bg-zinc-800/80">
            <span className="text-zinc-500 dark:text-zinc-400">
              {diffSummary.previousScore}
            </span>
            <ArrowRight
              className="h-3 w-3 text-zinc-400"
              aria-hidden="true"
            />
            <span className="text-zinc-900 dark:text-zinc-100">
              {diffSummary.newScore}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 ${
                deltaPositive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : deltaNegative
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {deltaPositive && (
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
              )}
              {deltaNegative && (
                <TrendingDown className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                ({deltaPositive ? '+' : ''}
                {diffSummary.scoreDelta})
              </span>
            </span>
          </div>
        </div>

        {/* Compact Status Pill Summary */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
          {diffSummary.resolvedCount > 0 && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              {diffSummary.resolvedCount} resolved
            </span>
          )}
          {diffSummary.partialCount > 0 && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              {diffSummary.partialCount} partial
            </span>
          )}
          {diffSummary.scopeCreepCount > 0 && (
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {diffSummary.scopeCreepCount} scope creep
            </span>
          )}
          {diffSummary.conflictCount > 0 && (
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {diffSummary.conflictCount} conflict
            </span>
          )}
          {diffSummary.stillOpenCount > 0 && (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              {diffSummary.stillOpenCount} open
            </span>
          )}
        </div>
      </div>

      {/* Body Sections */}
      <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
        {/* 1. Red Scope Creep & Conflict Alerts */}
        {(scopeCreepChanges.length > 0 || conflictChanges.length > 0) && (
          <div className="space-y-2.5 bg-rose-50/40 px-5 py-3.5 dark:bg-rose-950/20">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Scope creep &amp; conflicts flagged</span>
            </div>

            <div className="space-y-2">
              {[...scopeCreepChanges, ...conflictChanges].map((change) => (
                <div
                  key={change.id}
                  className="rounded-xl border border-rose-200/80 bg-white/90 px-3.5 py-2.5 dark:border-rose-900/60 dark:bg-zinc-900/80"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-rose-900 dark:text-rose-200">
                      {change.title}
                    </p>
                    <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      {change.status === 'scope_creep'
                        ? 'Unpriced add-on'
                        : 'Conflict'}
                    </span>
                  </div>

                  {change.previousValue && change.newValue && (
                    <p className="mt-1 font-mono text-[11px] text-rose-700 dark:text-rose-300">
                      {change.previousValue} → {change.newValue}
                    </p>
                  )}

                  <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {change.detail}
                  </p>
                  {renderQuoteButton(change, 'Unclear')}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 2. Green Verbatim-Quoted Resolutions */}
        {resolvedChanges.length > 0 && (
          <div className="space-y-2.5 bg-emerald-50/35 px-5 py-3.5 dark:bg-emerald-950/15">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Resolved from client reply</span>
            </div>

            <div className="space-y-2">
              {resolvedChanges.map((change) => (
                <div
                  key={change.id}
                  className="rounded-xl border border-emerald-200/70 bg-white/90 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-zinc-900/80"
                >
                  <p className="text-[13px] font-medium text-emerald-950 dark:text-emerald-200">
                    {change.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {change.detail}
                  </p>
                  {renderQuoteButton(change, 'Confirmed')}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. Amber Partial Promises (Not Yet Ready) */}
        {partialChanges.length > 0 && (
          <div className="space-y-2.5 bg-amber-50/40 px-5 py-3.5 dark:bg-amber-950/15">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Partial promises (still needs handoff)</span>
            </div>

            <div className="space-y-2">
              {partialChanges.map((change) => (
                <div
                  key={change.id}
                  className="rounded-xl border border-amber-200/80 bg-white/90 px-3.5 py-2.5 dark:border-amber-900/60 dark:bg-zinc-900/80"
                >
                  <p className="text-[13px] font-medium text-amber-950 dark:text-amber-200">
                    {change.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {change.detail}
                  </p>
                  {renderQuoteButton(change, 'Unclear')}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. Empty Change Notice (when reply resolved nothing and introduced no creep/conflicts) */}
        {resolvedChanges.length === 0 &&
          partialChanges.length === 0 &&
          scopeCreepChanges.length === 0 &&
          conflictChanges.length === 0 && (
            <div className="px-5 py-3.5 text-xs text-zinc-500 dark:text-zinc-400">
              No open blockers were concretely resolved by this reply. All
              previous blockers remain active below.
            </div>
          )}

        {/* 5. Collapsible Still-Open Blockers */}
        {stillOpenChanges.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowStillOpen((prev) => !prev)}
              aria-expanded={showStillOpen}
              className="flex w-full items-center justify-between px-5 py-3 text-left text-xs font-medium text-zinc-500 transition hover:bg-zinc-50/80 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800/40 dark:hover:text-zinc-200"
            >
              <span className="inline-flex items-center gap-1.5">
                {showStillOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <Clock className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                <span>
                  {stillOpenChanges.length}{' '}
                  {stillOpenChanges.length === 1
                    ? 'blocker still unanswered'
                    : 'blockers still unanswered'}
                </span>
              </span>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {showStillOpen ? 'Hide' : 'Show'}
              </span>
            </button>

            {showStillOpen && (
              <ul className="divide-y divide-zinc-100 border-t border-zinc-100 bg-zinc-50/40 px-5 dark:divide-zinc-800/80 dark:border-zinc-800/80 dark:bg-zinc-950/30">
                {stillOpenChanges.map((change) => (
                  <li
                    key={change.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {change.title}
                    </span>
                    {change.priority && (
                      <span className="shrink-0 font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                        {change.priority}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}