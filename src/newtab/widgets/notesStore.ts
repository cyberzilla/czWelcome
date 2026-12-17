import { makeUniqueId } from '../../core/id';
import { SETTINGS_STORAGE_KEY, isValidSettings } from '../../core/storage';
import type { AppSettings, ChromeStorageArea, StorageAdapter } from '../../core/types';
import { QUICK_LINKS_STORAGE_KEY, isValidQuickLinks } from '../quickLinks';
import type { QuickLink } from '../quickLinks';
import {
  isValidEncryptedEnvelope,
  isValidMasterConfig,
} from './notesCrypto';
import type { EncryptedNoteEnvelope, MasterPasswordConfig } from './notesCrypto';

export const STICKY_NOTES_STORAGE_KEY = 'czw_sticky_notes_v2';
export const NOTES_MASTER_KEY = 'czw_notes_master_v1';
export const FOCUS_NOTE_ID_KEY = 'czw_focus_note_id';
export const LEGACY_NOTES_STORAGE_KEY = 'czw_notes_v1';

export type NoteColorId =
  | 'amber'
  | 'sage'
  | 'rose'
  | 'purple'
  | 'sky'
  | 'slate'
  | 'transparent';

export const NOTE_COLORS: NoteColorId[] = [
  'amber',
  'sage',
  'rose',
  'purple',
  'sky',
  'slate',
  'transparent',
];

export interface NoteChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface NoteMediaItem {
  id: string;
  kind: 'image' | 'video';
  src: string;
  caption?: string;
  sourceUrl?: string;
  addedAt: number;
}

export interface NoteContentPayload {
  body: string;
  bodyHtml?: string;
  checklist: NoteChecklistItem[];
  media: NoteMediaItem[];
  sourceUrl?: string;
}

export interface PendingNoteClip {
  id: string;
  kind: 'text' | 'image' | 'video';
  text?: string;
  src?: string;
  sourceUrl?: string;
  pageTitle?: string;
  createdAt: number;
}

export interface StickyNote {
  id: string;
  title: string;
  color: NoteColorId;
  opacity?: number; // 15 - 100 (surface background opacity, keeps text sharp)
  x: number;
  y: number;
  width: number;
  height?: number;
  zIndex: number;
  collapsed: boolean;
  pinned: boolean;
  locked: boolean;
  sites?: string[]; // Per-note list of website domains or URL patterns
  showOnAllSites?: boolean;
  webHidden?: boolean;
  hiddenSites?: string[]; // Website hosts hidden in regular browsing context
  privateWebHidden?: boolean;
  privateHiddenSites?: string[]; // Website hosts hidden in Private/Incognito context
  content: NoteContentPayload;
  encrypted?: EncryptedNoteEnvelope;
  pendingClips?: PendingNoteClip[];
  createdAt: number;
  updatedAt: number;
}

export interface StickyNotesState {
  version: 2;
  notes: StickyNote[];
}

export const DEFAULT_NOTE_WIDTH = 320;
export const MIN_NOTE_WIDTH = 264;
export const MAX_NOTE_WIDTH = 540;
export const MIN_NOTE_HEIGHT = 276;
export const MAX_NOTE_HEIGHT = 720;
export const MAX_LOCAL_VIDEO_BYTES = 2 * 1024 * 1024;

export function emptyNoteContent(): NoteContentPayload {
  return { body: '', bodyHtml: '', checklist: [], media: [] };
}

export function plainTextToHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, '<br>');
}

const ALLOWED_HTML_TAGS = new Set([
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'BR',
  'P',
  'DIV',
  'UL',
  'OL',
  'LI',
  'A',
]);

const DROPPED_HTML_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH']);

function escapeAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function createInlineCheckElement(
  doc: Document,
  checked: boolean,
  contentNodes?: Node[],
): HTMLElement {
  const row = doc.createElement('div');
  row.className = 'cz-inline-check';
  row.setAttribute('data-cz-check', '1');
  row.setAttribute('data-checked', checked ? 'true' : 'false');

  const boxWrap = doc.createElement('span');
  boxWrap.className = 'cz-inline-check-box';
  boxWrap.setAttribute('contenteditable', 'false');

  const checkbox = doc.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'cz-inline-checkbox';
  checkbox.setAttribute('aria-label', 'Checklist item');
  if (checked) {
    checkbox.checked = true;
    checkbox.setAttribute('checked', '');
  }
  boxWrap.appendChild(checkbox);

  const textSpan = doc.createElement('span');
  textSpan.className = 'cz-inline-check-text';
  if (contentNodes && contentNodes.length > 0) {
    contentNodes.forEach((n) => textSpan.appendChild(n));
  } else {
    textSpan.appendChild(doc.createElement('br'));
  }

  const delBtn = doc.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'cz-inline-check-del';
  delBtn.setAttribute('data-check-action', 'remove');
  delBtn.setAttribute('contenteditable', 'false');
  delBtn.setAttribute('aria-label', 'Remove item');
  delBtn.textContent = '×';

  row.appendChild(boxWrap);
  row.appendChild(textSpan);
  row.appendChild(delBtn);
  return row;
}

