'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  MessageSquarePlus,
  X,
} from 'lucide-react';
import { inferPresetFromText } from '@/lib/inferPreset';
import { SAMPLE_BRIEFS } from '@/lib/samples';
import { MAX_INPUT_CHARS } from '@/lib/tokenizer';
import type { PresetId } from '@/lib/types';

interface InputComposerProps {
  rawInput: string;
  onRawInputChange: (value: string) => void;
  onAnalyze: () => void;
  isAnalyzing: boolean;
  errorMessage: string | null;
  onSelectSample?: (presetId: PresetId, rawText: string) => void;
  presetId?: PresetId;
  onPresetChange?: (presetId: PresetId) => void;
  analyzedPresetId?: PresetId | null;
  hasResult?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const HUMAN_PROGRESS_MESSAGES = [
  'Reading the client’s message…',
  'Separating clear facts from vague requests…',
  'Checking for missing timelines, ownership & hidden scope…',
  'Drafting your scope summary & client reply…',
];

const SHORT_SAMPLE_LABELS: Record<string, string> = {
  'bakery-whatsapp': 'Bakery website',
  'saas-mvp-email': 'Coaching portal',
  'ecommerce-dm': 'Apparel store',
};

export default function InputComposer({
  rawInput,
  onRawInputChange,
  onAnalyze,
  isAnalyzing,
  errorMessage,
  onSelectSample,
  onPresetChange,
  hasResult = false,
  isCollapsed = false,
  onToggleCollapse,
}: InputComposerProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [isSlowWait, setIsSlowWait] = useState(false);

  useEffect(() => {
    if (!isAnalyzing) return;

    const t1 = window.setTimeout(() => setStepIndex(1), 1600);
    const t2 = window.setTimeout(() => setStepIndex(2), 5200);
    const t3 = window.setTimeout(() => setStepIndex(3), 10500);
    const tSlow = window.setTimeout(() => setIsSlowWait(true), 15000);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(tSlow);
    };
  }, [isAnalyzing]);

  const charCount = rawInput.length;
  const isOverLimit = charCount > MAX_INPUT_CHARS;
  const showCharCounter = charCount >= MAX_INPUT_CHARS * 0.7;
  const canSubmit = !isAnalyzing && rawInput.trim().length > 0 && !isOverLimit;

  const handleSubmit = () => {
    if (!canSubmit) return;
    setStepIndex(0);
    setIsSlowWait(false);

    if (onPresetChange) {
      onPresetChange(inferPresetFromText(rawInput));
    }
    onAnalyze();
  };

