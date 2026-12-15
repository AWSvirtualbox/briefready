'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Eye,
  FileCheck2,
  FileCode2,
  FileText,
  Link2,
  Mail,
  MessageCircle,
  Moon,
  Plus,
  Printer,
  Share2,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import {
  SHARE_URL_TIER2_MAX,
  type ShareEncodeResult,
  type ShareMode,
} from '@/lib/shareCodec';

export type CopyExportFormat =
  | 'markdown'
  | 'plaintext'
  | 'whatsapp'
  | 'email'
  | 'confirmed_scope';

interface HeaderProps {
  hasResult: boolean;
  isAnalyzing: boolean;
  onClearLocalData: () => void;
  onCopyExport: (format: CopyExportFormat) => Promise<boolean>;
  onPrintPdf?: () => void;
  onPreviewShareLink?: (mode: ShareMode) => ShareEncodeResult | null;
  onCopyShareLink?: (mode: ShareMode) => Promise<ShareEncodeResult | null>;
  isReadOnlySnapshot?: boolean;
  sharedSnapshotMode?: ShareMode;
  showConfirmedScopeExport?: boolean;
}

const THEME_STORAGE_KEY = 'briefready_theme';

export default function Header({
  hasResult,
  isAnalyzing,
  onClearLocalData,
  onCopyExport,
  onPrintPdf,
  onPreviewShareLink,
  onCopyShareLink,
  isReadOnlySnapshot = false,
  sharedSnapshotMode,
  showConfirmedScopeExport = false,
}: HeaderProps) {
  const [isDark, setIsDark] = useState(false);
  const [isCopyMenuOpen, setIsCopyMenuOpen] = useState(false);
  const [copiedFormat, setCopiedFormat] = useState<CopyExportFormat | null>(
    null
  );

  const [isShareMenuOpen, setIsShareMenuOpen] = useState(false);
  const [shareMode, setShareMode] = useState<ShareMode>('client_safe');
  const [shareCopied, setShareCopied] = useState(false);

  const copyMenuRef = useRef<HTMLDivElement | null>(null);
  const shareMenuRef = useRef<HTMLDivElement | null>(null);
  const shareCopyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let shouldBeDark = false;
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      shouldBeDark = saved === 'dark';
      document.documentElement.classList.toggle('dark', shouldBeDark);
    } catch {
      // Keep Light Mode default if localStorage is unavailable
    }

    const timer = window.setTimeout(() => {
      setIsDark(shouldBeDark);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (shareCopyTimerRef.current !== null) {
        window.clearTimeout(shareCopyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isCopyMenuOpen && !isShareMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        isCopyMenuOpen &&
        copyMenuRef.current &&
        !copyMenuRef.current.contains(target)
      ) {
        setIsCopyMenuOpen(false);
      }
      if (
        isShareMenuOpen &&
        shareMenuRef.current &&
        !shareMenuRef.current.contains(target)
      ) {
        setIsShareMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCopyMenuOpen(false);
        setIsShareMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isCopyMenuOpen, isShareMenuOpen]);

  const effectiveShareMode: ShareMode =
    isReadOnlySnapshot && sharedSnapshotMode === 'client_safe'
      ? 'client_safe'
      : shareMode;

  const sharePreview = useMemo(() => {
    if (!isShareMenuOpen || !hasResult || !onPreviewShareLink) return null;
    return onPreviewShareLink(effectiveShareMode);
  }, [isShareMenuOpen, hasResult, onPreviewShareLink, effectiveShareMode]);

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      window.localStorage.setItem(
        THEME_STORAGE_KEY,
        nextDark ? 'dark' : 'light'
      );
    } catch {
      // Ignore storage errors
    }
  };

  const handleSelectCopyFormat = async (format: CopyExportFormat) => {
    const ok = await onCopyExport(format);
    setIsCopyMenuOpen(false);
    if (ok) {
      setCopiedFormat(format);
      window.setTimeout(() => setCopiedFormat(null), 2000);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!onCopyShareLink) return;
    const encoded = await onCopyShareLink(effectiveShareMode);
    if (encoded?.ok) {
      setShareCopied(true);
      if (shareCopyTimerRef.current !== null) {
        window.clearTimeout(shareCopyTimerRef.current);
      }
      shareCopyTimerRef.current = window.setTimeout(() => {
        setShareCopied(false);
        shareCopyTimerRef.current = null;
      }, 2200);
    }
  };

  const handleTriggerPrintPdf = () => {
    setIsCopyMenuOpen(false);
    setIsShareMenuOpen(false);
    onPrintPdf?.();
  };

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-zinc-200/80 bg-white/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/90 print:hidden">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Minimal Brand Mark */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
            <FileCheck2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            BriefReady
          </span>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          {hasResult && (
            <>
              {/* Start a Fresh Brief */}
              {!isReadOnlySnapshot && (
                <button
                  type="button"
                  onClick={onClearLocalData}
                  disabled={isAnalyzing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-[13px] font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 dark:focus:ring-zinc-100/20"
                  title="Start a new brief"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">New brief</span>
                </button>
              )}

              {/* Zero-Backend Share Link Popover */}
              {onCopyShareLink && (
                <div className="relative" ref={shareMenuRef}>
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    aria-haspopup="dialog"
                    aria-expanded={isShareMenuOpen}
                    onClick={() => {
                      setIsCopyMenuOpen(false);
                      setIsShareMenuOpen((prev) => !prev);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-[13px] font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 dark:focus:ring-zinc-100/20"
                    title="Share read-only brief link"
                  >
                    {shareCopied ? (
                      <>
                        <Check
                          className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        <span>Link copied</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Share</span>
                      </>
                    )}
                  </button>

                  {isShareMenuOpen && (
                    <div
                      role="dialog"
                      aria-label="Share brief snapshot link"
                      className="absolute right-0 mt-2 w-80 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                          Share snapshot link
                        </h3>
                        <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                          URL-only · Private
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                        Compressed into the URL hash — nothing is uploaded to a
                        server.
                      </p>

                      {/* Mode Selector */}
                      <div
                        role="radiogroup"
                        aria-label="Share visibility mode"
                        className="mt-3 space-y-2"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={effectiveShareMode === 'client_safe'}
                          onClick={() => {
                            setShareMode('client_safe');
                            setShareCopied(false);
                          }}
                          className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition ${
                            effectiveShareMode === 'client_safe'
                              ? 'border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-800/70'
                              : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                          }`}
                        >
                          <ShieldCheck
                            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                Client-Safe View
                              </span>
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                Default
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                              Clean scope &amp; questions. Hides internal risk
                              warnings and audit trail.
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="radio"
                          aria-checked={effectiveShareMode === 'full_audit'}
                          disabled={
                            isReadOnlySnapshot &&
                            sharedSnapshotMode === 'client_safe'
                          }
                          onClick={() => {
                            setShareMode('full_audit');
                            setShareCopied(false);
                          }}
                          className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            effectiveShareMode === 'full_audit'
                              ? 'border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-800/70'
                              : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                          }`}
                        >
                          <Eye
                            className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              Full Audit View
                            </span>
                            <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                              {isReadOnlySnapshot &&
                              sharedSnapshotMode === 'client_safe'
                                ? 'Internal audit warnings are not present in this Client-Safe snapshot.'
                                : 'Includes risk warnings, scope-creep alerts, and verification log.'}
                            </p>
                          </div>
                        </button>
                      </div>

                      {/* 3-Tier URL Length Budget Notice */}
                      {sharePreview && sharePreview.ok && (
                        <div className="mt-3 space-y-2">
                          {sharePreview.transcriptTrimmed &&
                            sharePreview.warning && (
                              <div
                                role="status"
                                className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 py-2 text-[11px] leading-snug text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                              >
                                <AlertTriangle
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                                  aria-hidden="true"
                                />
                                <span>{sharePreview.warning}</span>
                              </div>
                            )}

                          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span>
                              {sharePreview.tier === 1
                                ? 'Full snapshot fits in URL'
                                : 'Compact snapshot (no transcript)'}
                            </span>
                            <span className="font-mono tabular-nums">
                              {sharePreview.length.toLocaleString()} /{' '}
                              {SHARE_URL_TIER2_MAX.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      )}

                      {sharePreview && !sharePreview.ok && (
                        <div
                          role="alert"
                          className="mt-3 space-y-2 rounded-xl border border-rose-200/80 bg-rose-50/80 px-2.5 py-2 text-[11px] leading-snug text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                        >
                          <div className="flex items-start gap-2">
                            <AlertTriangle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400"
                              aria-hidden="true"
                            />
                            <span>{sharePreview.error}</span>
                          </div>
                          {onPrintPdf && (
                            <button
                              type="button"
                              onClick={handleTriggerPrintPdf}
                              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-rose-700 px-2.5 text-xs font-semibold text-white transition hover:bg-rose-800"
                            >
                              <Printer
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Export Print-Ready A4 PDF</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Copy Link Action */}
                      <button
                        type="button"
                        disabled={Boolean(sharePreview && !sharePreview.ok)}
                        onClick={handleCopyShareUrl}
                        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3 text-xs font-semibold text-white transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                      >
                        {shareCopied ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-600"
                              aria-hidden="true"
                            />
                            <span>Copied share link</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              Copy{' '}
                              {effectiveShareMode === 'client_safe'
                                ? 'Client-Safe'
                                : 'Full Audit'}{' '}
                              link
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Export / Copy Menu */}
              <div className="relative" ref={copyMenuRef}>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  aria-haspopup="menu"
                  aria-expanded={isCopyMenuOpen}
                  onClick={() => {
                    setIsShareMenuOpen(false);
                    setIsCopyMenuOpen((prev) => !prev);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-[13px] font-medium text-white transition hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 dark:focus:ring-zinc-100/25"
                >
                  {copiedFormat ? (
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
                      <span>Export</span>
                      <ChevronDown
                        className="h-3.5 w-3.5 opacity-70"
                        aria-hidden="true"
                      />
                    </>
                  )}
                </button>

                {isCopyMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export options"
                    className="absolute right-0 mt-2 w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <span className="block px-2.5 py-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                      Send to client
                    </span>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectCopyFormat('whatsapp')}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-zinc-800 transition hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                    >
                      <MessageCircle
                        className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                      <span>Copy WhatsApp reply</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectCopyFormat('email')}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-zinc-800 transition hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                    >
                      <Mail
                        className="h-4 w-4 text-zinc-500 dark:text-zinc-400"
                        aria-hidden="true"
                      />
                      <span>Copy Email reply</span>
                    </button>

                    <div className="my-1.5 border-t border-zinc-100 dark:border-zinc-800" />

                    <span className="block px-2.5 py-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                      Save scope
                    </span>
                    {onPrintPdf && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleTriggerPrintPdf}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-zinc-800 transition hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                      >
                        <Printer
                          className="h-4 w-4 text-zinc-500 dark:text-zinc-400"
                          aria-hidden="true"
                        />
                        <span>Print / Save A4 PDF</span>
                      </button>
                    )}
                    {showConfirmedScopeExport && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() =>
                          handleSelectCopyFormat('confirmed_scope')
                        }
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-zinc-800 transition hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                      >
                        <ClipboardList
                          className="h-4 w-4 text-zinc-500 dark:text-zinc-400"
                          aria-hidden="true"
                        />
                        <span>Copy confirmed scope</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectCopyFormat('markdown')}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-zinc-800 transition hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                    >
                      <FileCode2
                        className="h-4 w-4 text-zinc-500 dark:text-zinc-400"
                        aria-hidden="true"
                      />
                      <span>Copy Markdown (.md)</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectCopyFormat('plaintext')}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-zinc-800 transition hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:text-zinc-100 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
                    >
                      <FileText
                        className="h-4 w-4 text-zinc-500 dark:text-zinc-400"
                        aria-hidden="true"
                      />
                      <span>Copy plain text</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Light mode' : 'Dark mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100 dark:focus:ring-zinc-100/20"
          >
            {isDark ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}