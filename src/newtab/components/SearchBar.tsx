import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { t } from '../../core/i18n';
import type { AppSettings, Locale } from '../../core/types';
import { SEARCH_ENGINES, buildSearchUrl } from '../searchEngines';

export interface SearchBarProps {
  search: AppSettings['search'];
  locale: Locale;
  onChangeEngine: (engineId: string) => void;
  onFocusChange?: (focused: boolean) => void;
}

export function SearchBar({
  search,
  locale,
  onChangeEngine,
  onFocusChange,
}: SearchBarProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!search.enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if (
        (event.key === '/' && !isEditable) ||
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')
      ) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [search.enabled]);

  if (!search.enabled) return null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    const url = buildSearchUrl(query, search.engineId, search.customUrlTemplate);
    if (search.openInNewTab) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      window.location.assign(url);
    }
  };

  return (
    <form className="cz-search-form cz-enter-2" onSubmit={handleSubmit} role="search">
      <label className="cz-sr-only" htmlFor="cz-search-engine">
        {t(locale, 'search.engineLabel')}
      </label>
      <select
        id="cz-search-engine"
        className="cz-search-engine"
        value={search.engineId}
        onChange={(e) => onChangeEngine(e.target.value)}
        aria-label={t(locale, 'search.engineLabel')}
      >
        {SEARCH_ENGINES.map((engine) => (
          <option key={engine.id} value={engine.id}>
            {engine.label}
          </option>
        ))}
        {search.customUrlTemplate.trim() && (
          <option value="custom">{locale === 'id' ? 'Kustom' : 'Custom'}</option>
        )}
      </select>
      <input
        ref={inputRef}
        type="search"
        className="cz-search-input"
        aria-label={search.placeholderOverride.trim() || t(locale, 'search.placeholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
        placeholder={search.placeholderOverride.trim() || t(locale, 'search.placeholder')}
        autoComplete="off"
      />
      <button
        type="submit"
        className="cz-search-submit"
        aria-label={locale === 'id' ? 'Cari' : 'Search'}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
    </form>
  );
}
