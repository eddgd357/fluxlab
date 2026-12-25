import { describe, expect, it } from 'vitest';
import {
  MAX_HISTORY_DEPTH,
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from '../src/core/history';
import { cloneConfig, getPresetById } from '../src/core/presets';
import {
  decodeConfigFromHash,
  deserializeConfig,
  encodeConfigToHash,
  serializeConfig,
} from '../src/core/serialization';
import type { SimulationConfig } from '../src/core/types';
import { validateConfig } from '../src/core/validator';

function makeValidConfig(): SimulationConfig {
  return cloneConfig(getPresetById('neon-vortex-smoke')!.config);
}

describe('HistoryState (undo/redo stack)', () => {
  it('initializes with empty past/future and MAX_HISTORY_DEPTH = 50', () => {
    expect(MAX_HISTORY_DEPTH).toBe(50);

    const h = createHistory('v0');
    expect(h.present).toBe('v0');
    expect(h.past).toEqual([]);
    expect(h.future).toEqual([]);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });

  it('supports push, undo, and redo transitions with safe boundary no-ops', () => {
    const h0 = createHistory(0);
    expect(undoHistory(h0)).toBe(h0);
    expect(redoHistory(h0)).toBe(h0);

    const h1 = pushHistory(h0, 1);
    const h2 = pushHistory(h1, 2);
    expect(h2.past).toEqual([0, 1]);
    expect(h2.present).toBe(2);
    expect(h2.future).toEqual([]);
    expect(canUndo(h2)).toBe(true);
    expect(canRedo(h2)).toBe(false);

    const u1 = undoHistory(h2);
    expect(u1.past).toEqual([0]);
    expect(u1.present).toBe(1);
    expect(u1.future).toEqual([2]);
    expect(canUndo(u1)).toBe(true);
    expect(canRedo(u1)).toBe(true);

    const u2 = undoHistory(u1);
    expect(u2.past).toEqual([]);
    expect(u2.present).toBe(0);
    expect(u2.future).toEqual([1, 2]);
    expect(canUndo(u2)).toBe(false);
    expect(undoHistory(u2)).toBe(u2);

    const r1 = redoHistory(u2);
    expect(r1.present).toBe(1);
    expect(r1.past).toEqual([0]);
    expect(r1.future).toEqual([2]);

    const r2 = redoHistory(r1);
    expect(r2.present).toBe(2);
    expect(r2.past).toEqual([0, 1]);
    expect(r2.future).toEqual([]);
    expect(redoHistory(r2)).toBe(r2);
  });

  it('clears the redo stack whenever a new state is pushed after undo', () => {
    let h = createHistory('a');
    h = pushHistory(h, 'b');
    h = pushHistory(h, 'c');
    h = undoHistory(h);
    expect(h.present).toBe('b');
    expect(h.future).toEqual(['c']);
    expect(canRedo(h)).toBe(true);

    const branched = pushHistory(h, 'd');
    expect(branched.present).toBe('d');
    expect(branched.past).toEqual(['a', 'b']);
    expect(branched.future).toEqual([]);
    expect(canRedo(branched)).toBe(false);
  });

  it('enforces max depth of 50 by dropping oldest entries', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 75; i++) {
      h = pushHistory(h, i);
    }

    expect(h.present).toBe(75);
    expect(h.past).toHaveLength(50);
    expect(h.past[0]).toBe(25);
    expect(h.past[49]).toBe(74);
  });

  it('respects custom maxDepth values including 0 and non-finite fallback', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) {
      h = pushHistory(h, i, 3);
    }
    expect(h.past).toEqual([7, 8, 9]);
    expect(h.present).toBe(10);

    const zeroDepth = pushHistory(h, 11, 0);
    expect(zeroDepth.past).toEqual([]);
    expect(zeroDepth.present).toBe(11);

    let fallback = createHistory(0);
    for (let i = 1; i <= 60; i++) {
      fallback = pushHistory(fallback, i, Number.NaN);
    }
    expect(fallback.past).toHaveLength(50);
  });

  it('maintains immutability of prior HistoryState snapshots', () => {
    const s0 = createHistory({ step: 0 });
    const s1 = pushHistory(s0, { step: 1 });
    const s2 = pushHistory(s1, { step: 2 });
    const s3 = undoHistory(s2);
    const s4 = pushHistory(s3, { step: 3 });

    expect(s0.past).toEqual([]);
    expect(s0.present).toEqual({ step: 0 });
    expect(s0.future).toEqual([]);

    expect(s1.past).toEqual([{ step: 0 }]);
    expect(s1.present).toEqual({ step: 1 });
    expect(s1.future).toEqual([]);

    expect(s2.past).toEqual([{ step: 0 }, { step: 1 }]);
    expect(s2.present).toEqual({ step: 2 });
    expect(s2.future).toEqual([]);

    expect(s3.past).toEqual([{ step: 0 }]);
    expect(s3.present).toEqual({ step: 1 });
    expect(s3.future).toEqual([{ step: 2 }]);

    expect(s4.past).toEqual([{ step: 0 }, { step: 1 }]);
    expect(s4.present).toEqual({ step: 3 });
    expect(s4.future).toEqual([]);
  });
});

