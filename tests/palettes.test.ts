import { describe, expect, it } from 'vitest';
import {
  PALETTES,
  PALETTE_LIST,
  buildPaletteLutRgba,
  samplePalette,
} from '../src/core/palettes';
import type { PaletteId } from '../src/core/types';

const ALL_PALETTE_IDS: readonly PaletteId[] = [
  'inferno',
  'plasma',
  'viridis',
  'cyber',
  'biolum',
  'thermal',
  'aurora',
  'monochrome',
];

function relativeLuminance(rgb: readonly [number, number, number]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

describe('FluxLab color palettes', () => {
  it('registers all 8 expected palettes in PALETTES and PALETTE_LIST', () => {
    const mapKeys = Object.keys(PALETTES).sort();
    expect(mapKeys).toEqual([...ALL_PALETTE_IDS].sort());
    expect(PALETTE_LIST).toHaveLength(8);
    expect(PALETTE_LIST.map((p) => p.id)).toEqual([...ALL_PALETTE_IDS]);

    for (const id of ALL_PALETTE_IDS) {
      const def = PALETTES[id];
      expect(def.id).toBe(id);
      expect(def.name.trim().length).toBeGreaterThan(0);
      expect(def.description.trim().length).toBeGreaterThan(0);
      expect(def.stops.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('defines strictly monotonic stop positions from 0 to 1 with normalized RGB values', () => {
    for (const id of ALL_PALETTE_IDS) {
      const stops = PALETTES[id].stops;
      expect(stops[0].position).toBe(0);
      expect(stops[stops.length - 1].position).toBe(1);

      for (let i = 0; i < stops.length; i++) {
        const stop = stops[i];
        if (i > 0) {
          expect(stop.position).toBeGreaterThan(stops[i - 1].position);
        }
        for (const ch of stop.color) {
          expect(Number.isFinite(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('samples exact endpoint colors at t = 0 and t = 1 across all 8 palettes', () => {
    for (const id of ALL_PALETTE_IDS) {
      const stops = PALETTES[id].stops;
      const first = stops[0].color;
      const last = stops[stops.length - 1].color;

      expect(samplePalette(id, 0)).toEqual(first);
      expect(samplePalette(id, 1)).toEqual(last);
    }
  });

  it('interpolates finite normalized RGB triplets at t = 0.5 across all 8 palettes', () => {
    for (const id of ALL_PALETTE_IDS) {
      const start = samplePalette(id, 0);
      const mid = samplePalette(id, 0.5);
      const end = samplePalette(id, 1);

      expect(mid).toHaveLength(3);
      for (const ch of mid) {
        expect(Number.isFinite(ch)).toBe(true);
        expect(ch).toBeGreaterThanOrEqual(0);
        expect(ch).toBeLessThanOrEqual(1);
      }
      expect(mid).not.toEqual(start);
      expect(mid).not.toEqual(end);
    }
  });

  it('matches exact linear interpolation between adjacent palette stops', () => {
    const stops = PALETTES.monochrome.stops;
    const a = stops[1];
    const b = stops[2];
    const midpointT = (a.position + b.position) * 0.5;
    const sampled = samplePalette('monochrome', midpointT);

    for (let c = 0; c < 3; c++) {
      expect(sampled[c]).toBeCloseTo((a.color[c] + b.color[c]) * 0.5, 6);
    }
  });

  it('clamps out-of-range and non-finite t values (-1, 2, NaN, +/-Infinity)', () => {
    for (const id of ALL_PALETTE_IDS) {
      const first = samplePalette(id, 0);
      const last = samplePalette(id, 1);

      expect(samplePalette(id, -1)).toEqual(first);
      expect(samplePalette(id, -100)).toEqual(first);
      expect(samplePalette(id, 2)).toEqual(last);
      expect(samplePalette(id, 100)).toEqual(last);

      for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const res = samplePalette(id, nonFinite);
        expect(res).toEqual(first);
        for (const ch of res) {
          expect(Number.isFinite(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('falls back to inferno when given an unknown palette ID at runtime', () => {
    const fallback = samplePalette('nonexistent' as PaletteId, 0.5);
    expect(fallback).toEqual(samplePalette('inferno', 0.5));
  });

  it('buildPaletteLutRgba returns size * 4 bytes for default (256) and custom sizes', () => {
    for (const id of ALL_PALETTE_IDS) {
      const lutDefault = buildPaletteLutRgba(id);
      expect(lutDefault).toBeInstanceOf(Uint8Array);
      expect(lutDefault.byteLength).toBe(256 * 4);
    }

    for (const size of [1, 4, 16, 64, 512]) {
      const lut = buildPaletteLutRgba('cyber', size);
      expect(lut.byteLength).toBe(size * 4);
    }
  });

  it('buildPaletteLutRgba sanitizes non-positive and non-finite sizes safely', () => {
    expect(buildPaletteLutRgba('inferno', 0).byteLength).toBe(4);
    expect(buildPaletteLutRgba('inferno', -12).byteLength).toBe(4);
    expect(buildPaletteLutRgba('inferno', Number.NaN).byteLength).toBe(256 * 4);
    expect(buildPaletteLutRgba('inferno', Number.POSITIVE_INFINITY).byteLength).toBe(256 * 4);
  });

  it('buildPaletteLutRgba writes opaque alpha (255) for every texel in all 8 palettes', () => {
    for (const id of ALL_PALETTE_IDS) {
      const lut = buildPaletteLutRgba(id, 128);
      for (let i = 0; i < 128; i++) {
        expect(lut[i * 4 + 3]).toBe(255);
      }
    }
  });

  it('buildPaletteLutRgba endpoints match quantized samplePalette(id, 0) and samplePalette(id, 1)', () => {
    for (const id of ALL_PALETTE_IDS) {
      const size = 64;
      const lut = buildPaletteLutRgba(id, size);
      const start = samplePalette(id, 0);
      const end = samplePalette(id, 1);

      expect(lut[0]).toBe(Math.round(start[0] * 255));
      expect(lut[1]).toBe(Math.round(start[1] * 255));
      expect(lut[2]).toBe(Math.round(start[2] * 255));

      const lastOffset = (size - 1) * 4;
      expect(lut[lastOffset]).toBe(Math.round(end[0] * 255));
      expect(lut[lastOffset + 1]).toBe(Math.round(end[1] * 255));
      expect(lut[lastOffset + 2]).toBe(Math.round(end[2] * 255));
    }
  });

  it('buildPaletteLutRgba produces rich, non-empty gradients progressing from dark to bright across all 8 palettes', () => {
    for (const id of ALL_PALETTE_IDS) {
      const size = 256;
      const lut = buildPaletteLutRgba(id, size);
      const uniqueColors = new Set<string>();

      for (let i = 0; i < size; i++) {
        const o = i * 4;
        uniqueColors.add(`${lut[o]},${lut[o + 1]},${lut[o + 2]}`);
      }

      expect(uniqueColors.size).toBeGreaterThan(100);

      const startLum = relativeLuminance(samplePalette(id, 0));
      const endLum = relativeLuminance(samplePalette(id, 1));
      expect(startLum).toBeLessThan(0.05);
      expect(endLum).toBeGreaterThan(0.85);
      expect(endLum).toBeGreaterThan(startLum);
    }
  });

  it('maintains monotonically non-decreasing luminance for perceptually ordered palettes', () => {
    const monotonicLumPalettes: readonly PaletteId[] = [
      'inferno',
      'plasma',
      'viridis',
      'biolum',
      'monochrome',
    ];

    for (const id of monotonicLumPalettes) {
      let prevLum = -1;
      for (let i = 0; i <= 100; i++) {
        const lum = relativeLuminance(samplePalette(id, i / 100));
        expect(lum).toBeGreaterThanOrEqual(prevLum - 1e-6);
        prevLum = lum;
      }
    }
  });

  it('maintains monotonically non-decreasing R, G, B LUT channels for monochrome and biolum', () => {
    for (const id of ['monochrome', 'biolum'] as const) {
      const lut = buildPaletteLutRgba(id, 256);
      for (let i = 1; i < 256; i++) {
        const prev = (i - 1) * 4;
        const curr = i * 4;
        expect(lut[curr]).toBeGreaterThanOrEqual(lut[prev]);
        expect(lut[curr + 1]).toBeGreaterThanOrEqual(lut[prev + 1]);
        expect(lut[curr + 2]).toBeGreaterThanOrEqual(lut[prev + 2]);
      }
    }
  });
});
