import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconPause,
  IconPlay,
  IconRotateCcw,
  IconSkipForward,
  IconSliders,
  IconVolume,
} from '../../components/Icons';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';

export const POMODORO_STORAGE_KEY = 'czw_pomodoro_v1';

type PomodoroMode = 'focus' | 'short' | 'long';

interface PomodoroPrefs {
  focusMin: number;
  shortMin: number;
  longMin: number;
  soundEnabled: boolean;
  dateKey: string;
  completedToday: number;
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultPrefs(): PomodoroPrefs {
  return {
    focusMin: 25,
    shortMin: 5,
    longMin: 15,
    soundEnabled: true,
    dateKey: getTodayKey(),
    completedToday: 0,
  };
}

function clampMinutes(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function loadPrefs(): PomodoroPrefs {
  try {
    const raw = window.localStorage.getItem(POMODORO_STORAGE_KEY);
    if (!raw) return defaultPrefs();
    const parsed = JSON.parse(raw) as Partial<PomodoroPrefs>;
    const today = getTodayKey();
    return {
      focusMin: clampMinutes(Number(parsed.focusMin), 1, 90, 25),
      shortMin: clampMinutes(Number(parsed.shortMin), 1, 30, 5),
      longMin: clampMinutes(Number(parsed.longMin), 1, 45, 15),
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      dateKey: today,
      completedToday:
        parsed.dateKey === today && typeof parsed.completedToday === 'number'
          ? Math.max(0, Math.floor(parsed.completedToday))
          : 0,
    };
  } catch {
    return defaultPrefs();
  }
}

function savePrefs(prefs: PomodoroPrefs): void {
  try {
    window.localStorage.setItem(POMODORO_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage unavailability
  }
}

function playGentleChime(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.18);
      gain.gain.setValueAtTime(0.0001, now + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.18 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.18);
      osc.stop(now + i * 0.18 + 0.7);
    });
    window.setTimeout(() => void ctx.close(), 1200);
  } catch {
    // Ignore audio context restriction
  }
}

const DIAL_SIZE = 180;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_RADIUS = 74;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

