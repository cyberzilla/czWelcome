import { isSafeHttpUrl } from '../../core/storage';
import {
  getDefaultQuotesUrlForLocale,
  isQuranicQuotesUrl,
  resolveQuotesEndpointUrl,
} from '../../core/types';
import type { AppSettings, Locale, StorageAdapter } from '../../core/types';
import { getDailyQuote } from './quotes';

export { isQuranicQuotesUrl, resolveQuotesEndpointUrl };

export const QUOTES_CACHE_KEY = 'czw_quotes_cache_v1';

export interface QuoteItem {
  text: string;
  author: string;
}

interface QuotesCacheEntry {
  quotes: QuoteItem[];
  fetchedAt: number;
}

type StoredQuotesCache =
  | { url: string; quotes: QuoteItem[]; fetchedAt: number }
  | { byUrl: Record<string, QuotesCacheEntry> };

export function getEffectiveQuotesUrl(
  quotesSettings: Pick<AppSettings['quotes'], 'remoteUrl'>,
  locale: Locale,
): string {
  const raw = quotesSettings.remoteUrl.trim();
  if (!raw) return getDefaultQuotesUrlForLocale(locale);
  return resolveQuotesEndpointUrl(raw, locale);
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCustomQuotesText(raw: string): QuoteItem[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const pipeIdx = line.indexOf('|');
      if (pipeIdx > 0) {
        return {
          text: line.slice(0, pipeIdx).trim(),
          author: line.slice(pipeIdx + 1).trim(),
        };
      }
      return { text: line, author: '' };
    })
    .filter((q) => q.text.length > 0);
}

function extractObjectQuote(item: unknown): QuoteItem | null {
  if (typeof item === 'string') {
    const clean = item.trim();
    return clean ? { text: clean, author: '' } : null;
  }
  if (typeof item !== 'object' || item === null) return null;
  const obj = item as Record<string, unknown>;
  const rawText = obj.text ?? obj.quotes ?? obj.quote ?? obj.content ?? obj.q ?? obj.body;
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  const rawAuthor = obj.author ?? obj.reference ?? obj.by ?? obj.a ?? obj.source ?? '';
  return {
    text: rawText.trim(),
    author: typeof rawAuthor === 'string' ? rawAuthor.trim() : '',
  };
}

export function parseQuotesPayload(rawText: string): QuoteItem[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : typeof parsed === 'object' && parsed !== null
          ? ((parsed as { quotes?: unknown[]; data?: unknown[]; items?: unknown[] }).quotes ??
            (parsed as { data?: unknown[] }).data ??
            (parsed as { items?: unknown[] }).items ??
            [parsed])
          : [];
      const extracted = list.map(extractObjectQuote).filter((q): q is QuoteItem => q !== null);
      if (extracted.length > 0) return extracted;
    } catch {
      // Fall through to CSV / line parsing
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  // Detect CSV when header contains quote/text or lines use quoted commas
  const firstCells = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasCsvHeader =
    firstCells.length >= 2 &&
    (firstCells[0].includes('quote') || firstCells[0].includes('text'));

  if (hasCsvHeader || lines[0].includes('",')) {
    const startIdx = hasCsvHeader ? 1 : 0;
    const csvQuotes: QuoteItem[] = [];
    for (let i = startIdx; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const text = cells[0]?.trim();
      const author = cells[1]?.trim() ?? '';
      if (text) csvQuotes.push({ text, author });
    }
    if (csvQuotes.length > 0) return csvQuotes;
  }

  return parseCustomQuotesText(trimmed);
}

function isAutomatedTestRuntime(): boolean {
  const metaEnv = (import.meta as unknown as { env?: { MODE?: string } }).env;
  if (metaEnv?.MODE === 'test') return true;
  return typeof navigator !== 'undefined' && /\bjsdom\b/i.test(navigator.userAgent);
}

