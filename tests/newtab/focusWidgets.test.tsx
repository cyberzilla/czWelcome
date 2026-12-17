import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DEFAULT_SETTINGS, createStorageAdapter } from '../../src/core/storage';
import { getDailyQuote } from '../../src/newtab/widgets/quotes';
import {
  loadStickyNotesState,
  LEGACY_NOTES_STORAGE_KEY,
  STICKY_NOTES_STORAGE_KEY,
} from '../../src/newtab/widgets/notesStore';
import { PomodoroWidget } from '../../src/newtab/widgets/PomodoroWidget';
import { QuoteFooter } from '../../src/newtab/widgets/QuoteFooter';
import {
  fetchQuotesFromUrl,
  getEffectiveQuotesUrl,
  parseCustomQuotesText,
  parseQuotesPayload,
  resolveQuotesEndpointUrl,
} from '../../src/newtab/widgets/quotesService';

describe('Focus widgets and Quotes URL/Custom Engine', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns deterministic daily quotes across en, id, and ar locales and rotates across days', () => {
    const q1 = getDailyQuote(new Date('2026-12-17T08:00:00Z'), 'id');
    const q2 = getDailyQuote(new Date('2026-12-17T22:00:00Z'), 'id');
    const q3 = getDailyQuote(new Date('2026-12-18T08:00:00Z'), 'id');
    const qAr = getDailyQuote(new Date('2026-12-17T08:00:00Z'), 'ar');

    expect(q1).toEqual(q2);
    expect(q1.text.length).toBeGreaterThan(5);
    expect(q1.text).not.toBe(q3.text);
    expect(qAr.text).toMatch(/[\u0600-\u06FF]/);
  });

  it('resolves QuranicQuotes GitHub URL per locale (en/id/ar) and parses quotes/reference schema', async () => {
    expect(resolveQuotesEndpointUrl('https://github.com/cyberzilla/QuranicQuotes', 'en')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/en-quotes.json',
    );
    expect(resolveQuotesEndpointUrl('https://github.com/cyberzilla/QuranicQuotes', 'id')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
    );
    expect(resolveQuotesEndpointUrl('https://github.com/cyberzilla/QuranicQuotes', 'ar')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/ar-quotes.json',
    );
    expect(getEffectiveQuotesUrl({ remoteUrl: '' }, 'ar')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/ar-quotes.json',
    );
    expect(getEffectiveQuotesUrl({ remoteUrl: 'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json' }, 'id')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
    );
    expect(getEffectiveQuotesUrl({ remoteUrl: 'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json' }, 'en')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/en-quotes.json',
    );
    expect(getEffectiveQuotesUrl({ remoteUrl: 'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/ar-quotes.json' }, 'id')).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
    );
    expect(getEffectiveQuotesUrl({ remoteUrl: 'https://quotes.example.com/custom.json' }, 'en')).toBe(
      'https://quotes.example.com/custom.json',
    );

    const fromQuranicJson = parseQuotesPayload(
      JSON.stringify([
        {
          id: '1',
          quotes: 'Pujian yang sempurna hanya milik Allah.',
          reference: "QS. Al-Fatihah: 2 (Tafsir As-Sa'di)",
        },
      ]),
    );
    expect(fromQuranicJson).toEqual([
      {
        text: 'Pujian yang sempurna hanya milik Allah.',
        author: "QS. Al-Fatihah: 2 (Tafsir As-Sa'di)",
      },
    ]);
  });

  it('parses JSON, CSV, and plain text quotes payloads and fetches/caches remote URL', async () => {
    const fromJson = parseQuotesPayload(
      JSON.stringify([
        { quote: 'Stay curious.', author: 'Ada' },
        { text: 'Colors teach patience.', author: 'Budi' },
      ]),
    );
    expect(fromJson).toEqual([
      { text: 'Stay curious.', author: 'Ada' },
      { text: 'Colors teach patience.', author: 'Budi' },
    ]);

    const fromCsv = parseQuotesPayload('quote,author\n"Paint boldly, kid",Renoir\n"Learn daily",Ibu');
    expect(fromCsv).toEqual([
      { text: 'Paint boldly, kid', author: 'Renoir' },
      { text: 'Learn daily', author: 'Ibu' },
    ]);

    expect(parseCustomQuotesText('Dream big | A\nKeep mixing')).toEqual([
      { text: 'Dream big', author: 'A' },
      { text: 'Keep mixing', author: '' },
    ]);

    const storage = createStorageAdapter(undefined);
    const badScheme = await fetchQuotesFromUrl('javascript:alert(1)', storage);
    expect(badScheme.ok).toBe(false);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify([{ content: 'Remote wisdom works', author: 'Tester' }]),
    });
    const res = await fetchQuotesFromUrl(
      'https://quotes.example.test/list.json',
      storage,
      mockFetch as unknown as typeof fetch,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.quotes[0].text).toBe('Remote wisdom works');
    }

    const offlineFetch = vi.fn().mockRejectedValue(new Error('offline'));
    const cachedFallback = await fetchQuotesFromUrl(
      'https://quotes.example.test/list.json',
      storage,
      offlineFetch as unknown as typeof fetch,
    );
    expect(cachedFallback.ok).toBe(true);
  });

  it('renders QuoteFooter with custom quotes, remote loading/error states, and next-quote action', async () => {
    const storage = createStorageAdapter(undefined);
    const { rerender } = render(
      <QuoteFooter
        locale="en"
        quotes={{
          ...DEFAULT_SETTINGS.quotes,
          source: 'custom',
          customQuotesText: 'First quote | Alice\nSecond quote | Bob',
          showAuthor: true,
        }}
        storage={storage}
      />,
    );

    expect(screen.getByText(/First quote|Second quote/)).toBeInTheDocument();
    const before = screen.getByTestId('quote-text').textContent;
    fireEvent.click(screen.getByRole('button', { name: /next quote/i }));
    const after = screen.getByTestId('quote-text').textContent;
    expect(after).not.toBe(before);

    // Remote URL error state shows honest notice
    const failFetch = vi.fn().mockRejectedValue(new Error('network error'));
    rerender(
      <QuoteFooter
        locale="en"
        quotes={{
          ...DEFAULT_SETTINGS.quotes,
          source: 'url',
          remoteUrl: 'https://bad-quotes.example.test/q.json',
        }}
        storage={storage}
        fetchImpl={failFetch as unknown as typeof fetch}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/could not load remote quotes/i);
    });

    // Empty custom quotes list displays explicit empty state instead of silently faking curated quotes
    rerender(
      <QuoteFooter
        locale="en"
        quotes={{
          ...DEFAULT_SETTINGS.quotes,
          source: 'custom',
          customQuotesText: '   ',
        }}
        storage={storage}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/no quotes matched yet/i);
  });

  it('immediately clears stale Indonesian remote quotes and loads en-quotes.json when switching to English', async () => {
    const storage = createStorageAdapter(undefined);
    let resolveEn: (value: { ok: true; text: () => Promise<string> }) => void = () => {};
    const mockFetch = vi.fn((url: string) => {
      if (url.endsWith('id-quotes.json')) {
        return Promise.resolve({
          ok: true,
          text: async () =>
            JSON.stringify([{ id: '1', quotes: 'Kutipan berbahasa Indonesia.', reference: 'QS. Al-Fatihah: 2' }]),
        });
      }
      return new Promise((resolve) => {
        resolveEn = resolve;
      });
    });

    const { rerender } = render(
      <QuoteFooter
        locale="id"
        quotes={{
          ...DEFAULT_SETTINGS.quotes,
          source: 'url',
          remoteUrl: 'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
        }}
        storage={storage}
        fetchImpl={mockFetch as unknown as typeof fetch}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('quote-text')).toHaveTextContent(/Kutipan berbahasa Indonesia/);
    });

    // Switch to English even if remoteUrl still holds id-quotes.json or while en fetch is in-flight
    rerender(
      <QuoteFooter
        locale="en"
        quotes={{
          ...DEFAULT_SETTINGS.quotes,
          source: 'url',
          remoteUrl: 'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/id-quotes.json',
        }}
        storage={storage}
        fetchImpl={mockFetch as unknown as typeof fetch}
      />,
    );

    expect(screen.getByTestId('quote-text')).not.toHaveTextContent(/Kutipan berbahasa Indonesia/);
    expect(mockFetch).toHaveBeenLastCalledWith(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/en-quotes.json',
    );

    resolveEn({
      ok: true,
      text: async () =>
        JSON.stringify([{ id: '1', quotes: 'English Quranic reflection.', reference: 'Surah Al-Fatihah: 2' }]),
    });

    await waitFor(() => {
      expect(screen.getByTestId('quote-text')).toHaveTextContent(/English Quranic reflection/);
    });
  });

  it('migrates legacy czw_notes_v1 checklist items into a sticky note under czw_sticky_notes_v2', async () => {
    const storage = createStorageAdapter(undefined);
    window.localStorage.setItem(
      LEGACY_NOTES_STORAGE_KEY,
      JSON.stringify({
        items: [{ id: 'old-1', text: 'Mix emerald green', done: false }],
      }),
    );

    const state = await loadStickyNotesState(storage);
    expect(state.version).toBe(2);
    expect(state.notes).toHaveLength(1);
    expect(state.notes[0].content.body).toContain('Mix emerald green');
    expect(state.notes[0].content.bodyHtml).toContain('data-cz-check="1"');
    expect(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY)).toContain('Mix emerald green');
  });

  it('renders redesigned Pomodoro dial with focus/break/long break modes, start/pause, reset, skip, and duration panel', () => {
    render(<PomodoroWidget locale="en" />);

    expect(screen.getByText('25:00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^start$/i }));
    expect(screen.getByRole('button', { name: /^pause$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^break$/i }));
    expect(screen.getByText('05:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /long break/i }));
    expect(screen.getByText('15:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^focus$/i }));
    expect(screen.getByText('25:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /reset/i }));
    expect(screen.getByText('25:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /next phase/i }));
    expect(screen.getByText('05:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /timer durations/i }));
    const focusInput = screen.getByRole('spinbutton', { name: /^focus/i });
    fireEvent.change(focusInput, { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: /^focus$/i }));
    expect(screen.getByText('30:00')).toBeInTheDocument();
  });
});
