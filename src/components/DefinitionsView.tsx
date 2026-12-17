import React, { useRef, useState } from 'react';
import { Check, Copy, ExternalLink, RotateCcw, Volume2 } from 'lucide-react';
import type { DefinitionsResponse } from '../types';

interface DefinitionsViewProps {
  data: DefinitionsResponse | null;
  displayWord: string;
  enteredWord: string;
  isLoading: boolean;
  error: string | null;
  onWordClick: (word: string) => void;
  onReturnToEntered: () => void;
  onSelectSuggestion: (word: string) => void;
}

export const DefinitionsView: React.FC<DefinitionsViewProps> = ({
  data,
  displayWord,
  enteredWord,
  isLoading,
  error,
  onWordClick,
  onReturnToEntered,
  onSelectSuggestion,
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

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse pt-1" aria-busy="true" aria-label="Loading definitions">
        <div className="h-7 w-40 bg-[#E2E8F0] dark:bg-[#1E293B] rounded-lg" />
        {[0, 1].map((idx) => (
          <div key={idx} className="pt-3.5 border-t border-[#DCE2EC] dark:border-[#1E293B] space-y-2">
            <div className="h-4 w-32 bg-[#E2E8F0] dark:bg-[#1E293B] rounded" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-full bg-[#E9EEF5] dark:bg-[#161E2E] rounded" />
              <div className="h-3.5 w-5/6 bg-[#E9EEF5] dark:bg-[#161E2E] rounded" />
              <div className="h-3.5 w-3/4 bg-[#E9EEF5] dark:bg-[#161E2E] rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-10 text-center space-y-1.5">
        <p className="text-sm font-medium text-[#DC2626] dark:text-[#F87171]">{error}</p>
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
          Press Enter to try looking up the word again.
        </p>
      </div>
    );
  }

  if (!data) return null;

  const isDrilledDown =
    enteredWord.trim().length > 0 &&
    displayWord.toLowerCase() !== enteredWord.trim().toLowerCase();

  const hasAnyEntries = data.sources.some((s) => s.entries.length > 0);

  return (
    <div className="space-y-4 pb-6">
      {/* Headword + Phonetic + Audio */}
      <div className="flex flex-wrap items-baseline justify-between gap-2.5 pt-0.5">
        <div className="flex items-baseline gap-2.5 flex-wrap min-w-0">
          <h1 className="font-serif text-3xl sm:text-[32px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] leading-tight break-words">
            {displayWord}
          </h1>
          {data.phonetic && (
            <span className="font-mono text-xs text-[#475569] dark:text-[#94A3B8]">
              /{data.phonetic.replace(/^\/|\/$/g, '')}/
            </span>
          )}
          {data.audioUrl && (
            <button
              type="button"
              onClick={() => handlePlayAudio(data.audioUrl!)}
              title="Listen to pronunciation"
              aria-label="Listen to pronunciation"
              className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[#475569] dark:text-[#94A3B8] hover:text-[#3730A3] dark:hover:text-[#A5B4FC] hover:bg-[#EEF2FF] dark:hover:bg-[#1E293B] transition-colors self-center"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDrilledDown && (
            <button
              type="button"
              onClick={onReturnToEntered}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#3730A3] dark:text-[#A5B4FC] bg-[#EEF2FF] dark:bg-[#1E293B] hover:bg-[#E0E7FF] dark:hover:bg-[#293548] transition-colors whitespace-nowrap"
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

      {!hasAnyEntries && (
        <div className="bg-white dark:bg-[#161E2E] border border-[#DCE2EC] dark:border-[#293548] rounded-xl p-5 space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              No dictionary definitions found for &ldquo;{displayWord}&rdquo;.
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Try checking the spelling or searching for a root word.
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
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#E9EEF5] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#EEF2FF] dark:hover:bg-[#293548] hover:text-[#3730A3] dark:hover:text-[#A5B4FC] transition-colors"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {data.sources.map((source) => {
        if (source.id === 'free_dictionary' && source.entries.length === 0) return null;

        const sourceAccentClass =
          source.id === 'merriam_webster' || source.id === 'dictionary_com' || source.id === 'gemini'
            ? 'text-[#3730A3] dark:text-[#A5B4FC]'
            : 'text-[#334155] dark:text-[#CBD5E1]';

        return (
          <section
            key={source.id}
            aria-label={source.name}
            className="pt-3.5 border-t border-[#DCE2EC] dark:border-[#1E293B] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h2 className={`text-[15px] font-semibold tracking-tight ${sourceAccentClass}`}>
                  {source.name}
                </h2>
                <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                  {source.entries.length} {source.entries.length === 1 ? 'entry' : 'entries'}
                </span>
                {source.resolvedWord &&
                  source.resolvedWord.toLowerCase() !== displayWord.toLowerCase() && (
                    <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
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
                  className="inline-flex items-center gap-1 text-xs text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {source.entries.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                No definition listed on {source.name} for &ldquo;{displayWord}&rdquo;.
              </p>
            ) : (
              <div className="space-y-3">
                {source.entries.map((entry, eIdx) => (
                  <div key={`${source.id}-entry-${eIdx}`} className="space-y-1.5">
                    <div className="flex items-baseline gap-2 text-xs">
                      <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        {entry.partOfSpeech}
                      </span>
                      {entry.phonetic && (
                        <>
                          <span aria-hidden="true" className="text-[#94A3B8] dark:text-[#475569]">
                            ·
                          </span>
                          <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                            {entry.phonetic}
                          </span>
                        </>
                      )}
                    </div>

                    <ol className="space-y-1">
                      {entry.senses.map((sense, sIdx) => (
                        <li
                          key={`${source.id}-sense-${eIdx}-${sIdx}`}
                          className="flex items-baseline gap-2 text-[13.5px] leading-snug text-[#1E293B] dark:text-[#E2E8F0]"
                        >
                          <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums w-5 shrink-0">
                            {sense.number || sIdx + 1}.
                          </span>
                          <div className="space-y-0.5 min-w-0">
                            <p>{sense.definition}</p>
                            {sense.examples.length > 0 && (
                              <div className="space-y-0.5">
                                {sense.examples.map((ex, exIdx) => (
                                  <p
                                    key={exIdx}
                                    className="text-xs leading-snug text-[#64748B] dark:text-[#94A3B8] italic"
                                  >
                                    &ldquo;{ex}&rdquo;
                                  </p>
                                ))}
                              </div>
                            )}
                            {sense.synonyms && sense.synonyms.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mr-0.5">
                                  Synonyms:
                                </span>
                                {sense.synonyms.map((syn) => (
                                  <button
                                    key={syn}
                                    type="button"
                                    onClick={() => onWordClick(syn)}
                                    className="px-1.5 py-0.5 rounded bg-[#E9EEF5] dark:bg-[#1E293B] text-[11.5px] font-medium text-[#1E293B] dark:text-[#E2E8F0] hover:bg-[#EEF2FF] dark:hover:bg-[#293548] hover:text-[#3730A3] dark:hover:text-[#A5B4FC] transition-colors cursor-pointer"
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

                {/* Source-level sentence examples (e.g. Merriam-Webster web/sentence examples) */}
                {source.extraExamples && source.extraExamples.length > 0 && (
                  <div className="pt-1.5 space-y-1">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      Examples
                    </p>
                    <ul className="space-y-1">
                      {source.extraExamples.map((ex, idx) => (
                        <li
                          key={idx}
                          className="text-xs leading-snug text-[#475569] dark:text-[#94A3B8] italic"
                        >
                          &ldquo;{ex}&rdquo;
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
      {data.examplesSection && data.examplesSection.examples.length > 0 && (
        <section
          aria-label="Usage examples"
          className="pt-3.5 border-t border-[#DCE2EC] dark:border-[#1E293B] space-y-2"
        >
          <div className="flex items-baseline gap-2">
            <h2 className="text-[15px] font-semibold tracking-tight text-[#3730A3] dark:text-[#A5B4FC]">
              Examples
            </h2>
            <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8]">
              {data.examplesSection.sourceName}
            </span>
          </div>
          <ol className="space-y-1">
            {data.examplesSection.examples.map((ex, idx) => (
              <li
                key={idx}
                className="flex items-baseline gap-2 text-[13px] leading-snug text-[#334155] dark:text-[#CBD5E1]"
              >
                <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums w-5 shrink-0">
                  {idx + 1}.
                </span>
                <p className="italic">&ldquo;{ex}&rdquo;</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
};
