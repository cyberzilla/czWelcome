import type { StorageAdapter } from '../../core/types';

export const WEATHER_CACHE_KEY = 'czw_weather_cache_v2';
const DEFAULT_TTL_MS = 10 * 60 * 1000;

export interface WeatherCache {
  cityName: string;
  lat: number;
  lon: number;
  tempC: number;
  apparentTempC?: number;
  cloudCover?: number;
  weatherCode: number;
  isDay: boolean;
  fetchedAt: number;
}

export interface GeoCityResult {
  name: string;
  region?: string;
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

/**
 * Suppress model drizzle/light-shower false positives (e.g. Open-Meteo WMO 51 at <=0.15 mm)
 * by mapping trace condensation noise back to sky cover state.
 */
export function normalizeWeatherCode(
  rawCode: number,
  precipitationMm?: number,
  cloudCover?: number,
): number {
  const isLightPrecipCode =
    rawCode === 51 ||
    rawCode === 53 ||
    rawCode === 55 ||
    rawCode === 56 ||
    rawCode === 57 ||
    rawCode === 61 ||
    rawCode === 80;
  if (
    isLightPrecipCode &&
    typeof precipitationMm === 'number' &&
    Number.isFinite(precipitationMm) &&
    precipitationMm <= 0.15
  ) {
    if (typeof cloudCover === 'number' && Number.isFinite(cloudCover)) {
      if (cloudCover >= 75) return 3;
      if (cloudCover >= 25) return 2;
      return 0;
    }
    return 2;
  }
  return rawCode;
}

function formatRegionLabel(parts: Array<string | undefined>, exclude: Array<string | undefined>): string | undefined {
  const excluded = new Set(
    exclude
      .map((v) => v?.trim().toLowerCase())
      .filter((v): v is string => Boolean(v)),
  );
  const uniq: string[] = [];
  for (const part of parts) {
    const clean = part?.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (excluded.has(lower)) continue;
    if (!uniq.some((u) => u.toLowerCase() === lower)) {
      uniq.push(clean);
    }
  }
  return uniq.length > 0 ? uniq.join(', ') : undefined;
}

function isNearDuplicateGeo(a: GeoCityResult, b: GeoCityResult): boolean {
  return (
    a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
    Math.abs(a.lat - b.lat) < 0.08 &&
    Math.abs(a.lon - b.lon) < 0.08
  );
}

interface RankedGeoResult {
  item: GeoCityResult;
  priority: number;
}

export async function searchCities(
  query: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GeoCityResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const qLower = trimmed.toLowerCase();
  const ranked: RankedGeoResult[] = [];
  let hasAdminSeatMatch = false;

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=8&language=en&format=json`;
    const res = await fetchImpl(url);
    if (res.ok) {
      const data = (await res.json()) as {
        results?: Array<{
          name: string;
          country?: string;
          admin1?: string;
          admin2?: string;
          feature_code?: string;
          population?: number;
          latitude: number;
          longitude: number;
        }>;
      };
      for (const item of data.results ?? []) {
        const region = formatRegionLabel([item.admin2, item.admin1], [item.name, item.country]);
        const entry: GeoCityResult = {
          name: item.name,
          country: item.country ?? '',
          lat: item.latitude,
          lon: item.longitude,
        };
        if (region) {
          entry.region = region;
        }
        const isMajorSeat =
          item.feature_code === 'PPLC' ||
          item.feature_code === 'PPLA' ||
          item.feature_code === 'PPLA2' ||
          item.feature_code === 'ADM2' ||
          (typeof item.population === 'number' && item.population >= 15000);
        const exactName = item.name.trim().toLowerCase() === qLower;
        if (isMajorSeat && (exactName || (item.admin2 ?? '').toLowerCase().includes(qLower))) {
          hasAdminSeatMatch = true;
        }
        const priority = (exactName ? 20 : 0) + (isMajorSeat ? 30 : 0) + Math.min(20, (item.population ?? 0) / 50000);
        ranked.push({ item: entry, priority });
      }
    }
  } catch {
    // Fall through to Nominatim fallback below
  }

  // Supplement with OpenStreetMap Nominatim when Open-Meteo lacks administrative/regency matches
  // (e.g. searching Indonesian regencies like "Soppeng" returns villages in other regencies on Open-Meteo).
  if (!hasAdminSeatMatch) {
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=jsonv2&addressdetails=1&limit=5&accept-language=en`;
      const nomRes = await fetchImpl(nomUrl);
      if (nomRes.ok) {
        const nomData = (await nomRes.json()) as unknown;
        if (Array.isArray(nomData)) {
          for (const raw of nomData) {
            if (!raw || typeof raw !== 'object') continue;
            const rec = raw as {
              name?: string;
              lat?: string;
              lon?: string;
              type?: string;
              addresstype?: string;
              importance?: number;
              address?: {
                city?: string;
                town?: string;
                county?: string;
                municipality?: string;
                state?: string;
                country?: string;
              };
            };
            const lat = Number(rec.lat);
            const lon = Number(rec.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const addr = rec.address ?? {};
            const name = (
              rec.name ||
              addr.city ||
              addr.town ||
              addr.county ||
              addr.municipality ||
              addr.state ||
              trimmed
            ).trim();
            const country = (addr.country ?? '').trim();
            const region = formatRegionLabel([addr.county, addr.state], [name, country]);
            const entry: GeoCityResult = {
              name,
              country,
              lat,
              lon,
            };
            if (region) {
              entry.region = region;
            }
            const isAdmin =
              rec.addresstype === 'city' ||
              rec.addresstype === 'town' ||
              rec.addresstype === 'county' ||
              rec.type === 'administrative';
            const priority = (isAdmin ? 55 : 25) + Math.min(20, (rec.importance ?? 0) * 30);
            ranked.push({ item: entry, priority });
          }
        }
      }
    } catch {
      // Ignore Nominatim failures cleanly
    }
  }

