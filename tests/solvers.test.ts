import { describe, expect, it } from 'vitest';
import {
  CpuFluidGrid,
  CpuReactionGrid,
  CpuWaveGrid,
} from '../src/core/fluidMath';
import {
  ParticleEngine,
  createMulberry32,
} from '../src/core/particleSystem';
import type {
  AttractorPoint,
  FluidParams,
  ParticleBehavior,
  ParticleParams,
  ReactionParams,
  WaveParams,
} from '../src/core/types';

const DEFAULT_FLUID_PARAMS: FluidParams = {
  simResolution: 256,
  velocityDissipation: 0.25,
  dyeDissipation: 0.45,
  curlStrength: 28,
  pressureIterations: 24,
  splatRadius: 0.03,
  splatForce: 6,
  bloomIntensity: 0.7,
  autoEmitters: true,
};

const DEFAULT_REACTION_PARAMS: ReactionParams = {
  feedRate: 0.0367,
  killRate: 0.0649,
  diffU: 1.0,
  diffV: 0.5,
  stepsPerFrame: 8,
  brushRadius: 0.03,
};

const DEFAULT_WAVE_PARAMS: WaveParams = {
  damping: 0.97,
  waveSpeed: 0.28,
  causticStrength: 0.8,
  autoRain: false,
  dropRadius: 0.03,
};

const BASE_PARTICLE_PARAMS: ParticleParams = {
  count: 256,
  behavior: 'galaxy',
  gravity: 1.2,
  turbulence: 0.6,
  damping: 0.985,
  pointSize: 2.0,
  trailFade: 0.1,
};

function meanDistanceToPoint(
  positions: Float32Array,
  count: number,
  cx: number,
  cy: number
): number {
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3] - cx;
    const dy = positions[i * 3 + 1] - cy;
    sum += Math.hypot(dx, dy);
  }
  return sum / count;
}

