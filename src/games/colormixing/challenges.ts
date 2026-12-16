import type { Locale } from '../../core/types';
import { mixPigments } from './pigmentEngine';
import type { PigmentParts } from './pigmentEngine';

export type ChallengeTier = 'explorer' | 'artist' | 'alchemist';

export interface ColorChallenge {
  id: string;
  tier: ChallengeTier;
  title: Record<Locale, string>;
  targetHex: string;
  targetName: Record<Locale, string>;
  referenceRecipe: PigmentParts;
  starterHint: Record<Locale, string>;
}

interface RawChallenge {
  id: string;
  tier: ChallengeTier;
  title: Record<Locale, string>;
  targetName: Record<Locale, string>;
  referenceRecipe: PigmentParts;
  starterHint: Record<Locale, string>;
}

const RAW_CHALLENGES: RawChallenge[] = [
  // Explorer (Ages 6–8): clean 2-pigment mixes
  {
    id: 'exp-1',
    tier: 'explorer',
    title: { en: 'Leafy Frog', id: 'Katak Daun' },
    targetName: { en: 'Leaf Green', id: 'Hijau Daun' },
    referenceRecipe: { cobalt: 1, yellow: 1 },
    starterHint: {
      en: 'Combine equal drops of two cool & sunny primaries!',
      id: 'Gabungkan dua warna primer yang sejuk dan cerah dengan takaran seimbang!',
    },
  },
  {
    id: 'exp-2',
    tier: 'explorer',
    title: { en: 'Tangerine Sunset', id: 'Jeruk Senja' },
    targetName: { en: 'Warm Tangerine', id: 'Oranye Jeruk' },
    referenceRecipe: { crimson: 1, yellow: 2 },
    starterHint: {
      en: 'More sunshine yellow with a splash of crimson red.',
      id: 'Lebih banyak kuning cerah ditambah sedikit merah karmin.',
    },
  },
  {
    id: 'exp-3',
    tier: 'explorer',
    title: { en: 'Grape Jelly', id: 'Selai Anggur' },
    targetName: { en: 'Royal Violet', id: 'Ungu Anggur' },
    referenceRecipe: { cobalt: 1, crimson: 1 },
    starterHint: {
      en: 'Red meets deep blue to create purple!',
      id: 'Merah bertemu biru tua akan menghasilkan ungu!',
    },
  },
  {
    id: 'exp-4',
    tier: 'explorer',
    title: { en: 'Cotton Candy', id: 'Kapas Manis' },
    targetName: { en: 'Blossom Pink', id: 'Merah Muda Mekar' },
    referenceRecipe: { crimson: 1, white: 2 },
    starterHint: {
      en: 'Soften crimson red with bright Titanium White.',
      id: 'Lembutkan merah karmin dengan Putih Titanium.',
    },
  },
  {
    id: 'exp-5',
    tier: 'explorer',
    title: { en: 'Tropical Lagoon', id: 'Laguna Tropis' },
    targetName: { en: 'Lagoon Teal', id: 'Toska Laguna' },
    referenceRecipe: { cyan: 2, yellow: 1 },
    starterHint: {
      en: 'Start with Cerulean Cyan and stir in a touch of yellow.',
      id: 'Mulai dengan Biru Sian lalu aduk dengan sedikit kuning.',
    },
  },
  {
    id: 'exp-6',
    tier: 'explorer',
    title: { en: 'Berry Sorbet', id: 'Sorbet Beri' },
    targetName: { en: 'Berry Orchid', id: 'Ungu Beri' },
    referenceRecipe: { magenta: 2, cobalt: 1 },
    starterHint: {
      en: 'Blend Magenta Rose with a drop of Cobalt Blue.',
      id: 'Campur Magenta Mawar dengan setetes Biru Kobalt.',
    },
  },

  // Artist (Ages 9–11): tints, shades & 3-pigment harmonies
  {
    id: 'art-1',
    tier: 'artist',
    title: { en: 'Mint Gelato', id: 'Gelato Mint' },
    targetName: { en: 'Mint Pastel', id: 'Hijau Mint' },
    referenceRecipe: { cyan: 1, yellow: 1, white: 3 },
    starterHint: {
      en: 'Mix a fresh green-teal first, then lighten it generously with white.',
      id: 'Buat hijau toska dulu, lalu cerahkan dengan banyak putih.',
    },
  },
  {
    id: 'art-2',
    tier: 'artist',
    title: { en: 'Coral Peach', id: 'Persik Koral' },
    targetName: { en: 'Apricot Coral', id: 'Koral Aprikot' },
    referenceRecipe: { crimson: 1, yellow: 2, white: 2 },
    starterHint: {
      en: 'Warm orange softened with two drops of Titanium White.',
      id: 'Oranye hangat yang dilembutkan dua tetes Putih Titanium.',
    },
  },
  {
    id: 'art-3',
    tier: 'artist',
    title: { en: 'Lavender Sky', id: 'Langit Lavender' },
    targetName: { en: 'Soft Lavender', id: 'Lavender Lembut' },
    referenceRecipe: { magenta: 1, cobalt: 1, white: 3 },
    starterHint: {
      en: 'Violet base lifted into dreamy pastel with white.',
      id: 'Campuran ungu lembut yang dibuat pastel dengan putih.',
    },
  },
  {
    id: 'art-4',
    tier: 'artist',
    title: { en: 'Deep Forest', id: 'Hutan Rimba' },
    targetName: { en: 'Pine Shadow', id: 'Hijau Pinus' },
    referenceRecipe: { cobalt: 2, yellow: 2, black: 1 },
    starterHint: {
      en: 'Rich leaf green shaded carefully with one drop of Mars Black.',
      id: 'Hijau daun pekat yang digelapkan hati-hati dengan satu tetes hitam.',
    },
  },
  {
    id: 'art-5',
    tier: 'artist',
    title: { en: 'Terracotta Clay', id: 'Tanah Terakota' },
    targetName: { en: 'Warm Terracotta', id: 'Terakota Hangat' },
    referenceRecipe: { sienna: 2, crimson: 1, yellow: 1 },
    starterHint: {
      en: 'Warm up Burnt Sienna with red and yellow.',
      id: 'Hangatkan Cokelat Sienna dengan merah dan kuning.',
    },
  },
  {
    id: 'art-6',
    tier: 'artist',
    title: { en: 'Denim Jeans', id: 'Biru Denim' },
    targetName: { en: 'Slate Denim', id: 'Biru Sabak' },
    referenceRecipe: { cobalt: 2, white: 2, black: 1 },
    starterHint: {
      en: 'Dusty blue-gray: mix Cobalt Blue with both White and Black.',
      id: 'Biru keabuan lembut: campur Biru Kobalt dengan Putih dan Hitam.',
    },
  },

  // Alchemist (Ages 12–14): nuanced muted & earthy color precision
  {
    id: 'alc-1',
    tier: 'alchemist',
    title: { en: 'Sage Herb', id: 'Daun Sage' },
    targetName: { en: 'Muted Sage', id: 'Hijau Sage' },
    referenceRecipe: { cyan: 1, yellow: 2, white: 2, sienna: 1 },
    starterHint: {
      en: 'Mute a soft pastel green using a tiny drop of Burnt Sienna.',
      id: 'Redam hijau pastel dengan setetes kecil Cokelat Sienna.',
    },
  },
  {
    id: 'alc-2',
    tier: 'alchemist',
    title: { en: 'Dusty Mauve', id: 'Mauve Senja' },
    targetName: { en: 'Dusty Mauve', id: 'Ungu Mauve' },
    referenceRecipe: { magenta: 1, cobalt: 1, white: 2, sienna: 1 },
    starterHint: {
      en: 'Tone down soft violet with an earth pigment and white.',
      id: 'Lembutkan warna ungu dengan pigmen cokelat tanah dan putih.',
    },
  },
  {
    id: 'alc-3',
    tier: 'alchemist',
    title: { en: 'Olive Moss', id: 'Lumut Zaitun' },
    targetName: { en: 'Olive Moss', id: 'Hijau Zaitun' },
    referenceRecipe: { yellow: 3, cobalt: 1, sienna: 1 },
    starterHint: {
      en: 'Yellow-heavy green anchored with warm Burnt Sienna.',
      id: 'Hijau dominan kuning yang diredam dengan Cokelat Sienna.',
    },
  },
  {
    id: 'alc-4',
    tier: 'alchemist',
    title: { en: 'Roasted Mocha', id: 'Moka Panggang' },
    targetName: { en: 'Mocha Cream', id: 'Krim Moka' },
    referenceRecipe: { sienna: 2, white: 2, black: 1 },
    starterHint: {
      en: 'Balance Burnt Sienna between light and dark neutrals.',
      id: 'Seimbangkan Cokelat Sienna dengan campuran putih dan hitam.',
    },
  },
  {
    id: 'alc-5',
    tier: 'alchemist',
    title: { en: 'Autumn Ochre', id: 'Oker Musim Gugur' },
    targetName: { en: 'Golden Ochre', id: 'Emas Oker' },
    referenceRecipe: { yellow: 3, sienna: 2, white: 1 },
    starterHint: {
      en: 'Golden yellow deepened with Sienna and slightly softened.',
      id: 'Kuning keemasan yang diperdalam Sienna dan sedikit dilembutkan.',
    },
  },
  {
    id: 'alc-6',
    tier: 'alchemist',
    title: { en: 'Stormy Slate', id: 'Sabak Badai' },
    targetName: { en: 'Storm Teal', id: 'Toska Badai' },
    referenceRecipe: { cyan: 2, crimson: 1, white: 2, black: 1 },
    starterHint: {
      en: 'Neutralize cyan slightly with its warm complement crimson, plus neutrals.',
      id: 'Netralkan Biru Sian dengan komplementernya merah karmin dan netral.',
    },
  },
];

export const CHALLENGES: ColorChallenge[] = RAW_CHALLENGES.map((raw) => {
  const mix = mixPigments(raw.referenceRecipe);
  return {
    ...raw,
    targetHex: mix?.hex ?? '#808080',
  };
});