export function createInlineMediaElement(
  doc: Document,
  item: {
    kind: 'image' | 'video';
    src: string;
    caption?: string;
    sourceUrl?: string;
  },
): HTMLElement | null {
  const rawSrc = item.src.trim();
  const safeCaption = (item.caption ?? '').trim().slice(0, 140);
  const safeSource = item.sourceUrl ? normalizeSafeHttpUrl(item.sourceUrl) : null;

  let mediaNode: HTMLElement;
  let storedSrc = rawSrc;

  if (item.kind === 'image') {
    const safeImg = normalizeImageSrc(rawSrc);
    if (!safeImg) return null;
    storedSrc = safeImg;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'cz-inline-media-preview';
    btn.setAttribute('data-media-action', 'preview');
    btn.setAttribute('aria-label', safeCaption ? `Preview image: ${safeCaption}` : 'Preview image');

    const img = doc.createElement('img');
    img.src = safeImg;
    img.alt = safeCaption || 'Note image';
    img.width = 248;
    img.height = 155;
    img.setAttribute('loading', 'lazy');
    btn.appendChild(img);
    mediaNode = btn;
  } else {
    const parsedVideo = parseVideoSource(rawSrc);
    if (parsedVideo?.kind === 'iframe') {
      const iframe = doc.createElement('iframe');
      iframe.className = 'cz-sticky-video-frame';
      iframe.src = parsedVideo.embedUrl;
      iframe.title = safeCaption || 'Embedded video';
      iframe.width = '248';
      iframe.height = '140';
      iframe.setAttribute('loading', 'lazy');
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      iframe.setAttribute(
        'allow',
        'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
      );
      iframe.setAttribute('allowfullscreen', '');
      mediaNode = iframe;
    } else if (parsedVideo?.kind === 'video') {
      storedSrc = parsedVideo.src;
      const video = doc.createElement('video');
      video.className = 'cz-sticky-video-el';
      video.src = parsedVideo.src;
      video.controls = true;
      video.setAttribute('controls', '');
      video.setAttribute('preload', 'metadata');
      video.width = 248;
      video.height = 140;
      mediaNode = video;
    } else {
      const fallbackUrl = normalizeSafeHttpUrl(rawSrc);
      if (!fallbackUrl) return null;
      storedSrc = fallbackUrl;
      const wrap = doc.createElement('div');
      wrap.className = 'cz-sticky-media-fallback';
      const anchor = doc.createElement('a');
      anchor.href = fallbackUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = safeCaption || fallbackUrl;
      wrap.appendChild(anchor);
      mediaNode = wrap;
    }
  }

  const figure = doc.createElement('figure');
  figure.className = 'cz-inline-media';
  figure.setAttribute('contenteditable', 'false');
  figure.setAttribute('data-cz-media', item.kind);
  figure.setAttribute('data-src', storedSrc);
  if (safeCaption) figure.setAttribute('data-caption', safeCaption);
  if (safeSource) figure.setAttribute('data-source', safeSource);

  const bar = doc.createElement('figcaption');
  bar.className = 'cz-inline-media-bar';

  const capSpan = doc.createElement('span');
  capSpan.className = 'cz-inline-media-caption';
  capSpan.textContent = safeCaption;
  bar.appendChild(capSpan);

  const actions = doc.createElement('div');
  actions.className = 'cz-inline-media-actions';

  if (safeSource) {
    const srcLink = doc.createElement('a');
    srcLink.href = safeSource;
    srcLink.target = '_blank';
    srcLink.rel = 'noopener noreferrer';
    srcLink.setAttribute('aria-label', 'Source');
    srcLink.textContent = '↗';
    actions.appendChild(srcLink);
  }

  const upBtn = doc.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'cz-inline-media-btn';
  upBtn.setAttribute('data-media-action', 'up');
  upBtn.setAttribute('aria-label', 'Move up');
  upBtn.textContent = '↑';

  const downBtn = doc.createElement('button');
  downBtn.type = 'button';
  downBtn.className = 'cz-inline-media-btn';
  downBtn.setAttribute('data-media-action', 'down');
  downBtn.setAttribute('aria-label', 'Move down');
  downBtn.textContent = '↓';

  const delBtn = doc.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'cz-inline-media-btn is-danger';
  delBtn.setAttribute('data-media-action', 'remove');
  delBtn.setAttribute('aria-label', 'Remove media');
  delBtn.textContent = '×';

  actions.appendChild(upBtn);
  actions.appendChild(downBtn);
  actions.appendChild(delBtn);
  bar.appendChild(actions);

  figure.appendChild(mediaNode);
  figure.appendChild(bar);
  return figure;
}

export function buildInlineCheckHtmlString(text: string, checked: boolean): string {
  return `<div class="cz-inline-check" data-cz-check="1" data-checked="${checked ? 'true' : 'false'}"><span class="cz-inline-check-box" contenteditable="false"><input type="checkbox" class="cz-inline-checkbox"${checked ? ' checked' : ''} aria-label="Checklist item"></span><span class="cz-inline-check-text">${plainTextToHtml(text)}</span><button type="button" class="cz-inline-check-del" data-check-action="remove" contenteditable="false" aria-label="Remove item">×</button></div>`;
}

