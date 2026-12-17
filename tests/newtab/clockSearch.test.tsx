import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { buildSearchUrl, SEARCH_ENGINES } from '../../src/newtab/searchEngines';
import { ClockGreeting, formatGreeting } from '../../src/newtab/components/ClockGreeting';
import { SearchBar } from '../../src/newtab/components/SearchBar';

describe('ClockGreeting and SearchBar', () => {
  it('formats localized time-aware greetings with optional name', () => {
    expect(formatGreeting(8, 'Alya', 'id')).toBe('Selamat pagi, Alya');
    expect(formatGreeting(20, '', 'en')).toBe('Good evening');
    expect(formatGreeting(14, 'Budi', 'id')).toBe('Selamat siang, Budi');
  });

  it('builds safe search URLs including custom templates and malformed fallbacks', () => {
    expect(SEARCH_ENGINES.length).toBeGreaterThanOrEqual(6);

    const googleUrl = new URL(buildSearchUrl('warna primer', 'google', ''));
    expect(googleUrl.hostname).toContain('google.com');
    expect(googleUrl.searchParams.get('q')).toBe('warna primer');

    const customWithPlaceholder = buildSearchUrl(
      'fractions',
      'custom',
      'https://example.org/find?term=%s',
    );
    expect(customWithPlaceholder).toBe('https://example.org/find?term=fractions');

    const customWithoutPlaceholder = buildSearchUrl(
      'fractions',
      'custom',
      'https://example.org/find',
    );
    expect(customWithoutPlaceholder).toBe('https://example.org/find?q=fractions');

    const invalidFallback = new URL(buildSearchUrl('fractions', 'custom', 'not a url'));
    expect(invalidFallback.hostname).toContain('google.com');
  });

  it('renders analog SVG clock and focuses search input when pressing /', () => {
    render(
      <>
        <ClockGreeting
          clock={{
            enabled: true,
            style: 'analog',
            hour24: true,
            showSeconds: false,
            showDate: true,
            dateFormat: 'full',
            showGreeting: true,
            customGreeting: '',
            userName: 'Alya',
            timezone: '',
          }}
          locale="id"
          now={new Date(2026, 11, 17, 9, 15, 0)}
        />
        <SearchBar
          search={{
            enabled: true,
            engineId: 'google',
            customUrlTemplate: '',
            openInNewTab: false,
            placeholderOverride: '',
          }}
          locale="id"
          onChangeEngine={vi.fn()}
        />
      </>,
    );

    expect(screen.getByRole('img', { name: /clock|jam analog/i })).toBeInTheDocument();
    const input = screen.getByRole('searchbox');
    expect(document.activeElement).not.toBe(input);

    fireEvent.keyDown(document, { key: '/' });
    expect(document.activeElement).toBe(input);
  });

  it('renders transparent classic dial with numerals 1-12, 60 ticks, and red second hand', () => {
    const { container } = render(
      <ClockGreeting
        clock={{
          enabled: true,
          style: 'analog',
          hour24: true,
          showSeconds: true,
          showDate: false,
          dateFormat: 'full',
          showGreeting: false,
          customGreeting: '',
          userName: '',
          timezone: '',
        }}
        locale="id"
        now={new Date(2026, 11, 17, 10, 10, 35)}
      />,
    );

    const svg = screen.getByRole('img', { name: /jam analog/i });
    const bezel = container.querySelector('.cz-analog-bezel');
    expect(bezel).toHaveAttribute('fill', 'none');
    expect(container.querySelectorAll('.cz-analog-tick')).toHaveLength(60);
    expect(container.querySelectorAll('.cz-analog-numeral')).toHaveLength(12);
    expect(svg.textContent).toContain('12');
    expect(svg.textContent).toContain('6');

    const secondGroup = container.querySelector('.cz-analog-second-group');
    expect(secondGroup).not.toBeNull();
    expect(secondGroup).toHaveAttribute('data-second-angle', '210');
    expect(secondGroup?.getAttribute('transform')).toBe('rotate(210 100 100)');
  });
});
