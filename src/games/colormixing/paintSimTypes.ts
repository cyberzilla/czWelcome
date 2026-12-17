import type { SpectralBands } from './pigments';

export interface PaintStats {
  hasPaint: boolean;
  coverage: number;
  totalMass: number;
  uniformity: number;
  averageHex: string | null;
}

export interface PaintSimulation {
  readonly backend: 'webgl2' | 'grid2d';
  splatDab(
    nx: number,
    ny: number,
    hex: string,
    radius?: number,
    spectral?: SpectralBands,
  ): void;
  smearStroke(x0: number, y0: number, x1: number, y1: number, radius?: number): void;
  tossHalf(): void;
  clear(): void;
  render(canvas: HTMLCanvasElement): void;
  sampleStats(): PaintStats;
  dispose(): void;
}
