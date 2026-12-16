import { describe, it, expect } from 'vitest';
import { countDabsByPigment, mixPigments } from '../../../src/games/colormixing/pigmentEngine';

function rgbToHslQuick([r, g, b]: [number, number, number]): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h / 6) * 360, s: s * 100, l: l * 100 };
}

describe('Kubelka-Munk pigment engine', () => {
  it('returns null safely when parts are empty or zero', () => {
    expect(mixPigments({})).toBeNull();
    expect(mixPigments({ yellow: 0, cobalt: 0 })).toBeNull();
  });

  it('produces vivid green from cobalt blue + cadmium yellow (subtractive, not RGB gray)', () => {
    const green = mixPigments({ cobalt: 1, yellow: 1 });
    expect(green).not.toBeNull();
    const hsl = rgbToHslQuick(green!.rgb);
    expect(hsl.h).toBeGreaterThanOrEqual(95);
    expect(hsl.h).toBeLessThanOrEqual(165);
    expect(hsl.s).toBeGreaterThan(25);
  });

  it('produces orange from crimson + yellow and violet/purple from cobalt + crimson', () => {
    const orange = mixPigments({ crimson: 1, yellow: 1 })!;
    const orangeHsl = rgbToHslQuick(orange.rgb);
    expect(orangeHsl.h).toBeGreaterThanOrEqual(15);
    expect(orangeHsl.h).toBeLessThanOrEqual(50);

    const violet = mixPigments({ cobalt: 1, crimson: 1 })!;
    const violetHsl = rgbToHslQuick(violet.rgb);
    expect(violetHsl.h).toBeGreaterThanOrEqual(250);
    expect(violetHsl.h).toBeLessThanOrEqual(325);
  });

  it('tints lighter with white and shades darker with black', () => {
    const crimson = mixPigments({ crimson: 1 })!;
    const pink = mixPigments({ crimson: 1, white: 2 })!;
    expect(rgbToHslQuick(pink.rgb).l).toBeGreaterThan(rgbToHslQuick(crimson.rgb).l);

    const yellow = mixPigments({ yellow: 1 })!;
    const oliveDark = mixPigments({ yellow: 1, black: 1 })!;
    expect(rgbToHslQuick(oliveDark.rgb).l).toBeLessThan(rgbToHslQuick(yellow.rgb).l);
  });

  it('is scale and order invariant across pigment recipes', () => {
    const a = mixPigments({ cobalt: 1, yellow: 2 });
    const b = mixPigments({ yellow: 4, cobalt: 2 });
    expect(a?.hex).toBe(b?.hex);
    expect(
      countDabsByPigment([
        { id: '1', pigmentId: 'cobalt', x: 0.4, y: 0.4 },
        { id: '2', pigmentId: 'yellow', x: 0.5, y: 0.5 },
        { id: '3', pigmentId: 'yellow', x: 0.6, y: 0.5 },
      ]),
    ).toEqual({ cobalt: 1, yellow: 2 });
  });
});