export function buildCanonicalMediaFigureTag(item: {
  kind: 'image' | 'video';
  src: string;
  caption?: string;
  sourceUrl?: string;
}): string {
  const safeSrc = item.kind === 'image' ? normalizeImageSrc(item.src) : normalizeVideoSrc(item.src);
  if (!safeSrc) return '';
  const safeCap = item.caption ? escapeAttr(item.caption.slice(0, 140)) : '';
  const safeSource = item.sourceUrl ? normalizeSafeHttpUrl(item.sourceUrl) : null;
  const attrs = [
    `class="cz-inline-media"`,
    `contenteditable="false"`,
    `data-cz-media="${item.kind}"`,
    `data-src="${escapeAttr(safeSrc)}"`,
    safeCap ? `data-caption="${safeCap}"` : '',
    safeSource ? `data-source="${escapeAttr(safeSource)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return `<figure ${attrs}></figure>`;
}

export function buildInlineMediaHtmlString(item: {
  kind: 'image' | 'video';
  src: string;
  caption?: string;
  sourceUrl?: string;
}): string {
  const fig = buildCanonicalMediaFigureTag(item);
  return fig ? `${fig}<p><br></p>` : '';
}

const VOID_HTML_TAGS = new Set([
  'AREA',
  'BASE',
  'BR',
  'COL',
  'EMBED',
  'HR',
  'IMG',
  'INPUT',
  'LINK',
  'META',
  'PARAM',
  'SOURCE',
  'TRACK',
  'WBR',
]);

interface ParsedHtmlElement {
  kind: 'el';
  tag: string;
  attrs: Record<string, string>;
  children: ParsedHtmlNode[];
}

type ParsedHtmlNode = { kind: 'text'; text: string } | ParsedHtmlElement;

function decodeHtmlEntities(raw: string): string {
  if (!raw || !raw.includes('&')) return raw;
  return raw.replace(
    /&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp);/gi,
    (full, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower === 'amp') return '&';
      if (lower === 'lt') return '<';
      if (lower === 'gt') return '>';
      if (lower === 'quot') return '"';
      if (lower === 'apos' || lower === '#39') return "'";
      if (lower === 'nbsp') return '\u00a0';
      if (lower.startsWith('#x')) {
        const cp = Number.parseInt(lower.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      if (lower.startsWith('#')) {
        const cp = Number.parseInt(lower.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      return full;
    },
  );
}

function parseHtmlTagAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

function findTagEndOutsideQuotes(src: string, startIndex: number): number {
  let quote: '"' | "'" | null = null;
  for (let i = startIndex; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function parseRawHtmlTree(rawHtml: string): ParsedHtmlNode[] {
  const root: ParsedHtmlElement = { kind: 'el', tag: 'ROOT', attrs: {}, children: [] };
  const stack: ParsedHtmlElement[] = [root];
  let pos = 0;

  const pushText = (rawText: string) => {
    if (!rawText) return;
    stack[stack.length - 1].children.push({
      kind: 'text',
      text: decodeHtmlEntities(rawText),
    });
  };

  while (pos < rawHtml.length) {
    const lt = rawHtml.indexOf('<', pos);
    if (lt === -1) {
      pushText(rawHtml.slice(pos));
      break;
    }
    if (lt > pos) {
      pushText(rawHtml.slice(pos, lt));
    }

    if (rawHtml.startsWith('<!--', lt)) {
      const commentEnd = rawHtml.indexOf('-->', lt + 4);
      pos = commentEnd === -1 ? rawHtml.length : commentEnd + 3;
      continue;
    }

    const gt = findTagEndOutsideQuotes(rawHtml, lt + 1);
    if (gt === -1) {
      pushText(rawHtml.slice(lt));
      break;
    }

    const inner = rawHtml.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!inner || inner.startsWith('!') || inner.startsWith('?')) continue;

    if (inner.startsWith('/')) {
      const closeTag = inner.slice(1).trim().split(/\s+/)[0].toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const selfClosing = inner.endsWith('/');
    const trimmedInner = selfClosing ? inner.slice(0, -1).trim() : inner;
    const spaceIdx = trimmedInner.search(/[\s/]/);
    const rawTag = (spaceIdx === -1 ? trimmedInner : trimmedInner.slice(0, spaceIdx)).toUpperCase();
    if (!/^[A-Z][A-Z0-9:-]*$/.test(rawTag)) {
      pushText(rawHtml.slice(lt, gt + 1));
      continue;
    }

    if (DROPPED_HTML_TAGS.has(rawTag)) {
      if (!selfClosing) {
        const lowerRest = rawHtml.slice(pos).toLowerCase();
        const closeNeedle = `</${rawTag.toLowerCase()}`;
        const closeStart = lowerRest.indexOf(closeNeedle);
        if (closeStart !== -1) {
          const closeEnd = rawHtml.indexOf('>', pos + closeStart);
          pos = closeEnd === -1 ? rawHtml.length : closeEnd + 1;
        }
      }
      continue;
    }

    const attrPart = spaceIdx === -1 ? '' : trimmedInner.slice(spaceIdx);
    const attrs = attrPart ? parseHtmlTagAttributes(attrPart) : {};

    if (rawTag === 'LI' && stack[stack.length - 1].tag === 'LI') {
      stack.pop();
    } else if (
      (rawTag === 'P' || rawTag === 'DIV' || rawTag === 'UL' || rawTag === 'OL') &&
      stack[stack.length - 1].tag === 'P'
    ) {
      stack.pop();
    }

    const elNode: ParsedHtmlElement = {
      kind: 'el',
      tag: rawTag,
      attrs,
      children: [],
    };
    stack[stack.length - 1].children.push(elNode);

    if (!selfClosing && !VOID_HTML_TAGS.has(rawTag)) {
      stack.push(elNode);
    }
  }

  return root.children;
}

function hasClassToken(attrs: Record<string, string>, token: string): boolean {
  const cls = attrs['class'];
  if (!cls) return false;
  return cls.split(/\s+/).includes(token);
}

function findFirstElementByClass(
  nodes: ParsedHtmlNode[],
  className: string,
): ParsedHtmlElement | null {
  for (const n of nodes) {
    if (n.kind !== 'el') continue;
    if (hasClassToken(n.attrs, className)) return n;
    const nested = findFirstElementByClass(n.children, className);
    if (nested) return nested;
  }
  return null;
}

function serializeAstToSafeHtml(nodes: ParsedHtmlNode[]): string {
  const escapeText = (t: string) =>
    t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const walk = (node: ParsedHtmlNode): string => {
    if (node.kind === 'text') return escapeText(node.text);
    const tag = node.tag;
    const mediaKind = node.attrs['data-cz-media'];
    if ((tag === 'FIGURE' || tag === 'DIV') && (mediaKind === 'image' || mediaKind === 'video')) {
      return buildCanonicalMediaFigureTag({
        kind: mediaKind,
        src: node.attrs['data-src'] ?? '',
        caption: node.attrs['data-caption'],
        sourceUrl: node.attrs['data-source'],
      });
    }
    if ((tag === 'DIV' || tag === 'LI') && node.attrs['data-cz-check'] === '1') {
      const box = findFirstElementByClass(node.children, 'cz-inline-checkbox');
      const checked = box
        ? 'checked' in box.attrs || node.attrs['data-checked'] === 'true'
        : node.attrs['data-checked'] === 'true';
      const host = findFirstElementByClass(node.children, 'cz-inline-check-text') ?? node;
      const rawText = host.children
        .filter(
          (c) =>
            c.kind !== 'el' ||
            (!hasClassToken(c.attrs, 'cz-inline-check-box') &&
              !hasClassToken(c.attrs, 'cz-inline-check-del') &&
              !c.attrs['data-cz-media'] &&
              !c.attrs['data-cz-check']),
        )
        .map(walk)
        .join('');
      return buildInlineCheckHtmlString(decodeHtmlEntities(rawText.replace(/<[^>]*>/g, '')), checked);
    }
    if (DROPPED_HTML_TAGS.has(tag)) return '';
    if (!ALLOWED_HTML_TAGS.has(tag)) return node.children.map(walk).join('');
    const normTag =
      tag === 'STRONG' ? 'b' : tag === 'EM' ? 'i' : tag === 'DEL' || tag === 'STRIKE' ? 's' : tag.toLowerCase();
    if (normTag === 'br') return '<br>';
    const inner = node.children.map(walk).join('');
    if (normTag === 'a') {
      const safeHref = normalizeSafeHttpUrl(node.attrs['href'] ?? '');
      return safeHref
        ? `<a href="${escapeAttr(safeHref)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
        : `<a>${inner}</a>`;
    }
    return `<${normTag}>${inner}</${normTag}>`;
  };
  return nodes.map(walk).join('');
}

export function htmlStringToFragment(doc: Document, rawHtml: string): DocumentFragment {
  const outFrag = doc.createDocumentFragment();
  if (!rawHtml) return outFrag;
  const astNodes = parseRawHtmlTree(rawHtml);

  const cleanAstNode = (node: ParsedHtmlNode): Node | null => {
    if (node.kind === 'text') {
      return doc.createTextNode(node.text);
    }
    const tag = node.tag;
    const mediaKind = node.attrs['data-cz-media'];
    if ((tag === 'FIGURE' || tag === 'DIV') && (mediaKind === 'image' || mediaKind === 'video')) {
      return createInlineMediaElement(doc, {
        kind: mediaKind,
        src: node.attrs['data-src'] ?? '',
        caption: node.attrs['data-caption'],
        sourceUrl: node.attrs['data-source'],
      });
    }

    if ((tag === 'DIV' || tag === 'LI') && node.attrs['data-cz-check'] === '1') {
      const box = findFirstElementByClass(node.children, 'cz-inline-checkbox');
      const checked = box
        ? 'checked' in box.attrs || node.attrs['data-checked'] === 'true'
        : node.attrs['data-checked'] === 'true';
      const textHost = findFirstElementByClass(node.children, 'cz-inline-check-text') ?? node;
      const cleanedChildren: Node[] = [];
      for (const child of textHost.children) {
        if (
          child.kind === 'el' &&
          (hasClassToken(child.attrs, 'cz-inline-check-box') ||
            hasClassToken(child.attrs, 'cz-inline-check-del') ||
            Boolean(child.attrs['data-cz-media']) ||
            Boolean(child.attrs['data-cz-check']))
        ) {
          continue;
        }
        const cleaned = cleanAstNode(child);
        if (cleaned) cleanedChildren.push(cleaned);
      }
      return createInlineCheckElement(doc, checked, cleanedChildren);
    }

    if (DROPPED_HTML_TAGS.has(tag)) return null;

    if (!ALLOWED_HTML_TAGS.has(tag)) {
      const frag = doc.createDocumentFragment();
      for (const child of node.children) {
        const cleaned = cleanAstNode(child);
        if (cleaned) frag.appendChild(cleaned);
      }
      return frag;
    }

    const normalizedTag =
      tag === 'STRONG' ? 'b' : tag === 'EM' ? 'i' : tag === 'DEL' || tag === 'STRIKE' ? 's' : tag.toLowerCase();
    const out = doc.createElement(normalizedTag);

    if (normalizedTag === 'a') {
      const safeHref = normalizeSafeHttpUrl(node.attrs['href'] ?? '');
      if (safeHref) {
        out.setAttribute('href', safeHref);
        out.setAttribute('target', '_blank');
        out.setAttribute('rel', 'noopener noreferrer');
      }
    }

    for (const child of node.children) {
      const cleaned = cleanAstNode(child);
      if (cleaned) out.appendChild(cleaned);
    }
    return out;
  };

  for (const astNode of astNodes) {
    const cleaned = cleanAstNode(astNode);
    if (cleaned) outFrag.appendChild(cleaned);
  }
  return outFrag;
}

