import { describe, it, expect } from 'vitest';
import { calculateMatchAccuracy, rgbToHsl, rgbToOklab } from '../../../src/games/colormixing/colorSpace';
import { COLOR_DICTIONARY, findClosestColorName } from '../../../src/games/colormixing/colorDictionary';
import { analyzeColorEducation, generateChallengeHint } from '../../../src/games/colormixing/colorTheory';
import { mixPigments } from '../../../src/games/colormixing/pigmentEngine';

describe('OKLab color space, dictionary, and theory lessons', () => {
  it('computes perceptual match accuracy accurately across identical and opposite hues', () => {
    expect(calculateMatchAccuracy('#2E8B57', '#2E8B57')).toBe(100);
    expect(calculateMatchAccuracy('#FF0000', '#00FF00')).toBeLessThan(65);
    const whiteLab = rgbToOklab([255, 255, 255]);
    expect(whiteLab.L).toBeCloseTo(1, 2);
    expect(rgbToHsl([255, 0, 0]).h).toBe(0);
  });

  it('matches closest named colors from bundled bilingual dictionary', () => {
    expect(COLOR_DICTIONARY.length).toBeGreaterThanOrEqual(150);
    expect(findClosestColorName('#FFFFFF', 'en').name).toMatch(/white/i);
    expect(findClosestColorName('#228B22', 'id').name).toMatch(/hijau/i);
  });

  it('analyzes color temperature and subtractive lessons for kids', () => {
    const greenMix = mixPigments({ cobalt: 1, yellow: 1 })!;
    const edu = analyzeColorEducation(greenMix, 'en');
    expect(edu.temperature).toBe('cool');
    expect(edu.lesson.length).toBeGreaterThan(15);

    const hint = generateChallengeHint('#1A1A1A', '#F5D0C5', 'en');
    expect(hint.toLowerCase()).toMatch(/light|white/);
  });
});