describe('CpuFluidGrid (2D Navier-Stokes solver)', () => {
  it('initializes zeroed fields and zero metrics', () => {
    const grid = new CpuFluidGrid(32, 32);
    expect(grid.width).toBe(32);
    expect(grid.height).toBe(32);
    expect(grid.getMetrics()).toEqual({
      kineticEnergy: 0,
      maxSpeed: 0,
      meanDye: 0,
      meanDivergence: 0,
    });
  });

  it('addSplat injects finite non-zero kineticEnergy, maxSpeed, and meanDye', () => {
    const grid = new CpuFluidGrid(48, 48);
    grid.addSplat(0.5, 0.5, 3.0, 1.5, 2.0, 0.06);

    const m = grid.getMetrics();
    expect(Number.isFinite(m.kineticEnergy)).toBe(true);
    expect(Number.isFinite(m.maxSpeed)).toBe(true);
    expect(Number.isFinite(m.meanDye)).toBe(true);
    expect(Number.isFinite(m.meanDivergence)).toBe(true);
    expect(m.kineticEnergy).toBeGreaterThan(0);
    expect(m.maxSpeed).toBeGreaterThan(0);
    expect(m.meanDye).toBeGreaterThan(0);
  });

  it('step preserves finite metrics, bounds divergence via Jacobi projection, and zeroes boundary velocities', () => {
    const grid = new CpuFluidGrid(48, 48);
    grid.addSplat(0.35, 0.5, 4.0, 1.2, 2.0, 0.06);
    grid.addSplat(0.65, 0.5, -4.0, -1.2, 2.0, 0.06);

    const beforeDiv = grid.getMetrics().meanDivergence;
    expect(beforeDiv).toBeGreaterThan(0);

    for (let i = 0; i < 12; i++) {
      grid.step(1 / 60, DEFAULT_FLUID_PARAMS);
    }

    const after = grid.getMetrics();
    expect(Number.isFinite(after.kineticEnergy)).toBe(true);
    expect(Number.isFinite(after.maxSpeed)).toBe(true);
    expect(Number.isFinite(after.meanDye)).toBe(true);
    expect(Number.isFinite(after.meanDivergence)).toBe(true);

    expect(after.kineticEnergy).toBeGreaterThan(0);
    expect(after.maxSpeed).toBeGreaterThan(0);
    expect(after.meanDye).toBeGreaterThan(0);
    expect(after.meanDivergence).toBeLessThan(beforeDiv);
    expect(after.meanDivergence).toBeLessThan(0.05);

    // Outer boundary velocities are enforced to zero
    const { width: w, height: h } = grid;
    for (let i = 0; i < w; i++) {
      expect(grid.u[i]).toBe(0);
      expect(grid.v[i]).toBe(0);
      expect(grid.u[(h - 1) * w + i]).toBe(0);
      expect(grid.v[(h - 1) * w + i]).toBe(0);
    }
    for (let j = 0; j < h; j++) {
      expect(grid.u[j * w]).toBe(0);
      expect(grid.v[j * w]).toBe(0);
      expect(grid.u[j * w + w - 1]).toBe(0);
      expect(grid.v[j * w + w - 1]).toBe(0);
    }
  });

  it('decays kineticEnergy and meanDye under positive dissipation without vorticity boost', () => {
    const grid = new CpuFluidGrid(40, 40);
    grid.addSplat(0.5, 0.5, 3.0, -2.0, 2.5, 0.07);

    const dissipatingParams: FluidParams = {
      ...DEFAULT_FLUID_PARAMS,
      curlStrength: 0,
      velocityDissipation: 1.2,
      dyeDissipation: 1.2,
    };

    grid.step(1 / 60, dissipatingParams);
    const early = grid.getMetrics();

    for (let i = 0; i < 30; i++) {
      grid.step(1 / 60, dissipatingParams);
    }
    const later = grid.getMetrics();

    expect(later.kineticEnergy).toBeLessThan(early.kineticEnergy);
    expect(later.meanDye).toBeLessThan(early.meanDye);
  });

  it('reset clears velocity, dye, and restores all metrics to zero', () => {
    const grid = new CpuFluidGrid(32, 32);
    grid.addSplat(0.5, 0.5, 5.0, 3.0, 4.0, 0.08);
    grid.step(1 / 60, DEFAULT_FLUID_PARAMS);
    expect(grid.getMetrics().kineticEnergy).toBeGreaterThan(0);

    grid.reset();

    expect(grid.getMetrics()).toEqual({
      kineticEnergy: 0,
      maxSpeed: 0,
      meanDye: 0,
      meanDivergence: 0,
    });
    expect(grid.u.every((val) => val === 0)).toBe(true);
    expect(grid.v.every((val) => val === 0)).toBe(true);
    expect(grid.dye.every((val) => val === 0)).toBe(true);
  });

  it('ignores non-finite splats, non-positive dt, and sanitizes extreme grid sizes', () => {
    const tiny = new CpuFluidGrid(1, Number.NaN);
    expect(tiny.width).toBe(4);
    expect(tiny.height).toBe(64);

    const grid = new CpuFluidGrid(24, 24);
    grid.addSplat(Number.NaN, 0.5, 1, 1, 1, 0.05);
    grid.addSplat(0.5, 0.5, Number.POSITIVE_INFINITY, 1, 1, 0.05);
    expect(grid.getMetrics().kineticEnergy).toBe(0);

    grid.addSplat(0.5, 0.5, 2, 0, 1, 0.08);
    const before = grid.getMetrics();
    grid.step(0, DEFAULT_FLUID_PARAMS);
    grid.step(-0.05, DEFAULT_FLUID_PARAMS);
    grid.step(Number.NaN, DEFAULT_FLUID_PARAMS);
    expect(grid.getMetrics()).toEqual(before);
  });
});

