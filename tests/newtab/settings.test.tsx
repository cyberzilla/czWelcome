import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DEFAULT_SETTINGS } from '../../src/core/storage';
import { DEFAULT_QUICK_LINKS } from '../../src/newtab/quickLinks';
import { exportBackupJson, parseBackupJson } from '../../src/newtab/settings/backup';
import { applyCustomCss } from '../../src/newtab/settings/customCss';
import { SettingsDrawer } from '../../src/newtab/settings/SettingsDrawer';

describe('Settings, Backup, and Custom CSS', () => {
  it('round-trips valid backup JSON and rejects invalid backups safely', () => {
    const json = exportBackupJson(DEFAULT_SETTINGS, DEFAULT_QUICK_LINKS);
    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.settings.version).toBe(1);
      expect(parsed.links).toHaveLength(DEFAULT_QUICK_LINKS.length);
    }

    expect(parseBackupJson('{"bad":true}').ok).toBe(false);
    expect(parseBackupJson('not json').ok).toBe(false);
  });

  it('strips quick links with unsafe javascript: URLs during backup import', () => {
    const unsafeJson = JSON.stringify({
      version: 1,
      settings: DEFAULT_SETTINGS,
      links: [
        ...DEFAULT_QUICK_LINKS,
        { id: 'bad', title: 'Bad', url: 'javascript:alert(1)', accentColor: '#000', createdAt: 1 },
      ],
    });
    const parsed = parseBackupJson(unsafeJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.links.some((l) => l.id === 'bad')).toBe(false);
    }
  });

  it('applies custom CSS safely without throwing in jsdom', () => {
    expect(() => applyCustomCss('body { color: red; }')).not.toThrow();
    expect(() => applyCustomCss('invalid { css :::')).not.toThrow();
  });

  it('rejects partial nested backup objects and reports invalid custom CSS syntax without throwing', () => {
    const partialBackup = JSON.stringify({
      version: 1,
      settings: {
        version: 1,
        locale: 'en',
        themeMode: 'dark',
        background: {},
        clock: {},
        search: {},
        quickLinks: {},
        weather: {},
        widgets: {},
        hub: {},
        customCss: '',
      },
      links: [],
    });
    expect(parseBackupJson(partialBackup).ok).toBe(false);

    expect(applyCustomCss('body { color: red; }')).toBe(true);
    const badSheetDoc = {
      adoptedStyleSheets: [],
    } as unknown as Document;
    const origCssSheet = globalThis.CSSStyleSheet;
    globalThis.CSSStyleSheet = class {
      replaceSync() {
        throw new Error('SyntaxError');
      }
    } as unknown as typeof CSSStyleSheet;
    expect(applyCustomCss('broken {{{', badSheetDoc)).toBe(false);
    globalThis.CSSStyleSheet = origCssSheet;
  });

  it('toggles language, syncs city query, exposes keyboard-reachable file inputs, and updates backdrop blur inside SettingsDrawer', () => {
    const onUpdateSettings = vi.fn();
    const { rerender } = render(
      <SettingsDrawer
        open
        settings={{ ...DEFAULT_SETTINGS, locale: 'en' }}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const blurSlider = screen.getByLabelText(/backdrop blur/i);
    fireEvent.change(blurSlider, { target: { value: '14' } });
    expect(onUpdateSettings).toHaveBeenCalled();
    const lastCall = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(lastCall.background.blurPx).toBe(14);

    fireEvent.click(screen.getByRole('button', { name: /games & backup/i }));
    const langSelect = screen.getByLabelText(/language/i);
    fireEvent.change(langSelect, { target: { value: 'id' } });
    expect(onUpdateSettings.mock.calls.at(-1)?.[0].locale).toBe('id');

    const importBtn = screen.getByRole('button', { name: /impor cadangan json|import backup json/i });
    expect(importBtn).toBeEnabled();

    rerender(
      <SettingsDrawer
        open
        initialTab="weatherWidgets"
        settings={{ ...DEFAULT_SETTINGS, locale: 'en', weather: { ...DEFAULT_SETTINGS.weather, city: 'Surabaya' } }}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByPlaceholderText('Jakarta')).toHaveValue('Surabaya');
  });
});
