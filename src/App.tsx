import { useCallback, useEffect, useRef, useState } from 'react';
import { Info, Keyboard, Moon, Sun } from 'lucide-react';
import { AboutDialog } from './components/AboutDialog';
import { ApiKeyDialog } from './components/ApiKeyDialog';
import { CommandBar } from './components/CommandBar';
import { DefinitionsView } from './components/DefinitionsView';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { ThesaurusView } from './components/ThesaurusView';
import type {
  DefinitionsResponse,
  DefinitionsStreamEvent,
  HistoryNavItem,
  LookupMode,
  RecentSearchItem,
  ThesaurusResponse,
  ThesaurusStreamEvent,
} from './types';

const RECENT_STORAGE_KEY = 'wordy_recent_entries_v1';
const THEME_STORAGE_KEY = 'wordy_theme_v1';
const GEMINI_KEY_STORAGE_KEY = 'wordy_gemini_api_key_v1';
const MAX_RECENT_ITEMS = 40;
// Minimum unfocused duration before regaining focus auto-selects the search box
const REFOCUS_SELECT_THRESHOLD_MS = 2 * 60 * 1000;

function loadInitialDarkMode(): boolean {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}

function loadStoredApiKey(): string {
  try {
    const raw = (localStorage.getItem(GEMINI_KEY_STORAGE_KEY) || '')
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .trim();
    if (!raw || /\s/.test(raw) || !/^[\x21-\x7E]+$/.test(raw)) {
      return '';
    }
    return raw;
  } catch {
    return '';
  }
}

