import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  playDabSound,
  playMixCompleteSound,
  playSuccessSound,
} from '../../../src/games/colormixing/soundFx';
import { mixPigments } from '../../../src/games/colormixing/pigmentEngine';
import { MixingSlabCanvas } from '../../../src/games/colormixing/MixingSlabCanvas';

describe('MixingSlabCanvas and Web Audio FX', () => {
  it('guards missing or throwing AudioContext safely without crashing', () => {
    expect(() => playDabSound(false)).not.toThrow();
    expect(() => playMixCompleteSound(false)).not.toThrow();
    expect(() => playSuccessSound(false)).not.toThrow();
  });

  it('renders canvas slab, dab counter, disabled/enabled Quick Mix, and Wipe controls', () => {
    const onQuickMix = vi.fn();
    const onWipe = vi.fn();

    const { rerender } = render(
      <MixingSlabCanvas
        dabs={[]}
        baseMixHex={null}
        targetMix={null}
        mixProgress={0}
        isStirringMode={false}
        locale="en"
        onProgressDelta={vi.fn()}
        onQuickMix={onQuickMix}
        onWipe={onWipe}
      />,
    );

    const canvas = screen.getByTestId('mixing-slab-canvas');
    expect(canvas).toHaveClass('cz-slab-canvas');
    expect(screen.getByText(/0\/12/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /quick mix/i })).toBeDisabled();

    const dabs = [
      { id: '1', pigmentId: 'cobalt' as const, x: 0.45, y: 0.45 },
      { id: '2', pigmentId: 'yellow' as const, x: 0.55, y: 0.55 },
    ];
    const mix = mixPigments({ cobalt: 1, yellow: 1 });

    rerender(
      <MixingSlabCanvas
        dabs={dabs}
        baseMixHex={null}
        targetMix={mix}
        mixProgress={20}
        isStirringMode
        locale="en"
        onProgressDelta={vi.fn()}
        onQuickMix={onQuickMix}
        onWipe={onWipe}
      />,
    );

    expect(screen.getByText(/2\/12/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /quick mix/i }));
    expect(onQuickMix).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /wipe slab/i }));
    expect(onWipe).toHaveBeenCalledTimes(1);
  });

  it('advances mixing progress when dragging pointer across the canvas', () => {
    const onProgressDelta = vi.fn();
    const dabs = [
      { id: '1', pigmentId: 'crimson' as const, x: 0.48, y: 0.48 },
      { id: '2', pigmentId: 'yellow' as const, x: 0.54, y: 0.52 },
    ];

    render(
      <MixingSlabCanvas
        dabs={dabs}
        baseMixHex={null}
        targetMix={mixPigments({ crimson: 1, yellow: 1 })}
        mixProgress={0}
        isStirringMode
        locale="en"
        onProgressDelta={onProgressDelta}
        onQuickMix={vi.fn()}
        onWipe={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId('mixing-slab-canvas');
    fireEvent.pointerDown(canvas, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 160, clientY: 140, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 220, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 220, clientY: 180, pointerId: 1 });

    expect(onProgressDelta).toHaveBeenCalled();
    const totalDelta = onProgressDelta.mock.calls.reduce((sum, [d]) => sum + d, 0);
    expect(totalDelta).toBeGreaterThan(0);

    // Keyboard stirring parity on focused canvas
    onProgressDelta.mockClear();
    expect(canvas).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(canvas, { key: 'Space', code: 'Space' });
    fireEvent.keyDown(canvas, { key: ' ' });
    expect(onProgressDelta).toHaveBeenCalled();
  });
});
