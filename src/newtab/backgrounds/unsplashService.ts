import { isSafeHttpUrl } from '../../core/storage';
import type { AppSettings, StorageAdapter, UnsplashCollection } from '../../core/types';
import { UNSPLASH_CURATED_PHOTOS } from './curatedCatalog';
import type { UnsplashPhoto } from './curatedCatalog';

export { UNSPLASH_CURATED_PHOTOS };
export type { UnsplashPhoto };

export const UNSPLASH_CACHE_KEY = 'czw_unsplash_cache_v1';
export const UNSPLASH_LIVE_POOL_KEY = 'czw_unsplash_live_pool_v1';
export const UNSPLASH_DECK_KEY = 'czw_unsplash_deck_v1';

const LIVE_POOL_TTL_MS = 24 * 60 * 60 * 1000;
const API_POOL_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_SEEN_URLS = 240;
const MAX_LIVE_ITEMS_PER_SCOPE = 160;

export interface PhotoCredit {
  photographer: string;
  link: string;
}

export interface LivePhotoItem {
  url: string;
  credit: PhotoCredit;
}

interface UnsplashApiBatchCache {
  keySignature: string;
  items: LivePhotoItem[];
  fetchedAt: number;
}

interface LivePoolScope {
  items: LivePhotoItem[];
  nextPage: number;
  fetchedAt: number;
}

interface LivePoolCache {
  pools: Record<string, LivePoolScope>;
}

interface UnsplashDeckState {
  lastScope: string;
  lastSlotKey: string;
  lastImageUrl: string;
  lastCredit: PhotoCredit | null;
  seenUrls: string[];
}

const COLLECTION_SEARCH_TERMS: Record<UnsplashCollection, string[]> = {
  all: ['scenic nature landscape', 'mountain aurora', 'ocean sunset waves', 'modern architecture'],
  nature: ['forest landscape sunlight', 'waterfall greenery nature', 'autumn woods mist'],
  minimal: ['minimalist aesthetic', 'abstract shadow geometry', 'clean pastel wall'],
  mountains: ['mountain landscape peaks', 'alpine lake sunrise', 'snow mountain valley'],
  ocean: ['ocean waves coast', 'calm sea horizon', 'tropical turquoise beach'],
  night: ['night sky stars milky way', 'aurora borealis', 'starry sky mountain'],
  architecture: ['modern architecture facade', 'minimalist geometric building', 'glass skyscraper interior'],
};

const EMPTY_DECK: UnsplashDeckState = {
  lastScope: '',
  lastSlotKey: '',
  lastImageUrl: '',
  lastCredit: null,
  seenUrls: [],
};

const EMPTY_LIVE_POOL: LivePoolCache = { pools: {} };

export function parseCustomUrlList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => isSafeHttpUrl(line));
}

let tabPhotoNonce: number | null = null;
function getSessionTabNonce(): number {
  if (tabPhotoNonce === null) {
    tabPhotoNonce = Math.floor(Math.random() * 1_000_000);
  }
  return tabPhotoNonce;
}

function rotationSlot(
  rotation: AppSettings['background']['rotation'],
  indexOffset: number,
  now: Date,
): number {
  if (rotation === 'pause') return indexOffset;
  if (rotation === 'hour') {
    return Math.floor(now.getTime() / 3_600_000) + indexOffset;
  }
  if (rotation === 'day') {
    return Math.floor(now.getTime() / 86_400_000) + indexOffset;
  }
  return getSessionTabNonce() + indexOffset;
}

function isValidCredit(credit: unknown): credit is PhotoCredit {
  if (typeof credit !== 'object' || credit === null) return false;
  const c = credit as Partial<PhotoCredit>;
  return typeof c.photographer === 'string' && typeof c.link === 'string';
}

function isValidPhotoItem(item: unknown): item is LivePhotoItem {
  if (typeof item !== 'object' || item === null) return false;
  const v = item as Partial<LivePhotoItem>;
  return typeof v.url === 'string' && isSafeHttpUrl(v.url) && isValidCredit(v.credit);
}

