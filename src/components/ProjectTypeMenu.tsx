'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { PRESET_LIST, getPresetById } from '@/lib/presets';
import type { PresetId } from '@/lib/types';

interface ProjectTypeMenuProps {
  activePresetId: PresetId;
  suggestedPresetId: PresetId;
  isAutoSelected: boolean;
  disabled?: boolean;
  onSelectPreset: (nextPresetId: PresetId) => void;
}

const SHORT_PILLAR_LABELS: Record<string, string> = {
  visual_references: 'Visual style & reference links',
  auth_roles: 'User roles & login method',
  data_ownership: 'Database & cloud ownership',
  catalog_inventory: 'Catalog size & inventory',
  payment_gateway: 'Payment gateway & tax',
  shipping_rules: 'Shipping & COD rules',
};

export default function ProjectTypeMenu({
  activePresetId,
  suggestedPresetId,
  isAutoSelected,
  disabled = false,
  onSelectPreset,
}: ProjectTypeMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activePreset = getPresetById(activePresetId);

  const basePillarKeys = useMemo(() => {
    const generalPreset = getPresetById('general');
    return new Set(generalPreset.pillars.map((p) => p.key));
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleChoose = (nextId: PresetId) => {
    setIsOpen(false);
    if (nextId === activePresetId) return;
    onSelectPreset(nextId);
  };

  return (
    <div className="relative" ref={menuRef}>
      {/* Quiet Trigger Pill */}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        title="See what checks run for this project type or switch"
        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-zinc-200/90 bg-zinc-50/80 px-2.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-800/70 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:focus:ring-zinc-100/20"
      >
        <SlidersHorizontal
          className="h-3 w-3 text-zinc-400 dark:text-zinc-500"
          aria-hidden="true"
        />
        <span>{activePreset.shortLabel}</span>
        {isAutoSelected && (
          <span className="rounded bg-zinc-200/80 px-1 py-0.5 text-[10px] font-medium leading-none text-zinc-600 dark:bg-zinc-700/80 dark:text-zinc-300">
            Auto
          </span>
        )}
        <ChevronDown
          className={`h-3 w-3 text-zinc-400 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Explanatory Popover */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Project type checks"
          className="absolute left-0 z-40 mt-2 w-[min(22.5rem,calc(100vw-3rem))] overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl sm:left-auto sm:right-0 dark:border-zinc-800 dark:bg-zinc-900"
        >
          {/* Why This Matters Header */}
          <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800/80">
            <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Project checks
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Every brief checks 5 universal basics. Choosing a project type adds
              specialized scope traps before you quote.
            </p>
            <div className="mt-2.5 rounded-lg bg-zinc-50 px-2.5 py-1.5 text-[11px] text-zinc-600 dark:bg-zinc-950/70 dark:text-zinc-400">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                Always checked (5):
              </span>{' '}
              Scope · Features · Content · Deadline · Hosting
            </div>
          </div>

          {/* 4 Selectable Category Options */}
          <div
            role="radiogroup"
            aria-label="Select project type"
            className="space-y-1 p-2"
          >
            {PRESET_LIST.map((preset) => {
              const isSelected = preset.id === activePresetId;
              const isSuggested = preset.id === suggestedPresetId;
              const extraPillars = preset.pillars.filter(
                (p) => !basePillarKeys.has(p.key)
              );

              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleChoose(preset.id)}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:focus:ring-zinc-100/20 ${
                    isSelected
                      ? 'bg-zinc-100/90 dark:bg-zinc-800/90'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                    {isSelected ? (
                      <Check
                        className="h-4 w-4 text-zinc-900 dark:text-zinc-100"
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-zinc-300 dark:border-zinc-700"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                          {preset.shortLabel}
                        </span>
                        {isSuggested && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Suggested
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
                        {preset.pillars.length} checks
                      </span>
                    </div>

                    {extraPillars.length === 0 ? (
                      <p className="mt-0.5 text-xs leading-snug text-zinc-500 dark:text-zinc-400">
                        Universal basics only — best for custom, consulting, or
                        non-web briefs.
                      </p>
                    ) : (
                      <ul className="mt-1 space-y-0.5 text-xs leading-snug text-zinc-600 dark:text-zinc-400">
                        {extraPillars.map((pillar) => (
                          <li key={pillar.key} className="flex items-start gap-1">
                            <span
                              className="font-semibold text-zinc-400 dark:text-zinc-500"
                              aria-hidden="true"
                            >
                              +
                            </span>
                            <span>
                              {SHORT_PILLAR_LABELS[pillar.key] ?? pillar.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Honest Re-Review Footer */}
          <div className="border-t border-zinc-100 bg-zinc-50/70 px-4 py-2.5 text-[11px] leading-snug text-zinc-500 dark:border-zinc-800/80 dark:bg-zinc-950/50 dark:text-zinc-400">
            Switching re-reviews this message to update missing details, clarity
            score, and client questions.
          </div>
        </div>
      )}
    </div>
  );
}