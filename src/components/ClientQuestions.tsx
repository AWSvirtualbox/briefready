'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Quote,
  Trash2,
  X,
} from 'lucide-react';
import {
  copyToClipboard,
  formatQuestionsForEmail,
  formatQuestionsForWhatsApp,
  sanitizeClientQuestionText,
} from '@/lib/exporter';
import type { ClientQuestion, PresetId, QuestionPriority } from '@/lib/types';
import type { HighlightTone } from '@/components/SourcePane';

type MessageTone = 'whatsapp' | 'email';

interface ClientQuestionsProps {
  questions: ClientQuestion[];
  presetId: PresetId;
  includeSetupContent: boolean;
  includeDesignRefs: boolean;
  excludedQuestionIds: string[];
  onToggleSetupContent: () => void;
  onToggleDesignRefs: () => void;
  onToggleQuestionIncluded: (question: ClientQuestion) => void;
  onUpdateQuestion: (
    id: string,
    updates: { question: string; priority: QuestionPriority }
  ) => void;
  onDeleteQuestion: (id: string) => void;
  onAddQuestion: (item: { question: string; priority: QuestionPriority }) => void;
  onSpotlightClauses: (clauseIds: number[], tone: HighlightTone) => void;
}

const PRIORITY_ORDER: Record<QuestionPriority, number> = {
  P1: 0,
  P2: 1,
  P3: 2,
};

const PRIORITY_META: Record<
  QuestionPriority,
  { label: string; dot: string; next: QuestionPriority }
