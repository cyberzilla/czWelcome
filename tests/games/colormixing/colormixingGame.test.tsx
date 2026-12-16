import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ColormixingGame } from '../../../src/games/colormixing/ColormixingGame';

describe('ColormixingGame integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('supports Free Studio mixing, iterative adding, Swatch Book save, Challenge grading, and Exit', () => {
    const onExit = vi.fn();
    render(<ColormixingGame locale="en" onExit={onExit} />);

    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));
    expect(screen.getByText(/2\/12/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /quick mix/i }));
    expect(screen.getByText(/^100%$/)).toBeInTheDocument();
    expect(screen.getAllByText(/50%/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('discovery-hex').textContent).toMatch(/^#[0-9A-F]{6}$/);
    const firstHex = screen.getByTestId('discovery-hex').textContent!;

    // Iterative addition onto already mixed puddle
    fireEvent.click(screen.getByRole('button', { name: /titanium white/i }));
    expect(screen.getByText(/3\/12/)).toBeInTheDocument();
    expect(screen.queryByText(/^100%$/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /quick mix/i }));
    expect(screen.getByTestId('discovery-hex').textContent).not.toBe(firstHex);

    fireEvent.click(screen.getByRole('button', { name: /save to swatch book/i }));
    expect(screen.getByText(/my swatch book \(1\)/i)).toBeInTheDocument();

    // Switch to Color Challenge mode and grade an attempt
    fireEvent.click(screen.getByRole('button', { name: /color challenge/i }));
    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));
    fireEvent.click(screen.getByRole('button', { name: /quick mix/i }));
    fireEvent.click(screen.getByRole('button', { name: /check my mix/i }));
    expect(screen.getByText('★★★')).toBeInTheDocument();
    expect(screen.getAllByText(/^100%$/).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
