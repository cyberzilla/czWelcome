import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../../src/App';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../src/core/storage';
import {
  changeMasterPasswordConfig,
  createMasterPasswordConfig,
  decryptNoteJson,
  encryptNoteJson,
  reencryptEnvelopeContent,
  rewrapNoteEnvelopeWithMaster,
} from '../../src/newtab/widgets/notesCrypto';
import {
  DEFAULT_NOTE_WIDTH,
  MIN_NOTE_HEIGHT,
  MIN_NOTE_WIDTH,
  STICKY_NOTES_STORAGE_KEY,
  clampNotePosition,
  createStickyNote,
  normalizeImageSrc,
  parseVideoSource,
  sanitizeNoteHtml,
} from '../../src/newtab/widgets/notesStore';

describe('Sticky Notes crypto, media parsing, drag positioning, and context menu', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('encrypts with per-note password while allowing Master Password to unlock any wrapped note', async () => {
    const master = await createMasterPasswordConfig('master-secret');
    const payload = JSON.stringify({
      body: 'Top secret math hints',
      checklist: [],
      media: [],
    });

    const { envelope, rawDekBytes } = await encryptNoteJson(payload, {
      notePassword: 'note-only-password',
      masterPublicKeySpki: master.config.publicKeySpki,
    });

    expect(envelope.encryptedContent.ciphertext).not.toContain('Top secret');

    const wrongRes = await decryptNoteJson(envelope, {
      password: 'wrong',
      masterConfig: master.config,
    });
    expect(wrongRes.ok).toBe(false);

    const viaNote = await decryptNoteJson(envelope, {
      password: 'note-only-password',
      masterConfig: master.config,
    });
    expect(viaNote.ok).toBe(true);
    if (viaNote.ok) {
      expect(viaNote.via).toBe('note');
      expect(viaNote.payloadJson).toBe(payload);
    }

    const viaMaster = await decryptNoteJson(envelope, {
      password: 'master-secret',
      masterConfig: master.config,
    });
    expect(viaMaster.ok).toBe(true);
    if (viaMaster.ok) {
      expect(viaMaster.via).toBe('master');
      expect(viaMaster.payloadJson).toBe(payload);
    }

    // Changing Master Password preserves decryption for previously wrapped notes
    const changed = await changeMasterPasswordConfig(master.config, 'master-secret', 'new-master-2026');
    expect(changed).not.toBeNull();
    if (changed) {
      const viaNewMaster = await decryptNoteJson(envelope, {
        password: 'new-master-2026',
        masterConfig: changed.config,
      });
      expect(viaNewMaster.ok).toBe(true);
      if (viaNewMaster.ok) expect(viaNewMaster.payloadJson).toBe(payload);
    }

    // Editing encrypted content keeps wrappers intact
    const updatedPayload = JSON.stringify({
      body: 'Edited secret content',
      checklist: [],
      media: [],
    });
    const reencrypted = await reencryptEnvelopeContent(envelope, updatedPayload, rawDekBytes);
    const decryptedUpdated = await decryptNoteJson(reencrypted, {
      password: 'master-secret',
      masterConfig: master.config,
    });
    expect(decryptedUpdated.ok).toBe(true);
    if (decryptedUpdated.ok) expect(decryptedUpdated.payloadJson).toBe(updatedPayload);

    // Older per-note-only note can be wrapped retroactively once unlocked
    const legacyOnly = await encryptNoteJson(payload, { notePassword: 'old-pw' });
    expect(legacyOnly.envelope.dekWrappedByMaster).toBeUndefined();
    const wrapped = await rewrapNoteEnvelopeWithMaster(
      legacyOnly.envelope,
      legacyOnly.rawDekBytes,
      master.config.publicKeySpki,
    );
    const unlockedWrapped = await decryptNoteJson(wrapped, {
      password: 'master-secret',
      masterConfig: master.config,
    });
    expect(unlockedWrapped.ok).toBe(true);
  });

  it('safely validates image/video URLs and clamps sticky note positions within viewport', () => {
    expect(parseVideoSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      kind: 'iframe',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      provider: 'youtube',
    });
    expect(parseVideoSource('https://youtu.be/dQw4w9WgXcQ')).toEqual({
      kind: 'iframe',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      provider: 'youtube',
    });
    expect(parseVideoSource('https://vimeo.com/12345678')).toEqual({
      kind: 'iframe',
      embedUrl: 'https://player.vimeo.com/video/12345678',
      provider: 'vimeo',
    });
    expect(parseVideoSource('https://cdn.example.com/clip.mp4')).toEqual({
      kind: 'video',
      src: 'https://cdn.example.com/clip.mp4',
    });
    expect(parseVideoSource('javascript:alert(1)')).toBeNull();
    expect(normalizeImageSrc('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(normalizeImageSrc('https://images.example.com/pic.png')).toBe('https://images.example.com/pic.png');

    expect(clampNotePosition(2500, 1200, 280, 1000, 700)).toEqual({ x: 712, y: 632 });
    expect(clampNotePosition(-40, -10, 280, 1000, 700)).toEqual({ x: 8, y: 8 });
  });

  it('supports pointer dragging on the header bar, inline checklists, inline images/videos interleaved with text, and XSS sanitization', async () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        widgets: { ...DEFAULT_SETTINGS.widgets, notesEnabled: true, pomodoroEnabled: true },
      }),
    );

    render(<App />);
    const main = await waitFor(() => screen.getByRole('main'));

    // Right-click opens custom override context menu exposing Notes actions
    fireEvent.contextMenu(main, { clientX: 120, clientY: 140 });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /notes list/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: /new note/i }));
    const noteCard = await screen.findByRole('article');
    expect(noteCard).toBeInTheDocument();
    expect(DEFAULT_NOTE_WIDTH).toBe(320);
    expect(MIN_NOTE_WIDTH).toBe(264);
    expect(MIN_NOTE_HEIGHT).toBe(276);
    expect((noteCard as HTMLElement).style.width).toContain('320px');
    expect(noteCard.querySelector('.cz-sticky-tape')).toBeInTheDocument();

    // Collapse/expand control sits directly in the note title bar
    const collapseBtn = screen.getByRole('button', { name: /collapse note/i });
    expect(noteCard.querySelector('.cz-sticky-header')?.contains(collapseBtn)).toBe(true);
    fireEvent.click(collapseBtn);
    expect(noteCard.classList.contains('is-collapsed')).toBe(true);
    const expandBtn = screen.getByRole('button', { name: /expand note/i });
    fireEvent.click(expandBtn);
    expect(noteCard.classList.contains('is-collapsed')).toBe(false);

    // Hide-from-tab button uses an eye-off icon instead of X
    const hideBtn = screen.getByRole('button', { name: /hide from tab/i });
    expect(hideBtn.querySelector('line[x1="3"][y1="3"]')).toBeInTheDocument();

    // Pointer-drag by grabbing the middle drag zone of the header bar
    const dragHandle = screen.getByRole('button', { name: /drag note/i });
    fireEvent.pointerDown(dragHandle, { button: 0, pointerId: 1, clientX: 120, clientY: 140 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 240, clientY: 220 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 240, clientY: 220 });

    // Keyboard drag also works
    fireEvent.keyDown(dragHandle, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(dragHandle, { key: 'ArrowDown' });

    // Update rich WYSIWYG editor, insert inline checklist & inline image/video inside the same note flow
    const editor = screen.getByRole('textbox', { name: /write your note here/i });
    editor.innerHTML = '<p><b>Study</b> kubelka-munk mixing</p><script>alert(1)</script>';
    fireEvent.input(editor);

    // Insert inline checklist item directly inside editor and toggle it
    fireEvent.click(screen.getByRole('button', { name: /^task$/i }));
    const checkText = editor.querySelector('.cz-inline-check-text') as HTMLElement;
    expect(checkText).toBeTruthy();
    checkText.textContent = 'Buy titanium white';
    fireEvent.input(editor);
    const checkbox = editor.querySelector('input.cz-inline-checkbox') as HTMLInputElement;
    fireEvent.click(checkbox);

    // Attach image URL and YouTube video URL via internal dialogs inside the note
    fireEvent.click(screen.getByRole('button', { name: /^image$/i }));
    const imgDialog = screen.getByRole('dialog', { name: /insert image/i });
    expect(noteCard.contains(imgDialog)).toBe(true);
    fireEvent.change(screen.getByLabelText(/image url/i), {
      target: { value: 'https://example.com/art.jpg' },
    });
    fireEvent.click(imgDialog.querySelector('button[type="submit"]')!);

    fireEvent.click(screen.getByRole('button', { name: /^video$/i }));
    const vidDialog = screen.getByRole('dialog', { name: /insert video/i });
    expect(noteCard.contains(vidDialog)).toBe(true);
    fireEvent.change(screen.getByLabelText(/video url/i), {
      target: { value: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    fireEvent.click(vidDialog.querySelector('button[type="submit"]')!);

    // Verify inline figures & trailing paragraph exist inside the unified editor
    expect(editor.querySelectorAll('figure.cz-inline-media')).toHaveLength(2);
    expect(editor.querySelectorAll('.cz-inline-check')).toHaveLength(1);

    // Typing after the media blocks stays inside the same rich document
    const paragraphs = editor.querySelectorAll('p');
    const trailingP = paragraphs[paragraphs.length - 1];
    expect(trailingP).toBeTruthy();
    trailingP.textContent = 'Paragraph below media';
    fireEvent.input(editor);

    // Verify XSS sanitization drops dangerous tags and unsafe media URLs
    expect(
      sanitizeNoteHtml(
        '<b>Ok</b><script>bad()</script><iframe src="https://evil.test"></iframe><figure data-cz-media="image" data-src="javascript:evil()"></figure><a href="javascript:evil()">x</a>',
      ),
    ).toBe('<b>Ok</b><a>x</a>');

    // Switch color to Transparent & adjust opacity via ··· menu
    fireEvent.click(screen.getByRole('button', { name: /note menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /^transparent$/i }));
    const opacitySlider = screen.getByRole('slider', { name: /background opacity/i });
    fireEvent.change(opacitySlider, { target: { value: '40' } });

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '{}');
      expect(saved.notes).toHaveLength(1);
      expect(saved.notes[0].color).toBe('transparent');
      expect(saved.notes[0].opacity).toBe(40);
      // 120 + (240-120) + 48 = 288, 140 + (220-140) + 16 = 236
      expect(saved.notes[0].x).toBe(288);
      expect(saved.notes[0].y).toBe(236);
      expect(saved.notes[0].content.body).toContain('Study kubelka-munk mixing');
      expect(saved.notes[0].content.body).toContain('[x] Buy titanium white');
      expect(saved.notes[0].content.body).toContain('Paragraph below media');
      expect(saved.notes[0].content.bodyHtml).toContain('data-cz-media="image"');
      expect(saved.notes[0].content.bodyHtml).toContain('data-cz-media="video"');
      expect(saved.notes[0].content.bodyHtml).toContain('data-checked="true"');
    });

    // Save selected text to new note via right-click menu
    window.getSelection = () =>
      ({ toString: () => 'Clipped from webpage' } as unknown as Selection);
    fireEvent.contextMenu(main, { clientX: 200, clientY: 200 });
    expect(screen.getByRole('menuitem', { name: /save to notes/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /save to new note/i }));

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '{}');
      expect(saved.notes).toHaveLength(2);
    });
    expect(createStickyNote().pinned).toBe(true);

    // Deleting from Notes List drawer opens a confirmation dialog first
    fireEvent.click(screen.getByRole('button', { name: /notes list/i }));
    const drawer = screen.getByRole('dialog', { name: /notes list/i });
    const deleteBtns = drawer.querySelectorAll('button[aria-label="Delete note"]');
    fireEvent.click(deleteBtns[0]);
    const confirmDialog = screen.getByRole('alertdialog', { name: /delete this note/i });
    expect(drawer.contains(confirmDialog)).toBe(true);
    fireEvent.click(confirmDialog.querySelector('.cz-sticky-danger-btn')!);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '{}');
      expect(saved.notes).toHaveLength(1);
    });
  });

  it('locks a note with a password, hides plaintext from localStorage, and unlocks it with the password', async () => {
    const seedNote = createStickyNote({
      id: 'sn-sec-1',
      title: 'Private Diary',
      content: { body: 'Secret entry 42', checklist: [], media: [] },
    });
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        widgets: { ...DEFAULT_SETTINGS.widgets, notesEnabled: true },
      }),
    );
    window.localStorage.setItem(
      STICKY_NOTES_STORAGE_KEY,
      JSON.stringify({ version: 2, notes: [seedNote] }),
    );

    render(<App />);
    await screen.findByText('Private Diary');

    // Configure Master Password first via Notes List header icon -> Master Password
    fireEvent.click(screen.getByRole('button', { name: /notes list/i }));
    const masterBtn = screen.getByRole('button', { name: /master password/i });
    expect(masterBtn.closest('header.cz-notes-drawer-header')).toBeInTheDocument();
    fireEvent.click(masterBtn);
    const masterDialog = screen.getByRole('dialog', { name: /master password/i });
    const masterPwInputs = masterDialog.querySelectorAll('input[type="password"]');
    fireEvent.change(masterPwInputs[0], { target: { value: 'master999' } });
    fireEvent.change(masterPwInputs[1], { target: { value: 'master999' } });
    fireEvent.click(masterDialog.querySelector('button[type="submit"]')!);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /master password/i })).not.toBeInTheDocument();
    });
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: /note menu/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /lock note/i }));
    const dialog = screen.getByRole('dialog', { name: /lock note/i });
    const pwInputs = dialog.querySelectorAll('input[type="password"]');
    fireEvent.change(pwInputs[0], { target: { value: 'diary123' } });
    fireEvent.change(pwInputs[1], { target: { value: 'diary123' } });
    fireEvent.click(dialog.querySelector('button[type="submit"]')!);

    await waitFor(() => {
      const raw = window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '';
      expect(raw).not.toContain('Secret entry 42');
      expect(screen.getByText(/protected locally\./i)).toBeInTheDocument();
      expect(screen.queryByText(/aes-gcm/i)).not.toBeInTheDocument();
    });

    // Wrong password shows alert
    const unlockPw = screen.getByLabelText(/^password$/i);
    fireEvent.change(unlockPw, { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock note$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect password/i);

    // Master Password unlocks the per-note-locked note
    fireEvent.change(unlockPw, { target: { value: 'master999' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock note$/i }));
    expect(await screen.findByText('Secret entry 42')).toBeInTheDocument();

    // Lock again via ··· menu and verify per-note password also unlocks it
    fireEvent.click(screen.getByRole('button', { name: /note menu/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /lock note/i }));
    const unlockPwAgain = await screen.findByLabelText(/^password$/i);
    fireEvent.change(unlockPwAgain, { target: { value: 'diary123' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock note$/i }));
    expect(await screen.findByText('Secret entry 42')).toBeInTheDocument();
  });

  it('uses proportional symmetric sizing when locked, renders collapsed notes as hover-titled bubbles, and routes clicks to password dialog or normal view', async () => {
    const encryptedPayload = await encryptNoteJson(
      JSON.stringify({ body: 'Hidden roadmap details', checklist: [], media: [] }),
      { notePassword: 'pass-77' },
    );

    const lockedBigNote = createStickyNote({
      id: 'sn-locked-big',
      title: 'Wikipedia Secrets',
      width: 520,
      height: 580,
      x: 100,
      y: 90,
      locked: true,
      collapsed: true,
      encrypted: encryptedPayload.envelope,
    });

    const plainCollapsedNote = createStickyNote({
      id: 'sn-plain-bubble',
      title: 'Quick Grocery',
      width: 440,
      height: 460,
      x: 240,
      y: 120,
      locked: false,
      collapsed: true,
      content: { body: 'Buy dates and milk', checklist: [], media: [] },
    });

    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        widgets: { ...DEFAULT_SETTINGS.widgets, notesEnabled: true },
      }),
    );
    window.localStorage.setItem(
      STICKY_NOTES_STORAGE_KEY,
      JSON.stringify({ version: 2, notes: [lockedBigNote, plainCollapsedNote] }),
    );

    render(<App />);

    const lockedCard = await screen.findByTestId('sticky-note-sn-locked-big');
    const plainCard = await screen.findByTestId('sticky-note-sn-plain-bubble');

    // Both start collapsed as 48px circular bubbles with tooltip titles
    expect(lockedCard.classList.contains('is-collapsed')).toBe(true);
    expect(lockedCard.style.width).toBe('48px');
    expect(lockedCard.style.height).toBe('48px');
    expect(lockedCard.querySelector('.cz-sticky-bubble-tooltip')?.textContent).toContain('Wikipedia Secrets');
    expect(lockedCard.querySelector('.cz-sticky-header')).toBeNull();

    expect(plainCard.classList.contains('is-collapsed')).toBe(true);
    expect(plainCard.style.width).toBe('48px');
    expect(plainCard.querySelector('.cz-sticky-bubble-tooltip')?.textContent).toContain('Quick Grocery');

    // Clicking the unencrypted bubble opens normal note with its saved dimensions
    const plainBubble = plainCard.querySelector('button.cz-sticky-bubble') as HTMLButtonElement;
    fireEvent.click(plainBubble);
    await waitFor(() => {
      expect(plainCard.classList.contains('is-collapsed')).toBe(false);
    });
    expect(plainCard.style.width).toContain('440px');
    expect(plainCard.style.height).toBe('460px');
    expect(screen.getByText('Buy dates and milk')).toBeInTheDocument();

    // Dragging a collapsed bubble >= 5px moves position without expanding it
    const lockedBubble = lockedCard.querySelector('button.cz-sticky-bubble') as HTMLButtonElement;
    fireEvent.pointerDown(lockedBubble, { button: 0, pointerId: 9, clientX: 100, clientY: 90 });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 180, clientY: 160 });
    fireEvent.pointerUp(window, { pointerId: 9, clientX: 180, clientY: 160 });
    fireEvent.click(lockedBubble);
    expect(lockedCard.classList.contains('is-collapsed')).toBe(true);

    // Wait a tick for drag suppression flag to clear, then click bubble -> opens proportional password dialog
    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '{}');
      const savedLocked = saved.notes.find((n: { id: string }) => n.id === 'sn-locked-big');
      expect(savedLocked.x).toBe(180);
      expect(savedLocked.y).toBe(160);
    });

    fireEvent.click(lockedBubble);
    await waitFor(() => {
      expect(lockedCard.classList.contains('is-collapsed')).toBe(false);
      expect(lockedCard.classList.contains('is-locked')).toBe(true);
    });

    // Locked card uses compact proportional width (312px) and auto height instead of 520x580
    expect(lockedCard.style.width).toContain('312px');
    expect(lockedCard.style.height).toBe('');
    expect(lockedCard.querySelector('.cz-sticky-lock-hint')?.textContent).not.toMatch(/aes-gcm/i);

    // Unlocking immediately restores saved 520x580 note dimensions and plaintext content
    const pwInput = lockedCard.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(pwInput, { target: { value: 'pass-77' } });
    fireEvent.click(lockedCard.querySelector('button[type="submit"]')!);

    await waitFor(() => {
      expect(lockedCard.classList.contains('is-locked')).toBe(false);
    });
    expect(lockedCard.style.width).toContain('520px');
    expect(lockedCard.style.height).toBe('580px');
    expect(screen.getByText('Hidden roadmap details')).toBeInTheDocument();
  });

  it('keeps New Tab canvas free of unpinned website notes and updates drag position smoothly without per-pixel storage churn', async () => {
    const webNote = createStickyNote({
      id: 'sn-web-unpinned',
      title: 'Docs Note',
      pinned: false,
      sites: ['developer.mozilla.org'],
      content: { body: 'Stay on MDN', checklist: [], media: [] },
    });
    const pinnedHome = createStickyNote({
      id: 'sn-home-fast',
      title: 'Home Fast Drag',
      pinned: true,
      x: 100,
      y: 100,
      content: { body: 'Smooth drag', checklist: [], media: [] },
    });

    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        locale: 'en',
        widgets: { ...DEFAULT_SETTINGS.widgets, notesEnabled: true },
      }),
    );
    window.localStorage.setItem(
      STICKY_NOTES_STORAGE_KEY,
      JSON.stringify({ version: 2, notes: [webNote, pinnedHome] }),
    );

    render(<App />);

    const homeCard = await screen.findByTestId('sticky-note-sn-home-fast');
    expect(homeCard).toBeInTheDocument();
    expect(screen.queryByTestId('sticky-note-sn-web-unpinned')).toBeNull();

    // Pointer move updates GPU transform directly without committing every pixel, committing cleanly on pointerup
    const dragHandle = homeCard.querySelector('[data-drag-handle="sn-home-fast"]')!;
    fireEvent.pointerDown(dragHandle, { button: 0, pointerId: 3, clientX: 100, clientY: 100 });
    expect(document.documentElement.classList.contains('cz-note-dragging')).toBe(true);
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 150, clientY: 140 });
    expect(homeCard.style.transform).toMatch(/translate3d\(150px, 140px, 0(?:px)?\)/);
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 210, clientY: 195 });
    expect(homeCard.style.transform).toMatch(/translate3d\(210px, 195px, 0(?:px)?\)/);
    const midSaved = JSON.parse(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '{}');
    expect(midSaved.notes.find((n: { id: string }) => n.id === 'sn-home-fast').x).toBe(100);

    fireEvent.pointerUp(window, { pointerId: 3, clientX: 210, clientY: 195 });
    expect(document.documentElement.classList.contains('cz-note-dragging')).toBe(false);
    await waitFor(() => {
      const doneSaved = JSON.parse(window.localStorage.getItem(STICKY_NOTES_STORAGE_KEY) || '{}');
      const moved = doneSaved.notes.find((n: { id: string }) => n.id === 'sn-home-fast');
      expect(moved.x).toBe(210);
      expect(moved.y).toBe(195);
    });
  });
});
