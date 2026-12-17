import { hexToRgb, oklabDeltaE, rgbToHex, rgbToOklab } from './colorSpace';
import type { PaintSimulation, PaintStats } from './paintSimTypes';

function srgbToLinear(c: number): number {
  const n = Math.max(0, Math.min(1, c / 255));
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
}

function linearToSrgbByte(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, s)) * 255);
}

// Fast perceptual 3-channel Kubelka-Munk / geometric subtractive approximation:
// Uses K/S blending per RGB reflectance band with a slight green-bias guard for yellow+blue pairs
function kmBlendLinear(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number,
): [number, number, number] {
  const w1 = 1 - t;
  const w2 = t;
  const mixChannel = (c1: number, c2: number): number => {
    const a = Math.max(0.015, Math.min(0.985, c1));
    const b = Math.max(0.015, Math.min(0.985, c2));
    const ksA = ((1 - a) * (1 - a)) / (2 * a);
    const ksB = ((1 - b) * (1 - b)) / (2 * b);
    const ks = ksA * w1 + ksB * w2;
    return Math.max(0, Math.min(1, 1 + ks - Math.sqrt(ks * ks + 2 * ks)));
  };

  let outR = mixChannel(r1, r2);
  let outG = mixChannel(g1, g2);
  let outB = mixChannel(b1, b2);

  // Subtle subtractive cross-absorption boost so cobalt blue + cadmium yellow turns vivid green
  const crossYB = Math.min(r1, b2) + Math.min(b1, r2);
  if (crossYB > 0.15) {
    outG = Math.min(1, outG + crossYB * 0.18 * (1 - Math.abs(t - 0.5)));
    outR *= 1 - Math.min(0.35, crossYB * 0.25);
  }

  return [outR, outG, outB];
}

