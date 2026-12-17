(() => {
  try {
    const raw = window.localStorage.getItem('czw_paint_v1');
    if (!raw) return;
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== 'object') return;
    const root = document.documentElement;
    if (snap.locale === 'ar' || snap.locale === 'id' || snap.locale === 'en') {
      root.lang = snap.locale;
      root.dir = snap.locale === 'ar' ? 'rtl' : 'ltr';
    }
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
    if (typeof snap.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(snap.accentColor)) {
      root.style.setProperty('--cz-accent', snap.accentColor);
    }
    if (typeof snap.tabTitle === 'string' && snap.tabTitle.trim()) {
      document.title = snap.tabTitle.trim().slice(0, 80);
    }
    if (typeof snap.faviconHref === 'string' && snap.faviconHref) {
      let icon = document.querySelector("link[rel='icon']");
      if (!icon && document.head) {
        icon = document.createElement('link');
        icon.setAttribute('rel', 'icon');
        document.head.appendChild(icon);
      }
      if (icon) icon.setAttribute('href', snap.faviconHref);
    }
  } catch {
    // Ignore corrupted prepaint snapshot so New Tab startup never fails
  }
})();
