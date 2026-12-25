import type { FluidParams, ReactionParams, WaveParams } from './types';

export interface FluidMetrics {
  kineticEnergy: number;
  maxSpeed: number;
  meanDye: number;
  meanDivergence: number;
}

export interface ReactionMetrics {
  meanU: number;
  meanV: number;
  patternVariance: number;
}

export interface WaveMetrics {
  waveEnergy: number;
  maxAmplitude: number;
}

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

function sanitizeDimension(value: number, fallback = 64): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(4, Math.min(512, Math.round(value)));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic 2D incompressible Navier-Stokes CPU reference solver
 * (semi-Lagrangian advection, vorticity confinement, Jacobi pressure projection).
 */
export class CpuFluidGrid {
  public readonly width: number;
  public readonly height: number;
  public u: Float32Array;
  public v: Float32Array;
  public dye: Float32Array;

  private uTmp: Float32Array;
  private vTmp: Float32Array;
  private dyeTmp: Float32Array;
  private curl: Float32Array;
  private div: Float32Array;
  private pressure: Float32Array;
  private pressureTmp: Float32Array;

  constructor(width = 64, height = 64) {
    this.width = sanitizeDimension(width, 64);
    this.height = sanitizeDimension(height, 64);
    const size = this.width * this.height;
    this.u = new Float32Array(size);
    this.v = new Float32Array(size);
    this.dye = new Float32Array(size);
    this.uTmp = new Float32Array(size);
    this.vTmp = new Float32Array(size);
    this.dyeTmp = new Float32Array(size);
    this.curl = new Float32Array(size);
    this.div = new Float32Array(size);
    this.pressure = new Float32Array(size);
    this.pressureTmp = new Float32Array(size);
  }

  public reset(): void {
    this.u.fill(0);
    this.v.fill(0);
    this.dye.fill(0);
    this.uTmp.fill(0);
    this.vTmp.fill(0);
    this.dyeTmp.fill(0);
    this.curl.fill(0);
    this.div.fill(0);
    this.pressure.fill(0);
    this.pressureTmp.fill(0);
  }

  /**
   * Inject a Gaussian velocity and dye splat at normalized coordinates (nx, ny) in [0, 1].
   */
  public addSplat(
    nx: number,
    ny: number,
    dx: number,
    dy: number,
    dyeAmt: number,
    radius: number
  ): void {
    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(dx) ||
      !Number.isFinite(dy) ||
      !Number.isFinite(dyeAmt) ||
      !Number.isFinite(radius)
    ) {
      return;
    }

    const w = this.width;
    const h = this.height;
    const cx = clamp(nx, 0, 1);
    const cy = clamp(ny, 0, 1);
    const minCell = 0.75 / Math.min(w, h);
    const sigma = Math.max(Math.abs(radius), minCell);
    const invTwoSigmaSq = 1 / (2 * sigma * sigma);
    const reach = sigma * 3.5;

    const minI = Math.max(1, Math.floor((cx - reach) * w));
    const maxI = Math.min(w - 2, Math.ceil((cx + reach) * w));
    const minJ = Math.max(1, Math.floor((cy - reach) * h));
    const maxJ = Math.min(h - 2, Math.ceil((cy + reach) * h));

    const maxSpeedClamp = 25;

