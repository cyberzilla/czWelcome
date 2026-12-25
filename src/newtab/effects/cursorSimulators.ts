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
/* 15. INTERACTIVE CAT COMPANION (2.5D SKELETAL SILHOUETTE + IK PET RIG)      */
/* -------------------------------------------------------------------------- */

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface IsoPoint {
  x: number;
  y: number;
  depth: number;
}

interface ProjectedEllipsoid {
  cx: number;
  cy: number;
  depth: number;
  pts: { x: number; y: number }[];
  sup: number[];
}

interface PawTrackState {
  id: 'legFL' | 'legFR' | 'legBL' | 'legBR';
  isFront: boolean;
  side: 1 | -1;
  wx: number;
  wz: number;
  stepStartX: number;
  stepStartZ: number;
  stepTargetX: number;
  stepTargetZ: number;
  stepU: number;
  stepping: boolean;
}

interface CatFloatFx {
  kind: 'z' | 'heart' | 'spark' | 'dust';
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
  rim: string;
  belly: Rgb;
  stripe: Rgb | null;
  earInner: Rgb;
  eye: Rgb;
  pupil: Rgb;
  nose: Rgb;
  mouth: string;
}

const CAT_ELEV_RAD = (22 * Math.PI) / 180;
const CAT_SIN_EL = Math.sin(CAT_ELEV_RAD);
const CAT_COS_EL = Math.cos(CAT_ELEV_RAD);

// Precomputed 24-direction unit circle table for zero-allocation ellipsoid hulls
const HULL_N = 24;
const HULL_COS = new Float64Array(HULL_N);
const HULL_SIN = new Float64Array(HULL_N);
for (let i = 0; i < HULL_N; i++) {
  const a = (i / HULL_N) * Math.PI * 2;
  HULL_COS[i] = Math.cos(a);
  HULL_SIN[i] = Math.sin(a);
}

function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function add3(a: Vec3, b: Vec3, scale = 1): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function len3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function norm3(v: Vec3, fallback: Vec3): Vec3 {
  const d = len3(v);
  return d > 1e-5 ? { x: v.x / d, y: v.y / d, z: v.z / d } : fallback;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function rotateYPR(p: Vec3, yaw: number, pitch: number, roll: number): Vec3 {
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const rx = p.x * cr - p.y * sr;
  const ry = p.x * sr + p.y * cr;

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const py = ry * cp - p.z * sp;
  const pz = ry * sp + p.z * cp;

  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  return {
    x: rx * cy + pz * sy,
    y: py,
    z: -rx * sy + pz * cy,
  };
}

function projectIso(p: Vec3, ox: number, oy: number, px: number): IsoPoint {
  return {
    x: ox + p.x * px,
    y: oy + (p.z * CAT_SIN_EL - p.y * CAT_COS_EL) * px,
    depth: p.z * CAT_COS_EL + p.y * CAT_SIN_EL,
  };
}

/**
 * Projects a 3D ellipsoid (center + 3 orthonormal axes + semi-axes rx, ry, rz)
 * into an exact 24-vertex 2D covariance silhouette with support distances
 * so adjacent body parts bridge along true tangent lines with zero round seams.
 */
function buildProjectedEllipsoid(
  center: Vec3,
  axX: Vec3,
  axY: Vec3,
  axZ: Vec3,
  rx: number,
  ry: number,
  rz: number,
  ox: number,
  oy: number,
  px: number,
): ProjectedEllipsoid {
  const c2 = projectIso(center, ox, oy, px);
  const vxX = axX.x * rx * px;
  const vxY = (axX.z * CAT_SIN_EL - axX.y * CAT_COS_EL) * rx * px;
  const vyX = axY.x * ry * px;
  const vyY = (axY.z * CAT_SIN_EL - axY.y * CAT_COS_EL) * ry * px;
  const vzX = axZ.x * rz * px;
  const vzY = (axZ.z * CAT_SIN_EL - axZ.y * CAT_COS_EL) * rz * px;

  const m00 = vxX * vxX + vyX * vyX + vzX * vzX + 0.01;
  const m01 = vxX * vxY + vyX * vyY + vzX * vzY;
  const m11 = vxY * vxY + vyY * vyY + vzY * vzY + 0.01;

  const pts: { x: number; y: number }[] = new Array(HULL_N);
  const sup: number[] = new Array(HULL_N);

  for (let i = 0; i < HULL_N; i++) {
    const ux = HULL_COS[i];
    const uy = HULL_SIN[i];
    const gx = m00 * ux + m01 * uy;
    const gy = m01 * ux + m11 * uy;
    const w = Math.sqrt(Math.max(1e-5, gx * ux + gy * uy));
    pts[i] = { x: c2.x + gx / w, y: c2.y + gy / w };
    sup[i] = c2.x * ux + c2.y * uy + w;
  }

  return { cx: c2.x, cy: c2.y, depth: c2.depth, pts, sup };
}

interface TubeGeom {
  pts: IsoPoint[];
  radii: number[];
  left: { x: number; y: number }[];
  right: { x: number; y: number }[];
}

function sampleQuad3(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const inv = 1 - t;
  return {
    x: inv * inv * a.x + 2 * inv * t * b.x + t * t * c.x,
    y: inv * inv * a.y + 2 * inv * t * b.y + t * t * c.y,
    z: inv * inv * a.z + 2 * inv * t * b.z + t * t * c.z,
  };
}

function buildSmoothTubeGeom(
  pts: readonly IsoPoint[],
  radii: readonly number[],
  fallbackNormal: { x: number; y: number } = { x: 1, y: 0 },
): TubeGeom | null {
  const n = pts.length;
  if (n < 2) return null;

  const left: { x: number; y: number }[] = new Array(n);
  const right: { x: number; y: number }[] = new Array(n);
  let lastNx = fallbackNormal.x;
  let lastNy = fallbackNormal.y;

  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const d = Math.hypot(dx, dy);
    let nx = lastNx;
    let ny = lastNy;
    if (d > 0.25) {
      nx = -dy / d;
      ny = dx / d;
      lastNx = nx;
      lastNy = ny;
    }
    const r = Math.max(0.5, radii[i]);
    left[i] = { x: pts[i].x + nx * r, y: pts[i].y + ny * r };
    right[i] = { x: pts[i].x - nx * r, y: pts[i].y - ny * r };
  }

  return { pts: pts.slice(), radii: radii.slice(), left, right };
}

function traceSmoothTubeClosed(ctx: CanvasRenderingContext2D, geom: TubeGeom): void {
  const { pts, radii, left, right } = geom;
  const n = pts.length;
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < n; i++) {
    const p0 = left[i - 1];
    const p1 = left[i];
    ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
  }
  ctx.lineTo(left[n - 1].x, left[n - 1].y);

  const tipC = pts[n - 1];
  const tipAng = Math.atan2(left[n - 1].y - tipC.y, left[n - 1].x - tipC.x);
  ctx.arc(tipC.x, tipC.y, Math.max(0.5, radii[n - 1]), tipAng, tipAng - Math.PI, true);

  for (let i = n - 2; i >= 0; i--) {
    const p0 = right[i + 1];
    const p1 = right[i];
    ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
  }
  ctx.lineTo(right[0].x, right[0].y);

  const baseC = pts[0];
  const baseAng = Math.atan2(right[0].y - baseC.y, right[0].x - baseC.x);
  ctx.arc(baseC.x, baseC.y, Math.max(0.5, radii[0]), baseAng, baseAng - Math.PI, true);
  ctx.closePath();
}

/**
 * Strokes only the visible limb sides and paw cap while leaving the inner shoulder/hip root open
 * so the leg blends seamlessly out of the torso without an artificial circular hip seam.
 */
function traceOpenLimbRim(ctx: CanvasRenderingContext2D, geom: TubeGeom, startIdx = 2): void {
  const { pts, radii, left, right } = geom;
  const n = pts.length;
  const sIdx = Math.min(Math.max(0, startIdx), n - 2);
  ctx.beginPath();
  ctx.moveTo(left[sIdx].x, left[sIdx].y);
  for (let i = sIdx + 1; i < n; i++) {
    const p0 = left[i - 1];
    const p1 = left[i];
    ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
  }
  ctx.lineTo(left[n - 1].x, left[n - 1].y);

  const tipC = pts[n - 1];
  const tipAng = Math.atan2(left[n - 1].y - tipC.y, left[n - 1].x - tipC.x);
  ctx.arc(tipC.x, tipC.y, Math.max(0.5, radii[n - 1]), tipAng, tipAng - Math.PI, true);

  for (let i = n - 2; i >= sIdx; i--) {
    const p0 = right[i + 1];
    const p1 = right[i];
    ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
  }
  ctx.lineTo(right[sIdx].x, right[sIdx].y);
}

function traceEllipsoid(ctx: CanvasRenderingContext2D, e: ProjectedEllipsoid): void {
  const n = HULL_N;
  ctx.beginPath();
  ctx.moveTo(
    (e.pts[n - 1].x + e.pts[0].x) * 0.5,
    (e.pts[n - 1].y + e.pts[0].y) * 0.5,
  );
  for (let i = 0; i < n; i++) {
    const p0 = e.pts[i];
    const p1 = e.pts[(i + 1) % n];
    ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
  }
  ctx.closePath();
}

function traceBridgedEllipsoids(
  ctx: CanvasRenderingContext2D,
  a: ProjectedEllipsoid,
  b: ProjectedEllipsoid,
): void {
  const hullPts: { x: number; y: number }[] = new Array(HULL_N);
  for (let i = 0; i < HULL_N; i++) {
    hullPts[i] = a.sup[i] >= b.sup[i] ? a.pts[i] : b.pts[i];
  }
  ctx.beginPath();
  ctx.moveTo(
    (hullPts[HULL_N - 1].x + hullPts[0].x) * 0.5,
    (hullPts[HULL_N - 1].y + hullPts[0].y) * 0.5,
  );
  for (let i = 0; i < HULL_N; i++) {
    const p0 = hullPts[i];
    const p1 = hullPts[(i + 1) % HULL_N];
    ctx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
  }
  ctx.closePath();
}

function solveTwoBoneIK(
  hip: Vec3,
  target: Vec3,
  l1: number,
  l2: number,
  poleHint: Vec3,
): { knee: Vec3; paw: Vec3 } {
  let delta = sub3(target, hip);
  let dist = len3(delta);
  const maxReach = (l1 + l2) * 0.985;
  let paw = target;
  if (dist > maxReach) {
    const clamped = Math.min(dist, maxReach * 1.16);
    paw = add3(hip, delta, clamped / Math.max(1e-4, dist));
    delta = sub3(paw, hip);
    dist = len3(delta);
  }
  const minReach = Math.max(1.2, Math.abs(l1 - l2) + 0.5);
  const effDist = Math.max(dist, minReach);
  const dir = norm3(delta, v3(0, -1, 0));

  let bendAxis = add3(poleHint, dir, -dot3(poleHint, dir));
  if (len3(bendAxis) < 0.05) {
    bendAxis = add3(v3(0, 1, 0), dir, -dir.y);
  }
  bendAxis = norm3(bendAxis, v3(0, 0, 1));

  const cosLaw = clampNumber((l1 * l1 - l2 * l2 + effDist * effDist) / (2 * effDist), -l1, l1);
  const bendH = Math.sqrt(Math.max(0, l1 * l1 - cosLaw * cosLaw));
  const knee = add3(add3(hip, dir, cosLaw), bendAxis, bendH);
  return { knee, paw };
}

