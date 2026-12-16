import { useEffect, useState } from 'react';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';

const FOCUS_SECONDS = 25 * 60;
const BREAK_SECONDS = 5 * 60;

export function PomodoroWidget({ locale }: { locale: Locale }) {
  const [mode, setMode] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_SECONDS);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const switchMode = (nextMode: 'focus' | 'break') => {
    setMode(nextMode);
    setRunning(false);
    setSecondsLeft(nextMode === 'focus' ? FOCUS_SECONDS : BREAK_SECONDS);
  };

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <section className="cz-glass-card cz-pomodoro-widget" aria-label={t(locale, 'pomodoro.title')}>
      <div className="cz-pomodoro-tabs">
        <button
          type="button"
          className={mode === 'focus' ? 'is-active' : ''}
          onClick={() => switchMode('focus')}
        >
          {t(locale, 'pomodoro.focus')}
        </button>
        <button
          type="button"
          className={mode === 'break' ? 'is-active' : ''}
          onClick={() => switchMode('break')}
        >
          {t(locale, 'pomodoro.break')}
        </button>
      </div>
      <div className="cz-pomodoro-time">{`${mm}:${ss}`}</div>
      <div className="cz-pomodoro-controls">
        <button type="button" onClick={() => setRunning((r) => !r)}>
          {running ? t(locale, 'pomodoro.pause') : t(locale, 'pomodoro.start')}
        </button>
        <button type="button" onClick={() => switchMode(mode)}>
          {t(locale, 'pomodoro.reset')}
        </button>
      </div>
    </section>
  );
}
