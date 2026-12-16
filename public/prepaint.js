(() => {
  try {
    const raw = window.localStorage.getItem('czw_paint_v1');
    if (!raw) return;
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== 'object') return;
    const root = document.documentElement;
    if (snap.themeMode === 'dark' || snap.themeMode === 'light') {
      root.dataset.theme = snap.themeMode;
    } else if (snap.themeMode === 'auto') {
      const hour = new Date().getHours();
      root.dataset.theme = hour >= 18 || hour < 6 ? 'dark' : 'light';
    }
    if (typeof snap.blurPx === 'number') {
      root.style.setProperty('--cz-bg-blur', `${snap.blurPx}px`);
    }
    if (typeof snap.dimPercent === 'number') {
      root.style.setProperty('--cz-bg-dim', String(snap.dimPercent / 100));
    }
    if (typeof snap.presetBg === 'string' && snap.presetBg) {
      root.style.setProperty('--cz-prepaint-bg', snap.presetBg);
    }
  } catch {
    // Ignore corrupted prepaint snapshot so New Tab startup never fails
  }
})();
