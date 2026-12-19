import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import type { DefinitionsResponse } from '../types';

interface DefinitionsViewProps {
  data: DefinitionsResponse | null;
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

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTermPattern(term: string): string {
  const escaped = escapeRegExp(term);
  if (!/^[a-z]+$/i.test(term)) {
    return `${escaped}(?:['’]s|s)?`;
  }

  const lower = term.toLowerCase();
  if (lower.length < 3) {
    return `${escaped}(?:['’]s)?`;
  }
  if (lower.length === 3) {
    return `${escaped}(?:['’]s|s|es)?`;
  }

  const variants = [`${escaped}(?:['’]s|s|es|ed|ing|er|est)?`];

  // Silent-e drop: e.g. make -> making, create -> created/creating, wide -> wider/widest
  if (lower.endsWith('e') && !/(?:ee|oe|ye)$/.test(lower)) {
    const stem = escapeRegExp(term.slice(0, -1));
    variants.push(`${stem}(?:es|ed|ing|er|est)`);
  }

  // Consonant + y -> ies / ied / ier / iest: e.g. try -> tried, happy -> happier
  if (/[^aeiou]y$/.test(lower)) {
    const stem = escapeRegExp(term.slice(0, -1));
    variants.push(`${stem}(?:ies|ied|ier|iest)`);
  }

  // Final CVC doubling: e.g. stop -> stopped/stopping, big -> bigger/biggest
  if (/[^aeiou][aeiou][bcdfghjklmnpqrstvz]$/.test(lower)) {
    const doubled = escapeRegExp(term.slice(-1));
    variants.push(`${escaped}${doubled}(?:ed|ing|er|est)`);
  }

  return variants.length === 1 ? variants[0] : `(?:${variants.join('|')})`;
}

function renderBoldTerm(text: string, terms: string[]): React.ReactNode {
  const uniqueTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter(Boolean))
  ).sort((a, b) => b.length - a.length);

  if (uniqueTerms.length === 0) return text;

  const patterns = uniqueTerms.map(buildTermPattern);
  const regex = new RegExp(`(\\b(?:${patterns.join('|')})\\b)`, 'gi');
  const parts = text.split(regex);
  if (parts.length === 1) return text;

  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <strong key={idx} className="font-bold text-[#1A1714] dark:text-white">
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const DefinitionsView: React.FC<DefinitionsViewProps> = ({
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [copiedWord, setCopiedWord] = useState<string | null>(null);

  const handleCopy = async (word: string) => {
    try {
      await navigator.clipboard.writeText(word);
      setCopiedWord(word);
      setTimeout(() => setCopiedWord((curr) => (curr === word ? null : curr)), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handlePlayAudio = (url: string) => {
    if (!audioRef.current) {
      audioRef.current = new Audio(url);
    } else {
      audioRef.current.src = url;
    }
    audioRef.current.play().catch(() => {});
  };

  if (error) {
    return (
      <div className="py-10 text-center space-y-1.5">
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
      <div className="space-y-4 animate-pulse pt-1" aria-busy="true" aria-label="Loading definitions">
        <div className="h-7 w-40 bg-[#F2EFE9] dark:bg-[#2A241E] rounded-lg" />
      </div>
    );
  }

  const isDrilledDown =
    enteredWord.trim().length > 0 &&
    displayWord.toLowerCase() !== enteredWord.trim().toLowerCase();

  const hasPendingSources = isLoading || data.sources.some((s) => s.isLoading);
  const hasPendingInitialSources =
    isLoading || data.sources.some((s) => s.isLoading && !s.explicitlyLoaded);
  const hasAnyEntries = data.sources.some((s) => s.entries.length > 0);

  const sortedSources = [...data.sources].sort((a, b) => {
    const aOrder =
      a.keepLast || a.explicitlyLoaded
        ? 2
        : a.requiresApiKey
          ? 0
          : !a.isLoading && a.entries.length === 0
            ? 1
            : 0;
    const bOrder =
      b.keepLast || b.explicitlyLoaded
        ? 2
        : b.requiresApiKey
          ? 0
          : !b.isLoading && b.entries.length === 0
            ? 1
            : 0;
    return aOrder - bOrder;
  });

  const hasFreeDictSource = data.sources.some((s) => s.id === 'free_dictionary');
  const showMoreButton =
    !hasPendingInitialSources &&
    hasAnyEntries &&
    !hasFreeDictSource &&
    Boolean(onLoadMoreSources);

  const hasGeminiSource = data.sources.some((s) => s.id === 'gemini');
  const showAiResultsButton =
    !hasPendingInitialSources &&
    !hasGeminiSource &&
    Boolean(onLoadAiResults);

  const allWordForms = Array.from(
    new Set(data.sources.flatMap((s) => s.wordForms || []))
  );

  const similarTerms: string[] = [];
  const seenSimilar = new Set<string>([displayWord.trim().toLowerCase()]);
  for (const source of sortedSources) {
    if (source.isLoading || source.entries.length === 0) continue;
    const resolved = source.resolvedWord?.trim();
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (seenSimilar.has(key)) continue;
    seenSimilar.add(key);
    similarTerms.push(resolved);
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Results Navigation + Headword + Phonetic + Audio */}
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
          className={`flex flex-wrap items-baseline justify-between gap-2.5 ${
            isDrilledDown ? 'mt-[1px]' : '-mt-[3px]'
          }`}
        >
          <div className="flex items-baseline gap-2.5 flex-wrap min-w-0">
            <h1 className="font-serif text-3xl sm:text-[32px] font-semibold tracking-tight text-[#26231F] dark:text-[#F1EAE0] leading-tight break-words">
              {displayWord}
            </h1>
            {data.phonetic && (
              <span className="font-mono text-xs text-[#5C5349] dark:text-[#9E9487]">
                /{data.phonetic.replace(/^\/|\/$/g, '')}/
              </span>
            )}
            {data.audioUrl && (
              <button
                type="button"
                onClick={() => handlePlayAudio(data.audioUrl!)}
                title="Listen to pronunciation"
                aria-label="Listen to pronunciation"
                className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[#5C5349] dark:text-[#9E9487] hover:text-[#783B25] dark:hover:text-[#E3A48A] hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] transition-colors self-center"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            )}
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
                className="px-2 py-0.5 rounded-lg text-[13px] leading-snug bg-[#F2EFE9]/90 dark:bg-[#2A241E] border border-transparent text-[#26231F] dark:text-[#EAE1D5] font-medium hover:bg-[#F6ECE7] dark:hover:bg-[#2E241F] hover:border-[#E0C5B9] dark:hover:border-[#8C4A32] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8C4A32] dark:focus-visible:ring-[#D68D70]"
              >
                {term}
              </button>
            ))}
          </div>
        )}
      </div>

      {!hasPendingSources && !hasAnyEntries && (
        <div className="bg-white dark:bg-[#221D18] border border-[#EAE5DC] dark:border-[#332C24] rounded-xl p-5 space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#26231F] dark:text-[#F1EAE0]">
              No dictionary definitions found for &ldquo;{displayWord}&rdquo;.
            </p>
            <p className="text-xs text-[#6E655B] dark:text-[#9E9487]">
              Try checking the spelling or searching for a root word.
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
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#F2EFE9] dark:bg-[#2A241E] text-[#26231F] dark:text-[#F1EAE0] hover:bg-[#F6ECE7] dark:hover:bg-[#3A2D26] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {sortedSources.map((source) => {
        if (
          source.id === 'free_dictionary' &&
          !source.isLoading &&
          !source.explicitlyLoaded &&
          source.entries.length === 0
        ) {
          return null;
        }

        return (
          <section
            key={source.id}
            aria-label={source.name}
            className="pt-3.5 border-t border-[#EAE5DC] dark:border-[#2E2822] space-y-2.5"
          >
            {(() => {
              const resolvedPrompt =
                source.prompt ||
                (source.id === 'gemini' ? `definition of ${displayWord}` : undefined);
              const promptTooltip = resolvedPrompt ? `Prompt: ${resolvedPrompt}` : undefined;
              return (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <h2 className="text-[15px] font-semibold tracking-tight text-[#783B25] dark:text-[#E3A48A]">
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
                        className="text-xs font-mono text-[#6E655B] dark:text-[#9E9487] tabular-nums"
                      >
                        {source.entries.length} {source.entries.length === 1 ? 'entry' : 'entries'}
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
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Open on ${source.name}`}
                      className="inline-flex items-center gap-1 text-xs text-[#6E655B] dark:text-[#9E9487] hover:text-[#26231F] dark:hover:text-[#F1EAE0] transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              );
            })()}

            {source.isLoading ? (
              <div className="space-y-1.5 animate-pulse py-0.5" aria-busy="true">
                <div className="h-3.5 w-full bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
                <div className="h-3.5 w-5/6 bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
                <div className="h-3.5 w-2/3 bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
              </div>
            ) : source.entries.length === 0 ? (
              source.requiresApiKey ? (
                <div className="flex flex-wrap items-center gap-2.5 py-0.5">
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
                <div className="flex flex-wrap items-center gap-2.5 py-0.5">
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
                <p className="text-xs text-[#6E655B] dark:text-[#9E9487] py-0.5">
                  No additional definitions found from this source.
                </p>
              ) : null
            ) : (
              <div className="space-y-3">
                {source.entries.map((entry, eIdx) => (
                  <div key={`${source.id}-entry-${eIdx}`} className="space-y-1.5">
                    <div className="flex items-baseline gap-2 text-xs">
                      <span className="font-semibold text-[#26231F] dark:text-[#F1EAE0]">
                        {entry.partOfSpeech}
                      </span>
                      {entry.phonetic && (
                        <>
                          <span aria-hidden="true" className="text-[#9B9082] dark:text-[#5C5349]">
                            ·
                          </span>
                          <span className="font-mono text-[#6E655B] dark:text-[#9E9487]">
                            {entry.phonetic}
                          </span>
                        </>
                      )}
                    </div>

                    <ol className="space-y-1">
                      {entry.senses.map((sense, sIdx) => (
                        <li
                          key={`${source.id}-sense-${eIdx}-${sIdx}`}
                          className="flex items-baseline gap-2 text-[13.5px] leading-snug text-[#26231F] dark:text-[#EAE1D5]"
                        >
                          <span className="font-mono text-[11px] text-[#6E655B] dark:text-[#9E9487] tabular-nums w-5 shrink-0">
                            {sense.number || sIdx + 1}.
                          </span>
                          <div className="space-y-0.5 min-w-0">
                            <p>{sense.definition}</p>
                            {sense.examples.length > 0 && (
                              <div className="space-y-1.5 pt-1">
                                {sense.examples.map((ex, exIdx) => (
                                  <p
                                    key={exIdx}
                                    className="bg-white dark:bg-[#221D18] border border-dashed border-[#DDD6CA] dark:border-[#3D352B] rounded-lg px-2.5 py-1.5 text-[13.5px] leading-snug text-black dark:text-[#F1EAE0]"
                                  >
                                    &ldquo;
                                    {renderBoldTerm(
                                      ex,
                                      [
                                        displayWord,
                                        ...(source.resolvedWord ? [source.resolvedWord] : []),
                                        ...allWordForms,
                                      ]
                                    )}
                                    &rdquo;
                                  </p>
                                ))}
                              </div>
                            )}
                            {sense.synonyms && sense.synonyms.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="text-[11px] text-[#6E655B] dark:text-[#9E9487] mr-0.5">
                                  Synonyms:
                                </span>
                                {sense.synonyms.map((syn) => (
                                  <button
                                    key={syn}
                                    type="button"
                                    onClick={() => onWordClick(syn)}
                                    className="px-1.5 py-0.5 rounded bg-[#F2EFE9] dark:bg-[#2A241E] text-[11.5px] font-medium text-[#26231F] dark:text-[#EAE1D5] hover:bg-[#F6ECE7] dark:hover:bg-[#3A2D26] hover:text-[#783B25] dark:hover:text-[#E3A48A] transition-colors cursor-pointer"
                                  >
                                    {syn}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}

                {/* Source-level sentence examples (e.g. Merriam-Webster & Dictionary.com sentence examples) */}
                {source.extraExamples && source.extraExamples.length > 0 && (
                  <div className="pt-1.5 space-y-1">
                    <p className="text-[11px] font-semibold text-[#6E655B] dark:text-[#9E9487]">
                      Examples
                    </p>
                    <ul className="space-y-1.5">
                      {source.extraExamples.map((ex, idx) => (
                        <li
                          key={idx}
                          className="bg-white dark:bg-[#221D18] border border-dashed border-[#DDD6CA] dark:border-[#3D352B] rounded-lg px-3 py-1.5 text-[13.5px] leading-snug text-black dark:text-[#F1EAE0]"
                        >
                          &ldquo;
                          {renderBoldTerm(
                            ex,
                            [
                              displayWord,
                              ...(source.resolvedWord ? [source.resolvedWord] : []),
                              ...allWordForms,
                            ]
                          )}
                          &rdquo;
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}

      {/* Fallback Examples Section when dictionary sources lack enough examples */}
      {(data.isExamplesLoading ||
        (data.examplesSection && data.examplesSection.examples.length > 0)) && (
        <section
          aria-label="Usage examples"
          className="pt-3.5 border-t border-[#EAE5DC] dark:border-[#2E2822] space-y-2"
        >
          <div className="flex items-baseline gap-2">
            <h2 className="text-[15px] font-semibold tracking-tight text-[#783B25] dark:text-[#E3A48A]">
              Examples
            </h2>
            <span
              title={data.examplesSection?.prompt ? `Prompt: ${data.examplesSection.prompt}` : undefined}
              className="text-xs font-mono text-[#6E655B] dark:text-[#9E9487]"
            >
              {data.examplesSection?.sourceName || 'Google Gemini'}
            </span>
          </div>
          {data.isExamplesLoading && !data.examplesSection ? (
            <div className="space-y-1.5 animate-pulse py-0.5" aria-busy="true">
              <div className="h-3.5 w-full bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
              <div className="h-3.5 w-5/6 bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
              <div className="h-3.5 w-3/4 bg-[#F2EFE9] dark:bg-[#221D18] rounded" />
            </div>
          ) : (
            data.examplesSection && (
              <ol className="space-y-1.5">
                {data.examplesSection.examples.map((ex, idx) => (
                  <li
                    key={idx}
                    className="flex items-baseline gap-2 bg-white dark:bg-[#221D18] border border-dashed border-[#DDD6CA] dark:border-[#3D352B] rounded-lg px-3 py-1.5 text-[13.5px] leading-snug text-black dark:text-[#F1EAE0]"
                  >
                    <span className="font-mono text-[11px] text-[#6E655B] dark:text-[#9E9487] tabular-nums w-4 shrink-0">
                      {idx + 1}.
                    </span>
                    <p>
                      &ldquo;{renderBoldTerm(ex, [displayWord, ...allWordForms])}&rdquo;
                    </p>
                  </li>
                ))}
              </ol>
            )
          )}
        </section>
      )}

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