  ranked.sort((a, b) => b.priority - a.priority);
  const out: GeoCityResult[] = [];
  for (const r of ranked) {
    if (!out.some((existing) => isNearDuplicateGeo(existing, r.item))) {
      out.push(r.item);
    }
    if (out.length >= 6) break;
  }
  return out;
}

export async function clearWeatherCache(storage: StorageAdapter): Promise<void> {
  await storage.set(WEATHER_CACHE_KEY, null);
}

function buildForecastUrl(latNum: number, lonNum: number): string {
  const lat = encodeURIComponent(String(latNum));
  const lon = encodeURIComponent(String(lonNum));
  const base = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,is_day,precipitation,rain,showers,cloud_cover&timezone=auto`;
  // Tropical Maritime Continent (Indonesia/SE Asia) avoids coarse 25km ECMWF trace-drizzle bias via DWD ICON 13km
  if (latNum >= -15 && latNum <= 25 && lonNum >= 90 && lonNum <= 150) {
    return `${base}&models=icon_seamless`;
  }
  return base;
}

export async function fetchWeatherWithCache(
  coords: { city: string; lat: number; lon: number },
  storage: StorageAdapter,
  options?: { now?: number; ttlMs?: number; force?: boolean; fetchImpl?: typeof fetch },
): Promise<{ data: WeatherCache | null; isStale: boolean }> {
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lon)) {
    return { data: null, isStale: false };
  }

  const now = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const force = Boolean(options?.force);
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

  if (!force && cached && sameCoords && now - cached.fetchedAt < ttlMs) {
    return { data: cached, isStale: false };
  }

  try {
    const url = buildForecastUrl(coords.lat, coords.lon);
    const res = await fetchImpl(url);
    if (!res.ok) {
      return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
    }
    const payload = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        weather_code?: number;
        is_day?: number;
        precipitation?: number;
        rain?: number;
        showers?: number;
        cloud_cover?: number;
      };
    };
    if (!payload.current || typeof payload.current.temperature_2m !== 'number') {
      return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
    }

    const cur = payload.current;
    const tempC = cur.temperature_2m;
    if (typeof tempC !== 'number') {
      return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
    }
    const hasPrecip =
      typeof cur.precipitation === 'number' ||
      typeof cur.rain === 'number' ||
      typeof cur.showers === 'number';
    const precipTotal = hasPrecip
      ? Math.max(cur.precipitation ?? 0, (cur.rain ?? 0) + (cur.showers ?? 0))
      : undefined;
    const cloudCover = typeof cur.cloud_cover === 'number' ? cur.cloud_cover : undefined;
    const normalizedCode = normalizeWeatherCode(cur.weather_code ?? 0, precipTotal, cloudCover);

    const fresh: WeatherCache = {
      cityName: coords.city,
      lat: coords.lat,
      lon: coords.lon,
      tempC,
      weatherCode: normalizedCode,
      isDay: cur.is_day !== 0,
      fetchedAt: now,
    };
    if (typeof cur.apparent_temperature === 'number') {
      fresh.apparentTempC = cur.apparent_temperature;
    }
    if (typeof cloudCover === 'number') {
      fresh.cloudCover = cloudCover;
    }
    await storage.set(WEATHER_CACHE_KEY, fresh);
    return { data: fresh, isStale: false };
  } catch {
    return sameCoords ? { data: cached, isStale: true } : { data: null, isStale: false };
  }
}
