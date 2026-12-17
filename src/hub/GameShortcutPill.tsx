import { IconSparkles } from '../components/Icons';
import { t } from '../core/i18n';
import type { Locale } from '../core/types';

export interface GameShortcutPillProps {
  visible: boolean;
  position: 'bottom-left' | 'bottom-right';
  locale: Locale;
  onOpenHub: () => void;
}

export function GameShortcutPill({
  visible,
  position,
  locale,
  onOpenHub,
}: GameShortcutPillProps) {
  if (!visible) return null;

  return (
    <button
      type="button"
      className={`cz-hub-pill cz-hub-pill-${position}`}
      onClick={onOpenHub}
      title="Shortcut: G"
    >
      <span className="cz-hub-pill-icon" aria-hidden="true">
        <IconSparkles size={15} />
      </span>
      <span>{t(locale, 'hub.pill')}</span>
    </button>
  );
}
