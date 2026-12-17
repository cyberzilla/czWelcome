import { isSafeHttpUrl } from '../../core/storage';
import type { AppSettings, StorageAdapter, UnsplashCollection } from '../../core/types';

export const UNSPLASH_CACHE_KEY = 'czw_unsplash_cache_v1';

export interface PhotoCredit {
  photographer: string;
  link: string;
}

export interface UnsplashPhoto {
  id: string;
  collection: UnsplashCollection;
  url: string;
  photographer: string;
  profileUrl: string;
}

export const UNSPLASH_CURATED_PHOTOS: UnsplashPhoto[] = [
  // Nature
  {
    id: 'nat-1',
    collection: 'nature',
    url: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Bailey Zindel',
    profileUrl: 'https://unsplash.com/@baileyzindel',
  },
  {
    id: 'nat-2',
    collection: 'nature',
    url: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Lukasz Szmigiel',
    profileUrl: 'https://unsplash.com/@szmigieldesign',
  },
  {
    id: 'nat-3',
    collection: 'nature',
    url: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Lukasz Szmigiel',
    profileUrl: 'https://unsplash.com/@szmigieldesign',
  },
  // Minimal
  {
    id: 'min-1',
    collection: 'minimal',
    url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Sean Oulashin',
    profileUrl: 'https://unsplash.com/@oulashin',
  },
  {
    id: 'min-2',
    collection: 'minimal',
    url: 'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1920&q=80',
    photographer: 'David van Dijk',
    profileUrl: 'https://unsplash.com/@davidvandijk',
  },
  {
    id: 'min-3',
    collection: 'minimal',
    url: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Sora Sagano',
    profileUrl: 'https://unsplash.com/@sorasagano',
  },
  // Mountains
  {
    id: 'mnt-1',
    collection: 'mountains',
    url: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Kalen Emsley',
    profileUrl: 'https://unsplash.com/@kalenemsley',
  },
  {
    id: 'mnt-2',
    collection: 'mountains',
    url: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Benjamin Voros',
    profileUrl: 'https://unsplash.com/@vorosbenisop',
  },
  {
    id: 'mnt-3',
    collection: 'mountains',
    url: 'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Rohit Tandon',
    profileUrl: 'https://unsplash.com/@rohittandon',
  },
  // Ocean
  {
    id: 'ocn-1',
    collection: 'ocean',
    url: 'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Matt Hardy',
    profileUrl: 'https://unsplash.com/@matthardy',
  },
  {
    id: 'ocn-2',
    collection: 'ocean',
    url: 'https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Jeremy Bishop',
    profileUrl: 'https://unsplash.com/@jeremybishop',
  },
  {
    id: 'ocn-3',
    collection: 'ocean',
    url: 'https://images.unsplash.com/photo-1439405326854-014607f694d7?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Joseph Barrientos',
    profileUrl: 'https://unsplash.com/@jbcreate_',
  },
  // Night
  {
    id: 'ngt-1',
    collection: 'night',
    url: 'https://images.unsplash.com/photo-1475274047050-1d0c0975c63e?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Vincentiu Solomon',
    profileUrl: 'https://unsplash.com/@vincentiu',
  },
  {
    id: 'ngt-2',
    collection: 'night',
    url: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Paul Volkmer',
    profileUrl: 'https://unsplash.com/@laup',
  },
  {
    id: 'ngt-3',
    collection: 'night',
    url: 'https://images.unsplash.com/photo-1509773896068-7fd415d91e2e?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Andy Holmes',
    profileUrl: 'https://unsplash.com/@andyjh07',
  },
  // Architecture
  {
    id: 'arc-1',
    collection: 'architecture',
    url: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Sean Pollock',
    profileUrl: 'https://unsplash.com/@seanpollock',
  },
  {
    id: 'arc-2',
    collection: 'architecture',
    url: 'https://images.unsplash.com/photo-1511818966892-d7d671e672a2?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Pierre Chatel-Innocenti',
    profileUrl: 'https://unsplash.com/@chatelp',
  },
  {
    id: 'arc-3',
    collection: 'architecture',
    url: 'https://images.unsplash.com/photo-1487958449943-2429e8be8625?auto=format&fit=crop&w=1920&q=80',
    photographer: 'Lance Anderson',
    profileUrl: 'https://unsplash.com/@lanceanderson',
  },
];

