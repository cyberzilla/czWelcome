import type { Locale } from '../../core/types';
import type { ChallengeTier, ColorChallenge } from './challenges';
import { calculateMatchAccuracy } from './colorSpace';
import { generateChallengeHint } from './colorTheory';

export interface ChallengeStats {
  starsByChallenge: Record<string, 1 | 2 | 3>;
  streakByTier: Record<ChallengeTier, number>;
}

export const INITIAL_CHALLENGE_STATS: ChallengeStats = {
  starsByChallenge: {},
  streakByTier: {
    explorer: 0,
    artist: 0,
    alchemist: 0,
  },
};

export interface AttemptEvaluation {
  accuracy: number;
  passed: boolean;
  stars: 0 | 1 | 2 | 3;
  hint: string | null;
  nextStats: ChallengeStats;
}

export function evaluateChallengeAttempt(
  challenge: ColorChallenge,
  mixedHex: string,
  stats: ChallengeStats,
  roundAlreadyPassed: boolean,
  locale: Locale,
): AttemptEvaluation {
  const accuracy = calculateMatchAccuracy(mixedHex, challenge.targetHex);

  let stars: 0 | 1 | 2 | 3 = 0;
  if (accuracy >= 97) stars = 3;
  else if (accuracy >= 93) stars = 2;
  else if (accuracy >= 88) stars = 1;

  const passed = stars > 0;
  if (!passed) {
    return {
      accuracy,
      passed: false,
      stars: 0,
      hint: generateChallengeHint(mixedHex, challenge.targetHex, locale),
      nextStats: {
        starsByChallenge: { ...stats.starsByChallenge },
        streakByTier: {
          ...stats.streakByTier,
          [challenge.tier]: 0,
        },
      },
    };
  }

  const prevBest = stats.starsByChallenge[challenge.id] ?? 0;
  const bestStars = Math.max(prevBest, stars) as 1 | 2 | 3;
  const nextStreak = roundAlreadyPassed
    ? stats.streakByTier[challenge.tier]
    : stats.streakByTier[challenge.tier] + 1;

  return {
    accuracy,
    passed: true,
    stars,
    hint: null,
    nextStats: {
      starsByChallenge: {
        ...stats.starsByChallenge,
        [challenge.id]: bestStars,
      },
      streakByTier: {
        ...stats.streakByTier,
        [challenge.tier]: nextStreak,
      },
    },
  };
}
