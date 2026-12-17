import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  playDabSound,
  playMixCompleteSound,
  playSuccessSound,
} from '../../../src/games/colormixing/soundFx';
import { PIGMENTS } from '../../../src/games/colormixing/pigmentEngine';
import { MixingSlabCanvas } from '../../../src/games/colormixing/MixingSlabCanvas';
import type { SlabCommand } from '../../../src/games/colormixing/MixingSlabCanvas';
import type { PaintStats } from '../../../src/games/colormixing/paintSimTypes';

describe('MixingSlabCanvas and Web Audio FX', () => {
  it('guards missing or throwing AudioContext safely without crashing', () => {
    expect(() => playDabSound(false)).not.toThrow();
    expect(() => playMixCompleteSound(false)).not.toThrow();
    expect(() => playSuccessSound(false)).not.toThrow();
  });

  it('renders ceramic slab without Quick Mix button, tracks dabs, and exposes Toss Half & Wipe controls', () => {
    const onTossHalf = vi.fn();
    const onWipe = vi.fn();
    const onStatsChange = vi.fn();

    const { rerender } = render(
      <MixingSlabCanvas
        dabCount={0}
        commands={[]}
        locale="en"
        onStatsChange={onStatsChange}
        onTossHalf={onTossHalf}
        onWipe={onWipe}
      />,
    );

    const canvas = screen.getByTestId('mixing-slab-canvas');
    expect(canvas).toHaveClass('cz-slab-canvas');
    expect(screen.getByText(/0\/12/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /quick mix/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /toss half/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /wipe slab/i })).toBeDisabled();

    const commands: SlabCommand[] = [
      { seq: 1, kind: 'splat', hex: PIGMENTS.cobalt.hex, nx: 0.32, ny: 0.5 },
      { seq: 2, kind: 'splat', hex: PIGMENTS.yellow.hex, nx: 0.68, ny: 0.5 },
    ];

    rerender(
      <MixingSlabCanvas
        dabCount={2}
        commands={commands}
        locale="en"
        onStatsChange={onStatsChange}
        onTossHalf={onTossHalf}
        onWipe={onWipe}
      />,
    );

    expect(screen.getByText(/2\/12/)).toBeInTheDocument();
    // Fresh unmixed dabs must NOT report instant 100% uniformity
    const latestStats = onStatsChange.mock.calls.at(-1)?.[0] as PaintStats;
    expect(latestStats.hasPaint).toBe(true);
    expect(latestStats.uniformity).toBeLessThan(85);

    fireEvent.click(screen.getByRole('button', { name: /toss half/i }));
    expect(onTossHalf).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /wipe slab/i }));
    expect(onWipe).toHaveBeenCalledTimes(1);
  });

  it('physically smears pigments and increases uniformity when dragging pointer or stroking via keyboard', () => {
    const onStatsChange = vi.fn();
    const commands: SlabCommand[] = [
      { seq: 1, kind: 'splat', hex: PIGMENTS.cobalt.hex, nx: 0.32, ny: 0.5, radius: 0.13 },
      { seq: 2, kind: 'splat', hex: PIGMENTS.yellow.hex, nx: 0.68, ny: 0.5, radius: 0.13 },
    ];

    render(
      <MixingSlabCanvas
        dabCount={2}
        commands={commands}
        locale="en"
        onStatsChange={onStatsChange}
        onTossHalf={vi.fn()}
        onWipe={vi.fn()}
      />,
    );

    const initialStats = onStatsChange.mock.calls.at(-1)?.[0] as PaintStats;
    const canvas = screen.getByTestId('mixing-slab-canvas');

    // Drag palette knife back and forth across logical 440x330 canvas
    for (let pass = 0; pass < 14; pass++) {
      const yOffset = ((pass % 3) - 1) * 14;
      const startX = pass % 2 === 0 ? 110 : 335;
      const endX = pass % 2 === 0 ? 335 : 110;
      fireEvent.pointerDown(canvas, { clientX: startX, clientY: 165 + yOffset, pointerId: 1 });
      fireEvent.pointerMove(canvas, { clientX: (startX + endX) / 2, clientY: 165 - yOffset, pointerId: 1 });
      fireEvent.pointerMove(canvas, { clientX: endX, clientY: 165 + yOffset, pointerId: 1 });
      fireEvent.pointerUp(canvas, { clientX: endX, clientY: 165 + yOffset, pointerId: 1 });
    }

    const draggedStats = onStatsChange.mock.calls.at(-1)?.[0] as PaintStats;
    expect(draggedStats.uniformity).toBeGreaterThan(initialStats.uniformity);
    expect(draggedStats.uniformity).toBeGreaterThanOrEqual(85);
    expect(draggedStats.averageHex).not.toBeNull();

    // Keyboard stroke parity on focused slab (arrows + space still respond without throwing)
    onStatsChange.mockClear();
    expect(canvas).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    fireEvent.keyDown(canvas, { key: ' ' });
    expect(onStatsChange).toHaveBeenCalled();

    // Disables browser context menu on the slab and ignores secondary right-click drags
    const ctxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    const notDefaultPrevented = canvas.dispatchEvent(ctxEvent);
    expect(notDefaultPrevented).toBe(false);

    onStatsChange.mockClear();
    fireEvent.pointerDown(canvas, { clientX: 180, clientY: 165, pointerId: 2, pointerType: 'mouse', button: 2 });
    fireEvent.pointerMove(canvas, { clientX: 280, clientY: 165, pointerId: 2, pointerType: 'mouse', button: 2 });
    fireEvent.pointerUp(canvas, { clientX: 280, clientY: 165, pointerId: 2, pointerType: 'mouse', button: 2 });
    expect(onStatsChange).not.toHaveBeenCalled();
  });
});
