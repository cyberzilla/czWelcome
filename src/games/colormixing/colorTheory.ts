import type { Locale } from '../../core/types';
import { hexToRgb, rgbToHsl, rgbToOklab } from './colorSpace';
import type { MixResult } from './pigmentEngine';

export type ColorRoleKind = 'pure' | 'tint' | 'shade' | 'secondary' | 'complex';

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
    roleLabel = locale === 'id' ? 'Pigmen Murni' : 'Pure Pigment';
    lesson =
      locale === 'id'
        ? 'Satu pigmen murni memantulkan spektrum warnanya tanpa bercampur. Coba tambahkan warna lain untuk melihat reaksi subtraktif!'
        : 'A single pure pigment reflects its own spectrum cleanly. Try adding a second tube to see subtractive mixing in action!';
  } else if (hasWhite && !hasBlack && chromaticCount <= 1) {
    roleKind = 'tint';
    roleLabel = locale === 'id' ? 'Tint (Warna Cerah)' : 'Tint (Lighter Value)';
    lesson =
      locale === 'id'
        ? 'Putih Titanium memantulkan cahaya ke segala arah sehingga membuat warna asli terlihat lebih lembut dan pastel (disebut Tint).'
        : 'Titanium White scatters extra light back to your eyes, turning rich paint into a softer pastel version called a Tint.';
  } else if (hasBlack && !hasWhite && chromaticCount <= 1) {
    roleKind = 'shade';
    roleLabel = locale === 'id' ? 'Shade (Warna Gelap)' : 'Shade (Darker Value)';
    lesson =
      locale === 'id'
        ? 'Hitam Mars menyerap lebih banyak cahaya sehingga warna menjadi lebih dalam dan teduh (disebut Shade).'
        : 'Mars Black absorbs incoming light across all wavelengths, deepening a color into a richer Shade.';
  } else if (chromaticCount === 2) {
    roleKind = 'secondary';
    roleLabel = locale === 'id' ? 'Campuran Sekunder' : 'Secondary / Blend';
    lesson =
      locale === 'id'
        ? 'Pigmen bekerja dengan cara menyerap (subtraktif) panjang gelombang cahaya. Setiap pigmen menahan warna tertentu dan memantulkan sisanya!'
        : 'Real paint mixes subtractively: each pigment absorbs part of the light spectrum, and only the wavelengths both reflect reach your eyes!';
  } else {
    roleKind = 'complex';
    roleLabel = locale === 'id' ? 'Campuran Kompleks / Nada Bumi' : 'Complex / Muted Harmony';
    lesson =
      locale === 'id'
        ? 'Mencampur tiga warna atau lebih membuat banyak cahaya terserap, menghasilkan nada alami yang tenang seperti warna tanah dan daun.'
        : 'Blending three or more pigments absorbs more wavelengths at once, creating natural, earthy, and muted harmonies.';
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
      return locale === 'id'
        ? 'Terlalu gelap! Coba tambahkan Putih Titanium atau kurangi warna gelap.'
        : 'Too dark! Try adding Titanium White to lift the lightness.';
    }
    return locale === 'id'
      ? 'Terlalu terang! Tambahkan sedikit Hitam Mars atau warna yang lebih pekat.'
      : 'Too light! Deepen it with a touch more pigment or Mars Black.';
  }

  if (Math.abs(da) >= Math.abs(db)) {
    if (da > 0) {
      return locale === 'id'
        ? 'Masih kurang hangat kemerahan — coba tambah Merah Karmin atau Magenta.'
        : 'Needs a warmer red/magenta push — try Crimson Red or Magenta Rose.';
    }
    return locale === 'id'
      ? 'Terlalu kemerahan — seimbangkan dengan nuansa Biru atau Kuning untuk menarik ke arah hijau/sejuk.'
      : 'Too red/warm — shift cooler toward green by adding Cyan or Yellow + Blue.';
  }

  if (db > 0) {
    return locale === 'id'
      ? 'Butuh lebih banyak unsur hangat kekuningan — tambah Kuning Kadmium atau Cokelat Sienna.'
      : 'Needs more sunny yellow warmth — try adding Cadmium Yellow or Burnt Sienna.';
  }
  return locale === 'id'
    ? 'Terlalu kekuningan — tambahkan Biru Kobalt atau Biru Sian untuk menyejukkan warna.'
    : 'Too yellow — add Cobalt Blue or Cerulean Cyan to shift cooler.';
}
