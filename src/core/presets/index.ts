import type {
  AttractorPoint,
  FluidParams,
  FluxPreset,
  PaletteId,
  ParticleParams,
  ReactionParams,
  SimulationConfig,
  SimulationMode,
  WaveParams,
} from '../types';

export const DEFAULT_PRESET_ID = 'neon-vortex-smoke';

const BASE_FLUID: FluidParams = {
  simResolution: 256,
  velocityDissipation: 0.25,
  dyeDissipation: 0.55,
  curlStrength: 30,
  pressureIterations: 20,
  splatRadius: 0.022,
  splatForce: 6.0,
  bloomIntensity: 0.75,
  autoEmitters: true,
};

const BASE_REACTION: ReactionParams = {
  feedRate: 0.0367,
  killRate: 0.0649,
  diffU: 1.0,
  diffV: 0.5,
  stepsPerFrame: 10,
  brushRadius: 0.028,
};

const BASE_WAVES: WaveParams = {
  damping: 0.99,
  waveSpeed: 0.28,
  causticStrength: 0.8,
  autoRain: true,
  dropRadius: 0.022,
};

const BASE_PARTICLES: ParticleParams = {
  count: 45000,
  behavior: 'galaxy',
  gravity: 1.4,
  turbulence: 0.65,
  damping: 0.985,
  pointSize: 2.0,
  trailFade: 0.09,
};

interface PresetSpec {
  id: string;
  name: string;
  mode: SimulationMode;
  category: string;
  description: string;
  palette: PaletteId;
  timeScale?: number;
  fluid?: Partial<FluidParams>;
  reaction?: Partial<ReactionParams>;
  waves?: Partial<WaveParams>;
  particles?: Partial<ParticleParams>;
  attractors?: AttractorPoint[];
}

function createPreset(spec: PresetSpec): FluxPreset {
  const config: SimulationConfig = {
    version: 1,
    id: spec.id,
    name: spec.name,
    description: spec.description,
    mode: spec.mode,
    palette: spec.palette,
    timeScale: spec.timeScale ?? 1.0,
    fluid: { ...BASE_FLUID, ...spec.fluid },
    reaction: { ...BASE_REACTION, ...spec.reaction },
    waves: { ...BASE_WAVES, ...spec.waves },
    particles: { ...BASE_PARTICLES, ...spec.particles },
    attractors: (spec.attractors ?? []).map((a) => ({ ...a })),
  };

  return {
    id: spec.id,
    name: spec.name,
    mode: spec.mode,
    category: spec.category,
    description: spec.description,
    config,
  };
}

