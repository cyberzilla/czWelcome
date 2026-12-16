import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import { normalizeLinkUrl } from '../quickLinks';
import type { QuickLink } from '../quickLinks';

export interface QuickLinkModalProps {
  open: boolean;
  locale: Locale;
  initialLink?: QuickLink | null;
  onSave: (payload: { title: string; url: string }) => void;
  onClose: () => void;
}

export function QuickLinkModal({
  open,
  locale,
  initialLink,
  onSave,
  onClose,
}: QuickLinkModalProps) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(initialLink?.title ?? '');
    setUrl(initialLink?.url ?? '');
    setError('');

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, initialLink, onClose]);

  if (!open) return null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeLinkUrl(url);
    if (!normalized) {
      setError(t(locale, 'quickLinks.invalidUrl'));
      return;
    }
    const cleanTitle = title.trim() || new URL(normalized).hostname.replace(/^www\./, '');
    onSave({ title: cleanTitle, url: normalized });
    onClose();
  };

  return (
    <div
      className="cz-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={initialLink ? t(locale, 'quickLinks.edit') : t(locale, 'quickLinks.add')}
      onClick={onClose}
    >
      <form className="cz-modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <h2 className="cz-modal-title">
          {initialLink ? t(locale, 'quickLinks.edit') : t(locale, 'quickLinks.add')}
        </h2>
        <label className="cz-field">
          <span>{t(locale, 'quickLinks.labelName')}</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Khan Academy"
          />
        </label>
        <label className="cz-field">
          <span>{t(locale, 'quickLinks.labelUrl')}</span>
          <input
            type="text"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (error) setError('');
            }}
            placeholder="https://khanacademy.org"
          />
        </label>
        {error && (
          <p className="cz-field-error" role="alert">
            {error}
          </p>
        )}
        <div className="cz-modal-actions">
          <button type="button" className="cz-btn-ghost" onClick={onClose}>
            {t(locale, 'quickLinks.cancel')}
          </button>
          <button type="submit" className="cz-btn-primary">
            {t(locale, 'quickLinks.save')}
          </button>
        </div>
      </form>
    </div>
  );
}
