import type { CursorPetCoat } from '../../core/types';
import { buildTaperedRibbonGeometry, clampNumber } from './cursorStyles';

export type Rgb = [number, number, number];

export interface EffectRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  now: number;
  dtMs: number;
  dt: number;
  pointerX: number;
  pointerY: number;
  pointerInside: boolean;
  pointerDown: boolean;
  hoveringInteractive: boolean;
  scale: number;
  alphaFactor: number;
  rgb: Rgb;
  hiRgb: Rgb;
  effectiveTheme: 'light' | 'dark';
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clampNumber(alpha, 0, 1).toFixed(3)})`;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clampNumber(t, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

export function drawFourPointStar(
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

function complementaryCoolRgb(rgb: Rgb): Rgb {
  // Rotate channel mix gently toward cool cyan/violet without harsh clamping
  return [
    Math.round(rgb[0] * 0.45 + rgb[2] * 0.55),
    Math.round(rgb[1] * 0.65 + rgb[2] * 0.35),
    Math.round(Math.min(255, rgb[2] * 0.55 + 115)),
  ];
}

/* -------------------------------------------------------------------------- */
/* 1. PIXEL TRAIL GRID                                                        */
/* -------------------------------------------------------------------------- */

interface PixelCell {
  gx: number;
  gy: number;
  heat: number;
}

export class PixelTrailEngine {
  private cells = new Map<string, PixelCell>();
  private lastGx: number | null = null;
  private lastGy: number | null = null;

  reset() {
    this.cells.clear();
    this.lastGx = null;
    this.lastGy = null;
  }

  onMove(x: number, y: number, scale: number) {
    const step = Math.max(5, Math.round(9 * scale));
    const gx = Math.floor(x / step);
    const gy = Math.floor(y / step);
    if (this.lastGx === null || this.lastGy === null) {
      this.cells.set(`${gx},${gy}`, { gx, gy, heat: 1 });
      this.lastGx = gx;
      this.lastGy = gy;
      return;
    }

    const dx = Math.abs(gx - this.lastGx);
    const dy = Math.abs(gy - this.lastGy);
    const sx = this.lastGx < gx ? 1 : -1;
    const sy = this.lastGy < gy ? 1 : -1;
    let err = dx - dy;
    let cx = this.lastGx;
    let cy = this.lastGy;
    let guard = 0;

    while (guard < 80) {
      this.cells.set(`${cx},${cy}`, { gx: cx, gy: cy, heat: 1 });
      if (cx === gx && cy === gy) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cy += sy;
      }
      guard += 1;
    }
    this.lastGx = gx;
    this.lastGy = gy;
  }

  render(rc: EffectRenderContext): boolean {
    const step = Math.max(5, Math.round(9 * rc.scale));
    const size = Math.max(3, step - 1);
    const decay = Math.pow(0.92, rc.dt);

    // Subtle localized micro-grid patch right around active pointer
    if (rc.pointerInside) {
      const cgx = Math.floor(rc.pointerX / step);
      const cgy = Math.floor(rc.pointerY / step);
      const patchRadius = 4;
      const gridColor = rc.effectiveTheme === 'light' ? 'rgba(15,23,42,' : 'rgba(255,255,255,';
      for (let ox = -patchRadius; ox <= patchRadius; ox++) {
        for (let oy = -patchRadius; oy <= patchRadius; oy++) {
          const dist = Math.hypot(ox, oy);
          if (dist > patchRadius + 0.4) continue;
          const a = (1 - dist / (patchRadius + 0.5)) * 0.14 * rc.alphaFactor;
          rc.ctx.strokeStyle = `${gridColor}${a.toFixed(3)})`;
          rc.ctx.lineWidth = 1;
          rc.ctx.strokeRect((cgx + ox) * step + 0.5, (cgy + oy) * step + 0.5, size - 1, size - 1);
        }
      }
    }

    for (const [key, cell] of this.cells) {
      const color = cell.heat > 0.65 ? mixRgb(rc.rgb, rc.hiRgb, (cell.heat - 0.65) / 0.35) : rc.rgb;
      rc.ctx.fillStyle = rgba(color, cell.heat * 0.88 * rc.alphaFactor);
      rc.ctx.fillRect(cell.gx * step, cell.gy * step, size, size);
      cell.heat *= decay;
      if (cell.heat < 0.025) {
        this.cells.delete(key);
      }
    }

    return this.cells.size > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 2. TEXT FLAG TICKER                                                        */
/* -------------------------------------------------------------------------- */

interface PathSample {
  x: number;
  y: number;
  time: number;
  dist: number;
}

export class TextFlagEngine {
  private samples: PathSample[] = [];
  private totalDist = 0;

  reset() {
    this.samples.length = 0;
    this.totalDist = 0;
  }

  onMove(x: number, y: number, now: number) {
    const last = this.samples[0];
    if (!last) {
      this.samples.unshift({ x, y, time: now, dist: 0 });
      return;
    }
    const d = Math.hypot(x - last.x, y - last.y);
    if (d < 4) return;
    const steps = Math.min(8, Math.ceil(d / 6));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = last.x + (x - last.x) * t;
      const sy = last.y + (y - last.y) * t;
      const prev = this.samples[0];
      const seg = Math.hypot(sx - prev.x, sy - prev.y);
      this.totalDist += seg;
      this.samples.unshift({ x: sx, y: sy, time: now, dist: this.totalDist });
    }
    if (this.samples.length > 96) {
      this.samples.length = 96;
    }
  }

  render(rc: EffectRenderContext, rawText: string): boolean {
    const holdMs = 1550;
    while (
      this.samples.length > 0 &&
      rc.now - this.samples[this.samples.length - 1].time > holdMs
    ) {
      this.samples.pop();
    }
    if (this.samples.length < 3) return this.samples.length > 0;

    const head = this.samples[0];
    const tail = this.samples[this.samples.length - 1];

    rc.ctx.save();
    // Subtle continuous curved baseline rule
    rc.ctx.beginPath();
    rc.ctx.moveTo(this.samples[0].x, this.samples[0].y);
    for (let i = 1; i < this.samples.length; i++) {
      rc.ctx.lineTo(this.samples[i].x, this.samples[i].y);
    }
    rc.ctx.strokeStyle = rgba(rc.hiRgb, 0.24 * rc.alphaFactor);
    rc.ctx.lineWidth = 1;
    rc.ctx.stroke();

    const label = `${(rawText.trim() || 'czWelcome').toUpperCase()} / `;
    const fontSize = Math.round(clampNumber(12 * rc.scale, 10, 20));
    const charStep = fontSize * 0.72;
    const maxTapeArc = Math.min(340 * rc.scale, Math.max(0, head.dist - tail.dist));
    const glyphCount = Math.floor(maxTapeArc / charStep);
    const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [15, 23, 42] : [244, 244, 246];

    rc.ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    rc.ctx.textAlign = 'center';
    rc.ctx.textBaseline = 'bottom';

    let idxCursor = 0;
    for (let g = 0; g < glyphCount && g < 44; g++) {
      const targetArc = head.dist - (g * charStep + 14 * rc.scale);
      while (
        idxCursor + 1 < this.samples.length &&
        this.samples[idxCursor + 1].dist > targetArc
      ) {
        idxCursor += 1;
      }
      const p0 = this.samples[idxCursor];
      const p1 = this.samples[Math.min(this.samples.length - 1, idxCursor + 1)];
      if (!p0 || !p1) break;
      const span = Math.max(0.001, p0.dist - p1.dist);
      const frac = clampNumber((p0.dist - targetArc) / span, 0, 1);
      const gx = p0.x + (p1.x - p0.x) * frac;
      const gy = p0.y + (p1.y - p0.y) * frac;

      let angle = Math.atan2(p0.y - p1.y, p0.x - p1.x);
      // Keep characters strictly upright regardless of drag direction
      if (angle > Math.PI * 0.5 || angle < -Math.PI * 0.5) {
        angle += Math.PI;
      }

      const ageFade = clampNumber(1 - (rc.now - p0.time) / holdMs, 0, 1);
      const tailFade = clampNumber(1 - g / Math.max(1, glyphCount), 0, 1);
      const alpha = Math.min(ageFade, 0.35 + tailFade * 0.65) * rc.alphaFactor;
      const ch = label[g % label.length];
      if (ch !== ' ') {
        const glyphColor = g < 3 ? mixRgb(rc.rgb, neutralColor, g / 3) : neutralColor;
        rc.ctx.save();
        rc.ctx.translate(gx, gy);
        rc.ctx.rotate(angle);
        rc.ctx.fillStyle = rgba(glyphColor, alpha);
        rc.ctx.fillText(ch, 0, -4 * rc.scale);
        rc.ctx.restore();
      }
    }

    rc.ctx.restore();
    return this.samples.length > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 3. DOT CHAIN & DISTANCE RULER                                              */
/* -------------------------------------------------------------------------- */

interface ChainDot {
  x: number;
  y: number;
  time: number;
  nx: number;
  ny: number;
  tickLabel: string | null;
}

export class DotChainEngine {
  private dots: ChainDot[] = [];
  private lastX: number | null = null;
  private lastY: number | null = null;
  private accumDist = 0;
  private totalPx = 0;
  private nextTickPx = 100;

  reset() {
    this.dots.length = 0;
    this.lastX = null;
    this.lastY = null;
    this.accumDist = 0;
    this.totalPx = 0;
    this.nextTickPx = 100;
  }

  onMove(x: number, y: number, now: number, scale: number) {
    if (this.lastX === null || this.lastY === null) {
      this.lastX = x;
      this.lastY = y;
      return;
    }
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    const spacing = Math.max(5, 7 * scale);
    const inv = 1 / dist;
    const ux = dx * inv;
    const uy = dy * inv;
    const nx = -uy;
    const ny = ux;

    let walked = 0;
    while (walked + (spacing - this.accumDist) <= dist) {
      walked += spacing - this.accumDist;
      this.accumDist = 0;
      const px = this.lastX + ux * walked;
      const py = this.lastY + uy * walked;
      this.totalPx += spacing;
      let tickLabel: string | null = null;
      if (this.totalPx >= this.nextTickPx) {
        tickLabel = `${Math.round(this.nextTickPx / 100) * 100}`;
        this.nextTickPx += 100;
      }
      this.dots.push({ x: px, y: py, time: now, nx, ny, tickLabel });
      if (this.dots.length > 72) {
        this.dots.shift();
      }
    }
    this.accumDist += dist - walked;
    this.lastX = x;
    this.lastY = y;
  }

  render(rc: EffectRenderContext): boolean {
    const fadeMs = 1200;
    while (this.dots.length > 0 && rc.now - this.dots[0].time > fadeMs) {
      this.dots.shift();
    }

    const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [15, 23, 42] : [255, 255, 255];
    rc.ctx.save();

    for (const d of this.dots) {
      const life = 1 - (rc.now - d.time) / fadeMs;
      const a = life * rc.alphaFactor;
      if (d.tickLabel) {
        rc.ctx.strokeStyle = rgba(rc.rgb, a * 0.9);
        rc.ctx.lineWidth = 1.3;
        rc.ctx.beginPath();
        rc.ctx.moveTo(d.x - d.nx * 5 * rc.scale, d.y - d.ny * 5 * rc.scale);
        rc.ctx.lineTo(d.x + d.nx * 5 * rc.scale, d.y + d.ny * 5 * rc.scale);
        rc.ctx.stroke();

        rc.ctx.font = `600 ${Math.round(10 * rc.scale)}px ui-monospace, SFMono-Regular, monospace`;
        rc.ctx.fillStyle = rgba(neutralColor, a * 0.8);
        rc.ctx.fillText(d.tickLabel, d.x + d.nx * 10 * rc.scale, d.y + d.ny * 10 * rc.scale + 3);
      } else {
        rc.ctx.beginPath();
        rc.ctx.arc(d.x, d.y, 1.7 * rc.scale, 0, Math.PI * 2);
        rc.ctx.fillStyle = rgba(neutralColor, a * 0.88);
        rc.ctx.fill();
      }
    }

    if (rc.pointerInside) {
      // Custom signal tip dot + distance readout
      rc.ctx.beginPath();
      rc.ctx.arc(rc.pointerX, rc.pointerY, 3.8 * rc.scale, 0, Math.PI * 2);
      rc.ctx.fillStyle = rgba(rc.rgb, 0.95 * rc.alphaFactor);
      rc.ctx.fill();

      rc.ctx.font = `600 ${Math.round(10 * rc.scale)}px ui-monospace, SFMono-Regular, monospace`;
      rc.ctx.fillStyle = rgba(neutralColor, 0.85 * rc.alphaFactor);
      rc.ctx.fillText(
        `${Math.round(this.totalPx)} px`,
        rc.pointerX + 10 * rc.scale,
        rc.pointerY - 8 * rc.scale,
      );
    }

    rc.ctx.restore();
    return this.dots.length > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 4. CODE TEXT HEAT MATRIX                                                   */
/* -------------------------------------------------------------------------- */

interface HeatGlyphCell {
  gx: number;
  gy: number;
  heat: number;
  seed: number;
}

const HEAT_DENSE_CHARS = '{}[]?/+*#=&%';
const HEAT_SPARSE_CHARS = '.,:;-`';

