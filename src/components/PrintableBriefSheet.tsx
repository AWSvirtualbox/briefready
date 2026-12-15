import { sanitizeClientQuestionText } from '@/lib/exporter';
import { getPresetById } from '@/lib/presets';
import { partitionConfirmedRequirements } from '@/lib/scopeSignals';
import type {
  BriefAnalysisResult,
  ClientQuestion,
  DiffChange,
  QuestionPriority,
} from '@/lib/types';

interface PrintableBriefSheetProps {
  result: BriefAnalysisResult;
  isClientSafe?: boolean;
}

const PRIORITY_ORDER: Record<QuestionPriority, number> = {
  P1: 0,
  P2: 1,
  P3: 2,
};

const PRIORITY_LABELS: Record<QuestionPriority, string> = {
  P1: 'Must confirm',
  P2: 'Setup & content',
  P3: 'Design ref',
};

/**
 * Derives a clean, filename-safe proposal title for both the A4 print header
 * and temporary `document.title` (`BriefReady - <ProjectTitle>`).
 */
export function deriveProjectTitle(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const rawTitle =
    result.presetId !== 'general'
      ? `${preset.name} Scope Brief`
      : 'Project Scope Brief';
  return rawTitle.replace(/[<>:"/\\|?*]+/g, '').trim();
}

function formatPrintDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getScoreVerdict(score: number, isClientSafe: boolean): string {
  if (isClientSafe) {
    if (score >= 80) return 'Scope Aligned';
    if (score >= 50) return 'Almost Aligned';
    return 'Clarification Needed';
  }
  if (score >= 80) return 'Ready to Quote';
  if (score >= 50) return 'Almost Ready';
  return 'High Scope Creep Risk';
}

function getDiffStatusLabel(status: DiffChange['status']): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'resolved':
      return {
        label: 'Resolved',
        badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
      };
    case 'partial':
      return {
        label: 'Promised later',
        badgeClass: 'border-amber-300 bg-amber-50 text-amber-800',
      };
    case 'scope_creep':
      return {
        label: 'Unpriced add-on',
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      };
    case 'conflict':
      return {
        label: 'Conflict',
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      };
    default:
      return {
        label: 'Still open',
        badgeClass: 'border-zinc-300 bg-zinc-100 text-zinc-700',
      };
  }
}

