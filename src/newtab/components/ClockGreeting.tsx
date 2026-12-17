import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../core/i18n';
import type { AppSettings, Locale } from '../../core/types';

export interface ClockGreetingProps {
  clock: AppSettings['clock'];
  locale: Locale;
  now?: Date;
}

const HOUR_NUMERALS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const DIAL_TICKS = Array.from({ length: 60 }, (_, index) => index);

// Underdamped spring constants (zeta ~= 0.40, peak overshoot ~25% at ~122ms, settles < 400ms)
const SPRING_STIFFNESS = 780;
const SPRING_DAMPING = 22.5;

export function formatGreeting(hour: number, userName: string, locale: Locale): string {
  let key: 'greeting.morning' | 'greeting.afternoon' | 'greeting.evening' | 'greeting.night';
  if (hour >= 5 && hour < 11) {
    key = 'greeting.morning';
  } else if (hour >= 11 && hour < 15) {
    key = 'greeting.afternoon';
  } else if (hour >= 15 && hour < 19) {
    key = locale === 'id' ? 'greeting.evening' : 'greeting.afternoon';
  } else if (hour >= 19 && hour < 22) {
    key = locale === 'id' ? 'greeting.night' : 'greeting.evening';
  } else {
    key = 'greeting.night';
  }

  const base = t(locale, key);
  const trimmed = userName.trim();
  return trimmed ? `${base}, ${trimmed}` : base;
}

function getTimeInZone(date: Date, timezone: string): Date {
  const tz = timezone.trim();
  if (!tz) return date;
  try {
    const formatted = date.toLocaleString('en-US', { timeZone: tz });
    const parsed = new Date(formatted);
    return Number.isNaN(parsed.getTime()) ? date : parsed;
  } catch {
    return date;
  }
}

function formatDigitalTime(date: Date, hour24: boolean, showSeconds: boolean): { time: string; period: string } {
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  let period = '';

  if (!hour24) {
    period = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
  }

  const hh = hour24 ? String(hours).padStart(2, '0') : String(hours);
  const time = showSeconds ? `${hh}:${minutes}:${seconds}` : `${hh}:${minutes}`;
  return { time, period };
}

