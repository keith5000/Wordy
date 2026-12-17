import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import * as cheerio from 'cheerio';
import type {
  DefinitionEntry,
  DefinitionSense,
  DefinitionSourceResult,
  DefinitionsResponse,
  ThesaurusResponse,
  ThesaurusSense,
  ThesaurusSourceResult,
  WordStrength,
  WordToken,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

  return {
    result: {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: finalUrl,
      resolvedWord: query,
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
          if (ex && examples.length < 2) examples.push(ex);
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
            if (ex && examples.length < 2) examples.push(ex);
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

  if (entries.length === 0) {
    $('.spelling-suggestions a, .spelling-suggestion a').each((_, a) => {
      const text = cleanText($(a).text());
      if (text) suggestions.push(text);
    });
  }

  return {
    result: {
      id: 'merriam_webster',
      name: 'Merriam-Webster',
      url: finalUrl,
      entries,
    },
    suggestions: Array.from(new Set(suggestions)).slice(0, 8),
    phonetic: globalPhonetic || undefined,
    audioUrl: audioUrl || undefined,
  };
}

function parseDictionaryCom(html: string, finalUrl: string): DefinitionSourceResult {
  const $ = cheerio.load(html);
  const entries: DefinitionEntry[] = [];
  const seenPos = new Set<string>();

  $('section[data-type="word-definitions"] > div, [data-type="word-definition-content"]').each((_, secEl) => {
    const sec = $(secEl);
    const posRaw = cleanText(sec.find('.luna-pos, h3, [class*="pos"]').first().text());
    const pos = normalizePos(posRaw.split(',')[0] || '');

    const senses: DefinitionSense[] = [];
    sec.find('ol > li').each((idx, liEl) => {
      const li = $(liEl);
      const clone = li.clone();
      const examples: string[] = [];
      clone.find('.luna-example, [class*="example"]').each((__, exEl) => {
        const ex = cleanText($(exEl).text());
        if (ex) examples.push(ex);
      });
      clone.find('.luna-example, [class*="example"], [class*="synonym"]').remove();
      const defText = cleanText(clone.text()).replace(/^\d+\.\s*/, '');
      if (defText && senses.length < 10) {
        senses.push({
          number: String(idx + 1),
          definition: defText,
          examples: examples.slice(0, 2),
        });
      }
    });

    if (senses.length > 0 && !seenPos.has(pos + senses[0].definition)) {
      seenPos.add(pos + senses[0].definition);
      entries.push({
        partOfSpeech: pos || 'definition',
        senses,
      });
    }
  });

  // Fallback on <ol> blocks if structure differs
  if (entries.length === 0) {
    $('ol')
      .slice(0, 4)
      .each((__, olEl) => {
        const ol = $(olEl);
        const prevPos = normalizePos(ol.prevAll('h2, h3, span, div').first().text().split(/\s+/)[0] || '');
        const senses: DefinitionSense[] = [];
        ol.children('li')
          .slice(0, 8)
          .each((idx, liEl) => {
            const text = cleanText($(liEl).text());
            if (text && text.length > 3 && !text.toLowerCase().includes('cookie')) {
              senses.push({
                number: String(idx + 1),
                definition: text,
                examples: [],
              });
            }
          });
        if (senses.length > 0) {
          entries.push({
            partOfSpeech: prevPos || 'definition',
            senses,
          });
        }
      });
  }

  return {
    id: 'dictionary_com',
    name: 'Dictionary.com',
    url: finalUrl,
    entries,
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

  app.get('/api/thesaurus', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const cacheKey = q.toLowerCase();
    const cached = thesaurusCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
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

    // Order is strictly Thesaurus.com first, Merriam-Webster second
    const sources: ThesaurusSourceResult[] = [thesaurusResult, mwResult];

    // If either primary source returned 0 senses (e.g. multi-word phrase or specialized word),
    // supplement with Datamuse (WordNet) as a 3rd source.
    if (thesaurusResult.senses.length === 0 || mwResult.senses.length === 0) {
      const datamuseResult = await fetchDatamuseFallback(q);
      if (datamuseResult) {
        sources.push(datamuseResult);
      }
    }

    // If no senses anywhere and no suggestions yet, fetch Datamuse spelling suggestions
    let finalSuggestions = Array.from(new Set(suggestions)).slice(0, 8);
    if (sources.every((s) => s.senses.length === 0) && finalSuggestions.length === 0) {
      try {
        const sugRes = await fetchWithTimeout(
          `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=6`,
          3000
        );
        if (sugRes.ok) {
          const sugData = (await sugRes.json()) as Array<{ word: string }>;
          finalSuggestions = sugData.map((d) => d.word).filter((w) => w.toLowerCase() !== cacheKey);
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

    thesaurusCache.set(cacheKey, payload);
    res.json(payload);
  });

  app.get('/api/definitions', async (req, res) => {
    const q = cleanText(String(req.query.q || ''));
    if (!q) {
      res.status(400).json({ error: 'Missing query parameter q' });
      return;
    }

    const cacheKey = q.toLowerCase();
    const cached = definitionsCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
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

    let finalSuggestions = Array.from(new Set(suggestions)).slice(0, 8);
    if (sources.every((s) => s.entries.length === 0) && finalSuggestions.length === 0) {
      try {
        const sugRes = await fetchWithTimeout(
          `https://api.datamuse.com/sug?s=${encodeURIComponent(q)}&max=6`,
          3000
        );
        if (sugRes.ok) {
          const sugData = (await sugRes.json()) as Array<{ word: string }>;
          finalSuggestions = sugData.map((d) => d.word).filter((w) => w.toLowerCase() !== cacheKey);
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
      suggestions: finalSuggestions,
    };

    definitionsCache.set(cacheKey, payload);
    res.json(payload);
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