const STARTER_WORDS = ['lucid', 'ephemeral', 'light up', 'top of the hour'];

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
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isApiKeyDialogOpen, setIsApiKeyDialogOpen] = useState(false);

  // BYOK & optional dev config API key state
  const [userApiKey, setUserApiKey] = useState<string>(() => loadStoredApiKey());
  const [ignoreConfigKey, setIgnoreConfigKey] = useState(false);
  const [hasConfigKey, setHasConfigKey] = useState(false);
  const [configKeyChecked, setConfigKeyChecked] = useState(false);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [highlightedSuggestIndex, setHighlightedSuggestIndex] = useState(-1);

  // Lookup data & loading state
  const [thesaurusData, setThesaurusData] = useState<ThesaurusResponse | null>(null);
  const [definitionsData, setDefinitionsData] = useState<DefinitionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isScreenCleared, setIsScreenCleared] = useState(false);

  // In-memory client caches for instant Back/Forward & mode switching
  const thesaurusCacheRef = useRef<Map<string, ThesaurusResponse>>(new Map());
  const definitionsCacheRef = useRef<Map<string, DefinitionsResponse>>(new Map());
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const activeAiAbortRef = useRef<AbortController | null>(null);
  const activeMoreAbortRef = useRef<AbortController | null>(null);
  const suppressSuggestFetchRef = useRef(false);
  const lastBlurAtRef = useRef<number | null>(null);
  const restoreInputFocusRef = useRef<{
    selectionStart: number | null;
    selectionEnd: number | null;
  } | null>(null);
  const pendingAiActionRef = useRef<{
    word: string;
    mode: LookupMode;
    placement: 'first' | 'end';
  } | null>(null);

  const aiConfigRef = useRef({
    userApiKey,
    ignoreConfigKey,
    hasConfigKey,
    configKeyChecked,
  });
  aiConfigRef.current = {
    userApiKey,
    ignoreConfigKey,
    hasConfigKey,
    configKeyChecked,
  };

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
    isHistoryOpen,
    isAboutOpen,
    isShortcutsOpen,
    isApiKeyDialogOpen,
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
    isHistoryOpen,
    isAboutOpen,
    isShortcutsOpen,
    isApiKeyDialogOpen,
  };

  // Focus text box on startup & check if optional server config key exists
  useEffect(() => {
    inputRef.current?.focus();
    let cancelled = false;
    fetch('/api/ai/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { hasConfigKey?: boolean } | null) => {
        if (cancelled) return;
        const hasCfg = Boolean(json?.hasConfigKey);
        setHasConfigKey(hasCfg);
        setConfigKeyChecked(true);
      })
      .catch(() => {
        if (!cancelled) setConfigKeyChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-focus and select text box when app regains focus after >= REFOCUS_SELECT_THRESHOLD_MS
  useEffect(() => {
    const markUnfocused = () => {
      if (lastBlurAtRef.current === null) {
        lastBlurAtRef.current = Date.now();
      }
    };

    const handleRegainFocus = () => {
      const blurredAt = lastBlurAtRef.current;
      lastBlurAtRef.current = null;
      if (blurredAt === null) return;
      if (Date.now() - blurredAt < REFOCUS_SELECT_THRESHOLD_MS) return;
      if (
        stateRef.current.isAboutOpen ||
        stateRef.current.isShortcutsOpen ||
        stateRef.current.isApiKeyDialogOpen
      ) {
        return;
      }

      requestAnimationFrame(() => {
        const inputEl = inputRef.current;
        if (!inputEl) return;
        inputEl.focus();
        inputEl.select();
      });
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        markUnfocused();
      } else if (document.hasFocus()) {
        handleRegainFocus();
      }
    };

    window.addEventListener('blur', markUnfocused);
    window.addEventListener('focus', handleRegainFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', markUnfocused);
      window.removeEventListener('focus', handleRegainFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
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
      metaTheme.setAttribute('content', isDark ? '#171411' : '#FCFBF8');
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

  const buildAiHeaders = useCallback((overrideKey?: string): Record<string, string> => {
    const activeUserKey = (overrideKey ?? aiConfigRef.current.userApiKey).trim();
    if (activeUserKey) {
      return { 'x-gemini-api-key': activeUserKey };
    }
    if (aiConfigRef.current.ignoreConfigKey) {
      return { 'x-ignore-server-key': 'true' };
    }
    return {};
  }, []);

  const performLookup = useCallback(async (word: string, targetMode: LookupMode) => {
    const clean = word.trim();
    if (!clean) return;

    activeFetchAbortRef.current?.abort();
    activeAiAbortRef.current?.abort();
    activeMoreAbortRef.current?.abort();
    const controller = new AbortController();
    activeFetchAbortRef.current = controller;

    const cacheKey = clean.toLowerCase();
    const encoded = encodeURIComponent(cacheKey);
    setError(null);

    const consumeNdjsonStream = async <TEvent,>(
      url: string,
      onEvent: (event: TEvent) => void
    ) => {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: buildAiHeaders(),
      });
      if (!res.ok) throw new Error('Request failed');
      if (!res.body) {
        const text = await res.text();
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (trimmed) onEvent(JSON.parse(trimmed) as TEvent);
        }
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (activeFetchAbortRef.current !== controller) {
          await reader.cancel().catch(() => {});
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (line) {
            onEvent(JSON.parse(line) as TEvent);
          }
          newlineIdx = buffer.indexOf('\n');
        }
      }
      const trailing = buffer.trim();
      if (trailing && activeFetchAbortRef.current === controller) {
        onEvent(JSON.parse(trailing) as TEvent);
      }
    };

    if (targetMode === 'definitions') {
      const cached = definitionsCacheRef.current.get(cacheKey);
      if (cached) {
        setDefinitionsData(cached);
        setIsLoading(false);
        return;
      }

      let currentDef: DefinitionsResponse = {
        query: clean,
        sources: [
          {
            id: 'merriam_webster',
            name: 'Merriam-Webster',
            url: `https://www.merriam-webster.com/dictionary/${encoded}`,
            entries: [],
            isLoading: true,
          },
          {
            id: 'dictionary_com',
            name: 'Dictionary.com',
            url: `https://www.dictionary.com/browse/${encoded}`,
            entries: [],
            isLoading: true,
          },
        ],
        suggestions: [],
      };
      setDefinitionsData(currentDef);
      setIsLoading(true);

      let needsAiKeyOnStream = false;

      try {
        await consumeNdjsonStream<DefinitionsStreamEvent>(
          `/api/definitions/stream?q=${encodeURIComponent(clean)}`,
          (ev) => {
            if (activeFetchAbortRef.current !== controller) return;
            if (ev.type === 'snapshot') {
              currentDef = ev.data;
              setDefinitionsData(currentDef);
            } else if (ev.type === 'pending') {
              const placeholder = {
                id: ev.id,
                name: ev.name,
                url: ev.url,
                entries: [],
                isLoading: true,
                ...(ev.prompt ? { prompt: ev.prompt } : {}),
              };
              const without = currentDef.sources.filter((s) => s.id !== ev.id);
              currentDef = {
                ...currentDef,
                sources: ev.placement === 'first' ? [placeholder, ...without] : [...without, placeholder],
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'remove_pending') {
              currentDef = {
                ...currentDef,
                sources: currentDef.sources.filter((s) => s.id !== ev.id),
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'source') {
              const updated = { ...ev.source, isLoading: false };
              const exists = currentDef.sources.some((s) => s.id === updated.id);
              let nextSources = currentDef.sources;
              if (exists) {
                nextSources = currentDef.sources.map((s) => (s.id === updated.id ? updated : s));
              } else {
                nextSources =
                  ev.placement === 'first'
                    ? [updated, ...currentDef.sources]
                    : [...currentDef.sources, updated];
              }
              currentDef = {
                ...currentDef,
                phonetic: currentDef.phonetic || ev.phonetic,
                audioUrl: currentDef.audioUrl || ev.audioUrl,
                sources: nextSources,
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'pending_examples') {
              currentDef = {
                ...currentDef,
                isExamplesLoading: true,
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'examples') {
              currentDef = {
                ...currentDef,
                examplesSection: ev.examplesSection,
                isExamplesLoading: false,
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'needs_ai_key') {
              needsAiKeyOnStream = true;
              const apiKeySource: DefinitionsResponse['sources'][number] = {
                id: 'gemini',
                name: 'Google Gemini',
                url: 'https://gemini.google.com/',
                entries: [],
                error: 'A Google Gemini API key is required to load AI results.',
                requiresApiKey: true,
                isLoading: false,
                prompt: `definition of ${clean}`,
              };
              const withoutGemini = currentDef.sources.filter((s) => s.id !== 'gemini');
              currentDef = {
                ...currentDef,
                sources: [apiKeySource, ...withoutGemini],
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'suggestions') {
              currentDef = {
                ...currentDef,
                suggestions: ev.suggestions,
              };
              setDefinitionsData(currentDef);
            } else if (ev.type === 'done') {
              currentDef = {
                ...currentDef,
                isExamplesLoading: false,
                sources: currentDef.sources.map((s) => ({ ...s, isLoading: false })),
              };
              if (!needsAiKeyOnStream) {
                definitionsCacheRef.current.set(cacheKey, currentDef);
              }
              setDefinitionsData(currentDef);
            }
          }
        );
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

      let currentThes: ThesaurusResponse = {
        query: clean,
        sources: [
          {
            id: 'thesaurus_com',
            name: 'Thesaurus.com',
            url: `https://www.thesaurus.com/browse/${encoded}`,
            senses: [],
            isLoading: true,
          },
          {
            id: 'merriam_webster',
            name: 'Merriam-Webster',
            url: `https://www.merriam-webster.com/thesaurus/${encoded}`,
            senses: [],
            isLoading: true,
          },
        ],
        suggestions: [],
      };
      setThesaurusData(currentThes);
      setIsLoading(true);

      let needsAiKeyOnStream = false;

      try {
        await consumeNdjsonStream<ThesaurusStreamEvent>(
          `/api/thesaurus/stream?q=${encodeURIComponent(clean)}&mode=${targetMode}`,
          (ev) => {
            if (activeFetchAbortRef.current !== controller) return;
            if (ev.type === 'snapshot') {
              currentThes = ev.data;
              setThesaurusData(currentThes);
            } else if (ev.type === 'pending') {
              const placeholder = {
                id: ev.id,
                name: ev.name,
                url: ev.url,
                senses: [],
                isLoading: true,
                ...(ev.prompt ? { prompt: ev.prompt } : {}),
              };
              const without = currentThes.sources.filter((s) => s.id !== ev.id);
              currentThes = {
                ...currentThes,
                sources: ev.placement === 'first' ? [placeholder, ...without] : [...without, placeholder],
              };
              setThesaurusData(currentThes);
            } else if (ev.type === 'remove_pending') {
              currentThes = {
                ...currentThes,
                sources: currentThes.sources.filter((s) => s.id !== ev.id),
              };
              setThesaurusData(currentThes);
            } else if (ev.type === 'source') {
              const updated = { ...ev.source, isLoading: false };
              const exists = currentThes.sources.some((s) => s.id === updated.id);
              let nextSources = currentThes.sources;
              if (exists) {
                nextSources = currentThes.sources.map((s) => (s.id === updated.id ? updated : s));
              } else {
                nextSources =
                  ev.placement === 'first'
                    ? [updated, ...currentThes.sources]
                    : [...currentThes.sources, updated];
              }
              currentThes = {
                ...currentThes,
                sources: nextSources,
              };
              setThesaurusData(currentThes);
            } else if (ev.type === 'needs_ai_key') {
              needsAiKeyOnStream = true;
              const apiKeySource: ThesaurusResponse['sources'][number] = {
                id: 'gemini',
                name: 'Google Gemini',
                url: 'https://gemini.google.com/',
                senses: [],
                error: 'A Google Gemini API key is required to load AI results.',
                requiresApiKey: true,
                isLoading: false,
                prompt: `${targetMode} for ${clean}`,
              };
              const withoutGemini = currentThes.sources.filter((s) => s.id !== 'gemini');
              currentThes = {
                ...currentThes,
                sources: [apiKeySource, ...withoutGemini],
              };
              setThesaurusData(currentThes);
            } else if (ev.type === 'suggestions') {
              currentThes = {
                ...currentThes,
                suggestions: ev.suggestions,
              };
              setThesaurusData(currentThes);
            } else if (ev.type === 'done') {
              currentThes = {
                ...currentThes,
                sources: currentThes.sources.map((s) => ({ ...s, isLoading: false })),
              };
              if (!needsAiKeyOnStream) {
                thesaurusCacheRef.current.set(thesCacheKey, currentThes);
              }
              setThesaurusData(currentThes);
            }
          }
        );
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
  }, [buildAiHeaders]);

  const runAiLookup = useCallback(
    async (
      word: string,
      targetMode: LookupMode,
      placement: 'first' | 'end' = 'end',
      overrideUserKey?: string
    ) => {
      const clean = word.trim();
      if (!clean) return;

      const explicitOverride = (overrideUserKey || '').trim();
      if (!explicitOverride && !aiConfigRef.current.userApiKey.trim()) {
        if (!aiConfigRef.current.configKeyChecked) {
          try {
            const statusRes = await fetch('/api/ai/status');
            if (statusRes.ok) {
              const statusJson = (await statusRes.json()) as { hasConfigKey?: boolean };
              const hasCfg = Boolean(statusJson.hasConfigKey);
              aiConfigRef.current = {
                ...aiConfigRef.current,
                hasConfigKey: hasCfg,
                configKeyChecked: true,
              };
              setHasConfigKey(hasCfg);
              setConfigKeyChecked(true);
            }
          } catch {
            // Treat as unavailable if status endpoint fails
          }
        }

        const hasKnownKey =
          Boolean(aiConfigRef.current.userApiKey.trim()) ||
          (aiConfigRef.current.hasConfigKey && !aiConfigRef.current.ignoreConfigKey);
        if (!hasKnownKey) {
          pendingAiActionRef.current = { word: clean, mode: targetMode, placement };
          setIsApiKeyDialogOpen(true);
          return;
        }
      }

      activeAiAbortRef.current?.abort();
      const controller = new AbortController();
      activeAiAbortRef.current = controller;
      const cacheKey = clean.toLowerCase();
      const requestHeaders = buildAiHeaders(overrideUserKey);

      if (targetMode === 'definitions') {
        const defaultPrompt = `definition of ${clean}`;
        let existingKeepLast = placement === 'end';
        let existingExplicit = placement === 'end';
        setDefinitionsData((prev) => {
          if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
          const existingGemini = prev.sources.find((s) => s.id === 'gemini');
          existingKeepLast = existingGemini ? Boolean(existingGemini.keepLast) : placement === 'end';
          existingExplicit = existingGemini
            ? Boolean(existingGemini.explicitlyLoaded)
            : placement === 'end';
          const loadingSource: DefinitionsResponse['sources'][number] = {
            id: 'gemini',
            name: 'Google Gemini',
            url: 'https://gemini.google.com/',
            entries: [],
            isLoading: true,
            keepLast: existingKeepLast,
            explicitlyLoaded: existingExplicit,
            prompt: existingGemini?.prompt || defaultPrompt,
          };
          const nextSources = existingGemini
            ? prev.sources.map((s) => (s.id === 'gemini' ? loadingSource : s))
            : placement === 'first'
              ? [loadingSource, ...prev.sources]
              : [...prev.sources, loadingSource];
          return {
            ...prev,
            sources: nextSources,
          };
        });

        try {
          const res = await fetch(
            `/api/definitions/gemini?q=${encodeURIComponent(clean)}`,
            { signal: controller.signal, headers: requestHeaders }
          );
          const json = (await res.json().catch(() => null)) as {
            source?: DefinitionsResponse['sources'][number] | null;
            error?: string;
            prompt?: string;
            requiresApiKey?: boolean;
          } | null;
          if (res.status === 401 && json?.requiresApiKey) {
            if (activeAiAbortRef.current !== controller) return;
            setDefinitionsData((prev) => {
              if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
              return {
                ...prev,
                sources: prev.sources.filter((s) => s.id !== 'gemini'),
              };
            });
            pendingAiActionRef.current = { word: clean, mode: targetMode, placement };
            setIsApiKeyDialogOpen(true);
            return;
          }
          if (!res.ok) {
            throw new Error(json?.error || `Gemini request failed (HTTP ${res.status}).`);
          }
          if (activeAiAbortRef.current !== controller) return;

          const resolvedPrompt = json?.prompt || json?.source?.prompt || defaultPrompt;
          const errorReason = json?.error || json?.source?.error;
          const finalSource: DefinitionsResponse['sources'][number] = json?.source
            ? {
                ...json.source,
                isLoading: false,
                keepLast: existingKeepLast,
                explicitlyLoaded: existingExplicit,
                prompt: resolvedPrompt,
              }
            : {
                id: 'gemini',
                name: 'Google Gemini',
                url: 'https://gemini.google.com/',
                entries: [],
                error: errorReason || 'Google Gemini returned no definitions.',
                isLoading: false,
                keepLast: existingKeepLast,
                explicitlyLoaded: existingExplicit,
                prompt: resolvedPrompt,
              };

          setDefinitionsData((prev) => {
            if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
            const exists = prev.sources.some((s) => s.id === 'gemini');
            const next: DefinitionsResponse = {
              ...prev,
              sources: exists
                ? prev.sources.map((s) => (s.id === 'gemini' ? finalSource : s))
                : placement === 'first'
                  ? [finalSource, ...prev.sources]
                  : [...prev.sources, finalSource],
            };
            if (!finalSource.error) {
              definitionsCacheRef.current.set(cacheKey, next);
            }
            return next;
          });
        } catch (err) {
          if ((err as Error).name === 'AbortError') return;
          const message =
            err instanceof Error && err.message
              ? err.message
              : 'Could not reach Google Gemini. Please try again.';
          setDefinitionsData((prev) => {
            if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
            const errorSource: DefinitionsResponse['sources'][number] = {
              id: 'gemini',
              name: 'Google Gemini',
              url: 'https://gemini.google.com/',
              entries: [],
              error: message,
              isLoading: false,
              keepLast: existingKeepLast,
              explicitlyLoaded: existingExplicit,
              prompt: defaultPrompt,
            };
            const exists = prev.sources.some((s) => s.id === 'gemini');
            return {
              ...prev,
              sources: exists
                ? prev.sources.map((s) => (s.id === 'gemini' ? errorSource : s))
                : placement === 'first'
                  ? [errorSource, ...prev.sources]
                  : [...prev.sources, errorSource],
            };
          });
        }
      } else {
        const thesCacheKey = `${targetMode}:${cacheKey}`;
        const defaultPrompt = `${targetMode} for ${clean}`;
        let existingKeepLast = placement === 'end';
        let existingExplicit = placement === 'end';
        setThesaurusData((prev) => {
          if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
          const existingGemini = prev.sources.find((s) => s.id === 'gemini');
          existingKeepLast = existingGemini ? Boolean(existingGemini.keepLast) : placement === 'end';
          existingExplicit = existingGemini
            ? Boolean(existingGemini.explicitlyLoaded)
            : placement === 'end';
          const loadingSource: ThesaurusResponse['sources'][number] = {
            id: 'gemini',
            name: 'Google Gemini',
            url: 'https://gemini.google.com/',
            senses: [],
            isLoading: true,
            keepLast: existingKeepLast,
            explicitlyLoaded: existingExplicit,
            prompt: existingGemini?.prompt || defaultPrompt,
          };
          const nextSources = existingGemini
            ? prev.sources.map((s) => (s.id === 'gemini' ? loadingSource : s))
            : placement === 'first'
              ? [loadingSource, ...prev.sources]
              : [...prev.sources, loadingSource];
          return {
            ...prev,
            sources: nextSources,
          };
        });

        try {
          const res = await fetch(
            `/api/thesaurus/gemini?q=${encodeURIComponent(clean)}&mode=${targetMode}`,
            { signal: controller.signal, headers: requestHeaders }
          );
          const json = (await res.json().catch(() => null)) as {
            source?: ThesaurusResponse['sources'][number] | null;
            error?: string;
            prompt?: string;
            requiresApiKey?: boolean;
          } | null;
          if (res.status === 401 && json?.requiresApiKey) {
            if (activeAiAbortRef.current !== controller) return;
            setThesaurusData((prev) => {
              if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
              return {
                ...prev,
                sources: prev.sources.filter((s) => s.id !== 'gemini'),
              };
            });
            pendingAiActionRef.current = { word: clean, mode: targetMode, placement };
            setIsApiKeyDialogOpen(true);
            return;
          }
          if (!res.ok) {
            throw new Error(json?.error || `Gemini request failed (HTTP ${res.status}).`);
          }
          if (activeAiAbortRef.current !== controller) return;

          const resolvedPrompt = json?.prompt || json?.source?.prompt || defaultPrompt;
          const errorReason = json?.error || json?.source?.error;
          const finalSource: ThesaurusResponse['sources'][number] = json?.source
            ? {
                ...json.source,
                isLoading: false,
                keepLast: existingKeepLast,
                explicitlyLoaded: existingExplicit,
                prompt: resolvedPrompt,
              }
            : {
                id: 'gemini',
                name: 'Google Gemini',
                url: 'https://gemini.google.com/',
                senses: [],
                error: errorReason || `Google Gemini returned no ${targetMode}.`,
                isLoading: false,
                keepLast: existingKeepLast,
                explicitlyLoaded: existingExplicit,
                prompt: resolvedPrompt,
              };

          setThesaurusData((prev) => {
            if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
            const exists = prev.sources.some((s) => s.id === 'gemini');
            const next: ThesaurusResponse = {
              ...prev,
              sources: exists
                ? prev.sources.map((s) => (s.id === 'gemini' ? finalSource : s))
                : placement === 'first'
                  ? [finalSource, ...prev.sources]
                  : [...prev.sources, finalSource],
            };
            if (!finalSource.error) {
              thesaurusCacheRef.current.set(thesCacheKey, next);
            }
            return next;
          });
        } catch (err) {
          if ((err as Error).name === 'AbortError') return;
          const message =
            err instanceof Error && err.message
              ? err.message
              : 'Could not reach Google Gemini. Please try again.';
          setThesaurusData((prev) => {
            if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
            const errorSource: ThesaurusResponse['sources'][number] = {
              id: 'gemini',
              name: 'Google Gemini',
              url: 'https://gemini.google.com/',
              senses: [],
              error: message,
              isLoading: false,
              keepLast: existingKeepLast,
              explicitlyLoaded: existingExplicit,
              prompt: defaultPrompt,
            };
            const exists = prev.sources.some((s) => s.id === 'gemini');
            return {
              ...prev,
              sources: exists
                ? prev.sources.map((s) => (s.id === 'gemini' ? errorSource : s))
                : placement === 'first'
                  ? [errorSource, ...prev.sources]
                  : [...prev.sources, errorSource],
            };
          });
        }
      }
    },
    [buildAiHeaders]
  );

  const handleLoadAiResults = useCallback(() => {
    const clean = stateRef.current.displayWord.trim();
    const targetMode = stateRef.current.mode;
    if (!clean) return;
    void runAiLookup(clean, targetMode, 'end');
  }, [runAiLookup]);

  const handleSaveApiKey = useCallback(
    (newKey: string) => {
      const cleaned = newKey.trim();
      if (!cleaned) return;
      try {
        localStorage.setItem(GEMINI_KEY_STORAGE_KEY, cleaned);
      } catch {
        // Ignore storage errors
      }
      aiConfigRef.current = {
        ...aiConfigRef.current,
        userApiKey: cleaned,
        ignoreConfigKey: false,
      };
      setUserApiKey(cleaned);
      setIgnoreConfigKey(false);
      setIsApiKeyDialogOpen(false);
      thesaurusCacheRef.current.clear();
      definitionsCacheRef.current.clear();

      const pending = pendingAiActionRef.current;
      pendingAiActionRef.current = null;
      if (pending) {
        void runAiLookup(pending.word, pending.mode, pending.placement, cleaned);
      }
    },
    [runAiLookup]
  );

  const handleClearApiKey = useCallback(() => {
    activeAiAbortRef.current?.abort();
    pendingAiActionRef.current = null;
    try {
      localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    aiConfigRef.current = {
      ...aiConfigRef.current,
      userApiKey: '',
      ignoreConfigKey: true,
    };
    setUserApiKey('');
    setIgnoreConfigKey(true);
    thesaurusCacheRef.current.clear();
    definitionsCacheRef.current.clear();
    setThesaurusData((prev) =>
      prev && prev.sources.some((s) => s.id === 'gemini' && s.isLoading)
        ? { ...prev, sources: prev.sources.filter((s) => !(s.id === 'gemini' && s.isLoading)) }
        : prev
    );
    setDefinitionsData((prev) =>
      prev && prev.sources.some((s) => s.id === 'gemini' && s.isLoading)
        ? { ...prev, sources: prev.sources.filter((s) => !(s.id === 'gemini' && s.isLoading)) }
        : prev
    );
  }, []);

  const handleOpenApiKeyForCurrent = useCallback(() => {
    const clean = stateRef.current.displayWord.trim();
    const targetMode = stateRef.current.mode;
    if (clean) {
      pendingAiActionRef.current = { word: clean, mode: targetMode, placement: 'end' };
    }
    setIsApiKeyDialogOpen(true);
  }, []);

  const handleLoadMoreSources = useCallback(async () => {
    const clean = stateRef.current.displayWord.trim();
    const targetMode = stateRef.current.mode;
    if (!clean) return;

    activeMoreAbortRef.current?.abort();
    const controller = new AbortController();
    activeMoreAbortRef.current = controller;
    const cacheKey = clean.toLowerCase();
    const encoded = encodeURIComponent(cacheKey);

    if (targetMode === 'definitions') {
      setDefinitionsData((prev) => {
        if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
        if (prev.sources.some((s) => s.id === 'free_dictionary')) return prev;
        const pendingSource: DefinitionsResponse['sources'][number] = {
          id: 'free_dictionary',
          name: 'Wiktionary (Free Dictionary)',
          url: `https://en.wiktionary.org/wiki/${encoded}`,
          entries: [],
          isLoading: true,
          keepLast: true,
          explicitlyLoaded: true,
        };
        return {
          ...prev,
          sources: [...prev.sources, pendingSource],
        };
      });

      try {
        const res = await fetch(
          `/api/definitions/more?q=${encodeURIComponent(clean)}`,
          { signal: controller.signal }
        );
        const json = (await res.json().catch(() => null)) as {
          sources?: DefinitionsResponse['sources'];
          phonetic?: string;
          audioUrl?: string;
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(json?.error || `Request failed (HTTP ${res.status}).`);
        }
        if (activeMoreAbortRef.current !== controller) return;

        const incoming = (json?.sources || []).map((src) => ({
          ...src,
          isLoading: false,
          keepLast: true,
          explicitlyLoaded: true,
        }));

        setDefinitionsData((prev) => {
          if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
          const incomingById = new Map(incoming.map((inc) => [inc.id, inc]));
          const replaced = prev.sources.map((s) => incomingById.get(s.id) || s);
          const appended = incoming.filter((inc) => !prev.sources.some((s) => s.id === inc.id));
          const next: DefinitionsResponse = {
            ...prev,
            phonetic: prev.phonetic || json?.phonetic,
            audioUrl: prev.audioUrl || json?.audioUrl,
            sources: [...replaced, ...appended],
          };
          definitionsCacheRef.current.set(cacheKey, next);
          return next;
        });
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Could not load additional sources.';
        setDefinitionsData((prev) => {
          if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
          return {
            ...prev,
            sources: prev.sources.map((s) =>
              s.id === 'free_dictionary'
                ? { ...s, isLoading: false, explicitlyLoaded: true, error: message }
                : s
            ),
          };
        });
      }
    } else {
      const thesCacheKey = `${targetMode}:${cacheKey}`;
      setThesaurusData((prev) => {
        if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
        if (prev.sources.some((s) => s.id === 'datamuse')) return prev;
        const pendingSource: ThesaurusResponse['sources'][number] = {
          id: 'datamuse',
          name: 'Datamuse (WordNet)',
          url: 'https://www.datamuse.com/',
          senses: [],
          isLoading: true,
          keepLast: true,
          explicitlyLoaded: true,
        };
        return {
          ...prev,
          sources: [...prev.sources, pendingSource],
        };
      });

      try {
        const res = await fetch(
          `/api/thesaurus/more?q=${encodeURIComponent(clean)}`,
          { signal: controller.signal }
        );
        const json = (await res.json().catch(() => null)) as {
          sources?: ThesaurusResponse['sources'];
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(json?.error || `Request failed (HTTP ${res.status}).`);
        }
        if (activeMoreAbortRef.current !== controller) return;

        const incoming = (json?.sources || []).map((src) => ({
          ...src,
          isLoading: false,
          keepLast: true,
          explicitlyLoaded: true,
        }));

        setThesaurusData((prev) => {
          if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
          const incomingById = new Map(incoming.map((inc) => [inc.id, inc]));
          const replaced = prev.sources.map((s) => incomingById.get(s.id) || s);
          const appended = incoming.filter((inc) => !prev.sources.some((s) => s.id === inc.id));
          const next: ThesaurusResponse = {
            ...prev,
            sources: [...replaced, ...appended],
          };
          thesaurusCacheRef.current.set(thesCacheKey, next);
          return next;
        });
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Could not load additional sources.';
        setThesaurusData((prev) => {
          if (!prev || prev.query.toLowerCase() !== cacheKey) return prev;
          return {
            ...prev,
            sources: prev.sources.map((s) =>
              s.id === 'datamuse'
                ? { ...s, isLoading: false, explicitlyLoaded: true, error: message }
                : s
            ),
          };
        });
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
      setIsScreenCleared(false);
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

      setIsScreenCleared(false);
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
    setIsScreenCleared(false);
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

      setIsScreenCleared(false);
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
      setIsScreenCleared(false);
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

      // 1. Esc: Close open dialogs first; if focused in empty text box with recent entries closed,
      // clear results/default screen; otherwise return focus to text box and clear its value.
      if (e.key === 'Escape') {
        e.preventDefault();
        if (stateRef.current.isApiKeyDialogOpen) {
          pendingAiActionRef.current = null;
          setIsApiKeyDialogOpen(false);
          return;
        }
        if (stateRef.current.isAboutOpen) {
          setIsAboutOpen(false);
          return;
        }
        if (stateRef.current.isShortcutsOpen) {
          setIsShortcutsOpen(false);
          return;
        }
        const inputEl = inputRef.current;
        if (
          inputEl &&
          document.activeElement === inputEl &&
          stateRef.current.inputValue.length === 0 &&
          !stateRef.current.isHistoryOpen
        ) {
          activeFetchAbortRef.current?.abort();
          activeAiAbortRef.current?.abort();
          activeMoreAbortRef.current?.abort();
          setIsLoading(false);
          setError(null);
          setDisplayWord('');
          setEnteredWord('');
          setThesaurusData(null);
          setDefinitionsData(null);
          setSuggestions([]);
          setIsSuggestOpen(false);
          setHighlightedSuggestIndex(-1);
          setIsScreenCleared(true);
          inputEl.focus();
          return;
        }
        setInputValue('');
        setSuggestions([]);
        setIsSuggestOpen(false);
        setHighlightedSuggestIndex(-1);
        setIsHistoryOpen(false);
        inputEl?.focus();
        return;
      }

      if (
        stateRef.current.isAboutOpen ||
        stateRef.current.isShortcutsOpen ||
        stateRef.current.isApiKeyDialogOpen
      ) {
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

      // 4. If focus is NOT in the text box and user presses Ctrl+V / Cmd+V,
      // focus and select the text box so the native paste clears it and places cursor at end.
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'v'
      ) {
        const inputEl = inputRef.current;
        if (inputEl && document.activeElement !== inputEl) {
          setIsHistoryOpen(false);
          setIsSuggestOpen(false);
          setHighlightedSuggestIndex(-1);
          inputEl.focus();
          inputEl.select();
        }
        return;
      }

      // Ignore other modified shortcuts (Ctrl+C, Cmd+R, etc.)
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // 5. If focus is NOT in the text box and user types a character (or Backspace),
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

    const handleGlobalPaste = (e: ClipboardEvent) => {
      if (
        stateRef.current.isAboutOpen ||
        stateRef.current.isShortcutsOpen ||
        stateRef.current.isApiKeyDialogOpen
      ) {
        return;
      }
      const inputEl = inputRef.current;
      if (!inputEl || document.activeElement === inputEl) return;

      const raw = e.clipboardData?.getData('text/plain') ?? '';
      const clean = raw.replace(/[\r\n]+/g, ' ').trim();
      e.preventDefault();
      setIsHistoryOpen(false);
      setIsSuggestOpen(false);
      setHighlightedSuggestIndex(-1);
      setInputValue(clean);
      requestAnimationFrame(() => {
        inputEl.focus();
        inputEl.setSelectionRange(clean.length, clean.length);
      });
    };

    const handleGlobalMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) {
        restoreInputFocusRef.current = null;
        return;
      }
      if (
        stateRef.current.isAboutOpen ||
        stateRef.current.isShortcutsOpen ||
        stateRef.current.isApiKeyDialogOpen
      ) {
        restoreInputFocusRef.current = null;
        return;
      }
      const inputEl = inputRef.current;
      if (!inputEl || document.activeElement !== inputEl) {
        restoreInputFocusRef.current = null;
        return;
      }
      const target = e.target as Element | null;
      if (
        target &&
        target.closest(
          'a, button, input, textarea, select, option, label[for], summary, [contenteditable=""], [contenteditable="true"], [tabindex]:not([tabindex="-1"]), [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="link"]'
        )
      ) {
        restoreInputFocusRef.current = null;
        return;
      }
      restoreInputFocusRef.current = {
        selectionStart: inputEl.selectionStart,
        selectionEnd: inputEl.selectionEnd,
      };
    };

    const handleGlobalClick = () => {
      const pending = restoreInputFocusRef.current;
      restoreInputFocusRef.current = null;
      if (!pending) return;
      if (
        stateRef.current.isAboutOpen ||
        stateRef.current.isShortcutsOpen ||
        stateRef.current.isApiKeyDialogOpen
      ) {
        return;
      }
      if (window.getSelection()?.toString()) return;
      const inputEl = inputRef.current;
      if (!inputEl) return;
      if (
        document.activeElement &&
        document.activeElement !== document.body &&
        document.activeElement !== inputEl
      ) {
        return;
      }
      inputEl.focus({ preventScroll: true });
      if (pending.selectionStart !== null && pending.selectionEnd !== null) {
        try {
          inputEl.setSelectionRange(pending.selectionStart, pending.selectionEnd);
        } catch {
          // Ignore selection restoration errors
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
    window.addEventListener('paste', handleGlobalPaste);
    document.addEventListener('mousedown', handleGlobalMouseDown);
    document.addEventListener('click', handleGlobalClick);
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('paste', handleGlobalPaste);
      document.removeEventListener('mousedown', handleGlobalMouseDown);
      document.removeEventListener('click', handleGlobalClick);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [goBack, goForward, submitWord]);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex >= 0 && historyIndex < historyStack.length - 1;

  // Replace default starter examples with most recent terms from history, keeping 4 total
  const uniqueRecent: string[] = [];
  const seenStarterKeys = new Set<string>();
  for (const item of recentHistory) {
    const clean = item.word.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seenStarterKeys.has(lower)) continue;
    seenStarterKeys.add(lower);
    uniqueRecent.push(clean);
    if (uniqueRecent.length >= 4) break;
  }
  const starterExamples: string[] = [...uniqueRecent];
  for (let i = uniqueRecent.length; i < STARTER_WORDS.length && starterExamples.length < 4; i++) {
    const candidate = STARTER_WORDS[i];
    if (!seenStarterKeys.has(candidate.toLowerCase())) {
      seenStarterKeys.add(candidate.toLowerCase());
      starterExamples.push(candidate);
    }
  }
  for (let i = 0; i < STARTER_WORDS.length && starterExamples.length < 4; i++) {
    const candidate = STARTER_WORDS[i];
    if (!seenStarterKeys.has(candidate.toLowerCase())) {
      seenStarterKeys.add(candidate.toLowerCase());
      starterExamples.push(candidate);
    }
  }

  return (
    <div className="min-h-screen bg-[#FCFBF8] dark:bg-[#171411] text-[#26231F] dark:text-[#F1EAE0] flex flex-col">
      <CommandBar
        inputValue={inputValue}
        onInputChange={setInputValue}
        onSubmitWord={(word) => submitWord(word)}
        onClearInput={handleClearInput}
        mode={mode}
        onModeChange={handleModeChange}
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

      <main className="flex-1 w-full max-w-[760px] mx-auto px-3 sm:px-5 pt-2.5 flex flex-col">
        <div className="flex-1">
          {!displayWord && isScreenCleared ? null : !displayWord ? (
            <div className="py-16 sm:py-24 flex flex-col items-center text-center space-y-6">
              <div className="space-y-1.5 max-w-sm">
                <p className="text-[15px] font-medium text-[#26231F] dark:text-[#F1EAE0]">
                  Enter a word or phrase and press Enter
                </p>
                <p className="text-xs text-[#6E655B] dark:text-[#9E9487] leading-relaxed">
                  Search popular thesauruses and dictionaries. Start typing to jump straight to the search box.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-1.5">
                {starterExamples.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => submitWord(word)}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] text-sm font-medium text-[#26231F] dark:text-[#EAE1D5] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer"
                  >
                    {word}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[#6E655B] dark:text-[#9E9487] pt-2">
                <span>
                  <kbd className="font-mono px-1.5 py-0.5 bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded text-[#433D36] dark:text-[#D6CDC0]">
                    Enter
                  </kbd>{' '}
                  Look up
                </span>
                <span>
                  <kbd className="font-mono px-1.5 py-0.5 bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded text-[#433D36] dark:text-[#D6CDC0]">
                    Esc
                  </kbd>{' '}
                  Clear &amp; focus
                </span>
                <span>
                  <kbd className="font-mono px-1.5 py-0.5 bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded text-[#433D36] dark:text-[#D6CDC0]">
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
              canGoBack={canGoBack}
              canGoForward={canGoForward}
              onGoBack={goBack}
              onGoForward={goForward}
              onWordClick={handleResultWordClick}
              onReturnToEntered={handleReturnToEntered}
              onSelectSuggestion={(sug) => submitWord(sug)}
              onLoadMoreSources={handleLoadMoreSources}
              onLoadAiResults={handleLoadAiResults}
              onChangeApiKey={handleOpenApiKeyForCurrent}
            />
          ) : (
            <ThesaurusView
              mode={mode}
              data={thesaurusData}
              displayWord={displayWord}
              enteredWord={enteredWord}
              isLoading={isLoading}
              error={error}
              canGoBack={canGoBack}
              canGoForward={canGoForward}
              onGoBack={goBack}
              onGoForward={goForward}
              onWordClick={handleResultWordClick}
              onReturnToEntered={handleReturnToEntered}
              onSelectSuggestion={(sug) => submitWord(sug)}
              onLoadMoreSources={handleLoadMoreSources}
              onLoadAiResults={handleLoadAiResults}
              onChangeApiKey={handleOpenApiKeyForCurrent}
            />
          )}
        </div>

        {/* Unobtrusive footer after results with icon-only dark mode, shortcuts & About toggles */}
        <footer className="py-4 mt-2 border-t border-[#EAE5DC] dark:border-[#2E2822] flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setIsDark((prev) => !prev)}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-white dark:hover:bg-[#221D18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSuggestOpen(false);
              setIsHistoryOpen(false);
              setIsShortcutsOpen(true);
            }}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-white dark:hover:bg-[#221D18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSuggestOpen(false);
              setIsHistoryOpen(false);
              setIsAboutOpen(true);
            }}
            aria-label="About Wordy"
            title="About"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:bg-white dark:hover:bg-[#221D18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        </footer>
      </main>

      <ShortcutsDialog
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      <AboutDialog
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
        buildTimestamp={__APP_BUILD_TIMESTAMP__}
        hasActiveApiKey={Boolean(userApiKey.trim()) || (hasConfigKey && !ignoreConfigKey)}
        onClearApiKey={handleClearApiKey}
      />

      <ApiKeyDialog
        isOpen={isApiKeyDialogOpen}
        onClose={() => {
          pendingAiActionRef.current = null;
          setIsApiKeyDialogOpen(false);
        }}
        onSaveKey={handleSaveApiKey}
      />
    </div>
  );
}
