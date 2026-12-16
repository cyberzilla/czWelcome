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

  const date = now ?? liveDate;
  const greeting = formatGreeting(date.getHours(), clock.userName, locale);
  const dateLabel = date.toLocaleDateString(locale === 'id' ? 'id-ID' : 'en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const secondsAngle = date.getSeconds() * 6;
  const minutesAngle = date.getMinutes() * 6 + date.getSeconds() * 0.1;
  const hoursAngle = (date.getHours() % 12) * 30 + date.getMinutes() * 0.5;
  const digital = formatDigitalTime(date, clock.hour24, clock.showSeconds);

  return (
    <section className="cz-clock-section" aria-label="Clock and greeting">
      {clock.style === 'analog' ? (
        <svg
          className="cz-analog-clock"
          viewBox="0 0 120 120"
          width="116"
          height="116"
          role="img"
          aria-label="Analog clock"
        >
          <circle cx="60" cy="60" r="54" fill="var(--cz-glass-bg)" stroke="var(--cz-glass-border)" strokeWidth="2.5" />
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
            <line
              key={deg}
              x1="60"
              y1="12"
              x2="60"
              y2={deg % 90 === 0 ? '19' : '15'}
              stroke="var(--cz-text-muted)"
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
            stroke="var(--cz-text-primary)"
            strokeWidth="3.2"
            strokeLinecap="round"
            transform={`rotate(${hoursAngle} 60 60)`}
          />
          <line
            x1="60"
            y1="60"
            x2="60"
            y2="22"
            stroke="var(--cz-text-primary)"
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
          <circle cx="60" cy="60" r="3.5" fill="var(--cz-text-primary)" />
        </svg>
      ) : (
        <div className="cz-digital-clock">
          <span className="cz-clock-digits">{digital.time}</span>
          {digital.period && <span className="cz-clock-period">{digital.period}</span>}
        </div>
      )}
      <h1 className="cz-greeting-text">{greeting}</h1>
      <p className="cz-date-text">{dateLabel}</p>
    </section>
  );
}