    for (let j = minJ; j <= maxJ; j++) {
      const py = (j + 0.5) / h;
      const ddy = py - cy;
      const rowOffset = j * w;
      for (let i = minI; i <= maxI; i++) {
        const px = (i + 0.5) / w;
        const ddx = px - cx;
        const distSq = ddx * ddx + ddy * ddy;
        const weight = Math.exp(-distSq * invTwoSigmaSq);
        if (weight < 1e-5) {
          continue;
        }
        const idx = rowOffset + i;
        this.u[idx] = clamp(this.u[idx] + dx * weight, -maxSpeedClamp, maxSpeedClamp);
        this.v[idx] = clamp(this.v[idx] + dy * weight, -maxSpeedClamp, maxSpeedClamp);
        this.dye[idx] = clamp(this.dye[idx] + dyeAmt * weight, 0, 100);
      }
    }
  }

  public step(dt: number, params: FluidParams): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const substeps = Math.min(8, Math.max(1, Math.ceil(dt / 0.035)));
    const stepDt = Math.min(dt / substeps, 0.05);

    for (let s = 0; s < substeps; s++) {
      this.stepSingle(stepDt, params);
    }
  }

  private stepSingle(dt: number, params: FluidParams): void {
    const w = this.width;
    const h = this.height;
    const curlStrength = clamp(params.curlStrength, 0, 60);
    const velDiss = clamp(params.velocityDissipation, 0, 10);
    const dyeDiss = clamp(params.dyeDissipation, 0, 10);
    const pressureIters = Math.max(1, Math.min(80, Math.round(params.pressureIterations)));

    // 1. Vorticity confinement
    if (curlStrength > 0) {
      this.applyVorticityConfinement(dt, curlStrength);
    }

    // 2. Semi-Lagrangian velocity self-advection with exponential dissipation
    const velDecay = Math.exp(-velDiss * dt);
    this.advectVector(dt, velDecay);

    // 3. Incompressible pressure projection (divergence -> Jacobi -> gradient subtract)
    this.project(pressureIters);

    // 4. Semi-Lagrangian dye advection using divergence-free velocity field
    const dyeDecay = Math.exp(-dyeDiss * dt);
    this.advectScalar(this.dye, this.dyeTmp, dt, dyeDecay);
    const swapDye = this.dye;
    this.dye = this.dyeTmp;
    this.dyeTmp = swapDye;

    // Enforce clean outer border on dye and velocity
    for (let i = 0; i < w; i++) {
      const top = (h - 1) * w + i;
      this.u[i] = 0;
      this.v[i] = 0;
      this.u[top] = 0;
      this.v[top] = 0;
    }
    for (let j = 0; j < h; j++) {
      const left = j * w;
      const right = left + w - 1;
      this.u[left] = 0;
      this.v[left] = 0;
      this.u[right] = 0;
      this.v[right] = 0;
    }
  }

  private applyVorticityConfinement(dt: number, curlStrength: number): void {
    const w = this.width;
    const h = this.height;
    const u = this.u;
    const v = this.v;
    const curl = this.curl;
    curl.fill(0);

    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        curl[idx] = 0.5 * (v[idx + 1] - v[idx - 1] - (u[idx + w] - u[idx - w]));
      }
    }

    const maxSpeedClamp = 25;
    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        const dwDx = 0.5 * (Math.abs(curl[idx + 1]) - Math.abs(curl[idx - 1]));
        const dwDy = 0.5 * (Math.abs(curl[idx + w]) - Math.abs(curl[idx - w]));
        const mag = Math.hypot(dwDx, dwDy) + 1e-5;
        const nx = dwDx / mag;
        const ny = dwDy / mag;
        const c = curl[idx];
        u[idx] = clamp(u[idx] + ny * c * curlStrength * dt, -maxSpeedClamp, maxSpeedClamp);
        v[idx] = clamp(v[idx] - nx * c * curlStrength * dt, -maxSpeedClamp, maxSpeedClamp);
      }
    }
  }

  private advectVector(dt: number, decay: number): void {
    const w = this.width;
    const h = this.height;
    const u = this.u;
    const v = this.v;
    const uOut = this.uTmp;
    const vOut = this.vTmp;
    const maxX = w - 1.5;
    const maxY = h - 1.5;
    const maxSpeedClamp = 25;

    uOut.fill(0);
    vOut.fill(0);

    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        const srcX = clamp(i - dt * u[idx] * w, 0.5, maxX);
        const srcY = clamp(j - dt * v[idx] * h, 0.5, maxY);

        const x0 = Math.floor(srcX);
        const y0 = Math.floor(srcY);
        const x1 = x0 + 1;
        const y1 = y0 + 1;
        const sx = srcX - x0;
        const sy = srcY - y0;
        const omx = 1 - sx;
        const omy = 1 - sy;

        const r0 = y0 * w;
        const r1 = y1 * w;

        const uSample =
          (u[r0 + x0] * omx + u[r0 + x1] * sx) * omy +
          (u[r1 + x0] * omx + u[r1 + x1] * sx) * sy;
        const vSample =
          (v[r0 + x0] * omx + v[r0 + x1] * sx) * omy +
          (v[r1 + x0] * omx + v[r1 + x1] * sx) * sy;

        uOut[idx] = clamp(uSample * decay, -maxSpeedClamp, maxSpeedClamp);
        vOut[idx] = clamp(vSample * decay, -maxSpeedClamp, maxSpeedClamp);
      }
    }

    this.u = uOut;
    this.uTmp = u;
    this.v = vOut;
    this.vTmp = v;
  }

  private advectScalar(
    src: Float32Array,
    dst: Float32Array,
    dt: number,
    decay: number
  ): void {
    const w = this.width;
    const h = this.height;
    const u = this.u;
    const v = this.v;
    const maxX = w - 1.5;
    const maxY = h - 1.5;

    dst.fill(0);

    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        const srcX = clamp(i - dt * u[idx] * w, 0.5, maxX);
        const srcY = clamp(j - dt * v[idx] * h, 0.5, maxY);

        const x0 = Math.floor(srcX);
        const y0 = Math.floor(srcY);
        const x1 = x0 + 1;
        const y1 = y0 + 1;
        const sx = srcX - x0;
        const sy = srcY - y0;
        const omx = 1 - sx;
        const omy = 1 - sy;

        const r0 = y0 * w;
        const r1 = y1 * w;
        const sample =
          (src[r0 + x0] * omx + src[r0 + x1] * sx) * omy +
          (src[r1 + x0] * omx + src[r1 + x1] * sx) * sy;

        dst[idx] = clamp(sample * decay, 0, 100);
      }
    }
  }

  private project(iterations: number): void {
    const w = this.width;
    const h = this.height;
    const u = this.u;
    const v = this.v;
    const div = this.div;
    div.fill(0);

    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        div[idx] = 0.5 * (u[idx + 1] - u[idx - 1] + (v[idx + w] - v[idx - w]));
      }
    }

    // Warm-start pressure with damping for faster Jacobi convergence
    for (let k = 0; k < this.pressure.length; k++) {
      this.pressure[k] *= 0.8;
    }

    let pCur = this.pressure;
    let pNext = this.pressureTmp;

    for (let iter = 0; iter < iterations; iter++) {
      for (let j = 1; j < h - 1; j++) {
        const row = j * w;
        for (let i = 1; i < w - 1; i++) {
          const idx = row + i;
          pNext[idx] =
            0.25 *
            (pCur[idx - 1] +
              pCur[idx + 1] +
              pCur[idx - w] +
              pCur[idx + w] -
              div[idx]);
        }
      }

      // Homogeneous Neumann boundary conditions for pressure
      for (let i = 1; i < w - 1; i++) {
        pNext[i] = pNext[w + i];
        pNext[(h - 1) * w + i] = pNext[(h - 2) * w + i];
      }
      for (let j = 0; j < h; j++) {
        const row = j * w;
        pNext[row] = pNext[row + 1];
        pNext[row + w - 1] = pNext[row + w - 2];
      }

      const swap = pCur;
      pCur = pNext;
      pNext = swap;
    }

    this.pressure = pCur;
    this.pressureTmp = pNext;

    // Subtract pressure gradient from velocity field
    const maxSpeedClamp = 25;
    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        u[idx] = clamp(u[idx] - 0.5 * (pCur[idx + 1] - pCur[idx - 1]), -maxSpeedClamp, maxSpeedClamp);
        v[idx] = clamp(v[idx] - 0.5 * (pCur[idx + w] - pCur[idx - w]), -maxSpeedClamp, maxSpeedClamp);
      }
    }
  }

  public getMetrics(): FluidMetrics {
    const w = this.width;
    const h = this.height;
    const total = w * h;
    let keSum = 0;
    let maxSpeed = 0;
    let dyeSum = 0;

    for (let i = 0; i < total; i++) {
      const ui = this.u[i];
      const vi = this.v[i];
      const speedSq = ui * ui + vi * vi;
      keSum += 0.5 * speedSq;
      const speed = Math.sqrt(speedSq);
      if (speed > maxSpeed) {
        maxSpeed = speed;
      }
      dyeSum += this.dye[i];
    }

    let divAbsSum = 0;
    const interiorCount = Math.max(1, (w - 2) * (h - 2));
    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        const d =
          0.5 *
          (this.u[idx + 1] -
            this.u[idx - 1] +
            (this.v[idx + w] - this.v[idx - w]));
        divAbsSum += Math.abs(d);
      }
    }

    return {
      kineticEnergy: keSum / total,
      maxSpeed,
      meanDye: dyeSum / total,
      meanDivergence: divAbsSum / interiorCount,
    };
  }
}