function isValidApiBatchCache(value: unknown): value is UnsplashApiBatchCache {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<UnsplashApiBatchCache> & { imageUrl?: string; credit?: PhotoCredit };
  if (typeof v.keySignature !== 'string' || typeof v.fetchedAt !== 'number') return false;
  if (Array.isArray(v.items) && v.items.every(isValidPhotoItem)) return true;
  return typeof v.imageUrl === 'string' && isSafeHttpUrl(v.imageUrl) && isValidCredit(v.credit);
}

function normalizeApiBatch(
  raw: UnsplashApiBatchCache & { imageUrl?: string; credit?: PhotoCredit },
): UnsplashApiBatchCache {
  if (Array.isArray(raw.items)) return raw;
  return {
    keySignature: raw.keySignature,
    fetchedAt: raw.fetchedAt,
    items:
      raw.imageUrl && raw.credit ? [{ url: raw.imageUrl, credit: raw.credit }] : [],
  };
}

function isValidLivePoolCache(value: unknown): value is LivePoolCache {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<LivePoolCache>;
  if (typeof v.pools !== 'object' || v.pools === null || Array.isArray(v.pools)) return false;
  return Object.values(v.pools).every((scope) => {
    if (typeof scope !== 'object' || scope === null) return false;
    const s = scope as Partial<LivePoolScope>;
    return (
      Array.isArray(s.items) &&
      s.items.every(isValidPhotoItem) &&
      typeof s.nextPage === 'number' &&
      typeof s.fetchedAt === 'number'
    );
  });
}

function isValidDeckState(value: unknown): value is UnsplashDeckState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<UnsplashDeckState>;
  return (
    typeof v.lastScope === 'string' &&
    typeof v.lastSlotKey === 'string' &&
    typeof v.lastImageUrl === 'string' &&
    (v.lastCredit === null || isValidCredit(v.lastCredit)) &&
    Array.isArray(v.seenUrls) &&
    v.seenUrls.every((u) => typeof u === 'string')
  );
}

function toCuratedItems(collection: UnsplashCollection): LivePhotoItem[] {
  const photos =
    collection === 'all'
      ? UNSPLASH_CURATED_PHOTOS
      : UNSPLASH_CURATED_PHOTOS.filter((p) => p.collection === collection);
  const source = photos.length > 0 ? photos : UNSPLASH_CURATED_PHOTOS;
  return source.map((p) => ({
    url: p.url,
    credit: { photographer: p.photographer, link: p.profileUrl },
  }));
}

function dedupeItems(items: LivePhotoItem[]): LivePhotoItem[] {
  const seen = new Set<string>();
  const unique: LivePhotoItem[] = [];
  for (const item of items) {
    if (!isSafeHttpUrl(item.url) || seen.has(item.url)) continue;
    seen.add(item.url);
    unique.push(item);
  }
  return unique;
}

function pickUnseenItem(
  pool: LivePhotoItem[],
  seenUrls: string[],
  lastImageUrl: string,
  slot: number,
): LivePhotoItem {
  const deduped = dedupeItems(pool);
  const seenSet = new Set(seenUrls);
  let candidates = deduped.filter((item) => !seenSet.has(item.url) && item.url !== lastImageUrl);

  if (candidates.length === 0 && deduped.length > 1) {
    const recentSlice = seenUrls.slice(-Math.min(12, Math.floor(deduped.length / 2)));
    const recentSet = new Set([...recentSlice, lastImageUrl]);
    const older = deduped.filter((item) => !recentSet.has(item.url));
    if (older.length > 0) {
      candidates = older;
    }
  }

  if (candidates.length === 0) {
    candidates = deduped;
  }

  const hash = ((Math.abs(slot) + 1) * 2654435761) >>> 0;
  return candidates[hash % candidates.length];
}

async function persistDeckPick(
  storage: StorageAdapter,
  deck: UnsplashDeckState,
  scopeKey: string,
  slotKey: string,
  picked: LivePhotoItem,
): Promise<void> {
  const nextSeen = [...deck.seenUrls.filter((u) => u !== picked.url), picked.url].slice(
    -MAX_SEEN_URLS,
  );
  await storage.set(UNSPLASH_DECK_KEY, {
    lastScope: scopeKey,
    lastSlotKey: slotKey,
    lastImageUrl: picked.url,
    lastCredit: picked.credit,
    seenUrls: nextSeen,
  });
}