export const PRESETS: FluxPreset[] = [
  // ─── Fluid Dynamics (3) ────────────────────────────────────────────────────
  createPreset({
    id: 'neon-vortex-smoke',
    name: 'Neon Vortex Smoke',
    mode: 'fluid',
    category: 'Fluid Dynamics',
    description:
      'High-vorticity incompressible smoke plumes glowing in synthwave magenta and electric cyan.',
    palette: 'cyber',
    timeScale: 1.0,
    fluid: {
      simResolution: 256,
      velocityDissipation: 0.24,
      dyeDissipation: 0.52,
      curlStrength: 34,
      pressureIterations: 20,
      splatRadius: 0.022,
      splatForce: 6.5,
      bloomIntensity: 0.85,
      autoEmitters: true,
    },
  }),
  createPreset({
    id: 'solar-plasma-jets',
    name: 'Solar Plasma Jets',
    mode: 'fluid',
    category: 'Fluid Dynamics',
    description:
      'Turbulent coronal-style high-velocity plasma jets with intense vorticity curl and HDR inferno bloom.',
    palette: 'inferno',
    timeScale: 1.15,
    fluid: {
      simResolution: 256,
      velocityDissipation: 0.14,
      dyeDissipation: 0.42,
      curlStrength: 44,
      pressureIterations: 24,
      splatRadius: 0.018,
      splatForce: 9.2,
      bloomIntensity: 1.15,
      autoEmitters: true,
    },
  }),
  createPreset({
    id: 'aurora-ink-silk',
    name: 'Aurora Ink Silk',
    mode: 'fluid',
    category: 'Fluid Dynamics',
    description:
      'Silky high-resolution laminar ink ribbons drifting slowly through emerald and violet aurora tones.',
    palette: 'aurora',
    timeScale: 0.85,
    fluid: {
      simResolution: 384,
      velocityDissipation: 0.48,
      dyeDissipation: 0.26,
      curlStrength: 18,
      pressureIterations: 24,
      splatRadius: 0.032,
      splatForce: 4.2,
      bloomIntensity: 0.55,
      autoEmitters: true,
    },
  }),

  // ─── Reaction-Diffusion (3) ────────────────────────────────────────────────
  createPreset({
    id: 'coral-mitosis',
    name: 'Coral Mitosis',
    mode: 'reaction',
    category: 'Reaction-Diffusion',
    description:
      'Pearson Gray-Scott cellular division regime (f = 0.0367, k = 0.0649) producing self-replicating coral buds.',
    palette: 'plasma',
    timeScale: 1.0,
    reaction: {
      feedRate: 0.0367,
      killRate: 0.0649,
      diffU: 1.0,
      diffV: 0.5,
      stepsPerFrame: 10,
      brushRadius: 0.03,
    },
  }),
  createPreset({
    id: 'labyrinth-fingerprint',
    name: 'Labyrinth Fingerprint',
    mode: 'reaction',
    category: 'Reaction-Diffusion',
    description:
      'Meandering Turing maze ridges (f = 0.029, k = 0.057) that fold into organic fingerprint labyrinths.',
    palette: 'viridis',
    timeScale: 1.0,
    reaction: {
      feedRate: 0.029,
      killRate: 0.057,
      diffU: 1.0,
      diffV: 0.5,
      stepsPerFrame: 12,
      brushRadius: 0.026,
    },
  }),
  createPreset({
    id: 'bioluminescent-spots',
    name: 'Bioluminescent Spots',
    mode: 'reaction',
    category: 'Reaction-Diffusion',
    description:
      'Deep-sea chemical morphogenesis (f = 0.034, k = 0.0618) forming luminous pulsing teal spots.',
    palette: 'biolum',
    timeScale: 1.0,
    reaction: {
      feedRate: 0.034,
      killRate: 0.0618,
      diffU: 1.0,
      diffV: 0.5,
      stepsPerFrame: 10,
      brushRadius: 0.025,
    },
  }),

  // ─── Wave Tank (3) ─────────────────────────────────────────────────────────
  createPreset({
    id: 'caustic-rain-pond',
    name: 'Caustic Rain Pond',
    mode: 'waves',
    category: 'Wave Tank',
    description:
      'Gentle rainfall across a shallow bioluminescent basin casting crisp refractive light caustics.',
    palette: 'biolum',
    timeScale: 1.0,
    waves: {
      damping: 0.988,
      waveSpeed: 0.28,
      causticStrength: 0.85,
      autoRain: true,
      dropRadius: 0.022,
    },
  }),
  createPreset({
    id: 'interference-ripple-tank',
    name: 'Interference Ripple Tank',
    mode: 'waves',
    category: 'Wave Tank',
    description:
      'Low-damping acoustic ripple tank tuned for sharp dual-source constructive and destructive wave interference.',
    palette: 'monochrome',
    timeScale: 1.0,
    waves: {
      damping: 0.996,
      waveSpeed: 0.36,
      causticStrength: 0.72,
      autoRain: false,
      dropRadius: 0.016,
    },
    attractors: [
      { id: 'emitter-west', x: 0.36, y: 0.5, strength: 1.0 },
      { id: 'emitter-east', x: 0.64, y: 0.5, strength: 1.0 },
    ],
  }),
  createPreset({
    id: 'deep-thermal-swell',
    name: 'Deep Thermal Swell',
    mode: 'waves',
    category: 'Wave Tank',
    description:
      'Broad, slow-moving ocean swells illuminated in high-contrast infrared thermal contours.',
    palette: 'thermal',
    timeScale: 0.9,
    waves: {
      damping: 0.993,
      waveSpeed: 0.22,
      causticStrength: 0.92,
      autoRain: true,
      dropRadius: 0.042,
    },
  }),

  // ─── Particle Physics (3) ──────────────────────────────────────────────────
  createPreset({
    id: 'spiral-galaxy-nbody',
    name: 'Spiral Galaxy N-Body',
    mode: 'particles',
    category: 'Particle Physics',
    description:
      '65,000 orbital stars swept into glowing logarithmic spiral arms around a dual gravitational well.',
    palette: 'inferno',
    timeScale: 1.0,
    particles: {
      count: 65000,
      behavior: 'galaxy',
      gravity: 1.85,
      turbulence: 0.32,
      damping: 0.992,
      pointSize: 2.0,
      trailFade: 0.08,
    },
    attractors: [
      { id: 'galactic-core', x: 0.5, y: 0.5, strength: 1.8 },
      { id: 'companion-well', x: 0.68, y: 0.42, strength: 0.45 },
    ],
  }),
  createPreset({
    id: 'curl-nebula-flow',
    name: 'Curl Nebula Flow',
    mode: 'particles',
    category: 'Particle Physics',
    description:
      '80,000 interstellar dust particles gliding through a divergence-free multi-octave curl turbulence field.',
    palette: 'aurora',
    timeScale: 1.0,
    particles: {
      count: 80000,
      behavior: 'curl',
      gravity: 0.35,
      turbulence: 1.65,
      damping: 0.965,
      pointSize: 1.6,
      trailFade: 0.06,
    },
    attractors: [
      { id: 'nebula-anchor-a', x: 0.35, y: 0.45, strength: 0.4 },
      { id: 'nebula-anchor-b', x: 0.65, y: 0.55, strength: 0.4 },
    ],
  }),
  createPreset({
    id: 'cyber-boids-swarm',
    name: 'Cyber Boids Swarm',
    mode: 'particles',
    category: 'Particle Physics',
    description:
      '12,000 emergent flocking agents balancing separation, alignment, and cohesion around neon beacons.',
    palette: 'cyber',
    timeScale: 1.0,
    particles: {
      count: 12000,
      behavior: 'boids',
      gravity: 0.65,
      turbulence: 0.55,
      damping: 0.975,
      pointSize: 2.6,
      trailFade: 0.14,
    },
    attractors: [
      { id: 'beacon-alpha', x: 0.35, y: 0.5, strength: 0.8 },
      { id: 'beacon-beta', x: 0.65, y: 0.5, strength: 0.8 },
    ],
  }),
];

export function getPresetById(id: string): FluxPreset | undefined {
  return PRESETS.find((preset) => preset.id === id);
}

export function getPresetsByMode(mode: SimulationMode): FluxPreset[] {
  return PRESETS.filter((preset) => preset.mode === mode);
}

export function cloneConfig(config: SimulationConfig): SimulationConfig {
  return {
    version: config.version,
    id: config.id,
    name: config.name,
    ...(config.description !== undefined ? { description: config.description } : {}),
    mode: config.mode,
    palette: config.palette,
    timeScale: config.timeScale,
    fluid: { ...config.fluid },
    reaction: { ...config.reaction },
    waves: { ...config.waves },
    particles: { ...config.particles },
    attractors: config.attractors.map((a) => ({ ...a })),
  };
}
