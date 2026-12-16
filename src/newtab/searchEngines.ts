export interface SearchEngineOption {
  id: string;
  label: string;
  urlTemplate: string;
}

export const SEARCH_ENGINES: SearchEngineOption[] = [
  { id: 'google', label: 'Google', urlTemplate: 'https://www.google.com/search?q=%s' },
  { id: 'duckduckgo', label: 'DuckDuckGo', urlTemplate: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', label: 'Bing', urlTemplate: 'https://www.bing.com/search?q=%s' },
  { id: 'ecosia', label: 'Ecosia', urlTemplate: 'https://www.ecosia.org/search?q=%s' },
  { id: 'youtube', label: 'YouTube', urlTemplate: 'https://www.youtube.com/results?search_query=%s' },
  { id: 'wikipedia', label: 'Wikipedia', urlTemplate: 'https://en.wikipedia.org/w/index.php?search=%s' },
];

export function buildSearchUrl(
  query: string,
  engineId: string,
  customTemplate: string,
): string {
  const encoded = encodeURIComponent(query.trim());
  const defaultTemplate = SEARCH_ENGINES[0].urlTemplate;

  let template =
    engineId === 'custom'
      ? customTemplate.trim()
      : SEARCH_ENGINES.find((e) => e.id === engineId)?.urlTemplate ?? defaultTemplate;

  if (!template) {
    template = defaultTemplate;
  }

  if (template.includes('%s')) {
    const candidate = template.replaceAll('%s', encoded);
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return candidate;
      }
    } catch {
      return defaultTemplate.replace('%s', encoded);
    }
    return defaultTemplate.replace('%s', encoded);
  }

  try {
    const parsed = new URL(template);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return defaultTemplate.replace('%s', encoded);
    }
    parsed.searchParams.set('q', query.trim());
    return parsed.toString();
  } catch {
    return defaultTemplate.replace('%s', encoded);
  }
}