export class TextHeatEngine {
  private cells = new Map<string, HeatGlyphCell>();

  reset() {
    this.cells.clear();
  }

  onMove(x: number, y: number, scale: number) {
    const cellPx = Math.round(clampNumber(14 * scale, 11, 22));
    const reach = 96 * scale;
    const radCells = Math.ceil(reach / cellPx);
    const cgx = Math.floor(x / cellPx);
    const cgy = Math.floor(y / cellPx);

    for (let ox = -radCells; ox <= radCells; ox++) {
      for (let oy = -radCells; oy <= radCells; oy++) {
        const gx = cgx + ox;
        const gy = cgy + oy;
        const cx = (gx + 0.5) * cellPx;
        const cy = (gy + 0.5) * cellPx;
        const d = Math.hypot(cx - x, cy - y);
        if (d > reach) continue;
        const gain = Math.pow(1 - d / reach, 1.7);
        const key = `${gx},${gy}`;
        const prev = this.cells.get(key);
        const heat = Math.min(1, Math.max(prev ? prev.heat : 0, gain));
        this.cells.set(key, {
          gx,
          gy,
          heat,
          seed: prev ? prev.seed : Math.abs((gx * 73856093) ^ (gy * 19349663)),
        });
      }
    }
  }

  render(rc: EffectRenderContext): boolean {
    const cellPx = Math.round(clampNumber(14 * rc.scale, 11, 22));
    const decay = Math.pow(0.935, rc.dt);
    const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [51, 65, 85] : [186, 194, 208];

    rc.ctx.save();
    rc.ctx.font = `600 ${Math.round(cellPx * 0.85)}px ui-monospace, SFMono-Regular, monospace`;
    rc.ctx.textAlign = 'center';
    rc.ctx.textBaseline = 'middle';

    for (const [key, cell] of this.cells) {
      const ch =
        cell.heat > 0.45
          ? HEAT_DENSE_CHARS[(cell.seed + Math.floor(cell.heat * 7)) % HEAT_DENSE_CHARS.length]
          : HEAT_SPARSE_CHARS[(cell.seed + Math.floor(cell.heat * 5)) % HEAT_SPARSE_CHARS.length];
      const color =
        cell.heat > 0.55
          ? mixRgb(neutralColor, rc.rgb, (cell.heat - 0.55) / 0.45)
          : neutralColor;
      rc.ctx.fillStyle = rgba(color, cell.heat * 0.9 * rc.alphaFactor);
      rc.ctx.fillText(ch, (cell.gx + 0.5) * cellPx, (cell.gy + 0.5) * cellPx);

      cell.heat *= decay;
      if (cell.heat < 0.035) {
        this.cells.delete(key);
      }
    }

    if (rc.pointerInside) {
      const text = `x ${String(Math.round(rc.pointerX)).padStart(4, '0')} y ${String(Math.round(rc.pointerY)).padStart(4, '0')}`;
      rc.ctx.font = `600 10px ui-monospace, SFMono-Regular, monospace`;
      const boxW = rc.ctx.measureText(text).width + 12;
      const bx = rc.pointerX - boxW * 0.5;
      const by = rc.pointerY - 11;
      rc.ctx.fillStyle = rc.effectiveTheme === 'light' ? 'rgba(255,255,255,0.88)' : 'rgba(13,17,26,0.88)';
      rc.ctx.fillRect(bx, by, boxW, 20);
      rc.ctx.strokeStyle = rgba(rc.rgb, 0.75 * rc.alphaFactor);
      rc.ctx.lineWidth = 1;
      rc.ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, 19);
      rc.ctx.fillStyle = rgba(rc.rgb, 0.95 * rc.alphaFactor);
      rc.ctx.fillText(text, rc.pointerX, by + 10.5);
    }

    rc.ctx.restore();
    return this.cells.size > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 5. COMPASS NEEDLE FIELD                                                    */
/* -------------------------------------------------------------------------- */

export class CompassFieldEngine {
  private angles = new Map<string, number>();

  reset() {
    this.angles.clear();
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) {
      return false;
    }

    const gap = Math.round(clampNumber(34 * rc.scale, 24, 52));
    const reach = 210 * rc.scale;
    const outerReach = reach * 1.45;
    const needleLen = 6 * rc.scale;
    const ease = 1 - Math.pow(0.86, rc.dt);

    const minGx = Math.floor((rc.pointerX - outerReach) / gap);
    const maxGx = Math.ceil((rc.pointerX + outerReach) / gap);
    const minGy = Math.floor((rc.pointerY - outerReach) / gap);
    const maxGy = Math.ceil((rc.pointerY + outerReach) / gap);
    const quietColor: Rgb = rc.effectiveTheme === 'light' ? [51, 65, 85] : [203, 213, 225];

    let maxDelta = 0;
    rc.ctx.save();
    rc.ctx.lineCap = 'round';
    rc.ctx.lineWidth = 1.3;

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const cx = gx * gap;
        const cy = gy * gap;
        const dx = rc.pointerX - cx;
        const dy = rc.pointerY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > outerReach || dist < 1) continue;

        const targetAngle = Math.atan2(dy, dx);
        const key = `${gx},${gy}`;
        const prevAngle = this.angles.get(key) ?? targetAngle;
        let diff = targetAngle - prevAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const angle = prevAngle + diff * ease;
        this.angles.set(key, angle);
        maxDelta = Math.max(maxDelta, Math.abs(diff));

        const prox = clampNumber(1 - dist / outerReach, 0, 1);
        const signal = dist < reach * 0.42 ? Math.pow(1 - dist / (reach * 0.42), 1.4) : 0;
        const color = signal > 0 ? mixRgb(quietColor, rc.rgb, signal) : quietColor;
        const alpha = (0.14 + prox * 0.45 + signal * 0.4) * rc.alphaFactor;

        const hx = Math.cos(angle) * needleLen;
        const hy = Math.sin(angle) * needleLen;
        rc.ctx.strokeStyle = rgba(color, alpha);
        rc.ctx.beginPath();
        rc.ctx.moveTo(cx - hx, cy - hy);
        rc.ctx.lineTo(cx + hx, cy + hy);
        rc.ctx.stroke();
      }
    }

    if (this.angles.size > 480) {
      this.angles.clear();
    }

    rc.ctx.restore();
    return maxDelta > 0.015;
  }
}

/* -------------------------------------------------------------------------- */
/* 6. CLICK CALIBRATION BURST                                                 */
/* -------------------------------------------------------------------------- */

export interface ClickBurstItem {
  x: number;
  y: number;
  startTime: number;
  label: string;
}

export function renderClickBursts(bursts: ClickBurstItem[], rc: EffectRenderContext): boolean {
  if (bursts.length === 0) return false;
  const duration = 700;
  const neutralColor: Rgb = rc.effectiveTheme === 'light' ? [15, 23, 42] : [255, 255, 255];

  rc.ctx.save();
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    const progress = (rc.now - b.startTime) / duration;
    if (progress >= 1) {
      bursts.splice(i, 1);
      continue;
    }

    const ease = 1 - Math.pow(1 - progress, 3);
    const fade = Math.pow(1 - progress, 1.35) * rc.alphaFactor;
    const maxR = 64 * rc.scale;
    const innerR = (10 + ease * 36) * rc.scale;
    const outerR = Math.min(maxR, innerR + (18 - ease * 10) * rc.scale);

    // 36 calibration measurement ticks
    const tickCount = 36;
    rc.ctx.strokeStyle = rgba(rc.rgb, 0.9 * fade);
    rc.ctx.lineWidth = 1.3;
    rc.ctx.beginPath();
    for (let t = 0; t < tickCount; t++) {
      const a = (t / tickCount) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      rc.ctx.moveTo(b.x + cos * innerR, b.y + sin * innerR);
      rc.ctx.lineTo(b.x + cos * outerR, b.y + sin * outerR);
    }
    rc.ctx.stroke();

    // Thin concentric ring
    rc.ctx.beginPath();
    rc.ctx.arc(b.x, b.y, outerR * 0.85, 0, Math.PI * 2);
    rc.ctx.strokeStyle = rgba(neutralColor, 0.4 * fade);
    rc.ctx.lineWidth = 1;
    rc.ctx.stroke();

    // Fine center + crosshair
    const ch = 6 * rc.scale;
    rc.ctx.beginPath();
    rc.ctx.moveTo(b.x - ch, b.y);
    rc.ctx.lineTo(b.x + ch, b.y);
    rc.ctx.moveTo(b.x, b.y - ch);
    rc.ctx.lineTo(b.x, b.y + ch);
    rc.ctx.strokeStyle = rgba(neutralColor, 0.72 * fade);
    rc.ctx.stroke();

    // Coordinates readout
    rc.ctx.font = `600 ${Math.round(10 * rc.scale)}px ui-monospace, SFMono-Regular, monospace`;
    rc.ctx.fillStyle = rgba(neutralColor, 0.82 * fade);
    rc.ctx.fillText(b.label, b.x + outerR * 0.72, b.y - outerR * 0.65);
  }
  rc.ctx.restore();
  return bursts.length > 0;
}

/* -------------------------------------------------------------------------- */
/* 7. LIQUID GLASS LENS (DOM backdrop-filter + Canvas Specular Rim)           */
/* -------------------------------------------------------------------------- */

export class LiquidGlassEngine {
  private lx = -999;
  private ly = -999;
  private vx = 0;
  private vy = 0;

  reset(lensEl: HTMLDivElement | null) {
    this.lx = -999;
    this.ly = -999;
    this.vx = 0;
    this.vy = 0;
    if (lensEl) lensEl.style.opacity = '0';
  }

