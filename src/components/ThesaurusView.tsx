import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, RotateCcw, Sparkles } from 'lucide-react';
import type { ThesaurusResponse, ThesaurusSense, ThesaurusSourceResult, WordToken } from '../types';

interface ThesaurusViewProps {
  mode: 'synonyms' | 'antonyms';
  data: ThesaurusResponse | null;
  displayWord: string;
  enteredWord: string;
  isLoading: boolean;
  error: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onWordClick: (word: string) => void;
  onReturnToEntered: () => void;
  onSelectSuggestion: (word: string) => void;
  onLoadMoreSources?: () => void;
  onLoadAiResults?: () => void;
  onChangeApiKey?: () => void;
}

function getTokensForMode(sense: ThesaurusSense, mode: 'synonyms' | 'antonyms'): WordToken[] {
  return mode === 'synonyms' ? sense.synonyms : sense.antonyms;
}

function countSourceWords(source: ThesaurusSourceResult, mode: 'synonyms' | 'antonyms'): number {
  const unique = new Set<string>();
  for (const sense of source.senses) {
    for (const token of getTokensForMode(sense, mode)) {
      unique.add(token.word.toLowerCase());
    }
  }
  return unique.size;
}

function groupByStrength(tokens: WordToken[]): Array<{ label: string; strength: string; items: WordToken[] }> {
  const strongest = tokens.filter((t) => t.strength === 'strongest');
  const strong = tokens.filter((t) => !t.strength || t.strength === 'strong');
  const weak = tokens.filter((t) => t.strength === 'weak');

  const nonEmptyTiers = [
    strongest.length > 0 ? { label: 'Strongest', strength: 'strongest', items: strongest } : null,
    strong.length > 0 ? { label: 'Strong', strength: 'strong', items: strong } : null,
    weak.length > 0 ? { label: 'Related', strength: 'weak', items: weak } : null,
  ].filter((x): x is { label: string; strength: string; items: WordToken[] } => x !== null);

  return nonEmptyTiers;
}

function tokenButtonClass(strength?: string): string {
  if (strength === 'strongest') {
    return 'bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] text-[#26231F] dark:text-[#F1EAE0] font-semibold shadow-[0_1px_1px_rgba(38,35,31,0.03)] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A]';
  }
  if (strength === 'weak') {
    return 'bg-transparent border border-[#EAE5DC] dark:border-[#2E2822] text-[#26231F] dark:text-[#F1EAE0] font-normal hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A]';
  }
  return 'bg-[#F2EFE9]/90 dark:bg-[#2A241E] border border-transparent text-[#26231F] dark:text-[#F1EAE0] font-medium hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A]';
}

function normalizeClickedMeaningTerm(raw: string, stripAsInInfinitive: boolean): string {
  let cleaned = raw.trim();
  if (stripAsInInfinitive) {
    cleaned = cleaned.replace(/^to\s+/i, '');
  }
  return cleaned
    .replace(/\(([^)]+)\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderClickableCommaTerms(
  termsText: string,
  stripAsInInfinitive: boolean,
  onWordClick: (word: string) => void
): React.ReactNode {
  const parts = termsText.split(/(\s*[,;]\s*)/);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^\s*[,;]\s*$/.test(part)) {
      return (
        <span key={idx} className="text-[14px] leading-snug text-[#26231F] dark:text-[#F1EAE0]">
          {part}
        </span>
      );
    }
    const lookupWord = normalizeClickedMeaningTerm(part, stripAsInInfinitive);
    if (!lookupWord) {
      return (
        <span key={idx} className="text-[14px] leading-snug text-[#26231F] dark:text-[#F1EAE0]">
          {part}
        </span>
      );
    }
    return (
      <button
        key={idx}
        type="button"
        onClick={() => onWordClick(lookupWord)}
        className="inline p-0 m-0 bg-transparent border-0 text-left text-[14px] leading-snug font-normal text-[#26231F] dark:text-[#F1EAE0] hover:text-[#783B25] dark:hover:text-[#E3A48A] active:text-[#5B2A1A] dark:active:text-[#F1EAE0] cursor-pointer transition-colors focus-visible:outline-none focus-visible:underline"
      >
        {part}
      </button>
    );
  });
}

