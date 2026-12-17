import { useEffect, useMemo, useRef } from 'react';
import { DEFAULT_CURSOR_SETTINGS, normalizeCursorSettings } from '../../core/storage';
import type { CursorSettings } from '../../core/types';
import {
  applyCustomCursorStylesheet,
  buildCursorSvgAsset,
  buildCustomCursorCssText,
  buildTaperedRibbonGeometry,
  clampNumber,
  hexToRgb,
  resolveCursorColor,
} from './cursorStyles';

interface CursorEffectsLayerProps {
  cursor?: CursorSettings;
  accentColor: string;
  effectiveTheme: 'light' | 'dark';
  scope: 'newtab' | 'web';
  paused?: boolean;
  includeShadowStyle?: boolean;
}

interface RibbonNode {
  x: number;
  y: number;
}

interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  hueShift: number;
  star: boolean;
}

interface RippleWave {
  x: number;
  y: number;
  startTime: number;
  duration: number;
  maxRadius: number;
}

function isReducedMotionPreferred(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function isCoarseTouchPrimary(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(pointer: fine)').matches
  );
}

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'a, button, [role="button"], select, summary, input, textarea, .cz-quick-link, .cz-sticky-note-dragbar, .cz-sticky-bubble',
    ),
  );
}

function mixWithWhite(rgb: [number, number, number], amount: number): [number, number, number] {
  return [
    Math.round(rgb[0] + (255 - rgb[0]) * amount),
    Math.round(rgb[1] + (255 - rgb[1]) * amount),
    Math.round(rgb[2] + (255 - rgb[2]) * amount),
  ];
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerRadius: number,
) {
  const inner = outerRadius * 0.36;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerRadius : inner;
    const angle = (i * Math.PI) / 4;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export function CursorEffectsLayer({
  cursor,
  accentColor,
  effectiveTheme,
  scope,
  paused = false,
  includeShadowStyle = false,
}: CursorEffectsLayerProps) {
  const cfg = useMemo(() => cursor ?? DEFAULT_CURSOR_SETTINGS, [cursor]);
  const normalized = useMemo(() => normalizeCursorSettings(cfg), [cfg]);
  const activeColorHex = useMemo(
    () => resolveCursorColor(normalized, accentColor),
    [normalized, accentColor],
  );
  const enabledByScope =
    normalized.style !== 'default' && (scope === 'newtab' || normalized.applyOnWebsites);
  const needsCanvasLoop = normalized.style !== 'svg-pointer' || normalized.clickRipple;
  const svgCursorCss = useMemo(() => {
    if (!enabledByScope || paused || normalized.style !== 'svg-pointer') return '';
    const asset = buildCursorSvgAsset(
      normalized.svgPreset,
      activeColorHex,
      normalized.size,
      effectiveTheme,
    );
    return buildCustomCursorCssText(asset);
  }, [
    enabledByScope,
    paused,
    normalized.style,
    normalized.svgPreset,
    normalized.size,
    activeColorHex,
    effectiveTheme,
  ]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cfgRef = useRef(normalized);
  cfgRef.current = normalized;
  const colorRgbRef = useRef<[number, number, number]>(hexToRgb(activeColorHex));
  colorRgbRef.current = hexToRgb(activeColorHex);
  const themeRef = useRef(effectiveTheme);
  themeRef.current = effectiveTheme;

  // Apply and clean up SVG custom cursor stylesheet cleanly
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!svgCursorCss || isCoarseTouchPrimary()) {
      applyCustomCursorStylesheet('', document);
      return;
    }

    applyCustomCursorStylesheet(svgCursorCss, document);
    return () => {
      applyCustomCursorStylesheet('', document);
    };
  }, [svgCursorCss]);

  // Run lightweight adaptive RAF canvas loop for kinetic & particle cursor styles
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (
      !enabledByScope ||
      paused ||
      !needsCanvasLoop ||
      isReducedMotionPreferred() ||
      isCoarseTouchPrimary()
    ) {
      return;
    }

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    let pointerX = -999;
    let pointerY = -999;
    let dotX = -999;
    let dotY = -999;
    let springX = -999;
    let springY = -999;
    let springVx = 0;
    let springVy = 0;
    let ringScale = 1;
    let pointerInside = false;
    let pointerDown = false;
    let hoveringInteractive = false;
    let lastEmitX = -999;
    let lastEmitY = -999;
    let rafId: number | null = null;
    let lastFrameTime = performance.now();

    const RIBBON_COUNT = 22;
    const ribbonNodes: RibbonNode[] = [];
    const particles: SparkleParticle[] = [];
    const ripples: RippleWave[] = [];

    const ensureRibbonInitialized = (x: number, y: number) => {
      if (ribbonNodes.length === RIBBON_COUNT) return;
      ribbonNodes.length = 0;
      for (let i = 0; i < RIBBON_COUNT; i++) {
        ribbonNodes.push({ x, y });
      }
    };

    const clearCanvas = () => {
      ctx?.clearRect(0, 0, width, height);
    };

    const spawnParticles = (x: number, y: number, count: number, burstSpeed = 1) => {
      const sizeScale = clampNumber(cfgRef.current.size / 100, 0.6, 2);
      for (let i = 0; i < count; i++) {
        if (particles.length >= 120) particles.shift();
        const angle = Math.random() * Math.PI * 2;
        const speed = (18 + Math.random() * 54) * burstSpeed;
        particles.push({
          x: x + (Math.random() - 0.5) * 6,
          y: y + (Math.random() - 0.5) * 6,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 12,
          size: (2.2 + Math.random() * 3.8) * sizeScale,
          life: 0,
          maxLife: 420 + Math.random() * 380,
          hueShift: Math.random(),
          star: Math.random() > 0.42,
        });
      }
    };

    const scheduleFrame = () => {
      if (rafId !== null) return;
      lastFrameTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const tick = (now: number) => {
      rafId = null;
      if (document.hidden || document.documentElement.classList.contains('cz-note-dragging')) {
        clearCanvas();
        return;
      }

      const dtMs = Math.min(48, Math.max(4, now - lastFrameTime));
      const dt = dtMs / 16.667;
      lastFrameTime = now;

      const cur = cfgRef.current;
      const scale = clampNumber(cur.size / 100, 0.6, 2);
      const alphaFactor = clampNumber(cur.intensity / 100, 0.2, 1);
      const rgb = colorRgbRef.current;
      const hiRgb = mixWithWhite(rgb, themeRef.current === 'light' ? 0.15 : 0.68);

      clearCanvas();
      if (!ctx) return;

      let keepRunning = false;

      if (pointerInside && cur.style === 'spring-ring') {
        const dotEase = 1 - Math.pow(0.45, dt);
        dotX += (pointerX - dotX) * dotEase;
        dotY += (pointerY - dotY) * dotEase;

        const stiffness = 0.2;
        const damping = Math.pow(0.7, dt);
        springVx = (springVx + (pointerX - springX) * stiffness * dt) * damping;
        springVy = (springVy + (pointerY - springY) * stiffness * dt) * damping;
        springX += springVx;
        springY += springVy;

        const targetScale = pointerDown ? 0.8 : hoveringInteractive ? 1.45 : 1;
        ringScale += (targetScale - ringScale) * (1 - Math.pow(0.74, dt));

        const baseRadius = 17 * scale * ringScale;
        const ringAlpha = (hoveringInteractive ? 0.88 : 0.66) * alphaFactor;
        const fillAlpha = (hoveringInteractive ? 0.16 : 0.08) * alphaFactor;

        ctx.save();
        ctx.beginPath();
        ctx.arc(springX, springY, baseRadius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${fillAlpha.toFixed(3)})`;
        ctx.fill();
        ctx.lineWidth = hoveringInteractive ? 2 : 1.5;
        ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${ringAlpha.toFixed(3)})`;
        ctx.stroke();

        // Crisp inner pointer core
        ctx.beginPath();
        ctx.arc(dotX, dotY, 3.2 * scale, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${hiRgb[0]}, ${hiRgb[1]}, ${hiRgb[2]}, ${(0.95 * alphaFactor).toFixed(3)})`;
        ctx.fill();
        ctx.restore();

        if (
          Math.abs(pointerX - springX) > 0.15 ||
          Math.abs(pointerY - springY) > 0.15 ||
          Math.abs(springVx) > 0.08 ||
          Math.abs(springVy) > 0.08 ||
          Math.abs(targetScale - ringScale) > 0.01
        ) {
          keepRunning = true;
        }
      } else if (pointerInside && cur.style === 'aura-glow') {
        const ease = 1 - Math.pow(0.84, dt);
        springX += (pointerX - springX) * ease;
        springY += (pointerY - springY) * ease;

        const moveDist = Math.hypot(pointerX - springX, pointerY - springY);
        const radius = (115 + Math.min(48, moveDist * 0.45)) * scale;
        const grad = ctx.createRadialGradient(springX, springY, 0, springX, springY, radius);
        const innerA = (0.34 * alphaFactor).toFixed(3);
        const midA = (0.14 * alphaFactor).toFixed(3);
        grad.addColorStop(0, `rgba(${hiRgb[0]}, ${hiRgb[1]}, ${hiRgb[2]}, ${innerA})`);
        grad.addColorStop(0.45, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${midA})`);
        grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(springX, springY, radius, 0, Math.PI * 2);
        ctx.fill();

        if (Math.abs(pointerX - springX) > 0.25 || Math.abs(pointerY - springY) > 0.25) {
          keepRunning = true;
        }
      } else if (cur.style === 'silk-ribbon') {
        if (pointerInside) {
          ensureRibbonInitialized(pointerX, pointerY);
          const headEase = 1 - Math.pow(0.28, dt);
          ribbonNodes[0].x += (pointerX - ribbonNodes[0].x) * headEase;
          ribbonNodes[0].y += (pointerY - ribbonNodes[0].y) * headEase;

          const followEase = 1 - Math.pow(0.56, dt);
          let maxSegSpan = Math.hypot(pointerX - ribbonNodes[0].x, pointerY - ribbonNodes[0].y);
          for (let i = 1; i < ribbonNodes.length; i++) {
            const prev = ribbonNodes[i - 1];
            const node = ribbonNodes[i];
            node.x += (prev.x - node.x) * followEase;
            node.y += (prev.y - node.y) * followEase;
            maxSegSpan = Math.max(maxSegSpan, Math.hypot(prev.x - node.x, prev.y - node.y));
          }

          if (maxSegSpan > 0.25) {
            const head = ribbonNodes[0];
            const tail = ribbonNodes[ribbonNodes.length - 1];
            const outerGeom = buildTaperedRibbonGeometry(ribbonNodes, 7.2 * scale);
            const coreGeom = buildTaperedRibbonGeometry(ribbonNodes, 2.5 * scale);

            if (outerGeom) {
              const fillRibbon = (
                geom: { left: RibbonNode[]; right: RibbonNode[] },
                fill: string | CanvasGradient,
              ) => {
                ctx!.beginPath();
                ctx!.moveTo(geom.left[0].x, geom.left[0].y);
                for (let i = 1; i < geom.left.length; i++) {
                  ctx!.lineTo(geom.left[i].x, geom.left[i].y);
                }
                for (let i = geom.right.length - 1; i >= 0; i--) {
                  ctx!.lineTo(geom.right[i].x, geom.right[i].y);
                }
                ctx!.closePath();
                ctx!.fillStyle = fill;
                ctx!.fill();
              };

              const outerGrad = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
              outerGrad.addColorStop(
                0,
                `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(0.72 * alphaFactor).toFixed(3)})`,
              );
              outerGrad.addColorStop(
                0.6,
                `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(0.36 * alphaFactor).toFixed(3)})`,
              );
              outerGrad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);

              ctx.save();
              fillRibbon(outerGeom, outerGrad);

              if (coreGeom) {
                const coreGrad = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
                coreGrad.addColorStop(
                  0,
                  `rgba(${hiRgb[0]}, ${hiRgb[1]}, ${hiRgb[2]}, ${(0.9 * alphaFactor).toFixed(3)})`,
                );
                coreGrad.addColorStop(
                  0.55,
                  `rgba(${hiRgb[0]}, ${hiRgb[1]}, ${hiRgb[2]}, ${(0.42 * alphaFactor).toFixed(3)})`,
                );
                coreGrad.addColorStop(1, `rgba(${hiRgb[0]}, ${hiRgb[1]}, ${hiRgb[2]}, 0)`);
                fillRibbon(coreGeom, coreGrad);
              }
              ctx.restore();
            }
            keepRunning = true;
          }
        }
      }

      // Draw Stardust particles
      if (particles.length > 0) {
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.life += dtMs;
          if (p.life >= p.maxLife) {
            particles.splice(i, 1);
            continue;
          }
          const sec = dtMs / 1000;
          p.x += p.vx * sec;
          p.y += p.vy * sec;
          p.vx *= Math.pow(0.95, dt);
          p.vy = p.vy * Math.pow(0.95, dt) + 26 * sec;
          const progress = p.life / p.maxLife;
          const alpha = Math.sin((1 - progress) * Math.PI * 0.5) * alphaFactor;
          const r = p.size * (1 - progress * 0.45);
          const color = p.hueShift > 0.45 ? hiRgb : rgb;
          ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha.toFixed(3)})`;
          if (p.star) {
            drawFourPointStar(ctx, p.x, p.y, r * 1.45);
          } else {
            ctx.beginPath();
            ctx.arc(p.x, p.y, r * 0.65, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (particles.length > 0) keepRunning = true;
      }

      // Draw Click Ripples (standalone or layered via clickRipple toggle)
      if (ripples.length > 0) {
        ctx.save();
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          const progress = (now - rp.startTime) / rp.duration;
          if (progress >= 1) {
            ripples.splice(i, 1);
            continue;
          }
          const easeOut = 1 - Math.pow(1 - progress, 3);
          const fade = Math.pow(1 - progress, 1.6) * alphaFactor;
          const rad = Math.max(3, rp.maxRadius * easeOut);

          ctx.beginPath();
          ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1, 2.2 * (1 - progress * 0.6));
          ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(0.78 * fade).toFixed(3)})`;
          ctx.stroke();

          if (progress < 0.72) {
            const innerRad = Math.max(2, rad * 0.56);
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, innerRad, 0, Math.PI * 2);
            ctx.lineWidth = 1.1;
            ctx.strokeStyle = `rgba(${hiRgb[0]}, ${hiRgb[1]}, ${hiRgb[2]}, ${(0.55 * fade).toFixed(3)})`;
            ctx.stroke();
          }
        }
        ctx.restore();
        if (ripples.length > 0) keepRunning = true;
      }

      if (keepRunning) {
        scheduleFrame();
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (document.documentElement.classList.contains('cz-note-dragging')) {
        clearCanvas();
        return;
      }
      const x = e.clientX;
      const y = e.clientY;

      if (!pointerInside) {
        pointerInside = true;
        dotX = x;
        dotY = y;
        springX = x;
        springY = y;
        lastEmitX = x;
        lastEmitY = y;
        ensureRibbonInitialized(x, y);
      }
      pointerX = x;
      pointerY = y;
      const rawTarget =
        (typeof e.composedPath === 'function' ? e.composedPath()[0] : null) ?? e.target;
      hoveringInteractive = isInteractiveElement(rawTarget as EventTarget | null);

      const cur = cfgRef.current;
      if (cur.style === 'stardust') {
        const dist = Math.hypot(x - lastEmitX, y - lastEmitY);
        if (dist >= 12) {
          const count = Math.min(4, Math.max(1, Math.floor(dist / 16)));
          spawnParticles(x, y, count, 1);
          lastEmitX = x;
          lastEmitY = y;
        }
      }

      scheduleFrame();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (document.documentElement.classList.contains('cz-note-dragging')) return;
      pointerDown = true;
      const cur = cfgRef.current;
      const scale = clampNumber(cur.size / 100, 0.6, 2);

      if (cur.style === 'stardust') {
        spawnParticles(e.clientX, e.clientY, 10, 1.55);
      }
      if (cur.style === 'ripple' || cur.clickRipple) {
        if (ripples.length >= 16) ripples.shift();
        ripples.push({
          x: e.clientX,
          y: e.clientY,
          startTime: performance.now(),
          duration: cur.style === 'ripple' ? 620 : 480,
          maxRadius: (cur.style === 'ripple' ? 48 : 34) * scale,
        });
      }
      scheduleFrame();
    };

    const handlePointerUp = () => {
      pointerDown = false;
      if (pointerInside && cfgRef.current.style === 'spring-ring') {
        scheduleFrame();
      }
    };

    const handleLeave = () => {
      pointerInside = false;
      pointerDown = false;
      hoveringInteractive = false;
      ribbonNodes.length = 0;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearCanvas();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true, capture: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true, capture: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true, capture: true });
    window.addEventListener('blur', handleLeave);
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('mouseleave', handleLeave);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove, { capture: true });
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('pointerup', handlePointerUp, { capture: true });
      window.removeEventListener('blur', handleLeave);
      window.removeEventListener('resize', resize);
      document.removeEventListener('mouseleave', handleLeave);
      clearCanvas();
    };
  }, [enabledByScope, paused, needsCanvasLoop]);

  if (!enabledByScope || paused) {
    return null;
  }

  return (
    <>
      {includeShadowStyle && svgCursorCss && (
        <style data-czw-cursor-shadow="true">{svgCursorCss}</style>
      )}
      {needsCanvasLoop && (
        <canvas
          ref={canvasRef}
          className="cz-cursor-canvas"
          data-cursor-style={normalized.style}
          data-cursor-scope={scope}
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: 2147483647,
          }}
        />
      )}
    </>
  );
}
