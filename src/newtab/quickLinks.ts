export interface QuickLink {
  id: string;
  title: string;
  url: string;
  accentColor: string;
  createdAt: number;
}

export const QUICK_LINKS_STORAGE_KEY = 'czw_quick_links_v1';

export function computeAccentColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue}, 62%, 34%)`;
}

export function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveFaviconUrl(url: string, faviconProxy: boolean): string {
  try {
    const parsed = new URL(url);
    if (faviconProxy) {
      return `https://icons.duckduckgo.com/ip3/${parsed.hostname}.ico`;
    }
    return `${parsed.origin}/favicon.ico`;
  } catch {
    return '';
  }
}

export function getMonogram(title: string, url: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1 && words[0].length >= 2) {
    return words[0].slice(0, 2).toUpperCase();
  }
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host.slice(0, 2).toUpperCase() || 'CZ';
  } catch {
    return 'CZ';
  }
}

export function isValidQuickLinks(value: unknown): value is QuickLink[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof item.id === 'string' &&
      item.id.length > 0 &&
      typeof item.title === 'string' &&
      typeof item.url === 'string' &&
      typeof item.accentColor === 'string' &&
      typeof item.createdAt === 'number' &&
      Number.isFinite(item.createdAt) &&
      normalizeLinkUrl(item.url) !== null,
  );
}

export const DEFAULT_QUICK_LINKS: QuickLink[] = [
  {
    id: 'ql-google',
    title: 'Google',
    url: 'https://www.google.com/',
    accentColor: computeAccentColor('www.google.com'),
    createdAt: 1,
  },
  {
    id: 'ql-youtube',
    title: 'YouTube',
    url: 'https://www.youtube.com/',
    accentColor: computeAccentColor('www.youtube.com'),
    createdAt: 2,
  },
  {
    id: 'ql-wikipedia',
    title: 'Wikipedia',
    url: 'https://www.wikipedia.org/',
    accentColor: computeAccentColor('www.wikipedia.org'),
    createdAt: 3,
  },
  {
    id: 'ql-khan',
    title: 'Khan Academy',
    url: 'https://www.khanacademy.org/',
    accentColor: computeAccentColor('www.khanacademy.org'),
    createdAt: 4,
  },
];