describe('validateConfig', () => {
  it('returns zero diagnostics for a valid configuration', () => {
    const cfg = makeValidConfig();
    expect(validateConfig(cfg)).toEqual([]);
  });

  it('rejects non-object root values', () => {
    for (const invalid of [null, undefined, [], 'config', 42]) {
      const diags = validateConfig(invalid as unknown as SimulationConfig);
      expect(diags.some((d) => d.severity === 'error')).toBe(true);
    }
  });

  it('catches bad version, empty id/name, bad mode, and bad palette', () => {
    const cfg = makeValidConfig() as unknown as Record<string, unknown>;
    cfg.version = 2;
    cfg.id = '   ';
    cfg.name = '';
    cfg.mode = 'quantum';
    cfg.palette = 'rainbow';

    const diags = validateConfig(cfg as unknown as SimulationConfig);
    const errorPaths = diags.filter((d) => d.severity === 'error').map((d) => d.path);

    expect(errorPaths).toContain('version');
    expect(errorPaths).toContain('id');
    expect(errorPaths).toContain('name');
    expect(errorPaths).toContain('mode');
    expect(errorPaths).toContain('palette');
  });

  it('validates timeScale errors and high-value warnings', () => {
    for (const bad of [0, -0.5, 4.1, Number.NaN]) {
      const cfg = makeValidConfig();
      cfg.timeScale = bad;
      const errors = validateConfig(cfg).filter((d) => d.severity === 'error');
      expect(errors.some((d) => d.path === 'timeScale')).toBe(true);
    }

    const high = makeValidConfig();
    high.timeScale = 3.0;
    const diags = validateConfig(high);
    expect(diags.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(diags.some((d) => d.severity === 'warning' && d.path === 'timeScale')).toBe(true);
  });

  it('catches out-of-range fluid parameters and warns on non-standard simResolution', () => {
    const cfg = makeValidConfig();
    cfg.fluid.simResolution = 2048;
    cfg.fluid.velocityDissipation = 5.0;
    cfg.fluid.dyeDissipation = 0.01;
    cfg.fluid.curlStrength = -1;
    cfg.fluid.pressureIterations = 12.5;
    cfg.fluid.splatRadius = 0.5;
    cfg.fluid.splatForce = 0.2;
    cfg.fluid.bloomIntensity = 3.0;
    (cfg.fluid as unknown as Record<string, unknown>).autoEmitters = 'yes';

    const errors = validateConfig(cfg).filter((d) => d.severity === 'error');
    const paths = errors.map((e) => e.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'fluid.simResolution',
        'fluid.velocityDissipation',
        'fluid.dyeDissipation',
        'fluid.curlStrength',
        'fluid.pressureIterations',
        'fluid.splatRadius',
        'fluid.splatForce',
        'fluid.bloomIntensity',
        'fluid.autoEmitters',
      ])
    );

    const customRes = makeValidConfig();
    customRes.fluid.simResolution = 192;
    const resDiags = validateConfig(customRes);
    expect(resDiags.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(
      resDiags.some((d) => d.severity === 'warning' && d.path === 'fluid.simResolution')
    ).toBe(true);
  });

  it('catches out-of-range reaction parameters and warns when diffV >= diffU', () => {
    const cfg = makeValidConfig();
    cfg.reaction.feedRate = 0.2;
    cfg.reaction.killRate = 0.01;
    cfg.reaction.diffU = 0.2;
    cfg.reaction.diffV = 0.9;
    cfg.reaction.stepsPerFrame = 4.5;
    cfg.reaction.brushRadius = 0.2;

    const paths = validateConfig(cfg)
      .filter((d) => d.severity === 'error')
      .map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'reaction.feedRate',
        'reaction.killRate',
        'reaction.diffU',
        'reaction.diffV',
        'reaction.stepsPerFrame',
        'reaction.brushRadius',
      ])
    );

    const warnCfg = makeValidConfig();
    warnCfg.reaction.diffU = 0.6;
    warnCfg.reaction.diffV = 0.6;
    const warnDiags = validateConfig(warnCfg);
    expect(warnDiags.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(
      warnDiags.some((d) => d.severity === 'warning' && d.path === 'reaction.diffV')
    ).toBe(true);
  });

  it('catches wave CFL violations (>= 0.5) and out-of-range wave parameters', () => {
    const cfl = makeValidConfig();
    cfl.waves.waveSpeed = 0.55;
    const cflDiags = validateConfig(cfl);
    expect(
      cflDiags.some(
        (d) =>
          d.severity === 'error' &&
          d.path === 'waves.waveSpeed' &&
          d.message.includes('CFL')
      )
    ).toBe(true);

    const cfg = makeValidConfig();
    cfg.waves.damping = 0.5;
    cfg.waves.waveSpeed = 0.49;
    cfg.waves.causticStrength = 1.5;
    cfg.waves.dropRadius = 0.2;
    (cfg.waves as unknown as Record<string, unknown>).autoRain = 1;

    const paths = validateConfig(cfg)
      .filter((d) => d.severity === 'error')
      .map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'waves.damping',
        'waves.waveSpeed',
        'waves.causticStrength',
        'waves.dropRadius',
        'waves.autoRain',
      ])
    );
  });

  it('catches invalid particle parameters and warns for count < 8000', () => {
    const cfg = makeValidConfig();
    cfg.particles.count = 150000;
    (cfg.particles as unknown as Record<string, unknown>).behavior = 'swarm';
    cfg.particles.gravity = 0.01;
    cfg.particles.turbulence = 5.0;
    cfg.particles.damping = 0.5;
    cfg.particles.pointSize = 10;
    cfg.particles.trailFade = 0.9;

    const paths = validateConfig(cfg)
      .filter((d) => d.severity === 'error')
      .map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'particles.count',
        'particles.behavior',
        'particles.gravity',
        'particles.turbulence',
        'particles.damping',
        'particles.pointSize',
        'particles.trailFade',
      ])
    );

    const lowCount = makeValidConfig();
    lowCount.particles.count = 2000;
    const diags = validateConfig(lowCount);
    expect(diags.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(
      diags.some((d) => d.severity === 'warning' && d.path === 'particles.count')
    ).toBe(true);
  });

  it('validates missing parameter blocks and malformed/extreme attractors', () => {
    const missingBlocks = makeValidConfig() as unknown as Record<string, unknown>;
    missingBlocks.fluid = null;
    missingBlocks.reaction = null;
    missingBlocks.waves = null;
    missingBlocks.particles = null;
    missingBlocks.attractors = 'not-an-array';

    const blockPaths = validateConfig(missingBlocks as unknown as SimulationConfig)
      .filter((d) => d.severity === 'error')
      .map((d) => d.path);
    expect(blockPaths).toEqual(
      expect.arrayContaining(['fluid', 'reaction', 'waves', 'particles', 'attractors'])
    );

    const badAttr = makeValidConfig();
    badAttr.attractors = [
      { id: '', x: Number.NaN, y: 1.5, strength: 20 },
    ];
    const diags = validateConfig(badAttr);
    expect(diags.some((d) => d.severity === 'error' && d.path === 'attractors[0].id')).toBe(true);
    expect(diags.some((d) => d.severity === 'error' && d.path === 'attractors[0].x')).toBe(true);
    expect(diags.some((d) => d.severity === 'warning' && d.path === 'attractors[0].y')).toBe(true);
    expect(
      diags.some((d) => d.severity === 'warning' && d.path === 'attractors[0].strength')
    ).toBe(true);
  });
});

