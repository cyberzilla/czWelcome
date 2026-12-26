import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { APP_VERSION, GITHUB_RELEASE_TAG_URL, GITHUB_REPO_URL } from '../../src/core/appInfo';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../src/core/storage';
import { DEFAULT_QUICK_LINKS } from '../../src/newtab/quickLinks';
import { exportBackupJson, parseBackupJson } from '../../src/newtab/settings/backup';
import { applyCustomCss } from '../../src/newtab/settings/customCss';
import { SettingsDrawer } from '../../src/newtab/settings/SettingsDrawer';
import { App } from '../../src/App';

describe('Settings v2, Full Customizability, Expressive Motion, and Backup', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('round-trips v2 backup JSON, rejects invalid backups, and strips unsafe links', () => {
    const json = exportBackupJson(DEFAULT_SETTINGS, DEFAULT_QUICK_LINKS);
    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.settings.version).toBe(2);
      expect(parsed.links).toHaveLength(DEFAULT_QUICK_LINKS.length);
    }

    const unsafeJson = JSON.stringify({
      version: 2,
      settings: DEFAULT_SETTINGS,
      links: [
        ...DEFAULT_QUICK_LINKS,
        { id: 'bad', title: 'Bad', url: 'javascript:alert(1)', accentColor: '#000', createdAt: 1 },
      ],
    });
    const safeParsed = parseBackupJson(unsafeJson);
    expect(safeParsed.ok).toBe(true);
    if (safeParsed.ok) {
      expect(safeParsed.links.some((l) => l.id === 'bad')).toBe(false);
    }

    expect(parseBackupJson('{"bad":true}').ok).toBe(false);
    expect(parseBackupJson('not json').ok).toBe(false);
    expect(applyCustomCss('body { color: red; }')).toBe(true);
  });

  it('supports editing font preset, Unsplash collection, custom tab title, and remote quote URL in SettingsDrawer', async () => {
    const onUpdateSettings = vi.fn();
    render(
      <SettingsDrawer
        open
        settings={{ ...DEFAULT_SETTINGS, locale: 'en' }}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onResetDefaults={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Tab 1: General & Look -> Animations, Font Family & Browser Tab Title
    fireEvent.click(screen.getByRole('checkbox', { name: /expressive ui animations/i }));
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].appearance.animationsEnabled).toBe(false);

    fireEvent.change(screen.getByLabelText(/font family/i), { target: { value: 'editorial' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].appearance.fontPreset).toBe('editorial');

    fireEvent.change(screen.getByLabelText(/browser tab title/i), { target: { value: 'Alya Workspace' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].tab.title).toBe('Alya Workspace');

    // Tab 2: Background & Unsplash -> Collection & Blur
    fireEvent.click(screen.getByRole('button', { name: /background & unsplash/i }));
    fireEvent.change(screen.getByLabelText(/unsplash collection/i), { target: { value: 'mountains' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].background.unsplashCollection).toBe('mountains');

    fireEvent.change(screen.getByLabelText(/backdrop blur/i), { target: { value: '12' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].background.blurPx).toBe(12);

    // Tab 3: Clock & Greeting -> Clock Style
    fireEvent.click(screen.getByRole('button', { name: /clock & greeting/i }));
    fireEvent.change(screen.getByLabelText(/clock style/i), { target: { value: 'analog' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].clock.style).toBe('analog');

    // Tab 5: Quotes & Widgets -> Remote Quote URL
    fireEvent.click(screen.getByRole('button', { name: /quotes & widgets/i }));
    fireEvent.change(screen.getByLabelText(/quotes source/i), { target: { value: 'url' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].quotes.source).toBe('url');

    // Tab 6: Games & System -> Edu Games shortcut visibility & About & Version links
    fireEvent.click(screen.getByRole('button', { name: /games & system/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /show edu games shortcut pill/i }));
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].hub.shortcutVisible).toBe(false);

    const repoLinks = screen.getAllByRole('link', { name: /github repository|cyberzilla\/czgreeting/i });
    expect(repoLinks.length).toBeGreaterThanOrEqual(1);
    expect(repoLinks[0]).toHaveAttribute('href', GITHUB_REPO_URL);
    const versionLinks = screen.getAllByRole('link', {
      name: new RegExp(`^v${APP_VERSION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    expect(versionLinks.length).toBeGreaterThanOrEqual(1);
    expect(versionLinks[0]).toHaveAttribute('href', GITHUB_RELEASE_TAG_URL);

    // Switching language in General & Look updates localized QuranicQuotes URL
    fireEvent.click(screen.getByRole('button', { name: /general & look/i }));
    fireEvent.change(screen.getByLabelText(/language/i), { target: { value: 'ar' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].locale).toBe('ar');
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].quotes.remoteUrl).toBe(
      'https://raw.githubusercontent.com/cyberzilla/QuranicQuotes/main/ar-quotes.json',
    );
  });

  it('activates search spotlight on focus, applies custom tab title, hides elements cleanly, and opens settings via S shortcut', async () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        tab: {
          title: 'My Custom Studio',
          faviconKind: 'emoji',
          faviconEmoji: '🌟',
          faviconUrl: '',
        },
        appearance: {
          ...DEFAULT_SETTINGS.appearance,
          hideSettingsButton: true,
        },
        clock: {
          ...DEFAULT_SETTINGS.clock,
          showDate: false,
          showGreeting: false,
        },
        quickLinks: {
          ...DEFAULT_SETTINGS.quickLinks,
          enabled: false,
        },
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(document.title).toBe('My Custom Studio');
    });

    expect(screen.queryByRole('button', { name: /open settings/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /quick links/i })).not.toBeInTheDocument();

    const searchbox = screen.getByRole('searchbox');
    fireEvent.focus(searchbox);
    expect(screen.getByRole('main')).toHaveClass('is-search-focused');
    fireEvent.blur(searchbox);
    expect(screen.getByRole('main')).not.toHaveClass('is-search-focused');

    fireEvent.keyDown(document, { key: 's' });
    expect(screen.getByRole('dialog', { name: /settings/i })).toBeInTheDocument();

    // Photo credit pill renders with integrated Save button inside it
    const saveBtn = await screen.findByRole('button', { name: /save background photo|simpan foto/i });
    expect(saveBtn.closest('.cz-photo-credit')).not.toBeNull();
  });

  it('applies glass opacity, glass blur, content width, vertical align, and section spacing live', async () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        themeMode: 'dark',
        appearance: {
          ...DEFAULT_SETTINGS.appearance,
          glassOpacity: 8,
          glassBlur: 28,
        },
        layout: {
          maxWidthPx: 1040,
          verticalAlign: 'top',
          elementGapPx: 36,
        },
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--cz-glass-alpha')).toBe('0.08');
    });

    expect(document.documentElement.style.getPropertyValue('--cz-glass-bg')).toBe('rgba(12, 18, 30, 0.08)');
    expect(document.documentElement.style.getPropertyValue('--cz-blur')).toBe('28px');

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('data-vertical-align', 'top');
    expect(main.style.getPropertyValue('--cz-stage-max-width')).toBe('1040px');
    expect(main.style.getPropertyValue('--cz-stage-gap')).toBe('36px');
  });
});
