export type LookupMode = 'synonyms' | 'antonyms' | 'definitions';

export type WordStrength = 'strongest' | 'strong' | 'weak';

export interface WordToken {
  word: string;
  strength?: WordStrength;
}

export interface ThesaurusSense {
  partOfSpeech: string;
  meaning: string;
  example?: string;
  synonyms: WordToken[];
  antonyms: WordToken[];
}

export interface ThesaurusSourceResult {
  id: 'gemini' | 'thesaurus_com' | 'merriam_webster' | 'datamuse';
  name: string;
  url: string;
  resolvedWord?: string;
  senses: ThesaurusSense[];
  error?: string;
  requiresApiKey?: boolean;
  isLoading?: boolean;
  keepLast?: boolean;
  explicitlyLoaded?: boolean;
  prompt?: string;
}

export interface ThesaurusResponse {
  query: string;
  sources: ThesaurusSourceResult[];
  suggestions: string[];
}

export interface DefinitionSense {
  number?: string;
  definition: string;
  examples: string[];
  synonyms?: string[];
}

export interface DefinitionEntry {
  partOfSpeech: string;
  phonetic?: string;
  audioUrl?: string;
  senses: DefinitionSense[];
}

export interface DefinitionSourceResult {
  id: 'gemini' | 'merriam_webster' | 'dictionary_com' | 'free_dictionary';
  name: string;
  url: string;
  resolvedWord?: string;
  wordForms?: string[];
  entries: DefinitionEntry[];
  extraExamples?: string[];
  error?: string;
  requiresApiKey?: boolean;
  isLoading?: boolean;
  keepLast?: boolean;
  explicitlyLoaded?: boolean;
  prompt?: string;
}

export interface DefinitionsResponse {
  query: string;
  phonetic?: string;
  audioUrl?: string;
  sources: DefinitionSourceResult[];
  examplesSection?: {
    sourceName: string;
    examples: string[];
    prompt?: string;
  };
  isExamplesLoading?: boolean;
  suggestions: string[];
}

export type ThesaurusStreamEvent =
  | { type: 'snapshot'; data: ThesaurusResponse }
  | { type: 'pending'; id: ThesaurusSourceResult['id']; name: string; url: string; placement?: 'first' | 'end'; prompt?: string }
  | { type: 'remove_pending'; id: ThesaurusSourceResult['id'] }
  | { type: 'source'; source: ThesaurusSourceResult; placement?: 'first' | 'end' }
  | { type: 'needs_ai_key'; scope: 'results' }
  | { type: 'suggestions'; suggestions: string[] }
  | { type: 'done' };

export type DefinitionsStreamEvent =
  | { type: 'snapshot'; data: DefinitionsResponse }
  | { type: 'pending'; id: DefinitionSourceResult['id']; name: string; url: string; placement?: 'first' | 'end'; prompt?: string }
  | { type: 'remove_pending'; id: DefinitionSourceResult['id'] }
  | {
      type: 'source';
      source: DefinitionSourceResult;
      phonetic?: string;
      audioUrl?: string;
      placement?: 'first' | 'end';
    }
  | { type: 'pending_examples'; sourceName: string }
  | { type: 'examples'; examplesSection?: DefinitionsResponse['examplesSection'] }
  | { type: 'needs_ai_key'; scope: 'results' }
  | { type: 'suggestions'; suggestions: string[] }
  | { type: 'done' };

export interface HistoryNavItem {
  displayWord: string;
  enteredWord: string;
  mode: LookupMode;
}

export interface RecentSearchItem {
  word: string;
  mode: LookupMode;
  timestamp: number;
}
