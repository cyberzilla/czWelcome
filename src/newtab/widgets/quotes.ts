import type { Locale } from '../../core/types';

interface QuoteEntry {
  text: Record<Locale, string>;
  author: string;
}

const CURATED_QUOTES: QuoteEntry[] = [
  {
    text: {
      en: 'Curiosity turns every small question into an adventure.',
      id: 'Rasa ingin tahu mengubah setiap pertanyaan kecil menjadi petualangan.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Colors smile brightest when mixed with patience.',
      id: 'Warna tersenyum paling cerah saat dicampur dengan kesabaran.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Small daily progress beats rushing once in a while.',
      id: 'Kemajuan kecil setiap hari jauh lebih baik daripada terburu-buru.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Every mistake is just a clue showing where to look closer.',
      id: 'Setiap kesalahan hanyalah petunjuk agar kita mengamati lebih teliti.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Creativity begins when you ask: what happens if I try this?',
      id: 'Kreativitas dimulai saat kamu bertanya: apa jadinya kalau aku coba ini?',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Calm minds notice patterns that hurried eyes miss.',
      id: 'Pikiran yang tenang melihat pola yang terlewat oleh mata yang tergesa.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Science and art are two windows looking at the same wonder.',
      id: 'Sains dan seni adalah dua jendela untuk melihat keajaiban yang sama.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Practice gently, rest kindly, and keep exploring.',
      id: 'Berlatihlah perlahan, beristirahatlah dengan cukup, dan terus bereksplorasi.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Learning something new today plants a seed for tomorrow.',
      id: 'Mempelajari hal baru hari ini menanam benih untuk hari esok.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Simplicity leaves room for your best ideas to breathe.',
      id: 'Kesederhanaan memberi ruang bagi ide terbaikmu untuk tumbuh.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Observation is the superpower behind every great discovery.',
      id: 'Pengamatan yang jeli adalah kekuatan di balik setiap penemuan besar.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Bright focus for twenty-five minutes can move mountains.',
      id: 'Fokus penuh selama dua puluh lima menit mampu menyelesaikan banyak hal.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Notice the light, notice the shadows: both make the picture whole.',
      id: 'Perhatikan cahaya dan bayangan, keduanya membuat gambar menjadi utuh.',
    },
    author: 'czWelcome',
  },
  {
    text: {
      en: 'Play is how young scientists test the rules of the world.',
      id: 'Bermain adalah cara ilmuwan muda menguji aturan dunia.',
    },
    author: 'czWelcome',
  },
];

export function getDailyQuote(date: Date, locale: Locale): { text: string; author: string } {
  const dayKey = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000;
  const idx = Math.abs(Math.floor(dayKey)) % CURATED_QUOTES.length;
  const entry = CURATED_QUOTES[idx];
  return {
    text: entry.text[locale],
    author: entry.author,
  };
}