/**
 * Deterministic 2D Gray-Scott reaction-diffusion CPU reference solver
 * with periodic boundaries and adaptive CFL-safe explicit integration.
 */
export class CpuReactionGrid {
  public readonly width: number;
  public readonly height: number;
  public u: Float32Array;
  public v: Float32Array;

  private uNext: Float32Array;
  private vNext: Float32Array;

  constructor(width = 64, height = 64) {
    this.width = sanitizeDimension(width, 64);
    this.height = sanitizeDimension(height, 64);
    const size = this.width * this.height;
    this.u = new Float32Array(size);
    this.v = new Float32Array(size);
    this.uNext = new Float32Array(size);
    this.vNext = new Float32Array(size);
    this.reset();
  }

  public reset(): void {
    this.u.fill(1);
    this.v.fill(0);
    this.uNext.fill(1);
    this.vNext.fill(0);
  }

  /**
   * Deterministically seed localized chemical V nuclei across the domain.
   */
  public seedPattern(seed = 1337): void {
    this.reset();
    const rng = mulberry32(seed);
    const w = this.width;
    const h = this.height;

    const depositDisc = (cx: number, cy: number, radiusCells: number): void => {
      const r2 = radiusCells * radiusCells;
      const minI = Math.max(0, Math.floor(cx - radiusCells));
      const maxI = Math.min(w - 1, Math.ceil(cx + radiusCells));
      const minJ = Math.max(0, Math.floor(cy - radiusCells));
      const maxJ = Math.min(h - 1, Math.ceil(cy + radiusCells));

      for (let j = minJ; j <= maxJ; j++) {
        const dy = j - cy;
        const row = j * w;
        for (let i = minI; i <= maxI; i++) {
          const dx = i - cx;
          if (dx * dx + dy * dy <= r2) {
            const idx = row + i;
            this.u[idx] = clamp(0.5 + (rng() - 0.5) * 0.04, 0, 1);
            this.v[idx] = clamp(0.25 + (rng() - 0.5) * 0.04, 0, 1);
          }
        }
      }
    };

    const baseRadius = Math.max(2, Math.round(Math.min(w, h) * 0.07));
    // Central nucleus
    depositDisc(w * 0.5, h * 0.5, baseRadius);
    // Deterministic satellite nuclei to stimulate morphogenesis across the field
    for (let k = 0; k < 6; k++) {
      const sx = (0.2 + rng() * 0.6) * w;
      const sy = (0.2 + rng() * 0.6) * h;
      const sr = Math.max(1.5, baseRadius * (0.55 + rng() * 0.45));
      depositDisc(sx, sy, sr);
    }
  }

