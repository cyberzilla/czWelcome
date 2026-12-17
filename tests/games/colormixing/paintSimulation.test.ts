import { describe, it, expect } from 'vitest';
import { createPaintGridSimulation } from '../../../src/games/colormixing/paintGridFallback';
import { mixPigments, PIGMENTS } from '../../../src/games/colormixing/pigmentEngine';
import { calculateMatchAccuracy, rgbToHsl, hexToRgb } from '../../../src/games/colormixing/colorSpace';

describe('Spatial Paint Advection & Subtractive Mixing Simulation', () => {
  it('keeps distinct unmixed paint blobs separated until smeared with palette knife', () => {
    const sim = createPaintGridSimulation(64, 48);
    expect(sim.backend).toBe('grid2d');
    expect(sim.sampleStats().hasPaint).toBe(false);

    sim.splatDab(0.3, 0.5, PIGMENTS.cobalt.hex, 0.11);
    sim.splatDab(0.7, 0.5, PIGMENTS.yellow.hex, 0.11);

    const before = sim.sampleStats();
    expect(before.hasPaint).toBe(true);
    expect(before.coverage).toBeGreaterThan(0.05);
    expect(before.uniformity).toBeLessThan(70);
  });

  it('physically smears cobalt + yellow into subtractive green along dragged strokes and increases uniformity', () => {
    const sim = createPaintGridSimulation(64, 48);
    sim.splatDab(0.32, 0.5, PIGMENTS.cobalt.hex, 0.13);
    sim.splatDab(0.68, 0.5, PIGMENTS.yellow.hex, 0.13);

    const initial = sim.sampleStats();

    for (let pass = 0; pass < 16; pass++) {
      const yJitter = (pass % 3 - 1) * 0.04;
      for (let step = 0; step < 8; step++) {
        const x0 = pass % 2 === 0 ? 0.25 + step * 0.065 : 0.77 - step * 0.065;
        const x1 = pass % 2 === 0 ? x0 + 0.065 : x0 - 0.065;
        sim.smearStroke(x0, 0.5 + yJitter, x1, 0.5 - yJitter, 0.12);
      }
    }

    const after = sim.sampleStats();
    expect(after.uniformity).toBeGreaterThan(initial.uniformity);
    expect(after.uniformity).toBeGreaterThanOrEqual(85);
    expect(after.averageHex).not.toBeNull();

    const hsl = rgbToHsl(hexToRgb(after.averageHex!));
    expect(hsl.h).toBeGreaterThanOrEqual(85);
    expect(hsl.h).toBeLessThanOrEqual(170);

    const spectralTarget = mixPigments({ cobalt: 1, yellow: 1 })!.hex;
    const accuracy = calculateMatchAccuracy(after.averageHex!, spectralTarget);
    expect(accuracy).toBeGreaterThanOrEqual(88);
  });

  it('supports tossHalf and clear cleanly without NaN', () => {
    const sim = createPaintGridSimulation(64, 48);
    sim.splatDab(0.5, 0.5, PIGMENTS.crimson.hex, 0.14);
    const full = sim.sampleStats();
    sim.tossHalf();
    const halved = sim.sampleStats();
    expect(halved.hasPaint).toBe(true);
    expect(halved.totalMass).toBeLessThan(full.totalMass * 0.75);

    sim.smearStroke(0.5, 0.5, 0.5, 0.5, 0.14);
    expect(Number.isFinite(sim.sampleStats().totalMass)).toBe(true);

    sim.clear();
    expect(sim.sampleStats().hasPaint).toBe(false);
    expect(sim.sampleStats().averageHex).toBeNull();
  });
});
