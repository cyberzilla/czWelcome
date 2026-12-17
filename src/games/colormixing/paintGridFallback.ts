import { hexToRgb, oklabDeltaE, rgbToHex, rgbToOklab } from './colorSpace';
import type { PaintSimulation, PaintStats } from './paintSimTypes';
import type { SpectralBands } from './pigments';

const BAND_TO_R: SpectralBands = [0.04, 0.01, 0.0, 0.04, 0.24, 0.34, 0.33];
const BAND_TO_G: SpectralBands = [0.01, 0.04, 0.22, 0.44, 0.24, 0.04, 0.01];
const BAND_TO_B: SpectralBands = [0.46, 0.38, 0.14, 0.02, 0.0, 0.0, 0.0];

function srgbToLinear(c: number): number {
  const n = Math.max(0, Math.min(1, c / 255));
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
}

function linearToSrgbByte(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, s)) * 255);
}

export function hexToSpectralApprox(hex: string): SpectralBands {
  const [sr, sg, sb] = hexToRgb(hex);
  const lr = srgbToLinear(sr);
  const lg = srgbToLinear(sg);
  const lb = srgbToLinear(sb);
  const clampBand = (v: number) => Math.max(0.012, Math.min(0.985, v));
  return [
    clampBand(lb),
    clampBand(lb * 0.92 + lg * 0.08),
    clampBand(lg * 0.68 + lb * 0.32),
    clampBand(lg),
    clampBand(lr * 0.36 + lg * 0.64),
    clampBand(lr * 0.92 + lg * 0.08),
    clampBand(lr),
  ];
}

function spectralToLinearRgb(buf: Float32Array, offset: number): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let k = 0; k < 7; k++) {
    const v = buf[offset + k];
    r += v * BAND_TO_R[k];
    g += v * BAND_TO_G[k];
    b += v * BAND_TO_B[k];
  }
  return [Math.max(0, Math.min(1, r)), Math.max(0, Math.min(1, g)), Math.max(0, Math.min(1, b))];
}

function rToKs(r: number): number {
  const c = Math.max(0.008, Math.min(0.992, r));
  return ((1 - c) * (1 - c)) / (2 * c);
}

function ksToR(ks: number): number {
  const k = Math.max(0, ks);
  return Math.max(0, Math.min(1, 1 + k - Math.sqrt(k * k + 2 * k)));
}

function kmMixBand(c1: number, c2: number, t: number): number {
  return ksToR(rToKs(c1) * (1 - t) + rToKs(c2) * t);
}

