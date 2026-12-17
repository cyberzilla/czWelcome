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
  // Explorer (Ages 6-8): clean 2-pigment mixes
  {
    id: 'exp-1',
    tier: 'explorer',
    title: { en: 'Leafy Frog', id: 'Katak Daun', ar: 'ضفدع الأوراق' },
    targetName: { en: 'Leaf Green', id: 'Hijau Daun', ar: 'أخضر أوراق' },
    referenceRecipe: { cobalt: 1, yellow: 1 },
    starterHint: {
      en: 'Combine equal drops of two cool & sunny primaries!',
      id: 'Gabungkan dua warna primer yang sejuk dan cerah dengan takaran seimbang!',
      ar: 'امزج قطرتين متساويتين من اللون الأزرق والأصفر المشرق!',
    },
  },
  {
    id: 'exp-2',
    tier: 'explorer',
    title: { en: 'Tangerine Sunset', id: 'Jeruk Senja', ar: 'غروب اليوسفي' },
    targetName: { en: 'Warm Tangerine', id: 'Oranye Jeruk', ar: 'برتقالي دافئ' },
    referenceRecipe: { crimson: 1, yellow: 2 },
    starterHint: {
      en: 'More sunshine yellow with a splash of crimson red.',
      id: 'Lebih banyak kuning cerah ditambah sedikit merah karmin.',
      ar: 'أضف كمية أكبر من الأصفر مع لمسة من الأحمر القرمزي.',
    },
  },
  {
    id: 'exp-3',
    tier: 'explorer',
    title: { en: 'Grape Jelly', id: 'Selai Anggur', ar: 'مربى العنب' },
    targetName: { en: 'Royal Violet', id: 'Ungu Anggur', ar: 'بنفسجي ملكي' },
    referenceRecipe: { cobalt: 1, crimson: 1 },
    starterHint: {
      en: 'Red meets deep blue to create purple!',
      id: 'Merah bertemu biru tua akan menghasilkan ungu!',
      ar: 'يلتقي الأحمر بالأزرق العميق ليصنعا لونًا بنفسجيًا!',
    },
  },
  {
    id: 'exp-4',
    tier: 'explorer',
    title: { en: 'Cotton Candy', id: 'Kapas Manis', ar: 'غزل البنات' },
    targetName: { en: 'Blossom Pink', id: 'Merah Muda Mekar', ar: 'وردي متفتح' },
    referenceRecipe: { crimson: 1, white: 2 },
    starterHint: {
      en: 'Soften crimson red with bright Titanium White.',
      id: 'Lembutkan merah karmin dengan Putih Titanium.',
      ar: 'لطّف الأحمر القرمزي باستخدام الأبيض التيتانيوم.',
    },
  },
  {
    id: 'exp-5',
    tier: 'explorer',
    title: { en: 'Tropical Lagoon', id: 'Laguna Tropis', ar: 'بحيرة استوائية' },
    targetName: { en: 'Lagoon Teal', id: 'Toska Laguna', ar: 'تيل البحيرة' },
    referenceRecipe: { cyan: 2, yellow: 1 },
    starterHint: {
      en: 'Start with Cerulean Cyan and stir in a touch of yellow.',
      id: 'Mulai dengan Biru Sian lalu aduk dengan sedikit kuning.',
      ar: 'ابدأ بالسماوي ثم امزجه مع القليل من الأصفر.',
    },
  },
  {
    id: 'exp-6',
    tier: 'explorer',
    title: { en: 'Berry Sorbet', id: 'Sorbet Beri', ar: 'مثلجات التوت' },
    targetName: { en: 'Berry Orchid', id: 'Ungu Beri', ar: 'أرجواني التوت' },
    referenceRecipe: { magenta: 2, cobalt: 1 },
    starterHint: {
      en: 'Blend Magenta Rose with a drop of Cobalt Blue.',
      id: 'Campur Magenta Mawar dengan setetes Biru Kobalt.',
      ar: 'امزج الأرجواني الوردي مع قطرة من الأزرق الكوبالت.',
    },
  },

  // Artist (Ages 9-11): tints, shades & 3-pigment harmonies
  {
    id: 'art-1',
    tier: 'artist',
    title: { en: 'Mint Gelato', id: 'Gelato Mint', ar: 'مثلجات النعناع' },
    targetName: { en: 'Mint Pastel', id: 'Hijau Mint', ar: 'نعناع باستيل' },
    referenceRecipe: { cyan: 1, yellow: 1, white: 3 },
    starterHint: {
      en: 'Mix a fresh green-teal first, then lighten it generously with white.',
      id: 'Buat hijau toska dulu, lalu cerahkan dengan banyak putih.',
      ar: 'اصنع أخضر فيروزيًا أولًا، ثم فتّحه بكمية وافرة من الأبيض.',
    },
  },
  {
    id: 'art-2',
    tier: 'artist',
    title: { en: 'Coral Peach', id: 'Persik Koral', ar: 'خوخي مرجاني' },
    targetName: { en: 'Apricot Coral', id: 'Koral Aprikot', ar: 'مرجاني مشمشي' },
    referenceRecipe: { crimson: 1, yellow: 2, white: 2 },
    starterHint: {
      en: 'Warm orange softened with two drops of Titanium White.',
      id: 'Oranye hangat yang dilembutkan dua tetes Putih Titanium.',
      ar: 'برتقالي دافئ مخفف بقطرتين من الأبيض التيتانيوم.',
    },
  },
  {
    id: 'art-3',
    tier: 'artist',
    title: { en: 'Lavender Sky', id: 'Langit Lavender', ar: 'سماء الخزامى' },
    targetName: { en: 'Soft Lavender', id: 'Lavender Lembut', ar: 'خزامى ناعم' },
    referenceRecipe: { magenta: 1, cobalt: 1, white: 3 },
    starterHint: {
      en: 'Violet base lifted into dreamy pastel with white.',
      id: 'Campuran ungu lembut yang dibuat pastel dengan putih.',
      ar: 'قاعدة بنفسجية تُرفع إلى درجة باستيل حالمة مع الأبيض.',
    },
  },
  {
    id: 'art-4',
    tier: 'artist',
    title: { en: 'Deep Forest', id: 'Hutan Rimba', ar: 'غابة عميقة' },
    targetName: { en: 'Pine Shadow', id: 'Hijau Pinus', ar: 'ظل الصنوبر' },
    referenceRecipe: { cobalt: 2, yellow: 2, black: 1 },
    starterHint: {
      en: 'Rich leaf green shaded carefully with one drop of Mars Black.',
      id: 'Hijau daun pekat yang digelapkan hati-hati dengan satu tetes hitam.',
      ar: 'أخضر أوراق غني يُظلّل بحذر بقطرة واحدة من الأسود.',
    },
  },
  {
    id: 'art-5',
    tier: 'artist',
    title: { en: 'Terracotta Clay', id: 'Tanah Terakota', ar: 'طين التيراكوتا' },
    targetName: { en: 'Warm Terracotta', id: 'Terakota Hangat', ar: 'تيراكوتا دافئ' },
    referenceRecipe: { sienna: 2, crimson: 1, yellow: 1 },
    starterHint: {
      en: 'Warm up Burnt Sienna with red and yellow.',
      id: 'Hangatkan Cokelat Sienna dengan merah dan kuning.',
      ar: 'دفّئ البني السيينا بقطرات من الأحمر والأصفر.',
    },
  },
  {
    id: 'art-6',
    tier: 'artist',
    title: { en: 'Denim Jeans', id: 'Biru Denim', ar: 'أزرق الدنيم' },
    targetName: { en: 'Slate Denim', id: 'Biru Sabak', ar: 'أزرق أردوازي' },
    referenceRecipe: { cobalt: 2, white: 2, black: 1 },
    starterHint: {
      en: 'Dusty blue-gray: mix Cobalt Blue with both White and Black.',
      id: 'Biru keabuan lembut: campur Biru Kobalt dengan Putih dan Hitam.',
      ar: 'أزرق رمادي هادئ: امزج الأزرق الكوبالت مع الأبيض والأسود.',
    },
  },

  // Alchemist (Ages 12-14): nuanced muted & earthy color precision
  {
    id: 'alc-1',
    tier: 'alchemist',
    title: { en: 'Sage Herb', id: 'Daun Sage', ar: 'أوراق الميرمية' },
    targetName: { en: 'Muted Sage', id: 'Hijau Sage', ar: 'ميرمية هادئة' },
    referenceRecipe: { cyan: 1, yellow: 2, white: 2, sienna: 1 },
    starterHint: {
      en: 'Mute a soft pastel green using a tiny drop of Burnt Sienna.',
      id: 'Redam hijau pastel dengan setetes kecil Cokelat Sienna.',
      ar: 'هدّئ الأخضر الباستيل بقطرة صغيرة من البني السيينا.',
    },
  },
  {
    id: 'alc-2',
    tier: 'alchemist',
    title: { en: 'Dusty Mauve', id: 'Mauve Senja', ar: 'موف غسقي' },
    targetName: { en: 'Dusty Mauve', id: 'Ungu Mauve', ar: 'موف هادئ' },
    referenceRecipe: { magenta: 1, cobalt: 1, white: 2, sienna: 1 },
    starterHint: {
      en: 'Tone down soft violet with an earth pigment and white.',
      id: 'Lembutkan warna ungu dengan pigmen cokelat tanah dan putih.',
      ar: 'هدّئ البنفسجي الناعم بلون ترابي مع الأبيض.',
    },
  },
  {
    id: 'alc-3',
    tier: 'alchemist',
    title: { en: 'Olive Moss', id: 'Lumut Zaitun', ar: 'طحلب الزيتون' },
    targetName: { en: 'Olive Moss', id: 'Hijau Zaitun', ar: 'زيتوني طحلبي' },
    referenceRecipe: { yellow: 3, cobalt: 1, sienna: 1 },
    starterHint: {
      en: 'Yellow-heavy green anchored with warm Burnt Sienna.',
      id: 'Hijau dominan kuning yang diredam dengan Cokelat Sienna.',
      ar: 'أخضر يغلب عليه الأصفر مثبت بالبني السيينا الدافئ.',
    },
  },
  {
    id: 'alc-4',
    tier: 'alchemist',
    title: { en: 'Roasted Mocha', id: 'Moka Panggang', ar: 'موكا محمصة' },
    targetName: { en: 'Mocha Cream', id: 'Krim Moka', ar: 'كريم موكا' },
    referenceRecipe: { sienna: 2, white: 2, black: 1 },
    starterHint: {
      en: 'Balance Burnt Sienna between light and dark neutrals.',
      id: 'Seimbangkan Cokelat Sienna dengan campuran putih dan hitam.',
      ar: 'وازن البني السيينا بين الأبيض الفاتح والأسود الداكن.',
    },
  },
  {
    id: 'alc-5',
    tier: 'alchemist',
    title: { en: 'Autumn Ochre', id: 'Oker Musim Gugur', ar: 'مغرة الخريف' },
    targetName: { en: 'Golden Ochre', id: 'Emas Oker', ar: 'أوكر ذهبي' },
    referenceRecipe: { yellow: 3, sienna: 2, white: 1 },
    starterHint: {
      en: 'Golden yellow deepened with Sienna and slightly softened.',
      id: 'Kuning keemasan yang diperdalam Sienna dan sedikit dilembutkan.',
      ar: 'أصفر ذهبي معمق بالسيينا ومخفف قليلًا بالأبيض.',
    },
  },
  {
    id: 'alc-6',
    tier: 'alchemist',
    title: { en: 'Stormy Slate', id: 'Sabak Badai', ar: 'أردواز العاصفة' },
    targetName: { en: 'Storm Teal', id: 'Toska Badai', ar: 'تيل العاصفة' },
    referenceRecipe: { cyan: 2, crimson: 1, white: 2, black: 1 },
    starterHint: {
      en: 'Neutralize cyan slightly with its warm complement crimson, plus neutrals.',
      id: 'Netralkan Biru Sian dengan komplementernya merah karmin dan netral.',
      ar: 'عادل السماوي قليلًا بلونه المكمل الأحمر القرمزي مع الأبيض والأسود.',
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