function normalizeQuotesCacheMap(raw: StoredQuotesCache | null): Record<string, QuotesCacheEntry> {
  if (!raw || typeof raw !== 'object') return {};
  if ('byUrl' in raw && raw.byUrl && typeof raw.byUrl === 'object') {
    return { ...raw.byUrl };
  }
  if ('url' in raw && typeof raw.url === 'string' && Array.isArray(raw.quotes)) {
    return {
      [raw.url]: {
        quotes: raw.quotes,
        fetchedAt: typeof raw.fetchedAt === 'number' ? raw.fetchedAt : 0,
      },
    };
  }
  return {};
}

export async function fetchQuotesFromUrl(
  url: string,
  storage: StorageAdapter,
  fetchImpl?: typeof fetch,
  locale: Locale = 'en',
): Promise<{ ok: true; quotes: QuoteItem[] } | { ok: false; error: string }> {
  const resolvedUrl = resolveQuotesEndpointUrl(url, locale);
  if (!isSafeHttpUrl(resolvedUrl)) {
    return { ok: false, error: 'Invalid URL scheme (must be http:// or https://)' };
  }

  if (!fetchImpl && isAutomatedTestRuntime()) {
    return { ok: false, error: 'Could not load remote quotes' };
  }

  const doFetch = fetchImpl ?? fetch;

  try {
    const res = await doFetch(resolvedUrl);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    const quotes = parseQuotesPayload(text);
    if (quotes.length === 0) {
      return { ok: false, error: 'No quotes found in URL response' };
    }
    const existingRaw = await storage.get<StoredQuotesCache | null>(QUOTES_CACHE_KEY, null);
    const byUrl = normalizeQuotesCacheMap(existingRaw);
    byUrl[resolvedUrl] = {
      quotes,
      fetchedAt: Date.now(),
    };
    await storage.set(QUOTES_CACHE_KEY, { byUrl });
    return { ok: true, quotes };
  } catch {
    const cachedRaw = await storage.get<StoredQuotesCache | null>(QUOTES_CACHE_KEY, null);
    const byUrl = normalizeQuotesCacheMap(cachedRaw);
    const entry = byUrl[resolvedUrl];
    if (entry && Array.isArray(entry.quotes) && entry.quotes.length > 0) {
      return { ok: true, quotes: entry.quotes };
    }
    return { ok: false, error: 'Could not load remote quotes' };
  }
}

let tabQuoteNonce: number | null = null;
function getSessionQuoteNonce(): number {
  if (tabQuoteNonce === null) {
    tabQuoteNonce = Math.floor(Math.random() * 10_000);
  }
  return tabQuoteNonce;
}

export function selectQuoteForDisplay(
  quotesSettings: AppSettings['quotes'],
  remoteQuotes: QuoteItem[],
  locale: Locale,
  offset: number,
  now: Date = new Date(),
): QuoteItem | null {
  let pool: QuoteItem[] = [];
  if (quotesSettings.source === 'custom') {
    pool = parseCustomQuotesText(quotesSettings.customQuotesText);
    if (pool.length === 0) return null;
  } else if (quotesSettings.source === 'url') {
    pool = remoteQuotes;
    if (pool.length === 0) {
      if (!quotesSettings.remoteUrl.trim()) return null;
      return getDailyQuote(new Date(now.getTime() + offset * 86_400_000), locale);
    }
  }

  if (pool.length === 0) {
    const baseIndex =
      quotesSettings.rotation === 'hour'
        ? Math.floor(now.getTime() / 3_600_000)
        : quotesSettings.rotation === 'day'
          ? Math.floor(now.getTime() / 86_400_000)
          : getSessionQuoteNonce();
    const pseudoDate = new Date((baseIndex + offset) * 86_400_000);
    return getDailyQuote(pseudoDate, locale);
  }

  const slot =
    quotesSettings.rotation === 'hour'
      ? Math.floor(now.getTime() / 3_600_000) + offset
      : quotesSettings.rotation === 'day'
        ? Math.floor(now.getTime() / 86_400_000) + offset
        : getSessionQuoteNonce() + offset;

  return pool[Math.abs(slot) % pool.length];
}