  const handleLoadSample = (samplePresetId: PresetId, rawText: string) => {
    if (isAnalyzing) return;
    if (onSelectSample) {
      onSelectSample(samplePresetId, rawText);
      return;
    }
    onPresetChange?.(samplePresetId);
    onRawInputChange(rawText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  if (hasResult && isCollapsed && !isAnalyzing && onToggleCollapse) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-white px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2.5">
          <FileText
            className="h-4 w-4 shrink-0 text-zinc-400"
            aria-hidden="true"
          />
          <p className="truncate text-[13px] text-zinc-600 dark:text-zinc-300">
            {rawInput.trim()}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[13px] font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <span>Edit message</span>
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  // Calm focused loading view
  if (isAnalyzing) {
    return (
      <section
        aria-live="polite"
        aria-label="Reviewing client message"
        className="mx-auto w-full max-w-2xl py-12 sm:py-20"
      >
        <div className="rounded-2xl border border-zinc-200/90 bg-white p-6 shadow-xs sm:p-8 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-[15px] font-medium text-zinc-900 dark:text-zinc-100">
            {HUMAN_PROGRESS_MESSAGES[stepIndex]}
          </p>

          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <div className="animate-progress-slide h-full w-1/3 rounded-full bg-zinc-900 dark:bg-zinc-100" />
          </div>

          <p className="mt-4 line-clamp-2 text-[13px] leading-relaxed text-zinc-400 dark:text-zinc-500">
            &ldquo;{rawInput.trim()}&rdquo;
          </p>

          {isSlowWait && (
            <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
              Double-checking every detail — almost ready.
            </p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Paste client message"
      className={`mx-auto w-full max-w-2xl ${
        hasResult ? 'py-2' : 'py-10 sm:py-16'
      }`}
    >
      {/* Headline (Intake Mode only) */}
      {!hasResult ? (
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[32px] sm:leading-[1.15] dark:text-zinc-100">
            Turn messy client messages into clear scope.
          </h1>
          <p className="mx-auto mt-2.5 max-w-lg text-sm leading-relaxed text-zinc-500 sm:text-[15px] dark:text-zinc-400">
            Paste a WhatsApp chat, email, or call note. Spot vague traps, lock
            confirmed scope, and copy a short client reply in seconds.
          </p>
        </div>
      ) : (
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Edit client message
          </h2>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <span>Cancel</span>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Single Elevated Composer Sheet */}
      <div
        className={`${
          hasResult ? '' : 'mt-8'
        } overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-xs transition focus-within:border-zinc-400 focus-within:ring-4 focus-within:ring-zinc-900/5 dark:border-zinc-800 dark:bg-zinc-900 dark:focus-within:border-zinc-600 dark:focus-within:ring-zinc-100/5`}
      >
        <label htmlFor="client-request-input" className="sr-only">
          Client message
        </label>
        <textarea
          id="client-request-input"
          rows={6}
          value={rawInput}
          maxLength={MAX_INPUT_CHARS}
          onChange={(e) => onRawInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Paste what your client sent — e.g. “Hey, need a modern website quickly for my bakery with a menu page and contact form. Maybe online orders ASAP if possible…”"
          className="block min-h-[168px] w-full resize-y border-0 bg-transparent px-4 pt-4 pb-3 text-[15px] leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:outline-none sm:px-5 sm:pt-5 dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />

        {/* Quiet Inner Action Bar */}
        <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 sm:px-5 dark:border-zinc-800/80">
          <div className="flex items-center gap-3 text-xs text-zinc-400 dark:text-zinc-500">
            {rawInput.length > 0 && (
              <button
                type="button"
                onClick={() => onRawInputChange('')}
                className="font-medium text-zinc-500 transition hover:text-zinc-900 focus:outline-none focus:underline dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                Clear
              </button>
            )}
            {showCharCounter ? (
              <span
                className={`font-mono tabular-nums ${
                  isOverLimit
                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {charCount.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()}
              </span>
            ) : (
              <span className="hidden sm:inline">Ctrl + Enter to review</span>
            )}
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-900 px-4 text-[13px] font-medium text-white transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 dark:focus:ring-zinc-100/25"
          >
            <span>{hasResult ? 'Re-analyze' : 'Review brief'}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Inline Validation Error */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 px-3.5 py-2.5 text-[13px] text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Quiet Single-Line Sample Triggers (Intake Mode only) */}
      {!hasResult && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span>Try an example:</span>
          {SAMPLE_BRIEFS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => handleLoadSample(sample.presetId, sample.rawText)}
              className="rounded-full border border-zinc-200/90 bg-white px-3 py-1 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {SHORT_SAMPLE_LABELS[sample.id] ?? sample.title}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

// --- Turn 2+ Client-Reply Merge Composer ---

interface ClientReplyComposerProps {
  nextTurnNumber: number;
  isMerging: boolean;
  errorMessage: string | null;
  isViewingHistoricalTurn?: boolean;
  onMergeReply: (replyText: string) => Promise<boolean>;
}

const SAMPLE_CLIENT_REPLY =
  'Launch by 25 Jan. Inquiries should go to my email hello@studio.in. Friday tak logo de dunga. Also please add an admin dashboard so staff can manage everything.';

export function ClientReplyComposer({
  nextTurnNumber,
  isMerging,
  errorMessage,
  isViewingHistoricalTurn = false,
  onMergeReply,
}: ClientReplyComposerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [replyText, setReplyText] = useState('');

  const trimmed = replyText.trim();
  const isOverLimit = replyText.length > MAX_INPUT_CHARS;
  const canSubmit = !isMerging && trimmed.length >= 5 && !isOverLimit;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const ok = await onMergeReply(trimmed);
    if (ok) {
      setReplyText('');
      setIsOpen(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSubmit();
    } else if (e.key === 'Escape' && !isMerging) {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  if (!isOpen) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-zinc-300/90 bg-white px-4 py-3 transition hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-zinc-600">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Got a client reply?
            </p>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
              Paste Turn {nextTurnNumber} answers to update readiness, spot
              scope creep, and regenerate follow-ups.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          <span>Paste Client Reply (Turn {nextTurnNumber})</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label={`Paste client reply for Turn ${nextTurnNumber}`}
      className="overflow-hidden rounded-2xl border border-zinc-300/90 bg-white shadow-xs dark:border-zinc-700 dark:bg-zinc-900"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800/80">
        <div className="flex items-center gap-2">
          <MessageSquarePlus
            className="h-4 w-4 text-zinc-600 dark:text-zinc-400"
            aria-hidden="true"
          />
          <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
            Paste Client Reply (Turn {nextTurnNumber})
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(false)}
          disabled={isMerging}
          aria-label="Close client reply composer"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {isViewingHistoricalTurn && (
        <div className="border-b border-amber-200/70 bg-amber-50/70 px-4 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          New replies automatically merge onto your latest turn (Turn{' '}
          {nextTurnNumber - 1}).
        </div>
      )}

      <div className="p-4">
        <label htmlFor="client-reply-merge-input" className="sr-only">
          Client reply text
        </label>
        <textarea
          id="client-reply-merge-input"
          autoFocus
          rows={4}
          value={replyText}
          maxLength={MAX_INPUT_CHARS}
          disabled={isMerging}
          onChange={(e) => setReplyText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Paste the client's WhatsApp or email reply — e.g. “Launch by 25 Jan, Razorpay KYC is ready. Friday tak logo de dunga. Also add an admin dashboard…”"
          className="block min-h-[108px] w-full resize-y rounded-xl border border-zinc-200 bg-zinc-50/60 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-zinc-900/5 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
        />

        {errorMessage && (
          <div
            role="alert"
            className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertCircle
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs text-zinc-400 dark:text-zinc-500">
            <button
              type="button"
              disabled={isMerging}
              onClick={() => setReplyText(SAMPLE_CLIENT_REPLY)}
              className="font-medium text-zinc-500 underline-offset-4 transition hover:text-zinc-900 hover:underline disabled:opacity-40 dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              Try sample reply
            </button>
            <span className="hidden sm:inline">Ctrl + Enter to merge</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isMerging}
              onClick={() => setIsOpen(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!canSubmit}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              <span>
                {isMerging
                  ? 'Reconciling reply…'
                  : `Merge Turn ${nextTurnNumber}`}
              </span>
              {!isMerging && (
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}