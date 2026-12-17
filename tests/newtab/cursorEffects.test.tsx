import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_SETTINGS,
  isValidCursorSettings,
  isValidSettings,
  normalizeCursorSettings,
} from '../../src/core/storage';
import { DEFAULT_QUICK_LINKS } from '../../src/newtab/quickLinks';
import { SettingsDrawer } from '../../src/newtab/settings/SettingsDrawer';
import { WebNotesOverlay } from '../../src/content/WebNotesOverlay';
import { CursorEffectsLayer } from '../../src/newtab/effects/CursorEffectsLayer';
import {
  CURSOR_STYLE_OPTIONS,
  CURSOR_SVG_PRESETS,
  buildCursorSvgAsset,
  buildCustomCursorCssText,
  buildTaperedRibbonGeometry,
  resolveCursorColor,
} from '../../src/newtab/effects/cursorStyles';

describe('Cursor Effects Engine, Settings Controls, SVG Pointers, and Website Toggle', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.getElementById('czw-custom-cursor-css')?.remove();
  });

  it('validates and normalizes CursorSettings safely with full backwards compatibility', () => {
    expect(isValidCursorSettings(DEFAULT_CURSOR_SETTINGS)).toBe(true);
    expect(isValidSettings(DEFAULT_SETTINGS)).toBe(true);

    // Existing v2 settings without `cursor` field remain valid
    const legacyV2 = { ...DEFAULT_SETTINGS };
    delete (legacyV2 as { cursor?: unknown }).cursor;
    expect(isValidSettings(legacyV2)).toBe(true);

    const normalized = normalizeCursorSettings({
      style: 'invalid-style',
      colorMode: 'custom',
      customColor: 'not-hex',
      size: 999,
      intensity: 5,
      clickRipple: 'bad',
      applyOnWebsites: true,
    });
    expect(normalized.style).toBe('default');
    expect(normalized.customColor).toBe(DEFAULT_CURSOR_SETTINGS.customColor);
    expect(normalized.size).toBe(DEFAULT_CURSOR_SETTINGS.size);
    expect(normalized.intensity).toBe(DEFAULT_CURSOR_SETTINGS.intensity);
    expect(normalized.applyOnWebsites).toBe(true);
  });

  it('builds safe custom SVG data URLs within Chromium size limits for every preset', () => {
    for (const preset of CURSOR_SVG_PRESETS) {
      const asset = buildCursorSvgAsset(preset, '#38bdf8', 150, 'dark');
      expect(asset.sizePx).toBeGreaterThanOrEqual(20);
      expect(asset.sizePx).toBeLessThanOrEqual(44);
      expect(asset.dataUrl).toMatch(/^data:image\/svg\+xml,/);
      expect(decodeURIComponent(asset.dataUrl)).toContain('#38bdf8');
      const css = buildCustomCursorCssText(asset);
      expect(css).toContain('cursor: url(');
      expect(css).toContain('cursor: text !important;');
    }

    expect(
      resolveCursorColor(
        { ...DEFAULT_CURSOR_SETTINGS, colorMode: 'custom', customColor: '#10b981' },
        '#f59e0b',
      ),
    ).toBe('#10b981');
    expect(resolveCursorColor(DEFAULT_CURSOR_SETTINGS, '#f59e0b')).toBe('#f59e0b');
  });

  it('renders canvas effects cleanly across New Tab & Web scopes and cleans up SVG stylesheet', () => {
    const { container, rerender, unmount } = render(
      <CursorEffectsLayer
        cursor={DEFAULT_CURSOR_SETTINGS}
        accentColor="#f59e0b"
        effectiveTheme="dark"
        scope="newtab"
      />,
    );
    expect(container.querySelector('.cz-cursor-canvas')).toBeNull();

    for (const styleId of CURSOR_STYLE_OPTIONS.filter((s) => s !== 'default' && s !== 'svg-pointer')) {
      rerender(
        <CursorEffectsLayer
          cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: styleId }}
          accentColor="#f59e0b"
          effectiveTheme="dark"
          scope="newtab"
        />,
      );
      const canvas = container.querySelector('canvas.cz-cursor-canvas');
      expect(canvas).toBeInTheDocument();
      expect(canvas).toHaveAttribute('data-cursor-style', styleId);
      expect(canvas).toHaveStyle({ pointerEvents: 'none' });
    }

    // Website scope stays off unless applyOnWebsites is enabled
    rerender(
      <CursorEffectsLayer
        cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'spring-ring', applyOnWebsites: false }}
        accentColor="#f59e0b"
        effectiveTheme="dark"
        scope="web"
      />,
    );
    expect(container.querySelector('.cz-cursor-canvas')).toBeNull();

    // Enabling applyOnWebsites activates cursor layer in web overlay
    rerender(
      <CursorEffectsLayer
        cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'stardust', applyOnWebsites: true }}
        accentColor="#38bdf8"
        effectiveTheme="dark"
        scope="web"
      />,
    );
    expect(container.querySelector('canvas.cz-cursor-canvas')).toHaveAttribute(
      'data-cursor-scope',
      'web',
    );

    // SVG pointer injects CSS and removes it cleanly when switched off or unmounted
    rerender(
      <CursorEffectsLayer
        cursor={{
          ...DEFAULT_CURSOR_SETTINGS,
          style: 'svg-pointer',
          svgPreset: 'neo-reticle',
          clickRipple: false,
          applyOnWebsites: true,
        }}
        accentColor="#10b981"
        effectiveTheme="dark"
        scope="web"
        includeShadowStyle={true}
      />,
    );
    expect(container.querySelector('canvas.cz-cursor-canvas')).toBeNull();
    expect(container.querySelector('style[data-czw-cursor-shadow="true"]')?.textContent).toContain(
      'data:image/svg+xml',
    );
    const adoptedAfterMount = (document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] })
      .adoptedStyleSheets;
    const styleElAfterMount = document.getElementById('czw-custom-cursor-css');
    if (styleElAfterMount) {
      expect(styleElAfterMount.textContent).toContain('data:image/svg+xml');
    } else {
      expect(adoptedAfterMount?.length ?? 0).toBeGreaterThan(0);
    }

    unmount();
    expect(document.getElementById('czw-custom-cursor-css')).toBeNull();
    if (!styleElAfterMount && Array.isArray(adoptedAfterMount)) {
      const adoptedAfterUnmount = (document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] })
        .adoptedStyleSheets;
      expect(adoptedAfterUnmount?.length ?? 0).toBe(0);
    }
  });

  it('exposes all cursor styles and the apply-on-websites toggle in SettingsDrawer', () => {
    const onUpdateSettings = vi.fn();
    const { rerender } = render(
      <SettingsDrawer
        open
        settings={{ ...DEFAULT_SETTINGS, locale: 'en' }}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const styleSelect = screen.getByLabelText(/^cursor effect$/i) as HTMLSelectElement;
    expect(Array.from(styleSelect.options).map((o) => o.value)).toEqual(
      Array.from(CURSOR_STYLE_OPTIONS),
    );

    fireEvent.change(styleSelect, { target: { value: 'silk-ribbon' } });
    const afterStyle = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(afterStyle.cursor.style).toBe('silk-ribbon');

    rerender(
      <SettingsDrawer
        open
        settings={afterStyle}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const webToggle = screen.getByRole('checkbox', {
      name: /apply cursor effects on all websites/i,
    });
    fireEvent.click(webToggle);
    const afterWeb = onUpdateSettings.mock.calls.at(-1)?.[0];
    expect(afterWeb.cursor.applyOnWebsites).toBe(true);

    // Switching to Custom SVG Pointer reveals preset selector & preview
    fireEvent.change(screen.getByLabelText(/^cursor effect$/i), {
      target: { value: 'svg-pointer' },
    });
    const afterSvg = onUpdateSettings.mock.calls.at(-1)?.[0];
    rerender(
      <SettingsDrawer
        open
        settings={afterSvg}
        links={DEFAULT_QUICK_LINKS}
        onUpdateSettings={onUpdateSettings}
        onImportBackup={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/pointer shape/i)).toBeInTheDocument();
  });

  it('activates WebNotesOverlay cursor layer only when applyOnWebsites is enabled', () => {
    const disabled = render(
      <WebNotesOverlay
        pageUrl="https://example.com/"
        initialNotesState={{ version: 2, notes: [] }}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          cursor: { ...DEFAULT_CURSOR_SETTINGS, style: 'aura-glow', applyOnWebsites: false },
        }}
      />,
    );
    expect(disabled.container.querySelector('.cz-cursor-canvas')).toBeNull();

    const enabled = render(
      <WebNotesOverlay
        pageUrl="https://example.com/"
        initialNotesState={{ version: 2, notes: [] }}
        initialSettings={{
          ...DEFAULT_SETTINGS,
          cursor: { ...DEFAULT_CURSOR_SETTINGS, style: 'aura-glow', applyOnWebsites: true },
        }}
      />,
    );
    expect(enabled.container.querySelector('canvas.cz-cursor-canvas')).toHaveAttribute(
      'data-cursor-style',
      'aura-glow',
    );
  });

  it('draws spring-ring, aura-glow, silk-ribbon, stardust, and ripple frames cleanly on pointer events', () => {
    const geom = buildTaperedRibbonGeometry(
      [
        { x: 100, y: 100 },
        { x: 75, y: 105 },
        { x: 45, y: 120 },
        { x: 20, y: 150 },
      ],
      8,
    );
    expect(geom).not.toBeNull();
    expect(geom!.left.length).toBeGreaterThan(6);
    expect(geom!.right.length).toBe(geom!.left.length);
    const tailGap = Math.hypot(
      geom!.left[geom!.left.length - 1].x - geom!.right[geom!.right.length - 1].x,
      geom!.left[geom!.left.length - 1].y - geom!.right[geom!.right.length - 1].y,
    );
    expect(tailGap).toBeLessThan(0.5);

    const ctxStub = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      createRadialGradient: vi.fn(() => ({
        addColorStop: vi.fn(),
      })),
      createLinearGradient: vi.fn(() => ({
        addColorStop: vi.fn(),
      })),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
    };
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;

    const rafQueue: FrameRequestCallback[] = [];
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ctxStub,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    window.cancelAnimationFrame = vi.fn(() => {
      rafQueue.length = 0;
    });

    try {
      const { rerender } = render(
        <CursorEffectsLayer
          cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: 'spring-ring' }}
          accentColor="#f59e0b"
          effectiveTheme="dark"
          scope="newtab"
        />,
      );

      for (const styleId of ['spring-ring', 'aura-glow', 'silk-ribbon', 'stardust', 'ripple'] as const) {
        rerender(
          <CursorEffectsLayer
            cursor={{ ...DEFAULT_CURSOR_SETTINGS, style: styleId }}
            accentColor="#f59e0b"
            effectiveTheme="dark"
            scope="newtab"
          />,
        );
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 40, clientY: 50 }));
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 120, clientY: 130 }));
        window.dispatchEvent(new MouseEvent('pointerdown', { clientX: 120, clientY: 130 }));
        const nextFrame = rafQueue.shift();
        if (nextFrame) nextFrame(performance.now() + 16);
      }

      expect(ctxStub.clearRect).toHaveBeenCalled();
      expect(ctxStub.arc).toHaveBeenCalled();
      expect(ctxStub.stroke).toHaveBeenCalled();
      expect(ctxStub.createRadialGradient).toHaveBeenCalled();
      expect(ctxStub.createLinearGradient).toHaveBeenCalled();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });
});
