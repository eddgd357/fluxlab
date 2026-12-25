import type {
  PaletteId,
  ParticleBehavior,
  SimulationConfig,
  SimulationMode,
  ValidationDiagnostic,
} from './types';

const VALID_MODES = new Set<SimulationMode>([
  'fluid',
  'reaction',
  'waves',
  'particles',
]);

const VALID_PALETTES = new Set<PaletteId>([
  'inferno',
  'plasma',
  'viridis',
  'cyber',
  'biolum',
  'thermal',
  'aurora',
  'monochrome',
]);

const VALID_BEHAVIORS = new Set<ParticleBehavior>([
  'galaxy',
  'curl',
  'boids',
  'vortex',
]);

const RECOMMENDED_FLUID_RESOLUTIONS = new Set<number>([128, 256, 384]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkFiniteRange(
  diagnostics: ValidationDiagnostic[],
  value: unknown,
  path: string,
  min: number,
  max: number,
  label: string
): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    diagnostics.push({
      severity: 'error',
      path,
      message: `${label} must be a finite number.`,
    });
    return false;
  }
  if (value < min || value > max) {
    diagnostics.push({
      severity: 'error',
      path,
      message: `${label} (${value}) must be between ${min} and ${max}.`,
    });
    return false;
  }
  return true;
}

function checkBoolean(
  diagnostics: ValidationDiagnostic[],
  value: unknown,
  path: string,
  label: string
): void {
  if (typeof value !== 'boolean') {
    diagnostics.push({
      severity: 'error',
      path,
      message: `${label} must be a boolean.`,
    });
  }
}

/**
 * Validate a FluxLab SimulationConfig for structural soundness and numerical stability.
 */