  render(rc: EffectRenderContext, lensEl: HTMLDivElement | null): boolean {
    if (!rc.pointerInside) {
      if (lensEl) lensEl.style.opacity = '0';
      return false;
    }
    if (this.lx < -500) {
      this.lx = rc.pointerX;
      this.ly = rc.pointerY;
    }

    const follow = 1 - Math.pow(0.78, rc.dt);
    const nx = this.lx + (rc.pointerX - this.lx) * follow;
    const ny = this.ly + (rc.pointerY - this.ly) * follow;
    this.vx = nx - this.lx;
    this.vy = ny - this.ly;
    this.lx = nx;
    this.ly = ny;

    const sizePx = Math.round(clampNumber(108 * rc.scale, 64, 210));
    const half = sizePx * 0.5;
    const speed = Math.hypot(this.vx, this.vy);
    const stretch = Math.min(0.14, speed * 0.004);
    const moveAngle = speed > 0.2 ? Math.atan2(this.vy, this.vx) : 0;

    if (lensEl) {
      lensEl.style.width = `${sizePx}px`;
      lensEl.style.height = `${sizePx}px`;
      lensEl.style.opacity = String(rc.alphaFactor);
      lensEl.style.transform = `translate3d(${(this.lx - half).toFixed(1)}px, ${(this.ly - half).toFixed(1)}px, 0) rotate(${moveAngle.toFixed(3)}rad) scale(${(1 + stretch).toFixed(3)}, ${(1 - stretch * 0.65).toFixed(3)})`;
    }

    // Draw subtle prismatic edge highlight & inner crisp rim on canvas
    rc.ctx.save();
    rc.ctx.translate(this.lx, this.ly);
    rc.ctx.rotate(moveAngle);
    rc.ctx.scale(1 + stretch, 1 - stretch * 0.65);

    const r = half - 1;
    // Chromatic edge rim
    rc.ctx.beginPath();
    rc.ctx.arc(0, 0, r, 0, Math.PI * 2);
    rc.ctx.lineWidth = 1.6;
    rc.ctx.strokeStyle = rgba(rc.hiRgb, 0.55 * rc.alphaFactor);
    rc.ctx.stroke();

    rc.ctx.beginPath();
    rc.ctx.arc(-0.8, 0.4, r - 1.2, 0, Math.PI * 2);
    rc.ctx.lineWidth = 1;
    rc.ctx.strokeStyle = rgba(rc.rgb, 0.35 * rc.alphaFactor);
    rc.ctx.stroke();

    // Top specular crescent
    rc.ctx.beginPath();
    rc.ctx.arc(0, 0, r * 0.84, -Math.PI * 0.78, -Math.PI * 0.22);
    rc.ctx.lineWidth = 2;
    rc.ctx.lineCap = 'round';
    rc.ctx.strokeStyle = rgba([255, 255, 255], 0.48 * rc.alphaFactor);
    rc.ctx.stroke();

    rc.ctx.restore();
    return Math.abs(rc.pointerX - this.lx) > 0.2 || Math.abs(rc.pointerY - this.ly) > 0.2;
  }
}

/* -------------------------------------------------------------------------- */
/* 8. VELOCITY SQUISH LIQUID CHROME DROP                                      */
/* -------------------------------------------------------------------------- */

export class VelocitySquishEngine {
  private px = -999;
  private py = -999;
  private vx = 0;
  private vy = 0;
  private linkShrink = 1;

  reset() {
    this.px = -999;
    this.py = -999;
    this.vx = 0;
    this.vy = 0;
    this.linkShrink = 1;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    if (this.px < -500) {
      this.px = rc.pointerX;
      this.py = rc.pointerY;
    }

    const follow = 1 - Math.pow(0.8, rc.dt);
    const nx = this.px + (rc.pointerX - this.px) * follow;
    const ny = this.py + (rc.pointerY - this.py) * follow;
    const instVx = (nx - this.px) / Math.max(0.25, rc.dt);
    const instVy = (ny - this.py) / Math.max(0.25, rc.dt);
    const velSmooth = 1 - Math.pow(0.7, rc.dt);
    this.vx += (instVx - this.vx) * velSmooth;
    this.vy += (instVy - this.vy) * velSmooth;
    this.px = nx;
    this.py = ny;

    const targetShrink = rc.pointerDown ? 0.65 : rc.hoveringInteractive ? 0.72 : 1;
    this.linkShrink += (targetShrink - this.linkShrink) * (1 - Math.pow(0.75, rc.dt));

    const speed = Math.hypot(this.vx, this.vy);
    const angle = speed > 0.2 ? Math.atan2(this.vy, this.vx) : 0;
    const baseR = 14 * rc.scale * this.linkShrink;
    const stretch = clampNumber(speed * 0.045, 0, 1.35);
    const noseR = baseR * (1 - Math.min(0.22, stretch * 0.14));
    const tailLen = baseR * (1.05 + stretch * 1.45);

    rc.ctx.save();
    rc.ctx.translate(this.px, this.py);
    rc.ctx.rotate(angle);

    // Aerodynamic teardrop profile: blunt rounded nose leading (+X), tapered cone tail (-X)
    rc.ctx.beginPath();
    rc.ctx.arc(0, 0, noseR, -Math.PI * 0.5, Math.PI * 0.5, false);
    rc.ctx.bezierCurveTo(-noseR * 0.45, noseR * 0.98, -tailLen * 0.65, noseR * 0.22, -tailLen, 0);
    rc.ctx.bezierCurveTo(-tailLen * 0.65, -noseR * 0.22, -noseR * 0.45, -noseR * 0.98, 0, -noseR);
    rc.ctx.closePath();

    // Soft ambient shadow under droplet
    rc.ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
    rc.ctx.shadowBlur = 10 * rc.scale;
    rc.ctx.shadowOffsetY = 3 * rc.scale;

    // World-oriented liquid chrome environment reflection
    const grad = rc.ctx.createLinearGradient(0, -noseR, 0, noseR);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.28, '#cbd5e1');
    grad.addColorStop(0.5, '#334155');
    grad.addColorStop(0.68, '#0f172a');
    grad.addColorStop(0.86, `rgb(${rc.hiRgb[0]}, ${rc.hiRgb[1]}, ${rc.hiRgb[2]})`);
    grad.addColorStop(1, '#e2e8f0');

    rc.ctx.globalAlpha = rc.alphaFactor;
    rc.ctx.fillStyle = grad;
    rc.ctx.fill();

    // Rim highlight + specular gleam
    rc.ctx.shadowColor = 'transparent';
    rc.ctx.lineWidth = 1.1;
    rc.ctx.strokeStyle = rgba([255, 255, 255], 0.55);
    rc.ctx.stroke();

    rc.ctx.beginPath();
    rc.ctx.ellipse(noseR * 0.16, -noseR * 0.42, noseR * 0.44, noseR * 0.18, -0.15, 0, Math.PI * 2);
    rc.ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    rc.ctx.fill();

    rc.ctx.restore();
    return speed > 0.08 || Math.abs(rc.pointerX - this.px) > 0.2 || Math.abs(rc.pointerY - this.py) > 0.2;
  }
}

/* -------------------------------------------------------------------------- */
/* 9. LIQUID MERCURY INK STROKE                                               */
/* -------------------------------------------------------------------------- */

export class InkStrokeEngine {
  private nodes: { x: number; y: number }[] = [];

  reset() {
    this.nodes.length = 0;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    const NODE_COUNT = 32;
    if (this.nodes.length !== NODE_COUNT) {
      this.nodes = Array.from({ length: NODE_COUNT }, () => ({ x: rc.pointerX, y: rc.pointerY }));
    }

    const headEase = 1 - Math.pow(0.24, rc.dt);
    this.nodes[0].x += (rc.pointerX - this.nodes[0].x) * headEase;
    this.nodes[0].y += (rc.pointerY - this.nodes[0].y) * headEase;

    const followEase = 1 - Math.pow(0.58, rc.dt);
    let maxSpan = Math.hypot(rc.pointerX - this.nodes[0].x, rc.pointerY - this.nodes[0].y);
    for (let i = 1; i < NODE_COUNT; i++) {
      const prev = this.nodes[i - 1];
      const cur = this.nodes[i];
      cur.x += (prev.x - cur.x) * followEase;
      cur.y += (prev.y - cur.y) * followEase;
      maxSpan = Math.max(maxSpan, Math.hypot(prev.x - cur.x, prev.y - cur.y));
    }

    if (maxSpan < 0.25) return false;

    const headHalf = 10 * rc.scale;
    const bodyGeom = buildTaperedRibbonGeometry(this.nodes, headHalf);
    const grooveGeom = buildTaperedRibbonGeometry(this.nodes, headHalf * 0.44);
    const glintGeom = buildTaperedRibbonGeometry(this.nodes, headHalf * 0.22);
    if (!bodyGeom) return false;

    const fillGeom = (
      geom: { left: { x: number; y: number }[]; right: { x: number; y: number }[] },
      fill: string | CanvasGradient,
    ) => {
      rc.ctx.beginPath();
      rc.ctx.moveTo(geom.left[0].x, geom.left[0].y);
      for (let i = 1; i < geom.left.length; i++) rc.ctx.lineTo(geom.left[i].x, geom.left[i].y);
      for (let i = geom.right.length - 1; i >= 0; i--) rc.ctx.lineTo(geom.right[i].x, geom.right[i].y);
      rc.ctx.closePath();
      rc.ctx.fillStyle = fill;
      rc.ctx.fill();
    };

    const head = this.nodes[0];
    const tail = this.nodes[NODE_COUNT - 1];

    rc.ctx.save();
    rc.ctx.globalCompositeOperation = 'source-over';
    rc.ctx.globalAlpha = rc.alphaFactor;

    const silverGrad = rc.ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
    silverGrad.addColorStop(0, '#f1f5f9');
    silverGrad.addColorStop(0.55, '#cbd5e1');
    silverGrad.addColorStop(1, '#64748b');
    fillGeom(bodyGeom, silverGrad);

    if (grooveGeom) {
      const grooveGrad = rc.ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
      grooveGrad.addColorStop(0, '#334155');
      grooveGrad.addColorStop(0.7, '#475569');
      grooveGrad.addColorStop(1, 'rgba(51,65,85,0.2)');
      fillGeom(grooveGeom, grooveGrad);
    }

    if (glintGeom) {
      const phase = (rc.now * 0.0018) % 1;
      const gStart = Math.max(0.05, phase - 0.16);
      const gEnd = Math.min(0.95, phase + 0.16);
      const shineGrad = rc.ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
      shineGrad.addColorStop(0, 'rgba(255,255,255,0.55)');
      shineGrad.addColorStop(gStart, 'rgba(255,255,255,0.25)');
      shineGrad.addColorStop(phase, '#ffffff');
      shineGrad.addColorStop(gEnd, 'rgba(255,255,255,0.18)');
      shineGrad.addColorStop(1, 'rgba(255,255,255,0)');
      fillGeom(glintGeom, shineGrad);
    }

    rc.ctx.restore();
    return true;
  }
}

/* -------------------------------------------------------------------------- */
/* 10. CURL SMOKE PLUMES                                                      */
/* -------------------------------------------------------------------------- */

interface SmokePlume {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  seed: number;
}

export class SmokeEngine {
  private plumes: SmokePlume[] = [];
  private lastX: number | null = null;
  private lastY: number | null = null;
  private sprite: HTMLCanvasElement | null = null;
  private spriteKey = '';

  reset() {
    this.plumes.length = 0;
    this.lastX = null;
    this.lastY = null;
  }

  private getPlumeSprite(hiRgb: Rgb, coolRgb: Rgb): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const key = `${hiRgb.join(',')}|${coolRgb.join(',')}`;
    if (this.sprite && this.spriteKey === key) return this.sprite;

    const c = this.sprite ?? document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    let g: CanvasRenderingContext2D | null = null;
    try {
      g = c.getContext('2d');
    } catch {
      g = null;
    }
    if (!g) return null;

