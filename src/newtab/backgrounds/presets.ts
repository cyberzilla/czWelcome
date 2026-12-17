import { PRESET_GRADIENTS } from '../../core/storage';
import type { AppSettings, Locale } from '../../core/types';

export interface BackgroundPreset {
  id: string;
  name: Record<Locale, string>;
  defaultTextTone: 'light' | 'dark';
  cssGradient: string;
  svgOverlayDataUri: string;
}

function makeWaveOverlay(fillA: string, fillB: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 720' preserveAspectRatio='none'><path d='M0 500 Q320 420 650 510 T1200 470 L1200 720 L0 720 Z' fill='${fillA}'/><path d='M0 580 Q400 520 820 600 T1200 560 L1200 720 L0 720 Z' fill='${fillB}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'dawn-mist',
    name: { en: 'Dawn Mist', id: 'Kabut Fajar', ar: 'ضباب الفجر' },
    defaultTextTone: 'light',
    cssGradient: PRESET_GRADIENTS['dawn-mist'],
    svgOverlayDataUri: makeWaveOverlay('rgba(255,255,255,0.08)', 'rgba(255,214,170,0.12)'),
  },
  {
    id: 'ocean-calm',
    name: { en: 'Ocean Calm', id: 'Laut Tenang', ar: 'هدوء المحيط' },
    defaultTextTone: 'light',
    cssGradient: PRESET_GRADIENTS['ocean-calm'],
    svgOverlayDataUri: makeWaveOverlay('rgba(125,211,252,0.10)', 'rgba(14,116,144,0.18)'),
  },
  {
    id: 'alpine-dusk',
    name: { en: 'Alpine Dusk', id: 'Senja Pegunungan', ar: 'شفق الجبال' },
    defaultTextTone: 'light',
    cssGradient: PRESET_GRADIENTS['alpine-dusk'],
    svgOverlayDataUri: makeWaveOverlay('rgba(129,178,154,0.12)', 'rgba(15,23,42,0.22)'),
  },
  {
    id: 'starry-night',
    name: { en: 'Starry Night', id: 'Malam Berbintang', ar: 'ليلة مرصعة بالنجوم' },
    defaultTextTone: 'light',
    cssGradient: PRESET_GRADIENTS['starry-night'],
    svgOverlayDataUri: makeWaveOverlay('rgba(148,163,184,0.08)', 'rgba(15,23,42,0.28)'),
  },
  {
    id: 'forest-canopy',
    name: { en: 'Forest Canopy', id: 'Kanopi Hutan', ar: 'ظلال الغابة' },
    defaultTextTone: 'light',
    cssGradient: PRESET_GRADIENTS['forest-canopy'],
    svgOverlayDataUri: makeWaveOverlay('rgba(163,230,53,0.08)', 'rgba(20,83,45,0.22)'),
  },
  {
    id: 'warm-paper',
    name: { en: 'Warm Paper', id: 'Kertas Hangat', ar: 'ورق دافئ' },
    defaultTextTone: 'dark',
    cssGradient: PRESET_GRADIENTS['warm-paper'],
    svgOverlayDataUri: makeWaveOverlay('rgba(255,255,255,0.26)', 'rgba(180,150,110,0.12)'),
  },
];

export function resolveEffectiveTheme(
  themeMode: AppSettings['themeMode'],
  hour: number,
): 'light' | 'dark' {
  if (themeMode === 'light' || themeMode === 'dark') {
    return themeMode;
  }
  return hour >= 18 || hour < 6 ? 'dark' : 'light';
}

export function getPresetById(presetId: string): BackgroundPreset {
  return BACKGROUND_PRESETS.find((p) => p.id === presetId) ?? BACKGROUND_PRESETS[1];
}
