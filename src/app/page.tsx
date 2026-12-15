'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CopyPlus,
  Eye,
  FileText,
  History,
  Link2Off,
  RefreshCw,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import AuditInspectorModal from '@/components/AuditInspectorModal';
import BucketSection from '@/components/BucketSection';
import ClientQuestions from '@/components/ClientQuestions';
import DiffSummaryPanel from '@/components/DiffSummaryPanel';
import Header, { type CopyExportFormat } from '@/components/Header';
import HitleTriageBar from '@/components/HitleTriageBar';
import InputComposer, {
  ClientReplyComposer,
} from '@/components/InputComposer';
import PresetEditorModal from '@/components/PresetEditorModal';
import PrintableBriefSheet, {
  deriveProjectTitle,
} from '@/components/PrintableBriefSheet';
import ProjectTypeMenu from '@/components/ProjectTypeMenu';
import SourcePane, { type HighlightTone } from '@/components/SourcePane';
import {
  copyToClipboard,
  formatBriefAsMarkdown,
  formatBriefAsPlainText,
  formatConfirmedScopeAsList,
  formatQuestionsForEmail,
  formatQuestionsForWhatsApp,
} from '@/lib/exporter';
import { calculateClarityScore } from '@/lib/guardrail';
import { inferPresetFromText } from '@/lib/inferPreset';
import { PRESET_LIST } from '@/lib/presets';
import {
  createEmptyPresetStore,
  getActivePillarsForPreset,
  getEditablePillarsForPreset,
  isPresetCustomized,
  loadPresetStoreWithStatus,
  resetPresetPillars,
  savePresetPillars,
  type StoredPresetRubrics,
} from '@/lib/presetStore';
import {
  decodeBriefFromHash,
  encodeBriefForShare,
  hasShareHash,
  type DecodedSharedBrief,
  type ShareDecodeError,
  type ShareEncodeResult,
  type ShareMode,
} from '@/lib/shareCodec';
import type {
  AuditTurn,
  BriefAnalysisResult,
  ClientQuestion,
  ExtractedRequirement,
  PresetId,
  PresetPillarRule,
  QuestionPriority,
} from '@/lib/types';

type WorkspaceTab = 'scope' | 'reply';

interface TriageUndoRecord {
  reqId: string;
  decision: 'confirmed' | 'ask_client';
  statement: string;
  originalRequirement: ExtractedRequirement;
  addedQuestionId?: string;
}

interface PersistedWorkspaceState {
  version: 1;
  rawInput: string;
  presetId: PresetId;
  isManualPreset?: boolean;
  result: BriefAnalysisResult | null;
  turns?: AuditTurn[];
  activeTurnIndex?: number;
  triageUndoStack: TriageUndoRecord[];
  includeSetupContent?: boolean;
  includeDesignRefs?: boolean;
  excludedQuestionIds?: string[];
  savedAt: string;
}

