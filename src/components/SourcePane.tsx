'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Pencil, X } from 'lucide-react';
import { MAX_INPUT_CHARS } from '@/lib/tokenizer';
import type {
  IndexedClause,
  RequirementStatus,
  VagueTermHit,
} from '@/lib/types';

export type HighlightTone = RequirementStatus | 'neutral';

interface SourcePaneProps {
  rawInput: string;
  clauses: IndexedClause[];
  vagueHits: VagueTermHit[];
  activeClauseIds: number[];
  activeHighlightTone: HighlightTone;
  highlightNonce: number;
  isAnalyzing: boolean;
  onSelectClause: (clauseId: number) => void;
  onClearSelection: () => void;
  onReanalyze: (nextRawInput: string) => void;
}

type DocumentSegment =
  | { type: 'gap'; text: string; key: string }
  | { type: 'clause'; clause: IndexedClause; key: string };

function buildDocumentSegments(
  sourceText: string,
  clauses: IndexedClause[]
): DocumentSegment[] {
  if (clauses.length === 0) {
    return sourceText
      ? [{ type: 'gap', text: sourceText, key: 'raw-fallback' }]
      : [];
  }

  const sorted = [...clauses].sort((a, b) => a.startOffset - b.startOffset);
  const segments: DocumentSegment[] = [];
  let cursor = 0;

  for (const clause of sorted) {
    const validOffsets =
      clause.startOffset >= cursor &&
      clause.endOffset <= sourceText.length &&
      clause.startOffset < clause.endOffset;

    if (!validOffsets) {
      // Fallback safely if offsets don't align with sourceText
      return sorted.flatMap((c, idx) => {
        const items: DocumentSegment[] = [];
        if (idx > 0) {
          items.push({ type: 'gap', text: ' ', key: `space-${c.id}` });
        }
        items.push({ type: 'clause', clause: c, key: `clause-${c.id}` });
        return items;
      });
    }

    if (clause.startOffset > cursor) {
      segments.push({
        type: 'gap',
        text: sourceText.slice(cursor, clause.startOffset),
        key: `gap-${cursor}-${clause.startOffset}`,
      });
    }

    segments.push({
      type: 'clause',
      clause,
      key: `clause-${clause.id}`,
    });
    cursor = clause.endOffset;
  }

  if (cursor < sourceText.length) {
    segments.push({
      type: 'gap',
      text: sourceText.slice(cursor),
      key: `gap-tail-${cursor}`,
    });
  }

  return segments;
}

