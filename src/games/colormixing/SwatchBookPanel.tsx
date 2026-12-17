import { useState } from 'react';
import { IconClose } from '../../components/Icons';
import type { Locale } from '../../core/types';
import { sortAndFilterSwatches } from './colormixingStore';
import type { SwatchEntry } from './colormixingStore';
import type { PigmentParts } from './pigmentEngine';

export interface SwatchBookPanelProps {
  locale: Locale;
  swatches: SwatchEntry[];
  palettes: string[];
  onLoadRecipe: (recipe: PigmentParts) => void;
  onUseAsPaint: (hex: string, name: string) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteSwatch: (id: string) => void;
  onCopyHex: (hex: string) => void;
}

const pickText = (locale: Locale, en: string, id: string, ar: string) =>
  locale === 'id' ? id : locale === 'ar' ? ar : en;

export function SwatchBookPanel({
  locale,
  swatches,
  palettes,
  onLoadRecipe,
  onUseAsPaint,
  onToggleFavorite,
  onDeleteSwatch,
  onCopyHex,
}: SwatchBookPanelProps) {
  const [sortBy, setSortBy] = useState<'newest' | 'hue'>('newest');
  const [paletteFilter, setPaletteFilter] = useState('All');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const visibleSwatches = sortAndFilterSwatches(swatches, {
    sortBy,
    paletteFilter,
    onlyFavorites,
  });

  return (
    <section
      className="cz-swatch-book"
      aria-label={pickText(locale, 'My Swatch Book', 'Buku Koleksi Warna', 'دفتر الألوان')}
    >
      <div className="cz-swatch-book-head">
        <h3>
          {pickText(locale, 'My Swatch Book', 'Buku Koleksi Warna', 'دفتر الألوان')} ({swatches.length})
        </h3>
        <div className="cz-swatch-filters">
          <select
            aria-label={pickText(locale, 'Sort swatches', 'Urutkan warna', 'ترتيب الألوان')}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'hue')}
          >
            <option value="newest">{pickText(locale, 'Newest', 'Terbaru', 'الأحدث')}</option>
            <option value="hue">{pickText(locale, 'Hue', 'Urutan Warna (Hue)', 'حسب التدرج')}</option>
          </select>

          <select
            aria-label={pickText(locale, 'Filter palette', 'Filter palet', 'تصفية اللوحة')}
            value={paletteFilter}
            onChange={(e) => setPaletteFilter(e.target.value)}
          >
            <option value="All">{pickText(locale, 'All', 'Semua', 'الكل')}</option>
            {palettes.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`cz-chip-toggle ${onlyFavorites ? 'is-active' : ''}`}
            aria-pressed={onlyFavorites}
            onClick={() => setOnlyFavorites((v) => !v)}
          >
            ★ {pickText(locale, 'Favorites', 'Favorit', 'المفضلة')}
          </button>
        </div>
      </div>

      {visibleSwatches.length === 0 ? (
        <p className="cz-swatch-empty">
          {pickText(
            locale,
            'No saved swatches yet. Mix paint and click "Save to Swatch Book"!',
            'Belum ada warna tersimpan. Campur cat lalu tekan "Simpan ke Buku Swatch"!',
            'لا توجد ألوان محفوظة بعد. امزج لونًا واضغط "حفظ في دفتر الألوان"!',
          )}
        </p>
      ) : (
        <div className="cz-swatch-grid">
          {visibleSwatches.map((swatch) => (
            <article key={swatch.id} className="cz-swatch-item">
              <button
                type="button"
                className="cz-swatch-color"
                style={{ backgroundColor: swatch.hex }}
                onClick={() => onLoadRecipe(swatch.recipe)}
                aria-label={pickText(
                  locale,
                  `Load ${swatch.name} recipe onto slab`,
                  `Muat resep ${swatch.name} ke palet`,
                  `تحميل وصفة ${swatch.name} إلى اللوحة`,
                )}
                title={pickText(
                  locale,
                  'Load recipe onto slab',
                  'Muat resep warna ini ke palet',
                  'تحميل الوصفة إلى اللوحة',
                )}
              />
              <div className="cz-swatch-meta">
                <strong>{swatch.name}</strong>
                <button
                  type="button"
                  className="cz-hex-btn"
                  onClick={() => onCopyHex(swatch.hex)}
                >
                  {swatch.hex}
                </button>
              </div>
              <div className="cz-swatch-actions">
                <button
                  type="button"
                  className="cz-swatch-use-btn"
                  onClick={() => onUseAsPaint(swatch.hex, swatch.name)}
                  title={pickText(
                    locale,
                    'Squeeze onto mixing slab',
                    'Tambahkan warna ini ke palet',
                    'أضف هذا اللون إلى اللوحة',
                  )}
                >
                  {pickText(locale, 'Use as Paint', 'Pakai Cat', 'استخدم كلون')}
                </button>
                <button
                  type="button"
                  aria-label={pickText(locale, 'Favorite', 'Favorit', 'مفضلة')}
                  onClick={() => onToggleFavorite(swatch.id)}
                >
                  {swatch.favorite ? '★' : '☆'}
                </button>
                <button
                  type="button"
                  aria-label={pickText(locale, 'Delete swatch', 'Hapus warna', 'حذف اللون')}
                  onClick={() => onDeleteSwatch(swatch.id)}
                >
                  <IconClose size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
