'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { DeliverableItem } from '@/lib/types';
import type { HighlightTone } from '@/components/SourcePane';

interface DeliverablesChecklistProps {
  deliverables: DeliverableItem[];
  activeClauseIds: number[];
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
  onToggleComplete: (id: string) => void;
  onUpdateDeliverable: (
    id: string,
    updates: {
      title: string;
      status: DeliverableItem['status'];
      note?: string;
    }
  ) => void;
  onAddDeliverable: (item: {
    title: string;
    status: DeliverableItem['status'];
    note?: string;
  }) => void;
  onDeleteDeliverable: (id: string) => void;
}

export default function DeliverablesChecklist({
  deliverables,
  activeClauseIds,
  onSpotlightClauses,
  onToggleComplete,
  onUpdateDeliverable,
  onAddDeliverable,
  onDeleteDeliverable,
}: DeliverablesChecklistProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newStatus, setNewStatus] = useState<DeliverableItem['status']>('Confirmed');
  const [newNote, setNewNote] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState<DeliverableItem['status']>('Confirmed');
  const [editNote, setEditNote] = useState('');

  const completedCount = deliverables.filter((d) => d.completed).length;

  const handleStartEdit = (item: DeliverableItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditStatus(item.status);
    setEditNote(item.note ?? '');
  };

  const handleSaveEdit = (id: string) => {
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    onUpdateDeliverable(id, {
      title: trimmed,
      status: editStatus,
      note: editNote.trim() || undefined,
    });
    setEditingId(null);
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    onAddDeliverable({
      title: trimmed,
      status: newStatus,
      note: newNote.trim() || undefined,
    });
    setNewTitle('');
    setNewNote('');
    setNewStatus('Confirmed');
    setIsAdding(false);
  };

  return (
    <section
      aria-label="Editable deliverables checklist"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <ClipboardList
            className="h-4 w-4 text-blue-600 dark:text-blue-400"
            aria-hidden="true"
          />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Editable Deliverables Checklist
          </h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {completedCount}/{deliverables.length} done
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsAdding((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:bg-blue-950/40"
        >
          {isAdding ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Close</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Deliverable</span>
            </>
          )}
        </button>
      </div>

      {/* Add Custom Deliverable Form */}
      {isAdding && (
        <form
          onSubmit={handleCreateCustom}
          className="mt-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900/70 dark:bg-blue-950/25"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <label className="sr-only" htmlFor="new-deliverable-title">
                Deliverable title
              </label>
              <input
                id="new-deliverable-title"
                type="text"
                autoFocus
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Deliverable title (e.g., Location & Hours Page)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="sr-only" htmlFor="new-deliverable-status">
                Deliverable status
              </label>
              <select
                id="new-deliverable-status"
                value={newStatus}
                onChange={(e) =>
                  setNewStatus(e.target.value as DeliverableItem['status'])
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="Confirmed">Status: Confirmed</option>
                <option value="To be confirmed">Status: To be confirmed</option>
              </select>
            </div>
          </div>

          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="sr-only" htmlFor="new-deliverable-note">
              Optional note
            </label>
            <input
              id="new-deliverable-note"
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Optional scope note..."
              className="w-full flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </form>
      )}

      {/* Checklist Rows */}
      {deliverables.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          No deliverables listed yet. Click &ldquo;Add Deliverable&rdquo; to add one manually.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {deliverables.map((item) => {
            const isEditing = editingId === item.id;
            const isLinkedActive = item.clause_ids.some((id) =>
              activeClauseIds.includes(id)
            );
            const spotlightTone: HighlightTone =
              item.status === 'Confirmed' ? 'Confirmed' : 'Unclear';

            if (isEditing) {
              return (
                <li
                  key={item.id}
                  className="rounded-lg border border-blue-400 bg-blue-50/40 p-3 dark:border-blue-600 dark:bg-blue-950/30"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      type="text"
                      autoFocus
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEdit(item.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingId(null);
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 sm:col-span-7 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <select
                      value={editStatus}
                      onChange={(e) =>
                        setEditStatus(e.target.value as DeliverableItem['status'])
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 sm:col-span-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Confirmed">Confirmed</option>
                      <option value="To be confirmed">To be confirmed</option>
                    </select>
                  </div>

                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEdit(item.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingId(null);
                        }
                      }}
                      placeholder="Optional note..."
                      className="w-full flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  </div>
                </li>
              );
            }

            return (
              <li
                key={item.id}
                className={`rounded-lg border p-3 transition ${
                  isLinkedActive
                    ? 'border-blue-400 bg-blue-50/35 dark:border-blue-600 dark:bg-blue-950/20'
                    : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    id={`deliv-check-${item.id}`}
                    type="checkbox"
                    checked={item.completed}
                    onChange={() => onToggleComplete(item.id)}
                    aria-label={`Mark ${item.title} as ${
                      item.completed ? 'incomplete' : 'complete'
                    }`}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-emerald-600 focus:ring-2 focus:ring-blue-600/30 dark:border-slate-600 dark:bg-slate-800"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor={`deliv-check-${item.id}`}
                          className={`cursor-pointer text-sm font-semibold ${
                            item.completed
                              ? 'text-slate-400 line-through dark:text-slate-500'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.title}
                        </label>

                        {item.status === 'Confirmed' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Confirmed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300">
                            <AlertCircle className="h-3 w-3" aria-hidden="true" />
                            To be confirmed
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {item.clause_ids.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => onSpotlightClauses([cid], spotlightTone)}
                            className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white transition hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:hover:bg-blue-600"
                          >
                            [C{cid}]
                          </button>
                        ))}

                        <button
                          type="button"
                          onClick={() => handleStartEdit(item)}
                          aria-label={`Edit ${item.title}`}
                          title="Edit deliverable"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteDeliverable(item.id)}
                          aria-label={`Delete ${item.title}`}
                          title="Remove deliverable"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition hover:bg-rose-100 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/30 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {item.note && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        {item.note}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}