import type { Locale } from '../../core/types';
import { hexToRgb, rgbToHsl, rgbToOklab } from './colorSpace';
import type { MixResult } from './pigmentEngine';

export type ColorRoleKind = 'pure' | 'tint' | 'shade' | 'secondary' | 'complex';

const pickText = (locale: Locale, en: string, id: string, ar: string) =>
  locale === 'id' ? id : locale === 'ar' ? ar : en;

export function analyzeColorEducation(
  mix: MixResult,
  locale: Locale,
): {
  temperature: 'warm' | 'cool' | 'neutral';
  roleKind: ColorRoleKind;
  roleLabel: string;
  lesson: string;
} {
  const hsl = rgbToHsl(mix.rgb);
  let temperature: 'warm' | 'cool' | 'neutral' = 'neutral';
  if (hsl.s >= 12) {
    temperature = (hsl.h >= 0 && hsl.h < 70) || hsl.h >= 305 ? 'warm' : 'cool';
  }

  const pigmentSet = new Set(mix.ratios.map((r) => r.pigmentId));
  const hasWhite = pigmentSet.has('white');
  const hasBlack = pigmentSet.has('black');
  const chromaticCount = mix.ratios.filter(
    (r) => r.pigmentId !== 'white' && r.pigmentId !== 'black',
  ).length;

  let roleKind: ColorRoleKind = 'complex';
  let roleLabel = '';
  let lesson = '';

  if (mix.ratios.length === 1) {
    roleKind = 'pure';
    roleLabel = pickText(locale, 'Pure Pigment', 'Pigmen Murni', 'صبغة نقية');
    lesson = pickText(
      locale,
      'A single pure pigment reflects its own spectrum cleanly. Try adding a second tube to see subtractive mixing in action!',
      'Satu pigmen murni memantulkan spektrum warnanya tanpa bercampur. Coba tambahkan warna lain untuk melihat reaksi subtraktif!',
      'تعكس الصبغة النقية طيفها اللوني بوضوح. جرّب إضافة لون آخر لمشاهدة المزج الطرحي للألوان!',
    );
  } else if (hasWhite && !hasBlack && chromaticCount <= 1) {
    roleKind = 'tint';
    roleLabel = pickText(locale, 'Tint (Lighter Value)', 'Tint (Warna Cerah)', 'تفتيح (درجة فاتحة)');
    lesson = pickText(
      locale,
      'Titanium White scatters extra light back to your eyes, turning rich paint into a softer pastel version called a Tint.',
      'Putih Titanium memantulkan cahaya ke segala arah sehingga membuat warna asli terlihat lebih lembut dan pastel (disebut Tint).',
      'يعكس الأبيض التيتانيوم الضوء بكثافة ليحوّل اللون القوي إلى درجة باستيل ناعمة.',
    );
  } else if (hasBlack && !hasWhite && chromaticCount <= 1) {
    roleKind = 'shade';
    roleLabel = pickText(locale, 'Shade (Darker Value)', 'Shade (Warna Gelap)', 'تعتيم (درجة داكنة)');
    lesson = pickText(
      locale,
      'Mars Black absorbs incoming light across all wavelengths, deepening a color into a richer Shade.',
      'Hitam Mars menyerap lebih banyak cahaya sehingga warna menjadi lebih dalam dan teduh (disebut Shade).',
      'يمتص الأسود معظم الضوء الساقط فيمنح اللون عمقًا ودرجة داكنة غنية.',
    );
  } else if (chromaticCount === 2) {
    roleKind = 'secondary';
    roleLabel = pickText(locale, 'Secondary / Blend', 'Campuran Sekunder', 'لون ثانوي / مزيج');
    lesson = pickText(
      locale,
      'Real paint mixes subtractively: each pigment absorbs part of the light spectrum, and only the wavelengths both reflect reach your eyes!',
      'Pigmen bekerja dengan cara menyerap (subtraktif) panjang gelombang cahaya. Setiap pigmen menahan warna tertentu dan memantulkan sisanya!',
      'تمتزج الألوان الحقيقية طرحيًا؛ كل صبغة تمتص جزءًا من الضوء ولا ينعكس لعينك إلا الطيف المشترك!',
    );
  } else {
    roleKind = 'complex';
    roleLabel = pickText(locale, 'Complex / Muted Harmony', 'Campuran Kompleks / Nada Bumi', 'مزيج مركب / ألوان ترابية');
    lesson = pickText(
      locale,
      'Blending three or more pigments absorbs more wavelengths at once, creating natural, earthy, and muted harmonies.',
      'Mencampur tiga warna atau lebih membuat banyak cahaya terserap, menghasilkan nada alami yang tenang seperti warna tanah dan daun.',
      'مزج ثلاث صبغات أو أكثر يمتص أطوالًا موجية أكثر فينتج درجات طبيعية هادئة وترابية.',
    );
  }

  return { temperature, roleKind, roleLabel, lesson };
}

export function generateChallengeHint(
  mixedHex: string,
  targetHex: string,
  locale: Locale,
): string {
  const mLab = rgbToOklab(hexToRgb(mixedHex));
  const tLab = rgbToOklab(hexToRgb(targetHex));

  const dL = tLab.L - mLab.L;
  const da = tLab.a - mLab.a;
  const db = tLab.b - mLab.b;

  if (Math.abs(dL) >= Math.max(Math.abs(da), Math.abs(db), 0.06)) {
    if (dL > 0) {
      return pickText(
        locale,
        'Too dark! Try adding Titanium White to lift the lightness.',
        'Terlalu gelap! Coba tambahkan Putih Titanium atau kurangi warna gelap.',
        'داكن جدًا! جرّب إضافة الأبيض التيتانيوم لرفع الإضاءة.',
      );
    }
    return pickText(
      locale,
      'Too light! Deepen it with a touch more pigment or Mars Black.',
      'Terlalu terang! Tambahkan sedikit Hitam Mars atau warna yang lebih pekat.',
      'فاتح جدًا! عمّق اللون بقطرة إضافية من الصبغة أو الأسود.',
    );
  }

  if (Math.abs(da) >= Math.abs(db)) {
    if (da > 0) {
      return pickText(
        locale,
        'Needs a warmer red/magenta push. Try Crimson Red or Magenta Rose.',
        'Masih kurang hangat kemerahan, coba tambah Merah Karmin atau Magenta.',
        'يحتاج دفعة أكثر دفئًا نحو الأحمر أو الأرجواني.',
      );
    }
    return pickText(
      locale,
      'Too red/warm. Shift cooler toward green by adding Cyan or Yellow + Blue.',
      'Terlalu kemerahan. Seimbangkan dengan Biru atau Kuning untuk menarik ke arah hijau.',
      'مائل للحمرة! أضف السماوي أو الأصفر مع الأزرق ليصبح أكثر برودة.',
    );
  }

  if (db > 0) {
    return pickText(
      locale,
      'Needs more sunny yellow warmth. Try adding Cadmium Yellow or Burnt Sienna.',
      'Butuh lebih banyak unsur hangat kekuningan. Tambah Kuning Kadmium atau Cokelat Sienna.',
      'يحتاج مزيدًا من الدفء الأصفر؛ جرّب الأصفر الكادميوم أو السيينا.',
    );
  }
  return pickText(
    locale,
    'Too yellow. Add Cobalt Blue or Cerulean Cyan to shift cooler.',
    'Terlalu kekuningan. Tambahkan Biru Kobalt atau Biru Sian untuk menyejukkan warna.',
    'مائل للاصفرار؛ أضف الأزرق الكوبالت أو السماوي لتبريد الدرجة.',
  );
}