export function sanitizeNoteHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  return serializeAstToSafeHtml(parseRawHtmlTree(rawHtml));
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  const astNodes = parseRawHtmlTree(html);

  const walkAst = (node: ParsedHtmlNode): string => {
    if (node.kind === 'text') return node.text;
    const tag = node.tag;
    const mediaKind = node.attrs['data-cz-media'];
    if (mediaKind === 'image' || mediaKind === 'video') {
      const cap = node.attrs['data-caption'];
      return cap ? `[${mediaKind}: ${cap}]\n` : `[${mediaKind}]\n`;
    }
    if (node.attrs['data-cz-check'] === '1') {
      const box = findFirstElementByClass(node.children, 'cz-inline-checkbox');
      const checked = box
        ? 'checked' in box.attrs || node.attrs['data-checked'] === 'true'
        : node.attrs['data-checked'] === 'true';
      const host = findFirstElementByClass(node.children, 'cz-inline-check-text') ?? node;
      const txt = host.children.map(walkAst).join('').trim();
      return `${checked ? '[x]' : '[ ]'} ${txt}\n`;
    }
    if (tag === 'BR') return '\n';
    if (DROPPED_HTML_TAGS.has(tag)) return '';
    const inner = node.children.map(walkAst).join('');
    if (tag === 'LI') return `• ${inner}\n`;
    if (tag === 'P' || tag === 'DIV' || tag === 'UL' || tag === 'OL') return `${inner}\n`;
    return inner;
  };

  return astNodes.map(walkAst).join('').replace(/\n{3,}/g, '\n\n').trim();
}

export function normalizeNoteContent(content: NoteContentPayload): NoteContentPayload {
  const hasLegacyChecklist = content.checklist.length > 0;
  const hasLegacyMedia = content.media.length > 0;
  let html =
    typeof content.bodyHtml === 'string' && content.bodyHtml.length > 0
      ? sanitizeNoteHtml(content.bodyHtml)
      : plainTextToHtml(content.body);

  if (!hasLegacyChecklist && !hasLegacyMedia) {
    return {
      ...content,
      bodyHtml: html,
    };
  }

  const parts: string[] = [];
  if (html.trim()) parts.push(html);
  for (const item of content.checklist) {
    parts.push(buildInlineCheckHtmlString(item.text, item.done));
  }
  for (const m of content.media) {
    const mediaHtml = buildInlineMediaHtmlString(m);
    if (mediaHtml) parts.push(mediaHtml);
  }

  const combined = sanitizeNoteHtml(parts.join(''));
  const plain = htmlToPlainText(combined);
  return {
    ...content,
    body: plain,
    bodyHtml: combined,
    checklist: [],
    media: [],
  };
}

export function elementChildrenToSafeHtml(root: Element): string {
  const serializeNode = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    const mediaKind = el.getAttribute('data-cz-media');
    if ((tag === 'FIGURE' || tag === 'DIV') && (mediaKind === 'image' || mediaKind === 'video')) {
      return buildCanonicalMediaFigureTag({
        kind: mediaKind,
        src: el.getAttribute('data-src') ?? '',
        caption: el.getAttribute('data-caption') ?? undefined,
        sourceUrl: el.getAttribute('data-source') ?? undefined,
      });
    }

    if ((tag === 'DIV' || tag === 'LI') && el.getAttribute('data-cz-check') === '1') {
      const box = el.querySelector('input.cz-inline-checkbox') as HTMLInputElement | null;
      const checked = box
        ? box.hasAttribute('checked') || box.checked || el.getAttribute('data-checked') === 'true'
        : el.getAttribute('data-checked') === 'true';
      const host = el.querySelector('.cz-inline-check-text') ?? el;
      const text = (host.textContent ?? '').replace(/\u200B/g, '');
      return buildInlineCheckHtmlString(text, checked);
    }

    if (DROPPED_HTML_TAGS.has(tag)) return '';
    if (!ALLOWED_HTML_TAGS.has(tag)) {
      return Array.from(el.childNodes).map(serializeNode).join('');
    }
    const normTag =
      tag === 'STRONG' ? 'b' : tag === 'EM' ? 'i' : tag === 'DEL' || tag === 'STRIKE' ? 's' : tag.toLowerCase();
    if (normTag === 'br') return '<br>';
    const inner = Array.from(el.childNodes).map(serializeNode).join('');
    if (normTag === 'a') {
      const safeHref = normalizeSafeHttpUrl(el.getAttribute('href') ?? '');
      return safeHref
        ? `<a href="${escapeAttr(safeHref)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
        : `<a>${inner}</a>`;
    }
    return `<${normTag}>${inner}</${normTag}>`;
  };
  return Array.from(root.childNodes).map(serializeNode).join('');
}

export function extractClipFromContextTarget(
  target: EventTarget | null,
  pageTitle: string,
  pageUrl: string,
): PendingNoteClip | null {
  const sourceUrl = normalizeSafeHttpUrl(pageUrl) ?? undefined;
  const selection =
    typeof window !== 'undefined' && window.getSelection
      ? String(window.getSelection()).trim()
      : '';

  if (target instanceof HTMLImageElement && normalizeSafeHttpUrl(target.currentSrc || target.src)) {
    return {
      id: makeUniqueId('clip'),
      kind: 'image',
      src: target.currentSrc || target.src,
      sourceUrl,
      pageTitle,
      createdAt: Date.now(),
    };
  }
  if (target instanceof HTMLVideoElement) {
    const rawVideoSrc = target.currentSrc || target.src;
    if (normalizeSafeHttpUrl(rawVideoSrc)) {
      return {
        id: makeUniqueId('clip'),
        kind: 'video',
        src: rawVideoSrc,
        sourceUrl,
        pageTitle,
        createdAt: Date.now(),
      };
    }
    const ytWatch = sourceUrl && parseVideoSource(sourceUrl);
    if (ytWatch) {
      return {
        id: makeUniqueId('clip'),
        kind: 'video',
        src: sourceUrl,
        sourceUrl,
        pageTitle,
        createdAt: Date.now(),
      };
    }
  }
  if (selection) {
    return {
      id: makeUniqueId('clip'),
      kind: 'text',
      text: selection,
      sourceUrl,
      pageTitle,
      createdAt: Date.now(),
    };
  }
  return null;
}

export function getEffectiveNoteHtml(content: NoteContentPayload): string {
  return normalizeNoteContent(content).bodyHtml ?? '';
}

export function clampNoteOpacity(value: unknown, fallback = 100): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(15, Math.round(value)));
}

export function isValidNoteColor(value: unknown): value is NoteColorId {
  return typeof value === 'string' && NOTE_COLORS.includes(value as NoteColorId);
}

export function normalizeSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeImageSrc(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  return normalizeSafeHttpUrl(trimmed);
}

export function normalizeVideoSrc(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:video\/(?:mp4|webm|ogg);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  return normalizeSafeHttpUrl(trimmed);
}

export type ParsedVideoEmbed =
  | { kind: 'iframe'; embedUrl: string; provider: 'youtube' | 'vimeo' }
  | { kind: 'video'; src: string };

export function parseVideoSource(raw: string): ParsedVideoEmbed | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:video\/(?:mp4|webm|ogg);base64,/i.test(trimmed)) {
    return { kind: 'video', src: trimmed };
  }
  const safe = normalizeSafeHttpUrl(trimmed);
  if (!safe) return null;

  try {
    const url = new URL(safe);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (url.pathname === '/watch') {
        const id = url.searchParams.get('v');
        if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
          return {
            kind: 'iframe',
            embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
            provider: 'youtube',
          };
        }
      }
      const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      if (match) {
        return {
          kind: 'iframe',
          embedUrl: `https://www.youtube-nocookie.com/embed/${match[1]}`,
          provider: 'youtube',
        };
      }
    }

    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return {
          kind: 'iframe',
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
          provider: 'youtube',
        };
      }
    }

    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const match = url.pathname.match(/\/(?:video\/)?(\d{6,12})/);
      if (match) {
        return {
          kind: 'iframe',
          embedUrl: `https://player.vimeo.com/video/${match[1]}`,
          provider: 'vimeo',
        };
      }
    }

    if (/\.(?:mp4|webm|ogg|ogv|mov|m4v)(?:$|\?)/i.test(url.pathname + url.search)) {
      return { kind: 'video', src: safe };
    }
  } catch {
    return null;
  }

  return null;
}