    g.clearRect(0, 0, 96, 96);
    const grad = g.createRadialGradient(48, 48, 2, 48, 48, 48);
    grad.addColorStop(0, rgba(hiRgb, 0.34));
    grad.addColorStop(0.42, rgba(coolRgb, 0.16));
    grad.addColorStop(1, rgba(coolRgb, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(48, 48, 48, 0, Math.PI * 2);
    g.fill();

    this.sprite = c;
    this.spriteKey = key;
    return c;
  }

  onMove(x: number, y: number, scale: number) {
    if (this.lastX === null || this.lastY === null) {
      this.lastX = x;
      this.lastY = y;
      return;
    }
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;

    const count = Math.min(5, Math.max(1, Math.floor(dist / 10)));
    for (let i = 0; i < count; i++) {
      if (this.plumes.length >= 96) this.plumes.shift();
      const t = (i + 1) / count;
      this.plumes.push({
        x: this.lastX + dx * t + (Math.random() - 0.5) * 4,
        y: this.lastY + dy * t + (Math.random() - 0.5) * 4,
        vx: dx * 0.45 + (Math.random() - 0.5) * 16,
        vy: dy * 0.45 - 12 - Math.random() * 14,
        radius: (12 + Math.random() * 11) * scale,
        life: 0,
        maxLife: 1900 + Math.random() * 1100,
        seed: Math.random() * 100,
      });
    }
    this.lastX = x;
    this.lastY = y;
  }

  render(rc: EffectRenderContext): boolean {
    if (this.plumes.length === 0) return false;
    const warmCore = mixRgb(rc.hiRgb, [246, 226, 196], 0.4);
    const coolMist: Rgb = rc.effectiveTheme === 'light' ? [100, 116, 139] : [180, 184, 191];
    const sprite = this.getPlumeSprite(warmCore, coolMist);

    rc.ctx.save();
    for (let i = this.plumes.length - 1; i >= 0; i--) {
      const p = this.plumes[i];
      p.life += rc.dtMs;
      if (p.life >= p.maxLife) {
        this.plumes.splice(i, 1);
        continue;
      }

      const sec = rc.dtMs / 1000;
      const progress = p.life / p.maxLife;
      // Analytical curl swirl displacement
      const curlX = Math.sin(p.y * 0.018 + p.seed + rc.now * 0.0014) * 28;
      const curlY = Math.cos(p.x * 0.018 + p.seed - rc.now * 0.0011) * 14 - 22;
      p.vx = p.vx * Math.pow(0.95, rc.dt) + curlX * sec;
      p.vy = p.vy * Math.pow(0.96, rc.dt) + curlY * sec;
      p.x += p.vx * sec;
      p.y += p.vy * sec;
      p.radius += 14 * rc.scale * sec;

      const alpha = Math.sin((1 - progress) * Math.PI) * 0.85 * rc.alphaFactor;
      if (sprite && typeof rc.ctx.drawImage === 'function') {
        rc.ctx.globalAlpha = clampNumber(alpha, 0, 1);
        const d = p.radius * 2;
        rc.ctx.drawImage(sprite, p.x - p.radius, p.y - p.radius, d, d);
      } else {
        rc.ctx.beginPath();
        rc.ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        rc.ctx.fillStyle = rgba(warmCore, alpha * 0.35);
        rc.ctx.fill();
      }
    }
    rc.ctx.restore();
    return this.plumes.length > 0;
  }
}

/* -------------------------------------------------------------------------- */
/* 11. GHOST ARROWS                                                           */
/* -------------------------------------------------------------------------- */

interface GhostSample {
  x: number;
  y: number;
  time: number;
}

function drawVectorArrowShape(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 24;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 15.5 * s, y + 12.2 * s);
  ctx.lineTo(x + 8.6 * s, y + 12.8 * s);
  ctx.lineTo(x + 12.2 * s, y + 20.6 * s);
  ctx.lineTo(x + 9.4 * s, y + 21.9 * s);
  ctx.lineTo(x + 5.7 * s, y + 14.0 * s);
  ctx.lineTo(x + 0.5 * s, y + 17.8 * s);
  ctx.closePath();
}

export class GhostArrowsEngine {
  private hx = -999;
  private hy = -999;
  private ghosts: GhostSample[] = [];
  private lastSampleTime = 0;

  reset() {
    this.hx = -999;
    this.hy = -999;
    this.ghosts.length = 0;
    this.lastSampleTime = 0;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    if (this.hx < -500) {
      this.hx = rc.pointerX;
      this.hy = rc.pointerY;
    }

    const follow = 1 - Math.pow(0.5, rc.dt);
    this.hx += (rc.pointerX - this.hx) * follow;
    this.hy += (rc.pointerY - this.hy) * follow;

    if (rc.now - this.lastSampleTime >= 44) {
      this.ghosts.unshift({ x: this.hx, y: this.hy, time: rc.now });
      if (this.ghosts.length > 7) this.ghosts.length = 7;
      this.lastSampleTime = rc.now;
    }

    const exposureLife = 360;
    while (this.ghosts.length > 1 && rc.now - this.ghosts[this.ghosts.length - 1].time > exposureLife) {
      this.ghosts.pop();
    }

    const arrowSize = 24 * rc.scale;
    const silver: Rgb = rc.effectiveTheme === 'light' ? [30, 41, 59] : [241, 242, 244];

    rc.ctx.save();
    // Connecting faint filament streak across ghosts
    if (this.ghosts.length >= 2) {
      rc.ctx.beginPath();
      rc.ctx.moveTo(this.hx + 4 * rc.scale, this.hy + 6 * rc.scale);
      for (const g of this.ghosts) {
        rc.ctx.lineTo(g.x + 4 * rc.scale, g.y + 6 * rc.scale);
      }
      const tail = this.ghosts[this.ghosts.length - 1];
      const grad = rc.ctx.createLinearGradient(this.hx, this.hy, tail.x, tail.y);
      grad.addColorStop(0, rgba(silver, 0.35 * rc.alphaFactor));
      grad.addColorStop(1, rgba(rc.rgb, 0));
      rc.ctx.strokeStyle = grad;
      rc.ctx.lineWidth = 1.6 * rc.scale;
      rc.ctx.stroke();
    }

    // Older ghost arrows warmed toward accent color & progressively translucent
    for (let i = this.ghosts.length - 1; i >= 1; i--) {
      const g = this.ghosts[i];
      const t = i / this.ghosts.length;
      const age = clampNumber(1 - (rc.now - g.time) / exposureLife, 0, 1);
      const color = mixRgb(silver, rc.rgb, 0.25 + t * 0.75);
      rc.ctx.save();
      rc.ctx.shadowColor = rgba(rc.rgb, 0.45 * age * rc.alphaFactor);
      rc.ctx.shadowBlur = (2 + i * 1.4) * rc.scale;
      drawVectorArrowShape(rc.ctx, g.x, g.y, arrowSize);
      rc.ctx.fillStyle = rgba(color, (1 - t) * 0.5 * age * rc.alphaFactor);
      rc.ctx.fill();
      rc.ctx.restore();
    }

    // Crisp lead arrow
    drawVectorArrowShape(rc.ctx, this.hx, this.hy, arrowSize);
    rc.ctx.fillStyle = rgba(silver, 0.96 * rc.alphaFactor);
    rc.ctx.fill();
    rc.ctx.lineWidth = 1.1;
    rc.ctx.strokeStyle = rc.effectiveTheme === 'light' ? 'rgba(255,255,255,0.7)' : 'rgba(15,23,42,0.75)';
    rc.ctx.stroke();

    rc.ctx.restore();
    return (
      this.ghosts.length > 1 ||
      Math.hypot(rc.pointerX - this.hx, rc.pointerY - this.hy) > 0.25
    );
  }
}

/* -------------------------------------------------------------------------- */
/* 12. ORIGAMI PAPER PLANE (BANKING GLIDER)                                   */
/* -------------------------------------------------------------------------- */

export class PaperPlaneEngine {
  private px = -999;
  private py = -999;
  private heading = -0.35;
  private bank = 0;

  reset() {
    this.px = -999;
    this.py = -999;
    this.heading = -0.35;
    this.bank = 0;
  }

  render(rc: EffectRenderContext): boolean {
    if (!rc.pointerInside) return false;
    if (this.px < -500) {
      this.px = rc.pointerX - 24;
      this.py = rc.pointerY + 18;
    }

    const wandOffset = 6 * rc.scale;
    const tx = rc.pointerX + Math.cos(rc.now * 0.0022) * wandOffset;
    const ty = rc.pointerY + Math.sin(rc.now * 0.0031) * wandOffset;
    const dx = tx - this.px;
    const dy = ty - this.py;
    const dist = Math.hypot(dx, dy);

    const follow = 1 - Math.pow(0.91, rc.dt);
    this.px += dx * follow;
    this.py += dy * follow;

    if (dist > 4) {
      const desired = Math.atan2(dy, dx);
      let diff = desired - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turn = diff * (1 - Math.pow(0.84, rc.dt));
      this.heading += turn;
      this.bank += (clampNumber(turn * 9, -1.25, 1.25) - this.bank) * (1 - Math.pow(0.82, rc.dt));
    } else {
      this.bank *= Math.pow(0.88, rc.dt);
    }

    const s = 18 * rc.scale;
    const rollScale = Math.max(0.18, Math.abs(Math.cos(this.bank)));
    const wingTopColor = rc.rgb;
    const foldColor = mixRgb(rc.hiRgb, [244, 234, 216], 0.5);
    const darkShadowColor = mixRgb(rc.rgb, [30, 41, 59], 0.45);

    rc.ctx.save();
    rc.ctx.translate(this.px, this.py);
    rc.ctx.rotate(this.heading);
    rc.ctx.scale(1, rollScale);
    rc.ctx.globalAlpha = rc.alphaFactor;

    // Upper left wing
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.9, -s * 0.72);
    rc.ctx.lineTo(-s * 0.42, -s * 0.08);
    rc.ctx.closePath();
    rc.ctx.fillStyle = rgba(wingTopColor, 0.95);
    rc.ctx.fill();

    // Lower right wing
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.9, s * 0.72);
    rc.ctx.lineTo(-s * 0.42, s * 0.08);
    rc.ctx.closePath();
    rc.ctx.fillStyle = rgba(mixRgb(wingTopColor, foldColor, 0.25), 0.95);
    rc.ctx.fill();

    // Center cream origami crease
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.42, -s * 0.08);
    rc.ctx.lineTo(-s * 0.65, s * 0.26);
    rc.ctx.lineTo(-s * 0.42, s * 0.08);
    rc.ctx.closePath();
    rc.ctx.fillStyle = rgba(foldColor, 0.96);
    rc.ctx.fill();

    // Crisp outline
    rc.ctx.strokeStyle = rgba(darkShadowColor, 0.85);
    rc.ctx.lineWidth = 1.15;
    rc.ctx.lineJoin = 'round';
    rc.ctx.beginPath();
    rc.ctx.moveTo(s * 1.15, 0);
    rc.ctx.lineTo(-s * 0.9, -s * 0.72);
    rc.ctx.lineTo(-s * 0.42, -s * 0.08);
    rc.ctx.lineTo(-s * 0.65, s * 0.26);
    rc.ctx.lineTo(-s * 0.42, s * 0.08);
    rc.ctx.lineTo(-s * 0.9, s * 0.72);
    rc.ctx.closePath();
    rc.ctx.stroke();

    rc.ctx.restore();
    return dist > 2.5 || Math.abs(this.bank) > 0.02;
  }
}

/* -------------------------------------------------------------------------- */
/* 13. INK FLUID VORTICES (2D EULERIAN FLUID SOLVER)                          */
/* -------------------------------------------------------------------------- */

/**
 * Computes an isotropic (square-cell) simulation grid so offscreen fluid/wave
 * effects never stretch or squash into ellipses when the browser resizes or shrinks.
 */
