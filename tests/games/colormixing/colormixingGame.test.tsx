import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import * as soundFx from '../../../src/games/colormixing/soundFx';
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

  it('keeps StrictMode state updates pure during stirring and prevents re-solving Challenge #1 from inflating streak', () => {
    const soundSpy = vi.spyOn(soundFx, 'playMixCompleteSound').mockImplementation(() => {});
    render(
      <StrictMode>
        <ColormixingGame locale="en" onExit={vi.fn()} />
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole('button', { name: /color challenge/i }));
    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));

    const canvas = screen.getByTestId('mixing-slab-canvas');
    for (let i = 0; i < 6; i++) {
      fireEvent.pointerDown(canvas, { clientX: 20, clientY: 20, pointerId: 1 });
      fireEvent.pointerMove(canvas, { clientX: 400, clientY: 300, pointerId: 1 });
      fireEvent.pointerUp(canvas, { clientX: 400, clientY: 300, pointerId: 1 });
    }

    expect(soundSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /check my mix/i }));
    expect(screen.getByText('Streak: 1')).toBeInTheDocument();

    // Switch to challenge 2, then back to already-solved challenge 1 -> streak should stay 1
    fireEvent.click(screen.getByRole('button', { name: /^2$/ }));
    fireEvent.click(screen.getByRole('button', { name: /^1\s*·\s*3★$/ }));
    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));
    fireEvent.click(screen.getByRole('button', { name: /quick mix/i }));
    fireEvent.click(screen.getByRole('button', { name: /check my mix/i }));
    expect(screen.getByText('Streak: 1')).toBeInTheDocument();

    soundSpy.mockRestore();
  });
});