describe('CpuReactionGrid (Gray-Scott reaction-diffusion solver)', () => {
  it('initializes and resets to homogeneous U = 1, V = 0', () => {
    const grid = new CpuReactionGrid(32, 32);
    expect(grid.getMetrics()).toEqual({
      meanU: 1,
      meanV: 0,
      patternVariance: 0,
    });
  });

  it('seedPattern deterministically seeds chemical V nuclei with metrics in [0, 1]', () => {
    const g1 = new CpuReactionGrid(48, 48);
    const g2 = new CpuReactionGrid(48, 48);
    const g3 = new CpuReactionGrid(48, 48);

    g1.seedPattern(1337);
    g2.seedPattern(1337);
    g3.seedPattern(9999);

    const m = g1.getMetrics();
    expect(Number.isFinite(m.meanU)).toBe(true);
    expect(Number.isFinite(m.meanV)).toBe(true);
    expect(Number.isFinite(m.patternVariance)).toBe(true);
    expect(m.meanU).toBeGreaterThan(0);
    expect(m.meanU).toBeLessThan(1);
    expect(m.meanV).toBeGreaterThan(0);
    expect(m.meanV).toBeLessThan(1);
    expect(m.patternVariance).toBeGreaterThan(0);
    expect(m.patternVariance).toBeLessThanOrEqual(1);

    expect(Array.from(g1.u)).toEqual(Array.from(g2.u));
    expect(Array.from(g1.v)).toEqual(Array.from(g2.v));
    expect(Array.from(g1.v)).not.toEqual(Array.from(g3.v));
  });

  it('paintChemical deposits chemical V locally and ignores non-finite inputs', () => {
    const grid = new CpuReactionGrid(40, 40);
    grid.paintChemical(Number.NaN, 0.5, 0.05);
    expect(grid.getMetrics().meanV).toBe(0);

    grid.paintChemical(0.5, 0.5, 0.1);
    const m = grid.getMetrics();
    expect(m.meanU).toBeLessThan(1);
    expect(m.meanV).toBeGreaterThan(0);
    expect(m.patternVariance).toBeGreaterThan(0);
  });

  it('step evolves reaction-diffusion while keeping every cell and metric finite in [0, 1]', () => {
    const grid = new CpuReactionGrid(48, 48);
    grid.seedPattern(2025);
    const initialV = new Float32Array(grid.v);

    for (let i = 0; i < 10; i++) {
      grid.step(DEFAULT_REACTION_PARAMS, 6);
    }

    const m = grid.getMetrics();
    expect(Number.isFinite(m.meanU)).toBe(true);
    expect(Number.isFinite(m.meanV)).toBe(true);
    expect(Number.isFinite(m.patternVariance)).toBe(true);
    expect(m.meanU).toBeGreaterThanOrEqual(0);
    expect(m.meanU).toBeLessThanOrEqual(1);
    expect(m.meanV).toBeGreaterThanOrEqual(0);
    expect(m.meanV).toBeLessThanOrEqual(1);
    expect(m.patternVariance).toBeGreaterThanOrEqual(0);
    expect(m.patternVariance).toBeLessThanOrEqual(1);

    let changed = false;
    for (let i = 0; i < grid.v.length; i++) {
      expect(Number.isFinite(grid.u[i])).toBe(true);
      expect(Number.isFinite(grid.v[i])).toBe(true);
      expect(grid.u[i]).toBeGreaterThanOrEqual(0);
      expect(grid.u[i]).toBeLessThanOrEqual(1);
      expect(grid.v[i]).toBeGreaterThanOrEqual(0);
      expect(grid.v[i]).toBeLessThanOrEqual(1);
      if (Math.abs(grid.v[i] - initialV[i]) > 1e-6) {
        changed = true;
      }
    }
    expect(changed).toBe(true);
  });

  it('remains stable under high diffusion rates and resets cleanly', () => {
    const grid = new CpuReactionGrid(32, 32);
    grid.seedPattern(77);
    grid.step(
      {
        ...DEFAULT_REACTION_PARAMS,
        diffU: 1.5,
        diffV: 0.75,
        stepsPerFrame: 12,
      },
      12
    );

    const m = grid.getMetrics();
    expect(m.meanU).toBeGreaterThanOrEqual(0);
    expect(m.meanU).toBeLessThanOrEqual(1);
    expect(m.meanV).toBeGreaterThanOrEqual(0);
    expect(m.meanV).toBeLessThanOrEqual(1);

    grid.reset();
    expect(grid.getMetrics()).toEqual({
      meanU: 1,
      meanV: 0,
      patternVariance: 0,
    });
  });
});