function renderSenseMeaning(
  meaning: string,
  sourceId: string,
  onWordClick: (word: string) => void
): React.ReactNode {
  if (sourceId === 'thesaurus_com') {
    return renderClickableCommaTerms(meaning, false, onWordClick);
  }

  if (sourceId === 'merriam_webster') {
    const asInMatch = meaning.match(/^(as in\s+)([^—]+)(.*)$/i);
    if (asInMatch) {
      const [, prefix, termsPart, rest] = asInMatch;
      return (
        <>
          <span className="text-[14px] leading-snug text-[#26231F] dark:text-[#F1EAE0]">{prefix}</span>
          {renderClickableCommaTerms(termsPart, true, onWordClick)}
          {rest && (
            <span className="text-[14px] leading-snug text-[#26231F] dark:text-[#F1EAE0]">{rest}</span>
          )}
        </>
      );
    }
  }

  return <span className="text-[14px] leading-snug text-[#26231F] dark:text-[#F1EAE0]">{meaning}</span>;
}

export const ThesaurusView: React.FC<ThesaurusViewProps> = ({
  mode,
  data,
  displayWord,
  enteredWord,
  isLoading,
  error,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onWordClick,
  onReturnToEntered,
  onSelectSuggestion,
  onLoadMoreSources,
  onLoadAiResults,
  onChangeApiKey,
}) => {
  const [copiedWord, setCopiedWord] = useState<string | null>(null);

  const handleCopy = async (word: string) => {
    try {
      await navigator.clipboard.writeText(word);
      setCopiedWord(word);
      setTimeout(() => setCopiedWord((curr) => (curr === word ? null : curr)), 1500);
    } catch {
      // Clipboard might be restricted in some environments
    }
  };

  if (error) {
    return (
      <div className="py-10 text-center space-y-2">
        <p className="text-sm font-medium text-[#B43C2E] dark:text-[#E57B6E]">{error}</p>
        <p className="text-xs text-[#6E655B] dark:text-[#9E9487]">
          Press Enter to try looking up the word again.
        </p>
      </div>
    );
  }

  if (!data) {
    if (!isLoading) return null;
    return (
      <div className="space-y-5 animate-pulse pt-1" aria-busy="true" aria-label="Loading results">
        <div className="flex items-baseline justify-between">
          <div className="h-8 w-44 bg-[#F2EFE9] dark:bg-[#2A241E] rounded-lg" />
          <div className="h-5 w-24 bg-[#F2EFE9] dark:bg-[#2A241E] rounded-md" />
        </div>
      </div>
    );
  }

  const isDrilledDown =
    enteredWord.trim().length > 0 &&
    displayWord.toLowerCase() !== enteredWord.trim().toLowerCase();

  const hasPendingSources = isLoading || data.sources.some((src) => src.isLoading);
  const hasPendingInitialSources =
    isLoading || data.sources.some((src) => src.isLoading && !src.explicitlyLoaded);

  const totalMatchesAcrossAll = data.sources.reduce(
    (sum, src) => sum + countSourceWords(src, mode),
    0
  );

  const sortedSources = [...data.sources].sort((a, b) => {
    const aOrder =
      a.keepLast || a.explicitlyLoaded
        ? 2
        : a.requiresApiKey
          ? 0
          : !a.isLoading && countSourceWords(a, mode) === 0
            ? 1
            : 0;
    const bOrder =
      b.keepLast || b.explicitlyLoaded
        ? 2
        : b.requiresApiKey
          ? 0
          : !b.isLoading && countSourceWords(b, mode) === 0
            ? 1
            : 0;
    return aOrder - bOrder;
  });

  const hasDatamuseSource = data.sources.some((s) => s.id === 'datamuse');
  const showMoreButton =
    !hasPendingInitialSources &&
    totalMatchesAcrossAll > 0 &&
    !hasDatamuseSource &&
    Boolean(onLoadMoreSources);

  const hasGeminiSource = data.sources.some((s) => s.id === 'gemini');
  const showAiResultsButton =
    !hasPendingInitialSources &&
    !hasGeminiSource &&
    Boolean(onLoadAiResults);

  const similarTerms: string[] = [];
  const seenSimilar = new Set<string>([displayWord.trim().toLowerCase()]);
  for (const source of sortedSources) {
    if (source.isLoading || countSourceWords(source, mode) === 0) continue;
    const resolved = source.resolvedWord?.trim();
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (seenSimilar.has(key)) continue;
    seenSimilar.add(key);
    similarTerms.push(resolved);
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Results Navigation + Active Headword Header */}
      <div>
        <div className="flex items-center gap-1.5 flex-wrap -ml-1">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onGoBack}
              disabled={!canGoBack}
              title="Back (Alt+Left)"
              aria-label="Go back"
              className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-transparent text-[#433D36] dark:text-[#D6CDC0] hover:bg-white dark:hover:bg-[#2A241E] hover:border-[#EAE5DC] dark:hover:border-[#3D352B] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onGoForward}
              disabled={!canGoForward}
              title="Forward (Alt+Right)"
              aria-label="Go forward"
              className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-transparent text-[#433D36] dark:text-[#D6CDC0] hover:bg-white dark:hover:bg-[#2A241E] hover:border-[#EAE5DC] dark:hover:border-[#3D352B] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {isDrilledDown && (
            <button
              type="button"
              onClick={onReturnToEntered}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-[#783B25] dark:text-[#E3A48A] bg-[#F6ECE7] dark:bg-[#2E241F] hover:bg-[#EFE0D8] dark:hover:bg-[#3A2D26] transition-colors whitespace-nowrap"
              title={`Return to "${enteredWord}"`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>{enteredWord}</span>
            </button>
          )}
        </div>

        <div
          className={`flex flex-wrap items-baseline justify-between gap-3 ${
            isDrilledDown ? 'mt-[1px]' : '-mt-[3px]'
          }`}
        >
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="font-serif text-3xl sm:text-[34px] font-semibold tracking-tight text-[#26231F] dark:text-[#F1EAE0] leading-tight break-words">
              {displayWord}
            </h1>
            <span className="text-xs font-medium text-[#8C4A32] dark:text-[#D68D70] whitespace-nowrap">
              {mode === 'synonyms' ? 'Synonyms' : 'Antonyms'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleCopy(displayWord)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#5C5349] dark:text-[#D6CDC0] bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] hover:text-[#26231F] dark:hover:text-[#F1EAE0] hover:border-[#DDD6CA] dark:hover:border-[#42392F] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
              aria-label={copiedWord === displayWord ? 'Copied' : 'Copy word'}
              title={copiedWord === displayWord ? 'Copied' : 'Copy word'}
            >
              {copiedWord === displayWord ? (
                <Check className="w-3.5 h-3.5 text-[#3F624D] dark:text-[#7FB092]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {similarTerms.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs font-medium text-[#6E655B] dark:text-[#9E9487]">
              Try:
            </span>
            {similarTerms.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onWordClick(term)}
                className={`px-2 py-0.5 rounded-lg text-[13px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] ${tokenButtonClass(
                  'strong'
                )}`}
              >
                {term}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Empty / Suggestions State */}
      {!hasPendingSources && totalMatchesAcrossAll === 0 && (
        <div className="bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#26231F] dark:text-[#F1EAE0]">
              No {mode} found for &ldquo;{displayWord}&rdquo;.
            </p>
            <p className="text-xs text-[#6E655B] dark:text-[#9E9487]">
              Try checking the spelling, switching to Definitions mode, or entering a single root word.
            </p>
          </div>
          {data.suggestions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#F4F1EC] dark:border-[#2E2822]">
              <p className="text-xs font-medium text-[#6E655B] dark:text-[#9E9487]">Did you mean:</p>
              <div className="flex flex-wrap gap-1.5">
                {data.suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => onSelectSuggestion(sug)}
                    className="px-2.5 py-1 rounded-lg text-sm font-medium bg-[#F2EFE9] dark:bg-[#2A241E] text-[#26231F] dark:text-[#F1EAE0] hover:bg-[#F6ECE7] dark:hover:bg-[#3A2D26] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Separated Source Sections */}
      {sortedSources.map((source) => {
        const sensesWithTokens = source.senses.filter(
          (sense) => getTokensForMode(sense, mode).length > 0
        );
        const uniqueCount = countSourceWords(source, mode);

        // Skip Datamuse fallback only if auto-queried and it returned 0 matches
        if (
          source.id === 'datamuse' &&
          !source.isLoading &&
          !source.explicitlyLoaded &&
          uniqueCount === 0
        ) {
          return null;
        }

        return (
          <section
            key={source.id}
            id={`source-${source.id}`}
            aria-label={source.name}
            className="pt-4 border-t border-[#EAE5DC] dark:border-[#2E2822] space-y-3.5"
          >
            {/* Clean Source Header */}
            {(() => {
              const resolvedPrompt =
                source.prompt ||
                (source.id === 'gemini' ? `${mode} for ${displayWord}` : undefined);
              const promptTooltip = resolvedPrompt ? `Prompt: ${resolvedPrompt}` : undefined;
              return (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2 flex-wrap min-w-0">
                    <h2 className="text-base font-semibold tracking-tight text-[#783B25] dark:text-[#E3A48A]">
                      {source.name}
                    </h2>
                    {source.isLoading ? (
                      <span
                        title={promptTooltip}
                        className="text-xs text-[#6E655B] dark:text-[#9E9487]"
                      >
                        Loading…
                      </span>
                    ) : (
                      <span
                        title={promptTooltip}
                        className="text-xs text-[#6E655B] dark:text-[#9E9487] font-mono tabular-nums"
                      >
                        {uniqueCount} {mode === 'synonyms' ? 'syn' : 'ant'}
                        {sensesWithTokens.length > 0 &&
                          ` · ${sensesWithTokens.length} ${sensesWithTokens.length === 1 ? 'sense' : 'senses'}`}
                      </span>
                    )}
                    {source.resolvedWord &&
                      source.resolvedWord.toLowerCase() !== displayWord.toLowerCase() && (
                        <span className="text-xs text-[#6E655B] dark:text-[#9E9487]">
                          · matched &ldquo;{source.resolvedWord}&rdquo;
                        </span>
                      )}
                  </div>

              {source.id !== 'gemini' && (
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open on ${source.name}`}
                    className="inline-flex items-center gap-1 text-xs text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
              );
            })()}

            {source.isLoading ? (
              <div className="space-y-2.5 animate-pulse py-0.5" aria-busy="true">
                <div className="h-3.5 w-48 bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-7 w-20 bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#2E2822] rounded-lg"
                    />
                  ))}
                </div>
              </div>
            ) : sensesWithTokens.length === 0 ? (
              source.requiresApiKey ? (
                <div className="flex flex-wrap items-center gap-2.5 py-1">
                  <p className="text-xs text-[#6E655B] dark:text-[#9E9487]">
                    {source.error || 'A Google Gemini API key is required to load AI results.'}
                  </p>
                  {source.id === 'gemini' && onChangeApiKey && (
                    <button
                      type="button"
                      onClick={onChangeApiKey}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] text-[#5C5349] dark:text-[#D6CDC0] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
                    >
                      <span>API Key</span>
                    </button>
                  )}
                </div>
              ) : source.error ? (
                <div className="flex flex-wrap items-center gap-2.5 py-1">
                  <p className="text-xs text-[#B43C2E] dark:text-[#E57B6E]">
                    {source.error}
                  </p>
                  {source.id === 'gemini' && onLoadAiResults && (
                    <button
                      type="button"
                      onClick={onLoadAiResults}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] text-[#26231F] dark:text-[#F1EAE0] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                  {source.id === 'gemini' && onChangeApiKey && (
                    <button
                      type="button"
                      onClick={onChangeApiKey}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] text-[#5C5349] dark:text-[#D6CDC0] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
                    >
                      <span>API Key</span>
                    </button>
                  )}
                </div>
              ) : source.explicitlyLoaded ? (
                <p className="text-xs text-[#6E655B] dark:text-[#9E9487] py-1">
                  No additional {mode} found from this source.
                </p>
              ) : null
            ) : (
              <div className="space-y-6">
                {sensesWithTokens.map((sense, senseIdx) => {
                  const tokens = getTokensForMode(sense, mode);
                  const tiers = groupByStrength(tokens);
                  const showTierLabels =
                    source.id === 'thesaurus_com' && tiers.length > 1;

                  return (
                    <div
                      key={`${source.id}-sense-${senseIdx}`}
                      className="space-y-2"
                    >
                      {/* Clean unboxed sense metadata line */}
                      {(sense.partOfSpeech || sense.meaning) && (
                        <div className="space-y-0.5">
                          <div className="flex items-baseline gap-2 text-xs text-[#5C5349] dark:text-[#9E9487] flex-wrap">
                            {sense.partOfSpeech && (
                              <span className="font-semibold text-[#26231F] dark:text-[#F1EAE0]">
                                {sense.partOfSpeech}
                              </span>
                            )}
                            {sense.partOfSpeech && sense.meaning && (
                              <span aria-hidden="true" className="text-[#9B9082] dark:text-[#5C5349]">
                                ·
                              </span>
                            )}
                            {sense.meaning && (
                              <span className="text-[14px] leading-snug">
                                {renderSenseMeaning(sense.meaning, source.id, onWordClick)}
                              </span>
                            )}
                          </div>
                          {sense.example && (
                            <p className="text-xs text-[#6E655B] dark:text-[#9E9487] italic">
                              &ldquo;{sense.example}&rdquo;
                            </p>
                          )}
                        </div>
                      )}

                      {/* Clickable Word Grid */}
                      {showTierLabels ? (
                        <div className="space-y-2">
                          {tiers.map((tier) => (
                            <div
                              key={tier.strength}
                              className="flex items-start gap-2.5"
                            >
                              <span className="w-16 shrink-0 pt-1.5 text-[11px] font-medium text-[#6E655B] dark:text-[#9E9487]">
                                {tier.label}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {tier.items.map((token) => (
                                  <button
                                    key={`${tier.strength}-${token.word}`}
                                    type="button"
                                    onClick={() => onWordClick(token.word)}
                                    className={`px-2.5 py-1 rounded-lg text-[14px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] ${tokenButtonClass(
                                      token.strength
                                    )}`}
                                  >
                                    {token.word}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {tokens.map((token) => (
                            <button
                              key={token.word}
                              type="button"
                              onClick={() => onWordClick(token.word)}
                              className={`px-2.5 py-1 rounded-lg text-[14px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70] ${tokenButtonClass(
                                token.strength
                              )}`}
                            >
                              {token.word}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      {(showMoreButton || showAiResultsButton) && (
        <div className="pt-4 border-t border-[#EAE5DC] dark:border-[#2E2822] flex flex-wrap items-center gap-2">
          {showMoreButton && (
            <button
              type="button"
              onClick={onLoadMoreSources}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] text-[#5C5349] dark:text-[#D6CDC0] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
            >
              <span>More</span>
            </button>
          )}
          {showAiResultsButton && (
            <button
              type="button"
              onClick={onLoadAiResults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#221D18] border border-[#DDD6CA] dark:border-[#3D352B] text-[#5C5349] dark:text-[#D6CDC0] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
