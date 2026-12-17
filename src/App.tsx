import { useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { CommandBar } from './components/CommandBar';
import { DefinitionsView } from './components/DefinitionsView';
import { ThesaurusView } from './components/ThesaurusView';
import type {
  DefinitionsResponse,
  HistoryNavItem,
  LookupMode,
  RecentSearchItem,
  ThesaurusResponse,
} from './types';

const RECENT_STORAGE_KEY = 'wordy_recent_entries_v1';
const THEME_STORAGE_KEY = 'wordy_theme_v1';
const MAX_RECENT_ITEMS = 40;

function loadInitialDarkMode(): boolean {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}

const STARTER_WORDS = ['lucid', 'ephemeral', 'resilient', 'give up'];

function loadRecentHistory(): RecentSearchItem[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_RECENT_ITEMS);
  } catch {
    return [];
  }
}

export default function App() {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [enteredWord, setEnteredWord] = useState('');
  const [displayWord, setDisplayWord] = useState('');
  const [mode, setMode] = useState<LookupMode>('synonyms');
  const [isDark, setIsDark] = useState<boolean>(() => loadInitialDarkMode());

  // Navigation Back / Forward stack
  const [historyStack, setHistoryStack] = useState<HistoryNavItem[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // Persistent list of recently entered values in the text box
  const [recentHistory, setRecentHistory] = useState<RecentSearchItem[]>(() =>
    loadRecentHistory()
  );
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [highlightedSuggestIndex, setHighlightedSuggestIndex] = useState(-1);

  // Lookup data & loading state
  const [thesaurusData, setThesaurusData] = useState<ThesaurusResponse | null>(null);
  const [definitionsData, setDefinitionsData] = useState<DefinitionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // In-memory client caches for instant Back/Forward & mode switching
  const thesaurusCacheRef = useRef<Map<string, ThesaurusResponse>>(new Map());
  const definitionsCacheRef = useRef<Map<string, DefinitionsResponse>>(new Map());
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const suppressSuggestFetchRef = useRef(false);

  // Refs for global keyboard handler to always access latest state synchronously
  const stateRef = useRef({
    inputValue,
    enteredWord,
    displayWord,
    mode,
    historyStack,
    historyIndex,
    suggestions,
    isSuggestOpen,
    highlightedSuggestIndex,
  });
  stateRef.current = {
    inputValue,
    enteredWord,
    displayWord,
    mode,
    historyStack,
    historyIndex,
    suggestions,
    isSuggestOpen,
    highlightedSuggestIndex,
  };

  // Focus text box on startup
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Persist recent history
  useEffect(() => {
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentHistory));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentHistory]);

  // Sync dark mode class on <html> and persist preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0B0F17' : '#F3F5F8');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  // Debounced dictionary autocomplete
  useEffect(() => {
    const trimmed = inputValue.trim();
    if (!trimmed || suppressSuggestFetchRef.current) {
      suppressSuggestFetchRef.current = false;
      if (!trimmed) {
        setSuggestions([]);
        setIsSuggestOpen(false);
      }
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { suggestions: string[] };
        const filtered = (json.suggestions || []).filter(
          (s) => s.toLowerCase() !== trimmed.toLowerCase()
        );
        setSuggestions(filtered);
      } catch {
        // Ignore aborted or failed suggest calls
      }
    }, 100);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [inputValue]);

  const performLookup = useCallback(async (word: string, targetMode: LookupMode) => {
    const clean = word.trim();
    if (!clean) return;

    activeFetchAbortRef.current?.abort();
    const controller = new AbortController();
    activeFetchAbortRef.current = controller;

    const cacheKey = clean.toLowerCase();
    setError(null);

    if (targetMode === 'definitions') {
      const cached = definitionsCacheRef.current.get(cacheKey);
      if (cached) {
        setDefinitionsData(cached);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        const res = await fetch(`/api/definitions?q=${encodeURIComponent(clean)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Could not load definitions.');
        const data = (await res.json()) as DefinitionsResponse;
        definitionsCacheRef.current.set(cacheKey, data);
        setDefinitionsData(data);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError('Failed to retrieve definitions. Please try again.');
        }
      } finally {
        if (activeFetchAbortRef.current === controller) {
          setIsLoading(false);
        }
      }
    } else {
      const thesCacheKey = `${targetMode}:${cacheKey}`;
      const cached = thesaurusCacheRef.current.get(thesCacheKey);
      if (cached) {
        setThesaurusData(cached);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        const res = await fetch(
          `/api/thesaurus?q=${encodeURIComponent(clean)}&mode=${targetMode}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error('Could not load thesaurus entries.');
        const data = (await res.json()) as ThesaurusResponse;
        thesaurusCacheRef.current.set(thesCacheKey, data);
        setThesaurusData(data);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError('Failed to retrieve thesaurus results. Please try again.');
        }
      } finally {
        if (activeFetchAbortRef.current === controller) {
          setIsLoading(false);
        }
      }
    }
  }, []);

  const pushHistoryEntry = useCallback((entry: HistoryNavItem) => {
    setHistoryStack((prev) => {
      const currIdx = stateRef.current.historyIndex;
      const sliced = prev.slice(0, currIdx + 1);
      const last = sliced[sliced.length - 1];
      if (
        last &&
        last.displayWord.toLowerCase() === entry.displayWord.toLowerCase() &&
        last.enteredWord.toLowerCase() === entry.enteredWord.toLowerCase() &&
        last.mode === entry.mode
      ) {
        return prev;
      }
      const next = [...sliced, entry];
      setHistoryIndex(next.length - 1);
      return next;
    });
  }, []);

  const recordRecentEntry = useCallback((word: string, targetMode: LookupMode) => {
    const clean = word.trim();
    if (!clean) return;
    setRecentHistory((prev) => {
      const filtered = prev.filter(
        (item) => item.word.toLowerCase() !== clean.toLowerCase()
      );
      return [{ word: clean, mode: targetMode, timestamp: Date.now() }, ...filtered].slice(
        0,
        MAX_RECENT_ITEMS
      );
    });
  }, []);

  // Submitting from the text box (Enter key, submit button, autocomplete click, or Recent click)
  const submitWord = useCallback(
    (rawWord: string, overrideMode?: LookupMode) => {
      const clean = rawWord.trim();
      if (!clean) {
        inputRef.current?.focus();
        return;
      }
      const activeMode = overrideMode || stateRef.current.mode;
      suppressSuggestFetchRef.current = true;
      setInputValue(clean);
      setEnteredWord(clean);
      setDisplayWord(clean);
      setMode(activeMode);
      setIsSuggestOpen(false);
      setHighlightedSuggestIndex(-1);
      setIsHistoryOpen(false);

      pushHistoryEntry({
        displayWord: clean,
        enteredWord: clean,
        mode: activeMode,
      });
      recordRecentEntry(clean, activeMode);
      void performLookup(clean, activeMode);
    },
    [performLookup, pushHistoryEntry, recordRecentEntry]
  );

  // Clicking a word inside synonym / antonym / definition results:
  // Updates results to that word WITHOUT changing the text box value!
  const handleResultWordClick = useCallback(
    (clickedWord: string) => {
      const clean = clickedWord.trim();
      if (!clean) return;
      const activeMode = stateRef.current.mode;
      const currentEntered =
        stateRef.current.enteredWord || stateRef.current.inputValue.trim();

      setDisplayWord(clean);
      setIsSuggestOpen(false);
      setIsHistoryOpen(false);

      pushHistoryEntry({
        displayWord: clean,
        enteredWord: currentEntered,
        mode: activeMode,
      });
      void performLookup(clean, activeMode);
    },
    [performLookup, pushHistoryEntry]
  );

  // Return from a clicked synonym back to the word in the text box
  const handleReturnToEntered = useCallback(() => {
    const target = stateRef.current.enteredWord || stateRef.current.inputValue.trim();
    if (!target) return;
    const activeMode = stateRef.current.mode;
    setDisplayWord(target);
    pushHistoryEntry({
      displayWord: target,
      enteredWord: target,
      mode: activeMode,
    });
    void performLookup(target, activeMode);
  }, [performLookup, pushHistoryEntry]);

  // Switching between Synonyms / Antonyms / Definitions modes
  const handleModeChange = useCallback(
    (newMode: LookupMode) => {
      if (newMode === stateRef.current.mode) return;
      setMode(newMode);
      setIsSuggestOpen(false);
      setIsHistoryOpen(false);

      const typed = stateRef.current.inputValue.trim();
      const prevEntered = stateRef.current.enteredWord.trim();
      const prevDisplay = stateRef.current.displayWord.trim();

      // If the user typed a new word in the text box and hasn't submitted yet, use it;
      // otherwise switch mode for the currently displayed word (or entered word).
      const inputEdited = typed.length > 0 && typed.toLowerCase() !== prevEntered.toLowerCase();
      const targetDisplay = inputEdited ? typed : prevDisplay || typed;
      const targetEntered = inputEdited ? typed : prevEntered || typed;

      if (!targetDisplay) return;

      if (inputEdited) {
        setEnteredWord(targetEntered);
        recordRecentEntry(targetEntered, newMode);
      }
      setDisplayWord(targetDisplay);

      pushHistoryEntry({
        displayWord: targetDisplay,
        enteredWord: targetEntered,
        mode: newMode,
      });
      void performLookup(targetDisplay, newMode);
    },
    [performLookup, pushHistoryEntry, recordRecentEntry]
  );

  const navigateHistoryIndex = useCallback(
    (nextIndex: number) => {
      const stack = stateRef.current.historyStack;
      if (nextIndex < 0 || nextIndex >= stack.length) return;
      const target = stack[nextIndex];
      setHistoryIndex(nextIndex);
      setMode(target.mode);
      setDisplayWord(target.displayWord);
      setEnteredWord(target.enteredWord);
      suppressSuggestFetchRef.current = true;
      setInputValue(target.enteredWord);
      setIsSuggestOpen(false);
      setIsHistoryOpen(false);
      void performLookup(target.displayWord, target.mode);
    },
    [performLookup]
  );

  const goBack = useCallback(() => {
    const idx = stateRef.current.historyIndex;
    if (idx > 0) {
      navigateHistoryIndex(idx - 1);
    }
  }, [navigateHistoryIndex]);

  const goForward = useCallback(() => {
    const idx = stateRef.current.historyIndex;
    if (idx < stateRef.current.historyStack.length - 1) {
      navigateHistoryIndex(idx + 1);
    }
  }, [navigateHistoryIndex]);

  const handleClearInput = useCallback(() => {
    setInputValue('');
    setSuggestions([]);
    setIsSuggestOpen(false);
    setHighlightedSuggestIndex(-1);
    setIsHistoryOpen(false);
    inputRef.current?.focus();
  }, []);

  // Global keyboard & mouse navigation rules
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      // 1. Esc: Return focus to text box and clear its value
      if (e.key === 'Escape') {
        e.preventDefault();
        setInputValue('');
        setSuggestions([]);
        setIsSuggestOpen(false);
        setHighlightedSuggestIndex(-1);
        setIsHistoryOpen(false);
        inputRef.current?.focus();
        return;
      }

      // 2. Enter: Treat as form submit for the text box regardless of focus
      if (e.key === 'Enter') {
        e.preventDefault();
        const {
          isSuggestOpen: suggestOpen,
          highlightedSuggestIndex: hiIdx,
          suggestions: sugList,
          inputValue: curVal,
        } = stateRef.current;

        if (suggestOpen && hiIdx >= 0 && sugList[hiIdx]) {
          submitWord(sugList[hiIdx]);
        } else {
          submitWord(curVal);
        }
        return;
      }

      // 3. Alt+Left / Alt+Right for Back/Forward navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goBack();
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          goForward();
          return;
        }
      }

      // Ignore modified shortcuts (Ctrl+C, Ctrl+V, Cmd+R, etc.)
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // 4. If focus is NOT in the text box and user types a character (or Backspace),
      // return focus to the end of the text box and let the text box handle it.
      const inputEl = inputRef.current;
      if (inputEl && document.activeElement !== inputEl) {
        if (e.key.length === 1) {
          e.preventDefault();
          setIsHistoryOpen(false);
          const nextVal = stateRef.current.inputValue + e.key;
          setInputValue(nextVal);
          setHighlightedSuggestIndex(-1);
          setIsSuggestOpen(true);
          inputEl.focus();
          requestAnimationFrame(() => {
            inputEl.setSelectionRange(nextVal.length, nextVal.length);
          });
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          setIsHistoryOpen(false);
          const curVal = stateRef.current.inputValue;
          const nextVal = curVal.slice(0, -1);
          setInputValue(nextVal);
          setHighlightedSuggestIndex(-1);
          setIsSuggestOpen(nextVal.trim().length > 0);
          inputEl.focus();
          requestAnimationFrame(() => {
            inputEl.setSelectionRange(nextVal.length, nextVal.length);
          });
        }
      }
    };

    const handleGlobalMouseUp = (e: MouseEvent) => {
      // Windows mouse side buttons (3 = Back, 4 = Forward)
      if (e.button === 3) {
        e.preventDefault();
        goBack();
      } else if (e.button === 4) {
        e.preventDefault();
        goForward();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [goBack, goForward, submitWord]);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex >= 0 && historyIndex < historyStack.length - 1;

  return (
    <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0B0F17] text-[#0F172A] dark:text-[#F1F5F9] flex flex-col">
      <CommandBar
        inputValue={inputValue}
        onInputChange={setInputValue}
        onSubmitWord={(word) => submitWord(word)}
        onClearInput={handleClearInput}
        mode={mode}
        onModeChange={handleModeChange}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onGoBack={goBack}
        onGoForward={goForward}
        recentHistory={recentHistory}
        onSelectRecent={(item) => submitWord(item.word, item.mode)}
        onClearRecent={() => setRecentHistory([])}
        inputRef={inputRef}
        suggestions={suggestions}
        isSuggestOpen={isSuggestOpen}
        onSetSuggestOpen={setIsSuggestOpen}
        highlightedSuggestIndex={highlightedSuggestIndex}
        onSetHighlightedSuggestIndex={setHighlightedSuggestIndex}
        isHistoryOpen={isHistoryOpen}
        onSetHistoryOpen={setIsHistoryOpen}
      />

      <main className="flex-1 w-full max-w-[760px] mx-auto px-3 sm:px-5 pt-4 flex flex-col">
        <div className="flex-1">
          {!displayWord ? (
            <div className="py-16 sm:py-24 flex flex-col items-center text-center space-y-6">
              <div className="space-y-1.5 max-w-sm">
                <p className="text-[15px] font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  Enter a word or phrase and press Enter
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                  Compares Thesaurus.com and Merriam-Webster side by side. Start typing anytime to jump straight back to the search box.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-1.5">
                {STARTER_WORDS.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => submitWord(word)}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] text-sm font-medium text-[#1E293B] dark:text-[#E2E8F0] hover:bg-[#EEF2FF] dark:hover:bg-[#1E293B] hover:border-[#A5B4FC] dark:hover:border-[#6366F1] hover:text-[#3730A3] dark:hover:text-[#A5B4FC] transition-colors cursor-pointer"
                  >
                    {word}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] pt-2">
                <span>
                  <kbd className="font-mono px-1.5 py-0.5 bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] rounded text-[#334155] dark:text-[#CBD5E1]">
                    Enter
                  </kbd>{' '}
                  Look up
                </span>
                <span>
                  <kbd className="font-mono px-1.5 py-0.5 bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] rounded text-[#334155] dark:text-[#CBD5E1]">
                    Esc
                  </kbd>{' '}
                  Clear &amp; focus
                </span>
                <span>
                  <kbd className="font-mono px-1.5 py-0.5 bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] rounded text-[#334155] dark:text-[#CBD5E1]">
                    Alt+←/→
                  </kbd>{' '}
                  Back / Forward
                </span>
              </div>
            </div>
          ) : mode === 'definitions' ? (
            <DefinitionsView
              data={definitionsData}
              displayWord={displayWord}
              enteredWord={enteredWord}
              isLoading={isLoading}
              error={error}
              onWordClick={handleResultWordClick}
              onReturnToEntered={handleReturnToEntered}
              onSelectSuggestion={(sug) => submitWord(sug)}
            />
          ) : (
            <ThesaurusView
              mode={mode}
              data={thesaurusData}
              displayWord={displayWord}
              enteredWord={enteredWord}
              isLoading={isLoading}
              error={error}
              onWordClick={handleResultWordClick}
              onReturnToEntered={handleReturnToEntered}
              onSelectSuggestion={(sug) => submitWord(sug)}
            />
          )}
        </div>

        {/* Unobtrusive footer after results with icon-only dark mode toggle */}
        <footer className="py-4 mt-2 border-t border-[#DCE2EC]/70 dark:border-[#1E293B] flex items-center justify-end">
          <button
            type="button"
            onClick={() => setIsDark((prev) => !prev)}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-white dark:hover:bg-[#161E2E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] dark:focus-visible:ring-[#818CF8]"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </footer>
      </main>
    </div>
  );
}