describe('serializeConfig and deserializeConfig', () => {
  it('round-trips valid configs in both pretty and compact JSON formats', () => {
    const withAttractors = cloneConfig(getPresetById('spiral-galaxy-nbody')!.config);
    const prettyJson = serializeConfig(withAttractors, true);
    const compactJson = serializeConfig(withAttractors, false);

    expect(prettyJson).toContain('\n  ');
    expect(compactJson).not.toContain('\n');

    expect(deserializeConfig(prettyJson)).toStrictEqual(withAttractors);
    expect(deserializeConfig(compactJson)).toStrictEqual(withAttractors);
  });

  it('round-trips configs without optional description field', () => {
    const cfg = makeValidConfig();
    delete cfg.description;
    const restored = deserializeConfig(serializeConfig(cfg));
    expect(restored).toStrictEqual(cfg);
    expect('description' in restored).toBe(false);
  });

  it('rejects malformed JSON, unsupported version, and schema errors', () => {
    expect(() => deserializeConfig('{not valid json')).toThrow(/Invalid configuration JSON/);
    expect(() => deserializeConfig('null')).toThrow(/Invalid SimulationConfig/);
    expect(() => deserializeConfig('[]')).toThrow(/Invalid SimulationConfig/);

    const badVersion = { ...makeValidConfig(), version: 99 };
    expect(() => deserializeConfig(JSON.stringify(badVersion))).toThrow(/version/i);

    const badMode = { ...makeValidConfig(), mode: 'invalid-mode' };
    expect(() => deserializeConfig(JSON.stringify(badMode))).toThrow(/mode/i);

    const badCfl = makeValidConfig();
    badCfl.waves.waveSpeed = 0.75;
    expect(() => deserializeConfig(serializeConfig(badCfl))).toThrow(/CFL/i);
  });

  it('allows warning-only configs through deserializeConfig', () => {
    const cfg = makeValidConfig();
    cfg.timeScale = 3.2;
    cfg.particles.count = 4000;
    const restored = deserializeConfig(serializeConfig(cfg));
    expect(restored.timeScale).toBe(3.2);
    expect(restored.particles.count).toBe(4000);
  });
});