describe('CpuWaveGrid (2D damped shallow-water wave solver)', () => {
  it('initializes with zero waveEnergy and maxAmplitude', () => {
    const grid = new CpuWaveGrid(32, 32);
    expect(grid.getMetrics()).toEqual({
      waveEnergy: 0,
      maxAmplitude: 0,
    });
  });

  it('dropRipple creates finite positive waveEnergy and maxAmplitude and ignores NaN', () => {
    const grid = new CpuWaveGrid(48, 48);
    grid.dropRipple(Number.NaN, 0.5, 0.05, 1.0);
    expect(grid.getMetrics()).toEqual({ waveEnergy: 0, maxAmplitude: 0 });

    grid.dropRipple(0.5, 0.5, 0.05, 1.2);
    const m = grid.getMetrics();
    expect(Number.isFinite(m.waveEnergy)).toBe(true);
    expect(Number.isFinite(m.maxAmplitude)).toBe(true);
    expect(m.waveEnergy).toBeGreaterThan(0);
    expect(m.maxAmplitude).toBeGreaterThan(0.5);
  });

  it('propagates waves outward and decays waveEnergy and maxAmplitude over time', () => {
    const grid = new CpuWaveGrid(48, 48);
    grid.dropRipple(0.5, 0.5, 0.04, 1.0);

    // Step a few ticks to establish outward propagation
    for (let i = 0; i < 6; i++) {
      grid.step(DEFAULT_WAVE_PARAMS);
    }
    const early = grid.getMetrics();
    expect(Number.isFinite(early.waveEnergy)).toBe(true);
    expect(Number.isFinite(early.maxAmplitude)).toBe(true);
    expect(early.waveEnergy).toBeGreaterThan(0);
    expect(early.maxAmplitude).toBeGreaterThan(0);

    // Continue stepping under damping (0.97)
    for (let i = 0; i < 60; i++) {
      grid.step(DEFAULT_WAVE_PARAMS);
    }
    const late = grid.getMetrics();
    expect(Number.isFinite(late.waveEnergy)).toBe(true);
    expect(Number.isFinite(late.maxAmplitude)).toBe(true);
    expect(late.waveEnergy).toBeLessThan(early.waveEnergy * 0.25);
    expect(late.maxAmplitude).toBeLessThan(early.maxAmplitude * 0.5);
  });

  it('clamps waveSpeed below 0.5 CFL bound and resets cleanly', () => {
    const grid = new CpuWaveGrid(32, 32);
    grid.dropRipple(0.5, 0.5, 0.06, 1.0);

    // Even if an unsafe waveSpeed is passed directly, solver clamps c^2 <= 0.49
    for (let i = 0; i < 20; i++) {
      grid.step({ ...DEFAULT_WAVE_PARAMS, waveSpeed: 2.0, damping: 0.98 });
    }
    const m = grid.getMetrics();
    expect(Number.isFinite(m.waveEnergy)).toBe(true);
    expect(Number.isFinite(m.maxAmplitude)).toBe(true);
    expect(m.maxAmplitude).toBeLessThan(100);

    grid.reset();
    expect(grid.getMetrics()).toEqual({ waveEnergy: 0, maxAmplitude: 0 });
  });
});