export function createPaintGridSimulation(width = 72, height = 54): PaintSimulation {
  const count = width * height;
  // RGBA channels: linear R, G, B, and paint thickness A (0..1)
  let bufA = new Float32Array(count * 4);
  let bufB = new Float32Array(count * 4);

  const splatDab = (nx: number, ny: number, hex: string, radius = 0.11) => {
    const [sr, sg, sb] = hexToRgb(hex);
    const lr = srgbToLinear(sr);
    const lg = srgbToLinear(sg);
    const lb = srgbToLinear(sb);

    const cx = nx * width;
    const cy = ny * height;
    const rPx = Math.max(2, radius * Math.min(width, height));

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > rPx) continue;
        const falloff = Math.pow(1 - dist / rPx, 0.55);
        const idx = (y * width + x) * 4;
        const oldAlpha = bufA[idx + 3];
        if (oldAlpha < 0.02) {
          bufA[idx] = lr;
          bufA[idx + 1] = lg;
          bufA[idx + 2] = lb;
          bufA[idx + 3] = Math.min(1, 0.9 * falloff + 0.15);
        } else {
          const blendT = Math.min(0.9, falloff * 0.85);
          const [mr, mg, mb] = kmBlendLinear(
            bufA[idx],
            bufA[idx + 1],
            bufA[idx + 2],
            lr,
            lg,
            lb,
            blendT,
          );
          bufA[idx] = mr;
          bufA[idx + 1] = mg;
          bufA[idx + 2] = mb;
          bufA[idx + 3] = Math.min(1, Math.max(oldAlpha, falloff));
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

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tProj = Math.max(0, Math.min(1, ((x - px0) * segDx + (y - py0) * segDy) / segLenSq));
        const nearX = px0 + segDx * tProj;
        const nearY = py0 + segDy * tProj;
        const dist = Math.hypot(x - nearX, y - nearY);
        if (dist > rPx) continue;

        const edgeT = Math.min(1, dist / rPx);
        const brush = edgeT < 0.45 ? 1 : Math.pow(1 - (edgeT - 0.45) / 0.55, 0.75);
        const pullPx1 = Math.min(rPx * 1.45, Math.max(2, len * width * 0.95));
        const pullPx2 = Math.min(rPx * 2.5, Math.max(3.5, len * width * 1.65));
        const sx1 = Math.max(0, Math.min(width - 1, Math.round(x - dirX * pullPx1 * brush)));
        const sy1 = Math.max(0, Math.min(height - 1, Math.round(y - dirY * pullPx1 * brush)));
        const sx2 = Math.max(0, Math.min(width - 1, Math.round(x - dirX * pullPx2 * brush)));
        const sy2 = Math.max(0, Math.min(height - 1, Math.round(y - dirY * pullPx2 * brush)));

        // Sample carried pigment upstream + local shear kernel underneath the flat blade
        const nIdx = (sy1 * width + sx1) * 4;
        const farIdx = (sy2 * width + sx2) * 4;
        const curIdx = (y * width + x) * 4;

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;
        let wTotal = 0;
        let sampleSlots = 0;

        for (let oy = -2; oy <= 2; oy += 1) {
          for (let ox = -2; ox <= 2; ox += 1) {
            if (Math.abs(ox) === 2 && Math.abs(oy) === 2) continue;
            const nx = Math.max(0, Math.min(width - 1, sx1 + ox));
            const ny = Math.max(0, Math.min(height - 1, sy1 + oy));
            const kIdx = (ny * width + nx) * 4;
            const alpha = bufA[kIdx + 3];
            if (alpha <= 0.01) continue;
            const centerBoost = ox === 0 && oy === 0 ? 1.5 : Math.abs(ox) <= 1 && Math.abs(oy) <= 1 ? 1.05 : 0.65;
            const w = alpha * centerBoost;
            sumR += bufA[kIdx] * w;
            sumG += bufA[kIdx + 1] * w;
            sumB += bufA[kIdx + 2] * w;
            sumA += alpha;
            wTotal += w;
            sampleSlots++;
          }
        }

        // Also fold local downstream/cross-blade paint so knife blade folds rims inward
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const nx = Math.max(0, Math.min(width - 1, x + ox * 2));
            const ny = Math.max(0, Math.min(height - 1, y + oy * 2));
            const kIdx = (ny * width + nx) * 4;
            const alpha = bufA[kIdx + 3];
            if (alpha <= 0.01) continue;
            const w = alpha * 0.75;
            sumR += bufA[kIdx] * w;
            sumG += bufA[kIdx + 1] * w;
            sumB += bufA[kIdx + 2] * w;
            sumA += alpha;
            wTotal += w;
            sampleSlots++;
          }
        }

        const farAlpha = bufA[farIdx + 3];
        if (farAlpha > 0.01) {
          const fw = farAlpha * 1.6;
          sumR += bufA[farIdx] * fw;
          sumG += bufA[farIdx + 1] * fw;
          sumB += bufA[farIdx + 2] * fw;
          wTotal += fw;
        }

        const curA = bufA[curIdx + 3];
        const srcA = bufA[nIdx + 3];
        if (wTotal <= 0.001 && curA <= 0.01) continue;

        const meanNeighborA = sampleSlots > 0 ? sumA / sampleSlots : srcA;
        const advectA = Math.min(
          1,
          curA * (1 - 0.25 * brush) + Math.max(srcA, farAlpha * 0.9, meanNeighborA) * 0.35 * brush,
        );

        if (curA <= 0.01 && wTotal > 0.01) {
          bufB[curIdx] = sumR / wTotal;
          bufB[curIdx + 1] = sumG / wTotal;
          bufB[curIdx + 2] = sumB / wTotal;
          bufB[curIdx + 3] = Math.min(1, Math.max(0.08, advectA));
        } else if (wTotal > 0.01) {
          const avgR = sumR / wTotal;
          const avgG = sumG / wTotal;
          const avgB = sumB / wTotal;
          const [mr, mg, mb] = kmBlendLinear(
            bufA[curIdx],
            bufA[curIdx + 1],
            bufA[curIdx + 2],
            avgR,
            avgG,
            avgB,
            Math.min(0.95, 0.5 + 0.45 * brush),
          );
          bufB[curIdx] = mr;
          bufB[curIdx + 1] = mg;
          bufB[curIdx + 2] = mb;
          bufB[curIdx + 3] = advectA;
        }
      }
    }

    const tmp = bufA;
    bufA = bufB;
    bufB = tmp;
  };

  const tossHalf = () => {
    for (let i = 0; i < count; i++) {
      const idx = i * 4;
      bufA[idx + 3] *= 0.5;
      if (bufA[idx + 3] < 0.04) {
        bufA[idx + 3] = 0;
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

    // Warm ceramic background
    const grad = ctx.createRadialGradient(w * 0.45, h * 0.4, 20, w * 0.5, h * 0.5, w * 0.65);
    grad.addColorStop(0, '#fcfaf5');
    grad.addColorStop(1, '#eae3d4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const cellW = w / width;
    const cellH = h / height;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const alpha = bufA[idx + 3];
        if (alpha <= 0.03) continue;

        const r = linearToSrgbByte(bufA[idx]);
        const g = linearToSrgbByte(bufA[idx + 1]);
        const b = linearToSrgbByte(bufA[idx + 2]);

        // Simple 2D impasto bevel highlight from local height gradient
        const xNext = Math.min(width - 1, x + 1);
        const yNext = Math.min(height - 1, y + 1);
        const hDx = bufA[(y * width + xNext) * 4 + 3] - alpha;
        const hDy = bufA[(yNext * width + x) * 4 + 3] - alpha;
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
      const idx = i * 4;
      const a = bufA[idx + 3];
      if (a <= 0.06) continue;
      activeCount++;
      totalMass += a;
      sumR += bufA[idx] * a;
      sumG += bufA[idx + 1] * a;
      sumB += bufA[idx + 2] * a;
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
      const idx = i * 4;
      const a = bufA[idx + 3];
      if (a <= 0.06) continue;
      const lab = rgbToOklab([
        linearToSrgbByte(bufA[idx]),
        linearToSrgbByte(bufA[idx + 1]),
        linearToSrgbByte(bufA[idx + 2]),
      ]);
      weightedDelta += oklabDeltaE(lab, avgLab) * a;
    }

    const meanDelta = weightedDelta / totalMass;
    // meanDelta = 0 -> 100% uniform; meanDelta >= 0.22 -> ~0% uniform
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
