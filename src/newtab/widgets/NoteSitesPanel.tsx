import { useState } from 'react';
import type { FormEvent } from 'react';
import { IconClose, IconGlobe, IconPlus } from '../../components/Icons';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import {
  addSitePatternToList,
  buildWebHidePatch,
  doesSitePatternMatchUrl,
  extractExactPagePattern,
  extractSiteHost,
  isNoteHiddenOnWebUrl,
  normalizeSitePattern,
} from './notesStore';
import type { StickyNote } from './notesStore';

export interface NoteSitesPanelProps {
  note: StickyNote;
  locale: Locale;
  currentPageUrl?: string;
  isIncognito?: boolean;
  onUpdateSites: (
    id: string,
    patch: Partial<
      Pick<
        StickyNote,
        | 'pinned'
        | 'sites'
        | 'showOnAllSites'
        | 'webHidden'
        | 'hiddenSites'
        | 'privateWebHidden'
        | 'privateHiddenSites'
      >
    >,
  ) => void;
  onClose?: () => void;
}

export function NoteSitesPanel({
  note,
  locale,
  currentPageUrl,
  isIncognito = false,
  onUpdateSites,
  onClose,
}: NoteSitesPanelProps) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const sites = note.sites ?? [];
  const currentHost = currentPageUrl ? extractSiteHost(currentPageUrl) : null;
  const exactPage = currentPageUrl ? extractExactPagePattern(currentPageUrl) : null;
  const hostAlreadyListed = Boolean(currentHost && sites.includes(currentHost));
  const exactAlreadyListed = Boolean(exactPage && sites.includes(exactPage));
  const urlMatchesViaRule = Boolean(
    currentPageUrl && (note.showOnAllSites || sites.some((pat) => doesSitePatternMatchUrl(pat, currentPageUrl))),
  );
  const isHiddenHere = Boolean(currentPageUrl && isNoteHiddenOnWebUrl(note, currentPageUrl, isIncognito));
  const unhidePatch = currentPageUrl
    ? buildWebHidePatch(note, currentPageUrl, false, isIncognito)
    : isIncognito
      ? { privateWebHidden: false }
      : { webHidden: false };

  const handleAddPattern = (event: FormEvent) => {
    event.preventDefault();
    const norm = normalizeSitePattern(draft);
    if (!norm) {
      setError(t(locale, 'notes.invalidSitePattern'));
      return;
    }
    if (norm === '*') {
      onUpdateSites(note.id, { showOnAllSites: true, ...unhidePatch });
    } else {
      onUpdateSites(note.id, {
        sites: addSitePatternToList(sites, norm),
        ...unhidePatch,
      });
    }
    setDraft('');
    setError('');
  };

  return (
    <div className="cz-sticky-dialog-form">
      <div className="cz-note-sites-toggles">
        <label className="cz-note-site-toggle">
          <input
            type="checkbox"
            checked={Boolean(note.showOnAllSites)}
            onChange={(e) =>
              onUpdateSites(note.id, {
                showOnAllSites: e.target.checked,
                ...(e.target.checked ? unhidePatch : {}),
              })
            }
          />
          <span>{t(locale, 'notes.allWebsites')}</span>
        </label>

        <label className="cz-note-site-toggle">
          <input
            type="checkbox"
            checked={note.pinned}
            onChange={(e) => onUpdateSites(note.id, { pinned: e.target.checked })}
          />
          <span>{t(locale, 'notes.showOnNewTab')}</span>
        </label>
      </div>

      {currentHost && !note.showOnAllSites && (
        <div className="cz-note-sites-quick">
          {!hostAlreadyListed && (
            <button
              type="button"
              className="cz-sticky-secondary-btn cz-note-site-quick-btn"
              onClick={() =>
                onUpdateSites(note.id, {
                  sites: addSitePatternToList(sites, currentHost),
                  ...unhidePatch,
                })
              }
            >
              <IconPlus size={12} />
              <span>{t(locale, 'notes.addCurrentSite', { host: currentHost })}</span>
            </button>
          )}
          {exactPage && exactPage !== currentHost && !exactAlreadyListed && (
            <button
              type="button"
              className="cz-sticky-secondary-btn cz-note-site-quick-btn"
              onClick={() =>
                onUpdateSites(note.id, {
                  sites: addSitePatternToList(sites, exactPage),
                  ...unhidePatch,
                })
              }
            >
              <IconPlus size={12} />
              <span>{t(locale, 'notes.addCurrentPage')}</span>
            </button>
          )}
        </div>
      )}

      {isHiddenHere && urlMatchesViaRule && (
        <button
          type="button"
          className="cz-sticky-primary-btn"
          onClick={() => onUpdateSites(note.id, unhidePatch)}
        >
          {t(locale, 'notes.popupShowAllOnSite')}
        </button>
      )}

      <form className="cz-note-sites-add-row" onSubmit={handleAddPattern}>
        <input
          type="text"
          aria-label={t(locale, 'notes.sitePatternPlaceholder')}
          placeholder={t(locale, 'notes.sitePatternPlaceholder')}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError('');
          }}
        />
        <button type="submit" className="cz-sticky-primary-btn">
          {t(locale, 'notes.add')}
        </button>
      </form>

      {error && (
        <p className="cz-sticky-error" role="alert">
          {error}
        </p>
      )}

      {sites.length === 0 ? (
        !note.showOnAllSites && <p className="cz-sticky-dialog-copy">{t(locale, 'notes.sitesEmpty')}</p>
      ) : (
        <ul className="cz-note-sites-list cz-custom-scroll">
          {sites.map((pattern) => (
            <li key={pattern} className="cz-note-site-chip">
              <span className="cz-note-site-pattern" title={pattern}>
                <IconGlobe size={12} />
                <span>{pattern}</span>
              </span>
              <button
                type="button"
                className="cz-sticky-icon-btn"
                aria-label={`${t(locale, 'notes.removeSite')}: ${pattern}`}
                title={t(locale, 'notes.removeSite')}
                onClick={() =>
                  onUpdateSites(note.id, {
                    sites: sites.filter((item) => item !== pattern),
                  })
                }
              >
                <IconClose size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {onClose && (
        <div className="cz-sticky-dialog-right">
          <button type="button" className="cz-sticky-primary-btn" onClick={onClose}>
            {t(locale, 'notes.ok')}
          </button>
        </div>
      )}
    </div>
  );
}
