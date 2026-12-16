import { RAW_PIGMENT_DEFS } from './pigments';
import type { PigmentDef, PigmentId, SpectralBands } from './pigments';

export interface PigmentDab {
  id: string;
  pigmentId: PigmentId;
  x: number;
  y: number;
}

export type PigmentParts = Partial<Record<PigmentId, number>>;

export interface MixResult {
  hex: string;
  rgb: [number, number, number];
  linearRgb: [number, number, number];
  ratios: { pigmentId: PigmentId; parts: number; percent: number }[];
  totalParts: number;
}

// Spectral-to-linear-sRGB calibrated sensitivity weights per band (rows sum to 1.0)
const BAND_TO_R: SpectralBands = [0.04, 0.01, 0.0, 0.04, 0.24, 0.34, 0.33];
const BAND_TO_G: SpectralBands = [0.01, 0.04, 0.22, 0.44, 0.24, 0.04, 0.01];
const BAND_TO_B: SpectralBands = [0.46, 0.38, 0.14, 0.02, 0.0, 0.0, 0.0];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function linearToSrgbByte(linear: number): number {
  const c = clamp01(linear);
  const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(clamp01(srgb) * 255);
}

function rgbToHexInternal(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function dotBands(a: SpectralBands, b: SpectralBands): number {
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

export function countDabsByPigment(dabs: PigmentDab[]): PigmentParts {
  const counts: PigmentParts = {};
  for (const dab of dabs) {
    counts[dab.pigmentId] = (counts[dab.pigmentId] ?? 0) + 1;
  }
  return counts;
}

const DEF_MAP = new Map(RAW_PIGMENT_DEFS.map((d) => [d.id, d]));

export function mixPigments(parts: PigmentParts): MixResult | null {
  const entries = Object.entries(parts)
    .filter((entry): entry is [PigmentId, number] => {
      const [id, count] = entry;
      return DEF_MAP.has(id as PigmentId) && typeof count === 'number' && count > 0;
    })
    .sort(([a], [b]) => a.localeCompare(b));

  const totalParts = entries.reduce((acc, [, n]) => acc + n, 0);
  if (totalParts <= 0) return null;

  let weightSum = 0;
  const kmMix: SpectralBands = [0, 0, 0, 0, 0, 0, 0];

  for (const [id, amount] of entries) {
    const def = DEF_MAP.get(id)!;
    const w = amount * def.scatterWeight;
    weightSum += w;
    for (let i = 0; i < 7; i++) {
      const r = Math.max(0.004, Math.min(0.996, def.spectral[i]));
      const ks = ((1 - r) * (1 - r)) / (2 * r);
      kmMix[i] += ks * w;
    }
  }

  const reflectance: SpectralBands = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 7; i++) {
    const x = kmMix[i] / weightSum;
    reflectance[i] = clamp01(1 + x - Math.sqrt(x * x + 2 * x));
  }

  const linearRgb: [number, number, number] = [
    clamp01(dotBands(reflectance, BAND_TO_R)),
    clamp01(dotBands(reflectance, BAND_TO_G)),
    clamp01(dotBands(reflectance, BAND_TO_B)),
  ];

  const rgb: [number, number, number] = [
    linearToSrgbByte(linearRgb[0]),
    linearToSrgbByte(linearRgb[1]),
    linearToSrgbByte(linearRgb[2]),
  ];

  const ratios = entries
    .map(([pigmentId, amount]) => ({
      pigmentId,
      parts: amount,
      percent: Math.round((amount / totalParts) * 100),
    }))
    .sort((a, b) => b.parts - a.parts);

  return {
    hex: rgbToHexInternal(rgb),
    rgb,
    linearRgb,
    ratios,
    totalParts,
  };
}

export const PIGMENTS: Record<PigmentId, PigmentDef> = Object.fromEntries(
  RAW_PIGMENT_DEFS.map((def) => [
    def.id,
    {
      ...def,
      hex: mixPigments({ [def.id]: 1 })?.hex ?? '#888888',
    },
  ]),
) as Record<PigmentId, PigmentDef>;

export { MAX_DABS, PIGMENT_ORDER } from './pigments';
export type { PigmentDef, PigmentId } from './pigments';
