import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';
import type {
  DefinitionEntry,
  DefinitionSense,
  DefinitionSourceResult,
  DefinitionsResponse,
  DefinitionsStreamEvent,
  ThesaurusResponse,
  ThesaurusSense,
  ThesaurusSourceResult,
  ThesaurusStreamEvent,
  WordStrength,
  WordToken,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProductionMode = process.env.NODE_ENV === 'production';
const serverGeminiApiKey = isProductionMode
  ? ''
  : (process.env.GEMINI_API_KEY || '').trim();
const defaultServerAi = serverGeminiApiKey
  ? new GoogleGenAI({
      apiKey: serverGeminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function resolveGenAiConfig(req: express.Request): {
  client: GoogleGenAI | null;
  hasKey: boolean;
  usingUserKey: boolean;
} {
  const headerKey = (req.header('x-gemini-api-key') || '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();
  const ignoreServerKey = req.header('x-ignore-server-key') === 'true';

  if (headerKey) {
    return {
      client: new GoogleGenAI({
        apiKey: headerKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      }),
      hasKey: true,
      usingUserKey: true,
    };
  }

  if (!ignoreServerKey && defaultServerAi) {
    return {
      client: defaultServerAi,
      hasKey: true,
      usingUserKey: false,
    };
  }

  return {
    client: null,
    hasKey: false,
    usingUserKey: false,
  };
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class LruCache<T> {
  private map = new Map<string, CacheEntry<T>>();

  get(key: string): T | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    this.map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  }
}

const suggestCache = new LruCache<string[]>();
const thesaurusCache = new LruCache<ThesaurusResponse>();
const definitionsCache = new LruCache<DefinitionsResponse>();

async function fetchWithTimeout(url: string, timeoutMs = 7000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function normalizePos(raw: string): string {
  const lower = cleanText(raw).toLowerCase();
  if (!lower) return '';
  const map: Record<string, string> = {
    'adj.': 'adjective',
    adj: 'adjective',
    'n.': 'noun',
    'v.': 'verb',
    'adv.': 'adverb',
    adv: 'adverb',
    'prep.': 'preposition',
    prep: 'preposition',
    'conj.': 'conjunction',
    conj: 'conjunction',
    'pron.': 'pronoun',
    pron: 'pronoun',
    'interj.': 'interjection',
    interj: 'interjection',
  };
  return map[lower] || lower;
}

function dedupeTokens(tokens: WordToken[]): WordToken[] {
  const seen = new Set<string>();
  const out: WordToken[] = [];
  for (const t of tokens) {
    const key = t.word.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function extractWordForms(rawForms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawForms) {
    const cleaned = cleanText(raw.replace(/[·•]/g, '')).replace(/^[,;:\s]+|[,;:\s]+$/g, '');
    if (!cleaned || cleaned.length < 2 || cleaned.length > 40) continue;
    if (!/^[a-z][a-z\s'-]*$/i.test(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function isExactWordMatch(resolvedWord: string | undefined, query: string): boolean {
  if (!resolvedWord) return true;
  return cleanText(resolvedWord).toLowerCase() === cleanText(query).toLowerCase();
}

function parseThesaurusCom(html: string, query: string, finalUrl: string): {
  result: ThesaurusSourceResult;
  suggestions: string[];
} {
  const $ = cheerio.load(html);
  const h1 = cleanText($('h1').first().text());
  const resolvedWord = h1 && h1.toLowerCase() !== query.toLowerCase() ? h1 : undefined;
  const senses: ThesaurusSense[] = [];
  const suggestions: string[] = [];

  $('.definition-block').each((_, blockEl) => {
    const block = $(blockEl);
    const header = block.find('.definition-header').first();

    let pos = '';
    let meaning = '';
    if (header.length) {
      const posEl = header.find('.pos, [class*="pos"]').first();
      if (posEl.length) {
        pos = normalizePos(posEl.text());
        const cloned = header.clone();
        cloned.find('.pos, [class*="pos"]').remove();
        meaning = cleanText(cloned.text());
      } else {
        const fullHeader = cleanText(header.text());
        const match = fullHeader.match(/^(ADJECTIVE|NOUN|VERB|ADVERB|PREPOSITION|CONJUNCTION|PRONOUN|INTERJECTION|IDIOM|PHRASAL VERB)\s+(.+)$/i);
        if (match) {
          pos = normalizePos(match[1]);
          meaning = cleanText(match[2]);
        } else {
          meaning = fullHeader;
        }
      }
    }

    const synonyms: WordToken[] = [];
    const antonyms: WordToken[] = [];

    block.find('.synonym-antonym-panel').each((__, panelEl) => {
      const panel = $(panelEl);
      const label = cleanText(panel.find('.synonym-antonym-panel-label').text()).toLowerCase();
      const isAntonym = label.includes('antonym');

      panel.find('a.word-chip').each((___, chipEl) => {
        const chip = $(chipEl);
        const word = cleanText(chip.text());
        if (!word) return;
        const cls = chip.attr('class') || '';
        let strength: WordStrength = 'strong';
        if (cls.includes('similarity-100') || cls.includes('similarity--100')) {
          strength = 'strongest';
        } else if (cls.includes('similarity-50') || cls.includes('similarity--50')) {
          strength = 'strong';
        } else if (cls.includes('similarity-10') || cls.includes('similarity--10')) {
          strength = 'weak';
        }

        if (isAntonym) {
          antonyms.push({ word, strength });
        } else {
          synonyms.push({ word, strength });
        }
      });
    });

    if (synonyms.length > 0 || antonyms.length > 0) {
      senses.push({
        partOfSpeech: pos,
        meaning,
        synonyms: dedupeTokens(synonyms),
        antonyms: dedupeTokens(antonyms),
      });
    }
  });

  // Fallback if .definition-block wasn't matched directly
  if (senses.length === 0) {
    const fallbackSyns: WordToken[] = [];
    const fallbackAnts: WordToken[] = [];
    $('.synonym-antonym-panel').each((_, panelEl) => {
      const panel = $(panelEl);
      const label = cleanText(panel.find('.synonym-antonym-panel-label').text()).toLowerCase();
      const isAnt = label.includes('antonym');
      panel.find('a.word-chip').each((__, chipEl) => {
        const word = cleanText($(chipEl).text());
        if (!word) return;
        if (isAnt) fallbackAnts.push({ word, strength: 'strong' });
        else fallbackSyns.push({ word, strength: 'strong' });
      });
    });
    if (fallbackSyns.length > 0 || fallbackAnts.length > 0) {
      senses.push({
        partOfSpeech: '',
        meaning: '',
        synonyms: dedupeTokens(fallbackSyns),
        antonyms: dedupeTokens(fallbackAnts),
      });
    }
  }

  // Extract spelling suggestions if 0 results
  if (senses.length === 0) {
    $('a[href*="/browse/"]').each((_, a) => {
      const cls = $(a).attr('class') || '';
      const text = cleanText($(a).text());
      if (
        text &&
        text.length < 40 &&
        !cls.includes('nav') &&
        !text.toLowerCase().includes('thesaurus') &&
        !text.toLowerCase().includes('dictionary')
      ) {
        const parentText = cleanText($(a).parent().text()).toLowerCase();
        if (parentText.includes('did you mean') || parentText.includes('suggestion') || cls.includes('spell')) {
          suggestions.push(text);
        }
      }
    });
  }

  return {
    result: {
      id: 'thesaurus_com',
      name: 'Thesaurus.com',
      url: finalUrl,
      resolvedWord,
      senses,
    },
    suggestions: Array.from(new Set(suggestions)).slice(0, 8),
  };
}

function parseMerriamWebsterThesaurus(html: string, query: string, finalUrl: string): {
  result: ThesaurusSourceResult;
  suggestions: string[];
} {
  const $ = cheerio.load(html);
  const senses: ThesaurusSense[] = [];
  const suggestions: string[] = [];
  const seenSenseKeys = new Set<string>();

  $('[id^="thesaurus-entry-"]').each((_, entryEl) => {
    const entry = $(entryEl);
    const pos = normalizePos(entry.find('.parts-of-speech a, .parts-of-speech').first().text());
    if (!pos) return;

    entry.find('.vg-sseq-entry-item').each((__, itemEl) => {
      const item = $(itemEl);
      const asInRaw = cleanText(item.find('.as-in-word').first().text());
      const dtRaw = cleanText(item.find('.dtText').first().text()).replace(/^:\s*/, '');
      const example = cleanText(item.find('.ex-sent').first().text());

      let meaning = '';
      if (asInRaw && dtRaw) {
        meaning = `${asInRaw} — ${dtRaw}`;
      } else {
        meaning = asInRaw || dtRaw;
      }

      const synonyms: WordToken[] = [];
      const antonyms: WordToken[] = [];

      item.find('.thes-list').each((___, listEl) => {
        const list = $(listEl);
        const hdr = cleanText(list.find('.function-label').text()).toLowerCase();
        const isAntonym = hdr.includes('antonym') || hdr.includes('opposite') || list.hasClass('opp-list-scored') || list.hasClass('ant-list');
        const isNear = hdr.includes('near') || hdr.includes('related');

        list.find('a').each((____, aEl) => {
          const word = cleanText($(aEl).text());
          if (!word) return;
          const strength: WordStrength = isNear ? 'weak' : 'strongest';
          if (isAntonym) {
            antonyms.push({ word, strength });
          } else {
            synonyms.push({ word, strength });
          }
        });
      });

      const dedupedSyns = dedupeTokens(synonyms);
      const dedupedAnts = dedupeTokens(antonyms);

      if (dedupedSyns.length === 0 && dedupedAnts.length === 0) return;

      const senseKey = `${pos}|${meaning}|${dedupedSyns.slice(0, 3).map((s) => s.word).join(',')}`;
      if (seenSenseKeys.has(senseKey)) return;
      seenSenseKeys.add(senseKey);

      senses.push({
        partOfSpeech: pos,
        meaning,
        example: example || undefined,
        synonyms: dedupedSyns,
        antonyms: dedupedAnts,
      });
    });
  });

  if (senses.length === 0) {
    $('.spelling-suggestions a, .spelling-suggestion a').each((_, a) => {
      const text = cleanText($(a).text());
      if (text) suggestions.push(text);
    });
  }

  const h1Raw = cleanText($('h1').first().text());
  const h1Cleaned = h1Raw.replace(/^Synonyms of\s+/i, '').trim();
  const resolvedWord = h1Cleaned || query;

  return {
    result: {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: finalUrl,
      resolvedWord,
      senses,
    },
    suggestions: Array.from(new Set(suggestions)).slice(0, 8),
  };
}

async function fetchDatamuseFallback(query: string): Promise<ThesaurusSourceResult | null> {
  try {
    const encoded = encodeURIComponent(query);
    const [synRes, mlRes, antRes] = await Promise.all([
      fetchWithTimeout(`https://api.datamuse.com/words?rel_syn=${encoded}&max=35`, 4000),
      fetchWithTimeout(`https://api.datamuse.com/words?ml=${encoded}&max=25`, 4000),
      fetchWithTimeout(`https://api.datamuse.com/words?rel_ant=${encoded}&max=25`, 4000),
    ]);

    const synData = synRes.ok ? ((await synRes.json()) as Array<{ word: string; score?: number }>) : [];
    const mlData = mlRes.ok ? ((await mlRes.json()) as Array<{ word: string; score?: number }>) : [];
    const antData = antRes.ok ? ((await antRes.json()) as Array<{ word: string; score?: number }>) : [];

    const synonyms: WordToken[] = [
      ...synData.map((item) => ({ word: item.word, strength: 'strongest' as WordStrength })),
      ...mlData
        .filter((item) => item.word.toLowerCase() !== query.toLowerCase())
        .map((item) => ({ word: item.word, strength: 'strong' as WordStrength })),
    ];

    const antonyms: WordToken[] = antData.map((item) => ({
      word: item.word,
      strength: 'strongest' as WordStrength,
    }));

    const dedupedSyns = dedupeTokens(synonyms);
    const dedupedAnts = dedupeTokens(antonyms);

    if (dedupedSyns.length === 0 && dedupedAnts.length === 0) return null;

    return {
      id: 'datamuse',
      name: 'Datamuse (WordNet)',
      url: `https://www.datamuse.com/`,
      senses: [
        {
          partOfSpeech: '',
          meaning: 'Related words & phrase matches',
          synonyms: dedupedSyns,
          antonyms: dedupedAnts,
        },
      ],
    };
  } catch {
    return null;
  }
}

function parseMerriamWebsterDictionary(html: string, finalUrl: string): {
  result: DefinitionSourceResult;
  suggestions: string[];
  phonetic?: string;
  audioUrl?: string;
} {
  const $ = cheerio.load(html);
  const entries: DefinitionEntry[] = [];
  const suggestions: string[] = [];
  let globalPhonetic = '';
  let audioUrl = '';

  const seenEntryKeys = new Set<string>();

  $('[id^="dictionary-entry-"]').each((_, entryEl) => {
    const entry = $(entryEl);
    const pos = normalizePos(entry.find('.parts-of-speech a, .parts-of-speech').first().text());
    if (!pos) return;

    const pr = cleanText(entry.find('.prons-entries-list-inline .pr, .pr').first().text());
    if (pr && !globalPhonetic) globalPhonetic = pr;

    if (!audioUrl) {
      const audioEl = entry.find('a.play-pron-v2').first();
      const file = audioEl.attr('data-file');
      const dir = audioEl.attr('data-dir');
      if (file && dir) {
        audioUrl = `https://media.merriam-webster.com/audio/prons/en/us/mp3/${dir}/${file}.mp3`;
      }
    }

    const senses: DefinitionSense[] = [];
    const seenDefs = new Set<string>();

    entry.find('.vg .vg-sseq-entry-item').each((__, itemEl) => {
      const item = $(itemEl);
      item.find('.sense').each((___, senseEl) => {
        const sense = $(senseEl);
        const sn = cleanText(sense.find('> .sn, .sn').first().text());
        const dtClone = sense.find('.dtText').first().clone();
        dtClone.find('.ex-sent').remove();
        const defText = cleanText(dtClone.text()).replace(/^:\s*/, '');
        if (!defText || seenDefs.has(defText)) return;
        seenDefs.add(defText);

        const examples: string[] = [];
        sense.find('.ex-sent').each((____, exEl) => {
          const ex = cleanText($(exEl).text());
          if (ex && !/^[—–-]/.test(ex) && examples.length < 2) examples.push(ex);
        });

        senses.push({
          number: sn || String(senses.length + 1),
          definition: defText,
          examples,
        });
      });

      // Fallback if .sense wrapper wasn't used
      if (item.find('.sense').length === 0) {
        const dtClone = item.find('.dtText').first().clone();
        dtClone.find('.ex-sent').remove();
        const defText = cleanText(dtClone.text()).replace(/^:\s*/, '');
        if (defText && !seenDefs.has(defText)) {
          seenDefs.add(defText);
          const examples: string[] = [];
          item.find('.ex-sent').each((___, exEl) => {
            const ex = cleanText($(exEl).text());
            if (ex && !/^[—–-]/.test(ex) && examples.length < 2) examples.push(ex);
          });
          senses.push({
            number: String(senses.length + 1),
            definition: defText,
            examples,
          });
        }
      }
    });

    if (senses.length === 0) return;

    const entryKey = `${pos}|${senses[0].definition}`;
    if (seenEntryKeys.has(entryKey)) return;
    seenEntryKeys.add(entryKey);

    entries.push({
      partOfSpeech: pos,
      phonetic: pr || undefined,
      senses: senses.slice(0, 12),
    });
  });

  const h1Word = cleanText($('h1.hword, h1').first().text());
  const inSenseExamples = new Set<string>();
  for (const entry of entries) {
    for (const sense of entry.senses) {
      for (const ex of sense.examples) {
        inSenseExamples.add(ex.toLowerCase());
      }
    }
  }

  const extraExamples: string[] = [];
  $('.example_sentences .ex-sent, .in-sentences .ex-sent, .on-web .t').each((_, el) => {
    const text = cleanText($(el).text());
    if (
      text &&
      text.length > 10 &&
      !inSenseExamples.has(text.toLowerCase()) &&
      !extraExamples.some((existing) => existing.toLowerCase() === text.toLowerCase()) &&
      extraExamples.length < 4
    ) {
      extraExamples.push(text);
    }
  });

  if (entries.length === 0) {
    $('.spelling-suggestions a, .spelling-suggestion a').each((_, a) => {
      const text = cleanText($(a).text());
      if (text) suggestions.push(text);
    });
  }

  const mwRawForms = $('[id^="dictionary-entry-"]')
    .find('.if, .ure')
    .map((_, el) => $(el).text())
    .get();
  const wordForms = extractWordForms(mwRawForms);

  return {
    result: {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: finalUrl,
      resolvedWord: h1Word || undefined,
      wordForms: wordForms.length > 0 ? wordForms : undefined,
      entries,
      extraExamples: extraExamples.length > 0 ? extraExamples : undefined,
    },
    suggestions: Array.from(new Set(suggestions)).slice(0, 8),
    phonetic: globalPhonetic || undefined,
    audioUrl: audioUrl || undefined,
  };
}

function parseDictionaryCom(html: string, finalUrl: string): DefinitionSourceResult {
  const $ = cheerio.load(html);
  const h1Word = cleanText($('h1').first().text());
  const entries: DefinitionEntry[] = [];
  const seenKeys = new Set<string>();

  // Primary modern Dictionary.com structure (.box-posb)
  $('.box-posb').each((_, boxEl) => {
    const box = $(boxEl);
    const posRaw = cleanText(box.find('h2, h3, [class*="pos"], [class*="header"]').first().text());
    const pos = normalizePos(posRaw.split(',')[0] || '');

    const senses: DefinitionSense[] = [];
    box.find('ol > li').each((idx, liEl) => {
      const li = $(liEl);
      const examples: string[] = [];
      li.find('blockquote.box-examples, [class*="example"], .luna-example').each((__, exEl) => {
        const ex = cleanText($(exEl).text());
        if (ex && !examples.includes(ex) && examples.length < 2) {
          examples.push(ex);
        }
      });

      const clone = li.clone();
      clone
        .find('blockquote.box-examples, [class*="example"], .luna-example, [class*="synonym"], .definition-image-container, ol')
        .remove();
      const defEl = clone.find('p.txt-variant-label-short').first();
      const defText = cleanText(defEl.length ? defEl.text() : clone.text()).replace(/^\d+\.\s*/, '');

      if (defText && defText.length > 2 && senses.length < 10) {
        senses.push({
          number: String(idx + 1),
          definition: defText,
          examples,
        });
      }
    });

    if (senses.length > 0) {
      const key = `${pos}|${senses[0].definition}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        entries.push({
          partOfSpeech: pos || 'definition',
          senses,
        });
      }
    }
  });

  // Fallback legacy structure
  if (entries.length === 0) {
    $('section[data-type="word-definitions"] > div, [data-type="word-definition-content"]').each((_, secEl) => {
      const sec = $(secEl);
      const posRaw = cleanText(sec.find('.luna-pos, h3, [class*="pos"]').first().text());
      const pos = normalizePos(posRaw.split(',')[0] || '');

      const senses: DefinitionSense[] = [];
      sec.find('ol > li').each((idx, liEl) => {
        const li = $(liEl);
        const clone = li.clone();
        const examples: string[] = [];
        clone.find('.luna-example, [class*="example"], blockquote').each((__, exEl) => {
          const ex = cleanText($(exEl).text());
          if (ex && examples.length < 2) examples.push(ex);
        });
        clone.find('.luna-example, [class*="example"], [class*="synonym"], blockquote').remove();
        const defText = cleanText(clone.text()).replace(/^\d+\.\s*/, '');
        if (defText && senses.length < 10) {
          senses.push({
            number: String(idx + 1),
            definition: defText,
            examples,
          });
        }
      });

      if (senses.length > 0 && !seenKeys.has(pos + senses[0].definition)) {
        seenKeys.add(pos + senses[0].definition);
        entries.push({
          partOfSpeech: pos || 'definition',
          senses,
        });
      }
    });
  }

  const inSenseExamples = new Set<string>();
  for (const entry of entries) {
    for (const sense of entry.senses) {
      for (const ex of sense.examples) {
        inSenseExamples.add(ex.toLowerCase());
      }
    }
  }

  const extraExamples: string[] = [];
  $('.sec-example-sentences blockquote.box-examples, .example-sentences blockquote.box-examples').each((_, el) => {
    const box = $(el);
    const txtEl = box.find('p.txt-example').first();
    let ex = '';
    if (txtEl.length) {
      ex = cleanText(txtEl.text());
    } else {
      const clone = box.clone();
      clone.find('.txt-source, cite').remove();
      ex = cleanText(clone.text());
    }
    if (
      ex &&
      ex.length > 10 &&
      !inSenseExamples.has(ex.toLowerCase()) &&
      !extraExamples.some((existing) => existing.toLowerCase() === ex.toLowerCase()) &&
      extraExamples.length < 4
    ) {
      extraExamples.push(ex);
    }
  });

  const dcRawForms = $('.inflected-form-form, .luna-inflected-form')
    .map((_, el) => $(el).text())
    .get();
  const wordForms = extractWordForms(dcRawForms);

  return {
    id: 'dictionary_com',
    name: 'Dictionary.com',
    url: finalUrl,
    resolvedWord: h1Word || undefined,
    wordForms: wordForms.length > 0 ? wordForms : undefined,
    entries,
    extraExamples: extraExamples.length > 0 ? extraExamples : undefined,
  };
}

async function fetchFreeDictionaryFallback(query: string): Promise<{
  source: DefinitionSourceResult | null;
  phonetic?: string;
  audioUrl?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(query)}`,
      4000
    );
    if (!res.ok) return { source: null };
    const data = (await res.json()) as Array<{
      phonetic?: string;
      phonetics?: Array<{ text?: string; audio?: string }>;
      meanings?: Array<{
        partOfSpeech?: string;
        definitions?: Array<{
          definition?: string;
          example?: string;
          synonyms?: string[];
        }>;
      }>;
    }>;

    const first = data[0];
    if (!first || !first.meanings?.length) return { source: null };

    const phonetic = first.phonetic || first.phonetics?.find((p) => p.text)?.text;
    const audioUrl = first.phonetics?.find((p) => p.audio)?.audio;

    const entries: DefinitionEntry[] = first.meanings.map((m) => ({
      partOfSpeech: normalizePos(m.partOfSpeech || ''),
      senses: (m.definitions || []).slice(0, 8).map((d, idx) => ({
        number: String(idx + 1),
        definition: d.definition || '',
        examples: d.example ? [d.example] : [],
        synonyms: d.synonyms?.slice(0, 6),
      })),
    }));

    return {
      source: {
        id: 'free_dictionary',
        name: 'Wiktionary (Free Dictionary)',
        url: `https://en.wiktionary.org/wiki/${encodeURIComponent(query)}`,
        entries,
      },
      phonetic,
      audioUrl,
    };
  } catch {
    return { source: null };
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/suggest', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.json({ suggestions: [] });
      return;
    }

    const cacheKey = q.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached) {
      res.json({ suggestions: cached });
      return;
    }

    try {
      const response = await fetchWithTimeout(
        `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=10`,
        3500
      );
      if (!response.ok) {
        res.json({ suggestions: [] });
        return;
      }
      const data = (await response.json()) as Array<{ word: string }>;
      const suggestions = data.map((d) => d.word).filter(Boolean);
      suggestCache.set(cacheKey, suggestions);
      res.json({ suggestions });
    } catch {
      res.json({ suggestions: [] });
    }
  });

const GEMINI_TIMEOUT_MS = 30000;

interface ParsedGeminiError {
  message: string;
  isApiKeyError: boolean;
}

function extractGeminiBodyPayload(err: unknown): {
  status?: number;
  reason?: string;
  apiStatus?: string;
  apiMessage?: string;
  rawText: string;
} {
  const anyErr = err as {
    status?: number;
    statusCode?: number;
    message?: string;
    body?: unknown;
    error?: unknown;
    cause?: {
      status?: number;
      statusCode?: number;
      message?: string;
      body?: unknown;
      error?: unknown;
    };
  };

  const status =
    anyErr?.status ??
    anyErr?.statusCode ??
    anyErr?.cause?.status ??
    anyErr?.cause?.statusCode;

  const rawBody =
    anyErr?.body ??
    anyErr?.cause?.body ??
    anyErr?.error ??
    anyErr?.cause?.error;

  let parsedBody: Record<string, unknown> | null = null;
  let bodyStr = '';

  if (typeof rawBody === 'string') {
    bodyStr = rawBody;
    try {
      parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      // Ignore non-JSON body
    }
  } else if (rawBody && typeof rawBody === 'object') {
    parsedBody = rawBody as Record<string, unknown>;
    try {
      bodyStr = JSON.stringify(rawBody);
    } catch {
      bodyStr = '';
    }
  }

  const errorObj = (parsedBody?.error as Record<string, unknown> | undefined) || parsedBody;
  const apiMessage =
    typeof errorObj?.message === 'string' ? errorObj.message : undefined;
  const apiStatus =
    typeof errorObj?.status === 'string' ? errorObj.status : undefined;

  let reason: string | undefined;
  const details = errorObj?.details;
  if (Array.isArray(details)) {
    for (const detail of details) {
      if (
        detail &&
        typeof detail === 'object' &&
        typeof (detail as { reason?: unknown }).reason === 'string'
      ) {
        reason = (detail as { reason: string }).reason;
        break;
      }
    }
  }

  const msg = anyErr?.message || anyErr?.cause?.message || String(err);
  const rawText = [msg, bodyStr, apiMessage, apiStatus, reason].filter(Boolean).join(' ');

  return { status, reason, apiStatus, apiMessage, rawText };
}

function formatGeminiError(err: unknown): ParsedGeminiError {
  if (!err) {
    return { message: 'Unknown Google Gemini error.', isApiKeyError: false };
  }
  if (err instanceof Error && err.name === 'GeminiTimeoutError') {
    return { message: err.message, isApiKeyError: false };
  }

  const { status, reason, apiStatus, apiMessage, rawText } = extractGeminiBodyPayload(err);

  if (
    reason === 'API_KEY_INVALID' ||
    /API_KEY_INVALID|API key not valid/i.test(rawText)
  ) {
    return {
      message: 'Google Gemini API key is invalid. Click "API Key" to enter a valid key.',
      isApiKeyError: true,
    };
  }

  if (
    status === 429 ||
    apiStatus === 'RESOURCE_EXHAUSTED' ||
    /429|quota|rate limit|resource_exhausted/i.test(rawText)
  ) {
    return {
      message: 'Google Gemini rate limit or quota exceeded (429).',
      isApiKeyError: false,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    reason === 'API_KEY_SERVICE_BLOCKED' ||
    reason === 'API_KEY_HTTP_REFERRER_BLOCKED' ||
    /api key|permission|unauthorized|forbidden|service_disabled|access_not_configured/i.test(rawText)
  ) {
    return {
      message: 'Google Gemini API key is invalid or lacks permission.',
      isApiKeyError: true,
    };
  }

  if (
    status === 503 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    /overloaded|unavailable/i.test(rawText)
  ) {
    return {
      message: `Google Gemini service is temporarily unavailable${status ? ` (${status})` : ''}.`,
      isApiKeyError: false,
    };
  }

  const fallback = apiMessage || (err instanceof Error ? err.message : String(err));
  const cleaned = fallback.replace(/\s*\{"httpMeta":.*$/, '').trim() || fallback;
  return {
    message: cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned,
    isApiKeyError: false,
  };
}

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(timeoutMessage);
      err.name = 'GeminiTimeoutError';
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildGeminiThesaurusPrompt(query: string, mode: 'synonyms' | 'antonyms'): string {
  return mode === 'synonyms' ? `synonyms for ${query}` : `antonyms for ${query}`;
}

function buildGeminiDefinitionPrompt(query: string): string {
  return `definition of ${query}`;
}

async function fetchGeminiThesaurus(
  aiClient: GoogleGenAI | null,
  query: string,
  mode: 'synonyms' | 'antonyms'
): Promise<{ source: ThesaurusSourceResult | null; error?: string; prompt: string }> {
  const prompt = buildGeminiThesaurusPrompt(query, mode);
  if (!aiClient) {
    return { source: null, error: 'A Google Gemini API key is required.', prompt };
  }
  try {
    const interaction = await runWithTimeout(
      aiClient.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are a concise, accurate English thesaurus covering standard words, idioms, multi-word phrases, and modern slang. Group results by sense and register. Return only natural, directly substitutable words or short phrases.',
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              senses: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    partOfSpeech: { type: 'string' },
                    meaning: { type: 'string' },
                    words: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                  },
                  required: ['partOfSpeech', 'meaning', 'words'],
                },
              },
            },
            required: ['senses'],
          },
        },
      }),
      GEMINI_TIMEOUT_MS,
      'Google Gemini request timed out after 30 seconds.'
    );

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return { source: null, error: 'Google Gemini returned an empty response.', prompt };
    }
    const parsed = JSON.parse(raw) as {
      senses?: Array<{ partOfSpeech?: string; meaning?: string; words?: string[] }>;
    };

    const senses: ThesaurusSense[] = (parsed.senses || [])
      .map((s) => {
        const tokens = dedupeTokens(
          (s.words || [])
            .map((w) => cleanText(w))
            .filter((w) => w && w.toLowerCase() !== query.toLowerCase())
            .map((w, idx) => ({
              word: w,
              strength: (idx < 6 ? 'strongest' : 'strong') as WordStrength,
            }))
        );
        return {
          partOfSpeech: normalizePos(s.partOfSpeech || ''),
          meaning: cleanText(s.meaning || ''),
          synonyms: mode === 'synonyms' ? tokens : [],
          antonyms: mode === 'antonyms' ? tokens : [],
        };
      })
      .filter((s) => (mode === 'synonyms' ? s.synonyms.length > 0 : s.antonyms.length > 0));

    if (senses.length === 0) {
      return { source: null, error: `Google Gemini found no ${mode} for "${query}".`, prompt };
    }

    return {
      source: {
        id: 'gemini',
        name: 'Google Gemini',
        url: 'https://gemini.google.com/',
        resolvedWord: query,
        senses,
        prompt,
      },
      prompt,
    };
  } catch (err) {
    const formatted = formatGeminiError(err);
    if (!formatted.isApiKeyError) {
      console.warn(`Gemini thesaurus fallback failed: ${formatted.message}`);
    }
    return { source: null, error: formatted.message, prompt };
  }
}

async function fetchGeminiDefinition(
  aiClient: GoogleGenAI | null,
  query: string
): Promise<{ source: DefinitionSourceResult | null; error?: string; prompt: string }> {
  const prompt = buildGeminiDefinitionPrompt(query);
  if (!aiClient) {
    return { source: null, error: 'A Google Gemini API key is required.', prompt };
  }
  try {
    const interaction = await runWithTimeout(
      aiClient.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are a concise, accurate English dictionary covering standard vocabulary, idioms, phrases, and modern slang. Provide clear definitions and at least 3 natural example sentences showing the term in real context.',
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              entries: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    partOfSpeech: { type: 'string' },
                    senses: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          definition: { type: 'string' },
                          examples: {
                            type: 'array',
                            items: { type: 'string' },
                          },
                        },
                        required: ['definition', 'examples'],
                      },
                    },
                  },
                  required: ['partOfSpeech', 'senses'],
                },
              },
            },
            required: ['entries'],
          },
        },
      }),
      GEMINI_TIMEOUT_MS,
      'Google Gemini request timed out after 30 seconds.'
    );

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return { source: null, error: 'Google Gemini returned an empty response.', prompt };
    }
    const parsed = JSON.parse(raw) as {
      entries?: Array<{
        partOfSpeech?: string;
        senses?: Array<{ definition?: string; examples?: string[] }>;
      }>;
    };

    const entries: DefinitionEntry[] = (parsed.entries || [])
      .map((entry) => ({
        partOfSpeech: normalizePos(entry.partOfSpeech || '') || 'phrase',
        senses: (entry.senses || [])
          .filter((s) => cleanText(s.definition || ''))
          .map((s, idx) => ({
            number: String(idx + 1),
            definition: cleanText(s.definition || ''),
            examples: (s.examples || []).map((ex) => cleanText(ex)).filter(Boolean),
          })),
      }))
      .filter((e) => e.senses.length > 0);

    if (entries.length === 0) {
      return { source: null, error: `Google Gemini found no definitions for "${query}".`, prompt };
    }

    return {
      source: {
        id: 'gemini',
        name: 'Google Gemini',
        url: 'https://gemini.google.com/',
        resolvedWord: query,
        entries,
        prompt,
      },
      prompt,
    };
  } catch (err) {
    const formatted = formatGeminiError(err);
    if (!formatted.isApiKeyError) {
      console.warn(`Gemini definition fallback failed: ${formatted.message}`);
    }
    return { source: null, error: formatted.message, prompt };
  }
}

