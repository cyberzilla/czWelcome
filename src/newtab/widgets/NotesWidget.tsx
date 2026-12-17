import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { IconClose } from '../../components/Icons';
import { makeUniqueId } from '../../core/id';
import { t } from '../../core/i18n';
import type { Locale, StorageAdapter } from '../../core/types';

export const NOTES_STORAGE_KEY = 'czw_notes_v1';

export interface NoteItem {
  id: string;
  text: string;
  done: boolean;
}

interface NotesData {
  items: NoteItem[];
}

function isValidNotesData(value: unknown): value is NotesData {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as NotesData).items) &&
    (value as NotesData).items.every(
      (i) =>
        typeof i === 'object' &&
        i !== null &&
        typeof i.id === 'string' &&
        typeof i.text === 'string' &&
        typeof i.done === 'boolean',
    )
  );
}

export function NotesWidget({ storage, locale }: { storage: StorageAdapter; locale: Locale }) {
  const [items, setItems] = useState<NoteItem[]>([]);
  const [draft, setDraft] = useState('');
  const mutatedRef = useRef(false);

  useEffect(() => {
    let active = true;
    mutatedRef.current = false;
    storage
      .get<NotesData>(NOTES_STORAGE_KEY, { items: [] }, isValidNotesData)
      .then((data) => {
        if (!active || mutatedRef.current) return;
        setItems(data.items);
      });
    return () => {
      active = false;
    };
  }, [storage]);

  const commitItems = (updater: (prev: NoteItem[]) => NoteItem[]) => {
    mutatedRef.current = true;
    setItems((prev) => {
      const next = updater(prev);
      void storage.set(NOTES_STORAGE_KEY, { items: next });
      return next;
    });
  };

  const handleAdd = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    commitItems((prev) => [
      ...prev,
      { id: makeUniqueId('note'), text, done: false },
    ]);
    setDraft('');
  };

  return (
    <section className="cz-glass-card cz-notes-widget" aria-label={t(locale, 'notes.title')}>
      <h2 className="cz-card-heading">{t(locale, 'notes.title')}</h2>
      <form className="cz-notes-form" onSubmit={handleAdd}>
        <input
          type="text"
          aria-label={t(locale, 'notes.placeholder')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t(locale, 'notes.placeholder')}
        />
        <button type="submit">{t(locale, 'notes.add')}</button>
      </form>
      <ul className="cz-notes-list">
        {items.map((item) => (
          <li key={item.id} className={item.done ? 'is-done' : ''}>
            <label>
              <input
                type="checkbox"
                checked={item.done}
                onChange={() =>
                  commitItems((prev) =>
                    prev.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)),
                  )
                }
              />
              <span>{item.text}</span>
            </label>
            <button
              type="button"
              aria-label={`Delete ${item.text}`}
              onClick={() => commitItems((prev) => prev.filter((x) => x.id !== item.id))}
            >
              <IconClose size={14} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
