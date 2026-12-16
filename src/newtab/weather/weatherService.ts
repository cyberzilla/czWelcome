import type { StorageAdapter } from '../../core/types';

export const WEATHER_CACHE_KEY = 'czw_weather_cache_v1';
const DEFAULT_TTL_MS = 30 * 60 * 1000;

export interface WeatherCache {
  cityName: string;
  lat: number;
  lon: number;
  tempC: number;
  weatherCode: number;
  isDay: boolean;
  fetchedAt: number;
}

export interface GeoCityResult {
  name: string;
  country: string;
  lat: number;
  lon: number;
}

function isValidWeatherCache(value: unknown): value is WeatherCache {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as WeatherCache).cityName === 'string' &&
    typeof (value as WeatherCache).lat === 'number' &&
    typeof (value as WeatherCache).lon === 'number' &&
    typeof (value as WeatherCache).tempC === 'number' &&
    typeof (value as WeatherCache).weatherCode === 'number' &&
    typeof (value as WeatherCache).fetchedAt === 'number'
  );
}

export function formatTemp(tempC: number, unit: 'C' | 'F'): string {
  if (unit === 'F') {
    const f = Math.round((tempC * 9) / 5 + 32);
    return `${f}°F`;
  }
  return `${Math.round(tempC)}°C`;
}

export async function searchCities(
  query: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GeoCityResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=5&language=en&format=json`;
    const res = await fetchImpl(url);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
    };
    return (data.results ?? []).map((item) => ({
      name: item.name,
      country: item.country ?? '',
      lat: item.latitude,
      lon: item.longitude,
    }));
  } catch {
    return [];
  }
}

export async function fetchWeatherWithCache(
  coords: { city: string; lat: number; lon: number },
  storage: StorageAdapter,
  options?: { now?: number; ttlMs?: number; fetchImpl?: typeof fetch },
): Promise<{ data: WeatherCache | null; isStale: boolean }> {
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lon)) {
    return { data: null, isStale: false };
  }

  const now = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const fetchImpl = options?.fetchImpl ?? fetch;

  const cached = await storage.get<WeatherCache | null>(
    WEATHER_CACHE_KEY,
    null,
    (v): v is WeatherCache | null => v === null || isValidWeatherCache(v),
  );

  const sameCoords =
    cached !== null &&
    cached.cityName.trim().toLowerCase() === coords.city.trim().toLowerCase() &&
    Math.abs(cached.lat - coords.lat) < 0.005 &&
    Math.abs(cached.lon - coords.lon) < 0.005;

  if (cached && sameCoords && now - cached.fetchedAt < ttlMs) {
    return { data: cached, isStale: false };
  }

  try {
    const lat = encodeURIComponent(String(coords.lat));
    const lon = encodeURIComponent(String(coords.lon));
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day`;
    const res = await fetchImpl(url);
    if (!res.ok) {
      return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
    }
    const payload = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    };
    if (!payload.current || typeof payload.current.temperature_2m !== 'number') {
      return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
    }

    const fresh: WeatherCache = {
      cityName: coords.city,
      lat: coords.lat,
      lon: coords.lon,
      tempC: payload.current.temperature_2m,
      weatherCode: payload.current.weather_code ?? 0,
      isDay: payload.current.is_day !== 0,
      fetchedAt: now,
    };
    await storage.set(WEATHER_CACHE_KEY, fresh);
    return { data: fresh, isStale: false };
  } catch {
    return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
  }
}
