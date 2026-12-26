import { useEffect, useState } from 'react';
import { IconWeatherGlyph } from '../../components/Icons';
import { t } from '../../core/i18n';
import type { TranslationKey } from '../../core/i18n';
import type { AppSettings, Locale, StorageAdapter } from '../../core/types';
import {
  fetchWeatherWithCache,
  formatTemp,
} from './weatherService';
import type { WeatherCache } from './weatherService';

export interface WeatherWidgetProps {
  weather: AppSettings['weather'];
  locale: Locale;
  storage: StorageAdapter;
  refreshNonce?: number;
  onOpenSettingsCity: () => void;
}

type WeatherGlyphKind = 'sun' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';

function getWmoSummaryKey(code: number): { key: TranslationKey; kind: WeatherGlyphKind } {
  if (code === 0) return { key: 'weather.clear', kind: 'sun' };
  if (code <= 3) return { key: 'weather.cloudy', kind: 'cloud' };
  if (code === 45 || code === 48) return { key: 'weather.fog', kind: 'fog' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { key: 'weather.rain', kind: 'rain' };
  if (code >= 71 && code <= 77) return { key: 'weather.snow', kind: 'snow' };
  if (code >= 95) return { key: 'weather.storm', kind: 'storm' };
  return { key: 'weather.cloudy', kind: 'cloud' };
}

export function WeatherWidget({
  weather,
  locale,
  storage,
  refreshNonce = 0,
  onOpenSettingsCity,
}: WeatherWidgetProps) {
  const [data, setData] = useState<WeatherCache | null>(null);
  const [isStale, setIsStale] = useState(false);

  useEffect(() => {
    let active = true;
    if (!weather.enabled || weather.lat === null || weather.lon === null) {
      setData(null);
      return;
    }

    const load = (force = false) => {
      if (weather.lat === null || weather.lon === null) return;
      fetchWeatherWithCache(
        { city: weather.city, lat: weather.lat, lon: weather.lon },
        storage,
        { force },
      ).then((res) => {
        if (!active) return;
        setData(res.data);
        setIsStale(res.isStale);
      });
    };

    load(refreshNonce > 0);
    const timer = window.setInterval(() => load(false), 10 * 60 * 1000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        load(false);
      }
    };
    const handleFocus = () => load(false);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [weather.enabled, weather.city, weather.lat, weather.lon, storage, refreshNonce]);

  if (!weather.enabled) return null;

  if (weather.lat === null || weather.lon === null) {
    return (
      <button type="button" className="cz-weather-pill cz-weather-prompt" onClick={onOpenSettingsCity}>
        <IconWeatherGlyph kind="cloud" size={15} />
        <span>{t(locale, 'weather.setCity')}</span>
      </button>
    );
  }

  if (!data) {
    return (
      <button type="button" className="cz-weather-pill" onClick={onOpenSettingsCity}>
        <IconWeatherGlyph kind="cloud" size={15} />
        <span>{weather.city || '...'}</span>
      </button>
    );
  }

  const wmo = getWmoSummaryKey(data.weatherCode);
  const updatedTime = new Date(data.fetchedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const feelsPart =
    typeof data.apparentTempC === 'number' &&
    Math.abs(Math.round(data.apparentTempC) - Math.round(data.tempC)) >= 2
      ? ` · ${t(locale, 'weather.feelsLike', { temp: formatTemp(data.apparentTempC, weather.unit) })}`
      : '';
  const pillTitle = `${data.cityName}${feelsPart} · ${updatedTime}`;

  return (
    <button
      type="button"
      className="cz-weather-pill"
      onClick={onOpenSettingsCity}
      title={pillTitle}
    >
      <span className="cz-weather-glyph" aria-hidden="true">
        <IconWeatherGlyph kind={wmo.kind} size={15} />
      </span>
      <span className="cz-weather-temp">{formatTemp(data.tempC, weather.unit)}</span>
      <span className="cz-weather-meta">
        {data.cityName} · {t(locale, wmo.key)}
        {isStale ? ` (${t(locale, 'weather.offline')})` : ''}
      </span>
    </button>
  );
}