function traceEarTriangle(
  ctx: CanvasRenderingContext2D,
  pBaseInner: IsoPoint,
  pTip: IsoPoint,
  pBaseOuter: IsoPoint,
): void {
  const midX = (pBaseInner.x + pBaseOuter.x) * 0.5;
  const ctrlL = {
    x: (pBaseInner.x + pTip.x) * 0.5 + (pBaseInner.x - midX) * 0.14,
    y: (pBaseInner.y + pTip.y) * 0.5 - 0.8,
  };
  const ctrlR = {
    x: (pBaseOuter.x + pTip.x) * 0.5 + (pBaseOuter.x - midX) * 0.14,
    y: (pBaseOuter.y + pTip.y) * 0.5 - 0.8,
  };
  ctx.beginPath();
  ctx.moveTo(pBaseInner.x, pBaseInner.y);
  ctx.quadraticCurveTo(ctrlL.x, ctrlL.y, pTip.x, pTip.y);
  ctx.quadraticCurveTo(ctrlR.x, ctrlR.y, pBaseOuter.x, pBaseOuter.y);
  ctx.closePath();
}

function resolveCatCoatPalette(
  coat: CursorPetCoat,
  rc: EffectRenderContext,
): CatCoatColors {
  if (coat === 'orange') {
    return {
      fur: [238, 142, 53],
      rim: 'rgba(155, 65, 10, 0.35)',
      belly: [255, 245, 222],
      stripe: [197, 95, 20],
      earInner: [248, 184, 162],
      eye: [255, 236, 179],
      pupil: [24, 12, 5],
      nose: [240, 122, 138],
      mouth: '#6b1420',
    };
  }
  if (coat === 'accent') {
    return {
      fur: mixRgb(rc.rgb, [16, 20, 32], 0.14),
      rim: rgba(mixRgb(rc.hiRgb, [255, 255, 255], 0.4), 0.24),
      belly: mixRgb(rc.hiRgb, [255, 255, 255], 0.65),
      stripe: mixRgb(rc.rgb, [15, 23, 42], 0.44),
      earInner: [244, 168, 184],
      eye: rc.hiRgb,
      pupil: [14, 18, 30],
      nose: [244, 124, 142],
      mouth: '#7f1d1d',
    };
  }
  return {
    fur: [12, 13, 17],
    rim: 'rgba(72, 76, 90, 0.28)',
    belly: [242, 244, 248],
    stripe: null,
    earInner: [12, 13, 17],
    eye: [236, 176, 48],
    pupil: [10, 10, 13],
    nose: [238, 120, 140],
    mouth: '#a32a38',
  };
}

export type CatClickKind = 'left' | 'right' | 'both';
export type CatIdleAction = 'none' | 'chase-tail' | 'meow' | 'shake' | 'stretch';

export class CatCompanionEngine {
  private cx = -999;
  private cy = -999;
  private vx = 0;
  private vy = 0;
  private yaw = 0.45;
  private headYaw = 0.45;
  private headPitch = 0;
  private headRoll = 0;
  private gazeX = 0;
  private gazeY = 0;

  private stridePhase = 0;
  private pointerSpeed = 0;
  private runBlend = 0;
  private sitBlend = 0;
  private sleepBlend = 0;
  private dizzyBlend = 0;
  private dragBlend = 0;
  private happyBlend = 0;
  private bodyLift = 0;
  private lastActivityAt = 0;
  private wakeHopUntil = 0;
  private swatStart = 0;
  private swatUntil = 0;
  private swatDuration = 480;
  private swatKind: CatClickKind = 'left';
  private swatTargetX = 0;
  private swatTargetY = 0;
  private swatSide: 1 | -1 = 1;
  private rollUntil = 0;
  private rollDir: 1 | -1 = 1;
  private rollAngle = 0;
  private rollOmega = 0;
  private rollBlend = 0;
  private rollLandingTarget: number | null = null;
  private dizzyUntil = 0;
  private happyUntil = 0;
  private idleAction: CatIdleAction = 'none';
  private lastIdleAction: CatIdleAction = 'none';
  private idleActionStart = 0;
  private idleActionUntil = 0;
  private nextIdleActionAt = 0;
  private idleActionDir: 1 | -1 = 1;
  private lastRunDustAt = 0;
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

  private paws: PawTrackState[] = [
    { id: 'legFL', isFront: true, side: 1, wx: 5.5, wz: 10.5, stepStartX: 5.5, stepStartZ: 10.5, stepTargetX: 5.5, stepTargetZ: 10.5, stepU: 0, stepping: false },
    { id: 'legFR', isFront: true, side: -1, wx: -5.5, wz: 10.5, stepStartX: -5.5, stepStartZ: 10.5, stepTargetX: -5.5, stepTargetZ: 10.5, stepU: 0, stepping: false },
    { id: 'legBL', isFront: false, side: 1, wx: 6.2, wz: -10.5, stepStartX: 6.2, stepStartZ: -10.5, stepTargetX: 6.2, stepTargetZ: -10.5, stepU: 0, stepping: false },
    { id: 'legBR', isFront: false, side: -1, wx: -6.2, wz: -10.5, stepStartX: -6.2, stepStartZ: -10.5, stepTargetX: -6.2, stepTargetZ: -10.5, stepU: 0, stepping: false },
  ];

  private floatFx: CatFloatFx[] = [];

  reset() {
    this.cx = -999;
    this.cy = -999;
    this.vx = 0;
    this.vy = 0;
    this.yaw = 0.45;
    this.headYaw = 0.45;
    this.headPitch = 0;
    this.headRoll = 0;
    this.gazeX = 0;
    this.gazeY = 0;
    this.stridePhase = 0;
    this.pointerSpeed = 0;
    this.runBlend = 0;
    this.sitBlend = 0;
    this.sleepBlend = 0;
    this.dizzyBlend = 0;
    this.dragBlend = 0;
    this.happyBlend = 0;
    this.bodyLift = 0;
    this.lastActivityAt = 0;
    this.wakeHopUntil = 0;
    this.swatStart = 0;
    this.swatUntil = 0;
    this.swatDuration = 480;
    this.swatKind = 'left';
    this.rollUntil = 0;
    this.rollDir = 1;
    this.rollAngle = 0;
    this.rollOmega = 0;
    this.rollBlend = 0;
    this.rollLandingTarget = null;
    this.dizzyUntil = 0;
    this.happyUntil = 0;
    this.idleAction = 'none';
    this.lastIdleAction = 'none';
    this.idleActionStart = 0;
    this.idleActionUntil = 0;
    this.nextIdleActionAt = 0;
    this.idleActionDir = 1;
    this.lastRunDustAt = 0;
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
    for (const p of this.paws) {
      p.stepping = false;
      p.stepU = 0;
    }
  }

  private spawnFx(kind: CatFloatFx['kind'], x: number, y: number, vx: number, vy: number, maxLife: number, size: number) {
    if (this.floatFx.length >= 28) this.floatFx.shift();
    this.floatFx.push({ kind, x, y, vx, vy, life: 0, maxLife, size });
  }

  private clearIdleAction(now: number, delayMs = 2200 + Math.random() * 1100) {
    this.idleAction = 'none';
    this.idleActionUntil = 0;
    this.nextIdleActionAt = now + delayMs;
  }

