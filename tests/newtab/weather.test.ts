import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createStorageAdapter } from '../../src/core/storage';
import {
  WEATHER_CACHE_KEY,
  fetchWeatherWithCache,
  formatTemp,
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
});