export function PomodoroWidget({ locale }: { locale: Locale }) {
  const [prefs, setPrefs] = useState<PomodoroPrefs>(() => loadPrefs());
  const [mode, setMode] = useState<PomodoroMode>('focus');
  const [secondsLeft, setSecondsLeft] = useState(() => loadPrefs().focusMin * 60);
  const [running, setRunning] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const endAtRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  const getModeDuration = (m: PomodoroMode, p: PomodoroPrefs = prefs) => {
    if (m === 'short') return p.shortMin * 60;
    if (m === 'long') return p.longMin * 60;
    return p.focusMin * 60;
  };

  const totalSeconds = getModeDuration(mode);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!running) {
      endAtRef.current = null;
      return;
    }
    completedRef.current = false;
    endAtRef.current = Date.now() + secondsLeft * 1000;
    const id = window.setInterval(() => {
      if (endAtRef.current === null) return;
      const remaining = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0 && !completedRef.current) {
        completedRef.current = true;
        setRunning(false);
        endAtRef.current = null;
        if (prefs.soundEnabled) playGentleChime();
        if (mode === 'focus') {
          setPrefs((prev) => {
            const today = getTodayKey();
            return {
              ...prev,
              dateKey: today,
              completedToday: prev.dateKey === today ? prev.completedToday + 1 : 1,
            };
          });
          setStatusMessage(t(locale, 'pomodoro.doneFocus'));
        } else {
          setStatusMessage(t(locale, 'pomodoro.doneBreak'));
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [running, mode, prefs.soundEnabled, locale]);

  const switchMode = (nextMode: PomodoroMode, nextPrefs: PomodoroPrefs = prefs) => {
    setMode(nextMode);
    setRunning(false);
    setStatusMessage('');
    endAtRef.current = null;
    setSecondsLeft(getModeDuration(nextMode, nextPrefs));
  };

  const handleSkip = () => {
    if (mode === 'focus') {
      const nextIsLong = (prefs.completedToday + 1) % 4 === 0 && prefs.completedToday > 0;
      switchMode(nextIsLong ? 'long' : 'short');
    } else {
      switchMode('focus');
    }
  };

  const updateDuration = (key: 'focusMin' | 'shortMin' | 'longMin', raw: string) => {
    const val = Number(raw);
    const min = 1;
    const max = key === 'focusMin' ? 90 : key === 'shortMin' ? 30 : 45;
    const clamped = clampMinutes(val, min, max, prefs[key]);
    const nextPrefs = { ...prefs, [key]: clamped };
    setPrefs(nextPrefs);
    if (!running) {
      if ((key === 'focusMin' && mode === 'focus') ||
          (key === 'shortMin' && mode === 'short') ||
          (key === 'longMin' && mode === 'long')) {
        setSecondsLeft(clamped * 60);
      }
    }
  };

  const ticks = useMemo(
    () =>
      Array.from({ length: 60 }, (_, idx) => {
        const angle = (idx / 60) * 2 * Math.PI - Math.PI / 2;
        const isMajor = idx % 5 === 0;
        const rOuter = 85;
        const rInner = isMajor ? 79.5 : 82;
        return {
          idx,
          isMajor,
          x1: DIAL_CENTER + Math.cos(angle) * rInner,
          y1: DIAL_CENTER + Math.sin(angle) * rInner,
          x2: DIAL_CENTER + Math.cos(angle) * rOuter,
          y2: DIAL_CENTER + Math.sin(angle) * rOuter,
        };
      }),
    [],
  );

  const progress = totalSeconds > 0 ? Math.min(1, Math.max(0, 1 - secondsLeft / totalSeconds)) : 0;
  const dashOffset = DIAL_CIRCUMFERENCE * progress;

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const cycleFilled = prefs.completedToday % 4;
  const phaseLabel =
    mode === 'focus'
      ? t(locale, 'pomodoro.focusSession')
      : mode === 'short'
        ? t(locale, 'pomodoro.shortBreak')
        : t(locale, 'pomodoro.longBreak');

  return (
    <section
      className={`cz-pomo-card${running ? ' is-running' : ''}`}
      data-mode={mode}
      aria-label={t(locale, 'pomodoro.title')}
    >
      <div className="cz-pomo-header">
        <div className="cz-pomo-tabs" role="group" aria-label={t(locale, 'pomodoro.title')}>
          <button
            type="button"
            className={mode === 'focus' ? 'is-active' : ''}
            aria-pressed={mode === 'focus'}
            onClick={() => switchMode('focus')}
          >
            {t(locale, 'pomodoro.focus')}
          </button>
          <button
            type="button"
            className={mode === 'short' ? 'is-active' : ''}
            aria-pressed={mode === 'short'}
            onClick={() => switchMode('short')}
          >
            {t(locale, 'pomodoro.break')}
          </button>
          <button
            type="button"
            className={mode === 'long' ? 'is-active' : ''}
            aria-pressed={mode === 'long'}
            onClick={() => switchMode('long')}
          >
            {t(locale, 'pomodoro.longBreak')}
          </button>
        </div>

        <div className="cz-pomo-tools">
          <button
            type="button"
            className="cz-pomo-icon-btn"
            aria-label={prefs.soundEnabled ? t(locale, 'pomodoro.soundOn') : t(locale, 'pomodoro.soundOff')}
            aria-pressed={prefs.soundEnabled}
            onClick={() => setPrefs((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))}
          >
            <IconVolume muted={!prefs.soundEnabled} size={14} />
          </button>
          <button
            type="button"
            className={`cz-pomo-icon-btn${configOpen ? ' is-active' : ''}`}
            aria-label={t(locale, 'pomodoro.settings')}
            aria-expanded={configOpen}
            onClick={() => setConfigOpen((prev) => !prev)}
          >
            <IconSliders size={14} />
          </button>
        </div>
      </div>

      <div className="cz-pomo-dial-wrap">
        <svg
          className="cz-pomo-dial-svg"
          width={DIAL_SIZE}
          height={DIAL_SIZE}
          viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
          aria-hidden="true"
        >
          {ticks.map((tk) => (
            <line
              key={tk.idx}
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              className={tk.isMajor ? 'cz-pomo-tick is-major' : 'cz-pomo-tick'}
            />
          ))}
          <circle
            cx={DIAL_CENTER}
            cy={DIAL_CENTER}
            r={DIAL_RADIUS}
            className="cz-pomo-ring-track"
          />
          <circle
            cx={DIAL_CENTER}
            cy={DIAL_CENTER}
            r={DIAL_RADIUS}
            className="cz-pomo-ring-progress"
            strokeDasharray={DIAL_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        </svg>

        <div className="cz-pomo-readout">
          <div className="cz-pomo-time" aria-live="off">
            {`${mm}:${ss}`}
          </div>
          <span className="cz-pomo-phase">{phaseLabel}</span>
          <div
            className="cz-pomo-cycle-dots"
            aria-label={t(locale, 'pomodoro.sessionsToday', { count: prefs.completedToday })}
            title={t(locale, 'pomodoro.sessionsToday', { count: prefs.completedToday })}
          >
            {[0, 1, 2, 3].map((dot) => {
              const filled =
                prefs.completedToday > 0 && cycleFilled === 0 ? true : dot < cycleFilled;
              return (
                <span
                  key={dot}
                  className={`cz-pomo-dot${filled ? ' is-filled' : ''}`}
                />
              );
            })}
          </div>
        </div>
      </div>

      {statusMessage && (
        <p className="cz-pomo-status" role="status">
          {statusMessage}
        </p>
      )}

      <div className="cz-pomo-controls">
        <button
          type="button"
          className="cz-pomo-secondary-btn"
          aria-label={t(locale, 'pomodoro.reset')}
          title={t(locale, 'pomodoro.reset')}
          onClick={() => switchMode(mode)}
        >
          <IconRotateCcw size={15} />
        </button>

        <button
          type="button"
          className="cz-pomo-primary-btn"
          onClick={() => {
            if (secondsLeft <= 0) {
              setSecondsLeft(getModeDuration(mode));
            }
            setStatusMessage('');
            setRunning((r) => !r);
          }}
        >
          {running ? <IconPause size={15} /> : <IconPlay size={15} />}
          <span>{running ? t(locale, 'pomodoro.pause') : t(locale, 'pomodoro.start')}</span>
        </button>

        <button
          type="button"
          className="cz-pomo-secondary-btn"
          aria-label={t(locale, 'pomodoro.skip')}
          title={t(locale, 'pomodoro.skip')}
          onClick={handleSkip}
        >
          <IconSkipForward size={15} />
        </button>
      </div>

      {configOpen && (
        <div className="cz-pomo-config">
          <label>
            <span>{t(locale, 'pomodoro.focus')}</span>
            <input
              type="number"
              min={1}
              max={90}
              value={prefs.focusMin}
              onChange={(e) => updateDuration('focusMin', e.target.value)}
            />
            <small>{t(locale, 'pomodoro.minutesShort')}</small>
          </label>
          <label>
            <span>{t(locale, 'pomodoro.break')}</span>
            <input
              type="number"
              min={1}
              max={30}
              value={prefs.shortMin}
              onChange={(e) => updateDuration('shortMin', e.target.value)}
            />
            <small>{t(locale, 'pomodoro.minutesShort')}</small>
          </label>
          <label>
            <span>{t(locale, 'pomodoro.longBreak')}</span>
            <input
              type="number"
              min={1}
              max={45}
              value={prefs.longMin}
              onChange={(e) => updateDuration('longMin', e.target.value)}
            />
            <small>{t(locale, 'pomodoro.minutesShort')}</small>
          </label>
        </div>
      )}
    </section>
  );
}
