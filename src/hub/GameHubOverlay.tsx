import { useEffect } from 'react';
import { IconArrowLeft, IconArrowRight } from '../components/Icons';
import { t } from '../core/i18n';
import type { Locale } from '../core/types';
import { GAME_REGISTRY } from '../games/registry';
import type { EducationalGameManifest } from '../games/types';

export interface GameHubOverlayProps {
  open: boolean;
  locale: Locale;
  onClose: () => void;
  onSelectGame: (game: EducationalGameManifest) => void;
}

export function GameHubOverlay({
  open,
  locale,
  onClose,
  onSelectGame,
}: GameHubOverlayProps) {
  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="cz-hub-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, 'hub.title')}
    >
      <div className="cz-hub-container">
        <header className="cz-hub-header">
          <div>
            <h1>{t(locale, 'hub.title')}</h1>
            <p>{t(locale, 'hub.subtitle')}</p>
          </div>
          <button type="button" className="cz-btn-ghost cz-hub-back-btn" onClick={onClose}>
            <IconArrowLeft size={15} className="cz-arrow-slide-left" />
            <span>{t(locale, 'hub.backToNewTab')}</span>
          </button>
        </header>

        <div className="cz-hub-grid">
          {GAME_REGISTRY.map((game) => (
            <article key={game.id} className="cz-game-card">
              <div
                className="cz-game-banner"
                style={{ backgroundImage: game.accentColor }}
                aria-hidden="true"
              >
                <span className="cz-game-badge">
                  {t(locale, 'hub.ageBadge', { age: game.ageRange })}
                </span>
              </div>
              <div className="cz-game-body">
                <h2>{game.title[locale]}</h2>
                <p>{game.subtitle[locale]}</p>
                <button
                  type="button"
                  className="cz-btn-primary cz-hub-play-btn"
                  onClick={() => onSelectGame(game)}
                >
                  <span>{t(locale, 'hub.playNow')}</span>
                  <IconArrowRight size={15} className="cz-arrow-slide-right" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
