import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { IconClose, IconKey, IconLock, IconUnlock } from '../../components/Icons';
import { t } from '../../core/i18n';
import type { Locale } from '../../core/types';
import type { MasterPasswordConfig } from './notesCrypto';
import type { StickyNote } from './notesStore';
import { bindEscapeKey } from './shadowDom';

export type SecurityModalTarget =
  | { kind: 'master' }
  | { kind: 'note'; note: StickyNote; isUnlocked: boolean }
  | null;

export interface NoteSecurityModalProps {
  target: SecurityModalTarget;
  locale: Locale;
  masterConfig: MasterPasswordConfig | null;
  masterSessionUnlocked: boolean;
  masterOnlyNotes: StickyNote[];
  onClose: () => void;
  onCreateMaster: (password: string) => Promise<void>;
  onUnlockMaster: (password: string) => Promise<boolean>;
  onLockMasterSession: () => void;
  onChangeMaster: (currentPassword: string, newPassword: string) => Promise<boolean>;
  onRemoveMaster: (currentPassword: string) => Promise<boolean>;
  onLockNote: (noteId: string, opts: { mode: 'own' | 'master'; password?: string }) => Promise<void>;
  onUnlockNote: (noteId: string, password: string) => Promise<boolean>;
  onUnlockNoteWithMasterSession: (noteId: string) => Promise<boolean>;
  onRemoveNoteLock: (noteId: string) => Promise<void>;
}