export function validateConfig(config: SimulationConfig): ValidationDiagnostic[] {
  const diagnostics: ValidationDiagnostic[] = [];

  if (!isPlainRecord(config)) {
    diagnostics.push({
      severity: 'error',
      message: 'Configuration must be a non-null object.',
    });
    return diagnostics;
  }

  if (config.version !== 1) {
    diagnostics.push({
      severity: 'error',
      path: 'version',
      message: `Unsupported configuration version "${String(config.version)}"; expected 1.`,
    });
  }

  if (typeof config.id !== 'string' || config.id.trim().length === 0) {
    diagnostics.push({
      severity: 'error',
      path: 'id',
      message: 'Configuration id must be a non-empty string.',
    });
  }

  if (typeof config.name !== 'string' || config.name.trim().length === 0) {
    diagnostics.push({
      severity: 'error',
      path: 'name',
      message: 'Configuration name must be a non-empty string.',
    });
  }

  if (!VALID_MODES.has(config.mode)) {
    diagnostics.push({
      severity: 'error',
      path: 'mode',
      message: `Invalid simulation mode "${String(config.mode)}".`,
    });
  }

  if (!VALID_PALETTES.has(config.palette)) {
    diagnostics.push({
      severity: 'error',
      path: 'palette',
      message: `Invalid color palette "${String(config.palette)}".`,
    });
  }

  if (typeof config.timeScale !== 'number' || !Number.isFinite(config.timeScale)) {
    diagnostics.push({
      severity: 'error',
      path: 'timeScale',
      message: 'Time scale must be a finite number.',
    });
  } else if (config.timeScale <= 0 || config.timeScale > 4.0) {
    diagnostics.push({
      severity: 'error',
      path: 'timeScale',
      message: `Time scale (${config.timeScale}) must be in (0, 4.0].`,
    });
  } else if (config.timeScale > 2.5) {
    diagnostics.push({
      severity: 'warning',
      path: 'timeScale',
      message: `High time scale (${config.timeScale}) may reduce temporal smoothness.`,
    });
  }

  // Fluid parameters
  if (!isPlainRecord(config.fluid)) {
    diagnostics.push({
      severity: 'error',
      path: 'fluid',
      message: 'Fluid parameter block is required.',
    });
  } else {
    const f = config.fluid;
    if (checkFiniteRange(diagnostics, f.simResolution, 'fluid.simResolution', 32, 1024, 'Fluid grid resolution')) {
      if (!Number.isInteger(f.simResolution)) {
        diagnostics.push({
          severity: 'error',
          path: 'fluid.simResolution',
          message: 'Fluid grid resolution must be an integer.',
        });
      } else if (!RECOMMENDED_FLUID_RESOLUTIONS.has(f.simResolution)) {
        diagnostics.push({
          severity: 'warning',
          path: 'fluid.simResolution',
          message: `Fluid grid resolution ${f.simResolution} differs from standard presets (128, 256, 384).`,
        });
      }
    }
    checkFiniteRange(diagnostics, f.velocityDissipation, 'fluid.velocityDissipation', 0.05, 2.0, 'Velocity dissipation');
    checkFiniteRange(diagnostics, f.dyeDissipation, 'fluid.dyeDissipation', 0.05, 2.0, 'Dye dissipation');
    checkFiniteRange(diagnostics, f.curlStrength, 'fluid.curlStrength', 0, 60, 'Vorticity curl strength');
    if (checkFiniteRange(diagnostics, f.pressureIterations, 'fluid.pressureIterations', 8, 40, 'Pressure solver iterations')) {
      if (!Number.isInteger(f.pressureIterations)) {
        diagnostics.push({
          severity: 'error',
          path: 'fluid.pressureIterations',
          message: 'Pressure solver iterations must be an integer.',
        });
      }
    }
    checkFiniteRange(diagnostics, f.splatRadius, 'fluid.splatRadius', 0.005, 0.08, 'Splat radius');
    checkFiniteRange(diagnostics, f.splatForce, 'fluid.splatForce', 1, 12, 'Splat force');
    checkFiniteRange(diagnostics, f.bloomIntensity, 'fluid.bloomIntensity', 0, 1.5, 'Bloom intensity');
    checkBoolean(diagnostics, f.autoEmitters, 'fluid.autoEmitters', 'Fluid auto emitters');
  }

  // Reaction-diffusion parameters
  if (!isPlainRecord(config.reaction)) {
    diagnostics.push({
      severity: 'error',
      path: 'reaction',
      message: 'Reaction-diffusion parameter block is required.',
    });
  } else {
    const r = config.reaction;
    checkFiniteRange(diagnostics, r.feedRate, 'reaction.feedRate', 0.01, 0.09, 'Gray-Scott feed rate');
    checkFiniteRange(diagnostics, r.killRate, 'reaction.killRate', 0.03, 0.08, 'Gray-Scott kill rate');
    const validDiffU = checkFiniteRange(diagnostics, r.diffU, 'reaction.diffU', 0.5, 1.5, 'Chemical U diffusion rate');
    const validDiffV = checkFiniteRange(diagnostics, r.diffV, 'reaction.diffV', 0.1, 0.8, 'Chemical V diffusion rate');
    if (validDiffU && validDiffV && r.diffV >= r.diffU) {
      diagnostics.push({
        severity: 'warning',
        path: 'reaction.diffV',
        message: 'Turing pattern formation normally requires diffU > diffV.',
      });
    }
    if (checkFiniteRange(diagnostics, r.stepsPerFrame, 'reaction.stepsPerFrame', 2, 16, 'Reaction substeps per frame')) {
      if (!Number.isInteger(r.stepsPerFrame)) {
        diagnostics.push({
          severity: 'error',
          path: 'reaction.stepsPerFrame',
          message: 'Reaction substeps per frame must be an integer.',
        });
      }
    }
    checkFiniteRange(diagnostics, r.brushRadius, 'reaction.brushRadius', 0.01, 0.08, 'Reaction brush radius');
  }

  // Wave tank parameters
  if (!isPlainRecord(config.waves)) {
    diagnostics.push({
      severity: 'error',
      path: 'waves',
      message: 'Wave parameter block is required.',
    });
  } else {
    const w = config.waves;
    checkFiniteRange(diagnostics, w.damping, 'waves.damping', 0.95, 0.999, 'Wave damping');
    if (typeof w.waveSpeed !== 'number' || !Number.isFinite(w.waveSpeed)) {
      diagnostics.push({
        severity: 'error',
        path: 'waves.waveSpeed',
        message: 'Wave speed squared must be a finite number.',
      });
    } else if (w.waveSpeed >= 0.5) {
      diagnostics.push({
        severity: 'error',
        path: 'waves.waveSpeed',
        message: `Wave speed squared (${w.waveSpeed}) violates the 2D CFL stability limit (< 0.5); keep within [0.05, 0.48].`,
      });
    } else if (w.waveSpeed < 0.05 || w.waveSpeed > 0.48) {
      diagnostics.push({
        severity: 'error',
        path: 'waves.waveSpeed',
        message: `Wave speed squared (${w.waveSpeed}) must be between 0.05 and 0.48.`,
      });
    }
    checkFiniteRange(diagnostics, w.causticStrength, 'waves.causticStrength', 0.2, 1.0, 'Caustic strength');
    checkBoolean(diagnostics, w.autoRain, 'waves.autoRain', 'Wave auto rain');
    checkFiniteRange(diagnostics, w.dropRadius, 'waves.dropRadius', 0.008, 0.06, 'Drop ripple radius');
  }

  // Particle physics parameters
  if (!isPlainRecord(config.particles)) {
    diagnostics.push({
      severity: 'error',
      path: 'particles',
      message: 'Particle parameter block is required.',
    });
  } else {
    const p = config.particles;
    if (typeof p.count !== 'number' || !Number.isFinite(p.count)) {
      diagnostics.push({
        severity: 'error',
        path: 'particles.count',
        message: 'Particle count must be a finite integer.',
      });
    } else if (!Number.isInteger(p.count) || p.count < 1 || p.count > 100000) {
      diagnostics.push({
        severity: 'error',
        path: 'particles.count',
        message: `Particle count (${p.count}) must be an integer between 1 and 100000.`,
      });
    } else if (p.count < 8000) {
      diagnostics.push({
        severity: 'warning',
        path: 'particles.count',
        message: `Particle count (${p.count}) is below the recommended minimum density of 8000.`,
      });
    }
    if (!VALID_BEHAVIORS.has(p.behavior)) {
      diagnostics.push({
        severity: 'error',
        path: 'particles.behavior',
        message: `Invalid particle behavior "${String(p.behavior)}".`,
      });
    }
    checkFiniteRange(diagnostics, p.gravity, 'particles.gravity', 0.1, 4.0, 'Particle gravity');
    checkFiniteRange(diagnostics, p.turbulence, 'particles.turbulence', 0.1, 3.0, 'Particle turbulence');
    checkFiniteRange(diagnostics, p.damping, 'particles.damping', 0.9, 0.998, 'Particle damping');
    checkFiniteRange(diagnostics, p.pointSize, 'particles.pointSize', 1.0, 5.0, 'Particle point size');
    checkFiniteRange(diagnostics, p.trailFade, 'particles.trailFade', 0.02, 0.35, 'Particle trail fade');
  }

  // Attractors
  if (!Array.isArray(config.attractors)) {
    diagnostics.push({
      severity: 'error',
      path: 'attractors',
      message: 'Attractors must be an array.',
    });
  } else {
    if (config.attractors.length > 16) {
      diagnostics.push({
        severity: 'warning',
        path: 'attractors',
        message: `High attractor count (${config.attractors.length}) may reduce particle frame rate.`,
      });
    }
    for (let i = 0; i < config.attractors.length; i++) {
      const a = config.attractors[i];
      const basePath = `attractors[${i}]`;
      if (!isPlainRecord(a)) {
        diagnostics.push({
          severity: 'error',
          path: basePath,
          message: 'Attractor entry must be an object.',
        });
        continue;
      }
      if (typeof a.id !== 'string' || a.id.trim().length === 0) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.id`,
          message: 'Attractor id must be a non-empty string.',
        });
      }
      if (typeof a.x !== 'number' || !Number.isFinite(a.x)) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.x`,
          message: 'Attractor x coordinate must be a finite number.',
        });
      } else if (a.x < 0 || a.x > 1) {
        diagnostics.push({
          severity: 'warning',
          path: `${basePath}.x`,
          message: `Attractor x coordinate (${a.x}) lies outside normalized [0, 1] viewport.`,
        });
      }
      if (typeof a.y !== 'number' || !Number.isFinite(a.y)) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.y`,
          message: 'Attractor y coordinate must be a finite number.',
        });
      } else if (a.y < 0 || a.y > 1) {
        diagnostics.push({
          severity: 'warning',
          path: `${basePath}.y`,
          message: `Attractor y coordinate (${a.y}) lies outside normalized [0, 1] viewport.`,
        });
      }
      if (typeof a.strength !== 'number' || !Number.isFinite(a.strength)) {
        diagnostics.push({
          severity: 'error',
          path: `${basePath}.strength`,
          message: 'Attractor strength must be a finite number.',
        });
      } else if (Math.abs(a.strength) > 10) {
        diagnostics.push({
          severity: 'warning',
          path: `${basePath}.strength`,
          message: `Attractor strength (${a.strength}) is unusually strong and may eject particles.`,
        });
      }
    }
  }

  return diagnostics;
}
