export function adaptNotesCssForShadow(notesCss: string, baseCss: string): string {
  const converted = notesCss
    .replace(/html\[data-theme='light'\]/g, ".cz-web-notes-root[data-theme='light']")
    .replace(/html\[dir='rtl'\]/g, ".cz-web-notes-root[dir='rtl']")
    .replace(/(^|[^a-zA-Z0-9_.-])((?:\d*\.\d+|\d+))rem\b/g, (_match, prefix: string, rawNum: string) => {
      const px = Number((parseFloat(rawNum) * 16).toFixed(2));
      return `${prefix}${px}px`;
    });
  return `${baseCss}\n${converted}`;
}