describe('encodeConfigToHash and decodeConfigFromHash', () => {
  it('encodes to URL-safe base64url and decodes raw, #, #flux=, and #config= prefixes', () => {
    const cfg = cloneConfig(getPresetById('interference-ripple-tank')!.config);
    const token = encodeConfigToHash(cfg);

    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).not.toContain('+');
    expect(token).not.toContain('/');
    expect(token).not.toContain('=');

    expect(decodeConfigFromHash(token)).toStrictEqual(cfg);
    expect(decodeConfigFromHash(`#${token}`)).toStrictEqual(cfg);
    expect(decodeConfigFromHash(`#flux=${token}`)).toStrictEqual(cfg);
    expect(decodeConfigFromHash(`#config=${token}`)).toStrictEqual(cfg);
    expect(decodeConfigFromHash(`  #flux=${token}  `)).toStrictEqual(cfg);
  });

  it('round-trips Unicode names and descriptions including CJK, accents, math symbols, and 4-byte emoji', () => {
    const cfg = makeValidConfig();
    cfg.name = '流体力学ラボ — Écoulement ∇×v 🌊🔥✨';
    cfg.description = 'Café αβγ 日本語テスト 🚀💫';

    const token = encodeConfigToHash(cfg);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);

    const decoded = decodeConfigFromHash(`#flux=${token}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe(cfg.name);
    expect(decoded?.description).toBe(cfg.description);
    expect(decoded).toStrictEqual(cfg);
  });

  it('returns null for empty, malformed, corrupt UTF-8, or schema-invalid hashes', () => {
    expect(decodeConfigFromHash('')).toBeNull();
    expect(decodeConfigFromHash('   ')).toBeNull();
    expect(decodeConfigFromHash('#')).toBeNull();
    expect(decodeConfigFromHash('#flux=')).toBeNull();
    expect(decodeConfigFromHash('#config=')).toBeNull();

    // Invalid base64url characters and impossible length (len % 4 === 1)
    expect(decodeConfigFromHash('#flux=abc$def!')).toBeNull();
    expect(decodeConfigFromHash('#flux=a')).toBeNull();

    // Invalid UTF-8 byte sequence (0xFF, 0xFE, 0xFD -> "__79")
    expect(decodeConfigFromHash('#flux=__79')).toBeNull();

    // Valid base64url encoding of non-JSON text ("hello world" -> "aGVsbG8gd29ybGQ")
    expect(decodeConfigFromHash('#flux=aGVsbG8gd29ybGQ')).toBeNull();

    // Valid base64url encoding of JSON failing SimulationConfig validation ("{}" -> "e30")
    expect(decodeConfigFromHash('#flux=e30')).toBeNull();

    // Non-string runtime value
    expect(decodeConfigFromHash(null as unknown as string)).toBeNull();
  });
});