function parseOpenverseResults(results: unknown): LivePhotoItem[] {
  if (!Array.isArray(results)) return [];
  const items: LivePhotoItem[] = [];
  for (const raw of results) {
    const r = raw as {
      url?: string;
      width?: number;
      height?: number;
      creator?: string;
      foreign_landing_url?: string;
    };
    if (!r.url || !isSafeHttpUrl(r.url)) continue;
    const w = Number(r.width ?? 0);
    const h = Number(r.height ?? 0);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 900 || h < 500 || w <= h * 1.1) continue;
    if (w > 6000) continue; // Avoid oversized multi-megabyte archive BMP/RAW uploads
    const link =
      r.foreign_landing_url && isSafeHttpUrl(r.foreign_landing_url)
        ? r.foreign_landing_url
        : 'https://openverse.org';
    items.push({
      url: r.url,
      credit: {
        photographer: (r.creator || 'Openverse').trim().slice(0, 80),
        link,
      },
    });
  }
  return items;
}

function parsePicsumResults(results: unknown, seedOffset: number): LivePhotoItem[] {
  if (!Array.isArray(results)) return [];
  const landscape: LivePhotoItem[] = [];
  for (const raw of results) {
    const r = raw as {
      id?: string;
      author?: string;
      width?: number;
      height?: number;
      url?: string;
    };
    if (!r.id) continue;
    const w = Number(r.width ?? 0);
    const h = Number(r.height ?? 0);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1200 || h < 700 || w <= h * 1.1) continue;
    const imageUrl = `https://picsum.photos/id/${encodeURIComponent(String(r.id))}/1920/1080`;
    const link = r.url && isSafeHttpUrl(r.url) ? r.url : 'https://unsplash.com';
    landscape.push({
      url: imageUrl,
      credit: {
        photographer: (r.author || 'Unsplash Archive').trim().slice(0, 80),
        link,
      },
    });
  }
  // Spread selection across the 100-item page cleanly instead of returning one photographer's streak
  const picked: LivePhotoItem[] = [];
  const step = Math.max(1, Math.floor(landscape.length / 28));
  const start = Math.abs(seedOffset) % Math.max(1, step);
  for (let i = start; i < landscape.length && picked.length < 30; i += step) {
    picked.push(landscape[i]);
  }
  return picked;
}

async function fetchOpenverseBatch(
  term: string,
  page: number,
  fetchImpl: typeof fetch,
  preferStocksnap: boolean,
): Promise<LivePhotoItem[]> {
  const sourceParam = preferStocksnap ? '&source=stocksnap' : '';
  const url =
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(term)}` +
    `&aspect_ratio=wide&size=large${sourceParam}&page_size=20&page=${page}&mature=false`;
  try {
    const res = await fetchImpl(url);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: unknown };
    return parseOpenverseResults(json.results);
  } catch {
    return [];
  }
}

async function fetchPicsumBatch(page: number, fetchImpl: typeof fetch): Promise<LivePhotoItem[]> {
  const picsumPage = ((page - 1) % 10) + 1;
  try {
    const res = await fetchImpl(`https://picsum.photos/v2/list?page=${picsumPage}&limit=100`);
    if (!res.ok) return [];
    const json = (await res.json()) as unknown;
    return parsePicsumResults(json, page);
  } catch {
    return [];
  }
}

async function fetchKeylessLiveBatch(
  collection: UnsplashCollection,
  query: string,
  page: number,
  fetchImpl: typeof fetch,
): Promise<LivePhotoItem[]> {
  const trimmedQuery = query.trim();
  if (trimmedQuery) {
    const ovPage = ((page - 1) % 10) + 1;
    let items = await fetchOpenverseBatch(trimmedQuery, ovPage, fetchImpl, true);
    if (items.length < 5) {
      const broader = await fetchOpenverseBatch(trimmedQuery, ovPage, fetchImpl, false);
      items = dedupeItems([...items, ...broader]);
    }
    return items;
  }

  const terms = COLLECTION_SEARCH_TERMS[collection] ?? COLLECTION_SEARCH_TERMS.all;
  const term = terms[(page - 1) % terms.length];
  const ovPage = (Math.floor((page - 1) / terms.length) % 8) + 1;

  if (collection === 'all') {
    const [picsumRes, openverseRes] = await Promise.all([
      fetchPicsumBatch(page, fetchImpl),
      fetchOpenverseBatch(term, ovPage, fetchImpl, true),
    ]);
    // Interleave sources so topics & styles mix evenly
    const merged: LivePhotoItem[] = [];
    const maxLen = Math.max(picsumRes.length, openverseRes.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < openverseRes.length) merged.push(openverseRes[i]);
      if (i < picsumRes.length) merged.push(picsumRes[i]);
    }
    return dedupeItems(merged);
  }

  let items = await fetchOpenverseBatch(term, ovPage, fetchImpl, true);
  if (items.length < 5) {
    const broader = await fetchOpenverseBatch(term, ovPage, fetchImpl, false);
    items = dedupeItems([...items, ...broader]);
  }
  return items;
}