function computeSquareGridGeometry(
  width: number,
  height: number,
  targetCells: number,
  minCellPx: number,
  maxCellPx: number,
  minCols: number,
  minRows: number,
  maxDim: number,
): { cols: number; rows: number; cellPx: number } {
  const safeW = Math.max(64, Number.isFinite(width) ? width : 1280);
  const safeH = Math.max(64, Number.isFinite(height) ? height : 720);
  const area = safeW * safeH;
  const cellPx = clampNumber(Math.sqrt(area / targetCells), minCellPx, maxCellPx);
  let cols = Math.max(minCols, Math.round(safeW / cellPx));
  let rows = Math.max(minRows, Math.round(safeH / cellPx));
  if (cols > maxDim || rows > maxDim) {
    const downScale = maxDim / Math.max(cols, rows);
    cols = Math.max(minCols, Math.round(cols * downScale));
    rows = Math.max(minRows, Math.round(rows * downScale));
  }
  const effectiveCellPx = (safeW / cols + safeH / rows) * 0.5;
  return { cols, rows, cellPx: effectiveCellPx };
}

function resampleGridBilinear(
  src: Float32Array,
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
): Float32Array<ArrayBuffer> {
  const dst = new Float32Array(newW * newH);
  if (oldW < 2 || oldH < 2 || newW < 2 || newH < 2) return dst;
  for (let y = 0; y < newH; y++) {
    const sy = (y / (newH - 1)) * (oldH - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(oldH - 1, y0 + 1);
    const ty = sy - y0;
    for (let x = 0; x < newW; x++) {
      const sx = (x / (newW - 1)) * (oldW - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(oldW - 1, x0 + 1);
      const tx = sx - x0;
      const i00 = y0 * oldW + x0;
      const i10 = y0 * oldW + x1;
      const i01 = y1 * oldW + x0;
      const i11 = y1 * oldW + x1;
      const top = src[i00] * (1 - tx) + src[i10] * tx;
      const bot = src[i01] * (1 - tx) + src[i11] * tx;
      dst[y * newW + x] = top * (1 - ty) + bot * ty;
    }
  }
  return dst;
}

export class InkFluidEngine {
  private cols = 88;
  private rows = 52;
  private n = 88 * 52;
  private cellPx = 20;
  private u = new Float32Array(this.n);
  private v = new Float32Array(this.n);
  private uPrev = new Float32Array(this.n);
  private vPrev = new Float32Array(this.n);
  private p = new Float32Array(this.n);
  private div = new Float32Array(this.n);
  private curl = new Float32Array(this.n);
  private dye = new Float32Array(this.n);
  private dyePrev = new Float32Array(this.n);
  private dyeHue = new Float32Array(this.n);
  private offCanvas: HTMLCanvasElement | null = null;
  private offCtx: CanvasRenderingContext2D | null = null;
  private imgData: ImageData | null = null;
  private lastX: number | null = null;
  private lastY: number | null = null;
  private hasEnergy = false;

  reset() {
    this.u.fill(0);
    this.v.fill(0);
    this.dye.fill(0);
    this.dyeHue.fill(0);
    this.lastX = null;
    this.lastY = null;
    this.hasEnergy = false;
  }

  private syncGrid(width: number, height: number) {
    const geom = computeSquareGridGeometry(width, height, 4600, 9, 24, 20, 16, 140);
    this.cellPx = geom.cellPx;
    if (geom.cols === this.cols && geom.rows === this.rows) return;

    const oldW = this.cols;
    const oldH = this.rows;
    const nextW = geom.cols;
    const nextH = geom.rows;
    const nextN = nextW * nextH;

    if (this.hasEnergy) {
      this.u = resampleGridBilinear(this.u, oldW, oldH, nextW, nextH);
      this.v = resampleGridBilinear(this.v, oldW, oldH, nextW, nextH);
      this.dye = resampleGridBilinear(this.dye, oldW, oldH, nextW, nextH);
      this.dyeHue = resampleGridBilinear(this.dyeHue, oldW, oldH, nextW, nextH);
    } else {
      this.u = new Float32Array(nextN);
      this.v = new Float32Array(nextN);
      this.dye = new Float32Array(nextN);
      this.dyeHue = new Float32Array(nextN);
    }
    this.uPrev = new Float32Array(nextN);
    this.vPrev = new Float32Array(nextN);
    this.p = new Float32Array(nextN);
    this.div = new Float32Array(nextN);
    this.curl = new Float32Array(nextN);
    this.dyePrev = new Float32Array(nextN);
    this.cols = nextW;
    this.rows = nextH;
    this.n = nextN;

    if (this.offCanvas) {
      this.offCanvas.width = nextW;
      this.offCanvas.height = nextH;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(nextW, nextH);
      }
    }
  }

  private ensureSurface(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.offCanvas) {
      this.offCanvas = document.createElement('canvas');
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      try {
        this.offCtx = this.offCanvas.getContext('2d');
      } catch {
        this.offCtx = null;
      }
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    } else if (this.offCanvas.width !== this.cols || this.offCanvas.height !== this.rows) {
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    }
    return this.offCtx;
  }

  onMove(x: number, y: number, width: number, height: number, now: number, scale: number) {
    if (width <= 0 || height <= 0) return;
    this.syncGrid(width, height);
    if (this.lastX === null || this.lastY === null) {
      this.lastX = x;
      this.lastY = y;
      return;
    }
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    this.lastX = x;
    this.lastY = y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;

    const gx = Math.floor((x / width) * (this.cols - 2)) + 1;
    const gy = Math.floor((y / height) * (this.rows - 2)) + 1;
    const rad = Math.max(1, Math.round((46 * scale) / Math.max(8, this.cellPx)));
    const cellSpeedGain = clampNumber(20 / Math.max(8, this.cellPx), 0.75, 1.5);
    const force = clampNumber(dist * 0.28 * cellSpeedGain, 0.5, 16);
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;
    const hueMix = 0.5 + 0.5 * Math.sin(now * 0.0018);

    for (let oy = -rad; oy <= rad; oy++) {
      const py = gy + oy;
      if (py <= 0 || py >= this.rows - 1) continue;
      for (let ox = -rad; ox <= rad; ox++) {
        const px = gx + ox;
        if (px <= 0 || px >= this.cols - 1) continue;
        const d2 = ox * ox + oy * oy;
        const falloff = Math.exp(-d2 / Math.max(0.8, rad * rad * 0.55));
        const idx = py * this.cols + px;
        this.u[idx] += fx * falloff;
        this.v[idx] += fy * falloff;
        this.dye[idx] = Math.min(1.6, this.dye[idx] + falloff * 0.92);
        this.dyeHue[idx] = hueMix;
      }
    }
    this.hasEnergy = true;
  }

  private advect(field: Float32Array, prev: Float32Array, u: Float32Array, v: Float32Array, dtStep: number, damp: number) {
    const w = this.cols;
    const h = this.rows;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const sx = clampNumber(x - dtStep * u[i], 0.5, w - 1.5);
        const sy = clampNumber(y - dtStep * v[i], 0.5, h - 1.5);
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const tx = sx - x0;
        const ty = sy - y0;
        const i00 = y0 * w + x0;
        const i10 = i00 + 1;
        const i01 = i00 + w;
        const i11 = i01 + 1;
        const a = prev[i00] * (1 - tx) + prev[i10] * tx;
        const b = prev[i01] * (1 - tx) + prev[i11] * tx;
        field[i] = (a * (1 - ty) + b * ty) * damp;
      }
    }
  }

  render(rc: EffectRenderContext): boolean {
    if (!this.hasEnergy) return false;
    this.syncGrid(rc.width, rc.height);
    const w = this.cols;
    const h = this.rows;
    const dtStep = clampNumber(rc.dt * 0.65, 0.25, 1.3);

    // Vorticity confinement ("Swirl" curl eddies)
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        this.curl[i] = (this.v[i + 1] - this.v[i - 1] - (this.u[i + w] - this.u[i - w])) * 0.5;
      }
    }
    const swirlStrength = 0.28 * dtStep;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const dx = Math.abs(this.curl[i + 1]) - Math.abs(this.curl[i - 1]);
        const dy = Math.abs(this.curl[i + w]) - Math.abs(this.curl[i - w]);
        const len = Math.hypot(dx, dy) + 1e-5;
        this.u[i] += (dy / len) * this.curl[i] * swirlStrength;
        this.v[i] -= (dx / len) * this.curl[i] * swirlStrength;
      }
    }

    // Divergence & Poisson pressure solve
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        this.div[i] = -0.5 * (this.u[i + 1] - this.u[i - 1] + this.v[i + w] - this.v[i - w]);
        this.p[i] = 0;
      }
    }
    for (let iter = 0; iter < 5; iter++) {
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          this.p[i] = (this.div[i] + this.p[i - 1] + this.p[i + 1] + this.p[i - w] + this.p[i + w]) * 0.25;
        }
      }
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        this.u[i] -= 0.5 * (this.p[i + 1] - this.p[i - 1]);
        this.v[i] -= 0.5 * (this.p[i + w] - this.p[i - w]);
      }
    }

    this.uPrev.set(this.u);
    this.vPrev.set(this.v);
    this.advect(this.u, this.uPrev, this.uPrev, this.vPrev, dtStep, 0.97);
    this.advect(this.v, this.vPrev, this.uPrev, this.vPrev, dtStep, 0.97);

    this.dyePrev.set(this.dye);
    this.advect(this.dye, this.dyePrev, this.u, this.v, dtStep, Math.pow(0.972, rc.dt));

    let peakDye = 0;
    const altColor = complementaryCoolRgb(rc.rgb);
    const offCtx = this.ensureSurface();

    if (offCtx && this.offCanvas && this.imgData) {
      const data = this.imgData.data;
      for (let i = 0; i < this.n; i++) {
        const val = clampNumber(this.dye[i], 0, 1);
        if (val > peakDye) peakDye = val;
        const mix = this.dyeHue[i];
        const base = mixRgb(rc.rgb, altColor, mix);
        const lit = val > 0.65 ? mixRgb(base, rc.hiRgb, (val - 0.65) / 0.35) : base;
        const off = i * 4;
        data[off] = lit[0];
        data[off + 1] = lit[1];
        data[off + 2] = lit[2];
        data[off + 3] = Math.round(val * 225 * rc.alphaFactor);
      }
      offCtx.putImageData(this.imgData, 0, 0);
      rc.ctx.save();
      rc.ctx.imageSmoothingEnabled = true;
      if (typeof rc.ctx.drawImage === 'function') {
        rc.ctx.drawImage(this.offCanvas, 0, 0, rc.width, rc.height);
      }
      rc.ctx.restore();
    } else {
      peakDye = 0;
    }

    this.hasEnergy = peakDye > 0.015;
    if (!this.hasEnergy) this.reset();
    return this.hasEnergy;
  }
}

/* -------------------------------------------------------------------------- */
/* 14. WATER SHOCKWAVE CAUSTICS (2D WAVE HEIGHTFIELD)                         */
/* -------------------------------------------------------------------------- */

export class ShockwaveEngine {
  private cols = 152;
  private rows = 92;
  private n = 152 * 92;
  private cellPx = 12;
  private prev = new Float32Array(this.n);
  private curr = new Float32Array(this.n);
  private next = new Float32Array(this.n);
  private offCanvas: HTMLCanvasElement | null = null;
  private offCtx: CanvasRenderingContext2D | null = null;
  private imgData: ImageData | null = null;
  private hasEnergy = false;

  reset() {
    this.prev.fill(0);
    this.curr.fill(0);
    this.next.fill(0);
    this.hasEnergy = false;
  }

