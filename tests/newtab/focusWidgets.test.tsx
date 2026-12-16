import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createStorageAdapter } from '../../src/core/storage';
import { getDailyQuote } from '../../src/newtab/widgets/quotes';
import { NotesWidget, NOTES_STORAGE_KEY } from '../../src/newtab/widgets/NotesWidget';
import { PomodoroWidget } from '../../src/newtab/widgets/PomodoroWidget';

describe('Focus widgets', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns deterministic daily quotes per date and rotates across days', () => {
    const q1 = getDailyQuote(new Date('2026-12-17T08:00:00Z'), 'id');
    const q2 = getDailyQuote(new Date('2026-12-17T22:00:00Z'), 'id');
    const q3 = getDailyQuote(new Date('2026-12-18T08:00:00Z'), 'id');

    expect(q1).toEqual(q2);
    expect(q1.text.length).toBeGreaterThan(5);
    expect(q1.text).not.toBe(q3.text);
  });

  it('persists adding, toggling, and deleting checklist items in czw_notes_v1', async () => {
    const storage = createStorageAdapter(undefined);
    render(<NotesWidget storage={storage} locale="en" />);

    const input = screen.getByPlaceholderText(/add a small goal/i);
    fireEvent.change(input, { target: { value: 'Mix emerald green' } });
    fireEvent.click(screen.getByRole('button', { name: /^add$/i }));

    expect(screen.getByText('Mix emerald green')).toBeInTheDocument();
    await waitFor(() => {
      const raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
      expect(raw).toContain('Mix emerald green');
    });

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /delete/i }));
    expect(screen.queryByText('Mix emerald green')).not.toBeInTheDocument();
  });

  it('renders Pomodoro 25:00 timer with start/pause, mode switch, and reset', () => {
    render(<PomodoroWidget locale="en" />);

    expect(screen.getByText('25:00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /start/i }));
    expect(screen.getByRole('button', { name: /pause/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /break/i }));
    expect(screen.getByText('05:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /focus/i }));
    expect(screen.getByText('25:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /reset/i }));
    expect(screen.getByText('25:00')).toBeInTheDocument();
  });
});
