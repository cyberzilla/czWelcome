import type { Locale } from '../../core/types';

interface QuoteEntry {
  text: Record<Locale, string>;
  author: Record<Locale, string>;
}

const CURATED_QUOTES: QuoteEntry[] = [
  {
    text: {
      en: 'Perfect praise at the beginning, in the middle, and at the end belongs solely to Allah. Acknowledging His blessings with the heart, the tongue, and one’s actions unlocks mercy for all creation.',
      id: 'Pujian yang sempurna di awal, di tengah, dan di akhir senantiasa hanya milik Allah. Mengakui nikmat-Nya dengan hati, lisan, dan amal adalah kunci pembuka pintu rahmat.',
      ar: 'الحمد لله حمدًا كاملًا في البداية والوسط والنهاية، والاعتراف بنعمه بالقلب واللسان والجوارح مفتاح باب رحمة العالمين.',
    },
    author: {
      en: "Surah Al-Fatihah: 2 (Tafsir As-Sa'di)",
      id: "QS. Al-Fatihah: 2 (Tafsir As-Sa'di)",
      ar: 'سورة الفاتحة: ٢ (تفسير السعدي)',
    },
  },
  {
    text: {
      en: 'The peak of the soul’s liberation is submitting entirely to Allah, and the pinnacle of strength is entrusting all affairs and seeking help solely from Him.',
      id: 'Puncak kemerdekaan jiwa adalah menundukkan diri sepenuhnya hanya kepada Allah, dan puncak kekuatan adalah menyandarkan segala urusan hanya kepada-Nya.',
      ar: 'ذروة حرية الروح حين نخضع لله وحده، وذروة القوة حين نفوض كل أمورنا ونستعين به وحده.',
    },
    author: {
      en: "Surah Al-Fatihah: 5 (Tafsir As-Sa'di)",
      id: "QS. Al-Fatihah: 5 (Tafsir As-Sa'di)",
      ar: 'سورة الفاتحة: ٥ (تفسير السعدي)',
    },
  },
  {
    text: {
      en: 'Curiosity turns every small question into a joyful adventure of learning.',
      id: 'Rasa ingin tahu mengubah setiap pertanyaan kecil menjadi petualangan belajar.',
      ar: 'الفضول يحوّل كل سؤال صغير إلى مغامرة ممتعة للتعلم والاكتشاف.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Small daily progress with patience achieves far more than rushing once in a while.',
      id: 'Kemajuan kecil setiap hari dengan kesabaran jauh lebih baik daripada terburu-buru.',
      ar: 'التقدم الصغير المستمر بالصبر خير من العجلة العابرة.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Calm minds notice patterns and wisdom that hurried eyes miss.',
      id: 'Pikiran yang tenang melihat pola dan hikmah yang terlewat oleh mata yang tergesa.',
      ar: 'العقل الهادئ يدرك من الجمال والحكمة ما تغفل عنه الأعين المتعجلة.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Practice gently, rest kindly, and keep exploring with gratitude.',
      id: 'Berlatihlah perlahan, beristirahatlah dengan cukup, dan terus bereksplorasi.',
      ar: 'تدرّب برفق، واسترح بطمأنينة، وواصل الاستكشاف بقلب شاكر.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Learning something beneficial today plants a seed that flourishes tomorrow.',
      id: 'Mempelajari hal bermanfaat hari ini menanam benih kebaikan untuk hari esok.',
      ar: 'تعلّم ما ينفع اليوم يغرس بذرة خير تثمر غدًا.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Simplicity leaves quiet room for your best ideas to breathe.',
      id: 'Kesederhanaan memberi ruang tenang bagi ide terbaikmu untuk tumbuh.',
      ar: 'البساطة تترك مساحة صافية لأجمل أفكارك كي تنمو وتتنفس.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Colors blend brightest when stirred with patience and observation.',
      id: 'Warna membaur paling indah saat diaduk dengan kesabaran dan ketelitian.',
      ar: 'تتألق الألوان في أبهى صورها حين تمتزج بالصبر والتأمل.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
  {
    text: {
      en: 'Notice the light, notice the shadows: both make the picture whole.',
      id: 'Perhatikan cahaya dan bayangan, keduanya membuat gambar menjadi utuh.',
      ar: 'تأمّل النور وتأمّل الظلال، فكلاهما يكمل لوحة الوجود.',
    },
    author: {
      en: 'czGreeting',
      id: 'czGreeting',
      ar: 'czGreeting',
    },
  },
];

export function getDailyQuote(date: Date, locale: Locale): { text: string; author: string } {
  const dayKey = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000;
  const idx = Math.abs(Math.floor(dayKey)) % CURATED_QUOTES.length;
  const entry = CURATED_QUOTES[idx];
  return {
    text: entry.text[locale] ?? entry.text.en,
    author: entry.author[locale] ?? entry.author.en,
  };
}