function isValidChecklistItem(item: unknown): item is NoteChecklistItem {
  if (typeof item !== 'object' || item === null) return false;
  const v = item as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.text === 'string' && typeof v.done === 'boolean';
}

function isValidMediaItem(item: unknown): item is NoteMediaItem {
  if (typeof item !== 'object' || item === null) return false;
  const v = item as Record<string, unknown>;
  if (typeof v.id !== 'string' || typeof v.src !== 'string' || typeof v.addedAt !== 'number') {
    return false;
  }
  if (v.kind === 'image') return normalizeImageSrc(v.src) !== null;
  if (v.kind === 'video') return normalizeVideoSrc(v.src) !== null;
  return false;
}

export function isValidNoteContent(value: unknown): value is NoteContentPayload {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.body === 'string' &&
    (v.bodyHtml === undefined || typeof v.bodyHtml === 'string') &&
    Array.isArray(v.checklist) &&
    v.checklist.every(isValidChecklistItem) &&
    Array.isArray(v.media) &&
    v.media.every(isValidMediaItem) &&
    (v.sourceUrl === undefined || typeof v.sourceUrl === 'string')
  );
}

function isValidPendingClip(value: unknown): value is PendingNoteClip {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || typeof v.createdAt !== 'number') return false;
  return v.kind === 'text' || v.kind === 'image' || v.kind === 'video';
}

export function isValidStickyNote(value: unknown): value is StickyNote {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.id.length > 0 &&
    typeof v.title === 'string' &&
    isValidNoteColor(v.color) &&
    (v.opacity === undefined || (typeof v.opacity === 'number' && Number.isFinite(v.opacity))) &&
    typeof v.x === 'number' &&
    Number.isFinite(v.x) &&
    typeof v.y === 'number' &&
    Number.isFinite(v.y) &&
    typeof v.width === 'number' &&
    Number.isFinite(v.width) &&
    (v.height === undefined || (typeof v.height === 'number' && Number.isFinite(v.height))) &&
    typeof v.zIndex === 'number' &&
    Number.isFinite(v.zIndex) &&
    typeof v.collapsed === 'boolean' &&
    typeof v.pinned === 'boolean' &&
    typeof v.locked === 'boolean' &&
    (v.sites === undefined ||
      (Array.isArray(v.sites) && v.sites.every((s) => typeof s === 'string'))) &&
    (v.showOnAllSites === undefined || typeof v.showOnAllSites === 'boolean') &&
    (v.webHidden === undefined || typeof v.webHidden === 'boolean') &&
    (v.hiddenSites === undefined ||
      (Array.isArray(v.hiddenSites) && v.hiddenSites.every((s) => typeof s === 'string'))) &&
    (v.privateWebHidden === undefined || typeof v.privateWebHidden === 'boolean') &&
    (v.privateHiddenSites === undefined ||
      (Array.isArray(v.privateHiddenSites) && v.privateHiddenSites.every((s) => typeof s === 'string'))) &&
    isValidNoteContent(v.content) &&
    (v.encrypted === undefined || isValidEncryptedEnvelope(v.encrypted)) &&
    (v.pendingClips === undefined ||
      (Array.isArray(v.pendingClips) && v.pendingClips.every(isValidPendingClip))) &&
    typeof v.createdAt === 'number' &&
    typeof v.updatedAt === 'number'
  );
}

export function isValidStickyNotesState(value: unknown): value is StickyNotesState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.version === 2 && Array.isArray(v.notes) && v.notes.every(isValidStickyNote);
}

export function clampNotePosition(
  x: number,
  y: number,
  width: number,
  viewportWidth?: number,
  viewportHeight?: number,
): { x: number; y: number } {
  const vw =
    viewportWidth ?? (typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280);
  const vh =
    viewportHeight ?? (typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720);
  const effectiveWidth = Math.min(width, Math.max(200, vw - 16));
  const maxX = Math.max(8, vw - effectiveWidth - 8);
  const maxY = Math.max(8, vh - 68);
  return {
    x: Math.round(Math.min(Math.max(8, x), maxX)),
    y: Math.round(Math.min(Math.max(8, y), maxY)),
  };
}

export function nextZIndex(notes: StickyNote[]): number {
  return notes.reduce((max, n) => Math.max(max, n.zIndex), 10) + 1;
}

