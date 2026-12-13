'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { getPresetById } from '@/lib/presets';
import { createCustomPillar } from '@/lib/presetStore';
import type {
  PresetId,
  PresetPillarRule,
  QuestionPriority,
} from '@/lib/types';

interface PresetEditorModalProps {
  isOpen: boolean;
  presetId: PresetId;
  initialPillars: PresetPillarRule[];
  isCustomized: boolean;
  onSave: (presetId: PresetId, nextPillars: PresetPillarRule[]) => void;
  onResetDefaults: (presetId: PresetId) => void;
  onClose: () => void;
}

const PRIORITY_STYLES: Record<
  QuestionPriority,
  { label: string; dot: string; badge: string }
> = {
  P1: {
    label: 'Must ask',
    dot: 'bg-rose-500',
    badge:
      'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  P2: {
    label: 'Important',
    dot: 'bg-amber-500',
    badge:
      'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  P3: {
    label: 'Nice to know',
    dot: 'bg-zinc-400',
    badge:
      'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  },
};

function priorityToCategoryLabel(priority: QuestionPriority): string {
  if (priority === 'P1') return 'Scope & Deadline';
  if (priority === 'P2') return 'Content & Ownership';
  return 'Design & Polish';
}

function parseKeywordsCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 15);
}

interface EditorBodyProps {
  presetId: PresetId;
  initialPillars: PresetPillarRule[];
  isCustomized: boolean;
  onSave: (presetId: PresetId, nextPillars: PresetPillarRule[]) => void;
  onResetDefaults: (presetId: PresetId) => void;
  onClose: () => void;
}