async function fetchGeminiExamples(
  aiClient: GoogleGenAI | null,
  query: string
): Promise<{ examples: string[]; prompt: string }> {
  const prompt = `Give at least 3 natural example sentences using "${query}".`;
  if (!aiClient) return { examples: [], prompt };
  try {
    const interaction = await runWithTimeout(
      aiClient.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'Provide 3 to 4 concise, varied, natural English sentences demonstrating how the word or phrase is used.',
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              examples: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['examples'],
          },
        },
      }),
      GEMINI_TIMEOUT_MS,
      'Google Gemini request timed out after 30 seconds.'
    );

    const raw = interaction.output_text?.trim();
    if (!raw) return { examples: [], prompt };
    const parsed = JSON.parse(raw) as { examples?: string[] };
    return {
      examples: (parsed.examples || []).map((e) => cleanText(e)).filter(Boolean).slice(0, 4),
      prompt,
    };
  } catch (err) {
    const formatted = formatGeminiError(err);
    if (!formatted.isApiKeyError) {
      console.warn(`Gemini examples fallback failed: ${formatted.message}`);
    }
    return { examples: [], prompt };
  }
}

function countThesaurusModeTokens(
  source: ThesaurusSourceResult,
  mode: 'synonyms' | 'antonyms'
): number {
  return source.senses.reduce(
    (sum, sense) => sum + (mode === 'synonyms' ? sense.synonyms.length : sense.antonyms.length),
    0
  );
}

