'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Info,
  Mail,
  MessageCircle,
  MessageSquareText,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  copyToClipboard,
  formatQuestionsForEmail,
  formatQuestionsForWhatsApp,
} from '@/lib/exporter';
import type { ClientQuestion, PresetId, QuestionPriority } from '@/lib/types';
import type { HighlightTone } from '@/components/SourcePane';

interface ClientQuestionsProps {
  questions: ClientQuestion[];
  presetId: PresetId;
  onUpdateQuestion: (
    id: string,
    updates: { question: string; priority: QuestionPriority }
  ) => void;
  onDeleteQuestion: (id: string) => void;
  onAddQuestion: (item: { question: string; priority: QuestionPriority }) => void;
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
}

const PRIORITY_GROUPS: Array<{
  priority: QuestionPriority;
  label: string;
  subtitle: string;
  badgeClasses: string;
}> = [
  {
    priority: 'P1',
    label: 'P1 Blockers',
    subtitle: 'Must confirm before quoting or starting work',
    badgeClasses:
      'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    priority: 'P2',
    label: 'P2 Important',
    subtitle: 'Ownership, content supply, and handover details',
    badgeClasses:
      'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    priority: 'P3',
    label: 'P3 Design & Polish',
    subtitle: 'Visual references and nice-to-have preferences',
    badgeClasses:
      'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300',
  },
];

function extractClauseIds(sourceRef?: string): number[] {
  if (!sourceRef) return [];
  const matches = sourceRef.match(/\[C(\d+)\]/g);
  if (!matches) return [];
  const ids = matches
    .map((token) => Number(token.replace(/[^\d]/g, '')))
    .filter((n) => Number.isInteger(n) && n > 0);
  return Array.from(new Set(ids));
}

