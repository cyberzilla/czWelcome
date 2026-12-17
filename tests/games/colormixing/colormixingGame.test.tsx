import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import * as soundFx from '../../../src/games/colormixing/soundFx';
import { ColormixingGame } from '../../../src/games/colormixing/ColormixingGame';

function dragMixAcrossSlab(canvas: HTMLElement, passes = 16) {
  for (let pass = 0; pass < passes; pass++) {
    const yOffset = ((pass % 3) - 1) * 16;
    const startX = pass % 2 === 0 ? 115 : 325;
    const endX = pass % 2 === 0 ? 325 : 115;
    fireEvent.pointerDown(canvas, { clientX: startX, clientY: 165 + yOffset, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: (startX + endX) / 2, clientY: 165 - yOffset, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: endX, clientY: 165 + yOffset, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: endX, clientY: 165 + yOffset, pointerId: 1 });
  }
}

describe('ColormixingGame integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('requires real knife dragging (no Quick Mix button), supports Toss Half, Swatch Use as Paint, Challenge grading, and Exit', async () => {
    const onExit = vi.fn();
    render(<ColormixingGame locale="en" onExit={onExit} />);
    await screen.findByRole('button', { name: /free studio/i });

    expect(screen.queryByRole('button', { name: /quick mix/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));
    expect(screen.getByText(/2\/12/)).toBeInTheDocument();

    // Unmixed dabs keep final color HEX hidden until physically smeared
    expect(screen.queryByTestId('discovery-hex')).not.toBeInTheDocument();

    const canvas = screen.getByTestId('mixing-slab-canvas');
    dragMixAcrossSlab(canvas, 18);

    expect(screen.getByTestId('discovery-hex').textContent).toMatch(/^#[0-9A-F]{6}$/);
    const firstHex = screen.getByTestId('discovery-hex').textContent!;
    expect(screen.getAllByText(/50%/).length).toBeGreaterThanOrEqual(2);

    // Toss Half reduces dab count cleanly (2 -> 1) & keeps workspace ready for tinting
    fireEvent.click(screen.getByRole('button', { name: /toss half/i }));
    expect(screen.getByText(/1\/12/)).toBeInTheDocument();

    // Add Titanium White onto remaining paint and re-blend
    fireEvent.click(screen.getByRole('button', { name: /titanium white/i }));
    expect(screen.getByText(/2\/12/)).toBeInTheDocument();
    dragMixAcrossSlab(canvas, 18);
    expect(screen.getByTestId('discovery-hex').textContent).not.toBe(firstHex);

    // Save to Swatch Book, wipe slab, then reuse swatch as paint
    fireEvent.click(screen.getByRole('button', { name: /save to swatch book/i }));
    expect(screen.getByText(/my swatch book \(1\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /wipe slab/i }));
    expect(screen.getByText(/0\/12/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /use as paint/i }));
    expect(screen.getByText(/1\/12/)).toBeInTheDocument();

    // Switch to Color Challenge mode and grade an attempt mixed by dragging
    fireEvent.click(screen.getByRole('button', { name: /color challenge/i }));
    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));
    dragMixAcrossSlab(canvas, 18);

    const checkBtn = screen.getByRole('button', { name: /check my mix/i });
    expect(checkBtn).not.toBeDisabled();
    fireEvent.click(checkBtn);
    expect(screen.getByText('Streak: 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('frees pigment slots via Toss Half when the slab reaches 12/12 capacity', async () => {
    render(<ColormixingGame locale="en" onExit={vi.fn()} />);
    await screen.findByRole('button', { name: /free studio/i });

    const cobaltBtn = screen.getByRole('button', { name: /cobalt blue/i });
    for (let i = 0; i < 12; i++) {
      fireEvent.click(cobaltBtn);
    }
    expect(screen.getByText(/12\/12/)).toBeInTheDocument();
    expect(cobaltBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /toss half/i }));
    expect(screen.getByText(/6\/12/)).toBeInTheDocument();
    expect(cobaltBtn).not.toBeDisabled();
  });

  it('keeps StrictMode state updates pure during dragging and prevents re-solving Challenge #1 from inflating streak', async () => {
    const soundSpy = vi.spyOn(soundFx, 'playMixCompleteSound').mockImplementation(() => {});
    render(
      <StrictMode>
        <ColormixingGame locale="en" onExit={vi.fn()} />
      </StrictMode>,
    );
    await screen.findByRole('button', { name: /free studio/i });

    fireEvent.click(screen.getByRole('button', { name: /color challenge/i }));
    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));

    const canvas = screen.getByTestId('mixing-slab-canvas');
    dragMixAcrossSlab(canvas, 18);

    expect(soundSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /check my mix/i }));
    expect(screen.getByText('Streak: 1')).toBeInTheDocument();

    // Switch to challenge 2, then back to already-solved challenge 1 -> streak should stay 1
    fireEvent.click(screen.getByRole('button', { name: /^2$/ }));
    fireEvent.click(screen.getByRole('button', { name: /^1\s*·/ }));
    fireEvent.click(screen.getByRole('button', { name: /cobalt blue/i }));
    fireEvent.click(screen.getByRole('button', { name: /cadmium yellow/i }));
    dragMixAcrossSlab(canvas, 18);
    fireEvent.click(screen.getByRole('button', { name: /check my mix/i }));
    expect(screen.getByText('Streak: 1')).toBeInTheDocument();

    soundSpy.mockRestore();
  });
});
