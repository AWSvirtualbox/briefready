'use client';

import { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  HelpCircle,
  X,
} from 'lucide-react';
import type {
  ExtractedRequirement,
  IndexedClause,
  RequirementStatus,
  VagueTermHit,
} from '@/lib/types';

export type HighlightTone = RequirementStatus | 'neutral';

interface SourcePaneProps {
  clauses: IndexedClause[];
  vagueHits: VagueTermHit[];
  requirements: ExtractedRequirement[];
  activeClauseIds: number[];
  activeHighlightTone: HighlightTone;
  highlightNonce: number;
  onSelectClause: (clauseId: number) => void;
  onClearSelection: () => void;
}

interface ClauseSummary {
  confirmed: number;
  unclear: number;
  triage: number;
}

function renderClauseTextWithVagueHits(
  clause: IndexedClause,
  hits: VagueTermHit[]
) {
  if (hits.length === 0) {
    return clause.text;
  }

  const validSortedHits = hits
    .map((hit) => ({
      hit,
      relStart: hit.startOffset - clause.startOffset,
      relEnd: hit.endOffset - clause.startOffset,
    }))
    .filter(
      (item) =>
        item.relStart >= 0 &&
        item.relEnd <= clause.text.length &&
        item.relStart < item.relEnd
    )
    .sort((a, b) => a.relStart - b.relStart);

  if (validSortedHits.length === 0) {
    return clause.text;
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  for (const { hit, relStart, relEnd } of validSortedHits) {
    if (relStart < cursor) {
      continue;
    }
    if (relStart > cursor) {
      nodes.push(clause.text.slice(cursor, relStart));
    }
    nodes.push(
      <mark
        key={`${clause.id}-${relStart}-${relEnd}`}
        title={`Vague term (${hit.category.replace('_', ' ')}): ${hit.riskHint}`}
        className="rounded bg-amber-100/90 px-0.5 text-amber-950 underline decoration-amber-500 decoration-dotted underline-offset-2 dark:bg-amber-900/50 dark:text-amber-100 dark:decoration-amber-400"
      >
        {clause.text.slice(relStart, relEnd)}
      </mark>
    );
    cursor = relEnd;
  }

  if (cursor < clause.text.length) {
    nodes.push(clause.text.slice(cursor));
  }

  return nodes;
}

export default function SourcePane({
  clauses,
  vagueHits,
  requirements,
  activeClauseIds,
  activeHighlightTone,
  highlightNonce,
  onSelectClause,
  onClearSelection,
}: SourcePaneProps) {
  const clauseRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  // Group vague hits by clauseId
  const vagueByClause = useMemo(() => {
    const map = new Map<number, VagueTermHit[]>();
    for (const hit of vagueHits) {
      const existing = map.get(hit.clauseId);
      if (existing) {
        existing.push(hit);
      } else {
        map.set(hit.clauseId, [hit]);
      }
    }
    return map;
  }, [vagueHits]);

  // Summarize requirement statuses anchored to each clause
  const statusByClause = useMemo(() => {
    const map = new Map<number, ClauseSummary>();
    for (const req of requirements) {
      for (const cid of req.clause_ids) {
        const entry = map.get(cid) ?? { confirmed: 0, unclear: 0, triage: 0 };
        if (req.status === 'Confirmed') entry.confirmed += 1;
        else if (req.status === 'Unclear') entry.unclear += 1;
        else if (req.status === 'Needs_User_Call') entry.triage += 1;
        map.set(cid, entry);
      }
    }
    return map;
  }, [requirements]);

  // Smoothly scroll to the first spotlighted clause whenever selection changes
  useEffect(() => {
    if (activeClauseIds.length === 0) return;
    const firstId = activeClauseIds[0];
    const el = clauseRefs.current[firstId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeClauseIds, highlightNonce]);

  const getSpotlightClasses = (isSpotlighted: boolean) => {
    if (!isSpotlighted) {
      return 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/60';
    }

    if (activeHighlightTone === 'Confirmed') {
      return 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-500/30 animate-clause-spotlight dark:border-emerald-500 dark:bg-emerald-950/40 dark:ring-emerald-500/30';
    }

    if (activeHighlightTone === 'Unclear') {
      return 'border-amber-500 bg-amber-50/85 ring-2 ring-amber-500/30 animate-clause-spotlight dark:border-amber-500 dark:bg-amber-950/40 dark:ring-amber-500/30';
    }

    if (activeHighlightTone === 'Needs_User_Call') {
      return 'border-purple-500 bg-purple-50/85 ring-2 ring-purple-500/30 animate-clause-spotlight dark:border-purple-500 dark:bg-purple-950/40 dark:ring-purple-500/30';
    }

    return 'border-blue-500 bg-blue-50/80 ring-2 ring-blue-500/30 animate-clause-spotlight dark:border-blue-500 dark:bg-blue-950/40 dark:ring-blue-500/30';
  };

  return (
    <aside
      aria-label="Original indexed client request"
      className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)] dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Pane Header */}
      <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Original Request
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {clauses.length} {clauses.length === 1 ? 'clause' : 'clauses'}
            </span>
          </div>

          {activeClauseIds.length > 0 && (
            <button
              type="button"
              onClick={onClearSelection}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Clear spotlight</span>
            </button>
          )}
        </div>

        {/* Accessible Legend (Color + Icon + Text) */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            Confirmed
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Unclear
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 font-medium text-purple-900 dark:border-purple-800/70 dark:bg-purple-950/50 dark:text-purple-300">
            <HelpCircle className="h-3 w-3" aria-hidden="true" />
            Needs Your Call
          </span>
        </div>
      </div>

      {/* Scrollable Indexed Clauses */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
        {clauses.map((clause) => {
          const isSpotlighted = activeClauseIds.includes(clause.id);
          const summary = statusByClause.get(clause.id) ?? {
            confirmed: 0,
            unclear: 0,
            triage: 0,
          };
          const hits = vagueByClause.get(clause.id) ?? [];

          return (
            <button
              key={`${clause.id}-${isSpotlighted ? highlightNonce : 0}`}
              ref={(node) => {
                clauseRefs.current[clause.id] = node;
              }}
              type="button"
              onClick={() => onSelectClause(clause.id)}
              aria-pressed={isSpotlighted}
              className={`group block w-full rounded-lg border p-3 text-left transition focus:outline-none focus:ring-2 focus:ring-blue-600/40 ${getSpotlightClasses(
                isSpotlighted
              )}`}
            >
              {/* Clause Top Metadata */}
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white dark:bg-slate-700">
                  [C{clause.id}]
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  {summary.confirmed > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Confirmed ({summary.confirmed})
                    </span>
                  )}
                  {summary.unclear > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      Unclear ({summary.unclear})
                    </span>
                  )}
                  {summary.triage > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-900 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-300">
                      <HelpCircle className="h-3 w-3" aria-hidden="true" />
                      Needs Your Call ({summary.triage})
                    </span>
                  )}
                </div>
              </div>

              {/* Verbatim Clause Text */}
              <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                {renderClauseTextWithVagueHits(clause, hits)}
              </p>

              {/* Subtle Vague Term Count Note */}
              {hits.length > 0 && (
                <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-300">
                  Flagged buzzwords:{' '}
                  <span className="font-medium">
                    {hits.map((h) => `"${h.term}"`).join(', ')}
                  </span>
                </p>
              )}
            </button>
          );
        })}
      </div>

      {/* Pane Footer Hint */}
      <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        Click any <span className="font-mono font-semibold">[C#]</span> pill on the right to
        spotlight its exact verbatim source sentence here.
      </div>
    </aside>
  );
}