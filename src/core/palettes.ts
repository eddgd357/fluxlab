import type { PaletteDefinition, PaletteId, PaletteStop } from './types';

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Curated scientific and artistic color palettes.
 * Stop colors are normalized RGB triplets in [0, 1].
 */
export const PALETTES: Record<PaletteId, PaletteDefinition> = {
  inferno: {
    id: 'inferno',
    name: 'Inferno',
    description: 'Perceptually uniform obsidian-to-incandescent magma ramp.',
    stops: [
      { position: 0.0, color: [0.002, 0.001, 0.016] },
      { position: 0.16, color: [0.157, 0.043, 0.329] },
      { position: 0.34, color: [0.467, 0.11, 0.431] },
      { position: 0.52, color: [0.741, 0.216, 0.329] },
      { position: 0.7, color: [0.929, 0.412, 0.145] },
      { position: 0.86, color: [0.988, 0.694, 0.078] },
      { position: 1.0, color: [0.988, 0.996, 0.643] },
    ],
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma',
    description: 'High-contrast royal indigo through ultraviolet magenta to solar gold.',
    stops: [
      { position: 0.0, color: [0.024, 0.012, 0.118] },
      { position: 0.16, color: [0.184, 0.02, 0.569] },
      { position: 0.34, color: [0.451, 0.004, 0.659] },
      { position: 0.52, color: [0.706, 0.18, 0.553] },
      { position: 0.7, color: [0.89, 0.404, 0.369] },
      { position: 0.86, color: [0.988, 0.663, 0.2] },
      { position: 1.0, color: [0.941, 0.976, 0.129] },
    ],
  },
  viridis: {
    id: 'viridis',
    name: 'Viridis',
    description: 'Colorblind-safe perceptually balanced deep violet to emerald yellow.',
    stops: [
      { position: 0.0, color: [0.035, 0.012, 0.094] },
      { position: 0.18, color: [0.267, 0.004, 0.329] },
      { position: 0.36, color: [0.231, 0.322, 0.545] },
      { position: 0.54, color: [0.129, 0.569, 0.549] },
      { position: 0.72, color: [0.22, 0.725, 0.467] },
      { position: 0.88, color: [0.565, 0.843, 0.267] },
      { position: 1.0, color: [0.992, 0.906, 0.145] },
    ],
  },
  cyber: {
    id: 'cyber',
    name: 'Cyber Neon',
    description: 'Synthwave violet and hot magenta transitioning into luminous cyan.',
    stops: [
      { position: 0.0, color: [0.012, 0.016, 0.055] },
      { position: 0.18, color: [0.125, 0.039, 0.357] },
      { position: 0.36, color: [0.463, 0.071, 0.635] },
      { position: 0.54, color: [0.863, 0.118, 0.58] },
      { position: 0.72, color: [0.196, 0.667, 0.961] },
      { position: 0.88, color: [0.216, 0.957, 0.949] },
      { position: 1.0, color: [0.922, 0.992, 1.0] },
    ],
  },
  biolum: {
    id: 'biolum',
    name: 'Bioluminescent',
    description: 'Abyssal marine indigo blooming into glowing teal and seafoam pearl.',
    stops: [
      { position: 0.0, color: [0.004, 0.016, 0.047] },
      { position: 0.18, color: [0.012, 0.082, 0.224] },
      { position: 0.36, color: [0.02, 0.231, 0.451] },
      { position: 0.54, color: [0.031, 0.471, 0.624] },
      { position: 0.72, color: [0.082, 0.769, 0.686] },
      { position: 0.88, color: [0.4, 0.965, 0.808] },
      { position: 1.0, color: [0.894, 1.0, 0.957] },
    ],
  },
  thermal: {
    id: 'thermal',
    name: 'Thermal IR',
    description: 'Infrared thermography scale from cryogenic blue to white-hot emission.',
    stops: [
      { position: 0.0, color: [0.008, 0.012, 0.071] },
      { position: 0.16, color: [0.055, 0.094, 0.478] },
      { position: 0.32, color: [0.133, 0.278, 0.788] },
      { position: 0.48, color: [0.584, 0.125, 0.557] },
      { position: 0.64, color: [0.906, 0.161, 0.137] },
      { position: 0.8, color: [0.992, 0.588, 0.043] },
      { position: 0.92, color: [1.0, 0.922, 0.275] },
      { position: 1.0, color: [1.0, 1.0, 0.965] },
    ],
  },
  aurora: {
    id: 'aurora',
    name: 'Aurora Borealis',
    description: 'Polar night sky ribbons of emerald green, glacial teal, and violet mist.',
    stops: [
      { position: 0.0, color: [0.008, 0.016, 0.055] },
      { position: 0.18, color: [0.047, 0.082, 0.255] },
      { position: 0.36, color: [0.039, 0.286, 0.369] },
      { position: 0.54, color: [0.094, 0.643, 0.467] },
      { position: 0.72, color: [0.345, 0.922, 0.58] },
      { position: 0.88, color: [0.71, 0.561, 0.961] },
      { position: 1.0, color: [0.945, 0.969, 1.0] },
    ],
  },
  monochrome: {
    id: 'monochrome',
    name: 'Monochrome Silver',
    description: 'Archival silver-halide grayscale with crisp specular highlights.',
    stops: [
      { position: 0.0, color: [0.008, 0.01, 0.016] },
      { position: 0.18, color: [0.106, 0.114, 0.133] },
      { position: 0.36, color: [0.267, 0.282, 0.314] },
      { position: 0.54, color: [0.482, 0.502, 0.541] },
      { position: 0.72, color: [0.722, 0.741, 0.776] },
      { position: 0.88, color: [0.902, 0.918, 0.941] },
      { position: 1.0, color: [1.0, 1.0, 1.0] },
    ],
  },
};

