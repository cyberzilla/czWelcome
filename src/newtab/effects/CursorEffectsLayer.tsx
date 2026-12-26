import { useEffect, useMemo, useRef } from 'react';
import { DEFAULT_CURSOR_SETTINGS, normalizeCursorSettings } from '../../core/storage';
import type { CursorSettings } from '../../core/types';
import {
  CURSOR_STYLES_HIDING_OS_CURSOR,
  applyCustomCursorStylesheet,
  buildCursorSvgAsset,
  buildCustomCursorCssText,
  buildHideOsCursorCssText,
  buildTaperedRibbonGeometry,
  clampNumber,
  hexToRgb,
  resolveCursorColor,
} from './cursorStyles';
import {
  CatCompanionEngine,
  CompassFieldEngine,
  DotChainEngine,
  GhostArrowsEngine,
  InkFluidEngine,
  InkStrokeEngine,
  LiquidGlassEngine,
  PaperPlaneEngine,
  PixelTrailEngine,
  ShockwaveEngine,
  SmokeEngine,
  TextFlagEngine,
  TextHeatEngine,
  VelocitySquishEngine,
  drawFourPointStar,
  renderClickBursts,
} from './cursorSimulators';
import type { ClickBurstItem, EffectRenderContext } from './cursorSimulators';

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
  const cursorOverrideCss = useMemo(() => {
    if (!enabledByScope || paused) return '';
    if (normalized.style === 'svg-pointer') {
      const asset = buildCursorSvgAsset(
        normalized.svgPreset,
        activeColorHex,
        normalized.size,
        effectiveTheme,
      );
      return buildCustomCursorCssText(asset);
    }
    if (CURSOR_STYLES_HIDING_OS_CURSOR.has(normalized.style)) {
      return buildHideOsCursorCssText();
    }
    return '';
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
  const lensRef = useRef<HTMLDivElement | null>(null);
  const cfgRef = useRef(normalized);
  cfgRef.current = normalized;
  const colorRgbRef = useRef<[number, number, number]>(hexToRgb(activeColorHex));
  colorRgbRef.current = hexToRgb(activeColorHex);
  const themeRef = useRef(effectiveTheme);
  themeRef.current = effectiveTheme;

  // Apply and clean up SVG or hidden cursor stylesheet cleanly
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!cursorOverrideCss || isCoarseTouchPrimary()) {
      applyCustomCursorStylesheet('', document);
      return;
    }

    applyCustomCursorStylesheet(cursorOverrideCss, document);
    return () => {
      applyCustomCursorStylesheet('', document);
    };
  }, [cursorOverrideCss]);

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

    let rectLeft = 0;
    let rectTop = 0;
    let width = document.documentElement.clientWidth || window.innerWidth || 1280;
    let height = document.documentElement.clientHeight || window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const measureCanvasBox = () => {
      const rect = canvas.getBoundingClientRect();
      const fallbackWidth = document.documentElement.clientWidth || window.innerWidth || 1280;
      const fallbackHeight = document.documentElement.clientHeight || window.innerHeight || 720;
      const hasLayoutBox = rect.width > 0 && rect.height > 0;
      return {
        left: hasLayoutBox ? rect.left : 0,
        top: hasLayoutBox ? rect.top : 0,
        width: hasLayoutBox ? rect.width : fallbackWidth,
        height: hasLayoutBox ? rect.height : fallbackHeight,
        hasLayoutBox,
      };
    };

    const resize = () => {
      const box = measureCanvasBox();
      rectLeft = box.left;
      rectTop = box.top;
      width = box.width;
      height = box.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      const scaleX = canvas.width / Math.max(1, width);
      const scaleY = canvas.height / Math.max(1, height);
      ctx?.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    };

    const syncCanvasGeometry = (): boolean => {
      const box = measureCanvasBox();
      if (!box.hasLayoutBox) return false;
      rectLeft = box.left;
      rectTop = box.top;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (
        Math.abs(box.width - width) > 0.25 ||
        Math.abs(box.height - height) > 0.25 ||
        nextDpr !== dpr
      ) {
        resize();
        return true;
      }
      return false;
    };

    const toCanvasCoords = (clientX: number, clientY: number) => ({
      x: clientX - rectLeft,
      y: clientY - rectTop,
    });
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
    const clickBursts: ClickBurstItem[] = [];

    const pixelTrail = new PixelTrailEngine();
    const textFlag = new TextFlagEngine();
    const dotChain = new DotChainEngine();
    const textHeat = new TextHeatEngine();
    const compassField = new CompassFieldEngine();
    const liquidGlass = new LiquidGlassEngine();
    const velocitySquish = new VelocitySquishEngine();
    const inkStroke = new InkStrokeEngine();
    const smokeEngine = new SmokeEngine();
    const ghostArrows = new GhostArrowsEngine();
    const paperPlane = new PaperPlaneEngine();
    const inkFluid = new InkFluidEngine();
    const shockwave = new ShockwaveEngine();
    const catCompanion = new CatCompanionEngine();
    let activeStyleTracker = cfgRef.current.style;

    const resetEngines = () => {
      ribbonNodes.length = 0;
      particles.length = 0;
      ripples.length = 0;
      clickBursts.length = 0;
      pixelTrail.reset();
      textFlag.reset();
      dotChain.reset();
      textHeat.reset();
      compassField.reset();
      liquidGlass.reset(lensRef.current);
      velocitySquish.reset();
      inkStroke.reset();
      smokeEngine.reset();
      ghostArrows.reset();
      paperPlane.reset();
      inkFluid.reset();
      shockwave.reset();
      catCompanion.reset();
    };

    const ensureActiveStyle = (style: CursorSettings['style']) => {
      if (style !== activeStyleTracker) {
        activeStyleTracker = style;
        resetEngines();
      }
    };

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

      syncCanvasGeometry();

      const dtMs = Math.min(48, Math.max(4, now - lastFrameTime));
      const dt = dtMs / 16.667;
      lastFrameTime = now;

      const cur = cfgRef.current;
      ensureActiveStyle(cur.style);
      const scale = clampNumber(cur.size / 100, 0.6, 2);
      const alphaFactor = clampNumber(cur.intensity / 100, 0.2, 1);
      const rgb = colorRgbRef.current;
      const hiRgb = mixWithWhite(rgb, themeRef.current === 'light' ? 0.15 : 0.68);
      const rc: EffectRenderContext = {
        ctx,
        width,
        height,
        now,
        dtMs,
        dt,
        pointerX,
        pointerY,
        pointerInside,
        pointerDown,
        hoveringInteractive,
        scale,
        alphaFactor,
        rgb,
        hiRgb,
        effectiveTheme: themeRef.current,
      };

      clearCanvas();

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
      } else if (cur.style === 'pixel-trail') {
        if (pixelTrail.render(rc)) keepRunning = true;
      } else if (cur.style === 'text-flag') {
        if (textFlag.render(rc, cur.flagText ?? 'czGreeting')) keepRunning = true;
      } else if (cur.style === 'dot-chain') {
        if (dotChain.render(rc) || pointerInside) keepRunning = true;
      } else if (cur.style === 'text-heat') {
        if (textHeat.render(rc) || pointerInside) keepRunning = true;
      } else if (cur.style === 'compass-field') {
        if (compassField.render(rc)) keepRunning = true;
      } else if (cur.style === 'liquid-glass') {
        if (liquidGlass.render(rc, lensRef.current)) keepRunning = true;
      } else if (cur.style === 'velocity-squish') {
        if (velocitySquish.render(rc)) keepRunning = true;
      } else if (cur.style === 'ink-stroke') {
        if (inkStroke.render(rc)) keepRunning = true;
      } else if (cur.style === 'smoke') {
        if (smokeEngine.render(rc)) keepRunning = true;
      } else if (cur.style === 'ghost-arrows') {
        if (ghostArrows.render(rc)) keepRunning = true;
      } else if (cur.style === 'paper-plane') {
        if (paperPlane.render(rc)) keepRunning = true;
      } else if (cur.style === 'ink-fluid') {
        if (inkFluid.render(rc)) keepRunning = true;
      } else if (cur.style === 'shockwave') {
        if (shockwave.render(rc)) keepRunning = true;
      } else if (cur.style === 'cat-companion') {
        if (catCompanion.render(rc, cur.petCoat ?? 'black') || pointerInside) keepRunning = true;
      }

      if (clickBursts.length > 0 && renderClickBursts(clickBursts, rc)) {
        keepRunning = true;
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
      syncCanvasGeometry();
      const { x, y } = toCanvasCoords(e.clientX, e.clientY);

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
      ensureActiveStyle(cur.style);
      const moveScale = clampNumber(cur.size / 100, 0.6, 2);
      const moveNow = performance.now();
      if (cur.style === 'stardust') {
        const dist = Math.hypot(x - lastEmitX, y - lastEmitY);
        if (dist >= 12) {
          const count = Math.min(4, Math.max(1, Math.floor(dist / 16)));
          spawnParticles(x, y, count, 1);
          lastEmitX = x;
          lastEmitY = y;
        }
      } else if (cur.style === 'pixel-trail') {
        pixelTrail.onMove(x, y, moveScale);
      } else if (cur.style === 'text-flag') {
        textFlag.onMove(x, y, moveNow);
      } else if (cur.style === 'dot-chain') {
        dotChain.onMove(x, y, moveNow, moveScale);
      } else if (cur.style === 'text-heat') {
        textHeat.onMove(x, y, moveScale);
      } else if (cur.style === 'smoke') {
        smokeEngine.onMove(x, y, moveScale);
      } else if (cur.style === 'ink-fluid') {
        inkFluid.onMove(x, y, width, height, moveNow, moveScale);
      } else if (cur.style === 'shockwave') {
        const dist = Math.hypot(x - lastEmitX, y - lastEmitY);
        if (dist >= 14) {
          shockwave.impulse(x, y, width, height, 0.36, moveScale);
          lastEmitX = x;
          lastEmitY = y;
        }
      } else if (cur.style === 'cat-companion') {
        catCompanion.onMove(x, y, moveNow, moveScale);
      }

      scheduleFrame();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (document.documentElement.classList.contains('cz-note-dragging')) return;
      syncCanvasGeometry();
      const { x, y } = toCanvasCoords(e.clientX, e.clientY);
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
      pointerDown = true;
      const cur = cfgRef.current;
      ensureActiveStyle(cur.style);
      const scale = clampNumber(cur.size / 100, 0.6, 2);

      if (cur.style === 'stardust') {
        spawnParticles(x, y, 10, 1.55);
      } else if (cur.style === 'click-burst') {
        if (clickBursts.length >= 12) clickBursts.shift();
        clickBursts.push({
          x,
          y,
          startTime: performance.now(),
          label: `x ${String(Math.round(x)).padStart(4, '0')} y ${String(Math.round(y)).padStart(4, '0')}`,
        });
      } else if (cur.style === 'shockwave') {
        shockwave.impulse(x, y, width, height, 1.75, scale);
      } else if (cur.style === 'cat-companion') {
        const clickKind = e.button === 2 || (e.button === 0 && e.ctrlKey)
          ? 'right'
          : e.button === 1
            ? 'both'
            : 'left';
        catCompanion.onClick(x, y, performance.now(), scale, clickKind);
      }
      if (cur.style === 'ripple' || (cur.clickRipple && cur.style !== 'click-burst')) {
        if (ripples.length >= 16) ripples.shift();
        ripples.push({
          x,
          y,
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
      resetEngines();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearCanvas();
    };

    let lastWheelAt = 0;
    let lastScrollX = window.scrollX;
    let lastScrollY = window.scrollY;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const cur = cfgRef.current;
      if (cur.style !== 'cat-companion') return;

      const lineScale = e.deltaMode === 1
        ? 16
        : e.deltaMode === 2
          ? Math.max(400, window.innerHeight * 0.85)
          : 1;
      const dx = e.deltaX * lineScale;
      const dy = e.deltaY * lineScale;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      const now = performance.now();
      lastWheelAt = now;
      if (!pointerInside && (e.clientX !== 0 || e.clientY !== 0)) {
        syncCanvasGeometry();
        const { x, y } = toCanvasCoords(e.clientX, e.clientY);
        pointerInside = true;
        dotX = x;
        dotY = y;
        springX = x;
        springY = y;
        pointerX = x;
        pointerY = y;
        lastEmitX = x;
        lastEmitY = y;
        ensureRibbonInitialized(x, y);
      }
      ensureActiveStyle(cur.style);
      const scale = clampNumber(cur.size / 100, 0.6, 2);
      catCompanion.onScroll(dx, dy, now, scale);
      scheduleFrame();
    };

    const handleWindowScroll = () => {
      const sx = window.scrollX;
      const sy = window.scrollY;
      const dx = sx - lastScrollX;
      const dy = sy - lastScrollY;
      lastScrollX = sx;
      lastScrollY = sy;

      const now = performance.now();
      if (now - lastWheelAt < 180) return;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      const cur = cfgRef.current;
      if (cur.style !== 'cat-companion' || !pointerInside) return;
      ensureActiveStyle(cur.style);
      const scale = clampNumber(cur.size / 100, 0.6, 2);
      catCompanion.onScroll(dx, dy, now, scale);
      scheduleFrame();
    };

    const handleViewportResize = () => {
      resize();
      if (pointerInside && rafId === null) {
        scheduleFrame();
      }
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        handleViewportResize();
      });
      resizeObserver.observe(canvas);
    }
    window.addEventListener('pointermove', handlePointerMove, { passive: true, capture: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true, capture: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true, capture: true });
    window.addEventListener('wheel', handleWheel, { passive: true, capture: true });
    window.addEventListener('scroll', handleWindowScroll, { passive: true, capture: true });
    window.addEventListener('blur', handleLeave);
    window.addEventListener('resize', handleViewportResize, { passive: true });
    window.visualViewport?.addEventListener('resize', handleViewportResize, { passive: true });
    document.addEventListener('mouseleave', handleLeave);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('pointermove', handlePointerMove, { capture: true });
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('pointerup', handlePointerUp, { capture: true });
      window.removeEventListener('wheel', handleWheel, { capture: true });
      window.removeEventListener('scroll', handleWindowScroll, { capture: true });
      window.removeEventListener('blur', handleLeave);
      window.removeEventListener('resize', handleViewportResize);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
      document.removeEventListener('mouseleave', handleLeave);
      clearCanvas();
    };
  }, [enabledByScope, paused, needsCanvasLoop]);

  if (!enabledByScope || paused) {
    return null;
  }

  return (
    <>
      {includeShadowStyle && cursorOverrideCss && (
        <style data-czw-cursor-shadow="true">{cursorOverrideCss}</style>
      )}
      {normalized.style === 'liquid-glass' && (
        <div
          ref={lensRef}
          className="cz-cursor-liquid-lens"
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '108px',
            height: '108px',
            borderRadius: '50%',
            pointerEvents: 'none',
            zIndex: 2147483646,
            opacity: 0,
            backdropFilter: 'blur(5px) saturate(1.48) contrast(1.16) brightness(1.06)',
            WebkitBackdropFilter: 'blur(5px) saturate(1.48) contrast(1.16) brightness(1.06)',
            maskImage: 'radial-gradient(circle, transparent 56%, rgba(0,0,0,0.95) 68%, black 100%)',
            WebkitMaskImage:
              'radial-gradient(circle, transparent 56%, rgba(0,0,0,0.95) 68%, black 100%)',
            boxShadow:
              'inset 0 0 18px rgba(255, 255, 255, 0.28), 0 8px 28px rgba(0, 0, 0, 0.16)',
            willChange: 'transform, opacity',
          }}
        />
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
            maxWidth: 'none',
            maxHeight: 'none',
            minWidth: 0,
            minHeight: 0,
            aspectRatio: 'auto',
            margin: 0,
            padding: 0,
            border: 0,
            boxSizing: 'border-box',
            display: 'block',
            pointerEvents: 'none',
            zIndex: 2147483647,
          }}
        />
      )}
    </>
  );
}
