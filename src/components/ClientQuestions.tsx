'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Quote,
  Trash2,
  X,
} from 'lucide-react';
import type { HighlightTone } from '@/components/SourcePane';
import {
  copyToClipboard,
  formatQuestionsForEmail,
  formatQuestionsForWhatsApp,
  sanitizeClientQuestionText,
} from '@/lib/exporter';
import type {
  ClientQuestion,
  MergeDiffSummary,
  PresetId,
  QuestionPriority,
} from '@/lib/types';

type MessageChannel = 'whatsapp' | 'email';
type ReplyLanguageTone = 'english' | 'hinglish';

interface ClientQuestionsProps {
  questions: ClientQuestion[];
  presetId: PresetId;
  diffSummary?: MergeDiffSummary;
  turnNumber?: number;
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

function buildSmartFollowUpMessage(params: {
  channel: MessageChannel;
  languageTone: ReplyLanguageTone;
  openQuestions: ClientQuestion[];
  presetId: PresetId;
  diffSummary?: MergeDiffSummary;
}): string {
  const { channel, languageTone, openQuestions, presetId, diffSummary } = params;

  // Turn 1 + Crisp English preserves the exact existing exporter output
  if (!diffSummary && languageTone === 'english') {
    return channel === 'whatsapp'
      ? formatQuestionsForWhatsApp(openQuestions, presetId)
      : formatQuestionsForEmail(openQuestions, presetId);
  }

  const cleanQuestions = openQuestions
    .map((q) => sanitizeClientQuestionText(q.question) || q.question.trim())
    .filter(Boolean);

  // Turn 1 + Friendly Hinglish
  if (!diffSummary && languageTone === 'hinglish') {
    const lines: string[] = [];
    if (channel === 'email') {
      lines.push('Subject: Quick clarifications before final quote');
      lines.push('');
      lines.push('Hi,');
      lines.push('');
      lines.push(
        'Project details share karne ke liye thanks! Accurate quote aur timeline lock karne ke liye bas yeh quick points confirm kar dijiye:'
      );
    } else {
      lines.push(
        'Hi! Details share karne ke liye thanks. Quote aur timeline lock karne se pehle bas yeh quick points confirm kar dijiye:'
      );
    }

    if (cleanQuestions.length > 0) {
      lines.push('');
      cleanQuestions.forEach((q, idx) => {
        lines.push(`${idx + 1}. ${q}`);
      });
    }

    lines.push('');
    lines.push(
      channel === 'email'
        ? 'Jaise hi yeh confirm ho jaye, main final quote aur plan share kar dunga.\n\nBest regards,'
        : 'Yeh confirm hote hi main final quote aur timeline share kar dunga.'
    );
    return lines.join('\n');
  }

  // Turn 2+ Smart Follow-Up Regenerator
  const resolved = (diffSummary?.changes ?? []).filter(
    (c) => c.status === 'resolved'
  );
  const partial = (diffSummary?.changes ?? []).filter(
    (c) => c.status === 'partial'
  );
  const scopeCreep = (diffSummary?.changes ?? []).filter(
    (c) => c.status === 'scope_creep'
  );
  const conflicts = (diffSummary?.changes ?? []).filter(
    (c) => c.status === 'conflict'
  );

  const isHinglish = languageTone === 'hinglish';
  const lines: string[] = [];

  if (channel === 'email') {
    lines.push(
      isHinglish
        ? 'Subject: Quick recap + remaining points before we lock scope'
        : 'Subject: Quick recap & remaining details before final quote'
    );
    lines.push('');
    lines.push('Hi,');
    lines.push('');
    lines.push(
      isHinglish
        ? 'Quick update ke liye thanks! Ab tak jo lock hua hai aur jo points baki hain, unka short recap neeche hai:'
        : 'Thanks for the quick update! Here is a brief recap of what we have locked in and the few points still open:'
    );
  } else {
    lines.push(
      isHinglish
        ? 'Thanks for the update! Ab tak ka quick recap:'
        : 'Thanks for the update! Quick recap of where we stand:'
    );
  }

  if (resolved.length > 0) {
    lines.push('');
    lines.push(isHinglish ? 'Locked & confirmed:' : 'Confirmed so far:');
    for (const item of resolved) {
      const valuePart = item.newValue ? ` — ${item.newValue}` : '';
      lines.push(`• ${item.title}${valuePart}`);
    }
  }

  if (partial.length > 0) {
    lines.push('');
    lines.push(
      isHinglish
        ? 'Noted (final handoff pending):'
        : 'Noted (pending final handoff):'
    );
    for (const item of partial) {
      const quotePart = item.evidenceQuote ? ` ("${item.evidenceQuote}")` : '';
      lines.push(`• ${item.title}${quotePart}`);
    }
  }

  if (scopeCreep.length > 0) {
    lines.push('');
    lines.push(
      isHinglish
        ? 'New add-on note (original quote se alag):'
        : 'Quick scope note on new additions:'
    );
    for (const item of scopeCreep) {
      const label = item.newValue || item.title.replace(/^Unpriced Scope Addition:\s*/i, '');
      lines.push(
        isHinglish
          ? `• ${label} initial brief mein nahi tha — isko paid add-on mein quote karein ya Phase 2 ke liye rakhein?`
          : `• ${label} wasn't in our original scope — would you like a separate add-on quote for it, or should we save it for Phase 2?`
      );
    }
  }

  if (conflicts.length > 0) {
    lines.push('');
    lines.push(
      isHinglish
        ? 'Quick alignment needed:'
        : 'Quick alignment check:'
    );
    for (const item of conflicts) {
      const shift =
        item.previousValue && item.newValue
          ? ` (${item.previousValue} → ${item.newValue})`
          : '';
      lines.push(`• ${item.title}${shift} — ${item.detail}`);
    }
  }

  // Filter out scope-creep questions that we already explicitly addressed in the scope note block
  const remainingToAsk = cleanQuestions.filter((qText) => {
    if (scopeCreep.length === 0) return true;
    return !scopeCreep.some((sc) => {
      const label = (sc.newValue || sc.title)
        .replace(/^Unpriced Scope Addition:\s*/i, '')
        .split('/')[0]
        .trim()
        .toLowerCase();
      return label.length >= 4 && qText.toLowerCase().includes(label);
    });
  });

  if (remainingToAsk.length > 0) {
    lines.push('');
    lines.push(
      isHinglish
        ? 'Bas yeh points aur confirm kar dijiye:'
        : 'Just these remaining points to confirm:'
    );
    remainingToAsk.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q}`);
    });
  }

  lines.push('');
  if (remainingToAsk.length === 0 && scopeCreep.length === 0 && conflicts.length === 0) {
    lines.push(
      isHinglish
        ? 'Sab clear hai — main final quote aur kickoff plan share karta hoon!'
        : 'Everything looks clear — I will send over the final quote and kickoff plan next.'
    );
  } else {
    lines.push(
      isHinglish
        ? 'Yeh confirm hote hi main final quote aur timeline lock kar dunga.'
        : 'Once you confirm these, I can lock the final quote and start date.'
    );
  }

  if (channel === 'email') {
    lines.push('');
    lines.push('Best regards,');
  }

  return lines.join('\n');
}

export default function ClientQuestions({
  questions,
  presetId,
  diffSummary,
  turnNumber,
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
  const [channel, setChannel] = useState<MessageChannel>('whatsapp');
  const [languageTone, setLanguageTone] =
    useState<ReplyLanguageTone>('english');
  const [showResolvedQuestions, setShowResolvedQuestions] = useState(false);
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

  const openQuestions = useMemo(
    () =>
      questions
        .filter((q) => q.resolutionStatus !== 'resolved')
        .sort(
          (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
        ),
    [questions]
  );

  const resolvedQuestions = useMemo(
    () => questions.filter((q) => q.resolutionStatus === 'resolved'),
    [questions]
  );

  const p2Count = useMemo(
    () => openQuestions.filter((q) => q.priority === 'P2').length,
    [openQuestions]
  );

  const p3Count = useMemo(
    () => openQuestions.filter((q) => q.priority === 'P3').length,
    [openQuestions]
  );

  const isPriorityGroupActive = (priority: QuestionPriority) => {
    if (priority === 'P1') return true;
    if (priority === 'P2') return includeSetupContent;
    return includeDesignRefs;
  };

  const includedQuestions = useMemo(
    () =>
      openQuestions.filter(
        (q) =>
          (q.priority === 'P1' ||
            (q.priority === 'P2' && includeSetupContent) ||
            (q.priority === 'P3' && includeDesignRefs)) &&
          !excludedSet.has(q.id)
      ),
    [openQuestions, includeSetupContent, includeDesignRefs, excludedSet]
  );

  const formattedMessage = useMemo(
    () =>
      buildSmartFollowUpMessage({
        channel,
        languageTone,
        openQuestions: includedQuestions,
        presetId,
        diffSummary,
      }),
    [channel, languageTone, includedQuestions, presetId, diffSummary]
  );

  const clearCopyState = () => {
    setCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  };

  const handleSelectChannel = (nextChannel: MessageChannel) => {
    setChannel(nextChannel);
    clearCopyState();
  };

  const handleSelectLanguageTone = (nextTone: ReplyLanguageTone) => {
    setLanguageTone(nextTone);
    clearCopyState();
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
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Channel Switcher */}
            <div
              role="group"
              aria-label="Reply channel"
              className="inline-flex rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800"
            >
              <button
                type="button"
                onClick={() => handleSelectChannel('whatsapp')}
                aria-pressed={channel === 'whatsapp'}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                  channel === 'whatsapp'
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
                onClick={() => handleSelectChannel('email')}
                aria-pressed={channel === 'email'}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                  channel === 'email'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Email</span>
              </button>
            </div>

            {/* Crisp English / Friendly Hinglish Tone Toggle */}
            <div
              role="group"
              aria-label="Reply language tone"
              className="inline-flex rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800"
            >
              <button
                type="button"
                onClick={() => handleSelectLanguageTone('english')}
                aria-pressed={languageTone === 'english'}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  languageTone === 'english'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                Crisp English
              </button>
              <button
                type="button"
                onClick={() => handleSelectLanguageTone('hinglish')}
                aria-pressed={languageTone === 'hinglish'}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  languageTone === 'hinglish'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                Friendly Hinglish
              </button>
            </div>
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
                  Copy {channel === 'whatsapp' ? 'WhatsApp reply' : 'Email'}
                </span>
              </>
            )}
          </button>
        </div>

        {/* Turn 2+ Smart Follow-Up Strip */}
        {diffSummary && (turnNumber ?? 1) > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/50 px-5 py-2 text-xs text-emerald-900 dark:border-emerald-950/60 dark:bg-emerald-950/20 dark:text-emerald-200">
            <span>
              Smart Turn {turnNumber} follow-up: confirms locked decisions,
              flags unpriced additions, and asks only open blockers.
            </span>
          </div>
        )}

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

      {/* 2. Editable & Toggleable Open Questions List (+ Collapsible Resolved Questions) */}
      <section
        aria-label="Questions included in reply"
        className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-900"
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Open questions
            </h3>
            <span className="font-mono text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
              {includedQuestions.length} of {openQuestions.length}
            </span>
          </div>
          <span className="hidden text-xs text-zinc-400 sm:inline dark:text-zinc-500">
            Check, edit, or toggle groups to customize the reply above
          </span>
        </div>

        {openQuestions.length === 0 ? (
          <p className="px-5 py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
            No open questions right now. Add your own below if needed.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {openQuestions.map((q) => {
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

                        {q.resolutionStatus === 'scope_creep' && (
                          <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Unpriced scope add-on
                          </span>
                        )}

                        {q.resolutionStatus === 'partial' && (
                          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                            Promised later — still open
                          </span>
                        )}

                        {!isGroupOn && (
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                            Off by default — check or toggle above to include
                          </span>
                        )}
                      </div>

                      {q.evidenceQuote &&
                        (q.resolutionStatus === 'partial' ||
                          q.resolutionStatus === 'scope_creep') && (
                          <p className="mt-1.5 text-xs italic text-zinc-500 dark:text-zinc-400">
                            Client wrote: &ldquo;{q.evidenceQuote}&rdquo;
                          </p>
                        )}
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

        {/* Collapsible Resolved Questions (Turn 2+) */}
        {resolvedQuestions.length > 0 && (
          <div className="border-t border-zinc-100 dark:border-zinc-800/80">
            <button
              type="button"
              onClick={() => setShowResolvedQuestions((prev) => !prev)}
              aria-expanded={showResolvedQuestions}
              className="flex w-full items-center justify-between px-5 py-3 text-left text-xs font-medium text-emerald-700 transition hover:bg-emerald-50/50 dark:text-emerald-400 dark:hover:bg-emerald-950/20"
            >
              <span className="inline-flex items-center gap-1.5">
                {showResolvedQuestions ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {resolvedQuestions.length}{' '}
                  {resolvedQuestions.length === 1
                    ? 'question answered by client'
                    : 'questions answered by client'}
                </span>
              </span>
              <span className="text-[11px] opacity-70">
                {showResolvedQuestions ? 'Hide' : 'Show'}
              </span>
            </button>

            {showResolvedQuestions && (
              <ul className="divide-y divide-zinc-100 border-t border-zinc-100 bg-emerald-50/25 px-5 dark:divide-zinc-800/80 dark:border-zinc-800/80 dark:bg-emerald-950/10">
                {resolvedQuestions.map((q) => (
                  <li key={q.id} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs text-zinc-500 line-through dark:text-zinc-400">
                        {sanitizeClientQuestionText(q.question) || q.question}
                      </p>
                      {q.resolvedInTurn && (
                        <span className="shrink-0 rounded-md bg-emerald-100/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          Turn {q.resolvedInTurn}
                        </span>
                      )}
                    </div>
                    {q.evidenceQuote && (
                      <p className="mt-1 text-xs italic text-emerald-800 dark:text-emerald-300">
                        &ldquo;{q.evidenceQuote}&rdquo;
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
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