function PresetEditorBody({
  presetId,
  initialPillars,
  isCustomized,
  onSave,
  onResetDefaults,
  onClose,
}: EditorBodyProps) {
  const preset = getPresetById(presetId);

  const [pillars, setPillars] = useState<PresetPillarRule[]>(() =>
    initialPillars.map((p) => ({
      ...p,
      detectionKeywords: [...p.detectionKeywords],
      weight: p.weight ?? 1,
      enabled: p.enabled !== false,
    }))
  );

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState<QuestionPriority>('P1');
  const [editWeight, setEditWeight] = useState(1);
  const [editQuestion, setEditQuestion] = useState('');
  const [editKeywords, setEditKeywords] = useState('');

  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPriority, setNewPriority] = useState<QuestionPriority>('P1');
  const [newWeight, setNewWeight] = useState(2);
  const [newQuestion, setNewQuestion] = useState('');
  const [newKeywords, setNewKeywords] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const enabledCount = pillars.filter((p) => p.enabled !== false).length;
  const totalWeight = pillars.reduce(
    (sum, p) => sum + (p.enabled !== false ? (p.weight ?? 1) : 0),
    0
  );

  const handleTogglePillar = (key: string) => {
    setFormError(null);
    setPillars((prev) => {
      const target = prev.find((p) => p.key === key);
      if (!target) return prev;
      const isCurrentlyEnabled = target.enabled !== false;
      const currentEnabledCount = prev.filter((p) => p.enabled !== false).length;
      if (isCurrentlyEnabled && currentEnabledCount <= 1) {
        setFormError('Keep at least one active check enabled for this preset.');
        return prev;
      }
      return prev.map((p) =>
        p.key === key ? { ...p, enabled: !isCurrentlyEnabled } : p
      );
    });
  };

  const handleQuickWeightChange = (key: string, nextWeight: number) => {
    const clamped = Math.max(1, Math.min(5, Math.round(nextWeight)));
    setPillars((prev) =>
      prev.map((p) => (p.key === key ? { ...p, weight: clamped } : p))
    );
  };

  const handleStartEdit = (pillar: PresetPillarRule) => {
    setFormError(null);
    setIsAddingNew(false);
    setEditingKey(pillar.key);
    setEditLabel(pillar.label);
    setEditDescription(pillar.description);
    setEditPriority(pillar.priority);
    setEditWeight(pillar.weight ?? 1);
    setEditQuestion(pillar.defaultQuestion);
    setEditKeywords(pillar.detectionKeywords.join(', '));
  };

  const handleSaveInlineEdit = (key: string) => {
    const trimmedLabel = editLabel.trim();
    if (!trimmedLabel) {
      setFormError('Check name cannot be empty.');
      return;
    }

    setFormError(null);
    setPillars((prev) =>
      prev.map((p) =>
        p.key === key
          ? {
              ...p,
              label: trimmedLabel.slice(0, 100),
              description:
                editDescription.trim().slice(0, 240) || trimmedLabel,
              priority: editPriority,
              categoryLabel: priorityToCategoryLabel(editPriority),
              weight: Math.max(1, Math.min(5, Math.round(editWeight))),
              defaultQuestion:
                editQuestion.trim().slice(0, 220) ||
                `Can you confirm your requirements for ${trimmedLabel.toLowerCase()}?`,
              detectionKeywords: parseKeywordsCsv(editKeywords),
            }
          : p
      )
    );
    setEditingKey(null);
  };

  const handleDeleteCustomPillar = (key: string) => {
    setFormError(null);
    setPillars((prev) => {
      const remaining = prev.filter((p) => p.key !== key);
      if (remaining.filter((p) => p.enabled !== false).length === 0) {
        setFormError('Keep at least one active check enabled.');
        return prev;
      }
      return remaining;
    });
    if (editingKey === key) {
      setEditingKey(null);
    }
  };

  const handleAddCustomPillar = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLabel = newLabel.trim();
    if (!trimmedLabel) {
      setFormError('Give your custom check a clear name.');
      return;
    }

    const created = createCustomPillar(
      {
        label: trimmedLabel,
        description: newDescription,
        priority: newPriority,
        weight: newWeight,
        defaultQuestion: newQuestion,
        detectionKeywords: parseKeywordsCsv(newKeywords),
      },
      pillars.map((p) => p.key)
    );

    setPillars((prev) => [...prev, created]);
    setNewLabel('');
    setNewDescription('');
    setNewPriority('P1');
    setNewWeight(2);
    setNewQuestion('');
    setNewKeywords('');
    setIsAddingNew(false);
    setFormError(null);
  };

  const handleCommitSave = () => {
    if (enabledCount === 0) {
      setFormError('Enable at least one check before saving.');
      return;
    }
    onSave(presetId, pillars);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="preset-editor-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
              <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="preset-editor-title"
                className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Customize {preset.shortLabel} checks
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Toggle checks, adjust clarity weights (1x–5x), or add your own
                scoping rules. Saved locally in your browser.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preset editor"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/80 px-5 py-2.5 text-xs text-zinc-600 dark:border-zinc-800/80 dark:bg-zinc-950/60 dark:text-zinc-400">
          <span>
            <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
              {enabledCount}
            </strong>{' '}
            of {pillars.length} checks active · Total weight:{' '}
            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
              {totalWeight}x
            </span>
          </span>

          <button
            type="button"
            onClick={() => {
              setEditingKey(null);
              setFormError(null);
              setIsAddingNew((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add custom check</span>
          </button>
        </div>

        {/* Error Banner */}
        {formError && (
          <div
            role="alert"
            className="mx-5 mt-3 flex items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/80 px-3.5 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        {/* Scrollable Pillar List + Add Form */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {/* Add Custom Check Form */}
          {isAddingNew && (
            <form
              onSubmit={handleAddCustomPillar}
              className="space-y-3 rounded-xl border border-zinc-300 bg-zinc-50/90 p-4 dark:border-zinc-700 dark:bg-zinc-950/70"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  New custom scoping check
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAddingNew(false)}
                  className="text-xs text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Check name *
                  </label>
                  <input
                    type="text"
                    autoFocus
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="e.g. Marathi & English Copy Ownership"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Priority
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) =>
                      setNewPriority(e.target.value as QuestionPriority)
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    <option value="P1">P1 · Must ask</option>
                    <option value="P2">P2 · Important</option>
                    <option value="P3">P3 · Nice to know</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Score weight
                  </label>
                  <select
                    value={newWeight}
                    onChange={(e) => setNewWeight(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {[1, 2, 3, 4, 5].map((w) => (
                      <option key={w} value={w}>
                        {w}x weight
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  What should this check verify?
                </label>
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="e.g. Confirm who translates Marathi text and whether clinic signage matches."
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Client question if missing
                </label>
                <input
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="e.g. Will you provide the Marathi translations, or should we launch in English first?"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Detection keywords (comma-separated, optional)
                </label>
                <input
                  type="text"
                  value={newKeywords}
                  onChange={(e) => setNewKeywords(e.target.value)}
                  placeholder="e.g. marathi copy ready, bilingual translation provided"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add check</span>
                </button>
              </div>
            </form>
          )}

          {/* Existing & Custom Pillars */}
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 dark:divide-zinc-800 dark:border-zinc-800">
            {pillars.map((pillar) => {
              const isEnabled = pillar.enabled !== false;
              const isEditing = editingKey === pillar.key;
              const pMeta = PRIORITY_STYLES[pillar.priority];
              const weight = pillar.weight ?? 1;

              if (isEditing) {
                return (
                  <li
                    key={pillar.key}
                    className="space-y-2.5 bg-zinc-50/80 p-4 dark:bg-zinc-950/60"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                          Check name
                        </label>
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                          Priority
                        </label>
                        <select
                          value={editPriority}
                          onChange={(e) =>
                            setEditPriority(e.target.value as QuestionPriority)
                          }
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        >
                          <option value="P1">P1 · Must ask</option>
                          <option value="P2">P2 · Important</option>
                          <option value="P3">P3 · Nice to know</option>
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                          Weight
                        </label>
                        <select
                          value={editWeight}
                          onChange={(e) =>
                            setEditWeight(Number(e.target.value))
                          }
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        >
                          {[1, 2, 3, 4, 5].map((w) => (
                            <option key={w} value={w}>
                              {w}x
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                        Description
                      </label>
                      <input
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                        Default client question
                      </label>
                      <input
                        type="text"
                        value={editQuestion}
                        onChange={(e) => setEditQuestion(e.target.value)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                        Detection keywords (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={editKeywords}
                        onChange={(e) => setEditKeywords(e.target.value)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingKey(null)}
                        className="rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveInlineEdit(pillar.key)}
                        className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Apply</span>
                      </button>
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={pillar.key}
                  className={`flex items-start gap-3 px-4 py-3 transition ${
                    isEnabled
                      ? 'bg-white dark:bg-zinc-900'
                      : 'bg-zinc-50/70 opacity-60 dark:bg-zinc-950/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={() => handleTogglePillar(pillar.key)}
                    aria-label={`Enable check: ${pillar.label}`}
                    className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-zinc-300 accent-zinc-900 dark:border-zinc-600 dark:accent-zinc-100"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
                        {pillar.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${pMeta.badge}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${pMeta.dot}`}
                          aria-hidden="true"
                        />
                        {pMeta.label}
                      </span>
                      {pillar.isCustom && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          Custom
                        </span>
                      )}
                    </div>

                    <p className="mt-0.5 text-xs leading-snug text-zinc-500 dark:text-zinc-400">
                      {pillar.description}
                    </p>
                  </div>

                  {/* Quick Weight Control + Edit/Delete */}
                  <div className="flex shrink-0 items-center gap-1">
                    <label
                      htmlFor={`weight-${pillar.key}`}
                      className="sr-only"
                    >
                      Weight for {pillar.label}
                    </label>
                    <select
                      id={`weight-${pillar.key}`}
                      value={weight}
                      disabled={!isEnabled}
                      onChange={(e) =>
                        handleQuickWeightChange(
                          pillar.key,
                          Number(e.target.value)
                        )
                      }
                      title="Clarity score weight"
                      className="h-7 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 font-mono text-[11px] font-medium text-zinc-700 focus:border-zinc-400 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                    >
                      {[1, 2, 3, 4, 5].map((w) => (
                        <option key={w} value={w}>
                          {w}x
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleStartEdit(pillar)}
                      aria-label={`Edit ${pillar.label}`}
                      title="Edit check"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    {pillar.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomPillar(pillar.key)}
                        aria-label={`Delete ${pillar.label}`}
                        title="Delete custom check"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 bg-zinc-50/80 px-5 py-3 dark:border-zinc-800 dark:bg-zinc-950/60">
          <button
            type="button"
            onClick={() => onResetDefaults(presetId)}
            disabled={!isCustomized}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-200/70 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset to defaults</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-zinc-600 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCommitSave}
              disabled={enabledCount === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save &amp; re-review</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PresetEditorModal({
  isOpen,
  presetId,
  initialPillars,
  isCustomized,
  onSave,
  onResetDefaults,
  onClose,
}: PresetEditorModalProps) {
  if (!isOpen) return null;

  return (
    <PresetEditorBody
      key={presetId}
      presetId={presetId}
      initialPillars={initialPillars}
      isCustomized={isCustomized}
      onSave={onSave}
      onResetDefaults={onResetDefaults}
      onClose={onClose}
    />
  );
}