export function parseCustomUrlList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => isSafeHttpUrl(line));
}

let tabPhotoNonce: number | null = null;
function getSessionTabNonce(): number {
  if (tabPhotoNonce === null) {
    tabPhotoNonce = Math.floor(Math.random() * 10_000);
  }
  return tabPhotoNonce;
}

function rotationSlot(rotation: AppSettings['background']['rotation'], indexOffset: number, now: Date): number {
  if (rotation === 'pause') return indexOffset;
  if (rotation === 'hour') {
    return Math.floor(now.getTime() / 3_600_000) + indexOffset;
  }
  if (rotation === 'day') {
    return Math.floor(now.getTime() / 86_400_000) + indexOffset;
  }
  return getSessionTabNonce() + indexOffset;
}

function isValidUnsplashCache(value: unknown): value is UnsplashCacheEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<UnsplashCacheEntry>;
  return (
    typeof v.keySignature === 'string' &&
    typeof v.imageUrl === 'string' &&
    isSafeHttpUrl(v.imageUrl) &&
    typeof v.credit === 'object' &&
    v.credit !== null &&
    typeof v.credit.photographer === 'string' &&
    typeof v.credit.link === 'string'
  );
}

interface UnsplashCacheEntry {
  keySignature: string;
  imageUrl: string;
  credit: PhotoCredit;
  fetchedAt: number;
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

  const collectionPhotos = UNSPLASH_CURATED_PHOTOS.filter(
    (p) => p.collection === background.unsplashCollection,
  );
  const pool = collectionPhotos.length > 0 ? collectionPhotos : UNSPLASH_CURATED_PHOTOS;
  const slot = rotationSlot(background.rotation, background.unsplashIndex, now);
  const fallbackPhoto = pool[Math.abs(slot) % pool.length];

  const accessKey = background.unsplashAccessKey.trim();
  if (!accessKey) {
    return {
      imageUrl: fallbackPhoto.url,
      credit: { photographer: fallbackPhoto.photographer, link: fallbackPhoto.profileUrl },
      error: null,
    };
  }

  const query = background.unsplashQuery.trim() || background.unsplashCollection;
  const sig = `${query}:${slot}`;

  if (!options?.forceRefresh) {
    const cached = await storage.get<UnsplashCacheEntry | null>(
      UNSPLASH_CACHE_KEY,
      null,
      isValidUnsplashCache,
    );
    if (cached && cached.keySignature === sig) {
      return { imageUrl: cached.imageUrl, credit: cached.credit, error: null };
    }
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  try {
    const url = `https://api.unsplash.com/photos/random?query=${encodeURIComponent(query)}&orientation=landscape&content_filter=high`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Client-ID ${accessKey}` },
    });
    if (!res.ok) {
      return {
        imageUrl: fallbackPhoto.url,
        credit: { photographer: fallbackPhoto.photographer, link: fallbackPhoto.profileUrl },
        error: `Unsplash HTTP ${res.status}`,
      };
    }
    const payload = (await res.json()) as {
      urls?: { regular?: string; full?: string };
      user?: { name?: string; links?: { html?: string } };
    };
    const imageUrl = payload.urls?.regular ?? payload.urls?.full ?? '';
    if (!isSafeHttpUrl(imageUrl)) {
      return {
        imageUrl: fallbackPhoto.url,
        credit: { photographer: fallbackPhoto.photographer, link: fallbackPhoto.profileUrl },
        error: 'Invalid Unsplash image payload',
      };
    }
    const credit: PhotoCredit = {
      photographer: payload.user?.name || 'Unsplash',
      link:
        payload.user?.links?.html && isSafeHttpUrl(payload.user.links.html)
          ? payload.user.links.html
          : 'https://unsplash.com',
    };
    await storage.set(UNSPLASH_CACHE_KEY, {
      keySignature: sig,
      imageUrl,
      credit,
      fetchedAt: now.getTime(),
    });
    return { imageUrl, credit, error: null };
  } catch {
    return {
      imageUrl: fallbackPhoto.url,
      credit: { photographer: fallbackPhoto.photographer, link: fallbackPhoto.profileUrl },
      error: 'Unsplash network unavailable',
    };
  }
}
