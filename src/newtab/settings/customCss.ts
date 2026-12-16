let activeSheet: CSSStyleSheet | null = null;

export function applyCustomCss(cssText: string, doc: Document = document): void {
  const trimmed = cssText.trim();
  const docWithSheets = doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] };

  try {
    if (typeof CSSStyleSheet !== 'undefined' && Array.isArray(docWithSheets.adoptedStyleSheets)) {
      if (!activeSheet) {
        activeSheet = new CSSStyleSheet();
      }
      if (typeof activeSheet.replaceSync === 'function') {
        activeSheet.replaceSync(trimmed);
        if (!docWithSheets.adoptedStyleSheets.includes(activeSheet)) {
          docWithSheets.adoptedStyleSheets = [...docWithSheets.adoptedStyleSheets, activeSheet];
        }
        return;
      }
    }
  } catch {
    // Ignore malformed CSS or restricted document instances
    return;
  }

  // Fallback for test environments without adoptedStyleSheets
  try {
    let styleEl = doc.getElementById('czw-custom-css') as HTMLStyleElement | null;
    if (!trimmed) {
      styleEl?.remove();
      return;
    }
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = 'czw-custom-css';
      doc.head?.appendChild(styleEl);
    }
    styleEl.textContent = trimmed;
  } catch {
    // Ignore environment limitations
  }
}
