'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  FileCheck2,
  FileCode2,
  FileText,
  Mail,
  MessageCircle,
  Moon,
  Plus,
  Sun,
} from 'lucide-react';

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
  showConfirmedScopeExport?: boolean;
}

const THEME_STORAGE_KEY = 'briefready_theme';

export default function Header({
  hasResult,
  isAnalyzing,
  onClearLocalData,
  onCopyExport,
  showConfirmedScopeExport = false,
}: HeaderProps) {
  const [isDark, setIsDark] = useState(false);
  const [isCopyMenuOpen, setIsCopyMenuOpen] = useState(false);
  const [copiedFormat, setCopiedFormat] = useState<CopyExportFormat | null>(
    null
  );
  const copyMenuRef = useRef<HTMLDivElement | null>(null);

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
    if (!isCopyMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        copyMenuRef.current &&
        !copyMenuRef.current.contains(e.target as Node)
      ) {
        setIsCopyMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCopyMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isCopyMenuOpen]);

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

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-zinc-200/80 bg-white/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/90">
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
              <button
                type="button"
                onClick={onClearLocalData}
                disabled={isAnalyzing}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-[13px] font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 dark:focus:ring-zinc-100/20"
                title="Start a new brief"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New brief</span>
              </button>

              {/* Export / Copy Menu */}
              <div className="relative" ref={copyMenuRef}>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  aria-haspopup="menu"
                  aria-expanded={isCopyMenuOpen}
                  onClick={() => setIsCopyMenuOpen((prev) => !prev)}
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