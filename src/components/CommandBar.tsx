import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  CornerDownLeft,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { LookupMode, RecentSearchItem } from '../types';

interface CommandBarProps {
  inputValue: string;
  onInputChange: (value: string) => void;
  onSubmitWord: (word: string) => void;
  onClearInput: () => void;
  mode: LookupMode;
  onModeChange: (mode: LookupMode) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  recentHistory: RecentSearchItem[];
  onSelectRecent: (item: RecentSearchItem) => void;
  onClearRecent: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  suggestions: string[];
  isSuggestOpen: boolean;
  onSetSuggestOpen: (open: boolean) => void;
  highlightedSuggestIndex: number;
  onSetHighlightedSuggestIndex: React.Dispatch<React.SetStateAction<number>>;
  isHistoryOpen: boolean;
  onSetHistoryOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const MODE_OPTIONS: Array<{ id: LookupMode; label: string }> = [
  { id: 'synonyms', label: 'Synonyms' },
  { id: 'antonyms', label: 'Antonyms' },
  { id: 'definitions', label: 'Definitions' },
];

function formatRelativeMode(mode: LookupMode): string {
  if (mode === 'synonyms') return 'syn';
  if (mode === 'antonyms') return 'ant';
  return 'def';
}

export const CommandBar: React.FC<CommandBarProps> = ({
  inputValue,
  onInputChange,
  onSubmitWord,
  onClearInput,
  mode,
  onModeChange,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  recentHistory,
  onSelectRecent,
  onClearRecent,
  inputRef,
  suggestions,
  isSuggestOpen,
  onSetSuggestOpen,
  highlightedSuggestIndex,
  onSetHighlightedSuggestIndex,
  isHistoryOpen,
  onSetHistoryOpen,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const [isComposing, setIsComposing] = useState(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onSetSuggestOpen(false);
        onSetHistoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onSetSuggestOpen, onSetHistoryOpen]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposing) return;

    if (e.key === 'ArrowDown') {
      if (suggestions.length > 0) {
        e.preventDefault();
        onSetSuggestOpen(true);
        onSetHighlightedSuggestIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (suggestions.length > 0 && isSuggestOpen) {
        e.preventDefault();
        onSetHighlightedSuggestIndex((prev) =>
          prev <= 0 ? suggestions.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Tab' && isSuggestOpen && suggestions.length > 0) {
      const target =
        highlightedSuggestIndex >= 0 ? suggestions[highlightedSuggestIndex] : suggestions[0];
      if (target) {
        e.preventDefault();
        onInputChange(target);
        onSetSuggestOpen(false);
        onSetHighlightedSuggestIndex(-1);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className="sticky top-0 z-30 bg-[#ECEFF5]/95 backdrop-blur-sm border-b border-[#DCE2EC]"
    >
      <div className="max-w-[760px] mx-auto px-3 sm:px-5 pt-2.5 pb-3 space-y-2">
        {/* Row 1: Navigation, History & Mode Switcher (No app name or logo to save real estate) */}
        <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-1 shrink-0 relative">
            <button
              type="button"
              onClick={onGoBack}
              disabled={!canGoBack}
              title="Back (Alt+Left)"
              aria-label="Go back"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-transparent text-[#334155] hover:bg-white hover:border-[#DCE2EC] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onGoForward}
              disabled={!canGoForward}
              title="Forward (Alt+Right)"
              aria-label="Go forward"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-transparent text-[#334155] hover:bg-white hover:border-[#DCE2EC] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA]"
            >
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="w-px h-4 bg-[#CBD5E1] mx-0.5" aria-hidden="true" />

            <button
              ref={historyButtonRef}
              type="button"
              onClick={() => {
                onSetSuggestOpen(false);
                onSetHistoryOpen((v) => !v);
              }}
              aria-expanded={isHistoryOpen}
              aria-haspopup="listbox"
              title="Recent entries"
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] ${
                isHistoryOpen
                  ? 'bg-white text-[#3730A3] border border-[#C7D2FE] shadow-xs'
                  : 'text-[#475569] border border-transparent hover:bg-white hover:border-[#DCE2EC] hover:text-[#0F172A]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Recent</span>
              {recentHistory.length > 0 && (
                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                  {recentHistory.length}
                </span>
              )}
            </button>

            {/* Recent History Dropdown */}
            {isHistoryOpen && (
              <div
                role="listbox"
                aria-label="Recently entered words"
                className="absolute left-0 top-full mt-1.5 w-72 sm:w-80 bg-white border border-[#DCE2EC] rounded-xl shadow-lg overflow-hidden z-50"
              >
                <div className="flex items-center justify-between px-3 py-2 border-b border-[#F1F5F9] bg-[#F8FAFC]">
                  <span className="text-xs font-semibold text-[#334155]">
                    Recently Entered
                  </span>
                  {recentHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearRecent();
                        onSetHistoryOpen(false);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#DC2626] transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear
                    </button>
                  )}
                </div>
                {recentHistory.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[#64748B]">
                    Words you enter in the search box will appear here.
                  </div>
                ) : (
                  <ul className="max-h-72 overflow-y-auto divide-y divide-[#F1F5F9]">
                    {recentHistory.map((item) => (
                      <li key={`${item.word}-${item.timestamp}`}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRecent(item);
                            onSetHistoryOpen(false);
                          }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#EEF2FF] transition-colors group"
                        >
                          <span className="text-sm font-medium text-[#0F172A] group-hover:text-[#3730A3] truncate">
                            {item.word}
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] shrink-0">
                            {formatRelativeMode(item.mode)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Segmented Mode Control */}
          <div
            role="tablist"
            aria-label="Lookup mode"
            className="flex items-center gap-0.5 p-0.5 bg-[#DCE2EC]/80 rounded-lg shrink-0"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => onModeChange(opt.id)}
                  className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] ${
                    active
                      ? 'bg-white text-[#3730A3] font-semibold shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Main Search Input + Autocomplete */}
        <div className="relative">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (highlightedSuggestIndex >= 0 && suggestions[highlightedSuggestIndex]) {
                const chosen = suggestions[highlightedSuggestIndex];
                onInputChange(chosen);
                onSetSuggestOpen(false);
                onSetHighlightedSuggestIndex(-1);
                onSubmitWord(chosen);
              } else {
                onSetSuggestOpen(false);
                onSubmitWord(inputValue);
              }
            }}
            className="relative flex items-center"
          >
            <Search
              className="w-4 h-4 text-[#64748B] absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => {
                onInputChange(e.target.value);
                onSetHighlightedSuggestIndex(-1);
                onSetSuggestOpen(true);
              }}
              onFocus={() => {
                onSetHistoryOpen(false);
                if (suggestions.length > 0 && inputValue.trim()) {
                  onSetSuggestOpen(true);
                }
              }}
              onKeyDown={handleInputKeyDown}
              onCompositionStart={() => setIsComposing(true)}
              onCompositionEnd={() => setIsComposing(false)}
              placeholder="Enter a word or phrase..."
              aria-label="Enter a word or phrase"
              aria-autocomplete="list"
              aria-expanded={isSuggestOpen && suggestions.length > 0}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full h-11 pl-10 pr-20 bg-white border border-[#CBD5E1] rounded-xl text-[15px] font-medium text-[#0F172A] placeholder:text-[#94A3B8] placeholder:font-normal shadow-xs focus:outline-none focus:border-[#4338CA] focus:ring-2 focus:ring-[#4338CA]/15 transition-all"
            />

            <div className="absolute right-1.5 flex items-center gap-1">
              {inputValue.length > 0 && (
                <button
                  type="button"
                  onClick={onClearInput}
                  title="Clear (Esc)"
                  aria-label="Clear search box"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                title="Look up (Enter)"
                aria-label="Submit lookup"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#1E293B] text-white hover:bg-[#3730A3] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA]"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

          {/* Dictionary Autocomplete Dropdown */}
          {isSuggestOpen && suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="Dictionary suggestions"
              className="absolute left-0 right-0 top-full mt-1 bg-white border border-[#DCE2EC] rounded-xl shadow-lg overflow-hidden z-40 divide-y divide-[#F1F5F9]"
            >
              {suggestions.map((suggestion, idx) => {
                const isHighlighted = idx === highlightedSuggestIndex;
                return (
                  <li key={suggestion}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => {
                        // Prevent blur flicker before click completes
                        e.preventDefault();
                      }}
                      onClick={() => {
                        onInputChange(suggestion);
                        onSetSuggestOpen(false);
                        onSetHighlightedSuggestIndex(-1);
                        onSubmitWord(suggestion);
                      }}
                      onMouseEnter={() => onSetHighlightedSuggestIndex(idx)}
                      className={`w-full flex items-center justify-between px-3.5 py-2 text-left text-sm transition-colors ${
                        isHighlighted
                          ? 'bg-[#EEF2FF] text-[#3730A3] font-medium'
                          : 'text-[#1E293B] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <span className="truncate">{suggestion}</span>
                      {isHighlighted && (
                        <span className="font-mono text-[11px] text-[#4338CA] shrink-0">
                          Enter
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