export function createStickyNote(
  overrides: Partial<StickyNote> & { notesForLayout?: StickyNote[] } = {},
): StickyNote {
  const existing = overrides.notesForLayout ?? [];
  const count = existing.length;
  const defaultOffsetX = 28 + (count % 5) * 28;
  const defaultOffsetY = 82 + (count % 5) * 26;
  const width = overrides.width ?? DEFAULT_NOTE_WIDTH;
  const pos = clampNotePosition(
    overrides.x ?? defaultOffsetX,
    overrides.y ?? defaultOffsetY,
    width,
  );
  const now = Date.now();
  return {
    id: overrides.id ?? makeUniqueId('sn'),
    title: overrides.title ?? '',
    color: overrides.color ?? NOTE_COLORS[count % 6],
    opacity: overrides.opacity,
    x: pos.x,
    y: pos.y,
    width,
    height: overrides.height,
    zIndex: overrides.zIndex ?? nextZIndex(existing),
    collapsed: overrides.collapsed ?? false,
    pinned: overrides.pinned ?? true,
    locked: overrides.locked ?? false,
    sites: overrides.sites,
    showOnAllSites: overrides.showOnAllSites,
    webHidden: overrides.webHidden,
    hiddenSites: overrides.hiddenSites,
    privateWebHidden: overrides.privateWebHidden,
    privateHiddenSites: overrides.privateHiddenSites,
    content: overrides.content ?? emptyNoteContent(),
    encrypted: overrides.encrypted,
    pendingClips: overrides.pendingClips,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

export function mergeClipIntoContent(
  content: NoteContentPayload,
  clip: PendingNoteClip,
): NoteContentPayload {
  const base = normalizeNoteContent(content);
  const existingHtml = base.bodyHtml ?? '';

  if (clip.kind === 'text' && clip.text) {
    const clean = clip.text.trim();
    if (!clean) return base;
    const nextHtml = existingHtml.trim()
      ? `${existingHtml}<p>${plainTextToHtml(clean)}</p>`
      : `<p>${plainTextToHtml(clean)}</p>`;
    const cleanHtml = sanitizeNoteHtml(nextHtml);
    return {
      ...base,
      body: htmlToPlainText(cleanHtml),
      bodyHtml: cleanHtml,
      sourceUrl: base.sourceUrl || clip.sourceUrl,
    };
  }
  if ((clip.kind === 'image' || clip.kind === 'video') && clip.src) {
    const mediaHtml = buildInlineMediaHtmlString({
      kind: clip.kind,
      src: clip.src,
      caption: clip.pageTitle,
      sourceUrl: clip.sourceUrl,
    });
    if (!mediaHtml) return base;
    const nextHtml = sanitizeNoteHtml(`${existingHtml}${mediaHtml}`);
    return {
      ...base,
      body: htmlToPlainText(nextHtml),
      bodyHtml: nextHtml,
      sourceUrl: base.sourceUrl || clip.sourceUrl,
    };
  }
  return base;
}

export function mergePendingClips(note: StickyNote, content: NoteContentPayload): NoteContentPayload {
  if (!note.pendingClips || note.pendingClips.length === 0) return content;
  return note.pendingClips.reduce((acc, clip) => mergeClipIntoContent(acc, clip), content);
}

export function extractSiteHost(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host) return null;
    return parsed.port ? `${host}:${parsed.port}` : host;
  } catch {
    return null;
  }
}

export function extractExactPagePattern(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host) return null;
    const authority = parsed.port ? `${host}:${parsed.port}` : host;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const suffix = parsed.search ? `${cleanPath}${parsed.search}` : cleanPath;
    if (!suffix || suffix === '/') return authority;
    return `${authority}${suffix}`;
  } catch {
    return null;
  }
}

export function normalizeSitePattern(raw: string): string | null {
  let cleaned = raw.trim();
  if (!cleaned || /\s/.test(cleaned)) return null;
  if (cleaned === '*' || cleaned === '*/*') return '*';

  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('chrome:') ||
    lower.startsWith('edge:') ||
    lower.startsWith('about:')
  ) {
    return null;
  }

  cleaned = cleaned.replace(/^https?:\/\//i, '').replace(/^\*+:\/\//i, '');
  cleaned = cleaned.split('#')[0];
  if (!cleaned) return null;

  const slashIdx = cleaned.indexOf('/');
  const queryIdx = cleaned.indexOf('?');
  const splitIdx =
    slashIdx === -1
      ? queryIdx
      : queryIdx === -1
        ? slashIdx
        : Math.min(slashIdx, queryIdx);

  const rawAuthority = (splitIdx === -1 ? cleaned : cleaned.slice(0, splitIdx)).toLowerCase();
  const rawSuffix = splitIdx === -1 ? '' : cleaned.slice(splitIdx);

  let wildcardSub = false;
  let hostPort = rawAuthority;
  if (hostPort.startsWith('*.')) {
    wildcardSub = true;
    hostPort = hostPort.slice(2);
  }
  if (!hostPort || hostPort.includes('*')) return null;

  const colonIdx = hostPort.lastIndexOf(':');
  let host = hostPort;
  let port = '';
  if (colonIdx !== -1) {
    host = hostPort.slice(0, colonIdx);
    port = hostPort.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(port)) return null;
    const portNum = Number(port);
    if (portNum < 1 || portNum > 65535) return null;
  }

  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) return null;
  if (host !== 'localhost' && !host.includes('.') && !wildcardSub) return null;

  const normalizedAuthority = `${wildcardSub ? '*.' : ''}${host}${port ? `:${port}` : ''}`;
  let suffix = rawSuffix;
  if (suffix.includes('?')) {
    const qStart = suffix.indexOf('?');
    const p = suffix.slice(0, qStart).replace(/\/+$/, '');
    const q = suffix.slice(qStart);
    suffix = `${p}${q}`;
  } else {
    suffix = suffix.replace(/\/+$/, '');
  }

  if (!suffix || suffix === '/') return normalizedAuthority;
  return `${normalizedAuthority}${suffix.startsWith('?') ? `/${suffix}` : suffix}`;
}

export function addSitePatternToList(sites: string[] | undefined, rawPattern: string): string[] {
  const norm = normalizeSitePattern(rawPattern);
  const current = Array.isArray(sites) ? sites : [];
  if (!norm) return current;
  if (current.includes(norm)) return current;
  return [...current, norm];
}

