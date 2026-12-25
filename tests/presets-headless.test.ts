import { describe, expect, it } from 'vitest';
import { PALETTES } from '../src/core/palettes';
import { runHeadlessSimulation } from '../src/core/particleSystem';
import {
  DEFAULT_PRESET_ID,
  PRESETS,
  cloneConfig,
  getPresetById,
  getPresetsByMode,
} from '../src/core/presets';
import type { SimulationMode } from '../src/core/types';
import { validateConfig } from '../src/core/validator';

const ALL_MODES: readonly SimulationMode[] = [
  'fluid',
  'reaction',
  'waves',
  'particles',
];

const EXPECTED_METRIC_KEYS: Record<SimulationMode, readonly string[]> = {
  fluid: ['kineticEnergy', 'maxSpeed', 'meanDye', 'meanDivergence'],
  reaction: ['meanU', 'meanV', 'patternVariance'],
  waves: ['waveEnergy', 'maxAmplitude'],
  particles: ['count', 'meanSpeed', 'spread'],
};

describe('Built-in presets registry', () => {
  it('contains exactly 12 unique presets evenly distributed (3 per mode)', () => {
    expect(PRESETS).toHaveLength(12);

    const uniqueIds = new Set(PRESETS.map((p) => p.id));
    expect(uniqueIds.size).toBe(12);

    for (const mode of ALL_MODES) {
      const byMode = getPresetsByMode(mode);
      expect(byMode).toHaveLength(3);
      for (const preset of byMode) {
        expect(preset.mode).toBe(mode);
        expect(preset.config.mode).toBe(mode);
        expect(preset.config.id).toBe(preset.id);
        expect(preset.config.name).toBe(preset.name);
        expect(PALETTES[preset.config.palette]).toBeDefined();
      }
    }
  });

  it('resolves DEFAULT_PRESET_ID and supports getPresetById lookups', () => {
    expect(DEFAULT_PRESET_ID).toBe('neon-vortex-smoke');
    const defaultPreset = getPresetById(DEFAULT_PRESET_ID);
    expect(defaultPreset).toBeDefined();
    expect(defaultPreset?.id).toBe(DEFAULT_PRESET_ID);
    expect(defaultPreset?.mode).toBe('fluid');

    for (const preset of PRESETS) {
      expect(getPresetById(preset.id)).toBe(preset);
    }

    expect(getPresetById('non-existent-preset')).toBeUndefined();
    expect(getPresetById('')).toBeUndefined();
  });

  it('cloneConfig produces an independent deep copy of config blocks and attractors', () => {
    const source = getPresetById('spiral-galaxy-nbody')!.config;
    const cloned = cloneConfig(source);

    expect(cloned).toStrictEqual(source);
    expect(cloned).not.toBe(source);
    expect(cloned.fluid).not.toBe(source.fluid);
    expect(cloned.reaction).not.toBe(source.reaction);
    expect(cloned.waves).not.toBe(source.waves);
    expect(cloned.particles).not.toBe(source.particles);
    expect(cloned.attractors).not.toBe(source.attractors);
    expect(cloned.attractors[0]).not.toBe(source.attractors[0]);

    cloned.fluid.curlStrength = 5;
    cloned.attractors[0].x = 0.99;
    expect(source.fluid.curlStrength).not.toBe(5);
    expect(source.attractors[0].x).not.toBe(0.99);
  });
});

describe('Preset validation (all 12 presets)', () => {
  it.each(PRESETS.map((preset) => [preset.id, preset] as const))(
    'preset "%s" passes validateConfig with 0 errors and 0 warnings',
    (_id, preset) => {
      const diagnostics = validateConfig(preset.config);
      expect(diagnostics).toEqual([]);
    }
  );
});

