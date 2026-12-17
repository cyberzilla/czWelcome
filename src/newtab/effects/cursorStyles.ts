import { isValidHexColor } from '../../core/storage';
import type { CursorEffectStyle, CursorSettings, CursorSvgPreset } from '../../core/types';

export const CURSOR_STYLE_OPTIONS: readonly CursorEffectStyle[] = [
  'default',
  'spring-ring',
  'aura-glow',
  'silk-ribbon',
  'stardust',
  'ripple',
  'svg-pointer',
] as const;

export const CURSOR_SVG_PRESETS: readonly CursorSvgPreset[] = [
  'aurora-arrow',
  'neo-reticle',
  'spark-cross',
  'ink-nib',
] as const;

export function resolveCursorColor(cursor: CursorSettings, accentColor: string): string {
  if (cursor.colorMode === 'custom' && isValidHexColor(cursor.customColor)) {
    return cursor.customColor.trim();
  }
  if (isValidHexColor(accentColor)) {
    return accentColor.trim();
  }
  return '#f59e0b';
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = isValidHexColor(hex) ? hex.trim().slice(1) : 'f59e0b';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface CursorSvgAsset {
  svg: string;
  dataUrl: string;
  hotspotX: number;
  hotspotY: number;
  sizePx: number;
}

export function buildCursorSvgAsset(
  preset: CursorSvgPreset,
  colorHex: string,
  sizePercent: number,
  effectiveTheme: 'light' | 'dark' = 'dark',
): CursorSvgAsset {
  const scale = clampNumber(sizePercent / 100, 0.6, 2);
  const sizePx = Math.round(clampNumber(28 * scale, 20, 44));
  const safeHex = isValidHexColor(colorHex) ? colorHex.trim() : '#f59e0b';
  const edge = effectiveTheme === 'light' ? '#0f172a' : '#ffffff';

  let body = '';
  let hotspotX = 4;
  let hotspotY = 4;

  if (preset === 'aurora-arrow') {
    hotspotX = Math.max(2, Math.round((4 / 32) * sizePx));
    hotspotY = Math.max(2, Math.round((3 / 32) * sizePx));
    body = `
      <path d="M5 3.5L24.5 14.5L15.4 17.2L11.8 26.5L5 3.5Z" fill="${safeHex}" stroke="${edge}" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="5.2" cy="3.8" r="1.4" fill="${edge}"/>
    `;
  } else if (preset === 'neo-reticle') {
    hotspotX = Math.round(sizePx / 2);
    hotspotY = Math.round(sizePx / 2);
    body = `
      <circle cx="16" cy="16" r="10.5" fill="none" stroke="${safeHex}" stroke-width="2" stroke-opacity="0.9"/>
      <circle cx="16" cy="16" r="12.2" fill="none" stroke="${edge}" stroke-width="1" stroke-opacity="0.55"/>
      <circle cx="16" cy="16" r="2.6" fill="${edge}" stroke="${safeHex}" stroke-width="1.2"/>
    `;
  } else if (preset === 'spark-cross') {
    hotspotX = Math.round(sizePx / 2);
    hotspotY = Math.round(sizePx / 2);
    body = `
      <path d="M16 4L18.4 13.6L28 16L18.4 18.4L16 28L13.6 18.4L4 16L13.6 13.6Z" fill="${safeHex}" fill-opacity="0.92" stroke="${edge}" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="16" cy="16" r="1.8" fill="${edge}"/>
    `;
  } else {
    hotspotX = Math.max(2, Math.round((4 / 32) * sizePx));
    hotspotY = Math.max(2, Math.round((4 / 32) * sizePx));
    body = `
      <path d="M4.5 4.5L23.5 11.2L18 17.8L25 24.8L22.2 27.6L15.2 20.6L10.8 23.6L4.5 4.5Z" fill="${safeHex}" stroke="${edge}" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M5 5L14.5 14.5" stroke="${edge}" stroke-width="1.3" stroke-linecap="round"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 32 32">${body}</svg>`
    .replace(/\s+/g, ' ')
    .trim();
  const dataUrl = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return { svg, dataUrl, hotspotX, hotspotY, sizePx };
}

export function buildCustomCursorCssText(asset: CursorSvgAsset): string {
  const urlDecl = `url("${asset.dataUrl}") ${asset.hotspotX} ${asset.hotspotY}`;
  return [
    `:root, html, body { cursor: ${urlDecl}, auto !important; }`,
    `a, button, [role="button"], select, label[for], summary { cursor: ${urlDecl}, pointer !important; }`,
    `input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]), textarea, [contenteditable="true"] { cursor: text !important; }`,
  ].join('\n');
}

const cursorSheetMap = new WeakMap<Document, CSSStyleSheet>();
const CURSOR_STYLE_ELEMENT_ID = 'czw-custom-cursor-css';

export function applyCustomCursorStylesheet(cssText: string, doc: Document = document): boolean {
  const trimmed = cssText.trim();
  const docWithSheets = doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] };

  try {
    if (typeof CSSStyleSheet !== 'undefined' && Array.isArray(docWithSheets.adoptedStyleSheets)) {
      let sheet = cursorSheetMap.get(doc);
      if (!trimmed) {
        if (sheet) {
          sheet.replaceSync('');
          docWithSheets.adoptedStyleSheets = docWithSheets.adoptedStyleSheets.filter(
            (s) => s !== sheet,
          );
        }
        return true;
      }
      if (!sheet) {
        sheet = new CSSStyleSheet();
        cursorSheetMap.set(doc, sheet);
      }
      if (typeof sheet.replaceSync === 'function') {
        sheet.replaceSync(trimmed);
        if (!docWithSheets.adoptedStyleSheets.includes(sheet)) {
          docWithSheets.adoptedStyleSheets = [...docWithSheets.adoptedStyleSheets, sheet];
        }
        return true;
      }
    }
  } catch {
    // Fallback to style tag if adoptedStyleSheets is restricted on host page
  }

  try {
    let styleEl = doc.getElementById(CURSOR_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!trimmed) {
      styleEl?.remove();
      return true;
    }
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = CURSOR_STYLE_ELEMENT_ID;
      (doc.head || doc.documentElement)?.appendChild(styleEl);
    }
    styleEl.textContent = trimmed;
    return true;
  } catch {
    return false;
  }
}
