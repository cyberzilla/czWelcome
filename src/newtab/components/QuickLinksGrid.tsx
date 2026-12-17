import { useState } from 'react';
import type { CSSProperties } from 'react';
import { IconArrowLeft, IconArrowRight, IconClose, IconPencil, IconPlus } from '../../components/Icons';
import { t } from '../../core/i18n';
import type { AppSettings, Locale } from '../../core/types';
import { getMonogram, resolveFaviconUrl } from '../quickLinks';
import type { QuickLink } from '../quickLinks';
import { QuickLinkModal } from './QuickLinkModal';

export interface QuickLinksGridProps {
  links: QuickLink[];
  columns: number;
  faviconProxy: boolean;
  tileShape?: AppSettings['quickLinks']['tileShape'];
  tileSize?: AppSettings['quickLinks']['tileSize'];
  showLabels?: boolean;
  openInNewTab?: boolean;
  locale: Locale;
  onAdd: (payload: { title: string; url: string }) => void;
  onEdit: (id: string, payload: { title: string; url: string }) => void;
  onDelete: (id: string) => void;
  onReorder: (id: string, direction: -1 | 1) => void;
}

export function QuickLinksGrid({
  links,
  columns,
  faviconProxy,
  tileShape = 'squircle',
  tileSize = 'md',
  showLabels = true,
  openInNewTab = false,
  locale,
  onAdd,
  onEdit,
  onDelete,
  onReorder,
}: QuickLinksGridProps) {
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<QuickLink | null>(null);

  const gridStyle = {
    '--cz-grid-cols': Math.min(8, Math.max(4, columns)),
  } as CSSProperties;

  return (
    <section
      className={`cz-quicklinks-section cz-enter-3 cz-shape-${tileShape} cz-size-${tileSize}`}
      aria-label={t(locale, 'quickLinks.title')}
    >
      <div className="cz-quicklinks-grid" style={gridStyle}>
        {links.map((link, idx) => {
          const iconUrl = resolveFaviconUrl(link.url, faviconProxy);
          const showFallback = !iconUrl || failedIcons[link.id];

          return (
            <div key={link.id} className="cz-link-tile">
              <a
                className="cz-link-anchor"
                href={link.url}
                target={openInNewTab ? '_blank' : undefined}
                rel={openInNewTab ? 'noopener noreferrer' : 'noreferrer'}
              >
                <div
                  className="cz-link-squircle"
                  style={showFallback ? { background: link.accentColor } : undefined}
                >
                  {showFallback ? (
                    <span
                      className="cz-link-monogram"
                      data-testid={`monogram-${link.id}`}
                    >
                      {getMonogram(link.title, link.url)}
                    </span>
                  ) : (
                    <img
                      className="cz-link-favicon"
                      src={iconUrl}
                      alt={link.title}
                      width={28}
                      height={28}
                      onError={() =>
                        setFailedIcons((prev) => ({ ...prev, [link.id]: true }))
                      }
                    />
                  )}
                </div>
                {showLabels && <span className="cz-link-label">{link.title}</span>}
              </a>

              <div className="cz-link-controls">
                {idx > 0 && (
                  <button
                    type="button"
                    aria-label={t(locale, 'quickLinks.moveLeft')}
                    onClick={() => onReorder(link.id, -1)}
                  >
                    <IconArrowLeft size={13} />
                  </button>
                )}
                {idx < links.length - 1 && (
                  <button
                    type="button"
                    aria-label={t(locale, 'quickLinks.moveRight')}
                    onClick={() => onReorder(link.id, 1)}
                  >
                    <IconArrowRight size={13} />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={t(locale, 'quickLinks.edit')}
                  onClick={() => {
                    setEditingLink(link);
                    setModalOpen(true);
                  }}
                >
                  <IconPencil size={13} />
                </button>
                <button
                  type="button"
                  aria-label={t(locale, 'quickLinks.delete')}
                  onClick={() => onDelete(link.id)}
                >
                  <IconClose size={13} />
                </button>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          className="cz-link-tile cz-link-add"
          onClick={() => {
            setEditingLink(null);
            setModalOpen(true);
          }}
        >
          <div className="cz-link-squircle cz-link-squircle-add">
            <IconPlus size={18} />
          </div>
          {showLabels && <span className="cz-link-label">{t(locale, 'quickLinks.add')}</span>}
        </button>
      </div>

      <QuickLinkModal
        open={modalOpen}
        locale={locale}
        initialLink={editingLink}
        onClose={() => {
          setModalOpen(false);
          setEditingLink(null);
        }}
        onSave={(payload) => {
          if (editingLink) {
            onEdit(editingLink.id, payload);
          } else {
            onAdd(payload);
          }
        }}
      />
    </section>
  );
}
