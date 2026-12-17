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
    <section className="cz-swatch-book" aria-label={locale === 'id' ? 'Buku Koleksi Warna' : 'My Swatch Book'}>
      <div className="cz-swatch-book-head">
        <h3>
          {locale === 'id' ? 'Buku Koleksi Warna' : 'My Swatch Book'} ({swatches.length})
        </h3>
        <div className="cz-swatch-filters">
          <select
            aria-label={locale === 'id' ? 'Urutkan warna' : 'Sort swatches'}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'hue')}
          >
            <option value="newest">{locale === 'id' ? 'Terbaru' : 'Newest'}</option>
            <option value="hue">{locale === 'id' ? 'Urutan Warna (Hue)' : 'Hue'}</option>
          </select>

          <select
            aria-label={locale === 'id' ? 'Filter palet' : 'Filter palette'}
            value={paletteFilter}
            onChange={(e) => setPaletteFilter(e.target.value)}
          >
            <option value="All">{locale === 'id' ? 'Semua' : 'All'}</option>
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
            ★ {locale === 'id' ? 'Favorit' : 'Favorites'}
          </button>
        </div>
      </div>

      {visibleSwatches.length === 0 ? (
        <p className="cz-swatch-empty">
          {locale === 'id'
            ? 'Belum ada warna tersimpan. Campur cat lalu tekan "Simpan ke Buku Swatch"!'
            : 'No saved swatches yet. Mix paint and click "Save to Swatch Book"!'}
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
                aria-label={
                  locale === 'id'
                    ? `Muat resep ${swatch.name} ke palet`
                    : `Load ${swatch.name} recipe onto slab`
                }
                title={locale === 'id' ? 'Muat resep warna ini ke palet' : 'Load recipe onto slab'}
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
                  title={locale === 'id' ? 'Tambahkan warna ini ke palet' : 'Squeeze onto mixing slab'}
                >
                  {locale === 'id' ? 'Pakai Cat' : 'Use as Paint'}
                </button>
                <button
                  type="button"
                  aria-label={locale === 'id' ? 'Favorit' : 'Favorite'}
                  onClick={() => onToggleFavorite(swatch.id)}
                >
                  {swatch.favorite ? '★' : '☆'}
                </button>
                <button
                  type="button"
                  aria-label={locale === 'id' ? 'Hapus warna' : 'Delete swatch'}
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
