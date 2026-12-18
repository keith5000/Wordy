import React, { useEffect, useRef, useState } from 'react';
import {
  CornerDownLeft,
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
  const [isComposing, setIsComposing] = useState(false);
  const [highlightedHistoryIndex, setHighlightedHistoryIndex] = useState(-1);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onSetSuggestOpen(false);
        onSetHistoryOpen(false);
        setHighlightedHistoryIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onSetSuggestOpen, onSetHistoryOpen]);

  const isEmpty = inputValue.trim().length === 0;
  const showRecentDropdown = isHistoryOpen && isEmpty;
  const showSuggestDropdown = isSuggestOpen && !isEmpty && suggestions.length > 0;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposing) return;

    if (showRecentDropdown && recentHistory.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedHistoryIndex((prev) => (prev + 1) % recentHistory.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedHistoryIndex((prev) =>
          prev <= 0 ? recentHistory.length - 1 : prev - 1
        );
        return;
      }
      if (e.key === 'Enter' && highlightedHistoryIndex >= 0 && recentHistory[highlightedHistoryIndex]) {
        e.preventDefault();
        e.stopPropagation();
        const chosen = recentHistory[highlightedHistoryIndex];
        onSetHistoryOpen(false);
        setHighlightedHistoryIndex(-1);
        onSelectRecent(chosen);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      if (!isEmpty && suggestions.length > 0) {
        e.preventDefault();
        onSetSuggestOpen(true);
        onSetHighlightedSuggestIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (!isEmpty && suggestions.length > 0 && isSuggestOpen) {
        e.preventDefault();
        onSetHighlightedSuggestIndex((prev) =>
          prev <= 0 ? suggestions.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Tab' && showSuggestDropdown) {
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
      className="sticky top-0 z-30 bg-[#F8F6F1]/95 dark:bg-[#1E1A16]/95 backdrop-blur-sm border-b border-[#EAE5DC] dark:border-[#2E2822]"
    >
      <div className="max-w-[760px] mx-auto px-3 sm:px-5 pt-2.5 pb-2">
        {/* Row 1: Main Search Input (flex-1) + Mode Selector */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
          <div className="relative flex-1 min-w-[200px]">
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
              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => {
                  const val = e.target.value;
                  onInputChange(val);
                  onSetHistoryOpen(false);
                  setHighlightedHistoryIndex(-1);
                  onSetHighlightedSuggestIndex(-1);
                  onSetSuggestOpen(val.trim().length > 0);
                }}
                onClick={() => {
                  if (!inputValue.trim()) {
                    onSetSuggestOpen(false);
                    setHighlightedHistoryIndex(-1);
                    onSetHistoryOpen(true);
                  }
                }}
                onFocus={() => {
                  if (suggestions.length > 0 && inputValue.trim()) {
                    onSetHistoryOpen(false);
                    onSetSuggestOpen(true);
                  }
                }}
                onKeyDown={handleInputKeyDown}
                onCompositionStart={() => setIsComposing(true)}
                onCompositionEnd={() => setIsComposing(false)}
                placeholder="Enter a word or phrase..."
                aria-label="Enter a word or phrase"
                aria-autocomplete="list"
                aria-expanded={showSuggestDropdown || showRecentDropdown}
                autoCapitalize="none"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className="w-full h-10 pl-3 pr-[4.25rem] bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] rounded-xl text-[15px] font-medium text-[#26231F] dark:text-[#F1EAE0] placeholder:text-[#9B9082] dark:placeholder:text-[#786F63] placeholder:font-normal shadow-xs focus:outline-none focus:border-[#8C4A32] dark:focus:border-[#D68D70] focus:ring-2 focus:ring-[#8C4A32]/15 dark:focus:ring-[#D68D70]/20 transition-all"
              />

              <div className="absolute right-1.5 flex items-center gap-0.5">
                {inputValue.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearInput}
                    title="Clear (Esc)"
                    aria-label="Clear search box"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-[#F2EFE9] dark:hover:bg-[#2E2822] transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  title="Look up (Enter)"
                  aria-label="Submit lookup"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#26231F] dark:bg-[#8C4A32] text-[#FCFBF8] hover:bg-[#8C4A32] dark:hover:bg-[#A1583E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
                >
                  <CornerDownLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>

            {/* Dictionary Autocomplete Dropdown */}
            {showSuggestDropdown && (
              <ul
                role="listbox"
                aria-label="Dictionary suggestions"
                className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-xl shadow-lg overflow-hidden z-40 divide-y divide-[#F4F1EC] dark:divide-[#2E2822]"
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
                            ? 'bg-[#F6ECE7] dark:bg-[#2E241F] text-[#783B25] dark:text-[#E3A48A] font-medium'
                            : 'text-[#26231F] dark:text-[#EAE1D5] hover:bg-[#FCFBF8] dark:hover:bg-[#2A241E]'
                        }`}
                      >
                        <span className="truncate">{suggestion}</span>
                        {isHighlighted && (
                          <span className="font-mono text-[11px] text-[#8C4A32] dark:text-[#D68D70] shrink-0">
                            Enter
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Recent Entries Dropdown (when empty search box is clicked) */}
            {showRecentDropdown && (
              <div
                role="listbox"
                aria-label="Recently entered words"
                className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-xl shadow-lg overflow-hidden z-40"
              >
                <div className="flex items-center justify-between px-3.5 py-2 border-b border-[#F4F1EC] dark:border-[#2E2822] bg-[#FCFBF8] dark:bg-[#1B1713]">
                  <span className="text-xs font-semibold text-[#433D36] dark:text-[#EAE1D5]">
                    Recently Entered
                  </span>
                  {recentHistory.length > 0 && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onClearRecent();
                        onSetHistoryOpen(false);
                        setHighlightedHistoryIndex(-1);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E655B] dark:text-[#9E9487] hover:text-[#B43C2E] dark:hover:text-[#E57B6E] transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear
                    </button>
                  )}
                </div>
                {recentHistory.length === 0 ? (
                  <div className="px-3.5 py-5 text-center text-xs text-[#6E655B] dark:text-[#9E9487]">
                    Words you enter in the search box will appear here.
                  </div>
                ) : (
                  <ul className="max-h-72 overflow-y-auto divide-y divide-[#F4F1EC] dark:divide-[#2E2822]">
                    {recentHistory.map((item, idx) => {
                      const isHighlighted = idx === highlightedHistoryIndex;
                      return (
                        <li key={`${item.word}-${item.timestamp}`}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isHighlighted}
                            onMouseDown={(e) => {
                              e.preventDefault();
                            }}
                            onClick={() => {
                              onSetHistoryOpen(false);
                              setHighlightedHistoryIndex(-1);
                              onSelectRecent(item);
                            }}
                            onMouseEnter={() => setHighlightedHistoryIndex(idx)}
                            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors group ${
                              isHighlighted
                                ? 'bg-[#F6ECE7] dark:bg-[#2E241F]'
                                : 'hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F]'
                            }`}
                          >
                            <span
                              className={`text-sm font-medium truncate ${
                                isHighlighted
                                  ? 'text-[#783B25] dark:text-[#E3A48A]'
                                  : 'text-[#26231F] dark:text-[#F1EAE0] group-hover:text-[#783B25] dark:group-hover:text-[#E3A48A]'
                              }`}
                            >
                              {item.word}
                            </span>
                            <span className="font-mono text-[11px] text-[#6E655B] dark:text-[#9E9487] shrink-0">
                              {formatRelativeMode(item.mode)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Mode Selector */}
          <div
            role="tablist"
            aria-label="Lookup mode"
            className="flex items-center gap-0.5 p-0.5 h-10 bg-[#EEEAE2] dark:bg-[#2A241E] rounded-xl shrink-0"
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
                  className={`px-2 sm:px-2.5 h-9 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] ${
                    active
                      ? 'bg-white dark:bg-[#171411] text-[#783B25] dark:text-[#E3A48A] font-semibold shadow-xs'
                      : 'text-[#5C5349] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
