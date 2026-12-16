import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Locale } from '../../core/types';
import { hexToRgb, rgbToHex } from './colorSpace';
import { MAX_DABS, PIGMENTS } from './pigmentEngine';
import type { MixResult, PigmentDab } from './pigmentEngine';
import './MixingSlabCanvas.css';

const SLAB_LOGICAL_WIDTH = 440;
const SLAB_LOGICAL_HEIGHT = 330;

export interface MixingSlabCanvasProps {
  dabs: PigmentDab[];
  baseMixHex: string | null;
  targetMix: MixResult | null;
  mixProgress: number;
  isStirringMode: boolean;
  locale: Locale;
  onProgressDelta: (delta: number) => void;
  onQuickMix: () => void;
  onWipe: () => void;
}

interface SwirlSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
}

function interpolateHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const clamped = Math.max(0, Math.min(1, t));
  return rgbToHex([
    r1 + (r2 - r1) * clamped,
    g1 + (g2 - g1) * clamped,
    b1 + (b2 - b1) * clamped,
  ]);
}

export function MixingSlabCanvas({
  dabs,
  baseMixHex,
  targetMix,
  mixProgress,
  isStirringMode,
  locale,
  onProgressDelta,
  onQuickMix,
  onWipe,
}: MixingSlabCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const swirlsRef = useRef<SwirlSegment[]>([]);
  const [knifePos, setKnifePos] = useState<{ x: number; y: number } | null>(null);

  const hasPaint = dabs.length > 0 || baseMixHex !== null;

  useEffect(() => {
    if (!hasPaint || mixProgress === 0) {
      swirlsRef.current = [];
    }
  }, [hasPaint, mixProgress]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const dpr =
      typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
        ? Math.max(1, Math.min(3, window.devicePixelRatio))
        : 1;
    const targetWidth = Math.round(SLAB_LOGICAL_WIDTH * dpr);
    const targetHeight = Math.round(SLAB_LOGICAL_HEIGHT * dpr);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const width = SLAB_LOGICAL_WIDTH;
    const height = SLAB_LOGICAL_HEIGHT;
    ctx.clearRect(0, 0, width, height);

    // Warm ceramic slab surface
    const grad = ctx.createRadialGradient(width * 0.45, height * 0.4, 20, width * 0.5, height * 0.5, width * 0.65);
    grad.addColorStop(0, '#fcfaf5');
    grad.addColorStop(1, '#ebe4d6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const blendFactor = Math.min(1, mixProgress / 100);
    const mixedHex = targetMix?.hex ?? baseMixHex ?? '#d6d3d1';

    // Base puddle if already stirred or iteratively mixing
    if (baseMixHex || (targetMix && mixProgress > 0)) {
      const puddleColor = baseMixHex
        ? interpolateHex(baseMixHex, mixedHex, blendFactor)
        : mixedHex;
      const alpha = baseMixHex ? 0.92 : Math.min(0.95, blendFactor * 1.15);
      const radius = 56 + Math.min(dabs.length, 6) * 8 + blendFactor * 36;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = puddleColor;
      ctx.beginPath();
      ctx.ellipse(width * 0.5, height * 0.5, radius * 1.18, radius * 0.94, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Swirl ribbons produced by palette knife
    if (swirlsRef.current.length > 0 && mixProgress < 100) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - blendFactor * 0.85);
      ctx.lineCap = 'round';
      for (const seg of swirlsRef.current) {
        ctx.strokeStyle = seg.color;
        ctx.lineWidth = seg.width;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Unmixed pigment dabs shrink & dissolve into center as mixProgress increases
    const dabAlpha = Math.max(0, 1 - blendFactor * 1.05);
    if (dabAlpha > 0.02) {
      for (const dab of dabs) {
        const pigment = PIGMENTS[dab.pigmentId];
        const px = (dab.x + (0.5 - dab.x) * blendFactor * 0.7) * width;
        const py = (dab.y + (0.5 - dab.y) * blendFactor * 0.7) * height;
        const r = Math.max(8, (22 - blendFactor * 10));

        ctx.save();
        ctx.globalAlpha = dabAlpha;
        ctx.fillStyle = pigment.hex;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.stroke();
        ctx.restore();
      }
    }

    // Palette knife cursor visual when actively dragging
    if (knifePos && mixProgress < 100 && hasPaint) {
      ctx.save();
      ctx.translate(knifePos.x, knifePos.y);
      ctx.rotate(-0.45);
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(30, -7);
      ctx.lineTo(34, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }, [dabs, baseMixHex, targetMix, mixProgress, knifePos, hasPaint]);

  const toCanvasCoords = (event: PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: event.clientX, y: event.clientY };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? SLAB_LOGICAL_WIDTH / rect.width : 1;
    const scaleY = rect.height > 0 ? SLAB_LOGICAL_HEIGHT / rect.height : 1;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!hasPaint || mixProgress >= 100) return;
    draggingRef.current = true;
    const pt = toCanvasCoords(event);
    lastPosRef.current = pt;
    setKnifePos(pt);
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current || !hasPaint || mixProgress >= 100) return;
    const pt = toCanvasCoords(event);
    const prev = lastPosRef.current;
    if (prev) {
      const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
      if (dist > 1) {
        const sampleDab = dabs[swirlsRef.current.length % Math.max(1, dabs.length)];
        const ribbonColor = sampleDab
          ? PIGMENTS[sampleDab.pigmentId].hex
          : targetMix?.hex ?? baseMixHex ?? '#94a3b8';

        swirlsRef.current = [
          ...swirlsRef.current.slice(-70),
          { x1: prev.x, y1: prev.y, x2: pt.x, y2: pt.y, color: ribbonColor, width: 12 },
        ];
        // ~520px of stirring completes 0 -> 100% smoothly
        onProgressDelta(Math.max(4, Math.min(28, (dist / 520) * 100)));
      }
    }
    lastPosRef.current = pt;
    setKnifePos(pt);
  };

  const handlePointerEnd = () => {
    draggingRef.current = false;
    lastPosRef.current = null;
    setKnifePos(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!hasPaint || mixProgress >= 100) return;
    if (
      event.key === ' ' ||
      event.key === 'Space' ||
      event.key === 'Enter' ||
      event.key.startsWith('Arrow')
    ) {
      event.preventDefault();
      onProgressDelta(20);
    }
  };

  const canQuickMix = hasPaint && mixProgress < 100;

  return (
    <div className="cz-slab-wrapper">
      <div className="cz-slab-header">
        <span>
          {locale === 'id' ? 'Tetes cat:' : 'Paint dabs:'} <strong>{dabs.length}/{MAX_DABS}</strong>
        </span>
        <div
          className="cz-slab-progress-bar"
          aria-label={locale === 'id' ? 'Progres adukan' : 'Mix progress'}
        >
          <div
            className="cz-slab-progress-fill"
            style={{ width: `${Math.min(100, Math.round(mixProgress))}%` }}
          />
        </div>
        <span>{Math.min(100, Math.round(mixProgress))}%</span>
      </div>

      <div className="cz-slab-stage">
        <canvas
          ref={canvasRef}
          width={SLAB_LOGICAL_WIDTH}
          height={SLAB_LOGICAL_HEIGHT}
          tabIndex={0}
          aria-label={
            locale === 'id'
              ? 'Kanvas palet campur cat — geser atau tekan Spasi untuk mengaduk'
              : 'Paint mixing slab canvas — drag or press Space to stir'
          }
          data-testid="mixing-slab-canvas"
          className="cz-slab-canvas"
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        />
        {!hasPaint && (
          <div className="cz-slab-empty-hint">
            {locale === 'id'
              ? 'Pilih warna cat di sebelah kiri untuk mulai meneteskan ke palet!'
              : 'Tap paint tubes on the left to squeeze drops onto the ceramic slab!'}
          </div>
        )}
      </div>

      <div className="cz-slab-controls">
        <button
          type="button"
          className="cz-btn-primary"
          disabled={!canQuickMix}
          onClick={onQuickMix}
        >
          {isStirringMode
            ? locale === 'id'
              ? 'Quick Mix (Lanjutkan Aduk)'
              : 'Quick Mix (Finish)'
            : locale === 'id'
              ? 'Quick Mix (Aduk Cepat)'
              : 'Quick Mix'}
        </button>
        <button
          type="button"
          className="cz-btn-ghost"
          disabled={!hasPaint}
          onClick={onWipe}
        >
          {locale === 'id' ? 'Bersihkan Palet (Wipe Slab)' : 'Wipe Slab'}
        </button>
      </div>
    </div>
  );
}
