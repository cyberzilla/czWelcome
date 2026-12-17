import type { EducationalGameManifest } from './types';

export const GAME_REGISTRY: EducationalGameManifest[] = [
  {
    id: 'colormixing',
    title: {
      en: 'Colormixing Lab',
      id: 'Lab Campur Warna',
      ar: 'مختبر مزج الألوان',
    },
    subtitle: {
      en: 'Stir real paints on a palette slab, discover color names, and beat matching challenges.',
      id: 'Aduk cat asli di atas palet, temukan nama warna, dan selesaikan tantangan mencocokkan warna.',
      ar: 'امزج الألوان على اللوحة، اكتشف أسماء الدرجات، وتجاوز تحديات مطابقة الألوان.',
    },
    ageRange: '6–14',
    category: 'art',
    accentColor: 'linear-gradient(135deg, #f97316 0%, #ec4899 55%, #3b82f6 100%)',
    loadComponent: () => import('./colormixing/ColormixingGame'),
  },
];