interface ToastNotice {
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const WORKSPACE_STORAGE_KEY = 'briefready_workspace_v1';
const DEFAULT_PRESET_ID: PresetId = 'general';

function isValidPresetId(value: unknown): value is PresetId {
  return (
    typeof value === 'string' &&
    PRESET_LIST.some((preset) => preset.id === value)
  );
}

function clearUrlShareHash() {
  if (typeof window === 'undefined') return;
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', cleanUrl);
}

function getReadinessCopy(
  score: number,
  pendingCalls: number,
  unresolvedMissing: number,
  unclearCount: number,
  clientSafeView = false
) {
  const verdict = clientSafeView
    ? score >= 80
      ? 'Scope aligned'
      : score >= 50
        ? 'Almost aligned'
        : 'Details still needed'
    : score >= 80
      ? 'Ready to quote'
      : score >= 50
        ? 'Almost ready'
        : 'High risk of scope creep';

  const tone =
    score >= 80
      ? {
          dot: 'bg-emerald-500',
          bar: 'bg-emerald-500',
          text: 'text-emerald-700 dark:text-emerald-400',
        }
      : score >= 50
        ? {
            dot: 'bg-amber-500',
            bar: 'bg-amber-500',
            text: 'text-amber-700 dark:text-amber-400',
          }
        : {
            dot: 'bg-rose-500',
            bar: 'bg-rose-500',
            text: 'text-rose-700 dark:text-rose-400',
          };

  const parts: string[] = [];
  if (pendingCalls > 0) {
    parts.push(
      `${pendingCalls} ${pendingCalls === 1 ? 'item' : 'items'} needing your call`
    );
  }
  if (unresolvedMissing > 0) {
    parts.push(
      `${unresolvedMissing} missing ${unresolvedMissing === 1 ? 'detail' : 'details'}`
    );
  }
  if (unclearCount > 0) {
    parts.push(
      `${unclearCount} vague ${unclearCount === 1 ? 'request' : 'requests'}`
    );
  }

  const summary =
    parts.length === 0
      ? clientSafeView
        ? 'Core scope details are aligned.'
        : 'Core scope is clear — ready to send your quote.'
      : clientSafeView
        ? `${parts.join(' · ')} to confirm.`
        : `${parts.join(' · ')} before quoting.`;

  return { verdict, tone, summary };
}

export default function HomePage() {
  const [rawInput, setRawInput] = useState('');
  const [presetId, setPresetId] = useState<PresetId>(DEFAULT_PRESET_ID);
  const [isManualPreset, setIsManualPreset] = useState(false);

  // Multi-turn audit history (Turn 1 = initial brief, Turn 2+ = merged client replies)
  const [turns, setTurns] = useState<AuditTurn[]>([]);
  const [activeTurnIndex, setActiveTurnIndex] = useState(0);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isMergingReply, setIsMergingReply] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mergeErrorMessage, setMergeErrorMessage] = useState<string | null>(
    null
  );
  const [hasHydratedStorage, setHasHydratedStorage] = useState(false);

  // Custom scoping pillar rubrics (persisted in localStorage under briefready:presets:v1)
  const [presetStore, setPresetStore] = useState<StoredPresetRubrics>(() =>
    createEmptyPresetStore()
  );
  const [isPresetEditorOpen, setIsPresetEditorOpen] = useState(false);

  // 2-Tab workspace navigation
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('scope');
  const [mobileTab, setMobileTab] = useState<'source' | 'review'>('review');

  // Lifted Client Reply priority toggles & exclusions (keeps Tab 2 and Header Export synced)
  const [includeSetupContent, setIncludeSetupContent] = useState(false);
  const [includeDesignRefs, setIncludeDesignRefs] = useState(false);
  const [excludedQuestionIds, setExcludedQuestionIds] = useState<string[]>([]);

  // Zero-backend shared snapshot state (hydrated from window.location.hash #b=...)
  const [sharedSnapshot, setSharedSnapshot] =
    useState<DecodedSharedBrief | null>(null);
  const [shareDecodeError, setShareDecodeError] =
    useState<ShareDecodeError | null>(null);

  // Active turn & derived result
  const safeActiveTurnIndex =
    turns.length > 0
      ? Math.max(0, Math.min(activeTurnIndex, turns.length - 1))
      : 0;
  const activeTurn = turns.length > 0 ? turns[safeActiveTurnIndex] : null;
  const result = activeTurn?.result ?? null;
  const isViewingHistoricalTurn =
    turns.length > 1 && safeActiveTurnIndex < turns.length - 1;

  const isReadOnlySnapshot = Boolean(sharedSnapshot);
  const isClientSafeSnapshot = sharedSnapshot?.mode === 'client_safe';
  const displayResult = sharedSnapshot ? sharedSnapshot.result : result;

  // Refs to prevent stale closures & hydration race conditions
  const rawInputRef = useRef('');
  const presetIdRef = useRef<PresetId>(DEFAULT_PRESET_ID);
  const presetStoreRef = useRef<StoredPresetRubrics>(presetStore);
  const turnsRef = useRef<AuditTurn[]>(turns);
  const hasUserEditedRef = useRef(false);
  const analysisRequestIdRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  // Print title restoration refs
  const originalTitleRef = useRef<string | null>(null);
  const afterPrintHandlerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  // Evidence-anchor spotlight state
  const [activeClauseIds, setActiveClauseIds] = useState<number[]>([]);
  const [activeHighlightTone, setActiveHighlightTone] =
    useState<HighlightTone>('neutral');
  const [highlightNonce, setHighlightNonce] = useState(0);

  // Lossless per-item triage Undo stack
  const [triageUndoStack, setTriageUndoStack] = useState<TriageUndoRecord[]>(
    []
  );

  // Verification modal + floating toast
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const showToast = (nextToast: ToastNotice, durationMs = 3500) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(nextToast);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (afterPrintHandlerRef.current) {
        window.removeEventListener('afterprint', afterPrintHandlerRef.current);
        afterPrintHandlerRef.current = null;
      }
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
    };
  }, []);

  // Helper to mutate the currently viewed turn's result cleanly
  const updateActiveTurnResult = (
    updater: (current: BriefAnalysisResult) => BriefAnalysisResult
  ) => {
    setTurns((prevTurns) => {
      if (prevTurns.length === 0) return prevTurns;
      const idx = Math.max(0, Math.min(activeTurnIndex, prevTurns.length - 1));
      return prevTurns.map((turn, i) =>
        i === idx ? { ...turn, result: updater(turn.result) } : turn
      );
    });
  };

  // Hydrate workspace + custom preset rubrics from localStorage + #b=... snapshot on mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const { store: loadedPresets } = loadPresetStoreWithStatus();
        presetStoreRef.current = loadedPresets;
        setPresetStore(loadedPresets);

        if (!hasUserEditedRef.current) {
          const stored = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
          if (stored) {
            const parsed = JSON.parse(
              stored
            ) as Partial<PersistedWorkspaceState>;
            if (parsed.version === 1) {
              const hydratedRawInput =
                typeof parsed.rawInput === 'string' ? parsed.rawInput : '';
              const savedResult = parsed.result ?? null;
              const savedTurns = Array.isArray(parsed.turns)
                ? parsed.turns.filter(
                    (t): t is AuditTurn =>
                      Boolean(t) &&
                      typeof t.turnNumber === 'number' &&
                      Boolean(t.result && typeof t.result.rawInput === 'string')
                  )
                : [];

              const latestSavedResult =
                savedTurns.length > 0
                  ? savedTurns[savedTurns.length - 1].result
                  : savedResult;

              const savedResultPresetId =
                latestSavedResult && isValidPresetId(latestSavedResult.presetId)
                  ? latestSavedResult.presetId
                  : null;
              const savedDraftPresetId = isValidPresetId(parsed.presetId)
                ? parsed.presetId
                : null;

              const hydratedPresetId: PresetId =
                savedResultPresetId ?? savedDraftPresetId ?? DEFAULT_PRESET_ID;

              rawInputRef.current = hydratedRawInput;
              presetIdRef.current = hydratedPresetId;

              if (typeof parsed.rawInput === 'string') {
                setRawInput(hydratedRawInput);
              }
              setPresetId(hydratedPresetId);
              if (typeof parsed.isManualPreset === 'boolean') {
                setIsManualPreset(parsed.isManualPreset);
              }

              if (savedTurns.length > 0) {
                const normalizedTurns: AuditTurn[] = savedTurns.map((t) => ({
                  ...t,
                  result: {
                    ...t.result,
                    presetId: isValidPresetId(t.result.presetId)
                      ? t.result.presetId
                      : hydratedPresetId,
                    deliverables: Array.isArray(t.result.deliverables)
                      ? t.result.deliverables
                      : [],
                  },
                }));
                const hydratedIdx =
                  typeof parsed.activeTurnIndex === 'number'
                    ? Math.max(
                        0,
                        Math.min(
                          parsed.activeTurnIndex,
                          normalizedTurns.length - 1
                        )
                      )
                    : normalizedTurns.length - 1;
                turnsRef.current = normalizedTurns;
                setTurns(normalizedTurns);
                setActiveTurnIndex(hydratedIdx);
              } else if (savedResult) {
                const hydratedSingle: BriefAnalysisResult = {
                  ...savedResult,
                  presetId: hydratedPresetId,
                  deliverables: Array.isArray(savedResult.deliverables)
                    ? savedResult.deliverables
                    : [],
                };
                const initialTurn: AuditTurn = {
                  turnNumber: hydratedSingle.turnNumber ?? 1,
                  rawInput:
                    hydratedSingle.clientReply ?? hydratedSingle.rawInput,
                  result: hydratedSingle,
                  diff: hydratedSingle.diffSummary,
                  createdAt: hydratedSingle.meta?.analyzedAt ?? '',
                };
                turnsRef.current = [initialTurn];
                setTurns([initialTurn]);
                setActiveTurnIndex(0);
              }

              if (Array.isArray(parsed.triageUndoStack)) {
                const safeStack: TriageUndoRecord[] = parsed.triageUndoStack
                  .filter(
                    (item): item is TriageUndoRecord =>
                      Boolean(item) &&
                      typeof item.reqId === 'string' &&
                      Boolean(item.originalRequirement)
                  )
                  .map((item) => ({
                    reqId: item.reqId,
                    decision: item.decision,
                    statement: item.statement,
                    originalRequirement: item.originalRequirement,
                    addedQuestionId: item.addedQuestionId,
                  }));
                setTriageUndoStack(safeStack);
              }
              if (typeof parsed.includeSetupContent === 'boolean') {
                setIncludeSetupContent(parsed.includeSetupContent);
              }
              if (typeof parsed.includeDesignRefs === 'boolean') {
                setIncludeDesignRefs(parsed.includeDesignRefs);
              }
              if (Array.isArray(parsed.excludedQuestionIds)) {
                setExcludedQuestionIds(
                  parsed.excludedQuestionIds.filter(
                    (id): id is string => typeof id === 'string'
                  )
                );
              }
            }
          }
        }

        if (hasShareHash(window.location.hash)) {
          const decoded = decodeBriefFromHash(window.location.hash);
          if (decoded.ok) {
            setSharedSnapshot(decoded.data);
            setShareDecodeError(null);
            setActiveTab('scope');
            setMobileTab('review');
          } else {
            setSharedSnapshot(null);
            setShareDecodeError(decoded.error);
          }
        }
      } catch {
        // Ignore malformed storage data
      } finally {
        setHasHydratedStorage(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  // React to URL hash changes (pasting another #b=... link or browser back/forward)
  useEffect(() => {
    const syncFromHash = () => {
      if (!hasShareHash(window.location.hash)) {
        setSharedSnapshot(null);
        setShareDecodeError(null);
        return;
      }

      const decoded = decodeBriefFromHash(window.location.hash);
      if (decoded.ok) {
        setSharedSnapshot(decoded.data);
        setShareDecodeError(null);
        setActiveClauseIds([]);
        setActiveTab('scope');
        setMobileTab('review');
      } else {
        setSharedSnapshot(null);
        setShareDecodeError(decoded.error);
      }
    };

    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  // Auto-save local workspace state (never overwrites with read-only shared snapshots)
  useEffect(() => {
    if (!hasHydratedStorage) return;

    try {
      if (turns.length === 0 && rawInput.trim().length === 0) {
        window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
        return;
      }

      const payload: PersistedWorkspaceState = {
        version: 1,
        rawInput,
        presetId,
        isManualPreset,
        result,
        turns,
        activeTurnIndex: safeActiveTurnIndex,
        triageUndoStack,
        includeSetupContent,
        includeDesignRefs,
        excludedQuestionIds,
        savedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(
        WORKSPACE_STORAGE_KEY,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore quota / privacy mode storage errors
    }
  }, [
    hasHydratedStorage,
    rawInput,
    presetId,
    isManualPreset,
    result,
    turns,
    safeActiveTurnIndex,
    triageUndoStack,
    includeSetupContent,
    includeDesignRefs,
    excludedQuestionIds,
  ]);

  // Global keyboard shortcuts in Workspace Mode (1/2 tabs, Esc clear highlight)
  useEffect(() => {
    if (!displayResult || isAnalyzing) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '1') {
        setActiveTab('scope');
      } else if (e.key === '2') {
        setActiveTab('reply');
      } else if (
        e.key === 'Escape' &&
        !isAuditModalOpen &&
        !isPresetEditorOpen
      ) {
        setActiveClauseIds([]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [displayResult, isAnalyzing, isAuditModalOpen, isPresetEditorOpen]);

  const activeClientQuestions = useMemo(() => {
    if (!displayResult) return [];
    const excludedSet = new Set(excludedQuestionIds);
    return displayResult.questions.filter(
      (q) =>
        q.resolutionStatus !== 'resolved' &&
        (q.priority === 'P1' ||
          (q.priority === 'P2' && includeSetupContent) ||
          (q.priority === 'P3' && includeDesignRefs)) &&
        !excludedSet.has(q.id)
    );
  }, [
    displayResult,
    includeSetupContent,
    includeDesignRefs,
    excludedQuestionIds,
  ]);

  const replyClauseIdOffset = useMemo(() => {
    if (!displayResult?.replyClauses?.length) return 0;
    const replyLen = displayResult.replyClauses.length;
    if (displayResult.clauses.length < replyLen) return 0;
    const firstShifted =
      displayResult.clauses[displayResult.clauses.length - replyLen];
    return firstShifted ? firstShifted.id - 1 : 0;
  }, [displayResult]);

  const activePillarCounts = useMemo(() => {
    const counts: Partial<Record<PresetId, number>> = {};
    for (const preset of PRESET_LIST) {
      counts[preset.id] = getActivePillarsForPreset(
        preset.id,
        presetStore
      ).length;
    }
    return counts;
  }, [presetStore]);

  const customizedPresetIds = useMemo(
    () =>
      PRESET_LIST.filter((p) => isPresetCustomized(p.id, presetStore)).map(
        (p) => p.id
      ),
    [presetStore]
  );

  const handleRawInputChange = (nextRawInput: string) => {
    hasUserEditedRef.current = true;
    rawInputRef.current = nextRawInput;
    setRawInput(nextRawInput);
    if (errorMessage) {
      setErrorMessage(null);
    }
  };

  const handleSelectSample = (
    samplePresetId: PresetId,
    sampleRawText: string
  ) => {
    const nextPresetId = isValidPresetId(samplePresetId)
      ? samplePresetId
      : DEFAULT_PRESET_ID;
    hasUserEditedRef.current = true;
    presetIdRef.current = nextPresetId;
    rawInputRef.current = sampleRawText;
    setPresetId(nextPresetId);
    setIsManualPreset(false);
    setRawInput(sampleRawText);
    setErrorMessage(null);
  };

  const runAnalysis = async (
    overrideRawInput?: string,
    overridePresetId?: PresetId,
    manualOverride = false,
    overridePresetStore?: StoredPresetRubrics
  ) => {
    const sourceText = (overrideRawInput ?? rawInputRef.current).trim();
    if (!sourceText) {
      setErrorMessage(
        'Paste a client message or try one of the examples first.'
      );
      return;
    }

    const requestedPresetId =
      overridePresetId && isValidPresetId(overridePresetId)
        ? overridePresetId
        : inferPresetFromText(sourceText);

    const activeStore = overridePresetStore ?? presetStoreRef.current;
    const customPillars = isPresetCustomized(requestedPresetId, activeStore)
      ? getActivePillarsForPreset(requestedPresetId, activeStore)
      : undefined;

    hasUserEditedRef.current = true;
    rawInputRef.current = sourceText;
    presetIdRef.current = requestedPresetId;
    setRawInput(sourceText);
    setPresetId(requestedPresetId);
    setIsManualPreset(manualOverride);

    const requestId = ++analysisRequestIdRef.current;

    setErrorMessage(null);
    setMergeErrorMessage(null);
    setIsAnalyzing(true);
    setActiveClauseIds([]);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawInput: sourceText,
          presetId: requestedPresetId,
          ...(customPillars ? { customPillars } : {}),
        }),
      });

      const data = await response.json();

      if (requestId !== analysisRequestIdRef.current) {
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          typeof data?.error === 'string'
            ? data.error
            : `Something went wrong (${response.status}). Please try again.`
        );
        return;
      }

      const analyzed = data as BriefAnalysisResult;
      const resolvedPresetId = isValidPresetId(analyzed.presetId)
        ? analyzed.presetId
        : requestedPresetId;

      const normalizedResult: BriefAnalysisResult = {
        ...analyzed,
        presetId: resolvedPresetId,
        turnNumber: 1,
        deliverables: Array.isArray(analyzed.deliverables)
          ? analyzed.deliverables
          : [],
      };

      const turn1: AuditTurn = {
        turnNumber: 1,
        rawInput: sourceText,
        result: normalizedResult,
        createdAt: normalizedResult.meta.analyzedAt,
      };

      presetIdRef.current = resolvedPresetId;
      turnsRef.current = [turn1];
      setPresetId(resolvedPresetId);
      setTurns([turn1]);
      setActiveTurnIndex(0);
      setTriageUndoStack([]);
      setIncludeSetupContent(false);
      setIncludeDesignRefs(false);
      setExcludedQuestionIds([]);
      setActiveTab('scope');
      setMobileTab('review');
    } catch {
      if (requestId !== analysisRequestIdRef.current) {
        return;
      }
      setErrorMessage(
        'Could not reach the analysis service. Check your connection or local server and try again.'
      );
    } finally {
      if (requestId === analysisRequestIdRef.current) {
        setIsAnalyzing(false);
      }
    }
  };

  // --- Turn 2+ Client-Reply Merge & Undo Last Merge ---

  const handleUndoLastMerge = () => {
    const currentTurns = turnsRef.current;
    if (currentTurns.length <= 1) return;

    const removedTurn = currentTurns[currentTurns.length - 1];
    const nextTurns = currentTurns.slice(0, -1);
    turnsRef.current = nextTurns;
    setTurns(nextTurns);
    setActiveTurnIndex(nextTurns.length - 1);
    setActiveClauseIds([]);
    setMergeErrorMessage(null);

    showToast({
      message: `Undid Turn ${removedTurn.turnNumber} merge`,
    });
  };

  const handleMergeClientReply = async (
    replyText: string
  ): Promise<boolean> => {
    const currentTurns = turnsRef.current;
    if (currentTurns.length === 0) return false;

    const latestTurn = currentTurns[currentTurns.length - 1];
    const nextTurnNumber = latestTurn.turnNumber + 1;
    const activePreset = latestTurn.result.presetId;
    const activeStore = presetStoreRef.current;
    const customPillars = isPresetCustomized(activePreset, activeStore)
      ? getActivePillarsForPreset(activePreset, activeStore)
      : latestTurn.result.activePillars;

    const requestId = ++analysisRequestIdRef.current;
    setMergeErrorMessage(null);
    setIsMergingReply(true);
    setActiveClauseIds([]);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawInput: replyText,
          presetId: activePreset,
          previousAudit: latestTurn.result,
          turnNumber: nextTurnNumber,
          ...(customPillars ? { customPillars } : {}),
        }),
      });

      const data = await response.json();

      if (requestId !== analysisRequestIdRef.current) {
        return false;
      }

      if (!response.ok) {
        setMergeErrorMessage(
          typeof data?.error === 'string'
            ? data.error
            : `Merge failed (${response.status}). Please try again.`
        );
        return false;
      }

      const merged = data as BriefAnalysisResult;
      const normalizedMerged: BriefAnalysisResult = {
        ...merged,
        presetId: isValidPresetId(merged.presetId)
          ? merged.presetId
          : activePreset,
        turnNumber: merged.turnNumber ?? nextTurnNumber,
        deliverables: Array.isArray(merged.deliverables)
          ? merged.deliverables
          : [],
      };

      const nextTurn: AuditTurn = {
        turnNumber: normalizedMerged.turnNumber ?? nextTurnNumber,
        rawInput: replyText,
        result: normalizedMerged,
        diff: normalizedMerged.diffSummary,
        createdAt: normalizedMerged.meta.analyzedAt,
      };

      const updatedTurns = [...currentTurns, nextTurn];
      turnsRef.current = updatedTurns;
      setTurns(updatedTurns);
      setActiveTurnIndex(updatedTurns.length - 1);
      setActiveTab('scope');
      setMobileTab('review');

      const diff = normalizedMerged.diffSummary;
      const deltaLabel = diff
        ? ` · ${diff.previousScore} → ${diff.newScore} (${diff.scoreDelta >= 0 ? '+' : ''}${diff.scoreDelta})`
        : '';

      showToast(
        {
          message: `Turn ${nextTurn.turnNumber} merged${deltaLabel}`,
          undoLabel: 'Undo merge',
          onUndo: handleUndoLastMerge,
        },
        6000
      );

      return true;
    } catch {
      if (requestId !== analysisRequestIdRef.current) {
        return false;
      }
      setMergeErrorMessage(
        'Could not reach the merge service. Check your connection and try again.'
      );
      return false;
    } finally {
      if (requestId === analysisRequestIdRef.current) {
        setIsMergingReply(false);
      }
    }
  };

  const handleSaveCustomPillars = (
    targetPresetId: PresetId,
    nextPillars: PresetPillarRule[]
  ) => {
    const nextStore = savePresetPillars(targetPresetId, nextPillars);
    presetStoreRef.current = nextStore;
    setPresetStore(nextStore);
    setIsPresetEditorOpen(false);
    showToast({ message: 'Saved custom checks' });

    if (result) {
      void runAnalysis(
        result.rawInput,
        targetPresetId,
        isManualPreset,
        nextStore
      );
    }
  };

  const handleResetPresetDefaults = (targetPresetId: PresetId) => {
    const nextStore = resetPresetPillars(targetPresetId);
    presetStoreRef.current = nextStore;
    setPresetStore(nextStore);
    setIsPresetEditorOpen(false);
    showToast({ message: 'Reset checks to defaults' });

    if (result) {
      void runAnalysis(
        result.rawInput,
        targetPresetId,
        isManualPreset,
        nextStore
      );
    }
  };

  const handleStartNewBrief = () => {
    const previousSnapshot = {
      rawInput: rawInputRef.current,
      presetId: presetIdRef.current,
      isManualPreset,
      turns: turnsRef.current,
      activeTurnIndex: safeActiveTurnIndex,
      triageUndoStack,
      activeTab,
      includeSetupContent,
      includeDesignRefs,
      excludedQuestionIds,
    };

    hasUserEditedRef.current = true;
    analysisRequestIdRef.current += 1;

    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }

    rawInputRef.current = '';
    presetIdRef.current = DEFAULT_PRESET_ID;
    turnsRef.current = [];
    setTurns([]);
    setActiveTurnIndex(0);
    setRawInput('');
    setPresetId(DEFAULT_PRESET_ID);
    setIsManualPreset(false);
    setIsAnalyzing(false);
    setIsMergingReply(false);
    setErrorMessage(null);
    setMergeErrorMessage(null);
    setActiveClauseIds([]);
    setTriageUndoStack([]);
    setIncludeSetupContent(false);
    setIncludeDesignRefs(false);
    setExcludedQuestionIds([]);
    setIsAuditModalOpen(false);
    setIsPresetEditorOpen(false);
    setActiveTab('scope');
    setMobileTab('review');

    if (previousSnapshot.turns.length > 0) {
      showToast(
        {
          message: 'Started a fresh brief',
          undoLabel: 'Undo',
          onUndo: () => {
            rawInputRef.current = previousSnapshot.rawInput;
            presetIdRef.current = previousSnapshot.presetId;
            turnsRef.current = previousSnapshot.turns;
            setRawInput(previousSnapshot.rawInput);
            setPresetId(previousSnapshot.presetId);
            setIsManualPreset(previousSnapshot.isManualPreset);
            setTurns(previousSnapshot.turns);
            setActiveTurnIndex(previousSnapshot.activeTurnIndex);
            setTriageUndoStack(previousSnapshot.triageUndoStack);
            setActiveTab(previousSnapshot.activeTab);
            setIncludeSetupContent(previousSnapshot.includeSetupContent);
            setIncludeDesignRefs(previousSnapshot.includeDesignRefs);
            setExcludedQuestionIds(previousSnapshot.excludedQuestionIds);
            setToast(null);
          },
        },
        6000
      );
    }
  };

  // --- Zero-Backend Share Link, Read-Only Snapshot & Print A4 PDF Actions ---

  const notifyReadOnlySnapshot = () => {
    showToast({
      message: 'Read-only snapshot — click "Clone to Workspace" to edit',
    });
  };

  const handlePrintPdf = () => {
    if (!displayResult || typeof window === 'undefined') return;

    if (afterPrintHandlerRef.current) {
      window.removeEventListener('afterprint', afterPrintHandlerRef.current);
      afterPrintHandlerRef.current = null;
    }

    if (originalTitleRef.current === null) {
      originalTitleRef.current = document.title;
    }

    const projectTitle = deriveProjectTitle(displayResult);
    document.title = `BriefReady - ${projectTitle}`;

    const restoreTitle = () => {
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
      if (afterPrintHandlerRef.current) {
        window.removeEventListener('afterprint', afterPrintHandlerRef.current);
        afterPrintHandlerRef.current = null;
      }
    };

    afterPrintHandlerRef.current = restoreTitle;
    window.addEventListener('afterprint', restoreTitle, { once: true });
    window.print();
  };

  const handlePreviewShareLink = (mode: ShareMode): ShareEncodeResult | null => {
    if (!displayResult) return null;
    const baseUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}${window.location.search}`
        : '';
    return encodeBriefForShare(displayResult, { mode, baseUrl });
  };

  const handleCopyShareLink = async (
    mode: ShareMode
  ): Promise<ShareEncodeResult | null> => {
    const encoded = handlePreviewShareLink(mode);
    if (!encoded) return null;

    if (!encoded.ok) {
      showToast({ message: encoded.error }, 5000);
      return encoded;
    }

    const copied = await copyToClipboard(encoded.url);
    if (copied) {
      showToast(
        {
          message: encoded.transcriptTrimmed
            ? 'Share link copied (raw transcript omitted to fit URL limit)'
            : mode === 'client_safe'
              ? 'Client-Safe share link copied'
              : 'Full Audit share link copied',
        },
        encoded.transcriptTrimmed ? 5000 : 3500
      );
    }
    return encoded;
  };

  const handleCloneSnapshotToWorkspace = () => {
    if (!sharedSnapshot) return;

    const clonedResult: BriefAnalysisResult = {
      ...sharedSnapshot.result,
      turnNumber: sharedSnapshot.result.turnNumber ?? 1,
    };

    const clonedTurn: AuditTurn = {
      turnNumber: clonedResult.turnNumber ?? 1,
      rawInput: clonedResult.clientReply ?? clonedResult.rawInput,
      result: clonedResult,
      diff: clonedResult.diffSummary,
      createdAt: clonedResult.meta.analyzedAt,
    };

    hasUserEditedRef.current = true;
    rawInputRef.current = clonedResult.rawInput;
    presetIdRef.current = clonedResult.presetId;
    turnsRef.current = [clonedTurn];

    setRawInput(clonedResult.rawInput);
    setPresetId(clonedResult.presetId);
    setIsManualPreset(true);
    setTurns([clonedTurn]);
    setActiveTurnIndex(0);
    setTriageUndoStack([]);
    setIncludeSetupContent(false);
    setIncludeDesignRefs(false);
    setExcludedQuestionIds([]);
    setActiveClauseIds([]);
    setErrorMessage(null);
    setMergeErrorMessage(null);
    setSharedSnapshot(null);
    setShareDecodeError(null);

    clearUrlShareHash();
    showToast({ message: 'Cloned snapshot into your local workspace' });
  };

  const handleExitSharedSnapshot = () => {
    setSharedSnapshot(null);
    setShareDecodeError(null);
    setActiveClauseIds([]);
    clearUrlShareHash();
  };

  const handleRetryCorruptedHash = () => {
    if (typeof window === 'undefined') return;
    if (!hasShareHash(window.location.hash)) {
      setShareDecodeError(null);
      return;
    }
    const decoded = decodeBriefFromHash(window.location.hash);
    if (decoded.ok) {
      setSharedSnapshot(decoded.data);
      setShareDecodeError(null);
    } else {
      setShareDecodeError(decoded.error);
    }
  };

  const handleCopyExport = async (
    format: CopyExportFormat
  ): Promise<boolean> => {
    if (!displayResult) return false;

    let text = '';
    let label = '';

    if (format === 'markdown') {
      text = formatBriefAsMarkdown(displayResult);
      label = 'Markdown brief copied';
    } else if (format === 'plaintext') {
      text = formatBriefAsPlainText(displayResult);
      label = 'Plain-text brief copied';
    } else if (format === 'confirmed_scope') {
      text = formatConfirmedScopeAsList(displayResult.requirements);
      label = 'Confirmed scope copied';
    } else if (format === 'whatsapp') {
      text = formatQuestionsForWhatsApp(
        activeClientQuestions,
        displayResult.presetId
      );
      label = 'WhatsApp reply copied';
    } else {
      text = formatQuestionsForEmail(
        activeClientQuestions,
        displayResult.presetId
      );
      label = 'Email reply copied';
    }

    const ok = await copyToClipboard(text);
    if (ok) {
      showToast({ message: label });
    }
    return ok;
  };

  const handleSpotlightClauses = (clauseIds: number[], tone: HighlightTone) => {
    if (clauseIds.length === 0) return;
    setActiveClauseIds(clauseIds);
    setActiveHighlightTone(tone);
    setHighlightNonce((n) => n + 1);

    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('source');
    }
  };

  const handleSelectSourceClause = (clauseId: number) => {
    const isAlreadySingleSelected =
      activeClauseIds.length === 1 && activeClauseIds[0] === clauseId;
    if (isAlreadySingleSelected) {
      setActiveClauseIds([]);
      return;
    }
    setActiveClauseIds([clauseId]);
    setActiveHighlightTone('neutral');
    setHighlightNonce((n) => n + 1);
  };

  // --- Triage Mutations + Live Clarity Recalculation ---

  const restoreTriageRecord = (record: TriageUndoRecord) => {
    updateActiveTurnResult((curr) => {
      const restoredReqs = curr.requirements.map((req) =>
        req.id === record.reqId ? record.originalRequirement : req
      );
      const restoredQs = curr.questions.filter(
        (q) =>
          q.id !== record.addedQuestionId && q.fromTriageId !== record.reqId
      );
      const restoredClarity = calculateClarityScore(
        restoredReqs,
        curr.missingDecisions,
        curr.presetId,
        curr.activePillars
      );

      return {
        ...curr,
        requirements: restoredReqs,
        questions: restoredQs,
        clarity: restoredClarity,
      };
    });

    setTriageUndoStack((prev) =>
      prev.filter((item) => item.reqId !== record.reqId)
    );
    setToast(null);
  };

  const handleUndoTriage = (reqId: string) => {
    const record = triageUndoStack.find((item) => item.reqId === reqId);
    if (!record) return;
    restoreTriageRecord(record);
  };

  const handleTriageDecision = (
    reqId: string,
    decision: 'confirmed' | 'ask_client'
  ) => {
    if (isReadOnlySnapshot) {
      notifyReadOnlySnapshot();
      return;
    }
    if (!result) return;

    const targetReq = result.requirements.find((r) => r.id === reqId);
    if (!targetReq) return;

    const nextRequirements: ExtractedRequirement[] = result.requirements.map(
      (req) => {
        if (req.id !== reqId) return req;
        return {
          ...req,
          status: decision === 'confirmed' ? 'Confirmed' : 'Unclear',
          triage_decision: decision,
        };
      }
    );

    let addedQuestionId: string | undefined;
    let nextQuestions: ClientQuestion[] = result.questions;

    if (decision === 'ask_client') {
      const alreadyExists = result.questions.some(
        (q) => q.fromTriageId === reqId
      );
      if (!alreadyExists) {
        addedQuestionId = `q-triage-${reqId}`;
        const cleanStatement = targetReq.statement.replace(/[.!?]+$/, '');
        const newQuestion: ClientQuestion = {
          id: addedQuestionId,
          priority: 'P1',
          categoryLabel: 'Scope & Deadline',
          question: `Do you want to include "${cleanStatement}" now, or save it for later?`,
          sourceRef: targetReq.clause_ids.map((cid) => `[C${cid}]`).join(', '),
          fromTriageId: reqId,
        };
        nextQuestions = [newQuestion, ...result.questions];
      }
    }

    const nextClarity = calculateClarityScore(
      nextRequirements,
      result.missingDecisions,
      result.presetId,
      result.activePillars
    );

    const record: TriageUndoRecord = {
      reqId,
      decision,
      statement: targetReq.statement,
      originalRequirement: targetReq,
      addedQuestionId,
    };

    updateActiveTurnResult((curr) => ({
      ...curr,
      requirements: nextRequirements,
      questions: nextQuestions,
      clarity: nextClarity,
    }));

    setTriageUndoStack((prev) => [
      record,
      ...prev.filter((item) => item.reqId !== reqId),
    ]);

    showToast(
      {
        message:
          decision === 'confirmed'
            ? 'Included in scope'
            : 'Added to Client Reply',
        undoLabel: 'Undo',
        onUndo: () => restoreTriageRecord(record),
      },
      5000
    );
  };

  // --- Missing Decisions Inline Resolution ---

  const handleUpdateMissingDecision = (
    decisionId: string,
    nextValue: string,
    isResolved: boolean
  ) => {
    if (isReadOnlySnapshot) {
      notifyReadOnlySnapshot();
      return;
    }

    updateActiveTurnResult((curr) => {
      const nextMissingDecisions = curr.missingDecisions.map((decision) =>
        decision.id === decisionId
          ? {
              ...decision,
              value: nextValue,
              isResolved,
              resolutionStatus: isResolved
                ? ('resolved' as const)
                : ('still_open' as const),
            }
          : decision
      );

      const nextClarity = calculateClarityScore(
        curr.requirements,
        nextMissingDecisions,
        curr.presetId,
        curr.activePillars
      );

      return {
        ...curr,
        missingDecisions: nextMissingDecisions,
        clarity: nextClarity,
      };
    });
  };

  // --- Client Questions Mutations & Priority-Group Sync ---

  const handleToggleQuestionIncluded = (question: ClientQuestion) => {
    const isGroupEnabled =
      question.priority === 'P1' ||
      (question.priority === 'P2' && includeSetupContent) ||
      (question.priority === 'P3' && includeDesignRefs);

    if (!isGroupEnabled) {
      if (question.priority === 'P2') setIncludeSetupContent(true);
      if (question.priority === 'P3') setIncludeDesignRefs(true);
      setExcludedQuestionIds((prev) => prev.filter((id) => id !== question.id));
      return;
    }

    setExcludedQuestionIds((prev) =>
      prev.includes(question.id)
        ? prev.filter((id) => id !== question.id)
        : [...prev, question.id]
    );
  };

  const handleUpdateQuestion = (
    id: string,
    updates: { question: string; priority: QuestionPriority }
  ) => {
    if (isReadOnlySnapshot) {
      notifyReadOnlySnapshot();
      return;
    }
    if (!result) return;
    const prevQuestion = result.questions.find((q) => q.id === id);

    if (prevQuestion && prevQuestion.priority !== updates.priority) {
      if (updates.priority === 'P2') setIncludeSetupContent(true);
      if (updates.priority === 'P3') setIncludeDesignRefs(true);
    }

    updateActiveTurnResult((curr) => ({
      ...curr,
      questions: curr.questions.map((q) =>
        q.id === id ? { ...q, ...updates } : q
      ),
    }));
  };

  const handleDeleteQuestion = (id: string) => {
    if (isReadOnlySnapshot) {
      notifyReadOnlySnapshot();
      return;
    }
    setExcludedQuestionIds((prev) => prev.filter((item) => item !== id));
    updateActiveTurnResult((curr) => ({
      ...curr,
      questions: curr.questions.filter((q) => q.id !== id),
    }));
  };

  const handleAddQuestion = (item: {
    question: string;
    priority: QuestionPriority;
  }) => {
    if (isReadOnlySnapshot) {
      notifyReadOnlySnapshot();
      return;
    }

    const categoryLabel =
      item.priority === 'P1'
        ? 'Scope & Deadline'
        : item.priority === 'P2'
          ? 'Content & Ownership'
          : 'Design & Polish';

    if (item.priority === 'P2') {
      setIncludeSetupContent(true);
    } else if (item.priority === 'P3') {
      setIncludeDesignRefs(true);
    }

    const customQuestion: ClientQuestion = {
      id: `q-custom-${Date.now()}`,
      priority: item.priority,
      categoryLabel,
      question: item.question,
      sourceRef: 'Custom question',
    };

    updateActiveTurnResult((curr) => ({
      ...curr,
      questions: [...curr.questions, customQuestion],
    }));
  };

  // Derived workspace counts
  const confirmedCount = displayResult
    ? displayResult.requirements.filter((r) => r.status === 'Confirmed').length
    : 0;
  const unclearCount = displayResult
    ? displayResult.requirements.filter((r) => r.status === 'Unclear').length
    : 0;
  const pendingTriageItems = displayResult
    ? displayResult.requirements.filter((r) => r.status === 'Needs_User_Call')
    : [];
  const unresolvedMissingCount = displayResult
    ? displayResult.missingDecisions.filter((m) => !m.isResolved).length
    : 0;
  const openAttentionCount =
    pendingTriageItems.length + unresolvedMissingCount + unclearCount;

  const suggestedPresetId: PresetId = displayResult
    ? inferPresetFromText(displayResult.rawInput)
    : DEFAULT_PRESET_ID;
  const isAutoSelectedPreset =
    Boolean(displayResult) &&
    !isReadOnlySnapshot &&
    !isManualPreset &&
    displayResult?.presetId === suggestedPresetId;

  const activeEditorPresetId: PresetId = displayResult?.presetId ?? presetId;
  const activeEditorPillars = useMemo(
    () => getEditablePillarsForPreset(activeEditorPresetId, presetStore),
    [activeEditorPresetId, presetStore]
  );

  const readiness = displayResult
    ? getReadinessCopy(
        displayResult.clarity.score,
        pendingTriageItems.length,
        unresolvedMissingCount,
        unclearCount,
        isClientSafeSnapshot
      )
    : null;

  const nextTurnNumber =
    turns.length > 0 ? turns[turns.length - 1].turnNumber + 1 : 2;
  const showWorkspace =
    Boolean(displayResult) && !isAnalyzing && !shareDecodeError;

  return (
    <>
      <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950 print:hidden">
        <Header
          hasResult={Boolean(displayResult) && !shareDecodeError}
          isAnalyzing={isAnalyzing}
          onClearLocalData={
            isReadOnlySnapshot ? handleExitSharedSnapshot : handleStartNewBrief
          }
          onCopyExport={handleCopyExport}
          onPrintPdf={handlePrintPdf}
          onPreviewShareLink={handlePreviewShareLink}
          onCopyShareLink={handleCopyShareLink}
          isReadOnlySnapshot={isReadOnlySnapshot}
          sharedSnapshotMode={sharedSnapshot?.mode}
          showConfirmedScopeExport={confirmedCount > 0}
        />

        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6">
          {shareDecodeError ? (
            /* Graceful Corrupted / Truncated Share Link Recovery Card */
            <div className="flex flex-1 flex-col items-center justify-center py-12">
              <div
                role="alert"
                className="w-full max-w-md rounded-2xl border border-rose-200/80 bg-white p-6 text-center shadow-xs dark:border-rose-900/60 dark:bg-zinc-900"
              >
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                  <Link2Off className="h-5 w-5" aria-hidden="true" />
                </div>

                <h1 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Shared brief link couldn&apos;t be opened
                </h1>
                <p className="mt-2 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {shareDecodeError.message}
                </p>

                <p className="mt-3 inline-flex rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                  Code: {shareDecodeError.code}
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleExitSharedSnapshot}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-900 px-4 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    <span>
                      {result
                        ? 'Return to my workspace'
                        : 'Start a fresh brief'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRetryCorruptedHash}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry link</span>
                  </button>
                </div>
              </div>
            </div>
          ) : !showWorkspace ? (
            /* State A: Focused Intake & Calm Loading */
            <div className="flex flex-1 flex-col justify-center">
              <InputComposer
                rawInput={rawInput}
                onRawInputChange={handleRawInputChange}
                onSelectSample={handleSelectSample}
                isAnalyzing={isAnalyzing}
                onAnalyze={() => runAnalysis()}
                errorMessage={errorMessage}
              />
            </div>
          ) : (
            /* State B: Focused Split-Screen Workspace */
            displayResult &&
            readiness && (
              <div className="flex flex-1 flex-col gap-5">
                {/* Read-Only Shared Snapshot Banner */}
                {isReadOnlySnapshot && sharedSnapshot && (
                  <div
                    role="region"
                    aria-label="Shared snapshot banner"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-950">
                        {isClientSafeSnapshot ? (
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>
                          {isClientSafeSnapshot
                            ? 'Client-Safe Snapshot'
                            : 'Full Audit Snapshot'}
                        </span>
                      </span>

                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        Read-only
                      </span>

                      {sharedSnapshot.transcriptTrimmed && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                          <AlertTriangle
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                          <span>Transcript omitted (URL limit)</span>
                        </span>
                      )}

                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        Your local workspace stays untouched until you clone.
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExitSharedSnapshot}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Exit</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCloneSnapshotToWorkspace}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                      >
                        <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clone to Workspace</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Error Notice if Re-analyze Failed */}
                {errorMessage && !isReadOnlySnapshot && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200/80 bg-rose-50/80 px-4 py-2.5 text-[13px] text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200"
                  >
                    {errorMessage}
                  </div>
                )}

                {/* Mobile View Switcher */}
                <div
                  role="tablist"
                  aria-label="Workspace view"
                  className="grid grid-cols-2 rounded-xl border border-zinc-200/80 bg-white p-1 lg:hidden dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === 'source'}
                    onClick={() => setMobileTab('source')}
                    className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${
                      mobileTab === 'source'
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    Client message
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === 'review'}
                    onClick={() => setMobileTab('review')}
                    className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${
                      mobileTab === 'review'
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    Scope review
                  </button>
                </div>

                {/* 12-Col Split Desk */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
                  {/* Left Pane: Natural Client Message + Inline Edit */}
                  <div
                    className={`lg:col-span-5 lg:sticky lg:top-20 lg:self-start ${
                      mobileTab === 'source' ? 'block' : 'hidden lg:block'
                    }`}
                  >
                    {isReadOnlySnapshot &&
                    (sharedSnapshot?.transcriptTrimmed ||
                      !displayResult.rawInput.trim()) ? (
                      <section
                        aria-label="Client message omitted"
                        className="rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800/80 dark:bg-zinc-900"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
                          <div className="flex items-center gap-2">
                            <FileText
                              className="h-4 w-4 text-zinc-400"
                              aria-hidden="true"
                            />
                            <h2 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                              Client message
                            </h2>
                          </div>
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            Omitted in link
                          </span>
                        </div>
                        <p className="mt-3 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                          The raw message transcript was automatically omitted
                          to keep this shareable link within browser URL length
                          limits. All confirmed scope, open details, and client
                          questions are preserved on the right.
                        </p>
                      </section>
                    ) : (
                      <SourcePane
                        rawInput={displayResult.rawInput}
                        clauses={displayResult.clauses}
                        vagueHits={displayResult.vagueHits}
                        activeClauseIds={activeClauseIds}
                        activeHighlightTone={activeHighlightTone}
                        highlightNonce={highlightNonce}
                        isAnalyzing={isAnalyzing}
                        onSelectClause={handleSelectSourceClause}
                        onClearSelection={() => setActiveClauseIds([])}
                        onReanalyze={(nextText) => {
                          if (isReadOnlySnapshot) {
                            notifyReadOnlySnapshot();
                            return;
                          }
                          void runAnalysis(nextText, undefined, false);
                        }}
                      />
                    )}
                  </div>

                  {/* Right Pane: Readiness + Turn History + Reply Merge + 2 Focused Tabs */}
                  <section
                    aria-label="Scope review workspace"
                    className={`flex flex-col gap-5 lg:col-span-7 ${
                      mobileTab === 'review' ? 'block' : 'hidden lg:block'
                    }`}
                  >
                    {/* Scope Readiness Header */}
                    <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800/80 dark:bg-zinc-900">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${readiness.tone.dot}`}
                            aria-hidden="true"
                          />
                          <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                            {readiness.verdict}
                          </h2>
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${readiness.tone.text}`}
                          >
                            {displayResult.clarity.score}/100
                          </span>
                        </div>

                        {/* Quiet Explanatory Project Type Popover + Customize Trigger */}
                        <ProjectTypeMenu
                          activePresetId={displayResult.presetId}
                          suggestedPresetId={suggestedPresetId}
                          isAutoSelected={isAutoSelectedPreset}
                          activePillarCounts={activePillarCounts}
                          customizedPresetIds={customizedPresetIds}
                          disabled={
                            isAnalyzing || isMergingReply || isReadOnlySnapshot
                          }
                          onSelectPreset={(nextPreset) =>
                            runAnalysis(displayResult.rawInput, nextPreset, true)
                          }
                          onCustomizePreset={() => setIsPresetEditorOpen(true)}
                        />
                      </div>

                      {/* Smooth Live Progress Bar */}
                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ease-out ${readiness.tone.bar}`}
                          style={{
                            width: `${Math.max(4, Math.min(100, displayResult.clarity.score))}%`,
                          }}
                        />
                      </div>

                      <p className="mt-2.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                        {readiness.summary}
                      </p>

                      {/* Turn History Switcher + Undo Last Merge (Visible when 2+ turns exist) */}
                      {!isReadOnlySnapshot && turns.length > 1 && (
                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                              <History
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Turns:</span>
                            </span>
                            <div
                              role="group"
                              aria-label="Audit turn history"
                              className="inline-flex flex-wrap items-center gap-1"
                            >
                              {turns.map((turn, idx) => {
                                const isSelected = idx === safeActiveTurnIndex;
                                return (
                                  <button
                                    key={turn.turnNumber}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() => {
                                      setActiveTurnIndex(idx);
                                      setActiveClauseIds([]);
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                                      isSelected
                                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-zinc-100'
                                    }`}
                                  >
                                    <span>Turn {turn.turnNumber}</span>
                                    <span className="font-mono text-[10px] opacity-75">
                                      {turn.result.clarity.score}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={handleUndoLastMerge}
                            disabled={isMergingReply}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                          >
                            <Undo2 className="h-3 w-3" aria-hidden="true" />
                            <span>Undo Last Merge</span>
                          </button>
                        </div>
                      )}

                      {/* Subtle Offline Fallback Strip */}
                      {!isReadOnlySnapshot &&
                        (displayResult.meta.mode === 'offline_fallback' ||
                          displayResult.meta.warning) && (
                          <div
                            role="status"
                            className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                          >
                            <span>
                              Quick local check used while AI was busy —
                              everything stays grounded in the client’s text.
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                runAnalysis(
                                  displayResult.rawInput,
                                  displayResult.presetId,
                                  isManualPreset
                                )
                              }
                              className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-zinc-100"
                            >
                              <RefreshCw
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>Retry with AI</span>
                            </button>
                          </div>
                        )}
                    </div>

                    {/* Paste Client Reply (Turn 2+) Composer */}
                    {!isReadOnlySnapshot && (
                      <ClientReplyComposer
                        nextTurnNumber={nextTurnNumber}
                        isMerging={isMergingReply}
                        errorMessage={mergeErrorMessage}
                        isViewingHistoricalTurn={isViewingHistoricalTurn}
                        onMergeReply={handleMergeClientReply}
                      />
                    )}

                    {/* 2-Tab Underline Navigation */}
                    <div
                      role="tablist"
                      aria-label="Brief sections"
                      className="flex items-center gap-6 border-b border-zinc-200/80 px-1 dark:border-zinc-800"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'scope'}
                        onClick={() => setActiveTab('scope')}
                        className={`relative flex items-center gap-2 pb-3 text-[13px] font-medium transition ${
                          activeTab === 'scope'
                            ? 'text-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        <span>
                          {isClientSafeSnapshot
                            ? 'Scope & Details'
                            : 'Scope & Risks'}
                        </span>
                        {openAttentionCount > 0 && (
                          <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                            {openAttentionCount}
                          </span>
                        )}
                        {activeTab === 'scope' && (
                          <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-zinc-900 dark:bg-zinc-100" />
                        )}
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'reply'}
                        onClick={() => setActiveTab('reply')}
                        className={`relative flex items-center gap-2 pb-3 text-[13px] font-medium transition ${
                          activeTab === 'reply'
                            ? 'text-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        <span>Client Reply</span>
                        <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                          {activeClientQuestions.length}
                        </span>
                        {activeTab === 'reply' && (
                          <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-zinc-900 dark:bg-zinc-100" />
                        )}
                      </button>
                    </div>

                    {/* Active Tab Panel */}
                    <div className="space-y-4">
                      {activeTab === 'scope' && (
                        <>
                          {displayResult.diffSummary && (
                            <DiffSummaryPanel
                              diffSummary={displayResult.diffSummary}
                              replyClauseIdOffset={replyClauseIdOffset}
                              onSpotlightClauses={handleSpotlightClauses}
                            />
                          )}

                          {!isClientSafeSnapshot && (
                            <HitleTriageBar
                              pendingItems={pendingTriageItems}
                              activeClauseIds={activeClauseIds}
                              onConfirmItem={(reqId) =>
                                handleTriageDecision(reqId, 'confirmed')
                              }
                              onAskClientItem={(reqId) =>
                                handleTriageDecision(reqId, 'ask_client')
                              }
                              onSpotlightClauses={handleSpotlightClauses}
                            />
                          )}

                          <BucketSection
                            requirements={displayResult.requirements}
                            missingDecisions={displayResult.missingDecisions}
                            activeClauseIds={activeClauseIds}
                            undoableReqIds={
                              isReadOnlySnapshot
                                ? []
                                : triageUndoStack.map((item) => item.reqId)
                            }
                            onUndoTriage={
                              isReadOnlySnapshot ? undefined : handleUndoTriage
                            }
                            onSpotlightClauses={handleSpotlightClauses}
                            onUpdateMissingDecision={
                              handleUpdateMissingDecision
                            }
                          />
                        </>
                      )}

                      {activeTab === 'reply' && (
                        <ClientQuestions
                          questions={displayResult.questions}
                          presetId={displayResult.presetId}
                          diffSummary={displayResult.diffSummary}
                          turnNumber={displayResult.turnNumber}
                          includeSetupContent={includeSetupContent}
                          includeDesignRefs={includeDesignRefs}
                          excludedQuestionIds={excludedQuestionIds}
                          onToggleSetupContent={() =>
                            setIncludeSetupContent((prev) => !prev)
                          }
                          onToggleDesignRefs={() =>
                            setIncludeDesignRefs((prev) => !prev)
                          }
                          onToggleQuestionIncluded={
                            handleToggleQuestionIncluded
                          }
                          onUpdateQuestion={handleUpdateQuestion}
                          onDeleteQuestion={handleDeleteQuestion}
                          onAddQuestion={handleAddQuestion}
                          onSpotlightClauses={handleSpotlightClauses}
                        />
                      )}
                    </div>
                  </section>
                </div>
              </div>
            )
          )}
        </main>

        {/* Verification Details Modal (Opened from quiet footer link) */}
        <AuditInspectorModal
          isOpen={isAuditModalOpen}
          result={displayResult}
          onClose={() => setIsAuditModalOpen(false)}
        />

        {/* Custom Scoping Pillars Modal */}
        <PresetEditorModal
          isOpen={isPresetEditorOpen}
          presetId={activeEditorPresetId}
          initialPillars={activeEditorPillars}
          isCustomized={isPresetCustomized(activeEditorPresetId, presetStore)}
          onSave={handleSaveCustomPillars}
          onResetDefaults={handleResetPresetDefaults}
          onClose={() => setIsPresetEditorOpen(false)}
        />

        {/* Zero-Layout-Shift Floating Bottom Toast */}
        {toast && (
          <div
            role="status"
            className="animate-toast-in fixed bottom-5 left-1/2 z-50 flex items-center gap-3 rounded-full bg-zinc-900 px-4 py-2 text-[13px] font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950"
          >
            <span>{toast.message}</span>
            {toast.onUndo && (
              <button
                type="button"
                onClick={toast.onUndo}
                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white transition hover:bg-white/25 dark:bg-zinc-900/10 dark:text-zinc-950 dark:hover:bg-zinc-900/20"
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
                <span>{toast.undoLabel ?? 'Undo'}</span>
              </button>
            )}
          </div>
        )}

        {/* Quiet Footer */}
        <footer className="mt-auto border-t border-zinc-200/70 px-4 py-3.5 text-center text-xs text-zinc-400 dark:border-zinc-900 dark:text-zinc-500">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>
              {isReadOnlySnapshot
                ? 'Read-only URL snapshot'
                : 'Saved privately in your browser'}
            </span>
            {displayResult && !isClientSafeSnapshot && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setIsAuditModalOpen(true)}
                  className="font-medium text-zinc-500 underline-offset-4 transition hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  How was this analyzed?
                </button>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Scoping aid, not legal counsel</span>
          </div>
        </footer>
      </div>

      {/* Print-Ready A4 Proposal Sheet (hidden on screen, shown on print) */}
      {displayResult && !shareDecodeError && (
        <PrintableBriefSheet
          result={displayResult}
          isClientSafe={isClientSafeSnapshot}
        />
      )}
    </>
  );
}