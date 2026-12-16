const sheetMap = new WeakMap<Document, CSSStyleSheet>();

export function applyCustomCss(cssText: string, doc: Document = document): boolean {
  const trimmed = cssText.trim();
  const docWithSheets = doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] };

  try {
    if (typeof CSSStyleSheet !== 'undefined' && Array.isArray(docWithSheets.adoptedStyleSheets)) {
      let sheet = sheetMap.get(doc);
      if (!sheet) {
        sheet = new CSSStyleSheet();
        sheetMap.set(doc, sheet);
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
    return false;
  }

  // Fallback for test environments without adoptedStyleSheets
  try {
    let styleEl = doc.getElementById('czw-custom-css') as HTMLStyleElement | null;
    if (!trimmed) {
      styleEl?.remove();
      return true;
    }
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = 'czw-custom-css';
      doc.head?.appendChild(styleEl);
    }
    styleEl.textContent = trimmed;
    return true;
  } catch {
    return false;
  }
}
