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
  entries: DefinitionEntry[];
  extraExamples?: string[];
  error?: string;
}

export interface DefinitionsResponse {
  query: string;
  phonetic?: string;
  audioUrl?: string;
  sources: DefinitionSourceResult[];
  examplesSection?: {
    sourceName: string;
    examples: string[];
  };
  suggestions: string[];
}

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
