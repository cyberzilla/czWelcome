import type { AppSettings } from '../core/types';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, '&apos;')
    .replace(/"/g, '&quot;');
}

export function renderEmojiFaviconDataUri(emoji: string): string {
  const clean = escapeXml((emoji.trim() || '✨').slice(0, 8));
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><text y='50' x='8' font-size='48'>${clean}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function resolveFaviconHref(tab: AppSettings['tab']): string | null {
  if (tab.faviconKind === 'emoji') {
    return renderEmojiFaviconDataUri(tab.faviconEmoji);
  }
  if (tab.faviconKind === 'url') {
    const raw = tab.faviconUrl.trim();
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return raw;
      }
    } catch {
      return null;
    }
    return null;
  }
  return './icons/icon-48.png';
}

export function applyTabAppearance(tab: AppSettings['tab'], doc: Document = document): void {
  const cleanTitle = tab.title.trim().slice(0, 80) || 'New Tab · czGreeting';
  doc.title = cleanTitle;

  const href = resolveFaviconHref(tab) ?? './icons/icon-48.png';

  let linkEl = doc.querySelector("link[rel='icon']") as HTMLLinkElement | null;
  if (!linkEl && doc.head) {
    linkEl = doc.createElement('link');
    linkEl.rel = 'icon';
    doc.head.appendChild(linkEl);
  }
  if (linkEl) {
    linkEl.href = href;
  }
}
