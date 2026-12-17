export type EventRoot = Document | ShadowRoot;

export function getNodeEventRoot(node: Node | null | undefined): EventRoot {
  if (!node) return document;
  const root = node.getRootNode?.();
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    return root;
  }
  return document;
}

export function getActiveElementInRoot(node: Node | null | undefined): Element | null {
  const root = getNodeEventRoot(node);
  return root.activeElement ?? document.activeElement;
}

export function getSelectionForNode(node: Node | null | undefined): Selection | null {
  const root = node?.getRootNode?.();
  if (
    root &&
    typeof (root as ShadowRoot & { getSelection?: () => Selection | null }).getSelection ===
      'function'
  ) {
    const shadowSel = (
      root as ShadowRoot & { getSelection: () => Selection | null }
    ).getSelection();
    if (shadowSel) return shadowSel;
  }
  return typeof window !== 'undefined' ? window.getSelection?.() ?? null : null;
}

export function getRangeInsideContainer(container: HTMLElement | null): Range | null {
  if (!container) return null;
  const sel = getSelectionForNode(container);
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (container.contains(range.commonAncestorContainer)) {
      return range;
    }
  }

  const root = container.getRootNode?.();
  const winSel =
    typeof window !== 'undefined'
      ? (window.getSelection?.() as
          | (Selection & {
              getComposedRanges?: (opts: { shadowRoots: ShadowRoot[] }) => StaticRange[];
            })
          | null)
      : null;

  if (
    typeof ShadowRoot !== 'undefined' &&
    root instanceof ShadowRoot &&
    winSel &&
    typeof winSel.getComposedRanges === 'function'
  ) {
    try {
      const composed = winSel.getComposedRanges({ shadowRoots: [root] });
      if (composed.length > 0) {
        const sr = composed[0];
        if (container.contains(sr.startContainer) && container.contains(sr.endContainer)) {
          const range = document.createRange();
          range.setStart(sr.startContainer, sr.startOffset);
          range.setEnd(sr.endContainer, sr.endOffset);
          return range;
        }
      }
    } catch {
      // Ignore if host browser restricts composed ranges here
    }
  }

  return null;
}

export function applyRangeToSelection(
  container: HTMLElement | null,
  range: Range,
): void {
  const sel = getSelectionForNode(container);
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Listens for pointer/mouse clicks outside `container`, supporting both Light DOM
 * and closed/open Shadow DOM boundaries without false positives.
 */
export function bindOutsideMouseDown(
  container: HTMLElement | null,
  onOutside: () => void,
): () => void {
  if (!container) return () => {};
  const root = getNodeEventRoot(container);

  const onRootMouseDown = (event: Event) => {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const inside = path.length > 0
      ? path.includes(container)
      : container.contains(event.target as Node);
    if (!inside) {
      onOutside();
    }
  };

  root.addEventListener('mousedown', onRootMouseDown);

  let onDocMouseDown: ((event: MouseEvent) => void) | null = null;
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    onDocMouseDown = (event: MouseEvent) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (event.target !== root.host && !path.includes(container)) {
        onOutside();
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
  }

  return () => {
    root.removeEventListener('mousedown', onRootMouseDown);
    if (onDocMouseDown) {
      document.removeEventListener('mousedown', onDocMouseDown);
    }
  };
}

export function bindEscapeKey(
  container: HTMLElement | null,
  onEscape: (event: KeyboardEvent) => void,
): () => void {
  const root = getNodeEventRoot(container);
  const handler = (event: Event) => {
    const ke = event as KeyboardEvent;
    if (ke.key === 'Escape') {
      onEscape(ke);
    }
  };
  root.addEventListener('keydown', handler);
  return () => root.removeEventListener('keydown', handler);
}