export const PALETTE_LIST: PaletteDefinition[] = [
  PALETTES.inferno,
  PALETTES.plasma,
  PALETTES.viridis,
  PALETTES.cyber,
  PALETTES.biolum,
  PALETTES.thermal,
  PALETTES.aurora,
  PALETTES.monochrome,
];

/**
 * Sample a palette at normalized position t in [0, 1].
 * Returns normalized RGB triplet [r, g, b] in [0, 1].
 */
export function samplePalette(
  id: PaletteId,
  t: number
): [number, number, number] {
  const palette = PALETTES[id] ?? PALETTES.inferno;
  const stops: PaletteStop[] = palette.stops;
  if (stops.length === 0) {
    return [0, 0, 0];
  }

  const clamped = clamp01(t);
  const first = stops[0];
  const last = stops[stops.length - 1];

  if (clamped <= first.position || stops.length === 1) {
    return [first.color[0], first.color[1], first.color[2]];
  }
  if (clamped >= last.position) {
    return [last.color[0], last.color[1], last.color[2]];
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (clamped >= a.position && clamped <= b.position) {
      const span = b.position - a.position;
      const f = span > 1e-9 ? (clamped - a.position) / span : 0;
      return [
        clamp01(a.color[0] + (b.color[0] - a.color[0]) * f),
        clamp01(a.color[1] + (b.color[1] - a.color[1]) * f),
        clamp01(a.color[2] + (b.color[2] - a.color[2]) * f),
      ];
    }
  }

  return [last.color[0], last.color[1], last.color[2]];
}

/**
 * Build a 1D RGBA8 lookup table (default 256 entries, 1024 bytes)
 * ready for direct upload as a WebGL2 256x1 RGBA UNSIGNED_BYTE texture.
 */
export function buildPaletteLutRgba(id: PaletteId, size = 256): Uint8Array {
  const count = Math.max(1, Math.round(Number.isFinite(size) ? size : 256));
  const data = new Uint8Array(count * 4);
  const denom = count > 1 ? count - 1 : 1;

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / denom : 0;
    const [r, g, b] = samplePalette(id, t);
    const offset = i * 4;
    data[offset] = Math.round(clamp01(r) * 255);
    data[offset + 1] = Math.round(clamp01(g) * 255);
    data[offset + 2] = Math.round(clamp01(b) * 255);
    data[offset + 3] = 255;
  }

  return data;
}
