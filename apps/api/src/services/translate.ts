import type { LocalizedExtras } from '@spera-tea/shared';
import type { Logger } from '../lib/logger.js';
import { SEED_TEA_ITEMS } from '../seed/data.js';

/**
 * English → Sinhala / Tamil for menu names and descriptions (docs/menu-images.md#automatic-translation).
 *
 * 1. A built-in dictionary: the seeded menu (names and descriptions with their reviewed translations) plus
 *    a few common drink words.
 * 2. Optionally the free MyMemory service (no key). Only the English menu text is sent, never anything about
 *    people.
 * 3. If both fail, nothing: the app then shows the English text, so saving never breaks.
 */
export type TargetLanguage = 'si' | 'ta';

export interface Translator {
  /** The text in `lang`, or null when it could not be translated. */
  translate(text: string, lang: TargetLanguage): Promise<string | null>;
}

const normalise = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

const EXTRA_TERMS: Record<string, { si: string; ta: string }> = {
  tea: { si: 'තේ', ta: 'தேநீர்' },
  coffee: { si: 'කෝපි', ta: 'காபி' },
  milk: { si: 'කිරි', ta: 'பால்' },
  'hot water': { si: 'උණු වතුර', ta: 'வெந்நீர்' },
  'ginger tea': { si: 'ඉඟුරු තේ', ta: 'இஞ்சி தேநீர்' },
  'lemon tea': { si: 'ලෙමන් තේ', ta: 'எலுமிச்சை தேநீர்' },
};

function buildDictionary(): Map<string, { si?: string; ta?: string }> {
  const dict = new Map<string, { si?: string; ta?: string }>();
  for (const [en, t] of Object.entries(EXTRA_TERMS)) dict.set(normalise(en), t);
  for (const item of SEED_TEA_ITEMS) {
    if (item.nameI18n) dict.set(normalise(item.name), item.nameI18n);
    if (item.description && item.descriptionI18n) dict.set(normalise(item.description), item.descriptionI18n);
  }
  return dict;
}

const DICTIONARY = buildDictionary();

export function fromDictionary(text: string, lang: TargetLanguage): string | null {
  return DICTIONARY.get(normalise(text))?.[lang]?.trim() || null;
}

/** MyMemory's limit per request is 500 bytes; longer text is left in English. */
const MYMEMORY_MAX_BYTES = 500;
const ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };

export interface MyMemoryOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** One call to the free MyMemory service; null on any failure, quota message or untranslated echo. */
export async function fromMyMemory(text: string, lang: TargetLanguage, opts: MyMemoryOptions = {}): Promise<string | null> {
  if (Buffer.byteLength(text, 'utf8') > MYMEMORY_MAX_BYTES) return null;
  const url = `https://api.mymemory.translated.net/get?${new URLSearchParams({ q: text, langpair: `en|${lang}` })}`;
  const res = await (opts.fetch ?? fetch)(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 4000) });
  if (!res.ok) return null;
  const body = (await res.json()) as { responseStatus?: number | string; responseData?: { translatedText?: unknown } };
  const raw = body.responseData?.translatedText;
  if (Number(body.responseStatus) !== 200 || typeof raw !== 'string') return null;
  const out = raw.replace(/&(amp|quot|#39|lt|gt);/g, (m) => ENTITIES[m] ?? m).trim();
  // The service answers quota and error notices in English, or echoes text it could not translate.
  if (!out || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(out) || normalise(out) === normalise(text)) return null;
  return out;
}

export function createTranslator(service: 'mymemory' | 'off', logger: Logger, opts: MyMemoryOptions = {}): Translator {
  return {
    async translate(text, lang) {
      const known = fromDictionary(text, lang);
      if (known || service === 'off' || !text.trim()) return known;
      try {
        return await fromMyMemory(text, lang, opts);
      } catch (err) {
        // The menu text is not personal; log only the reason, and fall back to English.
        logger.warn('menu translation failed', { lang, reason: err instanceof Error ? err.name : 'unknown' });
        return null;
      }
    },
  };
}

/** Sinhala and Tamil for one English text; empty when nothing could be translated. */
export async function translateBoth(translator: Translator, text: string): Promise<LocalizedExtras> {
  const [si, ta] = await Promise.all([translator.translate(text, 'si'), translator.translate(text, 'ta')]);
  return { ...(si ? { si } : {}), ...(ta ? { ta } : {}) };
}