const inflightWarmups = new Map<string, Promise<LivePhotoItem[]>>();

async function refreshLivePoolScope(
  liveKey: string,
  collection: UnsplashCollection,
  query: string,
  storage: StorageAdapter,
  fetchImpl: typeof fetch,
  now: Date,
): Promise<LivePhotoItem[]> {
  const existing = inflightWarmups.get(liveKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const poolCache = await storage.get<LivePoolCache>(
        UNSPLASH_LIVE_POOL_KEY,
        EMPTY_LIVE_POOL,
        isValidLivePoolCache,
      );
      const currentScope = poolCache.pools[liveKey];
      const page = currentScope?.nextPage ?? 1;
      const freshItems = await fetchKeylessLiveBatch(collection, query, page, fetchImpl);
      if (freshItems.length === 0) {
        return currentScope?.items ?? [];
      }
      const merged = dedupeItems([...(currentScope?.items ?? []), ...freshItems]).slice(
        -MAX_LIVE_ITEMS_PER_SCOPE,
      );
      await storage.set(UNSPLASH_LIVE_POOL_KEY, {
        pools: {
          ...poolCache.pools,
          [liveKey]: {
            items: merged,
            nextPage: (page % 12) + 1,
            fetchedAt: now.getTime(),
          },
        },
      });
      return merged;
    } finally {
      inflightWarmups.delete(liveKey);
    }
  })();

  inflightWarmups.set(liveKey, task);
  return task;
}

function isAutomatedTestRuntime(): boolean {
  const metaEnv = (import.meta as unknown as { env?: { MODE?: string } }).env;
  if (metaEnv?.MODE === 'test') return true;
  return typeof navigator !== 'undefined' && /\bjsdom\b/i.test(navigator.userAgent);
}

export async function warmKeylessPhotoPool(
  background: AppSettings['background'],
  storage: StorageAdapter,
  options?: { fetchImpl?: typeof fetch; now?: Date },
): Promise<void> {
  if (background.kind !== 'unsplash' || background.unsplashAccessKey.trim()) return;
  if (!options?.fetchImpl && isAutomatedTestRuntime()) return;
  const now = options?.now ?? new Date();
  const query = background.unsplashQuery.trim();
  const liveKey = query ? `q:${query.toLowerCase()}` : `c:${background.unsplashCollection}`;

  const [poolCache, deck] = await Promise.all([
    storage.get<LivePoolCache>(UNSPLASH_LIVE_POOL_KEY, EMPTY_LIVE_POOL, isValidLivePoolCache),
    storage.get<UnsplashDeckState>(UNSPLASH_DECK_KEY, EMPTY_DECK, isValidDeckState),
  ]);

  const scope = poolCache.pools[liveKey];
  const stale = !scope || now.getTime() - scope.fetchedAt > LIVE_POOL_TTL_MS;
  const seenSet = new Set(deck.seenUrls);
  const unseenLiveCount = (scope?.items ?? []).filter((item) => !seenSet.has(item.url)).length;

  if (stale || unseenLiveCount < 8) {
    const fetchImpl = options?.fetchImpl ?? fetch;
    await refreshLivePoolScope(liveKey, background.unsplashCollection, query, storage, fetchImpl, now);
  }
}