describe('Headless CPU simulation across all 12 presets', () => {
  it.each(PRESETS.map((preset) => [preset.id, preset] as const))(
    'preset "%s" produces finite non-NaN metrics and bit-for-bit deterministic results across repeated runs',
    (_id, preset) => {
      const steps = 6;
      const run1 = runHeadlessSimulation(preset.config, steps);
      const run2 = runHeadlessSimulation(preset.config, steps);

      expect(run1.mode).toBe(preset.mode);
      expect(run1.steps).toBe(steps);
      expect(Number.isFinite(run1.durationMs)).toBe(true);
      expect(run1.durationMs).toBeGreaterThanOrEqual(0);

      // Verify exact mode-specific metric schema and finite values
      const expectedKeys = EXPECTED_METRIC_KEYS[preset.mode];
      expect(Object.keys(run1.metrics).sort()).toEqual([...expectedKeys].sort());

      for (const key of expectedKeys) {
        const value = run1.metrics[key];
        expect(typeof value).toBe('number');
        expect(Number.isFinite(value)).toBe(true);
        expect(Number.isNaN(value)).toBe(false);
        // Bit-for-bit determinism across repeated invocations
        expect(Object.is(value, run2.metrics[key])).toBe(true);
      }

      expect(run2.metrics).toStrictEqual(run1.metrics);

      // Mode-specific physical invariants
      if (preset.mode === 'fluid') {
        expect(run1.metrics.kineticEnergy).toBeGreaterThan(0);
        expect(run1.metrics.maxSpeed).toBeGreaterThan(0);
        expect(run1.metrics.meanDye).toBeGreaterThan(0);
        expect(run1.metrics.meanDivergence).toBeGreaterThanOrEqual(0);
      } else if (preset.mode === 'reaction') {
        expect(run1.metrics.meanU).toBeGreaterThanOrEqual(0);
        expect(run1.metrics.meanU).toBeLessThanOrEqual(1);
        expect(run1.metrics.meanV).toBeGreaterThanOrEqual(0);
        expect(run1.metrics.meanV).toBeLessThanOrEqual(1);
        expect(run1.metrics.patternVariance).toBeGreaterThanOrEqual(0);
        expect(run1.metrics.patternVariance).toBeLessThanOrEqual(1);
      } else if (preset.mode === 'waves') {
        expect(run1.metrics.waveEnergy).toBeGreaterThan(0);
        expect(run1.metrics.maxAmplitude).toBeGreaterThan(0);
      } else {
        expect(run1.metrics.count).toBe(preset.config.particles.count);
        expect(run1.metrics.meanSpeed).toBeGreaterThan(0);
        expect(run1.metrics.spread).toBeGreaterThan(0);
      }
    }
  );

  it('handles zero and non-finite step counts safely without NaN metrics', () => {
    const fluidCfg = getPresetById('neon-vortex-smoke')!.config;
    const zeroRun = runHeadlessSimulation(fluidCfg, 0);
    expect(zeroRun.steps).toBe(0);
    expect(Number.isFinite(zeroRun.metrics.kineticEnergy)).toBe(true);
    expect(zeroRun.metrics.kineticEnergy).toBeGreaterThan(0);

    const nanRun = runHeadlessSimulation(fluidCfg, Number.NaN);
    expect(nanRun.steps).toBe(0);
    expect(nanRun.metrics).toStrictEqual(zeroRun.metrics);
  });

  it('triggers ambient autoEmitters and autoRain deterministically on longer runs', () => {
    const fluidBase = cloneConfig(getPresetById('neon-vortex-smoke')!.config);
    fluidBase.fluid.autoEmitters = false;
    const fluidWithEmitters = cloneConfig(fluidBase);
    fluidWithEmitters.fluid.autoEmitters = true;

    const noEmit = runHeadlessSimulation(fluidBase, 15);
    const withEmit = runHeadlessSimulation(fluidWithEmitters, 15);
    expect(withEmit.metrics.meanDye).toBeGreaterThan(noEmit.metrics.meanDye);

    const waveBase = cloneConfig(getPresetById('caustic-rain-pond')!.config);
    waveBase.waves.autoRain = false;
    const waveWithRain = cloneConfig(waveBase);
    waveWithRain.waves.autoRain = true;

    const noRain = runHeadlessSimulation(waveBase, 16);
    const withRain = runHeadlessSimulation(waveWithRain, 16);
    expect(withRain.metrics.waveEnergy).toBeGreaterThan(noRain.metrics.waveEnergy);
  });
});
