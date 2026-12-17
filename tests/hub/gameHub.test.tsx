import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../src/core/storage';
import { App } from '../../src/App';

describe('New Tab and Game Hub integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders calm Bonjourr New Tab with unobtrusive Edu Games shortcut pill', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('main')).toBeInTheDocument();
    });
    expect(screen.getByRole('search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /edu games|game edukasi/i })).toBeInTheDocument();
  });

  it('ignores G hotkey while typing in search box, opens Game Hub when idle, and lazy-loads Colormixing', async () => {
    render(<App />);

    const searchInput = screen.getByRole('searchbox');
    searchInput.focus();
    fireEvent.keyDown(searchInput, { key: 'g' });
    expect(screen.queryByRole('dialog', { name: /game hub|pusat game/i })).not.toBeInTheDocument();

    searchInput.blur();
    fireEvent.keyDown(document, { key: 'g' });
    expect(screen.getByRole('dialog', { name: /game hub|pusat game/i })).toBeInTheDocument();

    const playBtn = screen.getByRole('button', { name: /play now|mainkan/i });
    fireEvent.click(playBtn);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /colormixing|campur warna/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /back|kembali/i }));
    expect(screen.getByRole('dialog', { name: /game hub|pusat game/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /game hub|pusat game/i })).not.toBeInTheDocument();
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it('hides Edu Games shortcut pill when shortcutVisible is false', async () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        hub: { shortcutVisible: false, shortcutPosition: 'bottom-left' },
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /edu games/i })).not.toBeInTheDocument();
    });
  });
});
