import React, { useState } from 'react';
import { Check, Copy, ExternalLink, RotateCcw } from 'lucide-react';
import type { ThesaurusResponse, ThesaurusSense, ThesaurusSourceResult, WordToken } from '../types';

interface ThesaurusViewProps {
  mode: 'synonyms' | 'antonyms';
  data: ThesaurusResponse | null;
  displayWord: string;
  enteredWord: string;
  isLoading: boolean;
  error: string | null;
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
    return 'bg-white border border-[#CBD5E1] text-[#0F172A] font-semibold shadow-[0_1px_1px_rgba(15,23,42,0.03)] hover:bg-[#EEF2FF] hover:border-[#A5B4FC] hover:text-[#3730A3]';
  }
  if (strength === 'weak') {
    return 'bg-transparent border border-[#DCE2EC] text-[#475569] font-normal hover:bg-[#EEF2FF] hover:border-[#A5B4FC] hover:text-[#3730A3]';
  }
  return 'bg-[#E9EEF5]/80 border border-transparent text-[#1E293B] font-medium hover:bg-[#EEF2FF] hover:border-[#A5B4FC] hover:text-[#3730A3]';
}

export const ThesaurusView: React.FC<ThesaurusViewProps> = ({
  mode,
  data,
  displayWord,
  enteredWord,
  isLoading,
  error,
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

  if (isLoading) {
    return (
      <div className="space-y-5 animate-pulse pt-1" aria-busy="true" aria-label="Loading results">
        <div className="flex items-baseline justify-between">
          <div className="h-8 w-44 bg-[#E2E8F0] rounded-lg" />
          <div className="h-5 w-24 bg-[#E2E8F0] rounded-md" />
        </div>
        {[0, 1].map((idx) => (
          <div key={idx} className="pt-4 border-t border-[#DCE2EC] space-y-3">
            <div className="h-5 w-40 bg-[#E2E8F0] rounded" />
            <div className="h-4 w-64 bg-[#E9EEF5] rounded" />
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: 14 }).map((_, i) => (
                <div key={i} className="h-8 w-20 bg-white border border-[#DCE2EC] rounded-lg" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-10 text-center space-y-2">
        <p className="text-sm font-medium text-[#DC2626]">{error}</p>
        <p className="text-xs text-[#64748B]">Press Enter to try looking up the word again.</p>
      </div>
    );
  }

  if (!data) return null;

  const isDrilledDown =
    enteredWord.trim().length > 0 &&
    displayWord.toLowerCase() !== enteredWord.trim().toLowerCase();

  const totalMatchesAcrossAll = data.sources.reduce(
    (sum, src) => sum + countSourceWords(src, mode),
    0
  );

  return (
    <div className="space-y-5 pb-10">
      {/* Active Headword Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 pt-1">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-serif text-3xl sm:text-[34px] font-semibold tracking-tight text-[#0F172A] leading-tight break-words">
            {displayWord}
          </h1>
          <span className="text-xs font-medium text-[#4338CA] whitespace-nowrap">
            {mode === 'synonyms' ? 'Synonyms' : 'Antonyms'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDrilledDown && (
            <button
              type="button"
              onClick={onReturnToEntered}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#3730A3] bg-[#EEF2FF] hover:bg-[#E0E7FF] transition-colors whitespace-nowrap"
              title={`Return to "${enteredWord}"`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Return to {enteredWord}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleCopy(displayWord)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#475569] bg-white border border-[#DCE2EC] hover:text-[#0F172A] hover:border-[#CBD5E1] transition-colors whitespace-nowrap"
            title="Copy word"
          >
            {copiedWord === displayWord ? (
              <>
                <Check className="w-3 h-3 text-[#0D9488]" />
                <span className="text-[#0F766E]">Copied</span>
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

      {/* Empty / Suggestions State */}
      {totalMatchesAcrossAll === 0 && (
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#0F172A]">
              No {mode} found for &ldquo;{displayWord}&rdquo;.
            </p>
            <p className="text-xs text-[#64748B]">
              Try checking the spelling, switching to Definitions mode, or entering a single root word.
            </p>
          </div>
          {data.suggestions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#F1F5F9]">
              <p className="text-xs font-medium text-[#64748B]">Did you mean:</p>
              <div className="flex flex-wrap gap-1.5">
                {data.suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => onSelectSuggestion(sug)}
                    className="px-2.5 py-1 rounded-lg text-sm font-medium bg-[#E9EEF5] text-[#0F172A] hover:bg-[#EEF2FF] hover:text-[#3730A3] transition-colors"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Separated Source Sections: Thesaurus.com is strictly first */}
      {data.sources.map((source) => {
        const sensesWithTokens = source.senses.filter(
          (sense) => getTokensForMode(sense, mode).length > 0
        );
        const uniqueCount = countSourceWords(source, mode);

        // Skip Datamuse fallback if it has 0 matches
        if (source.id === 'datamuse' && uniqueCount === 0) return null;

        const sourceAccentClass =
          source.id === 'thesaurus_com'
            ? 'text-[#0F766E]'
            : source.id === 'merriam_webster'
              ? 'text-[#3730A3]'
              : 'text-[#334155]';

        return (
          <section
            key={source.id}
            id={`source-${source.id}`}
            aria-label={source.name}
            className="pt-4 border-t border-[#DCE2EC] space-y-3.5"
          >
            {/* Clean Source Header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2 flex-wrap min-w-0">
                <h2 className={`text-base font-semibold tracking-tight ${sourceAccentClass}`}>
                  {source.name}
                </h2>
                <span className="text-xs text-[#64748B] font-mono tabular-nums">
                  {uniqueCount} {mode === 'synonyms' ? 'syn' : 'ant'}
                  {sensesWithTokens.length > 0 && ` · ${sensesWithTokens.length} ${sensesWithTokens.length === 1 ? 'sense' : 'senses'}`}
                </span>
                {source.resolvedWord &&
                  source.resolvedWord.toLowerCase() !== displayWord.toLowerCase() && (
                    <span className="text-xs text-[#64748B]">
                      · matched &ldquo;{source.resolvedWord}&rdquo;
                    </span>
                  )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open on ${source.name}`}
                  className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#0F172A] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {sensesWithTokens.length === 0 ? (
              <p className="text-xs text-[#64748B] py-1">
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
                          <div className="flex items-baseline gap-2 text-xs text-[#475569] flex-wrap">
                            {sense.partOfSpeech && (
                              <span className="font-semibold text-[#0F172A]">
                                {sense.partOfSpeech}
                              </span>
                            )}
                            {sense.partOfSpeech && sense.meaning && (
                              <span aria-hidden="true" className="text-[#94A3B8]">
                                ·
                              </span>
                            )}
                            {sense.meaning && (
                              <span className="text-[#334155]">{sense.meaning}</span>
                            )}
                          </div>
                          {sense.example && (
                            <p className="text-xs text-[#64748B] italic">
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
                              <span className="w-16 shrink-0 pt-1.5 text-[11px] font-medium text-[#64748B]">
                                {tier.label}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {tier.items.map((token) => (
                                  <button
                                    key={`${tier.strength}-${token.word}`}
                                    type="button"
                                    onClick={() => onWordClick(token.word)}
                                    className={`px-2.5 py-1 rounded-lg text-[14px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] ${tokenButtonClass(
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
                              className={`px-2.5 py-1 rounded-lg text-[14px] leading-snug transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338CA] ${tokenButtonClass(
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