function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function doesSitePatternMatchUrl(rawPattern: string, rawUrl: string): boolean {
  const norm = normalizeSitePattern(rawPattern);
  if (!norm) return false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (norm === '*') return true;

  const slashIdx = norm.indexOf('/');
  const patAuthority = slashIdx === -1 ? norm : norm.slice(0, slashIdx);
  const patSuffix = slashIdx === -1 ? '' : norm.slice(slashIdx);

  const wildcardSub = patAuthority.startsWith('*.');
  const patHostPort = wildcardSub ? patAuthority.slice(2) : patAuthority;
  const colonIdx = patHostPort.lastIndexOf(':');
  const patHost = colonIdx === -1 ? patHostPort : patHostPort.slice(0, colonIdx);
  const patPort = colonIdx === -1 ? '' : patHostPort.slice(colonIdx + 1);

  const urlHost = parsed.hostname.toLowerCase();
  const urlPort = parsed.port;

  if (patPort && patPort !== urlPort) return false;

  if (wildcardSub) {
    if (urlHost !== patHost && !urlHost.endsWith(`.${patHost}`)) {
      return false;
    }
  } else {
    const barePat = patHost.startsWith('www.') ? patHost.slice(4) : patHost;
    const bareUrl = urlHost.startsWith('www.') ? urlHost.slice(4) : urlHost;
    if (urlHost !== patHost && bareUrl !== barePat) {
      return false;
    }
  }

  if (!patSuffix) return true;

  const urlPath = parsed.pathname.replace(/\/+$/, '') || '/';
  const urlPathAndQuery = parsed.search ? `${urlPath}${parsed.search}` : urlPath;

  const qIdx = patSuffix.indexOf('?');
  if (qIdx !== -1) {
    const patPath = patSuffix.slice(0, qIdx).replace(/\/+$/, '') || '/';
    if (patPath.includes('*')) {
      return wildcardToRegExp(patSuffix).test(urlPathAndQuery);
    }
    return urlPathAndQuery === patSuffix || urlPathAndQuery.startsWith(`${patSuffix}&`);
  }

  const cleanPatPath = patSuffix.replace(/\/+$/, '') || '/';
  if (cleanPatPath.includes('*')) {
    return wildcardToRegExp(cleanPatPath).test(urlPath);
  }
  return urlPath === cleanPatPath || urlPath.startsWith(`${cleanPatPath}/`);
}

export function isIncognitoContextSync(): boolean {
  const g = globalThis as { chrome?: { extension?: { inIncognitoContext?: boolean } } };
  return Boolean(g.chrome?.extension?.inIncognitoContext);
}

export async function detectTabIncognitoContext(): Promise<boolean> {
  const g = globalThis as {
    chrome?: {
      extension?: { inIncognitoContext?: boolean };
      runtime?: {
        sendMessage?: (msg: unknown, cb: (res?: { isIncognito?: boolean }) => void) => void;
        lastError?: unknown;
      };
    };
  };
  const syncVal = Boolean(g.chrome?.extension?.inIncognitoContext);
  const send = g.chrome?.runtime?.sendMessage;
  if (typeof send !== 'function') return syncVal;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (val: boolean) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer =
      typeof setTimeout === 'function' ? setTimeout(() => finish(syncVal), 120) : undefined;
    try {
      send({ type: 'CZW_GET_TAB_CONTEXT' }, (res) => {
        if (timer !== undefined) clearTimeout(timer);
        if (g.chrome?.runtime?.lastError || typeof res?.isIncognito !== 'boolean') {
          finish(syncVal);
          return;
        }
        finish(res.isIncognito);
      });
    } catch {
      if (timer !== undefined) clearTimeout(timer);
      finish(syncVal);
    }
  });
}

export function doesNoteMatchWebUrlRule(note: StickyNote, rawUrl: string): boolean {
  if (!extractSiteHost(rawUrl)) return false;
  if (note.showOnAllSites) return true;
  if (!Array.isArray(note.sites) || note.sites.length === 0) return false;
  return note.sites.some((pat) => doesSitePatternMatchUrl(pat, rawUrl));
}

export function isNoteHiddenOnWebUrl(
  note: StickyNote,
  rawUrl: string,
  isIncognito = false,
): boolean {
  const globalHidden = isIncognito ? Boolean(note.privateWebHidden) : Boolean(note.webHidden);
  if (globalHidden) return true;
  const host = extractSiteHost(rawUrl);
  if (!host) return false;
  const list = isIncognito ? note.privateHiddenSites : note.hiddenSites;
  return Array.isArray(list) && list.includes(host);
}

export function buildWebHidePatch(
  note: StickyNote,
  rawUrl: string,
  hidden: boolean,
  isIncognito = false,
): Partial<StickyNote> {
  const host = extractSiteHost(rawUrl);
  if (isIncognito) {
    const prev = Array.isArray(note.privateHiddenSites) ? note.privateHiddenSites : [];
    if (hidden) {
      if (!host) return { privateWebHidden: true };
      const next = prev.includes(host) ? prev : [...prev, host];
      return { privateHiddenSites: next };
    }
    const next = host ? prev.filter((h) => h !== host) : [];
    return { privateWebHidden: false, privateHiddenSites: next };
  }

  const prev = Array.isArray(note.hiddenSites) ? note.hiddenSites : [];
  if (hidden) {
    if (!host) return { webHidden: true };
    const next = prev.includes(host) ? prev : [...prev, host];
    return { hiddenSites: next };
  }
  const next = host ? prev.filter((h) => h !== host) : [];
  return { webHidden: false, hiddenSites: next };
}

export function shouldNoteShowOnWebUrl(
  note: StickyNote,
  rawUrl: string,
  isIncognito = false,
): boolean {
  if (isNoteHiddenOnWebUrl(note, rawUrl, isIncognito)) return false;
  return doesNoteMatchWebUrlRule(note, rawUrl);
}

function getChromeLocal(): ChromeStorageArea | undefined {
  const g = globalThis as { chrome?: { storage?: { local?: ChromeStorageArea } } };
  return g.chrome?.storage?.local;
}

function canUseOwnLocalStorage(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  const proto = window.location?.protocol ?? '';
  // Never mirror private user notes into a visited third-party website's localStorage
  if (getChromeLocal() && (proto === 'http:' || proto === 'https:')) {
    return false;
  }
  return true;
}

