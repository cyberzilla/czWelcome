import { describe, it, expect } from 'vitest';
import { CHALLENGES } from '../../../src/games/colormixing/challenges';
import { evaluateChallengeAttempt, INITIAL_CHALLENGE_STATS } from '../../../src/games/colormixing/challengeLogic';
import { calculateMatchAccuracy, hexToRgb, rgbToHex, rgbToOklab } from '../../../src/games/colormixing/colorSpace';
import { mixPigments } from '../../../src/games/colormixing/pigmentEngine';

describe('Color Match Challenges and Blind Grading', () => {
  it('ensures every challenge across all 3 tiers is solvable in <= 6 dabs at 100% accuracy', () => {
    expect(CHALLENGES.length).toBeGreaterThanOrEqual(18);
    const tiers = new Set(CHALLENGES.map((c) => c.tier));
    expect(tiers).toEqual(new Set(['explorer', 'artist', 'alchemist']));

    for (const ch of CHALLENGES) {
      const dabCount = Object.values(ch.referenceRecipe).reduce((a, b) => a + (b ?? 0), 0);
      expect(dabCount).toBeGreaterThan(0);
      expect(dabCount).toBeLessThanOrEqual(6);
      const mixed = mixPigments(ch.referenceRecipe);
      expect(mixed).not.toBeNull();
      expect(calculateMatchAccuracy(mixed!.hex, ch.targetHex)).toBe(100);
    }
  });

  it('awards 0..3 stars accurately, resets streak on miss with hint, and preserves best stars on refine', () => {
    const ch = CHALLENGES[0];
    const startStats = {
      ...INITIAL_CHALLENGE_STATS,
      streakByTier: { ...INITIAL_CHALLENGE_STATS.streakByTier, explorer: 2 },
    };

    const miss = evaluateChallengeAttempt(ch, '#000000', startStats, false, 'en');
    expect(miss.passed).toBe(false);
    expect(miss.stars).toBe(0);
    expect(miss.hint).toBeTruthy();
    expect(miss.nextStats.streakByTier.explorer).toBe(0);

    // Exact match -> 3 stars, streak +1
    const win3 = evaluateChallengeAttempt(ch, ch.targetHex, startStats, false, 'en');
    expect(win3.passed).toBe(true);
    expect(win3.stars).toBe(3);
    expect(win3.hint).toBeNull();
    expect(win3.nextStats.streakByTier.explorer).toBe(3);
    expect(win3.nextStats.starsByChallenge[ch.id]).toBe(3);

    // Create a ~90% (1-star) nearby shade and verify refine upgrade + Math.max protection
    const [r, g, b] = hexToRgb(ch.targetHex);
    const near1StarHex = findHexInAccuracyRange(ch.targetHex, [r, g, b], 88, 92);
    const win1 = evaluateChallengeAttempt(ch, near1StarHex, INITIAL_CHALLENGE_STATS, false, 'en');
    expect(win1.passed).toBe(true);
    expect(win1.stars).toBe(1);
    expect(win1.nextStats.streakByTier.explorer).toBe(1);

    // Refining already passed round to 3 stars upgrades stars without double-counting streak
    const refined = evaluateChallengeAttempt(ch, ch.targetHex, win1.nextStats, true, 'en');
    expect(refined.stars).toBe(3);
    expect(refined.nextStats.starsByChallenge[ch.id]).toBe(3);
    expect(refined.nextStats.streakByTier.explorer).toBe(1);

    // Worse refine attempt never downgrades saved best stars
    const worseRefine = evaluateChallengeAttempt(ch, near1StarHex, refined.nextStats, true, 'en');
    expect(worseRefine.nextStats.starsByChallenge[ch.id]).toBe(3);
  });
});

function findHexInAccuracyRange(
  targetHex: string,
  baseRgb: [number, number, number],
  minAcc: number,
  maxAcc: number,
): string {
  for (let delta = 5; delta <= 90; delta += 2) {
    const candidate = rgbToHex([
      Math.max(0, Math.min(255, baseRgb[0] + delta)),
      Math.max(0, Math.min(255, baseRgb[1] - Math.floor(delta / 2))),
      baseRgb[2],
    ]);
    const acc = calculateMatchAccuracy(candidate, targetHex);
    if (acc >= minAcc && acc <= maxAcc) return candidate;
  }
  const lab = rgbToOklab(baseRgb);
  void lab;
  return targetHex;
}