export function NoteSecurityModal({
  target,
  locale,
  masterConfig,
  masterSessionUnlocked,
  masterOnlyNotes,
  onClose,
  onCreateMaster,
  onUnlockMaster,
  onLockMasterSession,
  onChangeMaster,
  onRemoveMaster,
  onLockNote,
  onUnlockNote,
  onUnlockNoteWithMasterSession,
  onRemoveNoteLock,
}: NoteSecurityModalProps) {
  const [masterAction, setMasterAction] = useState<'unlock' | 'change' | 'remove'>('unlock');
  const [currentPw, setCurrentPw] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [protectMode, setProtectMode] = useState<'own' | 'master'>('own');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!target) return;
    setCurrentPw('');
    setPassword('');
    setConfirmPw('');
    setError('');
    setNotice('');
    setBusy(false);
    setMasterAction(masterSessionUnlocked ? 'change' : 'unlock');
    setProtectMode('own');

    return bindEscapeKey(cardRef.current, (event) => {
      event.stopPropagation();
      onClose();
    });
  }, [target, masterSessionUnlocked, onClose]);

  if (!target) return null;

  const handleMasterSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!masterConfig) {
      if (password.length < 4) {
        setError(t(locale, 'notes.passwordTooShort'));
        return;
      }
      if (password !== confirmPw) {
        setError(t(locale, 'notes.passwordMismatch'));
        return;
      }
      setBusy(true);
      try {
        await onCreateMaster(password);
        onClose();
      } catch {
        setError(t(locale, 'notes.securityError'));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (masterAction === 'unlock') {
      if (!currentPw) return;
      setBusy(true);
      try {
        const ok = await onUnlockMaster(currentPw);
        if (!ok) setError(t(locale, 'notes.wrongPassword'));
        else onClose();
      } finally {
        setBusy(false);
      }
      return;
    }

    if (masterAction === 'change') {
      if (password.length < 4) {
        setError(t(locale, 'notes.passwordTooShort'));
        return;
      }
      if (password !== confirmPw) {
        setError(t(locale, 'notes.passwordMismatch'));
        return;
      }
      setBusy(true);
      try {
        const ok = await onChangeMaster(currentPw, password);
        if (!ok) setError(t(locale, 'notes.wrongPassword'));
        else onClose();
      } finally {
        setBusy(false);
      }
      return;
    }

    if (masterAction === 'remove') {
      if (masterOnlyNotes.length > 0) {
        setError(
          t(locale, 'notes.masterRemoveBlocked', {
            titles: masterOnlyNotes.map((n) => n.title.trim() || t(locale, 'notes.untitled')).join(', '),
          }),
        );
        return;
      }
      setBusy(true);
      try {
        const ok = await onRemoveMaster(currentPw);
        if (!ok) setError(t(locale, 'notes.wrongPassword'));
        else onClose();
      } finally {
        setBusy(false);
      }
    }
  };

  const handleNoteSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (target.kind !== 'note') return;
    setError('');

    if (target.note.locked && !target.isUnlocked) {
      if (!password) return;
      setBusy(true);
      try {
        const ok = await onUnlockNote(target.note.id, password);
        if (!ok) setError(t(locale, 'notes.wrongPassword'));
        else onClose();
      } finally {
        setBusy(false);
      }
      return;
    }

    if (protectMode === 'own') {
      if (password.length < 4) {
        setError(t(locale, 'notes.passwordTooShort'));
        return;
      }
      if (password !== confirmPw) {
        setError(t(locale, 'notes.passwordMismatch'));
        return;
      }
    }

    setBusy(true);
    try {
      await onLockNote(target.note.id, {
        mode: protectMode,
        password: protectMode === 'own' ? password : undefined,
      });
      onClose();
    } catch {
      setError(t(locale, 'notes.securityError'));
    } finally {
      setBusy(false);
    }
  };

  const heading =
    target.kind === 'master'
      ? t(locale, 'notes.masterPassword')
      : target.note.locked && !target.isUnlocked
        ? t(locale, 'notes.unlock')
        : t(locale, 'notes.lock');

  return (
    <div
      className="cz-modal-backdrop cz-note-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onClick={onClose}
    >
      <div
        ref={cardRef}
        className="cz-modal-card cz-note-security-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cz-note-modal-header">
          <h2 className="cz-modal-title">
            {target.kind === 'master' ? <IconKey size={16} /> : <IconLock size={16} />}
            <span>{heading}</span>
          </h2>
          <button
            type="button"
            className="cz-icon-pill cz-note-modal-close"
            aria-label={t(locale, 'notes.closeMenu')}
            onClick={onClose}
          >
            <IconClose size={15} />
          </button>
        </div>

        {target.kind === 'master' ? (
          <form className="cz-note-security-form" onSubmit={handleMasterSubmit}>
            <p className="cz-note-security-explain">{t(locale, 'notes.masterExplain')}</p>

            {!masterConfig ? (
              <>
                <label className="cz-field">
                  <span>{t(locale, 'notes.newPassword')}</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoFocus
                  />
                </label>
                <label className="cz-field">
                  <span>{t(locale, 'notes.confirmPassword')}</span>
                  <input
                    type="password"
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <div className="cz-note-master-status">
                  <span>
                    {t(locale, 'notes.masterPassword')}:{' '}
                    <strong>
                      {masterSessionUnlocked ? t(locale, 'notes.masterUnlocked') : t(locale, 'notes.masterLocked')}
                    </strong>
                  </span>
                  {masterSessionUnlocked && (
                    <button
                      type="button"
                      className="cz-btn-ghost"
                      onClick={() => {
                        onLockMasterSession();
                        setMasterAction('unlock');
                      }}
                    >
                      {t(locale, 'notes.masterLockBtn')}
                    </button>
                  )}
                </div>

                <div className="cz-note-seg-tabs" role="tablist">
                  {!masterSessionUnlocked && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={masterAction === 'unlock'}
                      className={masterAction === 'unlock' ? 'is-active' : ''}
                      onClick={() => {
                        setError('');
                        setMasterAction('unlock');
                      }}
                    >
                      {t(locale, 'notes.unlock')}
                    </button>
                  )}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={masterAction === 'change'}
                    className={masterAction === 'change' ? 'is-active' : ''}
                    onClick={() => {
                      setError('');
                      setMasterAction('change');
                    }}
                  >
                    {t(locale, 'notes.masterChange')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={masterAction === 'remove'}
                    className={masterAction === 'remove' ? 'is-active' : ''}
                    onClick={() => {
                      setError('');
                      setMasterAction('remove');
                    }}
                  >
                    {t(locale, 'notes.masterRemove')}
                  </button>
                </div>

                <label className="cz-field">
                  <span>{t(locale, 'notes.currentPassword')}</span>
                  <input
                    type="password"
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    autoFocus
                  />
                </label>

                {masterAction === 'change' && (
                  <>
                    <label className="cz-field">
                      <span>{t(locale, 'notes.newPassword')}</span>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                    <label className="cz-field">
                      <span>{t(locale, 'notes.confirmPassword')}</span>
                      <input
                        type="password"
                        value={confirmPw}
                        onChange={(e) => setConfirmPw(e.target.value)}
                      />
                    </label>
                  </>
                )}
              </>
            )}

            {error && (
              <p className="cz-field-error" role="alert">
                {error}
              </p>
            )}
            {notice && <p className="cz-notice-ok">{notice}</p>}

            <div className="cz-modal-actions">
              <button type="button" className="cz-btn-ghost" onClick={onClose}>
                {t(locale, 'notes.cancel')}
              </button>
              <button type="submit" className="cz-btn-primary" disabled={busy}>
                {busy
                  ? t(locale, 'notes.encrypting')
                  : !masterConfig
                    ? t(locale, 'notes.masterSetup')
                    : masterAction === 'unlock'
                      ? t(locale, 'notes.masterUnlockBtn')
                      : masterAction === 'change'
                        ? t(locale, 'notes.save')
                        : t(locale, 'notes.masterRemove')}
              </button>
            </div>
          </form>
        ) : (
          <form className="cz-note-security-form" onSubmit={handleNoteSubmit}>
            <p className="cz-note-target-label">
              {target.note.title.trim() || t(locale, 'notes.untitled')}
            </p>

            {target.note.locked && !target.isUnlocked ? (
              <>
                <p className="cz-note-security-explain">
                  {target.note.encrypted?.dekWrappedByMaster && !target.note.encrypted?.dekWrappedByNote
                    ? t(locale, 'notes.lockedMasterOnlyHint')
                    : t(locale, 'notes.lockedHint')}
                </p>
                <label className="cz-field">
                  <span>{t(locale, 'notes.password')}</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoFocus
                  />
                </label>
                {masterSessionUnlocked && target.note.encrypted?.dekWrappedByMaster && (
                  <button
                    type="button"
                    className="cz-btn-secondary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      const ok = await onUnlockNoteWithMasterSession(target.note.id);
                      setBusy(false);
                      if (ok) onClose();
                      else setError(t(locale, 'notes.wrongPassword'));
                    }}
                  >
                    <IconUnlock size={14} />
                    <span>{t(locale, 'notes.unlockWithMaster')}</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {masterConfig && (
                  <div className="cz-note-seg-tabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={protectMode === 'own'}
                      className={protectMode === 'own' ? 'is-active' : ''}
                      onClick={() => setProtectMode('own')}
                    >
                      {t(locale, 'notes.protectOwn')}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={protectMode === 'master'}
                      className={protectMode === 'master' ? 'is-active' : ''}
                      onClick={() => setProtectMode('master')}
                    >
                      {t(locale, 'notes.protectMaster')}
                    </button>
                  </div>
                )}

                {protectMode === 'own' ? (
                  <>
                    <label className="cz-field">
                      <span>{t(locale, 'notes.password')}</span>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoFocus
                      />
                    </label>
                    <label className="cz-field">
                      <span>{t(locale, 'notes.confirmPassword')}</span>
                      <input
                        type="password"
                        value={confirmPw}
                        onChange={(e) => setConfirmPw(e.target.value)}
                      />
                    </label>
                    {masterConfig && (
                      <p className="cz-note-security-explain">
                        {t(locale, 'notes.protectOwnWithMasterNote')}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="cz-note-security-explain">{t(locale, 'notes.lockedMasterOnlyHint')}</p>
                )}

                {target.note.locked && target.isUnlocked && (
                  <button
                    type="button"
                    className="cz-btn-ghost"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      await onRemoveNoteLock(target.note.id);
                      setBusy(false);
                      onClose();
                    }}
                  >
                    <IconUnlock size={14} />
                    <span>{t(locale, 'notes.removeLock')}</span>
                  </button>
                )}
              </>
            )}

            {error && (
              <p className="cz-field-error" role="alert">
                {error}
              </p>
            )}

            <div className="cz-modal-actions">
              <button type="button" className="cz-btn-ghost" onClick={onClose}>
                {t(locale, 'notes.cancel')}
              </button>
              <button type="submit" className="cz-btn-primary" disabled={busy}>
                {busy
                  ? t(locale, 'notes.encrypting')
                  : target.note.locked && !target.isUnlocked
                    ? t(locale, 'notes.unlock')
                    : t(locale, 'notes.lock')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