function parseUnsplashApiResponse(payload: unknown): LivePhotoItem[] {
  const rawList = Array.isArray(payload) ? payload : [payload];
  const parsed: LivePhotoItem[] = [];
  for (const entry of rawList) {
    const p = entry as {
      urls?: { regular?: string; full?: string };
      user?: { name?: string; links?: { html?: string } };
    };
    const imageUrl = p?.urls?.regular ?? p?.urls?.full ?? '';
    if (!isSafeHttpUrl(imageUrl)) continue;
    parsed.push({
      url: imageUrl,
      credit: {
        photographer: p.user?.name || 'Unsplash',
        link:
          p.user?.links?.html && isSafeHttpUrl(p.user.links.html)
            ? p.user.links.html
            : 'https://unsplash.com',
      },
    });
  }
  return parsed;
}

export async function resolveActivePhoto(
  background: AppSettings['background'],
  storage: StorageAdapter,
  options?: { fetchImpl?: typeof fetch; now?: Date; forceRefresh?: boolean },
): Promise<{ imageUrl: string | null; credit: PhotoCredit | null; error: string | null }> {
  const now = options?.now ?? new Date();

  if (background.kind === 'url') {
    const urls = parseCustomUrlList(background.customUrl);
    if (urls.length === 0) {
      return { imageUrl: null, credit: null, error: null };
    }
    const slot = rotationSlot(background.rotation, background.unsplashIndex, now);
    const chosen = urls[Math.abs(slot) % urls.length];
    return { imageUrl: chosen, credit: null, error: null };
  }

  if (background.kind !== 'unsplash') {
    return { imageUrl: null, credit: null, error: null };
  }

  const curatedPool = toCuratedItems(background.unsplashCollection);
  const slot = rotationSlot(background.rotation, background.unsplashIndex, now);
  const query = background.unsplashQuery.trim();
  const accessKey = background.unsplashAccessKey.trim();
  const scopeKey = accessKey
    ? `api:${query.toLowerCase() || background.unsplashCollection}`
    : `curated:${background.unsplashCollection}:${query.toLowerCase()}`;
  const slotKey = `${background.rotation}:${slot}`;

  const deck = await storage.get<UnsplashDeckState>(
    UNSPLASH_DECK_KEY,
    EMPTY_DECK,
    isValidDeckState,
  );

  if (
    !options?.forceRefresh &&
    deck.lastScope === scopeKey &&
    deck.lastSlotKey === slotKey &&
    isSafeHttpUrl(deck.lastImageUrl)
  ) {
    return { imageUrl: deck.lastImageUrl, credit: deck.lastCredit, error: null };
  }

  // Official Unsplash API branch (when Access Key is supplied)
  if (accessKey) {
    const apiQuery = query || (background.unsplashCollection === 'all' ? 'landscape nature' : background.unsplashCollection);
    const apiSig = `api:${apiQuery.toLowerCase()}`;
    const cachedRaw = await storage.get<UnsplashApiBatchCache | null>(
      UNSPLASH_CACHE_KEY,
      null,
      isValidApiBatchCache,
    );
    const cachedBatch = cachedRaw ? normalizeApiBatch(cachedRaw) : null;
    const isFresh =
      cachedBatch !== null &&
      cachedBatch.keySignature === apiSig &&
      now.getTime() - cachedBatch.fetchedAt < API_POOL_TTL_MS;
    const seenSet = new Set(deck.seenUrls);
    const unseenApi = isFresh
      ? cachedBatch.items.filter((item) => !seenSet.has(item.url) && item.url !== deck.lastImageUrl)
      : [];

    if (!options?.forceRefresh && unseenApi.length > 0) {
      const picked = pickUnseenItem(cachedBatch!.items, deck.seenUrls, deck.lastImageUrl, slot);
      await persistDeckPick(storage, deck, scopeKey, slotKey, picked);
      return { imageUrl: picked.url, credit: picked.credit, error: null };
    }

    const fetchImpl = options?.fetchImpl ?? fetch;
    try {
      const url = `https://api.unsplash.com/photos/random?count=30&query=${encodeURIComponent(apiQuery)}&orientation=landscape&content_filter=high`;
      const res = await fetchImpl(url, {
        headers: { Authorization: `Client-ID ${accessKey}` },
      });
      if (!res.ok) {
        const fallbackPick = pickUnseenItem(curatedPool, deck.seenUrls, deck.lastImageUrl, slot);
        await persistDeckPick(storage, deck, scopeKey, slotKey, fallbackPick);
        return {
          imageUrl: fallbackPick.url,
          credit: fallbackPick.credit,
          error: `Unsplash HTTP ${res.status}`,
        };
      }
      const items = parseUnsplashApiResponse(await res.json());
      if (items.length === 0) {
        const fallbackPick = pickUnseenItem(curatedPool, deck.seenUrls, deck.lastImageUrl, slot);
        await persistDeckPick(storage, deck, scopeKey, slotKey, fallbackPick);
        return {
          imageUrl: fallbackPick.url,
          credit: fallbackPick.credit,
          error: 'Invalid Unsplash image payload',
        };
      }
      await storage.set(UNSPLASH_CACHE_KEY, {
        keySignature: apiSig,
        items,
        fetchedAt: now.getTime(),
      });
      const picked = pickUnseenItem(items, deck.seenUrls, deck.lastImageUrl, slot);
      await persistDeckPick(storage, deck, scopeKey, slotKey, picked);
      return { imageUrl: picked.url, credit: picked.credit, error: null };
    } catch {
      const fallbackPick = pickUnseenItem(curatedPool, deck.seenUrls, deck.lastImageUrl, slot);
      await persistDeckPick(storage, deck, scopeKey, slotKey, fallbackPick);
      return {
        imageUrl: fallbackPick.url,
        credit: fallbackPick.credit,
        error: 'Unsplash network unavailable',
      };
    }
  }

  // Keyless branch: curated Unsplash pool + cached/live keyless discovery
  const liveKey = query ? `q:${query.toLowerCase()}` : `c:${background.unsplashCollection}`;
  const poolCache = await storage.get<LivePoolCache>(
    UNSPLASH_LIVE_POOL_KEY,
    EMPTY_LIVE_POOL,
    isValidLivePoolCache,
  );
  let liveItems = poolCache.pools[liveKey]?.items ?? [];

  const fetchImpl = options?.fetchImpl ?? fetch;
  if (query) {
    const seenSet = new Set(deck.seenUrls);
    const unseenCount = liveItems.filter((item) => !seenSet.has(item.url)).length;
    if (options?.forceRefresh || unseenCount === 0) {
      liveItems = await refreshLivePoolScope(
        liveKey,
        background.unsplashCollection,
        query,
        storage,
        fetchImpl,
        now,
      );
    }
    const queryPool = liveItems.length > 0 ? liveItems : curatedPool;
    const picked = pickUnseenItem(queryPool, deck.seenUrls, deck.lastImageUrl, slot);
    await persistDeckPick(storage, deck, scopeKey, slotKey, picked);
    return { imageUrl: picked.url, credit: picked.credit, error: null };
  }

  let combinedPool = dedupeItems([...curatedPool, ...liveItems]);
  const seenSet = new Set(deck.seenUrls);
  const unseenCombined = combinedPool.filter(
    (item) => !seenSet.has(item.url) && item.url !== deck.lastImageUrl,
  );

  if (options?.forceRefresh || unseenCombined.length === 0) {
    const warmed = await refreshLivePoolScope(
      liveKey,
      background.unsplashCollection,
      '',
      storage,
      fetchImpl,
      now,
    );
    if (warmed.length > 0) {
      combinedPool = dedupeItems([...curatedPool, ...warmed]);
    }
  }

  const picked = pickUnseenItem(combinedPool, deck.seenUrls, deck.lastImageUrl, slot);
  await persistDeckPick(storage, deck, scopeKey, slotKey, picked);
  return { imageUrl: picked.url, credit: picked.credit, error: null };
}

export function buildPhotoFilename(photographer?: string): string {
  const slug = (photographer || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug ? `czgreeting-${slug}.jpg` : 'czgreeting-wallpaper.jpg';
}

export async function downloadBackgroundPhoto(
  imageUrl: string,
  photographer?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!isSafeHttpUrl(imageUrl) && !imageUrl.startsWith('blob:')) {
    return false;
  }

  const filename = buildPhotoFilename(photographer);
  const triggerAnchor = (href: string, openExternal: boolean) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    if (openExternal) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (imageUrl.startsWith('blob:')) {
    triggerAnchor(imageUrl, false);
    return true;
  }

  try {
    const res = await fetchImpl(imageUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    triggerAnchor(objectUrl, false);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return true;
  } catch {
    triggerAnchor(imageUrl, true);
    return true;
  }
}