> = {
  P1: { label: 'Must ask', dot: 'bg-rose-500', next: 'P2' },
  P2: { label: 'Important', dot: 'bg-amber-500', next: 'P3' },
  P3: { label: 'Nice to know', dot: 'bg-zinc-400', next: 'P1' },
};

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
  includeSetupContent,
  includeDesignRefs,
  excludedQuestionIds,
  onToggleSetupContent,
  onToggleDesignRefs,
  onToggleQuestionIncluded,
  onUpdateQuestion,
  onDeleteQuestion,
  onAddQuestion,
  onSpotlightClauses,
}: ClientQuestionsProps) {
  const [tone, setTone] = useState<MessageTone>('whatsapp');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestionText, setEditQuestionText] = useState('');
  const [editPriority, setEditPriority] = useState<QuestionPriority>('P1');

  const [newQuestionText, setNewQuestionText] = useState('');
  const [newPriority, setNewPriority] = useState<QuestionPriority>('P1');

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const excludedSet = useMemo(
    () => new Set(excludedQuestionIds),
    [excludedQuestionIds]
  );

  const sortedQuestions = useMemo(
    () =>
      [...questions].sort(
        (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
      ),
    [questions]
  );

  const p2Count = useMemo(
    () => questions.filter((q) => q.priority === 'P2').length,
    [questions]
  );

  const p3Count = useMemo(
    () => questions.filter((q) => q.priority === 'P3').length,
    [questions]
  );

  const isPriorityGroupActive = (priority: QuestionPriority) => {
    if (priority === 'P1') return true;
    if (priority === 'P2') return includeSetupContent;
    return includeDesignRefs;
  };

  const includedQuestions = useMemo(
    () =>
      sortedQuestions.filter(
        (q) =>
          (q.priority === 'P1' ||
            (q.priority === 'P2' && includeSetupContent) ||
            (q.priority === 'P3' && includeDesignRefs)) &&
          !excludedSet.has(q.id)
      ),
    [sortedQuestions, includeSetupContent, includeDesignRefs, excludedSet]
  );

  const formattedMessage = useMemo(() => {
    return tone === 'whatsapp'
      ? formatQuestionsForWhatsApp(includedQuestions, presetId)
      : formatQuestionsForEmail(includedQuestions, presetId);
  }, [tone, includedQuestions, presetId]);

  const handleSelectTone = (nextTone: MessageTone) => {
    setTone(nextTone);
    setCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  };

  const handleCopyMessage = async () => {
    const ok = await copyToClipboard(formattedMessage);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleStartEdit = (q: ClientQuestion) => {
    setEditingId(q.id);
    setEditQuestionText(sanitizeClientQuestionText(q.question) || q.question);
    setEditPriority(q.priority);
  };

  const handleSaveEdit = (id: string) => {
    const trimmed = editQuestionText.trim();
    if (!trimmed) return;
    onUpdateQuestion(id, { question: trimmed, priority: editPriority });
    setEditingId(null);
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newQuestionText.trim();
    if (!trimmed) return;
    onAddQuestion({ question: trimmed, priority: newPriority });
    setNewQuestionText('');
    setNewPriority('P1');
  };

  return (
    <div className="space-y-4">
      {/* 1. Always-Visible Live Message Composer */}
      <section
        aria-label="Ready-to-send client reply"
        className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
          {/* Segmented Tone Switcher */}
          <div
            role="group"
            aria-label="Reply channel"
            className="inline-flex rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800"
          >
            <button
              type="button"
              onClick={() => handleSelectTone('whatsapp')}
              aria-pressed={tone === 'whatsapp'}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                tone === 'whatsapp'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <MessageCircle
                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectTone('email')}
              aria-pressed={tone === 'email'}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                tone === 'email'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Email</span>
            </button>
          </div>

          {/* Primary Copy CTA */}
          <button
            type="button"
            onClick={handleCopyMessage}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-[13px] font-medium text-white transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
          >
            {copied ? (
              <>
                <Check
                  className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-600"
                  aria-hidden="true"
                />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Copy {tone === 'whatsapp' ? 'WhatsApp reply' : 'Email'}
                </span>
              </>
            )}
          </button>
        </div>

        {/* Priority-Labeled Optional Group Toggles (Default OFF to keep first reply short) */}
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 bg-zinc-50/60 px-5 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-950/40">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Add to reply:
          </span>

          <button
            type="button"
            role="switch"
            aria-checked={includeSetupContent}
            onClick={onToggleSetupContent}
            title="Important before kickoff: logo, text/photos, domain, hosting & revisions."
            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:focus:ring-zinc-100/20 ${
              includeSetupContent
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200'
                : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200'
            }`}
          >
            <span
              className={`inline-flex h-3.5 w-6 items-center rounded-full p-0.5 transition-colors ${
                includeSetupContent
                  ? 'bg-amber-500'
                  : 'bg-zinc-200 dark:bg-zinc-700'
              }`}
              aria-hidden="true"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full bg-white shadow-xs transition-transform ${
                  includeSetupContent ? 'translate-x-2.5' : 'translate-x-0'
                }`}
              />
            </span>
            <span>Setup &amp; Content</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
              <span
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
                aria-hidden="true"
              />
              <span>Important</span>
            </span>
            {p2Count > 0 && (
              <span className="font-mono text-[11px] tabular-nums opacity-70">
                {p2Count}
              </span>
            )}
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={includeDesignRefs}
            onClick={onToggleDesignRefs}
            title="Nice to know: reference websites, Figma links, or visual style."
            className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:focus:ring-zinc-100/20 ${
              includeDesignRefs
                ? 'border-zinc-400 bg-zinc-100 text-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200'
            }`}
          >
            <span
              className={`inline-flex h-3.5 w-6 items-center rounded-full p-0.5 transition-colors ${
                includeDesignRefs
                  ? 'bg-zinc-800 dark:bg-zinc-200'
                  : 'bg-zinc-200 dark:bg-zinc-700'
              }`}
              aria-hidden="true"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full bg-white shadow-xs transition-transform dark:bg-zinc-950 ${
                  includeDesignRefs ? 'translate-x-2.5' : 'translate-x-0'
                }`}
              />
            </span>
            <span>Design References</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
              <span
                className="h-1.5 w-1.5 rounded-full bg-zinc-400"
                aria-hidden="true"
              />
              <span>Nice to know</span>
            </span>
            {p3Count > 0 && (
              <span className="font-mono text-[11px] tabular-nums opacity-70">
                {p3Count}
              </span>
            )}
          </button>
        </div>

        {/* Live Formatted Message Preview */}
        <div className="p-5">
          <div className="rounded-xl border border-zinc-200/70 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-950/60">
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
              {formattedMessage}
            </pre>
          </div>
        </div>
      </section>

      {/* 2. Editable & Toggleable Questions List */}
      <section
        aria-label="Questions included in reply"
        className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Questions included
            </h3>
            <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
              {includedQuestions.length} of {questions.length}
            </span>
          </div>
          <span className="hidden text-xs text-zinc-400 sm:inline dark:text-zinc-500">
            Check, edit, or toggle groups to customize the reply above
          </span>
        </div>

        {sortedQuestions.length === 0 ? (
          <p className="px-5 py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
            No open questions right now. Add your own below if needed.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {sortedQuestions.map((q) => {
              const isEditing = editingId === q.id;
              const isGroupOn = isPriorityGroupActive(q.priority);
              const isIncluded = isGroupOn && !excludedSet.has(q.id);
              const clauseIds = extractClauseIds(q.sourceRef);
              const meta = PRIORITY_META[q.priority];
              const cleanText =
                sanitizeClientQuestionText(q.question) || q.question;

              if (isEditing) {
                return (
                  <li
                    key={q.id}
                    className="bg-zinc-50/70 px-5 py-3.5 dark:bg-zinc-950/40"
                  >
                    <div className="space-y-2.5">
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
                        className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <select
                          value={editPriority}
                          onChange={(e) =>
                            setEditPriority(e.target.value as QuestionPriority)
                          }
                          aria-label="Question importance"
                          className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        >
                          <option value="P1">Must ask</option>
                          <option value="P2">Important</option>
                          <option value="P3">Nice to know</option>
                        </select>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(q.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel edit"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={q.id}
                  className={`group px-5 py-3.5 transition ${
                    isIncluded
                      ? 'hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30'
                      : 'bg-zinc-50/40 opacity-60 dark:bg-zinc-950/20'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      id={`q-include-${q.id}`}
                      type="checkbox"
                      checked={isIncluded}
                      onChange={() => onToggleQuestionIncluded(q)}
                      aria-label={`Include question in reply: ${cleanText}`}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-zinc-300 accent-zinc-900 focus:ring-2 focus:ring-zinc-900/20 dark:border-zinc-600 dark:accent-zinc-100"
                    />

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm leading-snug ${
                          isIncluded
                            ? 'text-zinc-900 dark:text-zinc-100'
                            : isGroupOn
                              ? 'text-zinc-500 line-through dark:text-zinc-400'
                              : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {cleanText}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQuestion(q.id, {
                              question: q.question,
                              priority: meta.next,
                            })
                          }
                          title="Click to change priority"
                          className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${meta.dot}`}
                            aria-hidden="true"
                          />
                          <span>{meta.label}</span>
                        </button>

                        {!isGroupOn && (
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                            Off by default — check or toggle above to include
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Hover-Revealed Actions */}
                    <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      {clauseIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onSpotlightClauses(clauseIds, 'Unclear')
                          }
                          aria-label="Highlight in client message"
                          title="Highlight in client message"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        >
                          <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(q)}
                        aria-label="Edit question"
                        title="Edit"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteQuestion(q.id)}
                        aria-label="Remove question"
                        title="Remove"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Quick Inline Add Row */}
        <form
          onSubmit={handleQuickAdd}
          className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-5 py-3 dark:border-zinc-800/80"
        >
          <Plus
            className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500"
            aria-hidden="true"
          />
          <label htmlFor="quick-add-question" className="sr-only">
            Add your own question
          </label>
          <input
            id="quick-add-question"
            type="text"
            value={newQuestionText}
            onChange={(e) => setNewQuestionText(e.target.value)}
            placeholder="Add your own question and press Enter…"
            className="min-w-[180px] flex-1 bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          {newQuestionText.trim().length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={newPriority}
                onChange={(e) =>
                  setNewPriority(e.target.value as QuestionPriority)
                }
                aria-label="New question importance"
                className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <option value="P1">Must ask</option>
                <option value="P2">Important</option>
                <option value="P3">Nice to know</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-zinc-900 px-3 py-1 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
              >
                Add
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}