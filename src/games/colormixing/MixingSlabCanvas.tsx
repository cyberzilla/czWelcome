import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Locale } from '../../core/types';
import { MAX_DABS } from './pigmentEngine';
import type { SpectralBands } from './pigments';
import { createPaintGridSimulation } from './paintGridFallback';
import type { PaintSimulation, PaintStats } from './paintSimTypes';
import { createWebgl2PaintSimulation } from './paintWebglEngine';
import './MixingSlabCanvas.css';

const SLAB_LOGICAL_WIDTH = 880;
const SLAB_LOGICAL_HEIGHT = 660;
const STATS_THROTTLE_MS = 120;

export interface SlabCommand {
  seq: number;
  kind: 'splat' | 'tossHalf' | 'clear';
  hex?: string;
  spectral?: SpectralBands;
  nx?: number;
  ny?: number;
  radius?: number;
}

export interface MixingSlabCanvasProps {
  dabCount: number;
  maxDabs?: number;
  commands: SlabCommand[];
  locale: Locale;
  onStatsChange: (stats: PaintStats) => void;
  onTossHalf: () => void;
  onWipe: () => void;
}

const EMPTY_STATS: PaintStats = {
  hasPaint: false,
  coverage: 0,
  totalMass: 0,
  uniformity: 0,
  averageHex: null,
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function MixingSlabCanvas({
  dabCount,
  maxDabs = MAX_DABS,
  commands,
  locale,
  onStatsChange,
  onTossHalf,
  onWipe,
}: MixingSlabCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const knifeRef = useRef<HTMLDivElement>(null);
  const simRef = useRef<PaintSimulation | null>(null);
  const appliedSeqRef = useRef(0);
  const onStatsChangeRef = useRef(onStatsChange);
  onStatsChangeRef.current = onStatsChange;

  const draggingRef = useRef(false);
  const hasPaintRef = useRef(false);
  const lastPtRef = useRef<{ nx: number; ny: number }>({ nx: 0.35, ny: 0.5 });
  const pendingSegmentsRef = useRef<Array<{ x0: number; y0: number; x1: number; y1: number }>>([]);
  const rafIdRef = useRef<number | null>(null);
  const lastStatsAtRef = useRef(0);
  const knifePoseRef = useRef<{ nx: number; ny: number; angleDeg: number }>({
    nx: 0.5,
    ny: 0.5,
    angleDeg: -26,
  });
  const keyStrokeStepRef = useRef(0);

  const [stats, setStats] = useState<PaintStats>(EMPTY_STATS);
  const [backend, setBackend] = useState<'webgl2' | 'grid2d'>('grid2d');
  const [isPressing, setIsPressing] = useState(false);

  const syncKnifeDom = (nx: number, ny: number, angleDeg: number) => {
    knifePoseRef.current = { nx, ny, angleDeg };
    const el = knifeRef.current;
    if (!el) return;
    el.style.left = `${nx * 100}%`;
    el.style.top = `${ny * 100}%`;
    el.style.transform = `translate(-16%, -82%) rotate(${angleDeg}deg)`;
  };

  const publishStats = (nextStats: PaintStats) => {
    hasPaintRef.current = nextStats.hasPaint;
    setStats(nextStats);
    onStatsChangeRef.current(nextStats);
  };

  const flushPendingStrokes = (forceStats: boolean) => {
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!sim || !canvas) return;

    const queue = pendingSegmentsRef.current;
    const hadStrokes = queue.length > 0;
    if (hadStrokes) {
      for (const seg of queue) {
        const dx = seg.x1 - seg.x0;
        const dy = seg.y1 - seg.y0;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.0015) continue;
        const subSteps = Math.min(3, Math.max(1, Math.ceil(dist / 0.1)));
        for (let i = 0; i < subSteps; i++) {
          const t0 = i / subSteps;
          const t1 = (i + 1) / subSteps;
          sim.smearStroke(
            seg.x0 + dx * t0,
            seg.y0 + dy * t0,
            seg.x0 + dx * t1,
            seg.y0 + dy * t1,
            0.145,
          );
        }
      }
      queue.length = 0;
      sim.render(canvas);
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (forceStats || (hadStrokes && now - lastStatsAtRef.current >= STATS_THROTTLE_MS)) {
      lastStatsAtRef.current = now;
      publishStats(sim.sampleStats());
    }
  };

  const scheduleFrame = () => {
    if (rafIdRef.current !== null) return;
    if (typeof requestAnimationFrame !== 'function') {
      flushPendingStrokes(false);
      return;
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      flushPendingStrokes(false);
    });
  };

  const emitAndRender = () => {
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!sim || !canvas) return;
    sim.render(canvas);
    lastStatsAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    publishStats(sim.sampleStats());
  };

  // Initialize GPU WebGL2 simulation (falling back cleanly to 2D spatial advection grid in headless/jsdom)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sim = createWebgl2PaintSimulation(canvas) ?? createPaintGridSimulation(72, 54);
    simRef.current = sim;
    appliedSeqRef.current = 0;
    pendingSegmentsRef.current = [];
    setBackend(sim.backend);
    sim.render(canvas);

    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      sim.dispose();
      if (simRef.current === sim) {
        simRef.current = null;
      }
      appliedSeqRef.current = 0;
      pendingSegmentsRef.current = [];
    };
  }, []);

  // Re-sync initial DOM pose when the palette knife first mounts
  useEffect(() => {
    if (stats.hasPaint) {
      const { nx, ny, angleDeg } = knifePoseRef.current;
      syncKnifeDom(nx, ny, angleDeg);
    }
  }, [stats.hasPaint]);

  // Process ordered pigment drops, Toss Half, and Wipe commands in <StrictMode>-safe monotonic order
  useEffect(() => {
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!sim || !canvas) return;

    let changed = false;
    for (const cmd of commands) {
      if (cmd.seq <= appliedSeqRef.current) continue;
      appliedSeqRef.current = cmd.seq;
      changed = true;

      if (cmd.kind === 'clear') {
        pendingSegmentsRef.current.length = 0;
        sim.clear();
        lastPtRef.current = { nx: 0.35, ny: 0.5 };
      } else if (cmd.kind === 'tossHalf') {
        pendingSegmentsRef.current.length = 0;
        sim.tossHalf();
      } else if (cmd.kind === 'splat' && cmd.hex) {
        sim.splatDab(
          cmd.nx ?? 0.5,
          cmd.ny ?? 0.5,
          cmd.hex,
          cmd.radius ?? 0.135,
          cmd.spectral,
        );
      }
    }

    if (changed) {
      emitAndRender();
    }
  }, [commands]);

  const toNormalizedCoords = (event: PointerEvent<HTMLCanvasElement>): { nx: number; ny: number } => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return {
        nx: clamp01(event.clientX / 440),
        ny: clamp01(event.clientY / 330),
      };
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        nx: clamp01((event.clientX - rect.left) / rect.width),
        ny: clamp01((event.clientY - rect.top) / rect.height),
      };
    }
    return {
      nx: clamp01(event.clientX / 440),
      ny: clamp01(event.clientY / 330),
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!hasPaintRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    draggingRef.current = true;
    setIsPressing(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer event capture omission in unit tests
    }
    const pt = toNormalizedCoords(event);
    lastPtRef.current = pt;
    syncKnifeDom(pt.nx, pt.ny, knifePoseRef.current.angleDeg);
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!hasPaintRef.current) return;
    const pt = toNormalizedCoords(event);

    if (!draggingRef.current) {
      syncKnifeDom(pt.nx, pt.ny, knifePoseRef.current.angleDeg);
      return;
    }

    const prev = lastPtRef.current;
    const dx = pt.nx - prev.nx;
    const dy = pt.ny - prev.ny;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.002) {
      syncKnifeDom(pt.nx, pt.ny, knifePoseRef.current.angleDeg);
      return;
    }

    lastPtRef.current = pt;
    const angleDeg = Math.max(-68, Math.min(42, ((Math.atan2(dy, dx) * 180) / Math.PI) * 0.35 - 24));
    syncKnifeDom(pt.nx, pt.ny, angleDeg);
    pendingSegmentsRef.current.push({ x0: prev.nx, y0: prev.ny, x1: pt.nx, y1: pt.ny });

    if (simRef.current?.backend === 'webgl2') {
      scheduleFrame();
    } else {
      flushPendingStrokes(true);
    }
  };

  const handlePointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsPressing(false);
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    flushPendingStrokes(true);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!hasPaintRef.current) return;

    const prev = lastPtRef.current;
    let startPt = prev;
    let endPt: { nx: number; ny: number } | null = null;

    if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      const idx = keyStrokeStepRef.current++;
      const angle = idx * 0.85;
      startPt = {
        nx: 0.5 - Math.cos(angle) * 0.23,
        ny: 0.5 - Math.sin(angle * 1.4) * 0.14,
      };
      endPt = {
        nx: 0.5 + Math.cos(angle) * 0.23,
        ny: 0.5 + Math.sin(angle * 1.4) * 0.14,
      };
    } else if (event.key === 'ArrowRight') {
      endPt = { nx: Math.min(0.84, prev.nx + 0.14), ny: prev.ny };
    } else if (event.key === 'ArrowLeft') {
      endPt = { nx: Math.max(0.16, prev.nx - 0.14), ny: prev.ny };
    } else if (event.key === 'ArrowDown') {
      endPt = { nx: prev.nx, ny: Math.min(0.82, prev.ny + 0.12) };
    } else if (event.key === 'ArrowUp') {
      endPt = { nx: prev.nx, ny: Math.max(0.18, prev.ny - 0.12) };
    }

    if (endPt) {
      event.preventDefault();
      lastPtRef.current = endPt;
      const angleDeg = Math.max(
        -68,
        Math.min(42, ((Math.atan2(endPt.ny - startPt.ny, endPt.nx - startPt.nx) * 180) / Math.PI) * 0.35 - 24),
      );
      syncKnifeDom(endPt.nx, endPt.ny, angleDeg);
      pendingSegmentsRef.current.push({ x0: startPt.nx, y0: startPt.ny, x1: endPt.nx, y1: endPt.ny });
      flushPendingStrokes(true);
    }
  };

  const needsMixing = stats.hasPaint && stats.uniformity < 85;
  const smoothnessLabel =
    locale === 'id' ? 'Kehalusan Campuran' : locale === 'ar' ? 'تجانس المزيج' : 'Mix Smoothness';

  return (
    <div className="cz-slab-wrap">
      <div className="cz-slab-status">
        <span className="cz-slab-count">
          {locale === 'id'
            ? `Tetesan: ${dabCount}/${maxDabs}`
            : locale === 'ar'
              ? `القطرات: ${dabCount}/${maxDabs}`
              : `Dabs: ${dabCount}/${maxDabs}`}
        </span>
        <div
          className="cz-smoothness-meter"
          role="progressbar"
          aria-label={smoothnessLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={stats.uniformity}
        >
          <span>
            {smoothnessLabel}: <strong>{stats.uniformity}%</strong>
          </span>
          <div className="cz-smoothness-track">
            <div
              className="cz-smoothness-fill"
              style={{ width: `${stats.uniformity}%` }}
            />
          </div>
        </div>
        <span className="cz-backend-pill" title={backend === 'webgl2' ? 'WebGL2 Shader Engine' : '2D Spatial Grid'}>
          {backend === 'webgl2' ? 'WebGL2' : 'Studio 2D'}
        </span>
      </div>

      <div
        className={`cz-slab-stage ${stats.hasPaint ? 'is-paintable' : ''}`}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          data-testid="mixing-slab-canvas"
          width={SLAB_LOGICAL_WIDTH}
          height={SLAB_LOGICAL_HEIGHT}
          tabIndex={0}
          aria-label={
            locale === 'id'
              ? 'Kanvas palet pencampuran cat. Seret pisau palet untuk mengaduk, atau tekan Spasi dan panah untuk mengaduk dengan keyboard.'
              : locale === 'ar'
                ? 'لوحة مزج الألوان. اسحب سكين اللوحة للمزج أو استخدم مفتاح المسافة والأسهم.'
                : 'Ceramic paint mixing slab. Drag the palette knife across paint to blend, or use Space and Arrow keys.'
          }
          className={`cz-slab-canvas ${stats.hasPaint ? 'is-ready' : ''}`}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
        />

        {stats.hasPaint && (
          <div
            ref={knifeRef}
            className={`cz-palette-knife ${isPressing ? 'is-pressing' : ''}`}
            aria-hidden="true"
          >
            <svg width="56" height="56" viewBox="0 0 64 64" fill="none">
              <path
                d="M10 52 L28 31 L34 36 L14 55 Z"
                fill="#8B5A2B"
                stroke="#4A2E14"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M28 31 L31 28 L37 33 L34 36 Z"
                fill="#D97706"
                stroke="#92400E"
                strokeWidth="1.5"
              />
              <path
                d="M32 29 L56 6 C58 8 56 14 49 23 L36 34 Z"
                fill="url(#knifeSteel)"
                stroke="#475569"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <defs>
                <linearGradient id="knifeSteel" x1="32" y1="29" x2="56" y2="6" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#94A3B8" />
                  <stop offset="55%" stopColor="#F1F5F9" />
                  <stop offset="100%" stopColor="#CBD5E1" />
                </linearGradient>
              </defs>
            </svg>
          </div>
        )}

        {!stats.hasPaint && (
          <div className="cz-slab-hint-banner">
            {locale === 'id'
              ? 'Klik tube pigmen untuk meneteskan cat ke palet'
              : locale === 'ar'
                ? 'انقر على أنابيب الألوان لإضافة الطلاء إلى اللوحة'
                : 'Click pigment tubes to squeeze paint onto the ceramic slab'}
          </div>
        )}

        {needsMixing && (
          <div className="cz-slab-hint-banner cz-slab-hint-drag">
            {locale === 'id'
              ? 'Seret pisau palet bolak-balik di atas cat hingga tercampur merata'
              : locale === 'ar'
                ? 'اسحب سكين اللوحة ذهابًا وإيابًا فوق الطلاء حتى يتجانس اللون'
                : 'Drag the palette knife back and forth through the paint to blend'}
          </div>
        )}
      </div>

      <div className="cz-slab-actions">
        <button
          type="button"
          className="cz-slab-btn cz-slab-btn-secondary"
          disabled={!stats.hasPaint}
          onClick={onTossHalf}
        >
          {locale === 'id' ? 'Buang Setengah' : locale === 'ar' ? 'إزالة النصف' : 'Toss Half'}
        </button>

        <button
          type="button"
          className="cz-slab-btn cz-slab-btn-danger"
          disabled={!stats.hasPaint && dabCount === 0}
          onClick={onWipe}
        >
          {locale === 'id' ? 'Bersihkan Palet' : locale === 'ar' ? 'مسح اللوحة' : 'Wipe Slab'}
        </button>
      </div>
    </div>
  );
}
