import { useEffect, useState } from 'react';
import { t } from '../../core/i18n';
import type { AppSettings, Locale } from '../../core/types';

export interface ClockGreetingProps {
  clock: AppSettings['clock'];
  locale: Locale;
  now?: Date;
}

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
  const loc = locale === 'id' ? 'id-ID' : 'en-US';
  if (format === 'numeric') {
    return date.toLocaleDateString(loc, { year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  if (format === 'short') {
    return date.toLocaleDateString(loc, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric' });
}

export function ClockGreeting({ clock, locale, now }: ClockGreetingProps) {
  const [liveDate, setLiveDate] = useState<Date>(() => now ?? new Date());

  useEffect(() => {
    if (now) {
      setLiveDate(now);
      return;
    }
    const timer = window.setInterval(() => setLiveDate(new Date()), 1000);
    return () => window.clearInterval(timer);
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
  const secondsAngle = zonedDate.getSeconds() * 6;
  const minutesAngle = zonedDate.getMinutes() * 6 + zonedDate.getSeconds() * 0.1;
  const hoursAngle = (zonedDate.getHours() % 12) * 30 + zonedDate.getMinutes() * 0.5;
  const digital = formatDigitalTime(zonedDate, clock.hour24, clock.showSeconds);

  if (!clock.enabled && !clock.showGreeting && !clock.showDate) {
    return null;
  }

  return (
    <section
      className="cz-clock-section cz-enter-1"
      aria-label={locale === 'id' ? 'Jam dan sapaan' : 'Clock and greeting'}
    >
      {clock.enabled && (
        clock.style === 'analog' ? (
          <svg
            className="cz-analog-clock"
            viewBox="0 0 120 120"
            width="116"
            height="116"
            role="img"
            aria-label={locale === 'id' ? 'Jam analog' : 'Analog clock'}
          >
            <circle cx="60" cy="60" r="54" fill="var(--cz-glass-bg)" stroke="var(--cz-glass-border)" strokeWidth="2.5" />
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
              <line
                key={deg}
                x1="60"
                y1="12"
                x2="60"
                y2={deg % 90 === 0 ? '19' : '15'}
                stroke="var(--cz-backdrop-muted)"
                strokeWidth={deg % 90 === 0 ? '2.2' : '1.3'}
                strokeLinecap="round"
                transform={`rotate(${deg} 60 60)`}
              />
            ))}
            <line
              x1="60"
              y1="60"
              x2="60"
              y2="32"
              stroke="var(--cz-backdrop-text)"
              strokeWidth="3.2"
              strokeLinecap="round"
              transform={`rotate(${hoursAngle} 60 60)`}
            />
            <line
              x1="60"
              y1="60"
              x2="60"
              y2="22"
              stroke="var(--cz-backdrop-text)"
              strokeWidth="2.2"
              strokeLinecap="round"
              transform={`rotate(${minutesAngle} 60 60)`}
            />
            {clock.showSeconds && (
              <line
                x1="60"
                y1="64"
                x2="60"
                y2="18"
                stroke="var(--cz-accent)"
                strokeWidth="1.4"
                strokeLinecap="round"
                transform={`rotate(${secondsAngle} 60 60)`}
              />
            )}
            <circle cx="60" cy="60" r="3.5" fill="var(--cz-backdrop-text)" />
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