export default function ClientQuestions({
  questions,
  presetId,
  onUpdateQuestion,
  onDeleteQuestion,
  onAddQuestion,
  onSpotlightClauses,
}: ClientQuestionsProps) {
  const [format, setFormat] = useState<'whatsapp' | 'email'>('whatsapp');
  const [showPreview, setShowPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestionText, setEditQuestionText] = useState('');
  const [editPriority, setEditPriority] = useState<QuestionPriority>('P1');

  const [isAdding, setIsAdding] = useState(false);
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newPriority, setNewPriority] = useState<QuestionPriority>('P1');

  const formattedMessage = useMemo(() => {
    return format === 'whatsapp'
      ? formatQuestionsForWhatsApp(questions, presetId)
      : formatQuestionsForEmail(questions, presetId);
  }, [format, questions, presetId]);

  const handleCopyMessage = async () => {
    const ok = await copyToClipboard(formattedMessage);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleStartEdit = (q: ClientQuestion) => {
    setEditingId(q.id);
    setEditQuestionText(q.question);
    setEditPriority(q.priority);
  };

  const handleSaveEdit = (id: string) => {
    const trimmed = editQuestionText.trim();
    if (!trimmed) return;
    onUpdateQuestion(id, { question: trimmed, priority: editPriority });
    setEditingId(null);
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newQuestionText.trim();
    if (!trimmed) return;
    onAddQuestion({ question: trimmed, priority: newPriority });
    setNewQuestionText('');
    setNewPriority('P1');
    setIsAdding(false);
  };

  const renderPriorityIcon = (priority: QuestionPriority) => {
    if (priority === 'P1') {
      return <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />;
    }
    if (priority === 'P2') {
      return <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />;
    }
    return <Info className="h-3.5 w-3.5" aria-hidden="true" />;
  };

  return (
    <section
      aria-label="Copy-ready client clarification questions"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <MessageSquareText
            className="h-4 w-4 text-blue-600 dark:text-blue-400"
            aria-hidden="true"
          />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Copy-Ready Client Questions
          </h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {questions.length}
          </span>
        </div>

        {/* Format Toggle + Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* WhatsApp / Email Segmented Toggle */}
          <div
            role="group"
            aria-label="Message format"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          >
            <button
              type="button"
              onClick={() => setFormat('whatsapp')}
              aria-pressed={format === 'whatsapp'}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
                format === 'whatsapp'
                  ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => setFormat('email')}
              aria-pressed={format === 'email'}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
                format === 'email'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Email</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPreview((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {showPreview ? (
              <>
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide Preview</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Preview</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopyMessage}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-1 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus:ring-offset-slate-900"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-200" aria-hidden="true" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy {format === 'whatsapp' ? 'WhatsApp' : 'Email'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Optional Formatted Message Preview */}
      {showPreview && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950/60">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {format === 'whatsapp' ? 'WhatsApp Reply Preview' : 'Email Draft Preview'}
            </span>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {formattedMessage}
          </pre>
        </div>
      )}

      {/* Add Question Toggle */}
      <div className="mt-3 flex items-center justify-between">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Edit or remove any question below — the copied reply updates automatically.
        </p>
        <button
          type="button"
          onClick={() => setIsAdding((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500"
        >
          {isAdding ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Close</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Question</span>
            </>
          )}
        </button>
      </div>

      {/* Add Question Form */}
      {isAdding && (
        <form
          onSubmit={handleCreateCustom}
          className="mt-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900/70 dark:bg-blue-950/25"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as QuestionPriority)}
              aria-label="New question priority"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="P1">P1 Blocker</option>
              <option value="P2">P2 Important</option>
              <option value="P3">P3 Polish</option>
            </select>

            <input
              type="text"
              autoFocus
              required
              value={newQuestionText}
              onChange={(e) => setNewQuestionText(e.target.value)}
              placeholder="Write a clarification question for the client..."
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

      {/* P1 / P2 / P3 Sections */}
      {questions.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          No open client questions remaining.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {PRIORITY_GROUPS.map((group) => {
            const bucket = questions.filter((q) => q.priority === group.priority);
            if (bucket.length === 0) return null;

            return (
              <div key={group.priority} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${group.badgeClasses}`}
                    >
                      {renderPriorityIcon(group.priority)}
                      {group.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      ({bucket.length})
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {group.subtitle}
                  </span>
                </div>

                <ul className="space-y-2">
                  {bucket.map((q) => {
                    const isEditing = editingId === q.id;
                    const clauseIds = extractClauseIds(q.sourceRef);

                    if (isEditing) {
                      return (
                        <li
                          key={q.id}
                          className="rounded-lg border border-blue-400 bg-blue-50/40 p-3 dark:border-blue-600 dark:bg-blue-950/30"
                        >
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={editPriority}
                                onChange={(e) =>
                                  setEditPriority(e.target.value as QuestionPriority)
                                }
                                aria-label="Edit question priority"
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <option value="P1">P1 Blocker</option>
                                <option value="P2">P2 Important</option>
                                <option value="P3">P3 Polish</option>
                              </select>
                            </div>

                            <textarea
                              rows={2}
                              autoFocus
                              value={editQuestionText}
                              onChange={(e) => setEditQuestionText(e.target.value)}
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEdit(q.id);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingId(null);
                                }
                              }}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(q.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Save</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
                        key={q.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                              {q.question}
                            </p>

                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {q.categoryLabel}
                              </span>

                              {q.fromTriageId && (
                                <span className="rounded border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                                  Added from HITL Triage
                                </span>
                              )}

                              {clauseIds.length > 0 ? (
                                clauseIds.map((cid) => (
                                  <button
                                    key={cid}
                                    type="button"
                                    onClick={() =>
                                      onSpotlightClauses([cid], 'Unclear')
                                    }
                                    className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white transition hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-slate-700 dark:hover:bg-blue-600"
                                  >
                                    [C{cid}]
                                  </button>
                                ))
                              ) : q.sourceRef ? (
                                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                  {q.sourceRef}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(q)}
                              aria-label="Edit question"
                              title="Edit question"
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteQuestion(q.id)}
                              aria-label="Remove question"
                              title="Remove question"
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition hover:bg-rose-100 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/30 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}