describe('Mulberry32 PRNG and ParticleEngine', () => {
  it('createMulberry32 is deterministic for identical seeds and produces uniform [0, 1) samples', () => {
    const rngA = createMulberry32(42);
    const rngB = createMulberry32(42);
    const rngOther = createMulberry32(43);

    const seqA: number[] = [];
    const seqB: number[] = [];
    const seqOther: number[] = [];
    let sum = 0;

    for (let i = 0; i < 1000; i++) {
      const a = rngA();
      const b = rngB();
      const c = rngOther();
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
      seqA.push(a);
      seqB.push(b);
      seqOther.push(c);
      sum += a;
    }

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqOther);
    const mean = sum / 1000;
    expect(mean).toBeGreaterThan(0.42);
    expect(mean).toBeLessThan(0.58);
  });

  it.each<ParticleBehavior>(['galaxy', 'curl', 'boids', 'vortex'])(
    'simulates "%s" behavior with finite bounded positions, normalized speeds, and positive metrics',
    (behavior) => {
      const engine = new ParticleEngine(101);
      const count = 300;
      const attractors: AttractorPoint[] = [
        { id: 'att-1', x: 0.4, y: 0.5, strength: 1.0 },
        { id: 'att-2', x: 0.6, y: 0.5, strength: 0.8 },
      ];
      const params: ParticleParams = {
        ...BASE_PARTICLE_PARAMS,
        count,
        behavior,
      };

      engine.init(count, behavior);
      expect(engine.getBehavior()).toBe(behavior);

      for (let s = 0; s < 10; s++) {
        engine.step(1 / 60, params, attractors);
      }

      const pos = engine.getPositions();
      expect(pos.length).toBe(count * 3);

      for (let i = 0; i < count; i++) {
        const x = pos[i * 3];
        const y = pos[i * 3 + 1];
        const speedNorm = pos[i * 3 + 2];
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
        expect(Number.isFinite(speedNorm)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(1);
        expect(speedNorm).toBeGreaterThanOrEqual(0);
        expect(speedNorm).toBeLessThanOrEqual(1);
      }

      const metrics = engine.getMetrics();
      expect(metrics.count).toBe(count);
      expect(Number.isFinite(metrics.meanSpeed)).toBe(true);
      expect(Number.isFinite(metrics.spread)).toBe(true);
      expect(metrics.meanSpeed).toBeGreaterThan(0);
      expect(metrics.spread).toBeGreaterThan(0);
    }
  );

  it('simulates galaxy and vortex cleanly with zero attractors (default central well)', () => {
    for (const behavior of ['galaxy', 'vortex'] as const) {
      const engine = new ParticleEngine(77);
      engine.init(200, behavior);
      for (let i = 0; i < 8; i++) {
        engine.step(1 / 60, { ...BASE_PARTICLE_PARAMS, count: 200, behavior }, []);
      }
      const m = engine.getMetrics();
      expect(m.count).toBe(200);
      expect(m.meanSpeed).toBeGreaterThan(0);
      expect(m.spread).toBeGreaterThan(0);
    }
  });

  it('applyImpulse attract pulls particles inward while repel pushes particles outward', () => {
    const count = 400;
    const params: ParticleParams = {
      ...BASE_PARTICLE_PARAMS,
      count,
      behavior: 'curl',
      gravity: 0,
      turbulence: 0,
      damping: 0.99,
    };

    const baselineEngine = new ParticleEngine(555);
    const attractEngine = new ParticleEngine(555);
    const repelEngine = new ParticleEngine(555);

    baselineEngine.init(count, 'curl');
    attractEngine.init(count, 'curl');
    repelEngine.init(count, 'curl');

    attractEngine.applyImpulse(0.5, 0.5, 0.45, 2.0, false);
    repelEngine.applyImpulse(0.5, 0.5, 0.45, 2.0, true);

    for (let s = 0; s < 4; s++) {
      baselineEngine.step(1 / 60, params, []);
      attractEngine.step(1 / 60, params, []);
      repelEngine.step(1 / 60, params, []);
    }

    const baseDist = meanDistanceToPoint(baselineEngine.getPositions(), count, 0.5, 0.5);
    const attractDist = meanDistanceToPoint(attractEngine.getPositions(), count, 0.5, 0.5);
    const repelDist = meanDistanceToPoint(repelEngine.getPositions(), count, 0.5, 0.5);

    expect(attractDist).toBeLessThan(baseDist);
    expect(repelDist).toBeGreaterThan(baseDist);
    expect(attractDist).toBeLessThan(repelDist);
  });

  it('handles uninitialized engines, non-positive dt, and non-finite impulses safely', () => {
    const empty = new ParticleEngine(9);
    expect(empty.getMetrics()).toEqual({ count: 0, meanSpeed: 0, spread: 0 });
    empty.step(1 / 60, BASE_PARTICLE_PARAMS);
    empty.applyImpulse(0.5, 0.5, 0.2, 1.0, false);
    expect(empty.getMetrics().count).toBe(0);

    const engine = new ParticleEngine(9);
    engine.init(64, 'vortex');
    const snapshot = new Float32Array(engine.getPositions());
    engine.step(0, BASE_PARTICLE_PARAMS);
    engine.step(-1, BASE_PARTICLE_PARAMS);
    engine.step(Number.NaN, BASE_PARTICLE_PARAMS);
    engine.applyImpulse(Number.NaN, 0.5, 0.2, 2.0, false);
    expect(Array.from(engine.getPositions())).toEqual(Array.from(snapshot));
  });

  it('is bit-for-bit deterministic across independent ParticleEngine instances with the same seed', () => {
    const behaviors: readonly ParticleBehavior[] = ['galaxy', 'curl', 'boids', 'vortex'];
    const attractors: AttractorPoint[] = [{ id: 'core', x: 0.5, y: 0.5, strength: 1.1 }];

    for (const behavior of behaviors) {
      const a = new ParticleEngine(2026);
      const b = new ParticleEngine(2026);
      const params: ParticleParams = { ...BASE_PARTICLE_PARAMS, count: 180, behavior };

      a.init(180, behavior);
      b.init(180, behavior);

      for (let step = 0; step < 6; step++) {
        a.step(1 / 60, params, attractors);
        b.step(1 / 60, params, attractors);
      }

      expect(a.getMetrics()).toStrictEqual(b.getMetrics());
      expect(Array.from(a.getPositions())).toStrictEqual(Array.from(b.getPositions()));
    }
  });
});
