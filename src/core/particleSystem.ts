import { CpuFluidGrid, CpuReactionGrid, CpuWaveGrid } from './fluidMath';
import type {
  AttractorPoint,
  CpuSimSummary,
  ParticleBehavior,
  ParticleParams,
  SimulationConfig,
} from './types';

export interface ParticleMetrics {
  count: number;
  meanSpeed: number;
  spread: number;
}

const MAX_PARTICLE_COUNT = 200_000;
const MAX_PARTICLE_SPEED = 2.5;
const BOIDS_GRID_SIZE = 24;
const BOIDS_CELL_COUNT = BOIDS_GRID_SIZE * BOIDS_GRID_SIZE;
const TWO_PI = Math.PI * 2;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function wrap01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }
  let v = value - Math.floor(value);
  if (v < 0) {
    v += 1;
  }
  if (v >= 1) {
    v = 0;
  }
  return v;
}

function nowMs(): number {
  const perf = (globalThis as { performance?: { now?: () => number } })
    .performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

/**
 * Deterministic Mulberry32 pseudo-random number generator returning values in [0, 1).
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Exact divergence-free 2D curl vector field derived analytically from a
 * multi-octave rotated streamfunction psi(x, y, t):
 *   vx = d(psi)/dy, vy = -d(psi)/dx
 */
function sampleCurlField(
  x: number,
  y: number,
  t: number,
  out: [number, number]
): void {
  // Octave 1: large coherent eddies
  const p1 = 4.3 * x + 2.7 * y + 0.55 * t;
  const p2 = -2.9 * x + 4.1 * y - 0.42 * t;
  const c1 = Math.cos(p1);
  const c2 = Math.cos(p2);

  // Octave 2: medium filaments
  const p3 = 8.9 * x - 5.4 * y + 0.9 * t + 1.3;
  const p4 = 5.1 * x + 9.3 * y - 0.78 * t + 2.1;
  const c3 = Math.cos(p3);
  const c4 = Math.cos(p4);

  // Octave 3: fine turbulence
  const p5 = -16.7 * x + 11.2 * y + 1.45 * t + 0.7;
  const p6 = 12.1 * x + 15.9 * y - 1.32 * t + 3.4;
  const c5 = Math.cos(p5);
  const c6 = Math.cos(p6);

  // Analytic derivatives of weighted streamfunction
  const dPsiDy =
    0.14 * (2.7 * c1 + 4.1 * c2) +
    0.055 * (-5.4 * c3 + 9.3 * c4) +
    0.02 * (11.2 * c5 + 15.9 * c6);

  const dPsiDx =
    0.14 * (4.3 * c1 - 2.9 * c2) +
    0.055 * (8.9 * c3 + 5.1 * c4) +
    0.02 * (-16.7 * c5 + 12.1 * c6);

  out[0] = dPsiDy;
  out[1] = -dPsiDx;
}

/**
 * Deterministic pure TypeScript CPU particle physics engine supporting up to 100K+ particles
 * across galaxy, curl, boids, and vortex behaviors.
 */
export class ParticleEngine {
  private readonly baseSeed: number;
  private count = 0;
  private behavior: ParticleBehavior = 'galaxy';
  private time = 0;

  private px: Float32Array = new Float32Array(0);
  private py: Float32Array = new Float32Array(0);
  private vx: Float32Array = new Float32Array(0);
  private vy: Float32Array = new Float32Array(0);
  private packed: Float32Array = new Float32Array(0);

  // Reusable spatial hash buffers for O(N) boids flocking
  private cellHead: Int32Array = new Int32Array(BOIDS_CELL_COUNT);
  private cellCount: Int32Array = new Int32Array(BOIDS_CELL_COUNT);
  private cellSumX: Float32Array = new Float32Array(BOIDS_CELL_COUNT);
  private cellSumY: Float32Array = new Float32Array(BOIDS_CELL_COUNT);
  private cellSumVx: Float32Array = new Float32Array(BOIDS_CELL_COUNT);
  private cellSumVy: Float32Array = new Float32Array(BOIDS_CELL_COUNT);
  private nextInCell: Int32Array = new Int32Array(0);

  private readonly curlScratch: [number, number] = [0, 0];

  constructor(seed = 42) {
    this.baseSeed = Number.isFinite(seed) ? seed >>> 0 : 42;
  }

  public init(count: number, behavior: ParticleBehavior): void {
    const safeCount = Math.max(
      1,
      Math.min(MAX_PARTICLE_COUNT, Math.round(Number.isFinite(count) ? count : 1000))
    );
    this.count = safeCount;
    this.behavior = behavior;
    this.time = 0;

    if (this.px.length !== safeCount) {
      this.px = new Float32Array(safeCount);
      this.py = new Float32Array(safeCount);
      this.vx = new Float32Array(safeCount);
      this.vy = new Float32Array(safeCount);
      this.packed = new Float32Array(safeCount * 3);
      this.nextInCell = new Int32Array(safeCount);
    }

    const rng = createMulberry32(this.baseSeed);
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;

    if (behavior === 'galaxy') {
      const arms = 3;
      for (let i = 0; i < safeCount; i++) {
        const arm = i % arms;
        const u = rng();
        const radius = 0.015 + Math.pow(u, 0.72) * 0.42;
        const armAngle = (arm / arms) * TWO_PI;
        const twist = radius * 7.2;
        const scatter = (rng() + rng() - 1) * (0.32 + radius * 0.55);
        const angle = armAngle + twist + scatter;

        const x = clamp(0.5 + Math.cos(angle) * radius, 0.01, 0.99);
        const y = clamp(0.5 + Math.sin(angle) * radius, 0.01, 0.99);
        const orbitalSpeed = 0.34 / Math.sqrt(radius + 0.045);

        px[i] = x;
        py[i] = y;
        vx[i] = -Math.sin(angle) * orbitalSpeed;
        vy[i] = Math.cos(angle) * orbitalSpeed;
      }
    } else if (behavior === 'curl') {
      for (let i = 0; i < safeCount; i++) {
        const x = 0.03 + rng() * 0.94;
        const y = 0.03 + rng() * 0.94;
        sampleCurlField(x, y, 0, this.curlScratch);
        px[i] = x;
        py[i] = y;
        vx[i] = this.curlScratch[0] * 0.14;
        vy[i] = this.curlScratch[1] * 0.14;
      }
    } else if (behavior === 'boids') {
      const clusterCount = 6;
      const clusterX: number[] = [];
      const clusterY: number[] = [];
      const clusterDir: number[] = [];
      for (let c = 0; c < clusterCount; c++) {
        clusterX.push(0.18 + rng() * 0.64);
        clusterY.push(0.18 + rng() * 0.64);
        clusterDir.push(rng() * TWO_PI);
      }

      for (let i = 0; i < safeCount; i++) {
        const c = i % clusterCount;
        const r = Math.sqrt(rng()) * 0.12;
        const a = rng() * TWO_PI;
        const dir = clusterDir[c] + (rng() - 0.5) * 0.6;
        const spd = 0.14 + rng() * 0.1;

        px[i] = wrap01(clusterX[c] + Math.cos(a) * r);
        py[i] = wrap01(clusterY[c] + Math.sin(a) * r);
        vx[i] = Math.cos(dir) * spd;
        vy[i] = Math.sin(dir) * spd;
      }
    } else {
      // 'vortex'
      for (let i = 0; i < safeCount; i++) {
        const radius = 0.04 + Math.sqrt(rng()) * 0.42;
        const angle = rng() * TWO_PI;
        const swirlSpeed = 0.25 + 0.18 / (radius + 0.12);
        px[i] = clamp(0.5 + Math.cos(angle) * radius, 0.01, 0.99);
        py[i] = clamp(0.5 + Math.sin(angle) * radius, 0.01, 0.99);
        vx[i] = -Math.sin(angle) * swirlSpeed;
        vy[i] = Math.cos(angle) * swirlSpeed;
      }
    }

    this.packPositions();
  }

  public step(
    dt: number,
    params: ParticleParams,
    attractors: AttractorPoint[] = []
  ): void {
    if (this.count === 0 || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const stepDt = Math.min(dt, 0.05);
    this.time += stepDt;
    this.behavior = params.behavior;

    const gravity = clamp(params.gravity, 0, 10);
    const turbulence = clamp(params.turbulence, 0, 10);
    const baseDamping = clamp(params.damping, 0.5, 0.9999);
    const damp = Math.pow(baseDamping, stepDt * 60);

    if (params.behavior === 'boids') {
      this.stepBoids(stepDt, gravity, turbulence, damp, attractors);
    } else if (params.behavior === 'curl') {
      this.stepCurl(stepDt, gravity, turbulence, damp, attractors);
    } else if (params.behavior === 'vortex') {
      this.stepVortex(stepDt, gravity, turbulence, damp, attractors);
    } else {
      this.stepGalaxy(stepDt, gravity, turbulence, damp, attractors);
    }

    this.packPositions();
  }

  private stepGalaxy(
    dt: number,
    gravity: number,
    turbulence: number,
    damp: number,
    attractors: AttractorPoint[]
  ): void {
    const n = this.count;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const t = this.time;
    const curl = this.curlScratch;

    const hasAttractors = attractors.length > 0;
    const softSq = 0.0018;

    for (let i = 0; i < n; i++) {
      let x = px[i];
      let y = py[i];
      let ux = vx[i];
      let uy = vy[i];
      let ax = 0;
      let ay = 0;

      if (hasAttractors) {
        for (let a = 0; a < attractors.length; a++) {
          const att = attractors[a];
          const dx = att.x - x;
          const dy = att.y - y;
          const d2 = dx * dx + dy * dy + softSq;
          const invD = 1 / Math.sqrt(d2);
          const pull = (gravity * att.strength * 0.055) / d2;
          ax += dx * invD * pull;
          ay += dy * invD * pull;
          // Mild prograde frame-dragging sustains spiral arm angular momentum
          const swirl = pull * 0.14;
          ax += -dy * invD * swirl;
          ay += dx * invD * swirl;
        }
      } else {
        const dx = 0.5 - x;
        const dy = 0.5 - y;
        const d2 = dx * dx + dy * dy + softSq;
        const invD = 1 / Math.sqrt(d2);
        const pull = (gravity * 0.055) / d2;
        ax += dx * invD * pull - dy * invD * pull * 0.14;
        ay += dy * invD * pull + dx * invD * pull * 0.14;
      }

      if (turbulence > 0) {
        sampleCurlField(x, y, t, curl);
        ax += curl[0] * turbulence * 0.12;
        ay += curl[1] * turbulence * 0.12;
      }

      ux = (ux + ax * dt) * damp;
      uy = (uy + ay * dt) * damp;

      const spdSq = ux * ux + uy * uy;
      if (spdSq > MAX_PARTICLE_SPEED * MAX_PARTICLE_SPEED) {
        const scale = MAX_PARTICLE_SPEED / Math.sqrt(spdSq);
        ux *= scale;
        uy *= scale;
      }

      x += ux * dt;
      y += uy * dt;

      // Soft confining boundary reflection to keep orbital bodies in frame
      if (x < 0.01) {
        x = 0.01;
        ux = Math.abs(ux) * 0.6;
      } else if (x > 0.99) {
        x = 0.99;
        ux = -Math.abs(ux) * 0.6;
      }
      if (y < 0.01) {
        y = 0.01;
        uy = Math.abs(uy) * 0.6;
      } else if (y > 0.99) {
        y = 0.99;
        uy = -Math.abs(uy) * 0.6;
      }

      px[i] = x;
      py[i] = y;
      vx[i] = ux;
      vy[i] = uy;
    }
  }

  private stepCurl(
    dt: number,
    gravity: number,
    turbulence: number,
    damp: number,
    attractors: AttractorPoint[]
  ): void {
    const n = this.count;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const t = this.time;
    const curl = this.curlScratch;
    const attCount = attractors.length;
    const softSq = 0.008;

    for (let i = 0; i < n; i++) {
      let x = px[i];
      let y = py[i];
      let ux = vx[i];
      let uy = vy[i];

      sampleCurlField(x, y, t, curl);
      let ax = curl[0] * turbulence * 0.58;
      let ay = curl[1] * turbulence * 0.58;

      for (let a = 0; a < attCount; a++) {
        const att = attractors[a];
        const dx = att.x - x;
        const dy = att.y - y;
        const d2 = dx * dx + dy * dy + softSq;
        const invD = 1 / Math.sqrt(d2);
        const pull = (gravity * att.strength * 0.025) / d2;
        ax += dx * invD * pull;
        ay += dy * invD * pull;
      }

      ux = (ux + ax * dt) * damp;
      uy = (uy + ay * dt) * damp;

      const spdSq = ux * ux + uy * uy;
      if (spdSq > MAX_PARTICLE_SPEED * MAX_PARTICLE_SPEED) {
        const scale = MAX_PARTICLE_SPEED / Math.sqrt(spdSq);
        ux *= scale;
        uy *= scale;
      }

      px[i] = wrap01(x + ux * dt);
      py[i] = wrap01(y + uy * dt);
      vx[i] = ux;
      vy[i] = uy;
    }
  }

  private stepVortex(
    dt: number,
    gravity: number,
    turbulence: number,
    damp: number,
    attractors: AttractorPoint[]
  ): void {
    const n = this.count;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const t = this.time;
    const curl = this.curlScratch;
    const hasAttractors = attractors.length > 0;
    const coreSq = 0.004;

    for (let i = 0; i < n; i++) {
      let x = px[i];
      let y = py[i];
      let ux = vx[i];
      let uy = vy[i];
      let ax = 0;
      let ay = 0;

      if (hasAttractors) {
        for (let a = 0; a < attractors.length; a++) {
          const att = attractors[a];
          const dx = att.x - x;
          const dy = att.y - y;
          const d2 = dx * dx + dy * dy + coreSq;
          const invD = 1 / Math.sqrt(d2);
          const radial = (gravity * att.strength * 0.04) / d2;
          const swirl = (gravity * att.strength * 0.11) / d2;
          ax += (dx * radial - dy * swirl) * invD;
          ay += (dy * radial + dx * swirl) * invD;
        }
      } else {
        const dx = 0.5 - x;
        const dy = 0.5 - y;
        const d2 = dx * dx + dy * dy + coreSq;
        const invD = 1 / Math.sqrt(d2);
        const radial = (gravity * 0.04) / d2;
        const swirl = (gravity * 0.11) / d2;
        ax += (dx * radial - dy * swirl) * invD;
        ay += (dy * radial + dx * swirl) * invD;
      }

      if (turbulence > 0) {
        sampleCurlField(x, y, t, curl);
        ax += curl[0] * turbulence * 0.24;
        ay += curl[1] * turbulence * 0.24;
      }

      ux = (ux + ax * dt) * damp;
      uy = (uy + ay * dt) * damp;

      const spdSq = ux * ux + uy * uy;
      if (spdSq > MAX_PARTICLE_SPEED * MAX_PARTICLE_SPEED) {
        const scale = MAX_PARTICLE_SPEED / Math.sqrt(spdSq);
        ux *= scale;
        uy *= scale;
      }

      px[i] = wrap01(x + ux * dt);
      py[i] = wrap01(y + uy * dt);
      vx[i] = ux;
      vy[i] = uy;
    }
  }

  private stepBoids(
    dt: number,
    gravity: number,
    turbulence: number,
    damp: number,
    attractors: AttractorPoint[]
  ): void {
    const n = this.count;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const grid = BOIDS_GRID_SIZE;

    const head = this.cellHead;
    const cellCount = this.cellCount;
    const sumX = this.cellSumX;
    const sumY = this.cellSumY;
    const sumVx = this.cellSumVx;
    const sumVy = this.cellSumVy;
    const next = this.nextInCell;

    head.fill(-1);
    cellCount.fill(0);
    sumX.fill(0);
    sumY.fill(0);
    sumVx.fill(0);
    sumVy.fill(0);

    // Pass 1: bin particles into uniform spatial hash grid
    for (let i = 0; i < n; i++) {
      const cx = Math.min(grid - 1, Math.max(0, Math.floor(px[i] * grid)));
      const cy = Math.min(grid - 1, Math.max(0, Math.floor(py[i] * grid)));
      const cell = cy * grid + cx;
      next[i] = head[cell];
      head[cell] = i;
      cellCount[cell]++;
      sumX[cell] += px[i];
      sumY[cell] += py[i];
      sumVx[cell] += vx[i];
      sumVy[cell] += vy[i];
    }

    const sepRadius = 0.022;
    const sepRadiusSq = sepRadius * sepRadius;
    const maxNeighbors = 14;
    const minSpeed = 0.09;
    const maxSpeed = 0.55;
    const t = this.time;
    const curl = this.curlScratch;
    const attCount = attractors.length;

    // Pass 2: Reynolds separation + cell-aggregated alignment & cohesion
    for (let i = 0; i < n; i++) {
      const x = px[i];
      const y = py[i];
      let ux = vx[i];
      let uy = vy[i];

      const cx = Math.min(grid - 1, Math.max(0, Math.floor(x * grid)));
      const cy = Math.min(grid - 1, Math.max(0, Math.floor(y * grid)));

      let neighCount = 0;
      let cohX = 0;
      let cohY = 0;
      let aliVx = 0;
      let aliVy = 0;
      let sepX = 0;
      let sepY = 0;
      let sepChecked = 0;

      for (let oy = -1; oy <= 1; oy++) {
        const ny = (cy + oy + grid) % grid;
        const row = ny * grid;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (cx + ox + grid) % grid;
          const cell = row + nx;
          const cnt = cellCount[cell];
          if (cnt === 0) {
            continue;
          }

          neighCount += cnt;
          cohX += sumX[cell];
          cohY += sumY[cell];
          aliVx += sumVx[cell];
          aliVy += sumVy[cell];

          // Short-range separation from local cell list
          if (sepChecked < maxNeighbors) {
            let j = head[cell];
            while (j !== -1 && sepChecked < maxNeighbors) {
              if (j !== i) {
                let dx = x - px[j];
                let dy = y - py[j];
                if (dx > 0.5) dx -= 1;
                else if (dx < -0.5) dx += 1;
                if (dy > 0.5) dy -= 1;
                else if (dy < -0.5) dy += 1;

                const d2 = dx * dx + dy * dy;
                if (d2 > 1e-8 && d2 < sepRadiusSq) {
                  const invD = 1 / Math.sqrt(d2);
                  const weight = (sepRadius - d2 * invD) * invD;
                  sepX += dx * weight;
                  sepY += dy * weight;
                }
                sepChecked++;
              }
              j = next[j];
            }
          }
        }
      }

      let ax = sepX * 1.45;
      let ay = sepY * 1.45;

      // Exclude self from neighborhood sums
      const others = neighCount - 1;
      if (others > 0) {
        const invOthers = 1 / others;
        const meanX = (cohX - x) * invOthers;
        const meanY = (cohY - y) * invOthers;
        const meanVx = (aliVx - ux) * invOthers;
        const meanVy = (aliVy - uy) * invOthers;

        let toMeanX = meanX - x;
        let toMeanY = meanY - y;
        if (toMeanX > 0.5) toMeanX -= 1;
        else if (toMeanX < -0.5) toMeanX += 1;
        if (toMeanY > 0.5) toMeanY -= 1;
        else if (toMeanY < -0.5) toMeanY += 1;

        // Cohesion + alignment steering
        ax += toMeanX * 1.15 + (meanVx - ux) * 1.65;
        ay += toMeanY * 1.15 + (meanVy - uy) * 1.65;
      }

      // Beacon/attractor guidance
      for (let a = 0; a < attCount; a++) {
        const att = attractors[a];
        let dx = att.x - x;
        let dy = att.y - y;
        if (dx > 0.5) dx -= 1;
        else if (dx < -0.5) dx += 1;
        if (dy > 0.5) dy -= 1;
        else if (dy < -0.5) dy += 1;
        const d2 = dx * dx + dy * dy + 0.015;
        const invD = 1 / Math.sqrt(d2);
        const pull = (gravity * att.strength * 0.035) / d2;
        ax += dx * invD * pull;
        ay += dy * invD * pull;
      }

      if (turbulence > 0) {
        sampleCurlField(x, y, t, curl);
        ax += curl[0] * turbulence * 0.25;
        ay += curl[1] * turbulence * 0.25;
      }

      ux = (ux + ax * dt) * damp;
      uy = (uy + ay * dt) * damp;

      const speed = Math.hypot(ux, uy);
      if (speed > maxSpeed) {
        const s = maxSpeed / speed;
        ux *= s;
        uy *= s;
      } else if (speed < minSpeed && speed > 1e-6) {
        const s = minSpeed / speed;
        ux *= s;
        uy *= s;
      }

      px[i] = wrap01(x + ux * dt);
      py[i] = wrap01(y + uy * dt);
      vx[i] = ux;
      vy[i] = uy;
    }
  }

  /**
   * Apply a localized radial attract/swirl or repel impulse to particles near (nx, ny).
   */
  public applyImpulse(
    nx: number,
    ny: number,
    radius: number,
    force: number,
    repel = false
  ): void {
    if (
      this.count === 0 ||
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(radius) ||
      !Number.isFinite(force)
    ) {
      return;
    }

    const r = Math.max(Math.abs(radius), 0.01);
    const r2 = r * r;
    const cx = clamp(nx, 0, 1);
    const cy = clamp(ny, 0, 1);
    const mag = clamp(force, -20, 20);

    const n = this.count;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;

    for (let i = 0; i < n; i++) {
      const dx = px[i] - cx;
      const dy = py[i] - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) {
        continue;
      }

      const dist = Math.sqrt(d2);
      const falloff = 1 - dist / r;
      const invD = dist > 1e-5 ? 1 / dist : 0;
      const dirX = invD > 0 ? dx * invD : 1;
      const dirY = invD > 0 ? dy * invD : 0;

      if (repel) {
        vx[i] += dirX * mag * falloff;
        vy[i] += dirY * mag * falloff;
      } else {
        // Inward pull combined with tangential swirl for fluid-like interaction
        vx[i] += (-dirX * 0.85 - dirY * 0.45) * mag * falloff;
        vy[i] += (-dirY * 0.85 + dirX * 0.45) * mag * falloff;
      }

      const spdSq = vx[i] * vx[i] + vy[i] * vy[i];
      if (spdSq > MAX_PARTICLE_SPEED * MAX_PARTICLE_SPEED) {
        const scale = MAX_PARTICLE_SPEED / Math.sqrt(spdSq);
        vx[i] *= scale;
        vy[i] *= scale;
      }
    }

    this.packPositions();
  }

  private packPositions(): void {
    const n = this.count;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const packed = this.packed;

    for (let i = 0; i < n; i++) {
      const speed = Math.hypot(vx[i], vy[i]);
      const speedNorm = 1 - Math.exp(-speed * 2.5);
      const base = i * 3;
      packed[base] = px[i];
      packed[base + 1] = py[i];
      packed[base + 2] = clamp(speedNorm, 0, 1);
    }
  }

  /**
   * Interleaved Float32Array [x, y, speedNorm, ...] with length count * 3.
   */
  public getPositions(): Float32Array {
    return this.packed;
  }

  public getBehavior(): ParticleBehavior {
    return this.behavior;
  }

  public getMetrics(): ParticleMetrics {
    const n = this.count;
    if (n === 0) {
      return { count: 0, meanSpeed: 0, spread: 0 };
    }

    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;

    let sumX = 0;
    let sumY = 0;
    let speedSum = 0;

    for (let i = 0; i < n; i++) {
      sumX += px[i];
      sumY += py[i];
      speedSum += Math.hypot(vx[i], vy[i]);
    }

    const meanX = sumX / n;
    const meanY = sumY / n;

    let sqDistSum = 0;
    for (let i = 0; i < n; i++) {
      const dx = px[i] - meanX;
      const dy = py[i] - meanY;
      sqDistSum += dx * dx + dy * dy;
    }

    return {
      count: n,
      meanSpeed: speedSum / n,
      spread: Math.sqrt(sqDistSum / n),
    };
  }
}