export function createPaintGridSimulation(width = 72, height = 54): PaintSimulation {
  const count = width * height;
  // Stride 8 per cell: 7 spectral reflectance bands (440..645nm) + paint thickness alpha (slot 7)
  let bufA = new Float32Array(count * 8);
  let bufB = new Float32Array(count * 8);

  const splatDab = (
    nx: number,
    ny: number,
    hex: string,
    radius = 0.11,
    spectral?: SpectralBands,
  ) => {
    const bands = spectral ?? hexToSpectralApprox(hex);
    const cx = nx * width;
    const cy = ny * height;
    const rPx = Math.max(2, radius * Math.min(width, height));

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > rPx) continue;
        const rNorm = dist / rPx;
        const dome = Math.pow(Math.max(0, 1 - rNorm * rNorm), 1.15);
        const idx = (y * width + x) * 8;
        const oldAlpha = bufA[idx + 7];
        if (oldAlpha < 0.02) {
          for (let k = 0; k < 7; k++) {
            bufA[idx + k] = bands[k];
          }
          bufA[idx + 7] = Math.min(1, dome);
        } else {
          const blendT = Math.min(0.92, 0.28 + 0.64 * dome);
          for (let k = 0; k < 7; k++) {
            bufA[idx + k] = kmMixBand(bufA[idx + k], bands[k], blendT);
          }
          bufA[idx + 7] = Math.min(1, Math.max(oldAlpha, dome));
        }
      }
    }
  };

  const smearStroke = (x0: number, y0: number, x1: number, y1: number, radius = 0.1) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) return;

    const dirX = dx / len;
    const dirY = dy / len;
    const rPx = Math.max(2.5, radius * Math.min(width, height));
    const px0 = x0 * width;
    const py0 = y0 * height;
    const px1 = x1 * width;
    const py1 = y1 * height;
    const segDx = px1 - px0;
    const segDy = py1 - py0;
    const segLenSq = Math.max(1e-5, segDx * segDx + segDy * segDy);

    bufB.set(bufA);

    const avgKsBands = new Float32Array(7);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tProj = Math.max(0, Math.min(1, ((x - px0) * segDx + (y - py0) * segDy) / segLenSq));
        const nearX = px0 + segDx * tProj;
        const nearY = py0 + segDy * tProj;
        const dist = Math.hypot(x - nearX, y - nearY);
        if (dist > rPx) continue;

        const edgeT = Math.min(1, dist / rPx);
        const brush = edgeT < 0.5 ? 1 : Math.pow(1 - (edgeT - 0.5) / 0.5, 0.72);
        const pullPx1 = Math.min(rPx * 1.65, Math.max(2.5, len * width * 1.05));
        const pullPx2 = Math.min(rPx * 2.8, Math.max(4.5, len * width * 1.85));
        const sx1 = Math.max(0, Math.min(width - 1, Math.round(x - dirX * pullPx1 * brush)));
        const sy1 = Math.max(0, Math.min(height - 1, Math.round(y - dirY * pullPx1 * brush)));
        const sx2 = Math.max(0, Math.min(width - 1, Math.round(x - dirX * pullPx2 * brush)));
        const sy2 = Math.max(0, Math.min(height - 1, Math.round(y - dirY * pullPx2 * brush)));

        const nIdx = (sy1 * width + sx1) * 8;
        const farIdx = (sy2 * width + sx2) * 8;
        const curIdx = (y * width + x) * 8;

        // Accumulate true optical K/S ratios across neighbors so subtractive pigments never wash out
        avgKsBands.fill(0);
        let sumA = 0;
        let wTotal = 0;
        let sampleSlots = 0;

        for (let oy = -2; oy <= 2; oy += 1) {
          for (let ox = -2; ox <= 2; ox += 1) {
            if (Math.abs(ox) === 2 && Math.abs(oy) === 2) continue;
            const nx = Math.max(0, Math.min(width - 1, sx1 + ox * 2));
            const ny = Math.max(0, Math.min(height - 1, sy1 + oy * 2));
            const kIdx = (ny * width + nx) * 8;
            const alpha = bufA[kIdx + 7];
            if (alpha <= 0.01) continue;
            const centerBoost = ox === 0 && oy === 0 ? 1.5 : Math.abs(ox) <= 1 && Math.abs(oy) <= 1 ? 1.05 : 0.7;
            const w = alpha * centerBoost;
            for (let k = 0; k < 7; k++) {
              avgKsBands[k] += rToKs(bufA[kIdx + k]) * w;
            }
            sumA += alpha;
            wTotal += w;
            sampleSlots++;
          }
        }

        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const nx = Math.max(0, Math.min(width - 1, x + ox * 3));
            const ny = Math.max(0, Math.min(height - 1, y + oy * 3));
            const kIdx = (ny * width + nx) * 8;
            const alpha = bufA[kIdx + 7];
            if (alpha <= 0.01) continue;
            const w = alpha * 0.85;
            for (let k = 0; k < 7; k++) {
              avgKsBands[k] += rToKs(bufA[kIdx + k]) * w;
            }
            sumA += alpha;
            wTotal += w;
            sampleSlots++;
          }
        }

        const farAlpha = bufA[farIdx + 7];
        if (farAlpha > 0.01) {
          const fw = farAlpha * 1.6;
          for (let k = 0; k < 7; k++) {
            avgKsBands[k] += rToKs(bufA[farIdx + k]) * fw;
          }
          wTotal += fw;
        }

        const curA = bufA[curIdx + 7];
        const srcA = bufA[nIdx + 7];
        if (wTotal <= 0.001 && curA <= 0.01) continue;

        const meanNeighborA = sampleSlots > 0 ? sumA / sampleSlots : srcA;
        const advectA = Math.min(
          1,
          curA * (1 - 0.25 * brush) + Math.max(srcA, farAlpha * 0.9, meanNeighborA) * 0.35 * brush,
        );

        if (curA <= 0.01 && wTotal > 0.01) {
          for (let k = 0; k < 7; k++) {
            bufB[curIdx + k] = ksToR(avgKsBands[k] / wTotal);
          }
          bufB[curIdx + 7] = Math.min(1, Math.max(0.08, advectA));
        } else if (wTotal > 0.01) {
          const blendT = Math.min(0.95, 0.5 + 0.45 * brush);
          for (let k = 0; k < 7; k++) {
            const ksMixed = rToKs(bufA[curIdx + k]) * (1 - blendT) + (avgKsBands[k] / wTotal) * blendT;
            bufB[curIdx + k] = ksToR(ksMixed);
          }
          bufB[curIdx + 7] = advectA;
        }
      }
    }

    const tmp = bufA;
    bufA = bufB;
    bufB = tmp;
  };

  const tossHalf = () => {
    for (let i = 0; i < count; i++) {
      const idx = i * 8;
      bufA[idx + 7] *= 0.5;
      if (bufA[idx + 7] < 0.04) {
        bufA[idx + 7] = 0;
      }
    }
  };

  const clear = () => {
    bufA.fill(0);
    bufB.fill(0);
  };

  const render = (canvas: HTMLCanvasElement) => {
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const grad = ctx.createRadialGradient(w * 0.45, h * 0.4, 20, w * 0.5, h * 0.5, w * 0.65);
    grad.addColorStop(0, '#fcfaf5');
    grad.addColorStop(1, '#eae3d4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const cellW = w / width;
    const cellH = h / height;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 8;
        const alpha = bufA[idx + 7];
        if (alpha <= 0.03) continue;

        const [lr, lg, lb] = spectralToLinearRgb(bufA, idx);
        const r = linearToSrgbByte(lr);
        const g = linearToSrgbByte(lg);
        const b = linearToSrgbByte(lb);

        const xNext = Math.min(width - 1, x + 1);
        const yNext = Math.min(height - 1, y + 1);
        const hDx = bufA[(y * width + xNext) * 8 + 7] - alpha;
        const hDy = bufA[(yNext * width + x) * 8 + 7] - alpha;
        const highlight = Math.max(-22, Math.min(28, -(hDx + hDy) * 65));

        const pr = Math.max(0, Math.min(255, Math.round(r + highlight)));
        const pg = Math.max(0, Math.min(255, Math.round(g + highlight)));
        const pb = Math.max(0, Math.min(255, Math.round(b + highlight)));

        ctx.fillStyle = `rgba(${pr},${pg},${pb},${Math.min(1, alpha * 1.15).toFixed(2)})`;
        ctx.fillRect(x * cellW, y * cellH, Math.ceil(cellW + 0.5), Math.ceil(cellH + 0.5));
      }
    }
  };

  const sampleStats = (): PaintStats => {
    let activeCount = 0;
    let totalMass = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    for (let i = 0; i < count; i++) {
      const idx = i * 8;
      const a = bufA[idx + 7];
      if (a <= 0.06) continue;
      activeCount++;
      totalMass += a;
      const [lr, lg, lb] = spectralToLinearRgb(bufA, idx);
      sumR += lr * a;
      sumG += lg * a;
      sumB += lb * a;
    }

    if (activeCount === 0 || totalMass <= 0.01) {
      return {
        hasPaint: false,
        coverage: 0,
        totalMass: 0,
        uniformity: 0,
        averageHex: null,
      };
    }

    const avgR = linearToSrgbByte(sumR / totalMass);
    const avgG = linearToSrgbByte(sumG / totalMass);
    const avgB = linearToSrgbByte(sumB / totalMass);
    const averageHex = rgbToHex([avgR, avgG, avgB]);
    const avgLab = rgbToOklab([avgR, avgG, avgB]);

    let weightedDelta = 0;
    for (let i = 0; i < count; i++) {
      const idx = i * 8;
      const a = bufA[idx + 7];
      if (a <= 0.06) continue;
      const [lr, lg, lb] = spectralToLinearRgb(bufA, idx);
      const lab = rgbToOklab([
        linearToSrgbByte(lr),
        linearToSrgbByte(lg),
        linearToSrgbByte(lb),
      ]);
      weightedDelta += oklabDeltaE(lab, avgLab) * a;
    }

    const meanDelta = weightedDelta / totalMass;
    const uniformity = Math.max(0, Math.min(100, Math.round((1 - meanDelta / 0.22) * 100)));

    return {
      hasPaint: true,
      coverage: activeCount / count,
      totalMass,
      uniformity,
      averageHex,
    };
  };

  return {
    backend: 'grid2d',
    splatDab,
    smearStroke,
    tossHalf,
    clear,
    render,
    sampleStats,
    dispose: () => {
      clear();
    },
  };
}