  private syncGrid(width: number, height: number) {
    const geom = computeSquareGridGeometry(width, height, 14000, 6, 15, 28, 22, 220);
    this.cellPx = geom.cellPx;
    if (geom.cols === this.cols && geom.rows === this.rows) return;

    const oldW = this.cols;
    const oldH = this.rows;
    const nextW = geom.cols;
    const nextH = geom.rows;
    const nextN = nextW * nextH;

    if (this.hasEnergy) {
      this.prev = resampleGridBilinear(this.prev, oldW, oldH, nextW, nextH);
      this.curr = resampleGridBilinear(this.curr, oldW, oldH, nextW, nextH);
    } else {
      this.prev = new Float32Array(nextN);
      this.curr = new Float32Array(nextN);
    }
    this.next = new Float32Array(nextN);
    this.cols = nextW;
    this.rows = nextH;
    this.n = nextN;

    if (this.offCanvas) {
      this.offCanvas.width = nextW;
      this.offCanvas.height = nextH;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(nextW, nextH);
      }
    }
  }

  private ensureSurface(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.offCanvas) {
      this.offCanvas = document.createElement('canvas');
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      try {
        this.offCtx = this.offCanvas.getContext('2d');
      } catch {
        this.offCtx = null;
      }
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    } else if (this.offCanvas.width !== this.cols || this.offCanvas.height !== this.rows) {
      this.offCanvas.width = this.cols;
      this.offCanvas.height = this.rows;
      if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
        this.imgData = this.offCtx.createImageData(this.cols, this.rows);
      }
    }
    return this.offCtx;
  }

  impulse(x: number, y: number, width: number, height: number, strength: number, scale: number) {
    if (width <= 0 || height <= 0) return;
    this.syncGrid(width, height);
    const gx = Math.floor((x / width) * (this.cols - 2)) + 1;
    const gy = Math.floor((y / height) * (this.rows - 2)) + 1;
    const rad = Math.max(2, Math.round((31 * scale) / Math.max(5, this.cellPx)));

    for (let oy = -rad; oy <= rad; oy++) {
      const py = gy + oy;
      if (py <= 1 || py >= this.rows - 2) continue;
      for (let ox = -rad; ox <= rad; ox++) {
        const px = gx + ox;
        if (px <= 1 || px >= this.cols - 2) continue;
        const d = Math.hypot(ox, oy);
        if (d > rad) continue;
        const factor = Math.cos((d / rad) * Math.PI * 0.5);
        this.curr[py * this.cols + px] += strength * factor;
      }
    }
    this.hasEnergy = true;
  }

  render(rc: EffectRenderContext): boolean {
    this.syncGrid(rc.width, rc.height);
    if (rc.pointerInside && rc.pointerDown) {
      this.impulse(rc.pointerX, rc.pointerY, rc.width, rc.height, 0.25 * rc.dt, rc.scale);
    }
    if (!this.hasEnergy) return false;

    const w = this.cols;
    const h = this.rows;
    const damp = 0.968;
    let peak = 0;

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const val =
          ((this.curr[i - 1] + this.curr[i + 1] + this.curr[i - w] + this.curr[i + w]) * 0.5 -
            this.prev[i]) *
          damp;
        const clamped = clampNumber(val, -2.5, 2.5);
        this.next[i] = clamped;
        const absV = Math.abs(clamped);
        if (absV > peak) peak = absV;
      }
    }

    const tmp = this.prev;
    this.prev = this.curr;
    this.curr = this.next;
    this.next = tmp;

    const causticTint = mixRgb(rc.hiRgb, [143, 194, 255], 0.45);
    const offCtx = this.ensureSurface();

    if (offCtx && this.offCanvas && this.imgData) {
      const data = this.imgData.data;
      data.fill(0);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const dx = this.curr[i + 1] - this.curr[i - 1];
          const dy = this.curr[i + w] - this.curr[i - w];
          // Top directional 90-deg specular lighting + crest highlight
          const crest = clampNumber(-dy * 1.45 + Math.abs(dx) * 0.55 + this.curr[i] * 0.45, 0, 1);
          if (crest < 0.03) continue;
          const lit = crest > 0.55 ? mixRgb(causticTint, [255, 255, 255], (crest - 0.55) / 0.45) : causticTint;
          const off = i * 4;
          data[off] = lit[0];
          data[off + 1] = lit[1];
          data[off + 2] = lit[2];
          data[off + 3] = Math.round(crest * 220 * rc.alphaFactor);
        }
      }
      offCtx.putImageData(this.imgData, 0, 0);
      rc.ctx.save();
      rc.ctx.imageSmoothingEnabled = true;
      if (typeof rc.ctx.drawImage === 'function') {
        rc.ctx.drawImage(this.offCanvas, 0, 0, rc.width, rc.height);
      }
      rc.ctx.restore();
    }

    this.hasEnergy = peak > 0.008;
    if (!this.hasEnergy) this.reset();
    return this.hasEnergy;
  }
}

/* -------------------------------------------------------------------------- */
/* 15. INTERACTIVE CAT COMPANION (PROCEDURAL 2D PET RIG)                      */
/* -------------------------------------------------------------------------- */

interface CatFloatFx {
  kind: 'z' | 'heart' | 'spark';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

interface CatCoatColors {
  fur: Rgb;
  furShadow: Rgb;
  belly: Rgb;
  stripe: Rgb | null;
  earInner: Rgb;
  eye: Rgb;
  pupil: Rgb;
  nose: Rgb;
  rim: string;
}

function resolveCatCoatPalette(
  coat: CursorPetCoat,
  rc: EffectRenderContext,
): CatCoatColors {
  if (coat === 'orange') {
    return {
      fur: [237, 137, 54],
      furShadow: [194, 91, 24],
      belly: [254, 243, 199],
      stripe: [168, 72, 16],
      earInner: [253, 164, 175],
      eye: [252, 211, 77],
      pupil: [28, 16, 8],
      nose: [251, 113, 133],
      rim: rc.effectiveTheme === 'light' ? 'rgba(124, 45, 18, 0.34)' : 'rgba(255, 247, 237, 0.38)',
    };
  }
  if (coat === 'accent') {
    return {
      fur: mixRgb(rc.rgb, [18, 24, 38], 0.16),
      furShadow: mixRgb(rc.rgb, [15, 23, 42], 0.42),
      belly: mixRgb(rc.hiRgb, [255, 255, 255], 0.68),
      stripe: mixRgb(rc.rgb, [15, 23, 42], 0.46),
      earInner: [244, 168, 184],
      eye: rc.hiRgb,
      pupil: [15, 23, 42],
      nose: [251, 113, 133],
      rim: rc.effectiveTheme === 'light' ? 'rgba(15, 23, 42, 0.3)' : 'rgba(255, 255, 255, 0.38)',
    };
  }
  // Black Tuxedo default
  return {
    fur: [20, 24, 33],
    furShadow: [10, 12, 18],
    belly: [241, 245, 249],
    stripe: null,
    earInner: [244, 168, 184],
    eye: [245, 179, 36],
    pupil: [11, 13, 18],
    nose: [251, 113, 133],
    rim: rc.effectiveTheme === 'light' ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.36)',
  };
}

export class CatCompanionEngine {
  private cx = -999;
  private cy = -999;
  private vx = 0;
  private vy = 0;
  private dir = 1;
  private stridePhase = 0;
  private sitBlend = 0;
  private sleepBlend = 0;
  private lastActivityAt = 0;
  private wakeHopUntil = 0;
  private swatStart = 0;
  private swatUntil = 0;
  private swatTargetX = 0;
  private swatTargetY = 0;
  private dizzyUntil = 0;
  private happyUntil = 0;
  private nextBlinkAt = 0;
  private blinkUntil = 0;
  private lastSleepZAt = 0;
  private lastHappyFxAt = 0;
  private earTwitchUntil = 0;
  private nextEarTwitchAt = 0;

  private lastMoveX: number | null = null;
  private lastMoveY: number | null = null;
  private prevStepDx = 0;
  private prevStepDy = 0;
  private lastMoveAt = 0;
  private shakeEnergy = 0;

  private floatFx: CatFloatFx[] = [];

  reset() {
    this.cx = -999;
    this.cy = -999;
    this.vx = 0;
    this.vy = 0;
    this.dir = 1;
    this.stridePhase = 0;
    this.sitBlend = 0;
    this.sleepBlend = 0;
    this.lastActivityAt = 0;
    this.wakeHopUntil = 0;
    this.swatStart = 0;
    this.swatUntil = 0;
    this.dizzyUntil = 0;
    this.happyUntil = 0;
    this.nextBlinkAt = 0;
    this.blinkUntil = 0;
    this.lastSleepZAt = 0;
    this.lastHappyFxAt = 0;
    this.earTwitchUntil = 0;
    this.nextEarTwitchAt = 0;
    this.lastMoveX = null;
    this.lastMoveY = null;
    this.prevStepDx = 0;
    this.prevStepDy = 0;
    this.lastMoveAt = 0;
    this.shakeEnergy = 0;
    this.floatFx.length = 0;
  }

  private spawnFx(kind: CatFloatFx['kind'], x: number, y: number, vx: number, vy: number, maxLife: number, size: number) {
    if (this.floatFx.length >= 28) this.floatFx.shift();
    this.floatFx.push({ kind, x, y, vx, vy, life: 0, maxLife, size });
  }

  onMove(x: number, y: number, now: number, scale: number) {
    const prevWasSleeping = this.sleepBlend > 0.35;
    this.lastActivityAt = now;
    if (prevWasSleeping && now >= this.wakeHopUntil) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }

    if (this.lastMoveX !== null && this.lastMoveY !== null) {
      const dx = x - this.lastMoveX;
      const dy = y - this.lastMoveY;
      const dist = Math.hypot(dx, dy);
      const elapsed = Math.max(1, now - this.lastMoveAt);

      if (dist > 14 && elapsed < 140 && (this.prevStepDx !== 0 || this.prevStepDy !== 0)) {
        const prevMag = Math.hypot(this.prevStepDx, this.prevStepDy);
        if (prevMag > 10) {
          const cosTheta = (dx * this.prevStepDx + dy * this.prevStepDy) / (dist * prevMag);
          if (cosTheta < -0.35) {
            this.shakeEnergy += clampNumber(dist / 36, 0.7, 1.6);
            if (this.shakeEnergy >= 3.8 && now >= this.dizzyUntil) {
              this.dizzyUntil = now + 950;
              this.shakeEnergy = 0;
              this.spawnFx('spark', this.cx > -500 ? this.cx : x, (this.cy > -500 ? this.cy : y) - 22 * scale, -18, -32, 520, 4 * scale);
              this.spawnFx('spark', this.cx > -500 ? this.cx : x, (this.cy > -500 ? this.cy : y) - 22 * scale, 18, -34, 520, 4 * scale);
            }
          }
        }
      }

      // Gentle petting near resting cat triggers purr / happy crescent eyes
      if (this.cx > -500 && dist > 1.5 && dist < 24 && now > this.dizzyUntil) {
        const dCat = Math.hypot(x - this.cx, y - (this.cy - 12 * scale));
        if (dCat < 26 * scale) {
          this.happyUntil = now + 850;
          if (now - this.lastHappyFxAt > 420) {
            this.lastHappyFxAt = now;
            this.spawnFx('heart', this.cx + (Math.random() - 0.5) * 10 * scale, this.cy - 26 * scale, (Math.random() - 0.5) * 10, -24 * scale, 900, 6.5 * scale);
          }
        }
      }

      if (dist > 4) {
        this.prevStepDx = dx;
        this.prevStepDy = dy;
      }
    }