  /**
   * Deposit chemical V at normalized coordinates (nx, ny) with normalized radius.
   */
  public paintChemical(nx: number, ny: number, radius: number): void {
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(radius)) {
      return;
    }
    const w = this.width;
    const h = this.height;
    const cx = clamp(nx, 0, 1) * w;
    const cy = clamp(ny, 0, 1) * h;
    const radCells = Math.max(1, Math.abs(radius) * Math.min(w, h));
    const r2 = radCells * radCells;

    const minI = Math.max(0, Math.floor(cx - radCells));
    const maxI = Math.min(w - 1, Math.ceil(cx + radCells));
    const minJ = Math.max(0, Math.floor(cy - radCells));
    const maxJ = Math.min(h - 1, Math.ceil(cy + radCells));

    for (let j = minJ; j <= maxJ; j++) {
      const dy = j - cy;
      const row = j * w;
      for (let i = minI; i <= maxI; i++) {
        const dx = i - cx;
        if (dx * dx + dy * dy <= r2) {
          const idx = row + i;
          this.u[idx] = 0.5;
          this.v[idx] = 0.25;
        }
      }
    }
  }

  public step(params: ReactionParams, substeps?: number): void {
    const w = this.width;
    const h = this.height;
    const rawSteps = substeps ?? params.stepsPerFrame;
    const steps = Math.max(1, Math.min(64, Math.round(Number.isFinite(rawSteps) ? rawSteps : 1)));

    const f = clamp(params.feedRate, 0.001, 0.2);
    const k = clamp(params.killRate, 0.001, 0.2);
    const du = clamp(params.diffU, 0.05, 2.0);
    const dv = clamp(params.diffV, 0.01, 2.0);

    // 9-point isotropic Laplacian has max eigenvalue 1.6; enforce monotone stability
    const maxD = Math.max(du, dv);
    const innerSteps = Math.max(1, Math.ceil((maxD * 1.6) / 0.85));
    const dt = 1.0 / innerSteps;
    const totalMicroSteps = steps * innerSteps;

    let uCur = this.u;
    let vCur = this.v;
    let uDst = this.uNext;
    let vDst = this.vNext;

    for (let s = 0; s < totalMicroSteps; s++) {
      for (let j = 0; j < h; j++) {
        const jUp = j === 0 ? h - 1 : j - 1;
        const jDn = j === h - 1 ? 0 : j + 1;
        const row = j * w;
        const rowUp = jUp * w;
        const rowDn = jDn * w;

        for (let i = 0; i < w; i++) {
          const iLt = i === 0 ? w - 1 : i - 1;
          const iRt = i === w - 1 ? 0 : i + 1;
          const idx = row + i;

          const uVal = uCur[idx];
          const vVal = vCur[idx];

          const lapU =
            0.2 * (uCur[row + iLt] + uCur[row + iRt] + uCur[rowUp + i] + uCur[rowDn + i]) +
            0.05 *
              (uCur[rowUp + iLt] +
                uCur[rowUp + iRt] +
                uCur[rowDn + iLt] +
                uCur[rowDn + iRt]) -
            uVal;

          const lapV =
            0.2 * (vCur[row + iLt] + vCur[row + iRt] + vCur[rowUp + i] + vCur[rowDn + i]) +
            0.05 *
              (vCur[rowUp + iLt] +
                vCur[rowUp + iRt] +
                vCur[rowDn + iLt] +
                vCur[rowDn + iRt]) -
            vVal;

          const uvv = uVal * vVal * vVal;
          const nextU = uVal + dt * (du * lapU - uvv + f * (1 - uVal));
          const nextV = vVal + dt * (dv * lapV + uvv - (f + k) * vVal);

          uDst[idx] = clamp(nextU, 0, 1);
          vDst[idx] = clamp(nextV, 0, 1);
        }
      }

      const swapU = uCur;
      uCur = uDst;
      uDst = swapU;

      const swapV = vCur;
      vCur = vDst;
      vDst = swapV;
    }

    this.u = uCur;
    this.v = vCur;
    this.uNext = uDst;
    this.vNext = vDst;
  }

  public getMetrics(): ReactionMetrics {
    const total = this.width * this.height;
    let sumU = 0;
    let sumV = 0;

    for (let i = 0; i < total; i++) {
      sumU += this.u[i];
      sumV += this.v[i];
    }

    const meanU = sumU / total;
    const meanV = sumV / total;

    let varSum = 0;
    for (let i = 0; i < total; i++) {
      const diff = this.v[i] - meanV;
      varSum += diff * diff;
    }

    return {
      meanU,
      meanV,
      patternVariance: varSum / total,
    };
  }
}

