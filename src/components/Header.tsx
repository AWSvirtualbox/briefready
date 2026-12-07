'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  FileCheck2,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { PRESET_LIST } from '@/lib/presets';
import type { ClarityScoreBreakdown, PresetId } from '@/lib/types';

interface HeaderProps {
  presetId: PresetId;
  onPresetChange: (presetId: PresetId) => void;
  clarity: ClarityScoreBreakdown | null;
  hasResult: boolean;
  isAnalyzing: boolean;
  onNewBrief: () => void;
  onOpenAudit: () => void;
  onCopyBrief: () => void;
}

const THEME_STORAGE_KEY = 'briefready_theme';

export default function Header({
  presetId,
  onPresetChange,
  clarity,
  hasResult,
  isAnalyzing,
  onNewBrief,
  onOpenAudit,
  onCopyBrief,
}: HeaderProps) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const shouldBeDark = saved === 'dark';
      setIsDark(shouldBeDark);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    } catch {
      // Keep Light Mode default if localStorage is unavailable
    }
  }, []);

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  };

  const renderClarityBadge = () => {
    if (!clarity) return null;

    if (clarity.riskLevel === 'Low Risk') {
      return (
        <div
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
          title={`Clarity Score: ${clarity.score}/100 (${clarity.riskLevel})`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{clarity.score}/100</span>
          <span className="hidden sm:inline">• Low Risk</span>
        </div>
      );
    }

    if (clarity.riskLevel === 'Moderate Risk') {
      return (
        <div
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300"
          title={`Clarity Score: ${clarity.score}/100 (${clarity.riskLevel})`}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{clarity.score}/100</span>
          <span className="hidden sm:inline">• Moderate Risk</span>
        </div>
      );
    }

    return (
      <div
        className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300"
        title={`Clarity Score: ${clarity.score}/100 (${clarity.riskLevel})`}
      >
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{clarity.score}/100</span>
        <span className="hidden sm:inline">• High Scope Creep Risk</span>
      </div>
    );
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs dark:bg-blue-600">
            <FileCheck2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                BriefReady
              </h1>
              <span className="hidden rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 sm:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Zero-Assumption
              </span>
            </div>
            <p className="hidden text-xs text-slate-500 md:block dark:text-slate-400">
              Evidence-anchored project brief review
            </p>
          </div>
        </div>

        {/* Center / Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Preset Selector */}
          <label className="sr-only" htmlFor="header-preset-select">
            Project Preset
          </label>
          <select
            id="header-preset-select"
            value={presetId}
            disabled={isAnalyzing}
            onChange={(e) => onPresetChange(e.target.value as PresetId)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-xs transition hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-slate-600"
          >
            {PRESET_LIST.map((preset) => (
              <option key={preset.id} value={preset.id}>
                Preset: {preset.shortLabel}
              </option>
            ))}
          </select>

          {/* Live Clarity Score Pill */}
          {renderClarityBadge()}

          {/* Verification Trace Button (wired to Stage 6 Audit Inspector) */}
          <button
            type="button"
            onClick={onOpenAudit}
            disabled={!hasResult}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Inspect 3-Layer Verification Trace"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span className="hidden md:inline">Verification Trace</span>
          </button>

          {/* Copy Brief Button (wired to Stage 6 Exporter) */}
          <button
            type="button"
            onClick={onCopyBrief}
            disabled={!hasResult}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Copy structured brief"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Copy Brief</span>
          </button>

          {/* New Brief / Clear Button */}
          {hasResult && (
            <button
              type="button"
              onClick={onNewBrief}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/30 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-rose-700 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
              title="Start a new brief"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">New Brief</span>
            </button>
          )}

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-slate-700" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}