function mirrorToLocalStorage(key: string, value: unknown): boolean {
  try {
    if (!canUseOwnLocalStorage()) return true;
    if (value === null) {
      window.localStorage.removeItem(key);
      return true;
    }
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function normalizeStickyNotesState(state: StickyNotesState): StickyNotesState {
  return {
    version: 2,
    notes: state.notes.map((n) =>
      n.locked ? n : { ...n, content: normalizeNoteContent(n.content) },
    ),
  };
}

export async function loadStickyNotesState(storage: StorageAdapter): Promise<StickyNotesState> {
  const v2 = await storage.get<StickyNotesState | null>(
    STICKY_NOTES_STORAGE_KEY,
    null,
    (v): v is StickyNotesState | null => v === null || isValidStickyNotesState(v),
  );
  if (v2 && isValidStickyNotesState(v2)) {
    return normalizeStickyNotesState(v2);
  }

  // Fallback check directly on localStorage in case extension storage wasn't initialized yet
  try {
    if (canUseOwnLocalStorage()) {
      const raw = window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (isValidStickyNotesState(parsed)) return normalizeStickyNotesState(parsed);
      }
    }
  } catch {
    // Ignore malformed localStorage
  }

  // One-time migration from legacy czw_notes_v1 checklist items
  const legacy = await storage.get<{ items: NoteChecklistItem[] } | null>(
    LEGACY_NOTES_STORAGE_KEY,
    null,
    (v): v is { items: NoteChecklistItem[] } | null =>
      v === null ||
      (typeof v === 'object' &&
        v !== null &&
        Array.isArray((v as { items?: unknown }).items) &&
        (v as { items: unknown[] }).items.every(isValidChecklistItem)),
  );

  if (legacy && legacy.items.length > 0) {
    const inlineContent = normalizeNoteContent({
      body: '',
      checklist: legacy.items,
      media: [],
    });
    const migrated: StickyNotesState = {
      version: 2,
      notes: [
        createStickyNote({
          id: 'sn-migrated-v1',
          title: 'Notes',
          color: 'amber',
          content: inlineContent,
        }),
      ],
    };
    await saveStickyNotesState(storage, migrated);
    return migrated;
  }

  return { version: 2, notes: [] };
}

export async function saveStickyNotesState(
  storage: StorageAdapter,
  state: StickyNotesState,
): Promise<{ ok: boolean; quotaExceeded: boolean }> {
  const localOk = mirrorToLocalStorage(STICKY_NOTES_STORAGE_KEY, state);
  const chromeArea = getChromeLocal();
  if (chromeArea) {
    await storage.set(STICKY_NOTES_STORAGE_KEY, state);
    return { ok: true, quotaExceeded: !localOk };
  }
  await storage.set(STICKY_NOTES_STORAGE_KEY, state);
  return { ok: localOk, quotaExceeded: !localOk };
}

export async function loadMasterPasswordConfig(
  storage: StorageAdapter,
): Promise<MasterPasswordConfig | null> {
  const config = await storage.get<MasterPasswordConfig | null>(
    NOTES_MASTER_KEY,
    null,
    (v): v is MasterPasswordConfig | null => v === null || isValidMasterConfig(v),
  );
  if (config) return config;

  try {
    if (canUseOwnLocalStorage()) {
      const raw = window.localStorage.getItem(NOTES_MASTER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (isValidMasterConfig(parsed)) return parsed;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function saveMasterPasswordConfig(
  storage: StorageAdapter,
  config: MasterPasswordConfig | null,
): Promise<void> {
  mirrorToLocalStorage(NOTES_MASTER_KEY, config);
  if (config === null) {
    await storage.remove(NOTES_MASTER_KEY);
  } else {
    await storage.set(NOTES_MASTER_KEY, config);
  }
}

export async function consumeFocusNoteId(storage: StorageAdapter): Promise<string | null> {
  const id = await storage.get<string | null>(
    FOCUS_NOTE_ID_KEY,
    null,
    (v): v is string | null => v === null || typeof v === 'string',
  );
  if (id) {
    await storage.remove(FOCUS_NOTE_ID_KEY);
    mirrorToLocalStorage(FOCUS_NOTE_ID_KEY, null);
    return id;
  }
  return null;
}

export function subscribeNotesChanges(callbacks: {
  onNotesChange: (next: StickyNotesState) => void;
  onMasterChange: (next: MasterPasswordConfig | null) => void;
  onFocusNote?: (noteId: string) => void;
  onSettingsChange?: (next: AppSettings) => void;
  onLinksChange?: (next: QuickLink[]) => void;
}): () => void {
  const onStorageEvent = (event: StorageEvent) => {
    if (!canUseOwnLocalStorage()) return;
    if (!event.key || event.newValue === null) {
      if (event.key === NOTES_MASTER_KEY) callbacks.onMasterChange(null);
      return;
    }
    try {
      const parsed = JSON.parse(event.newValue) as unknown;
      if (event.key === STICKY_NOTES_STORAGE_KEY && isValidStickyNotesState(parsed)) {
        callbacks.onNotesChange(normalizeStickyNotesState(parsed));
      } else if (event.key === NOTES_MASTER_KEY && isValidMasterConfig(parsed)) {
        callbacks.onMasterChange(parsed);
      } else if (event.key === FOCUS_NOTE_ID_KEY && typeof parsed === 'string') {
        callbacks.onFocusNote?.(parsed);
      } else if (event.key === SETTINGS_STORAGE_KEY && isValidSettings(parsed)) {
        callbacks.onSettingsChange?.(parsed);
      } else if (event.key === QUICK_LINKS_STORAGE_KEY && isValidQuickLinks(parsed)) {
        callbacks.onLinksChange?.(parsed);
      }
    } catch {
      // Ignore invalid external JSON
    }
  };

  window.addEventListener('storage', onStorageEvent);

  const g = globalThis as {
    chrome?: {
      storage?: {
        onChanged?: {
          addListener: (
            cb: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
          ) => void;
          removeListener: (
            cb: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
          ) => void;
        };
      };
    };
  };

  const onChromeChanged = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    if (changes[STICKY_NOTES_STORAGE_KEY]) {
      const val = changes[STICKY_NOTES_STORAGE_KEY].newValue;
      if (isValidStickyNotesState(val)) {
        const normalized = normalizeStickyNotesState(val);
        mirrorToLocalStorage(STICKY_NOTES_STORAGE_KEY, normalized);
        callbacks.onNotesChange(normalized);
      }
    }
    if (changes[NOTES_MASTER_KEY]) {
      const val = changes[NOTES_MASTER_KEY].newValue;
      if (val === undefined || val === null) {
        mirrorToLocalStorage(NOTES_MASTER_KEY, null);
        callbacks.onMasterChange(null);
      } else if (isValidMasterConfig(val)) {
        mirrorToLocalStorage(NOTES_MASTER_KEY, val);
        callbacks.onMasterChange(val);
      }
    }
    if (changes[FOCUS_NOTE_ID_KEY]) {
      const val = changes[FOCUS_NOTE_ID_KEY].newValue;
      if (typeof val === 'string' && val.length > 0) {
        callbacks.onFocusNote?.(val);
      }
    }
    if (changes[SETTINGS_STORAGE_KEY]) {
      const val = changes[SETTINGS_STORAGE_KEY].newValue;
      if (isValidSettings(val)) {
        callbacks.onSettingsChange?.(val);
      }
    }
    if (changes[QUICK_LINKS_STORAGE_KEY]) {
      const val = changes[QUICK_LINKS_STORAGE_KEY].newValue;
      if (isValidQuickLinks(val)) {
        callbacks.onLinksChange?.(val);
      }
    }
  };

  g.chrome?.storage?.onChanged?.addListener(onChromeChanged);

  return () => {
    window.removeEventListener('storage', onStorageEvent);
    g.chrome?.storage?.onChanged?.removeListener(onChromeChanged);
  };
}

export async function readImageFileAsDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });

  // Downscale large images so localStorage holds them cleanly
  if (file.size <= 160 * 1024 && !file.type.includes('svg')) {
    return rawDataUrl;
  }

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 640) * scale));
      const h = Math.max(1, Math.round((img.height || 480) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

export async function readVideoFileAsDataUrl(file: File): Promise<string> {
  if (file.size > MAX_LOCAL_VIDEO_BYTES) {
    throw new Error('VIDEO_TOO_LARGE');
  }
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read video file.'));
    };
    reader.onerror = () => reject(new Error('Could not read video file.'));
    reader.readAsDataURL(file);
  });
}