/**
 * Deterministic 2D damped shallow-water wave equation CPU reference solver.
 */
export class CpuWaveGrid {
  public readonly width: number;
  public readonly height: number;
  public curr: Float32Array;
  public prev: Float32Array;

  private next: Float32Array;

  constructor(width = 64, height = 64) {
    this.width = sanitizeDimension(width, 64);
    this.height = sanitizeDimension(height, 64);
    const size = this.width * this.height;
    this.curr = new Float32Array(size);
    this.prev = new Float32Array(size);
    this.next = new Float32Array(size);
  }

  public reset(): void {
    this.curr.fill(0);
    this.prev.fill(0);
    this.next.fill(0);
  }

  /**
   * Drop a smooth Gaussian ripple displacement at normalized (nx, ny).
   */
  public dropRipple(
    nx: number,
    ny: number,
    radius: number,
    strength: number
  ): void {
    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(radius) ||
      !Number.isFinite(strength)
    ) {
      return;
    }

    const w = this.width;
    const h = this.height;
    const cx = clamp(nx, 0, 1);
    const cy = clamp(ny, 0, 1);
    const minCell = 0.75 / Math.min(w, h);
    const sigma = Math.max(Math.abs(radius), minCell);
    const invTwoSigmaSq = 1 / (2 * sigma * sigma);
    const reach = sigma * 3.5;

