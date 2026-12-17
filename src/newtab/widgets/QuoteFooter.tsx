import { useEffect, useMemo, useState } from 'react';
import { IconRefresh } from '../../components/Icons';
import { t } from '../../core/i18n';
import { createStorageAdapter } from '../../core/storage';
import type { AppSettings, Locale, StorageAdapter } from '../../core/types';
import {
  fetchQuotesFromUrl,
  getEffectiveQuotesUrl,
  selectQuoteForDisplay,
} from './quotesService';
import type { QuoteItem } from './quotesService';

export interface QuoteFooterProps {
  locale: Locale;
  quotes: AppSettings['quotes'];
  storage?: StorageAdapter;
  fetchImpl?: typeof fetch;
}

export function QuoteFooter({
  locale,
  quotes,
  storage,
  fetchImpl,
}: QuoteFooterProps) {
  const resolvedStorage = useMemo(() => storage ?? createStorageAdapter(), [storage]);
  const [offset, setOffset] = useState(0);
  const [remoteState, setRemoteState] = useState<{ url: string; quotes: QuoteItem[] }>({
    url: '',
    quotes: [],
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveRemoteUrl = quotes.source === 'url' ? getEffectiveQuotesUrl(quotes, locale) : '';

  useEffect(() => {
    let active = true;
    if (!quotes.enabled || quotes.source !== 'url' || !effectiveRemoteUrl) {
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    fetchQuotesFromUrl(effectiveRemoteUrl, resolvedStorage, fetchImpl, locale).then((res) => {
      if (!active) return;
      setLoading(false);
      if (res.ok) {
        setRemoteState({ url: effectiveRemoteUrl, quotes: res.quotes });
        setErrorMsg(null);
      } else {
        setRemoteState({ url: effectiveRemoteUrl, quotes: [] });
        setErrorMsg(t(locale, 'quotes.error'));
      }
    });

    return () => {
      active = false;
    };
  }, [quotes.enabled, quotes.source, effectiveRemoteUrl, resolvedStorage, fetchImpl, locale]);

  if (!quotes.enabled) return null;

  const activeRemoteQuotes =
    remoteState.url === effectiveRemoteUrl ? remoteState.quotes : [];

  const activeQuote = selectQuoteForDisplay(
    quotes.source === 'url' && effectiveRemoteUrl ? { ...quotes, remoteUrl: effectiveRemoteUrl } : quotes,
    activeRemoteQuotes,
    locale,
    offset,
  );

  if (!activeQuote) {
    return (
      <div className="cz-quote-wrap">
        <p className="cz-quote-status" role="status">
          {loading ? t(locale, 'quotes.loading') : t(locale, 'quotes.empty')}
        </p>
      </div>
    );
  }

  return (
    <div
      className="cz-quote-wrap"
      onContextMenu={(e) => {
        e.preventDefault();
        setOffset((o) => o + 1);
      }}
    >
      <blockquote className="cz-quote-footer">
        <span className="cz-quote-body" data-testid="quote-text" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          “{activeQuote.text}”
        </span>
        {(quotes.showAuthor && activeQuote.author) || quotes.source !== 'custom' || activeQuote ? (
          <div className="cz-quote-meta">
            {quotes.showAuthor && activeQuote.author && (
              <cite className="cz-quote-author" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
                {activeQuote.author}
              </cite>
            )}
            <button
              type="button"
              className="cz-quote-next"
              onClick={() => setOffset((o) => o + 1)}
              aria-label={t(locale, 'quotes.next')}
              title={t(locale, 'quotes.next')}
            >
              <IconRefresh size={14} className="cz-quote-refresh-icon" />
            </button>
          </div>
        ) : null}
      </blockquote>
      {loading && (
        <p className="cz-quote-status" role="status">
          {t(locale, 'quotes.loading')}
        </p>
      )}
      {!loading && errorMsg && (
        <p className="cz-quote-status is-error" role="status">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