    this.lastMoveX = x;
    this.lastMoveY = y;
    this.lastMoveAt = now;
  }

  onClick(x: number, y: number, now: number, scale: number) {
    this.lastActivityAt = now;
    if (this.sleepBlend > 0.35) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }
    this.swatStart = now;
    this.swatUntil = now + 340;
    this.swatTargetX = x;
    this.swatTargetY = y;
    if (this.cx > -500 && Math.abs(x - this.cx) > 3) {
      this.dir = x >= this.cx ? 1 : -1;
    }
    for (let i = 0; i < 3; i++) {
      const a = (-0.8 + i * 0.8) + (Math.random() - 0.5) * 0.3;
      this.spawnFx(
        'spark',
        x,
        y,
        Math.cos(a) * 42 * scale,
        Math.sin(a) * 42 * scale - 18 * scale,
        420,
        4.2 * scale,
      );
    }
  }

  private drawLeg(
    ctx: CanvasRenderingContext2D,
    hipX: number,
    hipY: number,
    footX: number,
    footY: number,
    thick: number,
    coat: CatCoatColors,
    isDarkTone: boolean,
  ) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isDarkTone ? rgba(coat.furShadow, 1) : rgba(coat.fur, 1);
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    const midX = (hipX + footX) * 0.5;
    const midY = (hipY + footY) * 0.5 - Math.abs(footX - hipX) * 0.14;
    ctx.bezierCurveTo(midX, midY, midX, footY - 1, footX, footY);
    ctx.stroke();

    // Soft contrasting mitten / paw tip
    ctx.fillStyle = rgba(coat.belly, 0.96);
    ctx.beginPath();
    ctx.ellipse(footX + thick * 0.12, footY, thick * 0.62, thick * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawFloatFx(ctx: CanvasRenderingContext2D, alphaFactor: number, rgb: Rgb, hiRgb: Rgb) {
    if (this.floatFx.length === 0) return;
    ctx.save();
    for (const fx of this.floatFx) {
      const p = clampNumber(fx.life / fx.maxLife, 0, 1);
      const a = Math.sin((1 - p) * Math.PI * 0.85) * alphaFactor;
      if (fx.kind === 'z') {
        const fontSize = Math.round(fx.size * (0.85 + p * 0.45));
        ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = rgba(hiRgb, a * 0.92);
        ctx.fillText(p > 0.45 ? 'Z' : 'z', fx.x, fx.y);
      } else if (fx.kind === 'heart') {
        const r = fx.size * (0.7 + p * 0.3);
        ctx.fillStyle = rgba([251, 113, 133], a * 0.95);
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y + r * 0.35);
        ctx.bezierCurveTo(fx.x - r, fx.y - r * 0.25, fx.x - r * 0.5, fx.y - r, fx.x, fx.y - r * 0.35);
        ctx.bezierCurveTo(fx.x + r * 0.5, fx.y - r, fx.x + r, fx.y - r * 0.25, fx.x, fx.y + r * 0.35);
        ctx.fill();
      } else {
        ctx.fillStyle = rgba(rgb, a * 0.95);
        drawFourPointStar(ctx, fx.x, fx.y, fx.size * (1 - p * 0.45));
      }
    }
    ctx.restore();
  }

  render(rc: EffectRenderContext, coatId: CursorPetCoat): boolean {
    if (!rc.pointerInside && this.floatFx.length === 0) {
      return false;
    }

    const sec = rc.dtMs / 1000;
    const s = 13.5 * rc.scale;
    const minX = 18 * rc.scale;
    const maxX = Math.max(minX + 1, rc.width - 18 * rc.scale);
    const minY = 26 * rc.scale;
    const maxY = Math.max(minY + 1, rc.height - 10 * rc.scale);

    if (rc.pointerInside && this.cx < -500) {
      this.cx = clampNumber(rc.pointerX - 24 * rc.scale, minX, maxX);
      this.cy = clampNumber(rc.pointerY + 14 * rc.scale, minY, maxY);
      this.lastActivityAt = rc.now;
      this.nextBlinkAt = rc.now + 2400;
      this.nextEarTwitchAt = rc.now + 1800;
    } else if (this.cx > -500) {
      this.cx = clampNumber(this.cx, minX, maxX);
      this.cy = clampNumber(this.cy, minY, maxY);
    }

    // Update floating particles ('z', hearts, sparks)
    for (let i = this.floatFx.length - 1; i >= 0; i--) {
      const fx = this.floatFx[i];
      fx.life += rc.dtMs;
      if (fx.life >= fx.maxLife) {
        this.floatFx.splice(i, 1);
        continue;
      }
      fx.x += fx.vx * sec;
      fx.y += fx.vy * sec;
    }

    if (!rc.pointerInside || this.cx < -500) {
      this.drawFloatFx(rc.ctx, rc.alphaFactor, rc.rgb, rc.hiRgb);
      return this.floatFx.length > 0;
    }

    this.shakeEnergy *= Math.pow(0.9, rc.dt);

    // Blink & idle ear twitch timers
    if (rc.now >= this.nextBlinkAt) {
      this.blinkUntil = rc.now + 140;
      this.nextBlinkAt = rc.now + 2600 + Math.random() * 2400;
    }
    if (rc.now >= this.nextEarTwitchAt) {
      this.earTwitchUntil = rc.now + 220;
      this.nextEarTwitchAt = rc.now + 2200 + Math.random() * 2800;
    }

    const isDizzy = rc.now < this.dizzyUntil;
    const isSwatting = rc.now < this.swatUntil;
    const isHappy = rc.now < this.happyUntil;
    const idleMs = rc.now - this.lastActivityAt;

    const perchX = clampNumber(rc.pointerX - this.dir * 20 * rc.scale, minX, maxX);
    const perchY = clampNumber(rc.pointerY + 14 * rc.scale, minY, maxY);
    const directDist = Math.hypot(rc.pointerX - this.cx, rc.pointerY - (this.cy - 10 * rc.scale));
    const targetDx = perchX - this.cx;
    const targetDy = perchY - this.cy;
    const distToTarget = Math.hypot(targetDx, targetDy);

    const stopDist = 11 * rc.scale;
    const runDist = 92 * rc.scale;

    if (!isDizzy && distToTarget > stopDist) {
      const speedCap = (directDist > runDist ? 360 : 185) * rc.scale;
      const pull = clampNumber((distToTarget - stopDist) * 5.8, 45 * rc.scale, speedCap);
      const inv = 1 / distToTarget;
      const desiredVx = targetDx * inv * pull;
      const desiredVy = targetDy * inv * pull;
      const steer = 1 - Math.pow(0.68, rc.dt);
      this.vx += (desiredVx - this.vx) * steer;
      this.vy += (desiredVy - this.vy) * steer;
      if (Math.abs(targetDx) > 6 * rc.scale) {
        this.dir = targetDx >= 0 ? 1 : -1;
      }
      this.lastActivityAt = rc.now;
    } else {
      const brake = Math.pow(0.65, rc.dt);
      this.vx *= brake;
      this.vy *= brake;
    }

    this.cx = clampNumber(this.cx + this.vx * sec, minX, maxX);
    this.cy = clampNumber(this.cy + this.vy * sec, minY, maxY);

    const speed = Math.hypot(this.vx, this.vy);
    const isMoving = speed > 18 * rc.scale && !isDizzy;
    const runBlend = clampNumber((speed - 110 * rc.scale) / Math.max(1, 160 * rc.scale), 0, 1);

    if (isMoving) {
      this.stridePhase += speed * sec * 0.16;
    }

    const wantSit = !isMoving && !isDizzy && !isSwatting && idleMs > 650 && idleMs <= 3600 ? 1 : 0;
    const wantSleep = !isMoving && !isDizzy && !isSwatting && idleMs > 3600 ? 1 : 0;
    this.sitBlend += (wantSit - this.sitBlend) * (1 - Math.pow(0.84, rc.dt));
    this.sleepBlend += (wantSleep - this.sleepBlend) * (1 - Math.pow(0.86, rc.dt));

    if (this.sleepBlend > 0.65 && rc.now - this.lastSleepZAt > 860) {
      this.lastSleepZAt = rc.now;
      this.spawnFx(
        'z',
        this.cx + this.dir * 8 * rc.scale,
        this.cy - 18 * rc.scale,
        this.dir * 7 * rc.scale,
        -18 * rc.scale,
        1400,
        9.5 * rc.scale,
      );
    }

    const wakeHopP = rc.now < this.wakeHopUntil ? 1 - (this.wakeHopUntil - rc.now) / 260 : 0;
    const hopLift = wakeHopP > 0 ? Math.sin(wakeHopP * Math.PI) * 5.5 * rc.scale : 0;
    const gaitLift = isMoving ? Math.abs(Math.sin(this.stridePhase)) * (2.2 + runBlend * 3.8) * rc.scale : 0;
    const purrVibX = isHappy ? Math.sin(rc.now * 0.08) * 0.75 * rc.scale : 0;
    const dizzySpin = isDizzy ? Math.sin((1 - (this.dizzyUntil - rc.now) / 950) * Math.PI * 2.2) * 0.35 : 0;
    const swatP = isSwatting ? clampNumber((rc.now - this.swatStart) / 340, 0, 1) : 0;
    const swatReach = isSwatting ? Math.sin(swatP * Math.PI) : 0;
    const lungeX = swatReach * 4.5 * rc.scale;

    const palette = resolveCatCoatPalette(coatId, rc);
    const breath = Math.sin(rc.now * (this.sleepBlend > 0.5 ? 0.0024 : 0.0042)) * 0.045;
    const tailWave = Math.sin(rc.now * (isMoving ? 0.011 : 0.0036));
    const isBlinking = rc.now < this.blinkUntil;
    const isEarTwitching = rc.now < this.earTwitchUntil;

    const renderX = this.cx + purrVibX + this.dir * lungeX;
    const renderY = this.cy - hopLift - gaitLift;

    const ctx = rc.ctx;
    ctx.save();
    ctx.globalAlpha = rc.alphaFactor;

    // 1. Ground Shadow under cat
    ctx.save();
    const shadowW = s * (1.02 + this.sleepBlend * 0.25 - gaitLift * 0.02);
    const shadowH = s * (0.28 + this.sleepBlend * 0.08);
    ctx.fillStyle = rc.effectiveTheme === 'light' ? 'rgba(15, 23, 42, 0.16)' : 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(this.cx, this.cy + 2 * rc.scale, shadowW, shadowH, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Local body-space transform (flipped horizontally along facing direction)
    ctx.translate(renderX, renderY);
    const stretchX = 1 + runBlend * 0.14 + this.sleepBlend * 0.16 - this.sitBlend * 0.08;
    const stretchY = (1 - runBlend * 0.08 - this.sleepBlend * 0.34 + this.sitBlend * 0.12) * (1 + breath);
    ctx.rotate(this.dir * (dizzySpin - runBlend * 0.08));
    ctx.scale(this.dir * stretchX, stretchY);

    // 2. Articulated Tail
    ctx.save();
    const rumpX = -s * 0.72;
    const rumpY = -s * (0.48 - this.sleepBlend * 0.12);
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(palette.fur, 1);
    ctx.lineWidth = s * 0.24;
    ctx.beginPath();
    ctx.moveTo(rumpX, rumpY);
    if (this.sleepBlend > 0.5) {
      // Tail curled cozily in front of curled body
      ctx.bezierCurveTo(
        -s * 1.15,
        -s * 0.15,
        -s * 0.55,
        s * 0.22,
        s * 0.22,
        s * 0.08,
      );
    } else {
      const tipX = -s * (1.28 - runBlend * 0.15) + tailWave * s * 0.24;
      const tipY = -s * (1.25 - runBlend * 0.32) + Math.cos(rc.now * 0.004) * s * 0.14;
      ctx.bezierCurveTo(
        -s * 1.18,
        -s * 0.42,
        -s * 1.38 + tailWave * s * 0.12,
        -s * 0.95,
        tipX,
        tipY,
      );
    }
    ctx.stroke();
    if (palette.stripe && typeof ctx.setLineDash === 'function') {
      ctx.strokeStyle = rgba(palette.stripe, 0.72);
      ctx.lineWidth = s * 0.24;
      ctx.setLineDash([s * 0.16, s * 0.18]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Stride leg offsets
    const strideA = isMoving ? Math.sin(this.stridePhase) * s * (0.36 + runBlend * 0.24) : 0;
    const strideB = isMoving ? Math.sin(this.stridePhase + Math.PI) * s * (0.36 + runBlend * 0.24) : 0;
    const liftA = isMoving ? Math.max(0, -Math.cos(this.stridePhase)) * s * (0.24 + runBlend * 0.16) : 0;
    const liftB = isMoving ? Math.max(0, -Math.cos(this.stridePhase + Math.PI)) * s * (0.24 + runBlend * 0.16) : 0;
    const curlFade = 1 - this.sleepBlend;

    // 3. Far-side Legs
    if (curlFade > 0.15) {
      this.drawLeg(
        ctx,
        -s * 0.44,
        -s * 0.4,
        -s * 0.56 + strideB * curlFade,
        s * 0.02 - liftB * curlFade,
        s * 0.23,
        palette,
        true,
      );
      this.drawLeg(
        ctx,
        s * 0.34,
        -s * 0.42,
        s * 0.38 + strideA * curlFade,
        s * 0.02 - liftA * curlFade,
        s * 0.22,
        palette,
        true,
      );
    }

    // 4. Rounded Torso & Chest Bib
    ctx.save();
    const bodyY = -s * (0.56 + this.sitBlend * 0.08 - this.sleepBlend * 0.12);
    ctx.fillStyle = rgba(palette.fur, 1);
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(-s * 0.08, bodyY, s * (0.74 + this.sleepBlend * 0.12), s * (0.48 + this.sitBlend * 0.08), -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute Tabby back stripes (if striped coat)
    if (palette.stripe) {
      ctx.strokeStyle = rgba(palette.stripe, 0.72);
      ctx.lineWidth = s * 0.11;
      ctx.lineCap = 'round';
      for (const bx of [-0.36, -0.14, 0.06]) {
        ctx.beginPath();
        ctx.moveTo(s * bx, bodyY - s * 0.42);
        ctx.bezierCurveTo(s * (bx - 0.06), bodyY - s * 0.2, s * (bx - 0.03), bodyY - s * 0.05, s * bx, bodyY);
        ctx.stroke();
      }
    }

    // Contrasting Chest Tuft
    ctx.fillStyle = rgba(palette.belly, 0.94);
    ctx.beginPath();
    ctx.ellipse(s * 0.42, bodyY + s * 0.04, s * 0.22, s * 0.28, 0.18, 0, Math.PI * 2);
    ctx.fill();

    // Accent Collar + Golden Bell Charm
    ctx.strokeStyle = rgba(rc.rgb, 0.95);
    ctx.lineWidth = Math.max(1.8, s * 0.13);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s * 0.24, bodyY - s * 0.28);
    ctx.bezierCurveTo(s * 0.42, bodyY - s * 0.16, s * 0.56, bodyY - s * 0.06, s * 0.58, bodyY - s * 0.02);
    ctx.stroke();
    ctx.fillStyle = rgba(rc.hiRgb, 1);
    ctx.beginPath();
    ctx.arc(s * 0.58, bodyY + s * 0.05, s * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. Near-side Legs (+ Extended Click Swat Paw!)
    if (curlFade > 0.15) {
      this.drawLeg(
        ctx,
        -s * 0.34,
        -s * 0.38,
        -s * 0.42 + strideA * curlFade,
        s * 0.05 - liftA * curlFade,
        s * 0.25,
        palette,
        false,
      );

      if (swatReach > 0.05) {
        const localSwatX = (this.swatTargetX - renderX) * this.dir;
        const localSwatY = this.swatTargetY - renderY;
        const swatAngle = clampNumber(
          Math.atan2(localSwatY + s * 0.42, Math.max(s * 0.3, localSwatX - s * 0.36)),
          -0.95,
          0.55,
        );
        const reachDist = s * (0.45 + swatReach * 0.92);
        const pawReachX = s * 0.36 + Math.cos(swatAngle) * reachDist;
        const pawReachY = -s * 0.42 + Math.sin(swatAngle) * reachDist;
        this.drawLeg(ctx, s * 0.36, -s * 0.42, pawReachX, pawReachY, s * 0.24, palette, false);
        // Playful curved swipe trail arc aimed at click point
        ctx.save();
        ctx.strokeStyle = rgba(rc.hiRgb, swatReach * 0.85);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pawReachX + s * 0.1, pawReachY, s * 0.44, swatAngle - 0.85, swatAngle + 0.75);
        ctx.stroke();
        ctx.restore();
      } else {
        this.drawLeg(
          ctx,
          s * 0.4,
          -s * 0.4,
          s * 0.48 + strideB * curlFade,
          s * 0.05 - liftB * curlFade,
          s * 0.24,
          palette,
          false,
        );
      }
    }

    // 6. Articulated Head, Ears, Face & Tracking Eyes
    const headX = s * (0.42 + this.sleepBlend * 0.06 - this.sitBlend * 0.04);
    const headY = -s * (1.06 + this.sitBlend * 0.14 - this.sleepBlend * 0.42) + Math.sin(this.stridePhase) * s * 0.04 * (isMoving ? 1 : 0);
    const headTilt = this.sleepBlend * 0.22 + (isHappy ? -0.1 : 0) - runBlend * 0.08;

    ctx.save();
    ctx.translate(headX, headY);
    ctx.rotate(headTilt);

    // Pointed Ears (Back Ear + Front Ear)
    const earSweep = runBlend * 0.24 + (isDizzy ? 0.22 : 0);
    const earSpecs = [
      { bx: 0.26, by: -0.34, tipX: 0.36 - earSweep, tipY: -0.94, outerX: 0.52, outerY: -0.26, twitch: 0 },
      { bx: -0.28, by: -0.36, tipX: -0.34 - earSweep, tipY: -0.96, outerX: 0.02, outerY: -0.44, twitch: isEarTwitching ? -0.14 : 0 },
    ];
    for (const ear of earSpecs) {
      ctx.save();
      if (ear.twitch !== 0) ctx.rotate(ear.twitch);
      ctx.fillStyle = rgba(palette.fur, 1);
      ctx.strokeStyle = palette.rim;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(s * ear.bx, s * ear.by);
      ctx.lineTo(s * ear.tipX, s * ear.tipY);
      ctx.lineTo(s * ear.outerX, s * ear.outerY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Warm pink inner ear triangle
      ctx.fillStyle = rgba(palette.earInner, 0.85);
      ctx.beginPath();
      ctx.moveTo(s * (ear.bx + (ear.tipX - ear.bx) * 0.22), s * (ear.by + (ear.tipY - ear.by) * 0.2));
      ctx.lineTo(s * (ear.tipX * 0.92), s * (ear.tipY * 0.84));
      ctx.lineTo(s * (ear.outerX - (ear.outerX - ear.bx) * 0.24), s * (ear.outerY - (ear.outerY - ear.by) * 0.16));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Plump Rounded Head
    ctx.fillStyle = rgba(palette.fur, 1);
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.62, s * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tabby forehead 'M' markings
    if (palette.stripe) {
      ctx.strokeStyle = rgba(palette.stripe, 0.85);
      ctx.lineWidth = Math.max(1.2, s * 0.08);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s * 0.02, -s * 0.42);
      ctx.lineTo(s * 0.08, -s * 0.24);
      ctx.moveTo(s * 0.18, -s * 0.4);
      ctx.lineTo(s * 0.18, -s * 0.22);
      ctx.stroke();
    }

    // Soft Cream Muzzle Patch + Pink Nose
    ctx.fillStyle = rgba(palette.belly, 0.92);
    ctx.beginPath();
    ctx.ellipse(s * 0.28, s * 0.17, s * 0.26, s * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgba(palette.nose, 0.95);
    ctx.beginPath();
    ctx.moveTo(s * 0.34, s * 0.08);
    ctx.lineTo(s * 0.42, s * 0.14);
    ctx.lineTo(s * 0.31, s * 0.18);
    ctx.closePath();
    ctx.fill();

    // Delicate Whiskers
    ctx.strokeStyle = rc.effectiveTheme === 'light' ? 'rgba(71, 85, 105, 0.55)' : 'rgba(248, 250, 252, 0.62)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(s * 0.44, s * 0.13);
    ctx.lineTo(s * 0.82, s * 0.07);
    ctx.moveTo(s * 0.44, s * 0.19);
    ctx.lineTo(s * 0.84, s * 0.21);
    ctx.moveTo(s * 0.08, s * 0.16);
    ctx.lineTo(s * -0.26, s * 0.12);
    ctx.stroke();

    // Dynamic Eyes (Sleep / Blink / Happy ^ ^ / Dizzy X / Gaze-Tracking)
    const lookDx = (rc.pointerX - renderX) * this.dir;
    const lookDy = rc.pointerY - (renderY + headY);
    const lookLen = Math.max(1, Math.hypot(lookDx, lookDy));
    const pupilOffX = clampNumber((lookDx / lookLen) * s * 0.055, -s * 0.06, s * 0.06);
    const pupilOffY = clampNumber((lookDy / lookLen) * s * 0.045, -s * 0.05, s * 0.05);

    const eyePositions = [
      { ex: s * 0.06, ey: -s * 0.04, scaleX: 1 },
      { ex: s * 0.39, ey: -s * 0.05, scaleX: 0.86 },
    ];
    for (const ep of eyePositions) {
      if (this.sleepBlend > 0.55 || isBlinking) {
        ctx.strokeStyle = rgba(palette.eye, 0.95);
        ctx.lineWidth = Math.max(1.3, s * 0.1);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ep.ex, ep.ey + s * 0.02, s * 0.11 * ep.scaleX, 0.15, Math.PI - 0.15, false);
        ctx.stroke();
      } else if (isHappy) {
        ctx.strokeStyle = rgba(palette.eye, 0.98);
        ctx.lineWidth = Math.max(1.4, s * 0.11);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ep.ex, ep.ey + s * 0.05, s * 0.11 * ep.scaleX, Math.PI + 0.2, Math.PI * 2 - 0.2, false);
        ctx.stroke();
      } else if (isDizzy) {
        const er = s * 0.08 * ep.scaleX;
        ctx.strokeStyle = rgba(palette.eye, 0.95);
        ctx.lineWidth = Math.max(1.4, s * 0.1);
        ctx.beginPath();
        ctx.moveTo(ep.ex - er, ep.ey - er);
        ctx.lineTo(ep.ex + er, ep.ey + er);
        ctx.moveTo(ep.ex + er, ep.ey - er);
        ctx.lineTo(ep.ex - er, ep.ey + er);
        ctx.stroke();
      } else {
        // Luminous Eye + Tracking Pupil + Specular Glint
        ctx.fillStyle = rgba(palette.eye, 1);
        ctx.beginPath();
        ctx.ellipse(ep.ex, ep.ey, s * 0.13 * ep.scaleX, s * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();

        const pWidth = isSwatting ? s * 0.095 : s * 0.068;
        ctx.fillStyle = rgba(palette.pupil, 1);
        ctx.beginPath();
        ctx.ellipse(
          ep.ex + pupilOffX,
          ep.ey + pupilOffY,
          pWidth * ep.scaleX,
          s * 0.105,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.arc(ep.ex + pupilOffX - s * 0.03, ep.ey + pupilOffY - s * 0.04, s * 0.032, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Dizzy orbiting stars above head
    if (isDizzy) {
      const spinT = rc.now * 0.008;
      ctx.fillStyle = rgba(rc.hiRgb, 0.95);
      for (let i = 0; i < 3; i++) {
        const a = spinT + (i * Math.PI * 2) / 3;
        drawFourPointStar(
          ctx,
          Math.cos(a) * s * 0.56,
          -s * 0.78 + Math.sin(a) * s * 0.14,
          s * 0.18,
        );
      }
    }

    ctx.restore(); // end head
    ctx.restore(); // end cat local space

    // 7. World-space Floating Particles (sleep Zzz, happy hearts, click sparks)
    this.drawFloatFx(ctx, rc.alphaFactor, rc.rgb, rc.hiRgb);
    return true;
  }
}
