import type { Locale } from '../../core/types';

export type PigmentId =
  | 'crimson'
  | 'yellow'
  | 'cobalt'
  | 'cyan'
  | 'magenta'
  | 'white'
  | 'black'
  | 'sienna';

export type SpectralBands = [number, number, number, number, number, number, number];

export interface PigmentDef {
  id: PigmentId;
  name: Record<Locale, string>;
  hex: string;
  spectral: SpectralBands;
  scatterWeight: number;
  role: 'primary' | 'tint' | 'shade' | 'earth';
}

export const MAX_DABS = 12;

// Calibrated 7-band reflectance curves [440nm, 470nm, 505nm, 540nm, 575nm, 605nm, 645nm]
// Designed so K/S mixing produces rich artist secondaries:
// Blue + Yellow -> Emerald/Leaf Green, Crimson + Yellow -> Warm Orange, Cobalt + Crimson -> Royal Violet.
export const RAW_PIGMENT_DEFS: Omit<PigmentDef, 'hex'>[] = [
  {
    id: 'crimson',
    name: { en: 'Crimson Red', id: 'Merah Karmin', ar: 'أحمر قرمزي' },
    spectral: [0.16, 0.035, 0.02, 0.02, 0.14, 0.62, 0.9],
    scatterWeight: 0.72,
    role: 'primary',
  },
  {
    id: 'yellow',
    name: { en: 'Cadmium Yellow', id: 'Kuning Kadmium', ar: 'أصفر كادميوم' },
    spectral: [0.02, 0.04, 0.36, 0.9, 0.96, 0.95, 0.92],
    scatterWeight: 0.95,
    role: 'primary',
  },
  {
    id: 'cobalt',
    name: { en: 'Cobalt Blue', id: 'Biru Kobalt', ar: 'أزرق كوبالت' },
    spectral: [0.9, 0.86, 0.56, 0.4, 0.03, 0.012, 0.06],
    scatterWeight: 0.88,
    role: 'primary',
  },
  {
    id: 'cyan',
    name: { en: 'Cerulean Cyan', id: 'Biru Sian', ar: 'سماوي سيروليان' },
    spectral: [0.72, 0.86, 0.92, 0.62, 0.15, 0.03, 0.02],
    scatterWeight: 0.9,
    role: 'primary',
  },
  {
    id: 'magenta',
    name: { en: 'Magenta Rose', id: 'Magenta Mawar', ar: 'أرجواني وردي' },
    spectral: [0.66, 0.36, 0.04, 0.02, 0.06, 0.44, 0.86],
    scatterWeight: 0.88,
    role: 'primary',
  },
  {
    id: 'white',
    name: { en: 'Titanium White', id: 'Putih Titanium', ar: 'أبيض تيتانيوم' },
    spectral: [0.97, 0.97, 0.97, 0.97, 0.97, 0.97, 0.97],
    scatterWeight: 1.0,
    role: 'tint',
  },
  {
    id: 'black',
    name: { en: 'Mars Black', id: 'Hitam Mars', ar: 'أسود مارس' },
    spectral: [0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03],
    scatterWeight: 1.35,
    role: 'shade',
  },
  {
    id: 'sienna',
    name: { en: 'Burnt Sienna', id: 'Cokelat Sienna', ar: 'بني سيينا' },
    spectral: [0.03, 0.04, 0.06, 0.12, 0.28, 0.5, 0.65],
    scatterWeight: 1.0,
    role: 'earth',
  },
];

export const PIGMENT_ORDER: PigmentId[] = [
  'crimson',
  'yellow',
  'cobalt',
  'cyan',
  'magenta',
  'white',
  'black',
  'sienna',
];