function countDefinitionExamples(sources: DefinitionSourceResult[]): number {
  let count = 0;
  for (const s of sources) {
    for (const entry of s.entries) {
      for (const sense of entry.senses) {
        count += sense.examples.length;
      }
    }
    count += s.extraExamples?.length || 0;
  }
  return count;
}

  app.get('/api/thesaurus', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    const modeParam = String(req.query.mode || 'synonyms').toLowerCase();
    const mode: 'synonyms' | 'antonyms' = modeParam === 'antonyms' ? 'antonyms' : 'synonyms';

    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const { client: aiClient, hasKey: hasAiKey, usingUserKey } = resolveGenAiConfig(req);
    const cacheKey = `${mode}:${q.toLowerCase()}:${hasAiKey ? 'cfg' : 'noai'}`;
    if (!usingUserKey) {
      const cached = thesaurusCache.get(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
    }

    const encoded = encodeURIComponent(q.toLowerCase());
    const thesUrl = `https://www.thesaurus.com/browse/${encoded}`;
    const mwUrl = `https://www.merriam-webster.com/thesaurus/${encoded}`;

    const [thesOutcome, mwOutcome] = await Promise.allSettled([
      fetchWithTimeout(thesUrl, 7000).then(async (r) => {
        if (!r.ok) return { ok: false as const, status: r.status, url: r.url };
        return { ok: true as const, html: await r.text(), url: r.url };
      }),
      fetchWithTimeout(mwUrl, 7000).then(async (r) => {
        if (!r.ok) return { ok: false as const, status: r.status, url: r.url };
        return { ok: true as const, html: await r.text(), url: r.url };
      }),
    ]);

    let thesaurusResult: ThesaurusSourceResult = {
      id: 'thesaurus_com',
      name: 'Thesaurus.com',
      url: thesUrl,
      senses: [],
    };
    let mwResult: ThesaurusSourceResult = {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: mwUrl,
      senses: [],
    };
    const suggestions: string[] = [];

    if (thesOutcome.status === 'fulfilled' && thesOutcome.value.ok) {
      const parsed = parseThesaurusCom(thesOutcome.value.html, q, thesOutcome.value.url);
      thesaurusResult = parsed.result;
      suggestions.push(...parsed.suggestions);
    } else if (thesOutcome.status === 'rejected') {
      thesaurusResult.error = 'Could not reach Thesaurus.com';
    }

    if (mwOutcome.status === 'fulfilled' && mwOutcome.value.ok) {
      const parsed = parseMerriamWebsterThesaurus(mwOutcome.value.html, q, mwOutcome.value.url);
      mwResult = parsed.result;
      suggestions.push(...parsed.suggestions);
    } else if (mwOutcome.status === 'rejected') {
      mwResult.error = 'Could not reach Merriam-Webster';
    }

    // Order for standard sources is strictly Thesaurus.com first, Merriam-Webster second
    const sources: ThesaurusSourceResult[] = [thesaurusResult, mwResult];

    // Check if either primary source has results in the active mode for the exact term
    const hasExactPrimaryResults = [thesaurusResult, mwResult].some(
      (src) =>
        countThesaurusModeTokens(src, mode) > 0 && isExactWordMatch(src.resolvedWord, q)
    );

    if (!hasExactPrimaryResults) {
      const [{ source: geminiResult }, datamuseResult] = await Promise.all([
        fetchGeminiThesaurus(aiClient, q, mode),
        fetchDatamuseFallback(q),
      ]);
      if (datamuseResult && countThesaurusModeTokens(datamuseResult, mode) > 0) {
        sources.push(datamuseResult);
      } else {
        sources.push({
          id: 'datamuse',
          name: 'Datamuse (WordNet)',
          url: 'https://www.datamuse.com/',
          senses: [],
        });
      }
      if (geminiResult) {
        sources.unshift(geminiResult);
      }
    } else if (thesaurusResult.senses.length === 0 || mwResult.senses.length === 0) {
      const datamuseResult = await fetchDatamuseFallback(q);
      if (datamuseResult && countThesaurusModeTokens(datamuseResult, mode) > 0) {
        sources.push(datamuseResult);
      } else {
        sources.push({
          id: 'datamuse',
          name: 'Datamuse (WordNet)',
          url: 'https://www.datamuse.com/',
          senses: [],
        });
      }
    }

    // If no senses anywhere and no suggestions yet, fetch Datamuse spelling suggestions
    let finalSuggestions = Array.from(new Set(suggestions)).slice(0, 8);
    if (sources.every((s) => countThesaurusModeTokens(s, mode) === 0) && finalSuggestions.length === 0) {
      try {
        const sugRes = await fetchWithTimeout(
          `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=6`,
          3000
        );
        if (sugRes.ok) {
          const sugData = (await sugRes.json()) as Array<{ word: string }>;
          finalSuggestions = sugData
            .map((d) => d.word)
            .filter((w) => w.toLowerCase() !== q.toLowerCase());
        }
      } catch {
        // Ignore suggestion fallback failure
      }
    }

    const payload: ThesaurusResponse = {
      query: q,
      sources,
      suggestions: finalSuggestions,
    };

    if (!usingUserKey) {
      thesaurusCache.set(cacheKey, payload);
    }
    res.json(payload);
  });

  app.get('/api/definitions', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const { client: aiClient, hasKey: hasAiKey, usingUserKey } = resolveGenAiConfig(req);
    const cacheKey = `${q.toLowerCase()}:${hasAiKey ? 'cfg' : 'noai'}`;
    if (!usingUserKey) {
      const cached = definitionsCache.get(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
    }

    const encoded = encodeURIComponent(q.toLowerCase());
    const mwDictUrl = `https://www.merriam-webster.com/dictionary/${encoded}`;
    const dictComUrl = `https://www.dictionary.com/browse/${encoded}`;

    const [mwOutcome, dictOutcome, freeDictOutcome] = await Promise.allSettled([
      fetchWithTimeout(mwDictUrl, 7000).then(async (r) => {
        if (!r.ok) return { ok: false as const, status: r.status, url: r.url };
        return { ok: true as const, html: await r.text(), url: r.url };
      }),
      fetchWithTimeout(dictComUrl, 7000).then(async (r) => {
        if (!r.ok) return { ok: false as const, status: r.status, url: r.url };
        return { ok: true as const, html: await r.text(), url: r.url };
      }),
      fetchFreeDictionaryFallback(q),
    ]);

    let mwResult: DefinitionSourceResult = {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: mwDictUrl,
      entries: [],
    };
    let dictComResult: DefinitionSourceResult = {
      id: 'dictionary_com',
      name: 'Dictionary.com',
      url: dictComUrl,
      entries: [],
    };

    let phonetic: string | undefined;
    let audioUrl: string | undefined;
    const suggestions: string[] = [];

    if (mwOutcome.status === 'fulfilled' && mwOutcome.value.ok) {
      const parsed = parseMerriamWebsterDictionary(mwOutcome.value.html, mwOutcome.value.url);
      mwResult = parsed.result;
      phonetic = parsed.phonetic;
      audioUrl = parsed.audioUrl;
      suggestions.push(...parsed.suggestions);
    }

    if (dictOutcome.status === 'fulfilled' && dictOutcome.value.ok) {
      dictComResult = parseDictionaryCom(dictOutcome.value.html, dictOutcome.value.url);
    }

    const sources: DefinitionSourceResult[] = [mwResult, dictComResult];

    if (freeDictOutcome.status === 'fulfilled') {
      if (!phonetic && freeDictOutcome.value.phonetic) phonetic = freeDictOutcome.value.phonetic;
      if (!audioUrl && freeDictOutcome.value.audioUrl) audioUrl = freeDictOutcome.value.audioUrl;
      if (
        freeDictOutcome.value.source &&
        (mwResult.entries.length === 0 || dictComResult.entries.length === 0)
      ) {
        sources.push(freeDictOutcome.value.source);
      }
    }

    // Check if any source returned definitions for the exact term
    const hasExactDefinition = sources.some(
      (s) => s.entries.length > 0 && isExactWordMatch(s.resolvedWord, q)
    );

    let examplesSection: DefinitionsResponse['examplesSection'];

    if (!hasExactDefinition) {
      const { source: geminiDef } = await fetchGeminiDefinition(aiClient, q);
      if (geminiDef) {
        sources.unshift(geminiDef);
      }
    }

    // Ensure Definitions mode has examples (at least 3 if existing sources lack them)
    if (countDefinitionExamples(sources) < 3) {
      const { examples: geminiExamples, prompt } = await fetchGeminiExamples(aiClient, q);
      if (geminiExamples.length > 0) {
        examplesSection = {
          sourceName: 'Google Gemini',
          examples: geminiExamples,
          prompt,
        };
      }
    }

    let finalSuggestions = Array.from(new Set(suggestions)).slice(0, 8);
    if (sources.every((s) => s.entries.length === 0) && finalSuggestions.length === 0) {
      try {
        const sugRes = await fetchWithTimeout(
          `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=6`,
          3000
        );
        if (sugRes.ok) {
          const sugData = (await sugRes.json()) as Array<{ word: string }>;
          finalSuggestions = sugData.map((d) => d.word).filter((w) => w.toLowerCase() !== q.toLowerCase());
        }
      } catch {
        // Ignore
      }
    }

    const payload: DefinitionsResponse = {
      query: q,
      phonetic,
      audioUrl,
      sources,
      examplesSection,
      suggestions: finalSuggestions,
    };

    if (!usingUserKey) {
      definitionsCache.set(cacheKey, payload);
    }
    res.json(payload);
  });

  app.get('/api/thesaurus/stream', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    const modeParam = String(req.query.mode || 'synonyms').toLowerCase();
    const mode: 'synonyms' | 'antonyms' = modeParam === 'antonyms' ? 'antonyms' : 'synonyms';

    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const emit = (event: ThesaurusStreamEvent) => {
      if (closed || res.writableEnded) return;
      res.write(`${JSON.stringify(event)}\n`);
    };

    const { client: aiClient, hasKey: hasAiKey, usingUserKey } = resolveGenAiConfig(req);
    const cacheKey = `${mode}:${q.toLowerCase()}:${hasAiKey ? 'cfg' : 'noai'}`;
    if (!usingUserKey) {
      const cached = thesaurusCache.get(cacheKey);
      if (cached) {
        emit({ type: 'snapshot', data: cached });
        emit({ type: 'done' });
        res.end();
        return;
      }
    }

    const encoded = encodeURIComponent(q.toLowerCase());
    const thesUrl = `https://www.thesaurus.com/browse/${encoded}`;
    const mwUrl = `https://www.merriam-webster.com/thesaurus/${encoded}`;

    let thesaurusResult: ThesaurusSourceResult = {
      id: 'thesaurus_com',
      name: 'Thesaurus.com',
      url: thesUrl,
      senses: [],
    };
    let mwResult: ThesaurusSourceResult = {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: mwUrl,
      senses: [],
    };
    const suggestions: string[] = [];

    const thesPromise = fetchWithTimeout(thesUrl, 7000)
      .then(async (r) => {
        if (!r.ok) return thesaurusResult;
        const html = await r.text();
        const parsed = parseThesaurusCom(html, q, r.url);
        thesaurusResult = parsed.result;
        suggestions.push(...parsed.suggestions);
        return thesaurusResult;
      })
      .catch(() => {
        thesaurusResult = {
          ...thesaurusResult,
          error: 'Could not reach Thesaurus.com',
        };
        return thesaurusResult;
      })
      .then((result) => {
        emit({ type: 'source', source: result });
        return result;
      });

    const mwPromise = fetchWithTimeout(mwUrl, 7000)
      .then(async (r) => {
        if (!r.ok) return mwResult;
        const html = await r.text();
        const parsed = parseMerriamWebsterThesaurus(html, q, r.url);
        mwResult = parsed.result;
        suggestions.push(...parsed.suggestions);
        return mwResult;
      })
      .catch(() => {
        mwResult = {
          ...mwResult,
          error: 'Could not reach Merriam-Webster',
        };
        return mwResult;
      })
      .then((result) => {
        emit({ type: 'source', source: result });
        return result;
      });

    await Promise.all([thesPromise, mwPromise]);
    if (closed) {
      if (!res.writableEnded) res.end();
      return;
    }

    const sources: ThesaurusSourceResult[] = [thesaurusResult, mwResult];
    const hasExactPrimaryResults = sources.some(
      (src) =>
        countThesaurusModeTokens(src, mode) > 0 && isExactWordMatch(src.resolvedWord, q)
    );

    if (!hasExactPrimaryResults) {
      if (aiClient) {
        emit({
          type: 'pending',
          id: 'gemini',
          name: 'Google Gemini',
          url: 'https://gemini.google.com/',
          placement: 'first',
          prompt: buildGeminiThesaurusPrompt(q, mode),
        });
      } else {
        emit({ type: 'needs_ai_key', scope: 'results' });
      }

      const geminiPromise = aiClient
        ? fetchGeminiThesaurus(aiClient, q, mode).then(({ source: geminiResult, error: geminiError, prompt }) => {
            if (geminiResult) {
              sources.unshift(geminiResult);
              emit({ type: 'source', source: geminiResult, placement: 'first' });
            } else {
              const errSource: ThesaurusSourceResult = {
                id: 'gemini',
                name: 'Google Gemini',
                url: 'https://gemini.google.com/',
                senses: [],
                error: geminiError || 'Could not load Google Gemini results.',
                prompt,
              };
              sources.unshift(errSource);
              emit({ type: 'source', source: errSource, placement: 'first' });
            }
            return geminiResult;
          })
        : Promise.resolve(null);

      const datamusePromise = fetchDatamuseFallback(q).then((datamuseResult) => {
        if (datamuseResult && countThesaurusModeTokens(datamuseResult, mode) > 0) {
          sources.push(datamuseResult);
          emit({ type: 'source', source: datamuseResult, placement: 'end' });
        } else {
          const emptyDatamuse: ThesaurusSourceResult = {
            id: 'datamuse',
            name: 'Datamuse (WordNet)',
            url: 'https://www.datamuse.com/',
            senses: [],
          };
          sources.push(emptyDatamuse);
          emit({ type: 'source', source: emptyDatamuse, placement: 'end' });
        }
        return datamuseResult;
      });

      await Promise.all([geminiPromise, datamusePromise]);
    } else if (thesaurusResult.senses.length === 0 || mwResult.senses.length === 0) {
      const datamuseResult = await fetchDatamuseFallback(q);
      if (datamuseResult && countThesaurusModeTokens(datamuseResult, mode) > 0) {
        sources.push(datamuseResult);
        emit({ type: 'source', source: datamuseResult, placement: 'end' });
      } else {
        const emptyDatamuse: ThesaurusSourceResult = {
          id: 'datamuse',
          name: 'Datamuse (WordNet)',
          url: 'https://www.datamuse.com/',
          senses: [],
        };
        sources.push(emptyDatamuse);
        emit({ type: 'source', source: emptyDatamuse, placement: 'end' });
      }
    }

    if (closed) {
      if (!res.writableEnded) res.end();
      return;
    }

    let finalSuggestions = Array.from(new Set(suggestions)).slice(0, 8);
    if (sources.every((s) => countThesaurusModeTokens(s, mode) === 0) && finalSuggestions.length === 0) {
      try {
        const sugRes = await fetchWithTimeout(
          `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=6`,
          3000
        );
        if (sugRes.ok) {
          const sugData = (await sugRes.json()) as Array<{ word: string }>;
          finalSuggestions = sugData
            .map((d) => d.word)
            .filter((w) => w.toLowerCase() !== q.toLowerCase());
        }
      } catch {
        // Ignore suggestion fallback failure
      }
    }

    if (finalSuggestions.length > 0) {
      emit({ type: 'suggestions', suggestions: finalSuggestions });
    }

    const payload: ThesaurusResponse = {
      query: q,
      sources,
      suggestions: finalSuggestions,
    };

    const hasGeminiError = sources.some((s) => s.id === 'gemini' && Boolean(s.error));
    if (!hasGeminiError && !usingUserKey && !(!hasExactPrimaryResults && !aiClient)) {
      thesaurusCache.set(cacheKey, payload);
    }
    emit({ type: 'done' });
    if (!res.writableEnded) res.end();
  });

  app.get('/api/definitions/stream', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const emit = (event: DefinitionsStreamEvent) => {
      if (closed || res.writableEnded) return;
      res.write(`${JSON.stringify(event)}\n`);
    };

    const { client: aiClient, hasKey: hasAiKey, usingUserKey } = resolveGenAiConfig(req);
    const cacheKey = `${q.toLowerCase()}:${hasAiKey ? 'cfg' : 'noai'}`;
    if (!usingUserKey) {
      const cached = definitionsCache.get(cacheKey);
      if (cached) {
        emit({ type: 'snapshot', data: cached });
        emit({ type: 'done' });
        res.end();
        return;
      }
    }

    const encoded = encodeURIComponent(q.toLowerCase());
    const mwDictUrl = `https://www.merriam-webster.com/dictionary/${encoded}`;
    const dictComUrl = `https://www.dictionary.com/browse/${encoded}`;

    let mwResult: DefinitionSourceResult = {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: mwDictUrl,
      entries: [],
    };
    let dictComResult: DefinitionSourceResult = {
      id: 'dictionary_com',
      name: 'Dictionary.com',
      url: dictComUrl,
      entries: [],
    };

    let phonetic: string | undefined;
    let audioUrl: string | undefined;
    const suggestions: string[] = [];

    const mwPromise = fetchWithTimeout(mwDictUrl, 7000)
      .then(async (r) => {
        if (!r.ok) return mwResult;
        const html = await r.text();
        const parsed = parseMerriamWebsterDictionary(html, r.url);
        mwResult = parsed.result;
        if (parsed.phonetic) phonetic = parsed.phonetic;
        if (parsed.audioUrl) audioUrl = parsed.audioUrl;
        suggestions.push(...parsed.suggestions);
        return mwResult;
      })
      .catch(() => {
        mwResult = {
          ...mwResult,
          error: 'Could not reach Merriam-Webster',
        };
        return mwResult;
      })
      .then((result) => {
        emit({ type: 'source', source: result, phonetic, audioUrl });
        return result;
      });

    const dictPromise = fetchWithTimeout(dictComUrl, 7000)
      .then(async (r) => {
        if (!r.ok) return dictComResult;
        const html = await r.text();
        dictComResult = parseDictionaryCom(html, r.url);
        return dictComResult;
      })
      .catch(() => {
        dictComResult = {
          ...dictComResult,
          error: 'Could not reach Dictionary.com',
        };
        return dictComResult;
      })
      .then((result) => {
        emit({ type: 'source', source: result });
        return result;
      });

    const freeDictPromise = fetchFreeDictionaryFallback(q);

    await Promise.all([mwPromise, dictPromise]);
    if (closed) {
      if (!res.writableEnded) res.end();
      return;
    }

    const sources: DefinitionSourceResult[] = [mwResult, dictComResult];

    if (
      mwResult.entries.length === 0 ||
      dictComResult.entries.length === 0 ||
      !phonetic
    ) {
      const freeDictOutcome = await freeDictPromise;
      if (closed) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (!phonetic && freeDictOutcome.phonetic) phonetic = freeDictOutcome.phonetic;
      if (!audioUrl && freeDictOutcome.audioUrl) audioUrl = freeDictOutcome.audioUrl;
      if (mwResult.entries.length === 0 || dictComResult.entries.length === 0) {
        const freeDictSource: DefinitionSourceResult = freeDictOutcome.source || {
          id: 'free_dictionary',
          name: 'Wiktionary (Free Dictionary)',
          url: `https://en.wiktionary.org/wiki/${encodeURIComponent(q)}`,
          entries: [],
        };
        sources.push(freeDictSource);
        emit({
          type: 'source',
          source: freeDictSource,
          phonetic,
          audioUrl,
          placement: 'end',
        });
      }
    }

    const hasExactDefinition = sources.some(
      (s) => s.entries.length > 0 && isExactWordMatch(s.resolvedWord, q)
    );

    let examplesSection: DefinitionsResponse['examplesSection'];

    if (!hasExactDefinition) {
      if (aiClient) {
        emit({
          type: 'pending',
          id: 'gemini',
          name: 'Google Gemini',
          url: 'https://gemini.google.com/',
          placement: 'first',
          prompt: buildGeminiDefinitionPrompt(q),
        });
        const { source: geminiDef, error: geminiError, prompt } = await fetchGeminiDefinition(aiClient, q);
        if (geminiDef) {
          sources.unshift(geminiDef);
          emit({ type: 'source', source: geminiDef, placement: 'first' });
        } else {
          const errSource: DefinitionSourceResult = {
            id: 'gemini',
            name: 'Google Gemini',
            url: 'https://gemini.google.com/',
            entries: [],
            error: geminiError || 'Could not load Google Gemini results.',
            prompt,
          };
          sources.unshift(errSource);
          emit({ type: 'source', source: errSource, placement: 'first' });
        }
      } else {
        emit({ type: 'needs_ai_key', scope: 'results' });
      }
    }

    if (closed) {
      if (!res.writableEnded) res.end();
      return;
    }

    if (countDefinitionExamples(sources) < 3 && aiClient) {
      emit({ type: 'pending_examples', sourceName: 'Google Gemini' });
      const { examples: geminiExamples, prompt } = await fetchGeminiExamples(aiClient, q);
      if (geminiExamples.length > 0) {
        examplesSection = {
          sourceName: 'Google Gemini',
          examples: geminiExamples,
          prompt,
        };
      }
      emit({ type: 'examples', examplesSection });
    }

    if (closed) {
      if (!res.writableEnded) res.end();
      return;
    }

    let finalSuggestions = Array.from(new Set(suggestions)).slice(0, 8);
    if (sources.every((s) => s.entries.length === 0) && finalSuggestions.length === 0) {
      try {
        const sugRes = await fetchWithTimeout(
          `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=6`,
          3000
        );
        if (sugRes.ok) {
          const sugData = (await sugRes.json()) as Array<{ word: string }>;
          finalSuggestions = sugData.map((d) => d.word).filter((w) => w.toLowerCase() !== q.toLowerCase());
        }
      } catch {
        // Ignore
      }
    }

    if (finalSuggestions.length > 0) {
      emit({ type: 'suggestions', suggestions: finalSuggestions });
    }

    const payload: DefinitionsResponse = {
      query: q,
      phonetic,
      audioUrl,
      sources,
      examplesSection,
      suggestions: finalSuggestions,
    };

    const hasGeminiError = sources.some((s) => s.id === 'gemini' && Boolean(s.error));
    if (!hasGeminiError && !usingUserKey && !(!hasExactDefinition && !aiClient)) {
      definitionsCache.set(cacheKey, payload);
    }
    emit({ type: 'done' });
    if (!res.writableEnded) res.end();
  });

  app.get('/api/thesaurus/more', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const datamuseResult = await fetchDatamuseFallback(q);
    const source: ThesaurusSourceResult = datamuseResult || {
      id: 'datamuse',
      name: 'Datamuse (WordNet)',
      url: 'https://www.datamuse.com/',
      senses: [],
    };
    res.json({ sources: [source], hasMore: false });
  });

  app.get('/api/definitions/more', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const outcome = await fetchFreeDictionaryFallback(q);
    const source: DefinitionSourceResult = outcome.source || {
      id: 'free_dictionary',
      name: 'Wiktionary (Free Dictionary)',
      url: `https://en.wiktionary.org/wiki/${encodeURIComponent(q)}`,
      entries: [],
    };
    res.json({
      sources: [source],
      phonetic: outcome.phonetic,
      audioUrl: outcome.audioUrl,
      hasMore: false,
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json({ hasConfigKey: Boolean(serverGeminiApiKey) });
  });

  app.get('/api/thesaurus/gemini', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    const modeParam = String(req.query.mode || 'synonyms').toLowerCase();
    const mode: 'synonyms' | 'antonyms' = modeParam === 'antonyms' ? 'antonyms' : 'synonyms';

    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const { client: aiClient } = resolveGenAiConfig(req);
    if (!aiClient) {
      res.status(401).json({
        source: null,
        error: 'A Google Gemini API key is required.',
        prompt: buildGeminiThesaurusPrompt(q, mode),
        requiresApiKey: true,
      });
      return;
    }

    const { source, error, prompt } = await fetchGeminiThesaurus(aiClient, q, mode);
    res.json({ source, error, prompt });
  });

  app.get('/api/definitions/gemini', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const { client: aiClient } = resolveGenAiConfig(req);
    if (!aiClient) {
      res.status(401).json({
        source: null,
        error: 'A Google Gemini API key is required.',
        prompt: buildGeminiDefinitionPrompt(q),
        requiresApiKey: true,
      });
      return;
    }

    const { source, error, prompt } = await fetchGeminiDefinition(aiClient, q);
    res.json({ source, error, prompt });
  });

  app.get('/favicon.ico', (_req, res, next) => {
    const publicFavicon = path.resolve(__dirname, 'public', 'favicon.ico');
    if (fs.existsSync(publicFavicon)) {
      res.sendFile(publicFavicon);
      return;
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer();