export default function SourcePane({
  rawInput,
  clauses,
  vagueHits,
  activeClauseIds,
  activeHighlightTone,
  highlightNonce,
  isAnalyzing,
  onSelectClause,
  onClearSelection,
  onReanalyze,
}: SourcePaneProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const clauseRefs = useRef<Record<number, HTMLSpanElement | null>>({});
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [inspectedHit, setInspectedHit] = useState<VagueTermHit | null>(null);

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

  const segments = useMemo(
    () => buildDocumentSegments(rawInput, clauses),
    [rawInput, clauses]
  );

  // Smoothly scroll to the first highlighted clause without hijacking desktop page scroll
  useEffect(() => {
    if (isEditing || activeClauseIds.length === 0) return;
    const firstId = activeClauseIds[0];
    const el = clauseRefs.current[firstId];
    if (!el) return;

    const container = scrollContainerRef.current;
    if (container && container.scrollHeight > container.clientHeight) {
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetTop =
        container.scrollTop +
        (elRect.top - containerRect.top) -
        container.clientHeight / 2 +
        elRect.height / 2;

      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    } else if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeClauseIds, highlightNonce, isEditing]);

  const getClauseHighlightClasses = (isSpotlighted: boolean) => {
    if (!isSpotlighted) {
      return 'hover:bg-zinc-100/90 dark:hover:bg-zinc-800/70';
    }

    if (activeHighlightTone === 'Confirmed') {
      return 'bg-emerald-100/80 text-zinc-950 animate-clause-spotlight dark:bg-emerald-500/20 dark:text-zinc-50';
    }
    if (activeHighlightTone === 'Unclear') {
      return 'bg-amber-100/90 text-zinc-950 animate-clause-spotlight dark:bg-amber-500/20 dark:text-zinc-50';
    }
    if (activeHighlightTone === 'Needs_User_Call') {
      return 'bg-violet-100/90 text-zinc-950 animate-clause-spotlight dark:bg-violet-500/20 dark:text-zinc-50';
    }
    return 'bg-zinc-200/80 text-zinc-950 animate-clause-spotlight dark:bg-zinc-700/60 dark:text-zinc-50';
  };

  const renderClauseContent = (clause: IndexedClause, hits: VagueTermHit[]) => {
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
      if (relStart < cursor) continue;
      if (relStart > cursor) {
        nodes.push(clause.text.slice(cursor, relStart));
      }

      const isInspected =
        inspectedHit?.clauseId === hit.clauseId &&
        inspectedHit?.startOffset === hit.startOffset;

      nodes.push(
        <mark
          key={`${clause.id}-${relStart}-${relEnd}`}
          title={hit.riskHint}
          onMouseEnter={() => setInspectedHit(hit)}
          onMouseLeave={() =>
            setInspectedHit((curr) =>
              curr?.clauseId === hit.clauseId &&
              curr?.startOffset === hit.startOffset
                ? null
                : curr
            )
          }
          onClick={(e) => {
            e.stopPropagation();
            setInspectedHit(hit);
            onSelectClause(clause.id);
          }}
          className={`cursor-help rounded-xs bg-transparent text-inherit underline decoration-amber-500/80 decoration-dotted decoration-2 underline-offset-4 transition ${
            isInspected
              ? 'bg-amber-100/80 dark:bg-amber-500/25'
              : 'hover:bg-amber-100/60 dark:hover:bg-amber-500/15'
          }`}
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
  };

  const handleOpenEdit = () => {
    setDraftText(rawInput);
    setInspectedHit(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setDraftText('');
  };

  const handleCommitReanalyze = () => {
    const trimmed = draftText.trim();
    if (!trimmed || trimmed.length > MAX_INPUT_CHARS || isAnalyzing) return;
    setIsEditing(false);
    onReanalyze(trimmed);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleCommitReanalyze();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelEdit();
    }
  };

  const draftLength = draftText.length;
  const isDraftOverLimit = draftLength > MAX_INPUT_CHARS;

  return (
    <aside
      aria-label="Client message"
      className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white lg:max-h-[calc(100vh-6.5rem)] dark:border-zinc-800/80 dark:bg-zinc-900"
    >
      {/* Clean Pane Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
        <h2 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
          Client message
        </h2>

        <div className="flex items-center gap-1.5">
          {!isEditing && activeClauseIds.length > 0 && (
            <button
              type="button"
              onClick={onClearSelection}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}

          {!isEditing && (
            <button
              type="button"
              onClick={handleOpenEdit}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>

      {/* Body: Inline Editor OR Natural Reading Document */}
      {isEditing ? (
        <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5">
          <label htmlFor="inline-source-editor" className="sr-only">
            Edit client message
          </label>
          <textarea
            id="inline-source-editor"
            autoFocus
            rows={9}
            value={draftText}
            maxLength={MAX_INPUT_CHARS}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={handleEditorKeyDown}
            className="min-h-[200px] w-full flex-1 resize-y rounded-xl border border-zinc-200 bg-zinc-50/50 p-3.5 text-[15px] leading-relaxed text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-zinc-900/5 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
          />

          <div className="mt-3 flex shrink-0 items-center justify-between gap-2">
            <span
              className={`text-xs ${
                isDraftOverLimit
                  ? 'font-medium text-rose-600 dark:text-rose-400'
                  : 'text-zinc-400 dark:text-zinc-500'
              }`}
            >
              {draftLength >= MAX_INPUT_CHARS * 0.7
                ? `${draftLength.toLocaleString()} / ${MAX_INPUT_CHARS.toLocaleString()}`
                : 'Ctrl + Enter to update'}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCommitReanalyze}
                disabled={
                  draftText.trim().length < 5 || isDraftOverLimit || isAnalyzing
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-[13px] font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
              >
                <span>Re-analyze</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={scrollContainerRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5"
          >
            <div className="whitespace-pre-wrap text-[15px] leading-7 text-zinc-800 dark:text-zinc-200">
              {segments.map((segment) => {
                if (segment.type === 'gap') {
                  return <span key={segment.key}>{segment.text}</span>;
                }

                const { clause } = segment;
                const isSpotlighted = activeClauseIds.includes(clause.id);
                const hits = vagueByClause.get(clause.id) ?? [];

                return (
                  <span
                    key={`${segment.key}-${isSpotlighted ? highlightNonce : 0}`}
                    ref={(node) => {
                      clauseRefs.current[clause.id] = node;
                    }}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSpotlighted}
                    onClick={() => onSelectClause(clause.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectClause(clause.id);
                      }
                    }}
                    className={`cursor-pointer rounded-sm px-0.5 py-0.5 transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-900/20 dark:focus:ring-zinc-100/25 ${getClauseHighlightClasses(
                      isSpotlighted
                    )}`}
                  >
                    {renderClauseContent(clause, hits)}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Quiet Contextual Hint Bar (Non-clipping hover/tap detail for vague phrases) */}
          {(inspectedHit || vagueHits.length > 0) && (
            <div className="shrink-0 border-t border-zinc-100 bg-zinc-50/70 px-5 py-2.5 text-xs dark:border-zinc-800/80 dark:bg-zinc-950/40">
              {inspectedHit ? (
                <div className="flex items-start justify-between gap-2 text-zinc-700 dark:text-zinc-300">
                  <p className="leading-snug">
                    <span className="font-semibold text-amber-800 dark:text-amber-300">
                      &ldquo;{inspectedHit.term}&rdquo;
                    </span>{' '}
                    — {inspectedHit.riskHint}
                  </p>
                  <button
                    type="button"
                    onClick={() => setInspectedHit(null)}
                    aria-label="Dismiss hint"
                    className="shrink-0 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <p className="text-zinc-500 dark:text-zinc-400">
                  <span className="underline decoration-amber-500/80 decoration-dotted decoration-2 underline-offset-4">
                    Underlined phrases
                  </span>{' '}
                  are vague or risky. Hover or tap one to see why.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  );
}