function formatLocalizedDate(date: Date, format: AppSettings['clock']['dateFormat'], locale: Locale): string {
  const loc = locale === 'id' ? 'id-ID' : locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';
  if (format === 'numeric') {
    return date.toLocaleDateString(loc, { year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  if (format === 'short') {
    return date.toLocaleDateString(loc, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric' });
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function ClockGreeting({ clock, locale, now }: ClockGreetingProps) {
  const [liveDate, setLiveDate] = useState<Date>(() => now ?? new Date());
  const secondHandRef = useRef<SVGGElement | null>(null);

  const springRef = useRef<{
    initialized: boolean;
    prevSec: number;
    targetDeg: number;
    currentDeg: number;
    velocity: number;
    rafId: number;
    lastTs: number;
  }>({
    initialized: false,
    prevSec: 0,
    targetDeg: 0,
    currentDeg: 0,
    velocity: 0,
    rafId: 0,
    lastTs: 0,
  });

  useEffect(() => {
    if (now) {
      setLiveDate(now);
      return;
    }

    let timeoutId = 0;
    let active = true;

    const scheduleNextTick = () => {
      const delay = Math.max(20, 1004 - (Date.now() % 1000));
      timeoutId = window.setTimeout(() => {
        if (!active) return;
        setLiveDate(new Date());
        scheduleNextTick();
      }, delay);
    };

    setLiveDate(new Date());
    scheduleNextTick();

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [now]);

  const rawDate = now ?? liveDate;
  const zonedDate = getTimeInZone(rawDate, clock.timezone);

  const customGreet = clock.customGreeting.trim();
  const greeting = customGreet
    ? clock.userName.trim()
      ? `${customGreet}, ${clock.userName.trim()}`
      : customGreet
    : formatGreeting(zonedDate.getHours(), clock.userName, locale);

  const dateLabel = formatLocalizedDate(zonedDate, clock.dateFormat, locale);
  const currentSec = zonedDate.getSeconds();
  const secondsAngle = currentSec * 6;
  const minutesAngle = zonedDate.getMinutes() * 6 + currentSec * 0.1;
  const hoursAngle = (zonedDate.getHours() % 12) * 30 + zonedDate.getMinutes() * 0.5;
  const digital = formatDigitalTime(zonedDate, clock.hour24, clock.showSeconds);

  // Underdamped velocity spring on live analog second hand ticks (resets cleanly for static tests/reduced motion)
  useLayoutEffect(() => {
    const hand = secondHandRef.current;
    const state = springRef.current;

    if (!clock.enabled || clock.style !== 'analog' || !clock.showSeconds || !hand) {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
      state.initialized = false;
      return;
    }

    const staticMode = Boolean(now) || prefersReducedMotion() || typeof requestAnimationFrame !== 'function';
    if (staticMode) {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
      state.targetDeg = secondsAngle;
      state.currentDeg = secondsAngle;
      state.velocity = 0;
      state.prevSec = currentSec;
      state.initialized = true;
      hand.setAttribute('transform', `rotate(${secondsAngle} 100 100)`);
      return;
    }

    if (!state.initialized) {
      state.initialized = true;
      state.prevSec = currentSec;
      state.targetDeg = secondsAngle;
      state.currentDeg = secondsAngle;
      state.velocity = 0;
      hand.setAttribute('transform', `rotate(${secondsAngle} 100 100)`);
      return;
    }

    if (currentSec === state.prevSec) return;

    const deltaSec = (currentSec - state.prevSec + 60) % 60;
    state.prevSec = currentSec;

    if (deltaSec > 2) {
      // Tab resumed after pause: jump cleanly close to new second then perform one subtle landing bounce
      state.targetDeg += deltaSec * 6;
      state.currentDeg = state.targetDeg - 6;
      state.velocity = 24;
    } else {
      state.targetDeg += deltaSec * 6;
    }

    if (state.rafId) return;
    state.lastTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (ts - state.lastTs) / 1000));
      state.lastTs = ts;

      const accel = SPRING_STIFFNESS * (state.targetDeg - state.currentDeg) - SPRING_DAMPING * state.velocity;
      state.velocity += accel * dt;
      state.currentDeg += state.velocity * dt;

      if (secondHandRef.current) {
        secondHandRef.current.setAttribute(
          'transform',
          `rotate(${state.currentDeg.toFixed(3)} 100 100)`,
        );
      }

      const settled =
        Math.abs(state.targetDeg - state.currentDeg) < 0.015 &&
        Math.abs(state.velocity) < 0.08;

      if (settled) {
        state.currentDeg = state.targetDeg;
        state.velocity = 0;
        state.rafId = 0;
        if (secondHandRef.current) {
          secondHandRef.current.setAttribute(
            'transform',
            `rotate(${state.targetDeg.toFixed(3)} 100 100)`,
          );
        }
        return;
      }

      state.rafId = requestAnimationFrame(step);
    };

    state.rafId = requestAnimationFrame(step);
  }, [clock.enabled, clock.style, clock.showSeconds, currentSec, secondsAngle, now]);

  useEffect(() => {
    const state = springRef.current;
    return () => {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
    };
  }, []);

  if (!clock.enabled && !clock.showGreeting && !clock.showDate) {
    return null;
  }

  return (
    <section
      className="cz-clock-section cz-enter-1"
      aria-label={locale === 'id' ? 'Jam dan sapaan' : locale === 'ar' ? 'الساعة والتحية' : 'Clock and greeting'}
    >
      {clock.enabled && (
        clock.style === 'analog' ? (
          <svg
            className="cz-analog-clock"
            viewBox="0 0 200 200"
            width="168"
            height="168"
            role="img"
            aria-label={locale === 'id' ? 'Jam analog' : locale === 'ar' ? 'ساعة عقارب' : 'Analog clock'}
          >
            {/* Slender outer bezel with fully transparent interior */}
            <circle
              className="cz-analog-bezel"
              cx="100"
              cy="100"
              r="94"
              fill="none"
            />
            <circle
              className="cz-analog-rim-inner"
              cx="100"
              cy="100"
              r="90"
              fill="none"
            />

            {/* 60 perimeter tick marks matching classic dial layout */}
            {DIAL_TICKS.map((idx) => {
              const deg = idx * 6;
              const isMajor = idx % 5 === 0;
              return (
                <line
                  key={idx}
                  className={isMajor ? 'cz-analog-tick is-major' : 'cz-analog-tick'}
                  x1="100"
                  y1="12.5"
                  x2="100"
                  y2={isMajor ? '19.5' : '16.5'}
                  transform={`rotate(${deg} 100 100)`}
                />
              );
            })}

            {/* Compact refined numerals 1-12 */}
            {HOUR_NUMERALS.map((num, idx) => {
              const rad = ((idx * 30 - 90) * Math.PI) / 180;
              const radius = 69;
              const x = Number((100 + radius * Math.cos(rad)).toFixed(2));
              const y = Number((100 + radius * Math.sin(rad)).toFixed(2));
              return (
                <text
                  key={num}
                  className="cz-analog-numeral"
                  x={x}
                  y={y}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {num}
                </text>
              );
            })}

            {/* Tapered hour hand */}
            <g transform={`rotate(${hoursAngle} 100 100)`}>
              <polygon
                className="cz-analog-hand cz-analog-hour"
                points="100,48 103.3,97 101.8,109 98.2,109 96.7,97"
              />
            </g>

            {/* Tapered minute hand */}
            <g transform={`rotate(${minutesAngle} 100 100)`}>
              <polygon
                className="cz-analog-hand cz-analog-minute"
                points="100,22 102.6,97 101.5,110 98.5,110 97.4,97"
              />
            </g>

            {/* Classic red second needle with counterweight & spring bounce */}
            {clock.showSeconds && (
              <g
                ref={secondHandRef}
                className="cz-analog-second-group"
                data-second-angle={secondsAngle}
              >
                <polygon
                  className="cz-analog-second"
                  points="100,17 100.85,98 101.7,120 98.3,120 99.15,98"
                />
              </g>
            )}

            {/* Subtle bronze collar & crimson center jewel */}
            <circle cx="100" cy="100" r="5" className="cz-analog-hub-shadow" />
            <circle cx="100" cy="100" r="4.2" className="cz-analog-hub-brass" />
            <circle cx="100" cy="100" r="2.6" className="cz-analog-hub-ring" />
            <circle cx="100" cy="100" r="2" className="cz-analog-hub-cap" />
          </svg>
        ) : (
          <div className="cz-digital-clock">
            <span className="cz-clock-digits">{digital.time}</span>
            {digital.period && <span className="cz-clock-period">{digital.period}</span>}
          </div>
        )
      )}

      {clock.showGreeting && <h1 className="cz-greeting-text">{greeting}</h1>}
      {clock.showDate && <p className="cz-date-text">{dateLabel}</p>}
    </section>
  );
}