    const minI = Math.max(1, Math.floor((cx - reach) * w));
    const maxI = Math.min(w - 2, Math.ceil((cx + reach) * w));
    const minJ = Math.max(1, Math.floor((cy - reach) * h));
    const maxJ = Math.min(h - 2, Math.ceil((cy + reach) * h));

    for (let j = minJ; j <= maxJ; j++) {
      const py = (j + 0.5) / h;
      const dy = py - cy;
      const row = j * w;
      for (let i = minI; i <= maxI; i++) {
        const px = (i + 0.5) / w;
        const dx = px - cx;
        const weight = Math.exp(-(dx * dx + dy * dy) * invTwoSigmaSq);
        if (weight < 1e-5) {
          continue;
        }
        const idx = row + i;
        this.curr[idx] = clamp(this.curr[idx] + strength * weight, -100, 100);
      }
    }
  }

  public step(params: WaveParams): void {
    const w = this.width;
    const h = this.height;
    // Enforce 2D 5-point stencil CFL stability condition (c^2 < 0.5)
    const c2 = clamp(params.waveSpeed, 0, 0.49);
    const damping = clamp(params.damping, 0, 1);

    const curr = this.curr;
    const prev = this.prev;
    const next = this.next;

    for (let j = 1; j < h - 1; j++) {
      const row = j * w;
      for (let i = 1; i < w - 1; i++) {
        const idx = row + i;
        const lap =
          curr[idx - 1] +
          curr[idx + 1] +
          curr[idx - w] +
          curr[idx + w] -
          4 * curr[idx];
        const value = (2 * curr[idx] - prev[idx] + c2 * lap) * damping;
        next[idx] = clamp(value, -100, 100);
      }
    }

    // Damped reflective Neumann boundaries
    const wallDamp = damping * 0.985;
    for (let i = 1; i < w - 1; i++) {
      next[i] = next[w + i] * wallDamp;
      next[(h - 1) * w + i] = next[(h - 2) * w + i] * wallDamp;
    }
    for (let j = 0; j < h; j++) {
      const row = j * w;
      next[row] = next[row + 1] * wallDamp;
      next[row + w - 1] = next[row + w - 2] * wallDamp;
    }

    // Rotate buffers without allocating
    this.prev = curr;
    this.curr = next;
    this.next = prev;
  }

  public getMetrics(): WaveMetrics {
    const w = this.width;
    const h = this.height;
    const total = w * h;
    let energySum = 0;
    let maxAmplitude = 0;

    for (let j = 0; j < h; j++) {
      const row = j * w;
      for (let i = 0; i < w; i++) {
        const idx = row + i;
        const hCurr = this.curr[idx];
        const absH = Math.abs(hCurr);
        if (absH > maxAmplitude) {
          maxAmplitude = absH;
        }
        const vel = hCurr - this.prev[idx];
        const dx = i + 1 < w ? this.curr[idx + 1] - hCurr : 0;
        const dy = j + 1 < h ? this.curr[idx + w] - hCurr : 0;
        energySum += 0.5 * vel * vel + 0.25 * (dx * dx + dy * dy);
      }
    }

    return {
      waveEnergy: energySum / total,
      maxAmplitude,
    };
  }
}