  private triggerIdleAction(now: number, action?: Exclude<CatIdleAction, 'none'>) {
    const candidates: ReadonlyArray<Exclude<CatIdleAction, 'none'>> = [
      'chase-tail',
      'meow',
      'shake',
      'stretch',
    ];
    let chosen: Exclude<CatIdleAction, 'none'>;
    if (action) {
      chosen = action;
    } else {
      const pool = candidates.filter((c) => c !== this.lastIdleAction);
      chosen = pool[Math.floor(Math.random() * pool.length)] ?? 'meow';
    }
    if (this.sleepBlend > 0.35 && now >= this.wakeHopUntil) {
      this.wakeHopUntil = now + 240;
      this.sleepBlend = 0;
    }
    this.idleAction = chosen;
    this.lastIdleAction = chosen;
    this.idleActionStart = now;
    const duration = chosen === 'chase-tail'
      ? 1850
      : chosen === 'stretch'
        ? 1550
        : 1450;
    this.idleActionUntil = now + duration;
    this.idleActionDir = Math.random() >= 0.5 ? 1 : -1;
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
      if (dist > 4) {
        this.clearIdleAction(now);
      }
      if (elapsed < 350) {
        const instSpeed = (dist / Math.max(12, elapsed)) * 1000;
        this.pointerSpeed = this.pointerSpeed * 0.55 + Math.min(instSpeed, 1400 * scale) * 0.45;
      } else {
        this.pointerSpeed *= 0.35;
      }

      if (dist > 14 && elapsed < 140 && (this.prevStepDx !== 0 || this.prevStepDy !== 0)) {
        const prevMag = Math.hypot(this.prevStepDx, this.prevStepDy);
        if (prevMag > 10) {
          const cosTheta = (dx * this.prevStepDx + dy * this.prevStepDy) / (dist * prevMag);
          if (cosTheta < -0.35) {
            this.shakeEnergy += clampNumber(dist / 36, 0.7, 1.6);
            if (this.shakeEnergy >= 3.8 && now >= this.dizzyUntil) {
              this.dizzyUntil = now + 980;
              this.shakeEnergy = 0;
              const fxY = (this.cy > -500 ? this.cy : y) - 24 * scale;
              const fxX = this.cx > -500 ? this.cx : x;
              this.spawnFx('spark', fxX, fxY, -20 * scale, -32 * scale, 520, 4.2 * scale);
              this.spawnFx('spark', fxX, fxY, 20 * scale, -34 * scale, 520, 4.2 * scale);
            }
          }
        }
      }

      // Gentle cursor hover/rub over resting cat triggers purr + happy crescents
      if (this.cx > -500 && dist > 1.5 && dist < 24 && now > this.dizzyUntil) {
        const dCat = Math.hypot(x - this.cx, y - (this.cy - 14 * scale));
        if (dCat < 28 * scale) {
          this.happyUntil = now + 850;
          if (now - this.lastHappyFxAt > 420) {
            this.lastHappyFxAt = now;
            this.spawnFx(
              'heart',
              this.cx + (Math.random() - 0.5) * 10 * scale,
              this.cy - 28 * scale,
              (Math.random() - 0.5) * 10,
              -24 * scale,
              900,
              6.5 * scale,
            );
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

  onClick(x: number, y: number, now: number, scale: number, kind: CatClickKind = 'left') {
    this.lastActivityAt = now;
    this.clearIdleAction(now, 2500 + Math.random() * 1200);
    if (this.sleepBlend > 0.35) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }
    this.rollUntil = 0;
    this.rollAngle = 0;
    this.rollOmega = 0;
    this.rollBlend = 0;
    this.rollLandingTarget = null;

    this.swatKind = kind;
    this.swatDuration = kind === 'both' ? 540 : 480;
    this.swatStart = now;
    this.swatUntil = now + this.swatDuration;
    this.swatTargetX = x;
    this.swatTargetY = y;
    this.swatSide = kind === 'right' ? -1 : 1;

    const sparkCount = kind === 'both' ? 5 : 3;
    const sparkSpeed = (kind === 'both' ? 54 : 42) * scale;
    const sparkSize = (kind === 'both' ? 4.8 : 4.2) * scale;
    for (let i = 0; i < sparkCount; i++) {
      const spread = sparkCount > 1 ? -1.0 + (2.0 * i) / (sparkCount - 1) : 0;
      const a = spread + (Math.random() - 0.5) * 0.25;
      this.spawnFx(
        'spark',
        x,
        y,
        Math.cos(a) * sparkSpeed,
        Math.sin(a) * sparkSpeed - 18 * scale,
        kind === 'both' ? 480 : 420,
        sparkSize,
      );
    }
  }

  onScroll(deltaX: number, deltaY: number, now: number, _scale: number) {
    const primaryDelta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
    if (!Number.isFinite(primaryDelta) || Math.abs(primaryDelta) < 0.5) {
      return;
    }
    this.lastActivityAt = now;
    this.clearIdleAction(now, 2500 + Math.random() * 1200);
    if (this.sleepBlend > 0.35 && now >= this.wakeHopUntil) {
      this.wakeHopUntil = now + 260;
      this.sleepBlend = 0;
    }
    // Interrupt any lingering swat cleanly so the somersault roll takes over immediately
    this.swatUntil = Math.min(this.swatUntil, now);
    this.rollDir = primaryDelta >= 0 ? 1 : -1;
    const spinMag = clampNumber(Math.abs(primaryDelta) * 0.085, 7.2, 18.0);
    this.rollOmega = this.rollDir * spinMag;
    this.rollUntil = now + 260;
    this.rollLandingTarget = null;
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
      } else if (fx.kind === 'dust') {
        ctx.fillStyle = rgba(hiRgb, a * 0.42);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.size * (0.65 + p * 0.9), 0, Math.PI * 2);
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
    const px = 0.92 * rc.scale; // ~38-44px crisp cat silhouette at 100% scale
    const minX = 28 * rc.scale;
    const maxX = Math.max(minX + 1, rc.width - 28 * rc.scale);
    const minY = 40 * rc.scale;
    const maxY = Math.max(minY + 1, rc.height - 14 * rc.scale);

    if (rc.pointerInside && this.cx < -500) {
      this.cx = clampNumber(rc.pointerX - 24 * rc.scale, minX, maxX);
      this.cy = clampNumber(rc.pointerY + 16 * rc.scale, minY, maxY);
      this.yaw = Math.atan2(rc.pointerX - this.cx, rc.pointerY - this.cy);
      this.headYaw = this.yaw;
      this.lastActivityAt = rc.now;
      this.nextIdleActionAt = rc.now + 2200 + Math.random() * 1000;
      this.nextBlinkAt = rc.now + 2200;
      this.nextEarTwitchAt = rc.now + 1700;
    } else if (this.cx > -500) {
      this.cx = clampNumber(this.cx, minX, maxX);
      this.cy = clampNumber(this.cy, minY, maxY);
    }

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

    if (rc.now >= this.nextBlinkAt) {
      this.blinkUntil = rc.now + 135;
      this.nextBlinkAt = rc.now + 2400 + Math.random() * 2400;
    }
    if (rc.now >= this.nextEarTwitchAt) {
      this.earTwitchUntil = rc.now + 220;
      this.nextEarTwitchAt = rc.now + 2200 + Math.random() * 2600;
    }

    const rollActive = rc.now < this.rollUntil;
    if (rollActive) {
      this.rollAngle += this.rollOmega * sec;
      this.rollBlend += (1 - this.rollBlend) * (1 - Math.pow(0.55, rc.dt));
    } else if (this.rollBlend > 0.005 || Math.abs(this.rollAngle) > 0.005) {
      if (this.rollLandingTarget === null) {
        const turns = this.rollAngle / (Math.PI * 2);
        const targetTurn = this.rollDir >= 0
          ? (Math.abs(this.rollAngle) < 0.4 ? 0 : Math.ceil(turns))
          : (Math.abs(this.rollAngle) < 0.4 ? 0 : Math.floor(turns));
        this.rollLandingTarget = targetTurn * Math.PI * 2;
      }
      const rem = this.rollLandingTarget - this.rollAngle;
      if (Math.abs(rem) <= 0.04) {
        this.rollAngle = 0;
        this.rollOmega = 0;
        this.rollBlend = 0;
        this.rollLandingTarget = null;
      } else {
        const dirToTarget = rem >= 0 ? 1 : -1;
        const stepSpeed = Math.max(4.5, Math.min(Math.abs(this.rollOmega) || 9.0, Math.abs(rem) * 7.5));
        const deltaA = dirToTarget * stepSpeed * sec;
        if (Math.abs(deltaA) >= Math.abs(rem)) {
          this.rollAngle = 0;
          this.rollOmega = 0;
          this.rollBlend = 0;
          this.rollLandingTarget = null;
        } else {
          this.rollAngle += deltaA;
          if (Math.abs(rem) < 1.1) {
            this.rollBlend *= Math.pow(0.72, rc.dt);
          }
        }
      }
    } else {
      this.rollAngle = 0;
      this.rollBlend = 0;
      this.rollLandingTarget = null;
    }

    const isRolling = this.rollBlend > 0.015;
    const isDizzy = rc.now < this.dizzyUntil && !isRolling;
    const isSwatting = rc.now < this.swatUntil && !isRolling;
    const isHappy = rc.now < this.happyUntil && !isRolling;
    const idleMs = rc.now - this.lastActivityAt;

    const directDx = rc.pointerX - this.cx;
    const directDy = rc.pointerY - this.cy;
    const directDist = Math.hypot(directDx, directDy);

    const stopDist = 34 * rc.scale;
    this.pointerSpeed *= Math.pow(directDist > stopDist ? 0.93 : 0.80, rc.dt);

    const normPointerFast = clampNumber((this.pointerSpeed - 185 * rc.scale) / Math.max(1, 320 * rc.scale), 0, 1);
    const distUrgency = clampNumber((directDist - 155 * rc.scale) / Math.max(1, 145 * rc.scale), 0, 1);
    const sprintIntent = Math.max(normPointerFast, distUrgency);

    if (!isDizzy && directDist > stopDist) {
      this.clearIdleAction(rc.now);
      const chaseExcess = directDist - stopDist;
      const walkCap = (84 + 38 * clampNumber(directDist / (115 * rc.scale), 0, 1)) * rc.scale;
      const runCap = 395 * rc.scale;
      const speedCap = walkCap + (runCap - walkCap) * sprintIntent;
      const pull = clampNumber(chaseExcess * (3.6 + 3.4 * sprintIntent), 40 * rc.scale, speedCap);
      const inv = 1 / directDist;
      const desiredVx = directDx * inv * pull;
      const desiredVy = directDy * inv * pull;
      const steer = 1 - Math.pow(0.68, rc.dt);
      this.vx += (desiredVx - this.vx) * steer;
      this.vy += (desiredVy - this.vy) * steer;
      this.lastActivityAt = rc.now;
    } else {
      const brake = Math.pow(0.62, rc.dt);
      this.vx *= brake;
      this.vy *= brake;
    }

    this.cx = clampNumber(this.cx + this.vx * sec, minX, maxX);
    this.cy = clampNumber(this.cy + this.vy * sec, minY, maxY);

    const speed = Math.hypot(this.vx, this.vy);
    const isMoving = speed > 16 * rc.scale && !isDizzy;
    const speedRunRatio = clampNumber((speed - 140 * rc.scale) / Math.max(1, 185 * rc.scale), 0, 1);
    const targetRunBlend = isMoving ? clampNumber(Math.max(sprintIntent * 0.92, speedRunRatio), 0, 1) : 0;
    const runEase = targetRunBlend > this.runBlend
      ? 1 - Math.pow(0.76, rc.dt)
      : 1 - Math.pow(0.86, rc.dt);
    this.runBlend += (targetRunBlend - this.runBlend) * runEase;
    const runBlend = this.runBlend;

    // Emit faint trailing dust puffs only when sprinting at high gallop speed
    if (isMoving && runBlend > 0.55 && rc.now - this.lastRunDustAt > 95) {
      this.lastRunDustAt = rc.now;
      const invSpd = 1 / Math.max(1, speed);
      this.spawnFx(
        'dust',
        this.cx - this.vx * invSpd * 10 * rc.scale + (Math.random() - 0.5) * 6 * rc.scale,
        this.cy - this.vy * invSpd * 6 * rc.scale,
        -this.vx * 0.14 + (Math.random() - 0.5) * 14 * rc.scale,
        -12 * rc.scale - Math.random() * 10 * rc.scale,
        360,
        2.6 * rc.scale,
      );
    }

    // Autonomous playful idle state machine when mouse sits still
    const canPlayIdle = !isMoving && !isDizzy && !isSwatting && !isRolling && !isHappy && !rc.pointerDown;
    if (canPlayIdle) {
      if (this.nextIdleActionAt === 0) {
        this.nextIdleActionAt = rc.now + 2200 + Math.random() * 1000;
      }
      if (this.idleAction !== 'none' && rc.now >= this.idleActionUntil) {
        this.idleAction = 'none';
        this.idleActionUntil = 0;
        this.nextIdleActionAt = rc.now + 6500 + Math.random() * 4500;
      } else if (this.idleAction === 'none' && rc.now >= this.nextIdleActionAt && idleMs >= 1800) {
        this.triggerIdleAction(rc.now);
      }
    } else if (this.idleAction !== 'none' && (isDizzy || isSwatting || isRolling || rc.pointerDown)) {
      this.clearIdleAction(rc.now, 2400 + Math.random() * 1000);
    }

    const activeIdle = this.idleAction;
    const idleActionP = activeIdle !== 'none'
      ? clampNumber((rc.now - this.idleActionStart) / Math.max(1, this.idleActionUntil - this.idleActionStart), 0, 1)
      : 0;
    const idleActionEnv = activeIdle !== 'none' ? Math.sin(idleActionP * Math.PI) : 0;
    const chaseTailMix = activeIdle === 'chase-tail' ? Math.pow(idleActionEnv, 0.55) : 0;
    const meowMix = activeIdle === 'meow' ? Math.pow(idleActionEnv, 0.6) : 0;
    const shakeIdleMix = activeIdle === 'shake' ? Math.pow(idleActionEnv, 0.6) : 0;
    const stretchIdleMix = activeIdle === 'stretch' ? Math.pow(idleActionEnv, 0.65) : 0;

    // Continuous 360-degree 2.5D body yaw steering (+ circular spin during tail chase!)
    if (chaseTailMix > 0.05) {
      this.yaw = wrapAngle(this.yaw + this.idleActionDir * 5.8 * sec * chaseTailMix);
    } else if (isMoving) {
      const desiredYaw = Math.atan2(this.vx, this.vy / Math.max(0.45, CAT_SIN_EL));
      this.yaw = wrapAngle(this.yaw + wrapAngle(desiredYaw - this.yaw) * (1 - Math.pow(0.7, rc.dt)));
    } else if (isSwatting) {
      const clickYaw = Math.atan2(this.swatTargetX - this.cx, (this.swatTargetY - this.cy) / Math.max(0.45, CAT_SIN_EL));
      this.yaw = wrapAngle(this.yaw + wrapAngle(clickYaw - this.yaw) * (1 - Math.pow(0.62, rc.dt)));
    }

    if (chaseTailMix > 0.05) {
      this.stridePhase += sec * 13.5 * chaseTailMix;
    } else if (isMoving) {
      const cycleRate = 0.095 - runBlend * 0.025;
      this.stridePhase += (speed / Math.max(0.5, px)) * sec * cycleRate;
    }

    const wantSit = !isMoving && !isDizzy && !isSwatting && !isRolling
      ? (activeIdle === 'meow' ? 0.72 : activeIdle === 'none' && idleMs > 750 && idleMs <= 3800 ? 1 : 0)
      : 0;
    const wantSleep = !isMoving && !isDizzy && !isSwatting && !isRolling && activeIdle === 'none' && idleMs > 3800 ? 1 : 0;
    this.sitBlend += (wantSit - this.sitBlend) * (1 - Math.pow(0.84, rc.dt));
    this.sleepBlend += (wantSleep - this.sleepBlend) * (1 - Math.pow(0.86, rc.dt));
    this.dizzyBlend += ((isDizzy ? 1 : 0) - this.dizzyBlend) * (1 - Math.pow(0.68, rc.dt));
    const wantDrag = ((rc.pointerDown && isMoving && !isSwatting && !isRolling && !isDizzy) || stretchIdleMix > 0.05) ? 1 : 0;
    this.dragBlend += (Math.max(wantDrag, stretchIdleMix) - this.dragBlend) * (1 - Math.pow(0.72, rc.dt));
    const wantHappy = ((isHappy && !isMoving && !isSwatting && !isDizzy) || shakeIdleMix > 0.05) ? 1 : 0;
    this.happyBlend += (Math.max(wantHappy, shakeIdleMix) - this.happyBlend) * (1 - Math.pow(0.74, rc.dt));

    if (this.sleepBlend > 0.65 && rc.now - this.lastSleepZAt > 860) {
      this.lastSleepZAt = rc.now;
      this.spawnFx(
        'z',
        this.cx + Math.sin(this.yaw) * 8 * rc.scale,
        this.cy - 20 * rc.scale,
        7 * rc.scale,
        -19 * rc.scale,
        1400,
        9.5 * rc.scale,
      );
    }

    const wakeHopP = rc.now < this.wakeHopUntil ? 1 - (this.wakeHopUntil - rc.now) / 260 : 0;
    const hopLift = wakeHopP > 0 ? Math.sin(wakeHopP * Math.PI) * 7.5 : 0;
    const swatP = isSwatting ? clampNumber((rc.now - this.swatStart) / Math.max(1, this.swatDuration), 0, 1) : 0;
    const isDoubleSwat = isSwatting && this.swatKind === 'both';
    const isSingleRearSwat = isSwatting && !isDoubleSwat;
    let rearBlend = 0;
    let swatExtend = 0;
    let leapArc = 0;
    if (isSingleRearSwat) {
      if (swatP < 0.24) {
        const u = swatP / 0.24;
        rearBlend = Math.sin(u * Math.PI * 0.5);
        swatExtend = rearBlend * 0.55;
      } else if (swatP < 0.72) {
        rearBlend = 1;
        const holdU = (swatP - 0.24) / 0.48;
        swatExtend = holdU < 0.25 ? 0.55 + (holdU / 0.25) * 0.45 : 1;
      } else {
        const u = (swatP - 0.72) / 0.28;
        const easeOut = Math.cos(u * Math.PI * 0.5);
        rearBlend = easeOut;
        swatExtend = easeOut;
      }
    } else if (isDoubleSwat) {
      leapArc = Math.sin(swatP * Math.PI);
      rearBlend = Math.min(1, leapArc * 1.35);
      swatExtend = rearBlend;
    }

    const happyRise = this.happyBlend;
    const dizzyTuck = this.dizzyBlend;
    const dragTuck = this.dragBlend;
    const effectiveMove = isMoving || chaseTailMix > 0.12;
    const shakeHop = shakeIdleMix > 0.05 ? Math.abs(Math.sin(rc.now * 0.022)) * 2.2 * shakeIdleMix : 0;
    // True feline gallop suspension arc vs gentle grounded walk / shake hop
    const runBounce = isMoving ? runBlend * (1.8 + 3.4 * Math.max(0, Math.sin(this.stridePhase - 0.35))) : 0;
    const leapLift = isDoubleSwat ? leapArc * 12.0 : 0;
    this.bodyLift += (hopLift + runBounce + leapLift + shakeHop - this.bodyLift) * (1 - Math.pow(0.65, rc.dt));

    // Smoothly orient head yaw/pitch/roll + eye gaze directly toward cursor (or back at chasing tail / up to meow!)
    const aimYaw = directDist > 8 ? Math.atan2(directDx, directDy / Math.max(0.45, CAT_SIN_EL)) : this.yaw;
    let relAimYaw = wrapAngle(aimYaw - this.yaw);
    relAimYaw = clampNumber(relAimYaw, -0.95, 0.95);
    const targetHeadYaw = dizzyTuck > 0.2
      ? Math.sin(rc.now * 0.012) * 0.22 * dizzyTuck
      : chaseTailMix > 0.05
        ? this.idleActionDir * 1.15 * chaseTailMix
        : this.sleepBlend > 0.4
          ? 0.45 * (1 - this.sleepBlend)
          : relAimYaw * (1 - runBlend * 0.55) * (1 - this.rollBlend) * (1 - rearBlend * 0.35);
    const targetHeadPitch = dizzyTuck > 0.1
      ? lerp3(v3(0, 0, 0), v3(0, -0.78, 0), dizzyTuck).y
      : chaseTailMix > 0.05
        ? 0.20 * chaseTailMix
        : meowMix > 0.05
          ? -0.22 * meowMix
          : isMoving
            ? 0.18 * runBlend - dragTuck * 0.25
            : this.sleepBlend > 0.4
              ? 0.32 * this.sleepBlend
              : rearBlend > 0.05
                ? -0.18 * rearBlend
                : clampNumber(-directDy * 0.0022, -0.35, 0.28);
    const targetHeadRoll = dizzyTuck > 0.1
      ? (Math.PI * 0.92 + Math.sin(rc.now * 0.018) * 0.14) * dizzyTuck
      : shakeIdleMix > 0.05 || isHappy
        ? Math.sin(rc.now * 0.042) * 0.14 * Math.max(0.6, shakeIdleMix) - 0.08
        : meowMix > 0.05
          ? this.idleActionDir * 0.16 * meowMix
          : chaseTailMix > 0.05
            ? -this.idleActionDir * 0.18 * chaseTailMix
            : isSingleRearSwat
              ? this.swatSide * 0.16 * rearBlend
              : -targetHeadYaw * 0.16 * (1 - this.rollBlend);

    const headEase = 1 - Math.pow(0.75, rc.dt);
    this.headYaw += (targetHeadYaw - this.headYaw) * headEase;
    this.headPitch += (targetHeadPitch - this.headPitch) * headEase;
    this.headRoll += (targetHeadRoll - this.headRoll) * headEase;
    const targetGazeX = chaseTailMix > 0.05
      ? clampNumber(this.idleActionDir * 0.9, -1, 1)
      : clampNumber(wrapAngle(aimYaw - (this.yaw + this.headYaw)) * 1.4, -1, 1);
    const targetGazeY = clampNumber(-directDy * 0.003, -0.7, 0.7);
    this.gazeX += (targetGazeX - this.gazeX) * headEase;
    this.gazeY += (targetGazeY - this.gazeY) * headEase;

    // Skeletal spine centers in cat-local 3D space (compact low-slung Void Cat + dynamic gallop arc/stretch)
    const breathe = Math.sin(rc.now * (this.sleepBlend > 0.5 ? 0.0025 : 0.0042));
    const curlTwist = this.sleepBlend * 0.65;
    const walkSin2 = Math.sin(this.stridePhase * 2);
    const gallopWave = isMoving ? runBlend * Math.cos(this.stridePhase - 0.28) * (1 - dragTuck) : 0;
    const gallopExtend = Math.max(0, gallopWave);
    const gallopCollect = Math.max(0, -gallopWave);
    const chestFlexZ = gallopExtend * 3.6 - gallopCollect * 1.4;
    const pelvisFlexZ = -gallopExtend * 3.6 + gallopCollect * 2.4;
    const walkBobY = effectiveMove ? walkSin2 * (0.45 + runBlend * 1.4) * (1 - dragTuck * 0.7) : 0;
    const gentleWiggleX = (happyRise * 1.1 + shakeIdleMix * 0.7) * Math.sin(rc.now * 0.042);
    const tailChaseBendX = this.idleActionDir * chaseTailMix * 2.2;
    const swayX = (effectiveMove ? Math.sin(this.stridePhase) * 0.95 * (1 - runBlend * 0.65) : 0) + gentleWiggleX;

    const rollTuck = this.rollBlend;
    const standingPelvis = v3(
      swayX * 0.7 + curlTwist * 2.2 + tailChaseBendX,
      10.6 - this.sitBlend * 4.0 - this.sleepBlend * 4.4 + this.bodyLift + walkBobY * 0.5 + gallopCollect * 0.9 + dragTuck * 1.2,
      -7.4 + pelvisFlexZ + this.sitBlend * 4.2 + curlTwist * 1.8 + chaseTailMix * 1.4,
    );
    const standingChest = v3(
      swayX * 0.55 + curlTwist * 0.4 + tailChaseBendX * 0.45,
      11.6 + this.sitBlend * 3.6 - this.sleepBlend * 5.2 + this.bodyLift + walkBobY * 0.7 - gallopExtend * 0.7 + breathe * 0.35 - dragTuck * 5.0,
      6.6 + chestFlexZ - this.sitBlend * 4.2 + dragTuck * 2.0,
    );

    // Bipedal reared-up stance (Left click, Right click, Middle-click air leap, Gentle shake)
    const uprightStrength = Math.max(rearBlend, happyRise * 0.75);
    const rearPelvis = v3(gentleWiggleX * 0.7, 7.6 + this.bodyLift, -2.6);
    const rearChest = v3(
      gentleWiggleX * 0.8 + (isSingleRearSwat ? -this.swatSide * 1.1 * rearBlend : 0),
      15.8 + this.bodyLift,
      1.6,
    );
    let pelvisLocal = uprightStrength > 0.01 ? lerp3(standingPelvis, rearPelvis, uprightStrength) : standingPelvis;
    let chestLocal = uprightStrength > 0.01 ? lerp3(standingChest, rearChest, uprightStrength) : standingChest;

    // Shake hard: upside-down on back on the floor
    if (dizzyTuck > 0.01) {
      const wob = Math.sin(rc.now * 0.018) * 0.6;
      pelvisLocal = lerp3(pelvisLocal, v3(wob, 6.6, -7.8), dizzyTuck);
      chestLocal = lerp3(chestLocal, v3(-wob, 6.8, 6.2), dizzyTuck);
    }
    // Scroll somersault: compact tucked ball around torso pivot (0, 10.5, 0)
    if (rollTuck > 0.01) {
      pelvisLocal = lerp3(pelvisLocal, v3(0, 8.8, -3.4), rollTuck);
      chestLocal = lerp3(chestLocal, v3(0, 11.4, 3.2), rollTuck);
    }

    const midArchLift = ((0.65 + gallopCollect * 2.9 - gallopExtend * 0.4 + this.sitBlend * 0.9) * (1 - uprightStrength) * (1 - dragTuck))
      * (1 - dizzyTuck) * (1 - rollTuck)
      + dizzyTuck * -1.0
      + rollTuck * 2.0;
    const midBackLocal = add3(lerp3(pelvisLocal, chestLocal, 0.5), v3(swayX * 0.2 * (1 - rollTuck), midArchLift, 0));

    // Broad, plush oblique neck seated organically between shoulders and head
    let neckLocal = v3(
      chestLocal.x * 0.85 + curlTwist * 2.2,
      chestLocal.y + 3.6 + this.sitBlend * 4.2 - this.sleepBlend * 2.0 - runBlend * 0.5 + dragTuck * 0.4,
      chestLocal.z + 1.2 - this.sitBlend * 0.8 + runBlend * 0.8,
    );
    if (dizzyTuck > 0.01) {
      neckLocal = lerp3(neckLocal, v3(0, 8.6, 9.6), dizzyTuck);
    } else if (rollTuck > 0.01) {
      neckLocal = lerp3(neckLocal, v3(0, 13.8, 2.2), rollTuck);
    }

    let headLocal = v3(
      neckLocal.x + curlTwist * 3.0 + (isSingleRearSwat ? this.swatSide * 0.55 * rearBlend : 0),
      chestLocal.y + 8.6 + this.sitBlend * 2.2 - this.sleepBlend * 5.2 - uprightStrength * 0.5 - runBlend * 1.1 + breathe * 0.25,
      chestLocal.z + 3.5 - this.sitBlend * 1.0 + runBlend * 1.8 + dragTuck * 2.0,
    );
    if (dizzyTuck > 0.01) {
      headLocal = lerp3(headLocal, v3(Math.sin(rc.now * 0.022) * 0.7, 10.8, 12.6), dizzyTuck);
    } else if (rollTuck > 0.01) {
      headLocal = lerp3(headLocal, v3(0, 16.0, 3.0), rollTuck);
    }

    const bodyPitch = 0;
    const bodyRoll = isMoving
      ? Math.sin(this.stridePhase) * 0.085 * (1 - runBlend * 0.4) * (1 - rollTuck) * (1 - dizzyTuck)
      : 0;
    const rollAirLift = rollTuck * (3.6 + Math.abs(Math.sin(this.rollAngle)) * 2.0);
    const toBodyWorld = (lp: Vec3): Vec3 => {
      if (rollTuck <= 0.005 && Math.abs(this.rollAngle) <= 0.005) {
        return rotateYPR(lp, this.yaw, bodyPitch, bodyRoll);
      }
      const pivotY = 11.5;
      const centered = v3(lp.x, lp.y - pivotY, lp.z);
      const pitched = rotateYPR(centered, 0, this.rollAngle, 0);
      const lifted = v3(pitched.x, pitched.y + pivotY + rollAirLift, pitched.z);
      return rotateYPR(lifted, this.yaw, bodyPitch, bodyRoll);
    };
    const toBodyDir = (lv: Vec3): Vec3 => {
      if (rollTuck <= 0.005 && Math.abs(this.rollAngle) <= 0.005) {
        return rotateYPR(lv, this.yaw, bodyPitch, bodyRoll);
      }
      return rotateYPR(rotateYPR(lv, 0, this.rollAngle, 0), this.yaw, bodyPitch, bodyRoll);
    };

    const pelvisW = toBodyWorld(pelvisLocal);
    const chestW = toBodyWorld(chestLocal);
    const neckW = toBodyWorld(neckLocal);
    const headW = toBodyWorld(headLocal);

    // 4-leg organic Bezier + Two-Bone IK with distinct calm 4-beat walk vs feline rotary gallop
    const runSwingSin = Math.cos(this.stridePhase);
    const strideLen = effectiveMove ? (chaseTailMix > 0.12 ? 8.2 * chaseTailMix : 7.2 + runBlend * 12.6) : 0;
    const isGallop = runBlend > 0.35;
    const phaseOffsets: Record<PawTrackState['id'], number> = isGallop
      ? { legBL: 0, legBR: 0.11, legFR: 0.44, legFL: 0.55 }
      : { legBL: 0, legFL: 0.25, legBR: 0.5, legFR: 0.75 };

    interface LegRenderInfo {
      id: PawTrackState['id'];
      isFront: boolean;
      tube: TubeGeom;
      footMid: IsoPoint;
      footTip: IsoPoint;
      depth: number;
    }
    const legGeo: LegRenderInfo[] = [];

    for (const pawState of this.paws) {
      // Anchor shoulder/hip deeply inside the chest/haunch volume so leg merges smoothly into body
      const torsoSocket = pawState.isFront ? chestLocal : pelvisLocal;
      const hipOuter = pawState.isFront
        ? v3(pawState.side * 3.7, chestLocal.y - 2.3, chestLocal.z + 0.8)
        : v3(pawState.side * 3.9, pelvisLocal.y - 1.2, pelvisLocal.z - 0.5);
      const hipLocal = lerp3(hipOuter, torsoSocket, 0.36);

      const restX = pawState.side * (pawState.isFront ? 3.7 - this.sitBlend * 0.4 : 4.3 + this.sitBlend * 1.2);
      const restZ = pawState.isFront
        ? 6.4 - this.sitBlend * 1.2 - this.sleepBlend * 1.6 + dragTuck * 6.0
        : -7.8 + this.sitBlend * 8.6 - this.sleepBlend * 1.6;
      const idealWorld = toBodyWorld(v3(restX, 0, restZ));

      let footWorld: Vec3;
      let pawCurl = this.sleepBlend * 0.65;
      if (rollTuck > 0.015) {
        const tuckedFootLocal = v3(
          pawState.side * 3.8,
          pawState.isFront ? 9.4 : 8.4,
          pawState.isFront ? 3.0 : -3.0,
        );
        const tuckedWorld = toBodyWorld(tuckedFootLocal);
        footWorld = lerp3(idealWorld, tuckedWorld, rollTuck);
        pawState.wx = footWorld.x;
        pawState.wz = footWorld.z;
        pawState.stepping = false;
        pawCurl = Math.max(pawCurl, rollTuck * 0.9);
      } else if (dizzyTuck > 0.05) {
        const upJitterX = Math.sin(rc.now * 0.02 + pawState.side * 1.7 + (pawState.isFront ? 0 : 1.1)) * 0.85;
        const upJitterZ = Math.cos(rc.now * 0.018 + (pawState.isFront ? 0.5 : 2.0)) * 0.7;
        const bellyUpFoot = toBodyWorld(
          v3(
            pawState.side * 4.9 + upJitterX,
            pawState.isFront ? 17.6 : 16.4,
            (pawState.isFront ? 6.4 : -7.2) + upJitterZ,
          ),
        );
        footWorld = lerp3(idealWorld, bellyUpFoot, dizzyTuck);
        pawState.wx = footWorld.x;
        pawState.wz = footWorld.z;
        pawState.stepping = false;
        pawCurl = dizzyTuck * 0.55;
      } else if (uprightStrength > 0.015) {
        let rearFootLocal: Vec3;
        if (!pawState.isFront) {
          // Hind legs support upright squat (Left/Right/Happy) OR trail in air (Middle-click leap)
          rearFootLocal = isDoubleSwat
            ? v3(pawState.side * 4.2, Math.max(3.0, pelvisLocal.y - 9.8), pelvisLocal.z - 2.2)
            : v3(pawState.side * 4.6, 0, -2.6);
        } else if (isDoubleSwat) {
          // Middle-click: BOTH front paws spread up & out in cheerful leap!
          rearFootLocal = v3(
            pawState.side * 9.0,
            chestLocal.y + 4.8 * swatExtend,
            chestLocal.z + 4.6 * swatExtend,
          );
        } else if (isSingleRearSwat && pawState.side === this.swatSide) {
          // Left/Right click: striking paw shoots smoothly out & upward toward cursor side
          rearFootLocal = v3(
            pawState.side * (4.8 + 5.8 * swatExtend),
            12.8 + 7.2 * swatExtend,
            5.0 + 4.8 * swatExtend,
          );
        } else {
          // Off-hand front paw (or happy shake gently): tucked neatly at chest
          rearFootLocal = v3(
            pawState.side * 4.0,
            chestLocal.y - 5.2,
            chestLocal.z + 3.6,
          );
        }
        const rearWorld = toBodyWorld(rearFootLocal);
        footWorld = lerp3(idealWorld, rearWorld, uprightStrength);
        pawState.wx = footWorld.x;
        pawState.wz = footWorld.z;
        pawState.stepping = false;
        pawCurl = uprightStrength * 0.35;
      } else if (dragTuck > 0.05 && pawState.isFront) {
        const stretchFoot = toBodyWorld(v3(pawState.side * 4.0, 0, 14.5));
        footWorld = lerp3(idealWorld, stretchFoot, dragTuck);
        pawState.wx = footWorld.x;
        pawState.wz = footWorld.z;
        pawState.stepping = false;
        pawCurl = 0.15;
      } else if (effectiveMove) {
        const ph = (this.stridePhase / (Math.PI * 2) - phaseOffsets[pawState.id]) % 1;
        const pWrap = ph < 0 ? ph + 1 : ph;
        const duty = 0.66 - runBlend * 0.36;
        let zOff = 0;
        let yLift = 0;
        if (pWrap < duty) {
          zOff = strideLen * (0.5 - pWrap / duty);
        } else {
          const swingU = (pWrap - duty) / (1 - duty);
          const swingSq = 2 * swingU * swingU * (1.5 - swingU);
          zOff = strideLen * (-0.5 + swingSq);
          const baseLift = pawState.isFront ? 3.5 : 2.9;
          const runBoost = pawState.isFront ? 4.6 : 4.0;
          yLift = (baseLift + runBlend * runBoost) * Math.pow(Math.sin(Math.PI * Math.pow(swingU, 0.85)), 1.2);
          pawCurl = Math.pow(Math.sin(Math.PI * Math.pow(swingU, 0.7)), 2) * (0.35 + runBlend * 0.55);
        }
        const gallopReachZ = runBlend * (pawState.isFront ? 2.4 : -2.2);
        footWorld = toBodyWorld(v3(restX * (1 - 0.10 * Math.abs(runSwingSin)), yLift, restZ + zOff + gallopReachZ));
        pawState.wx = footWorld.x;
        pawState.wz = footWorld.z;
        pawState.stepping = false;
      } else {
        const dErr = Math.hypot(idealWorld.x - pawState.wx, idealWorld.z - pawState.wz);
        if (dErr > 22 || this.sleepBlend > 0.6) {
          pawState.wx = idealWorld.x;
          pawState.wz = idealWorld.z;
          pawState.stepping = false;
        } else if (!pawState.stepping && dErr > 5.0) {
          pawState.stepping = true;
          pawState.stepStartX = pawState.wx;
          pawState.stepStartZ = pawState.wz;
          pawState.stepTargetX = idealWorld.x;
          pawState.stepTargetZ = idealWorld.z;
          pawState.stepU = 0;
        }

        let footY = 0;
        if (pawState.stepping) {
          pawState.stepU = Math.min(1, pawState.stepU + sec * 7.5);
          const su = pawState.stepU * pawState.stepU * (3 - 2 * pawState.stepU);
          pawState.wx = pawState.stepStartX + (pawState.stepTargetX - pawState.stepStartX) * su;
          pawState.wz = pawState.stepStartZ + (pawState.stepTargetZ - pawState.stepStartZ) * su;
          footY = Math.sin(Math.PI * pawState.stepU) * 4.2;
          pawCurl = Math.sin(Math.PI * pawState.stepU) * 0.5;
          if (pawState.stepU >= 1) {
            pawState.stepping = false;
          }
        }
        footWorld = v3(pawState.wx, footY + this.sleepBlend * 1.4, pawState.wz);
      }

      const hipW = toBodyWorld(hipLocal);
      const ankleTarget = add3(footWorld, v3(0, dizzyTuck > 0.4 ? -1.1 : 1.25, 0));
      const poleDir = toBodyDir(
        dizzyTuck > 0.4
          ? v3(pawState.side * 0.15, -0.35, pawState.isFront ? 0.8 : -0.8)
          : v3(pawState.side * 0.12, 0.22, pawState.isFront ? -1 : 1),
      );
      const boneReachBonus = uprightStrength * 2.2 + runBlend * 1.2;
      const solved = solveTwoBoneIK(
        hipW,
        ankleTarget,
        (pawState.isFront ? 5.2 : 5.5) + boneReachBonus * 0.5,
        (pawState.isFront ? 5.0 : 5.3) + boneReachBonus * 0.5,
        poleDir,
      );

      // Build ONE continuous smooth quadratic Bezier centerline tapering monotonically into a dainty paw (no bulbous club end!)
      const kneeCtrl = v3(
        solved.knee.x * 1.42 - (hipW.x + solved.paw.x) * 0.21,
        solved.knee.y * 1.42 - (hipW.y + solved.paw.y) * 0.21,
        solved.knee.z * 1.42 - (hipW.z + solved.paw.z) * 0.21,
      );
      const bodyFwdFlat = norm3(toBodyDir(v3(0, 0, 1)), v3(0, 0, 1));
      const shinDown = norm3(sub3(solved.paw, solved.knee), v3(0, -1, 0));
      let toeDir = norm3(lerp3(bodyFwdFlat, add3(shinDown, bodyFwdFlat, -0.35), clampNumber(pawCurl, 0, 1) * 0.72), bodyFwdFlat);
      const toeEnd = add3(solved.paw, toeDir, 1.45);
      const footMidW = lerp3(solved.paw, toeEnd, 0.5);

      const legCenters3D: Vec3[] = [];
      const legRadii: number[] = [];
      // Smooth wide shoulder/haunch root flare blending seamlessly down into slim delicate paws
      const rBaseTop = pawState.isFront ? 3.3 : 3.7 + this.sitBlend * 0.5;
      const rBaseMid = pawState.isFront ? 2.45 : 2.7;
      const rAnkle = 1.72;
      const rootFlareMag = pawState.isFront ? 2.1 : 2.7;
      const SEG = 6;
      for (let i = 0; i <= SEG; i++) {
        const u = i / SEG;
        legCenters3D.push(sampleQuad3(hipW, kneeCtrl, solved.paw, u));
        const bodyFlare = rootFlareMag * Math.pow(1 - u, 2.5);
        const rUnits = (1 - u) * (1 - u) * rBaseTop + 2 * u * (1 - u) * rBaseMid + u * u * rAnkle + bodyFlare;
        legRadii.push(rUnits * px);
      }
      // Monotonic taper to trim cute paw tip without swollen joints or balls
      legCenters3D.push(footMidW, toeEnd);
      legRadii.push(1.56 * px, 1.32 * px);

      const legScreenPts = legCenters3D.map((p) => projectIso(p, this.cx, this.cy, px));
      const sideNorm2D = projectIso(add3(hipW, rotateYPR(v3(1, 0, 0), this.yaw, 0, 0)), this.cx, this.cy, px);
      const hipScreen = legScreenPts[0];
      const fallbackN = norm3(v3(sideNorm2D.x - hipScreen.x, sideNorm2D.y - hipScreen.y, 0), v3(1, 0, 0));
      const tube = buildSmoothTubeGeom(legScreenPts, legRadii, { x: fallbackN.x, y: fallbackN.y });
      if (tube) {
        const torsoAnchorDepth = projectIso(toBodyWorld(torsoSocket), this.cx, this.cy, px).depth;
        const limbMidDepth = (legScreenPts[3].depth + legScreenPts[legScreenPts.length - 1].depth) * 0.5;
        // Side limbs sort accurately in front/behind torso based on left vs right isometric depth
        const sideDeltaDepth = projectIso(hipW, this.cx, this.cy, px).depth - torsoAnchorDepth;
        const sortDepth = Math.abs(sideDeltaDepth) > 1.2 ? torsoAnchorDepth + sideDeltaDepth : limbMidDepth;
        legGeo.push({
          id: pawState.id,
          isFront: pawState.isFront,
          tube,
          footMid: legScreenPts[legScreenPts.length - 2],
          footTip: legScreenPts[legScreenPts.length - 1],
          depth: sortDepth,
        });
      }
    }

    // Articulated smooth tapered tail emerging cleanly out of upper-back rump curve (zero base notch/cap!)
    const tailPts: IsoPoint[] = [];
    const tailRadii: number[] = [];
    const tailN = 12;
    const tailFreq = isMoving ? 0.0048 + runBlend * 0.0075 : chaseTailMix > 0.05 ? 0.015 : 0.0036;
    const tailWaveA = Math.sin(rc.now * tailFreq);
    const tailWaveB = Math.cos(rc.now * tailFreq - 0.7);
    const tailRootBase = v3(
      pelvisLocal.x,
      pelvisLocal.y + 1.8 - dizzyTuck * 2.2 - rollTuck * 1.4,
      pelvisLocal.z - 3.6,
    );
    for (let i = 0; i < tailN; i++) {
      const t = i / (tailN - 1);
      let lp: Vec3;
      if (this.sleepBlend > 0.45 && rollTuck < 0.25 && dizzyTuck < 0.25) {
        const coilAngle = t * Math.PI * 1.08;
        lp = lerp3(
          v3(tailRootBase.x, tailRootBase.y - 1.5, tailRootBase.z - t * 14),
          v3(
            tailRootBase.x + Math.sin(coilAngle) * 13.5 * Math.min(1, t * 2.4),
            Math.max(2, pelvisLocal.y - 0.4 - t * 3.8),
            tailRootBase.z - Math.sin(coilAngle * 0.85) * 5.5 + t * 17.5,
          ),
          this.sleepBlend,
        );
      } else {
        // Distinct Walk vs Run vs Chase-Tail geometry:
        // - Walk: tall graceful question-mark (?) upright hook gently swaying
        // - Run: low stretched aerodynamic rudder whipping counter-phase with gallop
        // - Chase-tail: swings playfully toward the chasing side within view
        const liftH = (1 - runBlend * 0.90) * (1 - this.sitBlend * 0.65) * (1 - rollTuck * 0.9) * (1 - dizzyTuck * 0.85) + dragTuck * 0.25;
        const walkHookZ = Math.sin(Math.max(0, t - 0.55) * Math.PI * 1.2) * 3.8 * (1 - runBlend) * (1 - this.sitBlend) * (1 - uprightStrength);
        const runWhipY = isMoving ? runBlend * Math.sin(this.stridePhase - t * 2.5) * 2.8 * t : 0;
        const chaseCurlX = this.idleActionDir * chaseTailMix * (Math.sin(t * Math.PI * 0.95) * 9.5);
        const chaseCurlZ = chaseTailMix * (t * t * 12.5);
        const sideWag = ((tailWaveA * (5.2 - runBlend * 2.6) * t + tailWaveB * (3.4 - runBlend * 1.5) * t * t) * (1 - rollTuck) * (1 - uprightStrength * 0.5)) + chaseCurlX;
        const groundWrap = this.sitBlend * (1 - rollTuck) * (1 - uprightStrength) * (1 - chaseTailMix);
        const uprightCurveZ = uprightStrength * t * -6.0;
        const uprightCurveY = uprightStrength * (t * 8.0 - 3.0 * Math.sin(t * Math.PI));
        const tuckCurlAngle = t * Math.PI * 0.88;
        const baseTail = v3(
          tailRootBase.x + sideWag + groundWrap * 9.0 * t + dizzyTuck * (t * 10.0),
          tailRootBase.y + (t * 20.0 - t * t * 3.6) * liftH + runWhipY + gallopExtend * Math.sin(t * Math.PI) * 1.2 - groundWrap * (tailRootBase.y - 2.5) * t + uprightCurveY - dizzyTuck * t * 2.5,
          tailRootBase.z - t * (13.5 + runBlend * 10.5) * (1 - uprightStrength * 0.45) + walkHookZ + chaseCurlZ + groundWrap * 14 * t * t + uprightCurveZ,
        );
        const rolledTail = v3(
          pelvisLocal.x,
          pelvisLocal.y - Math.sin(tuckCurlAngle) * 5.0 - t * 1.4,
          pelvisLocal.z - 1.0 - Math.sin(tuckCurlAngle * 0.65) * 3.8 + t * 6.2,
        );
        lp = rollTuck > 0.015 ? lerp3(baseTail, rolledTail, rollTuck) : baseTail;
      }
      tailPts.push(projectIso(toBodyWorld(lp), this.cx, this.cy, px));
      // Flared root fillet buried deeply inside haunch tapering gracefully to rounded tail tip
      const rootFlare = 2.0 * Math.pow(1 - t, 2.8);
      tailRadii.push((2.8 * (1 - t) + 1.7 * t + rootFlare) * px);
    }
    const tailSideWorld = add3(pelvisW, rotateYPR(v3(1, 0, 0), this.yaw, 0, 0));
    const pelvisScreen = projectIso(pelvisW, this.cx, this.cy, px);
    const tailSideScreen = projectIso(tailSideWorld, this.cx, this.cy, px);
    const tailFallbackN = norm3(
      v3(tailSideScreen.x - pelvisScreen.x, tailSideScreen.y - pelvisScreen.y, 0),
      { x: 1, y: 0, z: 0 },
    );
    const tailTube = buildSmoothTubeGeom(tailPts, tailRadii, {
      x: tailFallbackN.x,
      y: tailFallbackN.y,
    });
    const tailDepth = tailPts.reduce((acc, p) => acc + p.depth, 0) / tailPts.length;

    // Seamless Sculpted 3D Ellipsoid Volumes for Rump -> Waist -> Chest -> Neck -> Skull
    // Bridged via tangent hulls so side profile is ONE continuous feline curve with zero choke seams!
    const midBackW = toBodyWorld(midBackLocal);
    const waistW = midBackW;
    const bodyX = toBodyDir(v3(1, 0, 0));
    const bodyY = toBodyDir(v3(0, 1, 0));
    const bodyZ = toBodyDir(v3(0, 0, 1));
    const ellRump = buildProjectedEllipsoid(pelvisW, bodyX, bodyY, bodyZ, 7.4, 7.8, 7.8, this.cx, this.cy, px);
    const ellWaist = buildProjectedEllipsoid(midBackW, bodyX, bodyY, bodyZ, 7.1, 7.5, 7.6, this.cx, this.cy, px);
    const ellChest = buildProjectedEllipsoid(chestW, bodyX, bodyY, bodyZ, 7.2, 7.6, 7.5, this.cx, this.cy, px);

    const neckYaw = this.yaw + this.headYaw * 0.45;
    const neckPitch = (this.headPitch * 0.45) + this.rollAngle;
    const neckRoll = this.headRoll * 0.45;
    const neckX = rotateYPR(v3(1, 0, 0), neckYaw, neckPitch, neckRoll);
    const neckY = rotateYPR(v3(0, 1, 0), neckYaw, neckPitch, neckRoll);
    const neckZ = rotateYPR(v3(0, 0, 1), neckYaw, neckPitch, neckRoll);
    const ellNeck = buildProjectedEllipsoid(neckW, neckX, neckY, neckZ, 7.6, 7.2, 7.6, this.cx, this.cy, px);

    // Project 3D sculpted feline skull ellipsoid (sleek balanced head proportions matching Void Cat silhouette)
    const headTotalYaw = this.yaw + this.headYaw;
    const totalHeadPitch = this.headPitch + this.rollAngle;
    const toHeadWorld = (lp: Vec3): Vec3 =>
      add3(headW, rotateYPR(lp, headTotalYaw, totalHeadPitch, this.headRoll));
    const headX = rotateYPR(v3(1, 0, 0), headTotalYaw, totalHeadPitch, this.headRoll);
    const headY = rotateYPR(v3(0, 1, 0), headTotalYaw, totalHeadPitch, this.headRoll);
    const headZ = rotateYPR(v3(0, 0, 1), headTotalYaw, totalHeadPitch, this.headRoll);
    const ellSkull = buildProjectedEllipsoid(headW, headX, headY, headZ, 11.0, 9.0, 9.6, this.cx, this.cy, px);
    const ellMuzzle = buildProjectedEllipsoid(
      toHeadWorld(v3(0, -2.0, 3.8)),
      headX,
      headY,
      headZ,
      7.0,
      4.9,
      5.5,
      this.cx,
      this.cy,
      px,
    );

    const torsoBridges: Array<{ a: ProjectedEllipsoid; b: ProjectedEllipsoid; depth: number }> = [
      { a: ellRump, b: ellWaist, depth: (ellRump.depth + ellWaist.depth) * 0.5 },
      { a: ellWaist, b: ellChest, depth: (ellWaist.depth + ellChest.depth) * 0.5 },
      { a: ellChest, b: ellNeck, depth: Math.min(ellChest.depth, ellNeck.depth, ellSkull.depth - 1.2) },
      { a: ellNeck, b: ellSkull, depth: Math.min(ellNeck.depth, ellSkull.depth - 0.8) },
    ];

    // Sculpted 3D Tangent-Cone Ears fused organically into the upper cranium (3D volume in both front & profile!)
    const earTwitchOffset = rc.now < this.earTwitchUntil ? -0.22 : 0;
    const earSweep = runBlend * 0.35 + rollTuck * 0.48 + dizzyTuck * 0.28;
    const makeEarCone = (side: 1 | -1, extraTilt: number) => {
      const base = buildProjectedEllipsoid(
        toHeadWorld(v3(side * 5.6, 5.2, -0.6)),
        headX,
        headY,
        headZ,
        3.6,
        3.6,
        4.0,
        this.cx,
        this.cy,
        px,
      );
      const tip = buildProjectedEllipsoid(
        toHeadWorld(v3(side * (8.5 + extraTilt * 3.5), 14.0 - earSweep * 4.2, -1.6 - earSweep * 3.4)),
        headX,
        headY,
        headZ,
        1.3,
        1.4,
        1.3,
        this.cx,
        this.cy,
        px,
      );
      const inB = projectIso(toHeadWorld(v3(side * 4.2, 6.8, 1.5)), this.cx, this.cy, px);
      const inO = projectIso(toHeadWorld(v3(side * 8.0, 4.6, 0.7)), this.cx, this.cy, px);
      const inT = projectIso(
        toHeadWorld(v3(side * (8.2 + extraTilt * 3), 12.2 - earSweep * 3.5, -0.4 - earSweep * 3.0)),
        this.cx,
        this.cy,
        px,
      );
      const anchorDepth = projectIso(toHeadWorld(v3(side * 5.6, 1.2, -3.2)), this.cx, this.cy, px).depth;
      return {
        base,
        tip,
        inB,
        inO,
        inT,
        depth: anchorDepth,
      };
    };
    const earL = makeEarCone(1, earTwitchOffset);
    const earR = makeEarCone(-1, 0);

    const palette = resolveCatCoatPalette(coatId, rc);
    const ctx = rc.ctx;
    ctx.save();
    // 1. Soft Isometric Ground Shadow (stays on floor beneath cat even during mid-air leap!)
    ctx.globalAlpha = 1;
    const shadowAlphaScale = 0.65 + 0.35 * rc.alphaFactor;
    ctx.save();
    const shCenter = projectIso(v3(waistW.x, 0, waistW.z), this.cx, this.cy, px);
    ctx.fillStyle = rc.effectiveTheme === 'light'
      ? `rgba(15, 23, 42, ${(0.14 * shadowAlphaScale).toFixed(3)})`
      : `rgba(0, 0, 0, ${(0.32 * shadowAlphaScale).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      shCenter.x,
      shCenter.y + 1.5 * px,
      Math.max(6 * px, (14.5 + this.sleepBlend * 2.5 - this.bodyLift * 0.28) * px),
      Math.max(3 * px, (5.8 + this.sleepBlend * 1.8 - this.bodyLift * 0.12) * px),
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();

    type DrawPart = {
      kind: 'tail' | 'spine' | 'leg' | 'head' | 'ear';
      depth: number;
      draw: (outlineColor: string | null, outlineWidth: number) => void;
    };

    const parts: DrawPart[] = [
      {
        kind: 'tail',
        depth: tailDepth,
        draw: (outlineColor, outlineWidth) => {
          if (!tailTube) return;
          if (outlineColor) {
            ctx.strokeStyle = outlineColor;
            ctx.fillStyle = outlineColor;
            ctx.lineWidth = outlineWidth;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            traceSmoothTubeClosed(ctx, tailTube);
            ctx.fill();
            ctx.stroke();
          } else {
            traceSmoothTubeClosed(ctx, tailTube);
            ctx.fillStyle = rgba(palette.fur, 1);
            ctx.fill();
            if (palette.stripe && typeof ctx.setLineDash === 'function') {
              ctx.save();
              if (typeof ctx.clip === 'function') {
                traceSmoothTubeClosed(ctx, tailTube);
                ctx.clip();
              }
              ctx.beginPath();
              ctx.moveTo(tailPts[3].x, tailPts[3].y);
              for (let i = 4; i < tailPts.length; i++) {
                ctx.lineTo(tailPts[i].x, tailPts[i].y);
              }
              ctx.strokeStyle = rgba(palette.stripe, 0.85);
              ctx.lineWidth = px * 3.1;
              ctx.lineCap = 'round';
              ctx.setLineDash([px * 2.2, px * 2.5]);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.restore();
            }
            // Draw rim only when curled in sleep so coiled tail separates from belly with zero base seam
            if (this.sleepBlend > 0.45) {
              traceOpenLimbRim(ctx, tailTube, 4);
              ctx.strokeStyle = palette.rim;
              ctx.lineWidth = Math.max(0.75, px * 1.0);
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.stroke();
            }
          }
        },
      },
      ...torsoBridges.map(
        (bridge, idx): DrawPart => ({
          kind: 'spine',
          depth: bridge.depth,
          draw: (outlineColor, outlineWidth) => {
            traceBridgedEllipsoids(ctx, bridge.a, bridge.b);
            if (outlineColor) {
              ctx.strokeStyle = outlineColor;
              ctx.fillStyle = outlineColor;
              ctx.lineWidth = outlineWidth;
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              ctx.fill();
              ctx.stroke();
            } else {
              ctx.fillStyle = rgba(palette.fur, 1);
              ctx.fill();
              if (idx === 0 && palette.stripe) {
                ctx.strokeStyle = rgba(palette.stripe, 0.78);
                ctx.lineWidth = px * 1.9;
                ctx.lineCap = 'round';
                for (const frac of [0.22, 0.48, 0.72]) {
                  const sp = sampleQuad3(pelvisW, midBackW, chestW, frac);
                  const sA = projectIso(add3(sp, rotateYPR(v3(-4.0, 4.0, 0), this.yaw, 0, 0)), this.cx, this.cy, px);
                  const sB = projectIso(add3(sp, rotateYPR(v3(4.0, 4.0, 0), this.yaw, 0, 0)), this.cx, this.cy, px);
                  ctx.beginPath();
                  ctx.moveTo(sA.x, sA.y);
                  ctx.quadraticCurveTo(
                    (sA.x + sB.x) * 0.5,
                    Math.min(sA.y, sB.y) - px * 2.2,
                    sB.x,
                    sB.y,
                  );
                  ctx.stroke();
                }
              }
            }
          },
        }),
      ),
      ...legGeo.map(
        (lg): DrawPart => ({
          kind: 'leg',
          depth: lg.depth,
          draw: (outlineColor, outlineWidth) => {
            if (outlineColor) {
              ctx.strokeStyle = outlineColor;
              ctx.fillStyle = outlineColor;
              ctx.lineWidth = outlineWidth;
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              traceSmoothTubeClosed(ctx, lg.tube);
              ctx.fill();
              ctx.stroke();
            } else {
              // 1. Solid sleek fur leg fused seamlessly into body silhouette
              traceSmoothTubeClosed(ctx, lg.tube);
              ctx.fillStyle = rgba(palette.fur, 1);
              ctx.fill();

              // 2. Super-subtle mid-limb separation line stopping BEFORE the paw tip (no round paw border!)
              const { left, right } = lg.tube;
              const midStart = Math.min(4, left.length - 3);
              const midEnd = Math.max(midStart + 1, left.length - 2);
              ctx.strokeStyle = palette.rim;
              ctx.lineWidth = Math.max(0.65, px * 0.8);
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              for (const edge of [left, right]) {
                ctx.beginPath();
                ctx.moveTo(edge[midStart].x, edge[midStart].y);
                for (let ei = midStart + 1; ei <= midEnd; ei++) {
                  ctx.lineTo(edge[ei].x, edge[ei].y);
                }
                ctx.stroke();
              }
            }
          },
        }),
      ),
      ...[earL, earR].map(
        (ear): DrawPart => ({
          kind: 'ear',
          depth: ear.depth,
          draw: (outlineColor, outlineWidth) => {
            traceBridgedEllipsoids(ctx, ear.base, ear.tip);
            if (outlineColor) {
              ctx.strokeStyle = outlineColor;
              ctx.fillStyle = outlineColor;
              ctx.lineWidth = outlineWidth;
              ctx.lineJoin = 'round';
              ctx.fill();
              ctx.stroke();
            } else {
              ctx.fillStyle = rgba(palette.fur, 1);
              ctx.fill();
              if (coatId === 'orange') {
                const fwdNorm = rotateYPR(v3(0, 0, 1), headTotalYaw, totalHeadPitch, this.headRoll);
                if (fwdNorm.z > -0.25) {
                  traceEarTriangle(ctx, ear.inB, ear.inT, ear.inO);
                  ctx.fillStyle = rgba(palette.earInner, 0.58);
                  ctx.fill();
                }
              }
            }
          },
        }),
      ),
      {
        kind: 'head',
        depth: ellSkull.depth,
        draw: (outlineColor, outlineWidth) => {
          if (outlineColor) {
            ctx.strokeStyle = outlineColor;
            ctx.fillStyle = outlineColor;
            ctx.lineWidth = outlineWidth;
            ctx.lineJoin = 'round';
            traceEllipsoid(ctx, ellSkull);
            ctx.fill();
            ctx.stroke();
            traceBridgedEllipsoids(ctx, ellSkull, ellMuzzle);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillStyle = rgba(palette.fur, 1);
            traceEllipsoid(ctx, ellSkull);
            ctx.fill();
            traceBridgedEllipsoids(ctx, ellSkull, ellMuzzle);
            ctx.fill();

            // 3D Projected Face Features on Sculpted Skull Sphere
            const fwd = rotateYPR(v3(0, 0, 1), headTotalYaw, totalHeadPitch, this.headRoll);
            const upAxis = rotateYPR(v3(0, 1, 0), headTotalYaw, totalHeadPitch, this.headRoll);
            const faceTilt = Math.atan2(-upAxis.x, upAxis.y);
            const isBlinking = rc.now < this.blinkUntil;

            // Subtle forehead tabby marks on orange coat only
            if (palette.stripe && fwd.z > 0.05) {
              ctx.strokeStyle = rgba(palette.stripe, 0.85 * Math.min(1, fwd.z * 2));
              ctx.lineWidth = Math.max(1.1, px * 1.35);
              ctx.lineCap = 'round';
              for (const sx of [-2.2, 0, 2.2]) {
                const fA = projectIso(toHeadWorld(v3(sx, 7.2, 7.4)), this.cx, this.cy, px);
                const fB = projectIso(toHeadWorld(v3(sx * 0.65, 4.2, 9.4)), this.cx, this.cy, px);
                ctx.beginPath();
                ctx.moveTo(fA.x, fA.y);
                ctx.lineTo(fB.x, fB.y);
                ctx.stroke();
              }
            }

            // Tiny pink meow mouth when vocalizing
            if (meowMix > 0.12 && fwd.z > -0.1) {
              const mouthP = projectIso(toHeadWorld(v3(0, -3.2, 9.6)), this.cx, this.cy, px);
              ctx.fillStyle = palette.mouth;
              ctx.beginPath();
              ctx.ellipse(mouthP.x, mouthP.y, px * 1.55, px * (1.2 + 0.8 * meowMix), faceTilt, 0, Math.PI * 2);
              ctx.fill();
            }

            // Expressive 3D Spherical-Projected Ringed Cat Eyes (clean minimalist signature Void Cat style!)
            const eyeAz = 0.44;
            const eyeEl = 0.06;
            const eyeRadius = 9.8;
            for (const side of [1, -1] as const) {
              const az = side * eyeAz;
              const localDir = v3(
                Math.sin(az) * Math.cos(eyeEl),
                Math.sin(eyeEl),
                Math.cos(az) * Math.cos(eyeEl),
              );
              const worldDir = rotateYPR(localDir, headTotalYaw, totalHeadPitch, this.headRoll);
              if (worldDir.z <= -0.05) continue;

              const foreshorten = clampNumber(Math.sqrt(Math.max(0.08, worldDir.z)), 0.25, 1);
              const eyeCenter = projectIso(
                toHeadWorld(v3(localDir.x * eyeRadius, localDir.y * eyeRadius, localDir.z * eyeRadius)),
                this.cx,
                this.cy,
                px,
              );
              const er = px * 2.55;

              ctx.save();
              ctx.translate(eyeCenter.x, eyeCenter.y);
              ctx.rotate(faceTilt);

              if (this.sleepBlend > 0.52 || isBlinking) {
                ctx.strokeStyle = rgba(palette.eye, 0.96);
                ctx.lineWidth = Math.max(1.15, px * 1.35);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.arc(0, px * 0.35, er * 0.85 * foreshorten, 0.15, Math.PI - 0.15, false);
                ctx.stroke();
              } else if (isHappy || (meowMix > 0.25 && idleActionP < 0.7)) {
                ctx.strokeStyle = rgba(palette.eye, 0.98);
                ctx.lineWidth = Math.max(1.25, px * 1.45);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.arc(0, px * 0.85, er * 0.86 * foreshorten, Math.PI + 0.18, Math.PI * 2 - 0.18, false);
                ctx.stroke();
              } else if (dizzyTuck > 0.35) {
                ctx.strokeStyle = rgba(palette.eye, 0.95);
                ctx.lineWidth = Math.max(1.2, px * 1.35);
                ctx.lineCap = 'round';
                const xr = er * 0.68 * foreshorten;
                ctx.beginPath();
                ctx.moveTo(-xr, -xr * 0.85);
                ctx.lineTo(xr, xr * 0.85);
                ctx.moveTo(xr, -xr * 0.85);
                ctx.lineTo(-xr, xr * 0.85);
                ctx.stroke();
              } else {
                const gx = this.gazeX * px * 0.6 * foreshorten;
                const gy = this.gazeY * px * 0.55;
                ctx.fillStyle = rgba(palette.pupil, 1);
                ctx.beginPath();
                ctx.ellipse(gx, gy, er * foreshorten, er * 0.98, 0, 0, Math.PI * 2);
                ctx.fill();

                ctx.strokeStyle = rgba(palette.eye, 0.98);
                ctx.lineWidth = Math.max(1.2, px * 1.28);
                ctx.beginPath();
                ctx.ellipse(gx, gy, er * foreshorten, er * 0.98, 0, 0, Math.PI * 2);
                ctx.stroke();
              }
              ctx.restore();
            }

            if (dizzyTuck > 0.35) {
              const spinT = rc.now * 0.008;
              const dizzyCenter = projectIso(headW, this.cx, this.cy, px);
              ctx.fillStyle = rgba(palette.eye, 0.96);
              for (let i = 0; i < 3; i++) {
                const a = spinT + (i * Math.PI * 2) / 3;
                drawFourPointStar(
                  ctx,
                  dizzyCenter.x + Math.cos(a) * px * 11.5,
                  dizzyCenter.y - px * 11.0 + Math.sin(a) * px * 3.4,
                  px * 2.9,
                );
              }
            }
          }
        },
      },
    ];

    parts.sort((a, b) => a.depth - b.depth);

    // Subtle crisp paper edge outside the vinyl sticker contour on bright backgrounds
    if (rc.effectiveTheme === 'light') {
      const outerPaperRim = '#c7cbd3';
      const paperWidth = px * 3.1;
      for (const part of parts) {
        part.draw(outerPaperRim, paperWidth);
      }
    }

    // PASS 1: Unified Vinyl Sticker Contour (slim ~1.1px crisp white sticker edge)
    const stickerRim = '#f6f6f3';
    const stickerWidth = px * 2.4;
    for (const part of parts) {
      part.draw(stickerRim, stickerWidth);
    }

    // PASS 2: Depth-Sorted Coat Fills & 3D Facial Rendering
    for (const part of parts) {
      part.draw(null, 0);
    }

    // Specialized Click/Leap Feedback (clean floor shock ring for Middle-click leap + subtle paw flick strokes)
    if (isSwatting && swatP >= 0.22 && swatP <= 0.88) {
      const impP = clampNumber((swatP - 0.22) / 0.66, 0, 1);
      const impAlpha = Math.sin((1 - impP) * Math.PI * 0.85) * Math.max(0.75, rc.alphaFactor);
      ctx.save();
      ctx.globalAlpha = impAlpha;
      ctx.lineCap = 'round';

      if (isDoubleSwat) {
        const ringCenter = projectIso(v3(waistW.x, 0.4, waistW.z), this.cx, this.cy, px);
        const rx = (10 + impP * 20) * px;
        const ry = rx * CAT_SIN_EL;
        ctx.strokeStyle = '#f6f6f3';
        ctx.lineWidth = Math.max(1.3, px * (2.5 - impP * 1.1));
        ctx.beginPath();
        ctx.ellipse(ringCenter.x, ringCenter.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = rgba(palette.eye, 0.88);
        ctx.lineWidth = Math.max(0.85, px * (1.2 - impP * 0.5));
        ctx.beginPath();
        ctx.ellipse(ringCenter.x, ringCenter.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isSingleRearSwat) {
        const activePaw = legGeo.find((l) => l.id === (this.swatSide > 0 ? 'legFL' : 'legFR'));
        if (activePaw) {
          for (let pass = 0; pass < 2; pass++) {
            ctx.strokeStyle = pass === 0 ? '#f6f6f3' : rgba(palette.eye, 0.92);
            ctx.lineWidth = pass === 0
              ? Math.max(1.5, px * (2.6 - impP * 1.1))
              : Math.max(0.85, px * (1.2 - impP * 0.5));
            for (let k = -1; k <= 1; k++) {
              const ang = (this.swatSide > 0 ? -0.45 : Math.PI + 0.45) + k * 0.55;
              const rA = (4.5 + impP * 6.5) * px;
              const rB = (8.5 + impP * 11.5) * px;
              ctx.beginPath();
              ctx.moveTo(activePaw.footTip.x + Math.cos(ang) * rA, activePaw.footTip.y + Math.sin(ang) * rA);
              ctx.lineTo(activePaw.footTip.x + Math.cos(ang) * rB, activePaw.footTip.y + Math.sin(ang) * rB);
              ctx.stroke();
            }
          }
        }
      }
      ctx.restore();
    }

    // Running Tail Wind Streaks (differentiates sprint tail from calm stroll visually!)
    if (isMoving && runBlend > 0.35 && tailPts.length >= 6) {
      const invSpd = 1 / Math.max(1, speed);
      const backDx = -this.vx * invSpd;
      const backDy = -this.vy * invSpd;
      ctx.save();
      ctx.globalAlpha = clampNumber((runBlend - 0.35) / 0.55, 0, 1) * 0.58 * Math.max(0.75, rc.alphaFactor);
      ctx.lineCap = 'round';
      const streakAnchors = [tailPts.length - 1, tailPts.length - 3, Math.max(4, tailPts.length - 5)];
      for (let i = 0; i < streakAnchors.length; i++) {
        const pt = tailPts[streakAnchors[i]];
        const len = (11.5 - i * 2.4) * px * (0.65 + 0.5 * runBlend);
        const perpX = -backDy * (i === 1 ? -2.2 : i === 2 ? 2.2 : 0) * px;
        const perpY = backDx * (i === 1 ? -2.2 : i === 2 ? 2.2 : 0) * px;
        ctx.strokeStyle = i === 0 ? rgba(palette.eye, 0.9) : '#f6f6f3';
        ctx.lineWidth = Math.max(0.9, px * (1.35 - i * 0.22));
        ctx.beginPath();
        ctx.moveTo(pt.x + perpX, pt.y + perpY);
        ctx.lineTo(pt.x + perpX + backDx * len, pt.y + perpY + backDy * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Playful "MEOW!" thought bubble during idle meow
    if (meowMix > 0.12) {
      const crown = projectIso(toHeadWorld(v3(0, 10.5, 0)), this.cx, this.cy, px);
      const bx = crown.x - px * 6.5;
      const by = crown.y - px * (14.5 + meowMix * 2.5);
      const pop = 0.72 + 0.28 * meowMix;
      ctx.save();
      ctx.globalAlpha = clampNumber(meowMix * 1.15, 0, 1) * Math.max(0.85, rc.alphaFactor);
      ctx.fillStyle = '#f6f6f3';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = Math.max(1.0, px * 1.25);

      // Two tiny trailing thought dots
      ctx.beginPath();
      ctx.arc(crown.x - px * 1.5, crown.y - px * 4.5, px * 1.4 * pop, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(crown.x - px * 3.8, crown.y - px * 8.2, px * 2.0 * pop, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Main pill speech bubble + crisp "MEOW!" label
      const rx = px * 18.5 * pop;
      const ry = px * 8.4 * pop;
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const fontSize = Math.max(8, Math.round(9.5 * px * pop));
      ctx.font = `800 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#18181b';
      ctx.fillText('MEOW!', bx, by + px * 0.4);
      ctx.restore();
    }

    // Playful Motion Spin Arcs during scroll somersault
    if (rollTuck > 0.22) {
      const tumbleCenter = projectIso(v3(midBackW.x, midBackW.y, midBackW.z), this.cx, this.cy, px);
      const orbitR = 22.0 * px;
      ctx.save();
      ctx.globalAlpha = clampNumber((rollTuck - 0.22) / 0.55, 0, 1) * 0.72;
      ctx.lineCap = 'round';
      for (let i = 0; i < 2; i++) {
        const arcBase = this.rollAngle * this.rollDir + i * Math.PI;
        ctx.strokeStyle = i === 0 ? '#f6f6f3' : rgba(palette.eye, 0.9);
        ctx.lineWidth = Math.max(1.0, px * 1.5);
        ctx.beginPath();
        ctx.arc(tumbleCenter.x, tumbleCenter.y, orbitR, arcBase, arcBase + 0.82, false);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle wiggle motion brackets beside torso during Shake gently (happy hover or idle shake)
    if (this.happyBlend > 0.2) {
      const bodyMidScreen = projectIso(v3(midBackW.x, midBackW.y + 3, midBackW.z), this.cx, this.cy, px);
      ctx.save();
      ctx.globalAlpha = 0.72 * this.happyBlend;
      ctx.strokeStyle = rc.effectiveTheme === 'light' ? 'rgba(51, 65, 85, 0.72)' : 'rgba(241, 245, 249, 0.75)';
      ctx.lineWidth = Math.max(1.0, px * 1.25);
      ctx.lineCap = 'round';
      for (const side of [-1, 1] as const) {
        const startA = side > 0 ? -0.5 : Math.PI - 0.5;
        ctx.beginPath();
        ctx.arc(bodyMidScreen.x + side * px * 15.5, bodyMidScreen.y, px * 4.5, startA, startA + 1.0, false);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();

    // World-space Floating Particles (sleep Zzz, happy hearts, click sparks)
    this.drawFloatFx(ctx, Math.max(0.65, rc.alphaFactor), rc.rgb, rc.hiRgb);
    return true;
  }
}
