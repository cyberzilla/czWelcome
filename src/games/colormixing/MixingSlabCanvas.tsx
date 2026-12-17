import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Locale } from '../../core/types';
import { MAX_DABS } from './pigmentEngine';
import type { SpectralBands } from './pigments';
import { createPaintGridSimulation } from './paintGridFallback';
import type { PaintSimulation, PaintStats } from './paintSimTypes';
import { createWebgl2PaintSimulation } from './paintWebglEngine';
import './MixingSlabCanvas.css';

const SLAB_LOGICAL_WIDTH = 440;
const SLAB_LOGICAL_HEIGHT = 330;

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

function getPreferredRenderScale(simBackend: 'webgl2' | 'grid2d'): number {
  return simBackend === 'webgl2' ? 1 : 0.7;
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
  const simRef = useRef<PaintSimulation | null>(null);
  const appliedSeqRef = useRef(0);
  const onStatsChangeRef = useRef(onStatsChange);
  onStatsChangeRef.current = onStatsChange;

  const draggingRef = useRef(false);
  const lastPtRef = useRef<{ nx: number; ny: number }>({ nx: 0.35, ny: 0.5 });
  const keyStrokeStepRef = useRef(0);

  const [stats, setStats] = useState<PaintStats>(EMPTY_STATS);
  const [backend, setBackend] = useState<'webgl2' | 'grid2d'>('grid2d');
  const [knifeState, setKnifeState] = useState<{
    nx: number;
    ny: number;
    angleDeg: number;
    active: boolean;
  }>({
    nx: 0.5,
    ny: 0.5,
    angleDeg: -26,
    active: false,
  });

  const emitAndRender = () => {
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!sim || !canvas) return;
    sim.render(canvas);
    const nextStats = sim.sampleStats();
    setStats(nextStats);
    onStatsChangeRef.current(nextStats);
  };

  // Initialize GPU WebGL2 simulation (falling back cleanly to 2D spatial advection grid in headless/jsdom)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sim = createWebgl2PaintSimulation(canvas) ?? createPaintGridSimulation(72, 54);
    simRef.current = sim;
    appliedSeqRef.current = 0;
    setBackend(sim.backend);
    sim.render(canvas);

    return () => {
      sim.dispose();
      if (simRef.current === sim) {
        simRef.current = null;
      }
      appliedSeqRef.current = 0;
    };
  }, []);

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
        sim.clear();
        lastPtRef.current = { nx: 0.35, ny: 0.5 };
      } else if (cmd.kind === 'tossHalf') {
        sim.tossHalf();
      } else if (cmd.kind === 'splat' && cmd.hex) {
        sim.splatDab(
          cmd.nx ?? 0.5,
          cmd.ny ?? 0.5,
          cmd.hex,
          cmd.radius ?? 0.125,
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
        nx: clamp01(event.clientX / SLAB_LOGICAL_WIDTH),
        ny: clamp01(event.clientY / SLAB_LOGICAL_HEIGHT),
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
      nx: clamp01(event.clientX / SLAB_LOGICAL_WIDTH),
      ny: clamp01(event.clientY / SLAB_LOGICAL_HEIGHT),
    };
  };

  const smearSegment = (
    from: { nx: number; ny: number },
    to: { nx: number; ny: number },
    active: boolean,
  ) => {
    const sim = simRef.current;
    if (!sim) return;

    const dx = to.nx - from.nx;
    const dy = to.ny - from.ny;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.002) return;

    // Subdivide rapid cursor sweeps smoothly without stalling synchronous pointer events
    const subSteps = Math.min(4, Math.max(1, Math.ceil(dist / 0.14)));
    for (let i = 0; i < subSteps; i++) {
      const t0 = i / subSteps;
      const t1 = (i + 1) / subSteps;
      sim.smearStroke(
        from.nx + dx * t0,
        from.ny + dy * t0,
        from.nx + dx * t1,
        from.ny + dy * t1,
        0.135 * (getPreferredRenderScale(sim.backend) > 0 ? 1 : 1),
      );
    }

    const angleDeg = Math.max(-68, Math.min(42, (Math.atan2(dy, dx) * 180) / Math.PI * 0.35 - 24));
    setKnifeState({ nx: to.nx, ny: to.ny, angleDeg, active });
    emitAndRender();
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!stats.hasPaint) return;
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer event capture omission in unit tests
    }
    const pt = toNormalizedCoords(event);
    lastPtRef.current = pt;
    setKnifeState((prev) => ({ ...prev, nx: pt.nx, ny: pt.ny, active: true }));
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const pt = toNormalizedCoords(event);
    if (!draggingRef.current || !stats.hasPaint) {
      if (stats.hasPaint) {
        setKnifeState((prev) => ({ ...prev, nx: pt.nx, ny: pt.ny }));
      }
      return;
    }

    const prev = lastPtRef.current;
    lastPtRef.current = pt;
    smearSegment(prev, pt, true);
  };

  const handlePointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setKnifeState((prev) => ({ ...prev, active: false }));
    emitAndRender();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!stats.hasPaint) return;

    const prev = lastPtRef.current;
    let next: { nx: number; ny: number } | null = null;

    if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      const idx = keyStrokeStepRef.current++;
      const angle = idx * 0.85;
      const startPt = {
        nx: 0.5 - Math.cos(angle) * 0.23,
        ny: 0.5 - Math.sin(angle * 1.4) * 0.14,
      };
      const endPt = {
        nx: 0.5 + Math.cos(angle) * 0.23,
        ny: 0.5 + Math.sin(angle * 1.4) * 0.14,
      };
      lastPtRef.current = endPt;
      smearSegment(startPt, endPt, false);
      return;
    }

    if (event.key === 'ArrowRight') next = { nx: Math.min(0.84, prev.nx + 0.14), ny: prev.ny };
    if (event.key === 'ArrowLeft') next = { nx: Math.max(0.16, prev.nx - 0.14), ny: prev.ny };
    if (event.key === 'ArrowDown') next = { nx: prev.nx, ny: Math.min(0.82, prev.ny + 0.12) };
    if (event.key === 'ArrowUp') next = { nx: prev.nx, ny: Math.max(0.18, prev.ny - 0.12) };

    if (next) {
      event.preventDefault();
      lastPtRef.current = next;
      smearSegment(prev, next, false);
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

      <div className={`cz-slab-stage ${stats.hasPaint ? 'is-paintable' : ''}`}>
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
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
        />

        {stats.hasPaint && (
          <div
            className={`cz-palette-knife ${knifeState.active ? 'is-pressing' : ''}`}
            style={{
              left: `${knifeState.nx * 100}%`,
              top: `${knifeState.ny * 100}%`,
              transform: `translate(-16%, -82%) rotate(${knifeState.angleDeg}deg)`,
            }}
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
