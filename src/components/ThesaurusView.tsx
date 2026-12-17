import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, RotateCcw } from 'lucide-react';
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
    return 'bg-white dark:bg-[#161E2E] border border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] font-semibold shadow-[0_1px_1px_rgba(15,23,42,0.03)] hover:bg-[#EEF2FF] dark:hover:bg-[#1E293B] hover:border-[#A5B4FC] dark:hover:border-[#6366F1] hover:text-[#3730A3] dark:hover:text-[#A5B4FC]';
  }
  if (strength === 'weak') {
    return 'bg-transparent border border-[#DCE2EC] dark:border-[#1E293B] text-[#475569] dark:text-[#94A3B8] font-normal hover:bg-[#EEF2FF] dark:hover:bg-[#1E293B] hover:border-[#A5B4FC] dark:hover:border-[#6366F1] hover:text-[#3730A3] dark:hover:text-[#A5B4FC]';
  }
  return 'bg-[#E9EEF5]/80 dark:bg-[#1B2434] border border-transparent text-[#1E293B] dark:text-[#E2E8F0] font-medium hover:bg-[#EEF2FF] dark:hover:bg-[#1E293B] hover:border-[#A5B4FC] dark:hover:border-[#6366F1] hover:text-[#3730A3] dark:hover:text-[#A5B4FC]';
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
        <p className="text-sm font-medium text-[#DC2626] dark:text-[#F87171]">{error}</p>
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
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
          <div className="h-8 w-44 bg-[#E2E8F0] dark:bg-[#1E293B] rounded-lg" />
          <div className="h-5 w-24 bg-[#E2E8F0] dark:bg-[#1E293B] rounded-md" />
        </div>
      </div>
    );
  }

  const isDrilledDown =
    enteredWord.trim().length > 0 &&
    displayWord.toLowerCase() !== enteredWord.trim().toLowerCase();

  const hasPendingSources = isLoading || data.sources.some((src) => src.isLoading);

  const totalMatchesAcrossAll = data.sources.reduce(
    (sum, src) => sum + countSourceWords(src, mode),
    0
  );

  return (
    <div className="space-y-5 pb-6">
      {/* Results Navigation + Active Headword Header */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1 -ml-1.5">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            title="Back (Alt+Left)"
            aria-label="Go back"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-transparent text-[#334155] dark:text-[#CBD5E1] hover:bg-white dark:hover:bg-[#1E293B] hover:border-[#DCE2EC] dark:hover:border-[#334155] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] dark:focus-visible:ring-[#818CF8]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            title="Forward (Alt+Right)"
            aria-label="Go forward"
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-transparent text-[#334155] dark:text-[#CBD5E1] hover:bg-white dark:hover:bg-[#1E293B] hover:border-[#DCE2EC] dark:hover:border-[#334155] disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] dark:focus-visible:ring-[#818CF8]"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="font-serif text-3xl sm:text-[34px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] leading-tight break-words">
              {displayWord}
            </h1>
          <span className="text-xs font-medium text-[#4338CA] dark:text-[#A5B4FC] whitespace-nowrap">
            {mode === 'synonyms' ? 'Synonyms' : 'Antonyms'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDrilledDown && (
            <button
              type="button"
              onClick={onReturnToEntered}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#3730A3] dark:text-[#A5B4FC] bg-[#EEF2FF] dark:bg-[#1E293B] hover:bg-[#E0E7FF] dark:hover:bg-[#293548] transition-colors whitespace-nowrap"
              title={`Return to "${enteredWord}"`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Return to {enteredWord}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleCopy(displayWord)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#475569] dark:text-[#CBD5E1] bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:border-[#CBD5E1] dark:hover:border-[#334155] transition-colors whitespace-nowrap"
            title="Copy word"
          >
            {copiedWord === displayWord ? (
              <>
                <Check className="w-3 h-3 text-[#0D9488] dark:text-[#2DD4BF]" />
                <span className="text-[#0F766E] dark:text-[#2DD4BF]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
        </div>
      </div>

      {/* Empty / Suggestions State */}
      {!hasPendingSources && totalMatchesAcrossAll === 0 && (
        <div className="bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              No {mode} found for &ldquo;{displayWord}&rdquo;.
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Try checking the spelling, switching to Definitions mode, or entering a single root word.
            </p>
          </div>
          {data.suggestions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#F1F5F9] dark:border-[#1E293B]">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">Did you mean:</p>
              <div className="flex flex-wrap gap-1.5">
                {data.suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => onSelectSuggestion(sug)}
                    className="px-2.5 py-1 rounded-lg text-sm font-medium bg-[#E9EEF5] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#EEF2FF] dark:hover:bg-[#293548] hover:text-[#3730A3] dark:hover:text-[#A5B4FC] transition-colors"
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
      {data.sources.map((source) => {
        const sensesWithTokens = source.senses.filter(
          (sense) => getTokensForMode(sense, mode).length > 0
        );
        const uniqueCount = countSourceWords(source, mode);

        // Skip Datamuse fallback if it has 0 matches
        if (source.id === 'datamuse' && uniqueCount === 0) return null;

        const sourceAccentClass =
          source.id === 'thesaurus_com' || source.id === 'merriam_webster'
            ? 'text-[#3730A3] dark:text-[#A5B4FC]'
            : source.id === 'gemini'
              ? 'text-[#3730A3] dark:text-[#A5B4FC]'
              : 'text-[#334155] dark:text-[#CBD5E1]';

        return (
          <section
            key={source.id}
            id={`source-${source.id}`}
            aria-label={source.name}
            className="pt-4 border-t border-[#DCE2EC] dark:border-[#1E293B] space-y-3.5"
          >
            {/* Clean Source Header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2 flex-wrap min-w-0">
                <h2 className={`text-base font-semibold tracking-tight ${sourceAccentClass}`}>
                  {source.name}
                </h2>
                {source.isLoading ? (
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Loading…
                  </span>
                ) : (
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
                    {uniqueCount} {mode === 'synonyms' ? 'syn' : 'ant'}
                    {sensesWithTokens.length > 0 &&
                      ` · ${sensesWithTokens.length} ${sensesWithTokens.length === 1 ? 'sense' : 'senses'}`}
                  </span>
                )}
                {source.resolvedWord &&
                  source.resolvedWord.toLowerCase() !== displayWord.toLowerCase() && (
                    <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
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
                    className="inline-flex items-center gap-1 text-xs text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>

            {source.isLoading ? (
              <div className="space-y-2.5 animate-pulse py-0.5" aria-busy="true">
                <div className="h-3.5 w-48 bg-[#E9EEF5] dark:bg-[#161E2E] rounded" />
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-7 w-20 bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#1E293B] rounded-lg"
                    />
                  ))}
                </div>
              </div>
            ) : sensesWithTokens.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-1">
                {source.error
                  ? source.error
                  : `No ${mode} listed on ${source.name} for "${displayWord}".`}
              </p>
            ) : (
              <div className="space-y-4">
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
                          <div className="flex items-baseline gap-2 text-xs text-[#475569] dark:text-[#94A3B8] flex-wrap">
                            {sense.partOfSpeech && (
                              <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                                {sense.partOfSpeech}
                              </span>
                            )}
                            {sense.partOfSpeech && sense.meaning && (
                              <span aria-hidden="true" className="text-[#94A3B8] dark:text-[#475569]">
                                ·
                              </span>
                            )}
                            {sense.meaning && (
                              <span className="text-[#334155] dark:text-[#CBD5E1]">{sense.meaning}</span>
                            )}
                          </div>
                          {sense.example && (
                            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] italic">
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
                              <span className="w-16 shrink-0 pt-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                                {tier.label}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {tier.items.map((token) => (
                                  <button
                                    key={`${tier.strength}-${token.word}`}
                                    type="button"
                                    onClick={() => onWordClick(token.word)}
                                    className={`px-2.5 py-1 rounded-lg text-[14px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] dark:focus-visible:ring-[#818CF8] ${tokenButtonClass(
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
                              className={`px-2.5 py-1 rounded-lg text-[14px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] dark:focus-visible:ring-[#818CF8] ${tokenButtonClass(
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
    </div>
  );
};
