import { isValidSettings, migrateSettings } from '../../core/storage';
import type { AppSettings } from '../../core/types';
import { computeAccentColor, normalizeLinkUrl } from '../quickLinks';
import type { QuickLink } from '../quickLinks';

interface BackupPayload {
  version: 1 | 2;
  exportedAt: string;
  settings: AppSettings;
  links: QuickLink[];
}

export function exportBackupJson(settings: AppSettings, links: QuickLink[]): string {
  const payload: BackupPayload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    links,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupJson(
  raw: string,
): { ok: true; settings: AppSettings; links: QuickLink[] } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null) {
      return { ok: false, error: 'Invalid backup object' };
    }
    const candidate = parsed as Partial<BackupPayload>;
    if (candidate.version !== 1 && candidate.version !== 2) {
      return { ok: false, error: 'Unsupported backup schema' };
    }

    let settings: AppSettings;
    if (isValidSettings(candidate.settings)) {
      settings = candidate.settings;
    } else if (
      candidate.version === 1 &&
      typeof candidate.settings === 'object' &&
      candidate.settings !== null &&
      (candidate.settings as { version?: number }).version === 1
    ) {
      const maybeV1 = candidate.settings as Record<string, unknown>;
      if (
        !maybeV1.background ||
        Object.keys(maybeV1.background as object).length === 0 ||
        !maybeV1.clock ||
        Object.keys(maybeV1.clock as object).length === 0
      ) {
        return { ok: false, error: 'Incomplete v1 backup' };
      }
      settings = migrateSettings(candidate.settings);
    } else {
      return { ok: false, error: 'Unsupported settings schema' };
    }

    const rawLinks = Array.isArray(candidate.links) ? candidate.links : [];
    const safeLinks: QuickLink[] = [];
    for (const item of rawLinks) {
      if (typeof item !== 'object' || item === null) continue;
      const rec = item as Partial<QuickLink>;
      const normalized = typeof rec.url === 'string' ? normalizeLinkUrl(rec.url) : null;
      if (!normalized) continue;
      const host = new URL(normalized).hostname;
      safeLinks.push({
        id: typeof rec.id === 'string' && rec.id ? rec.id : `ql-${safeLinks.length + 1}`,
        title: typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : host,
        url: normalized,
        accentColor:
          typeof rec.accentColor === 'string' && rec.accentColor
            ? rec.accentColor
            : computeAccentColor(host),
        createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      });
    }

    return { ok: true, settings, links: safeLinks };
  } catch {
    return { ok: false, error: 'Malformed JSON' };
  }
}
