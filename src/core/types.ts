export type SimulationMode = 'fluid' | 'reaction' | 'waves' | 'particles';

export type PaletteId =
  | 'inferno'
  | 'plasma'
  | 'viridis'
  | 'cyber'
  | 'biolum'
  | 'thermal'
  | 'aurora'
  | 'monochrome';

export type ParticleBehavior = 'galaxy' | 'curl' | 'boids' | 'vortex';

export type BrushTool = 'splat' | 'vortex' | 'repel' | 'erase';

export interface PaletteStop {
  position: number;
  color: [number, number, number];
}

export interface PaletteDefinition {
  id: PaletteId;
  name: string;
  description: string;
  stops: PaletteStop[];
}

export interface FluidParams {
  /** Grid resolution per side (128 | 256 | 384) */
  simResolution: number;
  /** Velocity dissipation factor per second (0.05..2.0) */
  velocityDissipation: number;
  /** Dye color fade rate per second (0.05..2.0) */
  dyeDissipation: number;
  /** Vorticity confinement curl boost (0..60) */
  curlStrength: number;
  /** Jacobi pressure solver iterations (8..40) */
  pressureIterations: number;
  /** Brush splat radius normalized (0.005..0.08) */
  splatRadius: number;
  /** Velocity impulse multiplier (1..12) */
  splatForce: number;
  /** Post-process HDR bloom intensity (0..1.5) */
  bloomIntensity: number;
  /** Ambient emitter streams active automatically */
  autoEmitters: boolean;
}

export interface ReactionParams {
  /** Gray-Scott feed rate f (0.01..0.09) */
  feedRate: number;
  /** Gray-Scott kill rate k (0.03..0.08) */
  killRate: number;
  /** Diffusion rate of chemical U (0.5..1.5) */
  diffU: number;
  /** Diffusion rate of chemical V (0.1..0.8) */
  diffV: number;
  /** Substeps per display frame (2..16) */
  stepsPerFrame: number;
  /** Interactive chemical paint brush radius (0.01..0.08) */
  brushRadius: number;
}

export interface WaveParams {
  /** Wave propagation damping (0.95..0.999) */
  damping: number;
  /** Wave speed squared c^2 (0.05..0.48) */
  waveSpeed: number;
  /** Specular caustic light elevation (0.2..1.0) */
  causticStrength: number;
  /** Automatic gentle raindrop ripples */
  autoRain: boolean;
  /** Drop splash radius (0.008..0.06) */
  dropRadius: number;
}

export interface ParticleParams {
  /** Number of simulated particles (8000..100000) */
  count: number;
  behavior: ParticleBehavior;
  /** Gravitational / attractor pull strength (0.1..4.0) */
  gravity: number;
  /** Curl noise / turbulence speed (0.1..3.0) */
  turbulence: number;
  /** Velocity damping (0.90..0.998) */
  damping: number;
  /** Point sprite glow size (1.0..5.0) */
  pointSize: number;
  /** Motion trail persistence (0.02..0.35) */
  trailFade: number;
}

export interface AttractorPoint {
  id: string;
  x: number;
  y: number;
  strength: number;
}

export interface SimulationConfig {
  version: 1;
  id: string;
  name: string;
  description?: string;
  mode: SimulationMode;
  palette: PaletteId;
  timeScale: number;
  fluid: FluidParams;
  reaction: ReactionParams;
  waves: WaveParams;
  particles: ParticleParams;
  attractors: AttractorPoint[];
}

export interface FluxPreset {
  id: string;
  name: string;
  mode: SimulationMode;
  category: string;
  description: string;
  config: SimulationConfig;
}

export interface ValidationDiagnostic {
  severity: 'error' | 'warning';
  message: string;
  path?: string;
}

export interface TelemetryStats {
  fps: number;
  frameMs: number;
  width: number;
  height: number;
  activeMode: SimulationMode;
  gridOrCount: string;
}

export interface CpuSimSummary {
  mode: SimulationMode;
  steps: number;
  durationMs: number;
  metrics: Record<string, number>;
}
