import { IconArrowRight } from '../../components/Icons';
import type { Locale } from '../../core/types';
import type { AttemptEvaluation, ChallengeStats } from './challengeLogic';
import { CHALLENGES } from './challenges';
import type { ChallengeTier, ColorChallenge } from './challenges';

export interface ChallengePanelProps {
  locale: Locale;
  tier: ChallengeTier;
  challenge: ColorChallenge;
  stats: ChallengeStats;
  canSubmit: boolean;
  lastResult: AttemptEvaluation | null;
  onChangeTier: (tier: ChallengeTier) => void;
  onSelectChallenge: (challenge: ColorChallenge) => void;
  onCheckMix: () => void;
  onNextChallenge: () => void;
  onStartRefine: () => void;
}

const TIER_LABELS: Record<ChallengeTier, Record<Locale, string>> = {
  explorer: { en: 'Explorer (6–8)', id: 'Explorer (6–8 th)' },
  artist: { en: 'Artist (9–11)', id: 'Artist (9–11 th)' },
  alchemist: { en: 'Alchemist (12–14)', id: 'Alchemist (12–14 th)' },
};

export function ChallengePanel({
  locale,
  tier,
  challenge,
  stats,
  canSubmit,
  lastResult,
  onChangeTier,
  onSelectChallenge,
  onCheckMix,
  onNextChallenge,
  onStartRefine,
}: ChallengePanelProps) {
  const tierChallenges = CHALLENGES.filter((c) => c.tier === tier);
  const bestStars = stats.starsByChallenge[challenge.id] ?? 0;
  const totalStars = Object.values(stats.starsByChallenge).reduce((a, b) => a + b, 0);

  return (
    <section className="cz-challenge-panel" aria-label="Color Match Challenge">
      <div className="cz-tier-tabs">
        {(['explorer', 'artist', 'alchemist'] as const).map((tKey) => (
          <button
            key={tKey}
            type="button"
            className={tier === tKey ? 'is-active' : ''}
            onClick={() => onChangeTier(tKey)}
          >
            {TIER_LABELS[tKey][locale]}
          </button>
        ))}
      </div>

      <div className="cz-challenge-stats-row">
        <span>★ {totalStars}</span>
        <span>
          {locale === 'id' ? 'Beruntun:' : 'Streak:'} {stats.streakByTier[tier]}
        </span>
      </div>

      <div className="cz-challenge-pills">
        {tierChallenges.map((c, idx) => {
          const stars = stats.starsByChallenge[c.id] ?? 0;
          return (
            <button
              key={c.id}
              type="button"
              className={`cz-challenge-num ${c.id === challenge.id ? 'is-active' : ''}`}
              onClick={() => onSelectChallenge(c)}
              title={c.title[locale]}
            >
              {idx + 1}
              {stars > 0 ? ` · ${stars}★` : ''}
            </button>
          );
        })}
      </div>

      <div className="cz-target-card">
        <div
          className="cz-target-swatch"
          style={{ backgroundColor: challenge.targetHex }}
          role="img"
          aria-label={locale === 'id' ? 'Warna target' : 'Target color'}
        />
        <div className="cz-target-info">
          <h4>{challenge.title[locale]}</h4>
          <p>{challenge.targetName[locale]}</p>
          <small>{challenge.starterHint[locale]}</small>
          {bestStars > 0 && (
            <span className="cz-best-stars">
              {locale === 'id' ? 'Terbaik:' : 'Best:'} {'★'.repeat(bestStars)}
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        className="cz-btn-primary cz-check-btn"
        disabled={!canSubmit}
        onClick={onCheckMix}
      >
        {locale === 'id' ? 'Periksa Campuran! (Check My Mix!)' : 'Check My Mix!'}
      </button>

      {lastResult && (
        <div className={`cz-eval-box ${lastResult.passed ? 'is-pass' : 'is-miss'}`}>
          <div className="cz-eval-score">
            <strong>{lastResult.accuracy}%</strong>
            <span>
              {lastResult.passed
                ? `${'★'.repeat(lastResult.stars)}${'☆'.repeat(3 - lastResult.stars)}`
                : locale === 'id'
                  ? 'Belum pas, coba lagi!'
                  : 'Not quite yet, adjust and try again!'}
            </span>
          </div>

          {lastResult.hint && <p className="cz-eval-hint">{lastResult.hint}</p>}

          {lastResult.passed && (
            <div className="cz-eval-actions">
              {lastResult.stars < 3 && (
                <button type="button" className="cz-btn-secondary" onClick={onStartRefine}>
                  {locale === 'id' ? 'Sempurnakan ke 3★ (Refine for 3★)' : 'Refine for 3★'}
                </button>
              )}
              <button type="button" className="cz-btn-primary" onClick={onNextChallenge}>
                <span>{locale === 'id' ? 'Tantangan Berikutnya' : 'Next Challenge'}</span>
                <IconArrowRight size={15} className="cz-arrow-slide-right" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