export default function PrintableBriefSheet({
  result,
  isClientSafe = false,
}: PrintableBriefSheetProps) {
  const preset = getPresetById(result.presetId);
  const projectTitle = deriveProjectTitle(result);
  const turnCount = result.turnNumber ?? 1;
  const formattedDate = formatPrintDate(result.meta.analyzedAt);
  const scoreVerdict = getScoreVerdict(result.clarity.score, isClientSafe);

  const allConfirmed = result.requirements.filter(
    (r) => r.status === 'Confirmed'
  );
  const { included: lockedScope, exclusions } =
    partitionConfirmedRequirements(allConfirmed);

  const unclearReqs = isClientSafe
    ? []
    : result.requirements.filter((r) => r.status === 'Unclear');

  const openQuestions: ClientQuestion[] = result.questions
    .filter((q) => q.resolutionStatus !== 'resolved')
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

  const visibleDiffChanges = result.diffSummary
    ? result.diffSummary.changes.filter((change) => {
        if (
          isClientSafe &&
          (change.status === 'scope_creep' || change.status === 'conflict')
        ) {
          return false;
        }
        return change.status !== 'still_open';
      })
    : [];

  return (
    <article
      aria-label="Print-ready project scope brief"
      className="hidden bg-white text-zinc-950 print:block"
    >
      {/* 1. Proposal-Style Header */}
      <header className="break-inside-avoid-page border-b-2 border-zinc-900 pb-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
              BriefReady ·{' '}
              {isClientSafe
                ? 'Client Alignment Brief'
                : 'Project Scope & Alignment Brief'}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950">
              {projectTitle}
            </h1>
          </div>

          <div className="shrink-0 rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-2 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Readiness Score
            </p>
            <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-zinc-950">
              {result.clarity.score}
              <span className="text-xs font-medium text-zinc-500">/100</span>
            </p>
            <p className="text-[11px] font-medium text-zinc-700">
              {scoreVerdict}
            </p>
          </div>
        </div>

        {/* Proposal Metadata Strip */}
        <dl className="mt-4 grid grid-cols-4 gap-3 rounded-xl border border-zinc-200 bg-zinc-50/80 px-3.5 py-2.5 text-xs">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Project Preset
            </dt>
            <dd className="mt-0.5 font-semibold text-zinc-900">{preset.name}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Prepared Date
            </dt>
            <dd className="mt-0.5 font-semibold text-zinc-900">
              {formattedDate}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Revision Turn
            </dt>
            <dd className="mt-0.5 font-semibold text-zinc-900">
              Turn {turnCount}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Pillars Covered
            </dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-zinc-900">
              {result.clarity.confirmedPillars}/{result.clarity.totalPillars}
            </dd>
          </div>
        </dl>
      </header>

      {/* 2. Locked Scope */}
      <section className="mt-6">
        <h2 className="break-after-avoid-page border-b border-zinc-200 pb-1.5 text-xs font-bold uppercase tracking-[0.12em] text-zinc-700">
          1. Locked Scope ({lockedScope.length})
        </h2>

        {lockedScope.length === 0 ? (
          <p className="mt-2.5 text-xs text-zinc-600">
            No explicit scope deliverables have been locked yet. Confirm the
            open items below before starting work.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {lockedScope.map((req, index) => (
              <li
                key={req.id}
                className="break-inside-avoid-page flex items-start gap-2.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-[12.5px] leading-snug"
              >
                <span className="mt-0.5 font-mono text-[11px] font-semibold text-zinc-400">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700">
                      {req.category}
                    </span>
                    {(req.addedInTurn ?? 1) > 1 && (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800">
                        Turn {req.addedInTurn}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-medium text-zinc-900">
                    {req.statement}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Explicit Out-of-Scope Boundaries */}
        {exclusions.length > 0 && (
          <div className="mt-4 break-inside-avoid-page rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
              Explicitly Out of Scope ({exclusions.length})
            </h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-zinc-700">
              {exclusions.map((req) => (
                <li key={req.id}>{req.statement}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 3. Turn Diff Summary (Turn 2+ Only) */}
      {result.diffSummary && (
        <section className="mt-6">
          <div className="break-after-avoid-page flex items-center justify-between border-b border-zinc-200 pb-1.5">
            <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-zinc-700">
              2. Turn {result.diffSummary.turnNumber} Diff Reconciliation
            </h2>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-700">
              Score: {result.diffSummary.previousScore} &rarr;{' '}
              {result.diffSummary.newScore} (
              {result.diffSummary.scoreDelta >= 0 ? '+' : ''}
              {result.diffSummary.scoreDelta})
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] font-medium">
            <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
              {result.diffSummary.resolvedCount} Resolved
            </span>
            {result.diffSummary.partialCount > 0 && (
              <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                {result.diffSummary.partialCount} Promised later
              </span>
            )}
            {!isClientSafe && result.diffSummary.scopeCreepCount > 0 && (
              <span className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-800">
                {result.diffSummary.scopeCreepCount} Unpriced add-on
              </span>
            )}
            {!isClientSafe && result.diffSummary.conflictCount > 0 && (
              <span className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-800">
                {result.diffSummary.conflictCount} Conflict
              </span>
            )}
            {result.diffSummary.stillOpenCount > 0 && (
              <span className="rounded border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-zinc-700">
                {result.diffSummary.stillOpenCount} Still open
              </span>
            )}
          </div>

          {visibleDiffChanges.length > 0 && (
            <div className="mt-3 space-y-2">
              {visibleDiffChanges.map((change) => {
                const badge = getDiffStatusLabel(change.status);
                return (
                  <div
                    key={change.id}
                    className="break-inside-avoid-page rounded-lg border border-zinc-200 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-zinc-900">
                        {change.title}
                      </p>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.badgeClass}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    {change.previousValue && change.newValue && (
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-700">
                        {change.previousValue} &rarr; {change.newValue}
                      </p>
                    )}
                    <p className="mt-1 text-zinc-600">{change.detail}</p>
                    {change.evidenceQuote && (
                      <p className="mt-1 border-l-2 border-zinc-300 pl-2 italic text-zinc-600">
                        &ldquo;{change.evidenceQuote}&rdquo;
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 4. Key Project Decisions Status */}
      {result.missingDecisions.length > 0 && (
        <section className="mt-6">
          <h2 className="break-after-avoid-page border-b border-zinc-200 pb-1.5 text-xs font-bold uppercase tracking-[0.12em] text-zinc-700">
            {result.diffSummary ? '3.' : '2.'} Key Decisions &amp; Prerequisites
          </h2>

          <table className="mt-2.5 w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-300 text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="py-1.5 pr-3 font-semibold">Decision Item</th>
                <th className="py-1.5 pr-3 font-semibold">Agreed / Current</th>
                <th className="py-1.5 text-right font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {result.missingDecisions.map((item) => (
                <tr key={item.id} className="break-inside-avoid-page align-top">
                  <td className="py-2 pr-3 font-semibold text-zinc-900">
                    {item.label}
                  </td>
                  <td className="py-2 pr-3 text-zinc-700">{item.value}</td>
                  <td className="py-2 text-right">
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        item.isResolved
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : item.resolutionStatus === 'partial'
                            ? 'border-amber-300 bg-amber-50 text-amber-800'
                            : 'border-zinc-300 bg-zinc-100 text-zinc-700'
                      }`}
                    >
                      {item.isResolved
                        ? 'Confirmed'
                        : item.resolutionStatus === 'partial'
                          ? 'Promised later'
                          : 'To confirm'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* 5. Open Questions to Confirm */}
      <section className="mt-6">
        <h2 className="break-after-avoid-page border-b border-zinc-200 pb-1.5 text-xs font-bold uppercase tracking-[0.12em] text-zinc-700">
          Open Questions to Confirm ({openQuestions.length})
        </h2>

        {openQuestions.length === 0 ? (
          <p className="mt-2.5 text-xs text-zinc-600">
            All key clarification questions have been answered.
          </p>
        ) : (
          <ol className="mt-3 space-y-2">
            {openQuestions.map((q, index) => {
              const cleanQuestion =
                sanitizeClientQuestionText(q.question) || q.question;
              return (
                <li
                  key={q.id}
                  className="break-inside-avoid-page flex items-start justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2 text-[12.5px] leading-snug"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="font-mono text-xs font-bold text-zinc-500">
                      {index + 1}.
                    </span>
                    <span className="text-zinc-900">{cleanQuestion}</span>
                  </div>
                  <span className="shrink-0 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600">
                    {PRIORITY_LABELS[q.priority]}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* 6. Unclear Requests & Scope Notes (Full Audit View Only) */}
      {!isClientSafe && unclearReqs.length > 0 && (
        <section className="mt-6">
          <h2 className="break-after-avoid-page border-b border-zinc-200 pb-1.5 text-xs font-bold uppercase tracking-[0.12em] text-zinc-700">
            Items Flagged for Clarification ({unclearReqs.length})
          </h2>

          <ul className="mt-3 space-y-2">
            {unclearReqs.map((req) => (
              <li
                key={req.id}
                className="break-inside-avoid-page rounded-lg border border-amber-200 bg-amber-50/40 px-3 py-2 text-xs"
              >
                <p className="font-semibold text-zinc-900">{req.statement}</p>
                {req.risk_note && (
                  <p className="mt-1 text-zinc-700">{req.risk_note}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 7. Client Alignment Sign-Off Footer */}
      <footer className="mt-8 break-inside-avoid-page border-t-2 border-zinc-900 pt-4">
        <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-zinc-800">
          Client Alignment Sign-Off
        </h2>
        <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
          By signing or replying in writing to confirm this brief, both parties
          align on the locked scope and open items above before final delivery
          scheduling begins.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-8 text-xs">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Client Name &amp; Approval
            </p>
            <div className="mt-7 border-b border-zinc-400" />
            <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
              <span>Signature / Written Confirmation</span>
              <span>Date: ____ / ____ / ______</span>
            </div>
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Prepared By (Freelancer / Studio)
            </p>
            <div className="mt-7 border-b border-zinc-400" />
            <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
              <span>Signature</span>
              <span>Date: ____ / ____ / ______</span>
            </div>
          </div>
        </div>

        <p className="mt-5 text-center text-[10px] text-zinc-400">
          Prepared locally with BriefReady · Evidence-anchored scoping aid (not
          legal counsel)
        </p>
      </footer>
    </article>
  );
}