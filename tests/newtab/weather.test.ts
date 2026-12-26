import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createStorageAdapter } from '../../src/core/storage';
import {
  WEATHER_CACHE_KEY,
  clearWeatherCache,
  fetchWeatherWithCache,
  formatTemp,
  normalizeWeatherCode,
  searchCities,
} from '../../src/newtab/weather/weatherService';

describe('Weather service', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('serves fresh cache within 30 minutes without calling fetch', async () => {
    const storage = createStorageAdapter(undefined);
    const now = 2_000_000;
    await storage.set(WEATHER_CACHE_KEY, {
      cityName: 'Jakarta',
      lat: -6.2,
      lon: 106.8,
      tempC: 30,
      weatherCode: 1,
      isDay: true,
      fetchedAt: now - 60_000,
    });

    const mockFetch = vi.fn();
    const res = await fetchWeatherWithCache(
      { city: 'Jakarta', lat: -6.2, lon: 106.8 },
      storage,
      { now, fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(mockFetch).not.toHaveBeenCalled();
    expect(res.isStale).toBe(false);
    expect(res.data?.tempC).toBe(30);
  });

  it('serves stale cache when expired and offline fetch rejects', async () => {
    const storage = createStorageAdapter(undefined);
    const now = 10_000_000;
    await storage.set(WEATHER_CACHE_KEY, {
      cityName: 'Jakarta',
      lat: -6.2,
      lon: 106.8,
      tempC: 29,
      weatherCode: 3,
      isDay: false,
      fetchedAt: now - 2_400_000,
    });

    const mockFetch = vi.fn().mockRejectedValue(new Error('Network offline'));
    const res = await fetchWeatherWithCache(
      { city: 'Jakarta', lat: -6.2, lon: 106.8 },
      storage,
      { now, fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.isStale).toBe(true);
    expect(res.data?.tempC).toBe(29);
  });

  it('returns null data cleanly when no cache exists and API returns HTTP 500', async () => {
    const storage = createStorageAdapter(undefined);
    const mockFetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    const res = await fetchWeatherWithCache(
      { city: 'Bandung', lat: -6.9, lon: 107.6 },
      storage,
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(res.data).toBeNull();
    expect(res.isStale).toBe(false);
  });

  it('formats Celsius and Fahrenheit and parses geocoding results', async () => {
    expect(formatTemp(20, 'C')).toBe('20°C');
    expect(formatTemp(20, 'F')).toBe('68°F');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          { name: 'Jakarta', country: 'Indonesia', latitude: -6.21, longitude: 106.85 },
        ],
      }),
    });

    const cities = await searchCities('Jakarta', mockFetch as unknown as typeof fetch);
    expect(cities).toEqual([
      { name: 'Jakarta', country: 'Indonesia', lat: -6.21, lon: 106.85 },
    ]);
  });

  it('does not reuse cached weather across distinct nearby cities or NaN coordinates', async () => {
    const storage = createStorageAdapter(undefined);
    const now = 2_000_000;
    await storage.set(WEATHER_CACHE_KEY, {
      cityName: 'Depok',
      lat: -6.4,
      lon: 106.8,
      tempC: 31,
      weatherCode: 0,
      isDay: true,
      fetchedAt: now - 10_000,
    });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ current: { temperature_2m: 28, weather_code: 2, is_day: 1 } }),
    });

    const res = await fetchWeatherWithCache(
      { city: 'Bogor', lat: -6.42, lon: 106.81 },
      storage,
      { now, fetchImpl: mockFetch as unknown as typeof fetch },
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.data?.cityName).toBe('Bogor');

    const bad = await fetchWeatherWithCache(
      { city: 'Bad', lat: Number.NaN, lon: 106.8 },
      storage,
      { now, fetchImpl: mockFetch as unknown as typeof fetch },
    );
    expect(bad.data).toBeNull();
  });

  it('suppresses false trace drizzle (WMO 51 at <=0.15 mm), forces refresh, and prioritizes Nominatim regency matches like Soppeng', async () => {
    expect(normalizeWeatherCode(51, 0.05, 95)).toBe(3);
    expect(normalizeWeatherCode(51, 0.03, 45)).toBe(2);
    expect(normalizeWeatherCode(61, 0, 10)).toBe(0);
    expect(normalizeWeatherCode(61, 1.8, 90)).toBe(61);
    expect(normalizeWeatherCode(95, 0, 90)).toBe(95);

    const storage = createStorageAdapter(undefined);
    const now = 5_000_000;
    await storage.set(WEATHER_CACHE_KEY, {
      cityName: 'Soppeng',
      lat: -4.35,
      lon: 119.88,
      tempC: 27,
      weatherCode: 51,
      isDay: true,
      fetchedAt: now - 30_000,
    });

    let requestedUrl = '';
    const mockFetch = vi.fn().mockImplementation(async (input: string) => {
      requestedUrl = input;
      return {
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 31.4,
            apparent_temperature: 36.8,
            weather_code: 51,
            precipitation: 0.04,
            rain: 0.02,
            showers: 0.02,
            cloud_cover: 42,
            is_day: 1,
          },
        }),
      };
    });

    const refreshed = await fetchWeatherWithCache(
      { city: 'Soppeng', lat: -4.3522, lon: 119.8841 },
      storage,
      { now, force: true, fetchImpl: mockFetch as unknown as typeof fetch },
    );
    expect(requestedUrl).toContain('models=icon_seamless');
    expect(refreshed.data?.tempC).toBe(31.4);
    expect(refreshed.data?.apparentTempC).toBe(36.8);
    expect(refreshed.data?.weatherCode).toBe(2);

    await clearWeatherCache(storage);
    expect(await storage.get(WEATHER_CACHE_KEY, null, (v): v is null => v === null)).toBeNull();

    // Open-Meteo misses Kabupaten Soppeng ("Soppeng" only hits Sinjai hamlet); Nominatim provides Soppeng, South Sulawesi
    const geoFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('geocoding-api.open-meteo.com')) {
        return {
          ok: true,
          json: async () => ({
            results: [
              {
                name: 'Soppeng',
                country: 'Indonesia',
                admin1: 'South Sulawesi',
                admin2: 'Kabupaten Sinjai',
                feature_code: 'PPL',
                latitude: -5.118,
                longitude: 120.0624,
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => [
          {
            name: 'Soppeng',
            lat: '-4.3188696',
            lon: '119.9185062',
            type: 'administrative',
            addresstype: 'county',
            importance: 0.45,
            address: {
              county: 'Soppeng',
              state: 'South Sulawesi',
              country: 'Indonesia',
            },
          },
        ],
      };
    });

    const soppengResults = await searchCities('Soppeng', geoFetch as unknown as typeof fetch);
    expect(soppengResults[0]).toEqual({
      name: 'Soppeng',
      region: 'South Sulawesi',
      country: 'Indonesia',
      lat: -4.3188696,
      lon: 119.9185062,
    });
    expect(soppengResults[1]).toEqual({
      name: 'Soppeng',
      region: 'Kabupaten Sinjai, South Sulawesi',
      country: 'Indonesia',
      lat: -5.118,
      lon: 120.0624,
    });
  });
});
