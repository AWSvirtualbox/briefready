'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PRESET_LIST, getPresetById } from '@/lib/presets';
import { SAMPLE_BRIEFS } from '@/lib/samples';
import { MAX_INPUT_CHARS } from '@/lib/tokenizer';
import type { PresetId } from '@/lib/types';

interface InputComposerProps {
  rawInput: string;
  onRawInputChange: (value: string) => void;
  presetId: PresetId;
  onPresetChange: (presetId: PresetId) => void;
  isAnalyzing: boolean;
  hasResult: boolean;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onAnalyze: () => void;
  errorMessage: string | null;
}

const ANALYSIS_STEPS = [
  {
    id: 1,
    title: 'Indexing clauses & offsets',
    detail: 'Assigning deterministic [C1]..[Cn] pointers & scanning vague buzzwords',
  },
  {
    id: 2,
    title: 'Schema extraction (Pass 1)',
    detail: 'Extracting strictly anchored requirements, deliverables & questions',
  },
  {
    id: 3,
    title: 'Adversarial assumption audit (Pass 2)',
    detail: 'Checking every claim for unstated assumptions & demoting leaps',
  },
  {
    id: 4,
    title: 'Running 5-Pillar Guardrail',
    detail: 'Verifying missing project pillars & computing Clarity Score',
  },
];

export default function InputComposer({
  rawInput,
  onRawInputChange,
  presetId,
  onPresetChange,
  isAnalyzing,
  hasResult,
  isCollapsed,
  onToggleCollapse,
  onAnalyze,
  errorMessage,
}: InputComposerProps) {
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!isAnalyzing) return;

    const t0 = window.setTimeout(() => {
      setActiveStepIndex(0);
      setElapsedSeconds(0);
    }, 0);
    const t1 = window.setTimeout(() => setActiveStepIndex(1), 1200);
    const t2 = window.setTimeout(() => setActiveStepIndex(2), 6500);
    const t3 = window.setTimeout(() => setActiveStepIndex(3), 14500);
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearInterval(timer);
    };
  }, [isAnalyzing]);

  const charCount = rawInput.length;
  const isOverLimit = charCount > MAX_INPUT_CHARS;
  const isNearLimit = charCount >= MAX_INPUT_CHARS * 0.9;
  const activePreset = getPresetById(presetId);

  const handleAnalyzeClick = () => {
    setActiveStepIndex(0);
    setElapsedSeconds(0);
    onAnalyze();
  };

  const handleLoadSample = (samplePresetId: PresetId, rawText: string) => {
    onPresetChange(samplePresetId);
    onRawInputChange(rawText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isAnalyzing && rawInput.trim().length > 0 && !isOverLimit) {
        handleAnalyzeClick();
      }
    }
  };

  // Compact collapsed bar once a brief is loaded
  if (hasResult && isCollapsed && !isAnalyzing) {
    return (
      <section
        aria-label="Client request summary"
        className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Client Request Loaded
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {activePreset.name}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {charCount.toLocaleString()} chars
                </span>
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {rawInput.trim()}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <span>Edit Request / Re-analyze</span>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Paste client request"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 sm:text-lg dark:text-white">
            Paste Client Request
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
            Drop an unstructured WhatsApp message, email, or call note. BriefReady separates
            confirmed facts from vague buzzwords and missing decisions.
          </p>
        </div>

        {hasResult && !isAnalyzing && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <span>Collapse</span>
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Preset Pills */}
      <div className="mt-4">
        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          1. Project Preset (Guardrail Pillars)
        </span>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Project Preset">
          {PRESET_LIST.map((preset) => {
            const isSelected = preset.id === presetId;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={isAnalyzing}
                onClick={() => onPresetChange(preset.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-slate-600'
                }`}
                title={preset.description}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {activePreset.description}
        </p>
      </div>

      {/* One-Click Sample Briefs */}
      <div className="mt-4">
        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Or Try a Realistic Messy Sample
        </span>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SAMPLE_BRIEFS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={isAnalyzing}
              onClick={() => handleLoadSample(sample.presetId, sample.rawText)}
              className="group flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-left transition hover:border-blue-400 hover:bg-blue-50/40 focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700/80 dark:bg-slate-800/50 dark:hover:border-blue-500 dark:hover:bg-blue-950/30"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 group-hover:text-blue-700 dark:text-slate-100 dark:group-hover:text-blue-300">
                  {sample.title}
                </span>
                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                  {sample.badge}
                </span>
              </div>
              <span className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                {sample.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Textarea */}
      <div className="mt-4">
        <div className="flex items-center justify-between">
          <label
            htmlFor="client-request-input"
            className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
          >
            2. Unstructured Client Message
          </label>
          <span
            className={`font-mono text-xs ${
              isOverLimit
                ? 'font-semibold text-rose-600 dark:text-rose-400'
                : isNearLimit
                  ? 'font-medium text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {charCount.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} chars
          </span>
        </div>

        <textarea
          id="client-request-input"
          rows={6}
          value={rawInput}
          disabled={isAnalyzing}
          maxLength={MAX_INPUT_CHARS}
          onChange={(e) => onRawInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Example: Hey, need a modern website quickly for my bakery. Keep it simple and clean with a full menu page and contact form. Maybe online orders ASAP if possible..."
          className="mt-2 block w-full resize-y rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
        />
      </div>

      {/* Error Message */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Action Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {rawInput.length > 0 && !isAnalyzing && (
            <button
              type="button"
              onClick={() => onRawInputChange('')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-rose-600 focus:outline-none focus:underline dark:text-slate-400 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear text</span>
            </button>
          )}
          <span className="hidden text-xs text-slate-400 sm:inline dark:text-slate-500">
            Tip: Press Ctrl + Enter to analyze
          </span>
        </div>

        <button
          type="button"
          onClick={handleAnalyzeClick}
          disabled={isAnalyzing || rawInput.trim().length === 0 || isOverLimit}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus:ring-offset-slate-900"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Auditing Brief ({elapsedSeconds}s)...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{hasResult ? 'Re-Analyze Brief' : 'Analyze Brief'}</span>
            </>
          )}
        </button>
      </div>

      {/* Live 4-Step Progress Stepper */}
      {isAnalyzing && (
        <div
          aria-live="polite"
          className="mt-5 rounded-xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900/70 dark:bg-blue-950/30"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-blue-900 dark:text-blue-200">
              Three-Layer Anti-Hallucination Pipeline Running
            </span>
            <span className="font-mono text-xs text-blue-700 dark:text-blue-300">
              {elapsedSeconds}s elapsed • Dual-Pass Audit typically takes 10–30s
            </span>
          </div>

          <ol className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {ANALYSIS_STEPS.map((step, index) => {
              const isDone = index < activeStepIndex;
              const isCurrent = index === activeStepIndex;

              return (
                <li
                  key={step.id}
                  className={`rounded-lg border p-2.5 transition ${
                    isDone
                      ? 'border-emerald-200 bg-white dark:border-emerald-800/70 dark:bg-slate-900'
                      : isCurrent
                        ? 'border-blue-400 bg-white shadow-xs dark:border-blue-500 dark:bg-slate-900'
                        : 'border-slate-200/80 bg-white/60 opacity-65 dark:border-slate-800 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {isDone ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : isCurrent ? (
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin text-blue-600 dark:text-blue-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-slate-300 text-[10px] font-semibold text-slate-500 dark:border-slate-600 dark:text-slate-400">
                        {step.id}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {step.title}
                    </span>
                  </div>
                  <p className="mt-1 pl-6 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                    {step.detail}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}