/**
 * Deterministic headless CPU simulation runner across all 4 simulation modes.
 * Used by CLI benchmarks, batch inspection, and automated tests.
 */
export function runHeadlessSimulation(
  config: SimulationConfig,
  steps: number
): CpuSimSummary {
  const start = nowMs();
  const totalSteps = Math.max(0, Math.round(Number.isFinite(steps) ? steps : 0));
  const timeScale = clamp(config.timeScale, 0.05, 4.0);
  const dt = (1 / 60) * timeScale;

  if (config.mode === 'fluid') {
    const gridSize = Math.min(
      64,
      Math.max(32, Math.round(config.fluid.simResolution / 4))
    );
    const grid = new CpuFluidGrid(gridSize, gridSize);
    const radius = clamp(config.fluid.splatRadius, 0.005, 0.15);
    const force = clamp(config.fluid.splatForce, 0.5, 15) * 0.45;

    // Seed deterministic opposing shear jets to induce vortex roll-up
    grid.addSplat(0.35, 0.5, force, force * 0.35, 1.5, radius * 1.5);
    grid.addSplat(0.65, 0.5, -force, -force * 0.35, 1.5, radius * 1.5);

    for (let s = 0; s < totalSteps; s++) {
      if (config.fluid.autoEmitters && s > 0 && s % 10 === 0) {
        const angle = s * 0.25;
        const ex = 0.5 + Math.cos(angle) * 0.24;
        const ey = 0.5 + Math.sin(angle) * 0.24;
        const vx = -Math.sin(angle) * force * 0.6;
        const vy = Math.cos(angle) * force * 0.6;
        grid.addSplat(ex, ey, vx, vy, 1.0, radius);
      }
      grid.step(dt, config.fluid);
    }

    const m = grid.getMetrics();
    return {
      mode: 'fluid',
      steps: totalSteps,
      durationMs: Math.max(0, nowMs() - start),
      metrics: {
        kineticEnergy: m.kineticEnergy,
        maxSpeed: m.maxSpeed,
        meanDye: m.meanDye,
        meanDivergence: m.meanDivergence,
      },
    };
  }

  if (config.mode === 'reaction') {
    const grid = new CpuReactionGrid(64, 64);
    grid.seedPattern(1337);
    const substeps = Math.max(1, Math.round(config.reaction.stepsPerFrame));

    for (let s = 0; s < totalSteps; s++) {
      grid.step(config.reaction, substeps);
    }

    const m = grid.getMetrics();
    return {
      mode: 'reaction',
      steps: totalSteps,
      durationMs: Math.max(0, nowMs() - start),
      metrics: {
        meanU: m.meanU,
        meanV: m.meanV,
        patternVariance: m.patternVariance,
      },
    };
  }

  if (config.mode === 'waves') {
    const grid = new CpuWaveGrid(64, 64);
    const rng = createMulberry32(9001);
    const radius = clamp(config.waves.dropRadius, 0.008, 0.12);

    if (config.attractors.length > 0) {
      for (const att of config.attractors) {
        grid.dropRipple(att.x, att.y, radius, clamp(att.strength, -3, 3));
      }
    } else {
      grid.dropRipple(0.5, 0.5, radius, 1.0);
    }

    for (let s = 0; s < totalSteps; s++) {
      if (config.waves.autoRain && s > 0 && s % 12 === 0) {
        const rx = 0.15 + rng() * 0.7;
        const ry = 0.15 + rng() * 0.7;
        grid.dropRipple(rx, ry, radius, 0.75);
      }
      grid.step(config.waves);
    }

    const m = grid.getMetrics();
    return {
      mode: 'waves',
      steps: totalSteps,
      durationMs: Math.max(0, nowMs() - start),
      metrics: {
        waveEnergy: m.waveEnergy,
        maxAmplitude: m.maxAmplitude,
      },
    };
  }

  // 'particles'
  const engine = new ParticleEngine(42);
  engine.init(config.particles.count, config.particles.behavior);

  for (let s = 0; s < totalSteps; s++) {
    engine.step(dt, config.particles, config.attractors);
  }

  const m = engine.getMetrics();
  return {
    mode: 'particles',
    steps: totalSteps,
    durationMs: Math.max(0, nowMs() - start),
    metrics: {
      count: m.count,
      meanSpeed: m.meanSpeed,
      spread: m.spread,
    },
  };
}
