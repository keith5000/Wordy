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
        <div className="h-7 w-40 bg-[#E2E8F0] rounded-lg" />
        {[0, 1].map((idx) => (
          <div key={idx} className="pt-3.5 border-t border-[#DCE2EC] space-y-2">
            <div className="h-4 w-32 bg-[#E2E8F0] rounded" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-full bg-[#E9EEF5] rounded" />
              <div className="h-3.5 w-5/6 bg-[#E9EEF5] rounded" />
              <div className="h-3.5 w-3/4 bg-[#E9EEF5] rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-10 text-center space-y-1.5">
        <p className="text-sm font-medium text-[#DC2626]">{error}</p>
        <p className="text-xs text-[#64748B]">Press Enter to try looking up the word again.</p>
      </div>
    );
  }

  if (!data) return null;

  const isDrilledDown =
    enteredWord.trim().length > 0 &&
    displayWord.toLowerCase() !== enteredWord.trim().toLowerCase();

  const hasAnyEntries = data.sources.some((s) => s.entries.length > 0);

  return (
    <div className="space-y-4 pb-10">
      {/* Headword + Phonetic + Audio */}
      <div className="flex flex-wrap items-baseline justify-between gap-2.5 pt-0.5">
        <div className="flex items-baseline gap-2.5 flex-wrap min-w-0">
          <h1 className="font-serif text-3xl sm:text-[32px] font-semibold tracking-tight text-[#0F172A] leading-tight break-words">
            {displayWord}
          </h1>
          {data.phonetic && (
            <span className="font-mono text-xs text-[#475569]">
              /{data.phonetic.replace(/^\/|\/$/g, '')}/
            </span>
          )}
          {data.audioUrl && (
            <button
              type="button"
              onClick={() => handlePlayAudio(data.audioUrl!)}
              title="Listen to pronunciation"
              aria-label="Listen to pronunciation"
              className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[#475569] hover:text-[#3730A3] hover:bg-[#EEF2FF] transition-colors self-center"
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#3730A3] bg-[#EEF2FF] hover:bg-[#E0E7FF] transition-colors whitespace-nowrap"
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

      {!hasAnyEntries && (
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-5 space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#0F172A]">
              No dictionary definitions found for &ldquo;{displayWord}&rdquo;.
            </p>
            <p className="text-xs text-[#64748B]">
              Try checking the spelling or searching for a root word.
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
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[#E9EEF5] text-[#0F172A] hover:bg-[#EEF2FF] hover:text-[#3730A3] transition-colors"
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
          source.id === 'merriam_webster'
            ? 'text-[#3730A3]'
            : source.id === 'dictionary_com'
              ? 'text-[#0F766E]'
              : 'text-[#334155]';

        return (
          <section
            key={source.id}
            aria-label={source.name}
            className="pt-3.5 border-t border-[#DCE2EC] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className={`text-[15px] font-semibold tracking-tight ${sourceAccentClass}`}>
                  {source.name}
                </h2>
                <span className="text-xs font-mono text-[#64748B] tabular-nums">
                  {source.entries.length} {source.entries.length === 1 ? 'entry' : 'entries'}
                </span>
              </div>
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

            {source.entries.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                No definition listed on {source.name} for &ldquo;{displayWord}&rdquo;.
              </p>
            ) : (
              <div className="space-y-3">
                {source.entries.map((entry, eIdx) => (
                  <div key={`${source.id}-entry-${eIdx}`} className="space-y-1.5">
                    <div className="flex items-baseline gap-2 text-xs">
                      <span className="font-semibold text-[#0F172A]">
                        {entry.partOfSpeech}
                      </span>
                      {entry.phonetic && (
                        <>
                          <span aria-hidden="true" className="text-[#94A3B8]">
                            ·
                          </span>
                          <span className="font-mono text-[#64748B]">
                            {entry.phonetic}
                          </span>
                        </>
                      )}
                    </div>

                    <ol className="space-y-1">
                      {entry.senses.map((sense, sIdx) => (
                        <li
                          key={`${source.id}-sense-${eIdx}-${sIdx}`}
                          className="flex items-baseline gap-2 text-[13.5px] leading-snug text-[#1E293B]"
                        >
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums w-5 shrink-0">
                            {sense.number || sIdx + 1}.
                          </span>
                          <div className="space-y-0.5 min-w-0">
                            <p>{sense.definition}</p>
                            {sense.examples.length > 0 && (
                              <div className="space-y-0.5">
                                {sense.examples.map((ex, exIdx) => (
                                  <p key={exIdx} className="text-xs leading-snug text-[#64748B] italic">
                                    &ldquo;{ex}&rdquo;
                                  </p>
                                ))}
                              </div>
                            )}
                            {sense.synonyms && sense.synonyms.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="text-[11px] text-[#64748B] mr-0.5">Synonyms:</span>
                                {sense.synonyms.map((syn) => (
                                  <button
                                    key={syn}
                                    type="button"
                                    onClick={() => onWordClick(syn)}
                                    className="px-1.5 py-0.5 rounded bg-[#E9EEF5] text-[11.5px] font-medium text-[#1E293B] hover:bg-[#EEF2FF] hover:text-[#3730A3] transition-colors cursor-pointer"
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
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
