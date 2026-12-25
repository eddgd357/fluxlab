import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PROJECT_ROOT = path.resolve(__dirname, '..');
const CLI_ENTRY = path.join(PROJECT_ROOT, 'dist-cli', 'cli', 'index.js');

interface CliRunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): CliRunResult {
  const res = spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    timeout: 30_000,
  });

  if (res.error) {
    throw res.error;
  }

  return {
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

let tempDir = '';
let exportedFluidPath = '';
let exportedReactionPath = '';
let exportedWavePath = '';
let exportedParticlePath = '';
let invalidConfigPath = '';
let corruptJsonPath = '';

beforeAll(() => {
  expect(fs.existsSync(CLI_ENTRY)).toBe(true);
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxlab-cli-test-'));

  exportedFluidPath = path.join(tempDir, 'fluid.fluxlab.json');
  exportedReactionPath = path.join(tempDir, 'reaction.fluxlab.json');
  exportedWavePath = path.join(tempDir, 'waves.fluxlab.json');
  exportedParticlePath = path.join(tempDir, 'particles.fluxlab.json');
  invalidConfigPath = path.join(tempDir, 'invalid.fluxlab.json');
  corruptJsonPath = path.join(tempDir, 'corrupt.fluxlab.json');

  // Export one preset per simulation mode into tempDir for downstream commands
  const exports: Array<[string, string]> = [
    ['neon-vortex-smoke', exportedFluidPath],
    ['coral-mitosis', exportedReactionPath],
    ['caustic-rain-pond', exportedWavePath],
    ['cyber-boids-swarm', exportedParticlePath],
  ];

  for (const [presetId, outPath] of exports) {
    const res = runCli(['presets', '--export', presetId, '--out', outPath]);
    expect(res.status).toBe(0);
    expect(fs.existsSync(outPath)).toBe(true);
  }

  // Create an invalid config (CFL waveSpeed violation + bad mode)
  const validObj = JSON.parse(fs.readFileSync(exportedFluidPath, 'utf8')) as Record<
    string,
    unknown
  >;
  const invalidObj = {
    ...validObj,
    mode: 'bogus-mode',
    waves: {
      ...(validObj.waves as Record<string, unknown>),
      waveSpeed: 0.9,
    },
  };
  fs.writeFileSync(invalidConfigPath, JSON.stringify(invalidObj, null, 2), 'utf8');

  // Create a syntactically corrupt JSON file
  fs.writeFileSync(corruptJsonPath, '{ "version": 1, "broken": ', 'utf8');
});

afterAll(() => {
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('FluxLab CLI (built dist-cli/cli/index.js)', () => {
  it('prints help text for help, --help, -h, and empty invocation with exit 0', () => {
    for (const args of [['help'], ['--help'], ['-h'], []]) {
      const res = runCli(args);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('FluxLab CLI');
      expect(res.stdout).toContain('presets');
      expect(res.stdout).toContain('validate');
      expect(res.stdout).toContain('inspect');
      expect(res.stdout).toContain('simulate');
      expect(res.stdout).toContain('benchmark');
    }
  });

  it('prints version string in text and JSON formats', () => {
    const textRes = runCli(['--version']);
    expect(textRes.status).toBe(0);
    expect(textRes.stdout.trim()).toBe('fluxlab v1.0.0');

    const jsonRes = runCli(['--version', '--json']);
    expect(jsonRes.status).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout) as { name: string; version: string };
    expect(parsed).toEqual({ name: 'fluxlab', version: '1.0.0' });
  });

  it('presets --json returns all 12 built-in presets', () => {
    const res = runCli(['presets', '--json']);
    expect(res.status).toBe(0);

    const payload = JSON.parse(res.stdout) as {
      count: number;
      mode: string;
      presets: Array<{ id: string; mode: string; palette: string; name: string }>;
    };
    expect(payload.count).toBe(12);
    expect(payload.mode).toBe('all');
    expect(payload.presets).toHaveLength(12);
    expect(payload.presets.some((p) => p.id === 'neon-vortex-smoke')).toBe(true);
  });

  it('presets --mode fluid --json returns exactly 3 fluid presets (and 3 for each other mode)', () => {
    for (const mode of ['fluid', 'reaction', 'waves', 'particles'] as const) {
      const res = runCli(['presets', '--mode', mode, '--json']);
      expect(res.status).toBe(0);

      const payload = JSON.parse(res.stdout) as {
        count: number;
        mode: string;
        presets: Array<{ id: string; mode: string }>;
      };
      expect(payload.count).toBe(3);
      expect(payload.mode).toBe(mode);
      expect(payload.presets).toHaveLength(3);
      for (const preset of payload.presets) {
        expect(preset.mode).toBe(mode);
      }
    }
  });

  it('presets --export writes valid config JSON to stdout or --out file', () => {
    const stdoutRes = runCli(['presets', '--export', 'solar-plasma-jets']);
    expect(stdoutRes.status).toBe(0);
    const stdoutCfg = JSON.parse(stdoutRes.stdout) as {
      version: number;
      id: string;
      mode: string;
    };
    expect(stdoutCfg.version).toBe(1);
    expect(stdoutCfg.id).toBe('solar-plasma-jets');
    expect(stdoutCfg.mode).toBe('fluid');

    const outPath = path.join(tempDir, 'nested', 'exported.fluxlab.json');
    const fileRes = runCli([
      'presets',
      '--export',
      'labyrinth-fingerprint',
      '--out',
      outPath,
      '--json',
    ]);
    expect(fileRes.status).toBe(0);
    const meta = JSON.parse(fileRes.stdout) as {
      exported: boolean;
      presetId: string;
      mode: string;
    };
    expect(meta.exported).toBe(true);
    expect(meta.presetId).toBe('labyrinth-fingerprint');
    expect(meta.mode).toBe('reaction');
    expect(fs.existsSync(outPath)).toBe(true);
  });

  it('validate exits 0 for a valid config in both text and JSON modes', () => {
    const textRes = runCli(['validate', exportedFluidPath]);
    expect(textRes.status).toBe(0);
    expect(textRes.stdout).toContain('[VALID]');

    const jsonRes = runCli(['validate', exportedFluidPath, '--json']);
    expect(jsonRes.status).toBe(0);
    const payload = JSON.parse(jsonRes.stdout) as {
      valid: boolean;
      errors: number;
      warnings: number;
      diagnostics: unknown[];
    };
    expect(payload.valid).toBe(true);
    expect(payload.errors).toBe(0);
    expect(payload.warnings).toBe(0);
    expect(payload.diagnostics).toEqual([]);
  });

  it('validate exits 1 for schema-invalid, corrupt JSON, and missing files', () => {
    const invalidRes = runCli(['validate', invalidConfigPath, '--json']);
    expect(invalidRes.status).toBe(1);
    const invalidPayload = JSON.parse(invalidRes.stdout) as {
      valid: boolean;
      errors: number;
      diagnostics: Array<{ severity: string; path?: string }>;
    };
    expect(invalidPayload.valid).toBe(false);
    expect(invalidPayload.errors).toBeGreaterThanOrEqual(2);

    const corruptRes = runCli(['validate', corruptJsonPath, '--json']);
    expect(corruptRes.status).toBe(1);
    const corruptPayload = JSON.parse(corruptRes.stdout) as {
      valid: boolean;
      errors: number;
      diagnostics: Array<{ message: string }>;
    };
    expect(corruptPayload.valid).toBe(false);
    expect(corruptPayload.errors).toBe(1);
    expect(corruptPayload.diagnostics[0].message).toMatch(/Malformed JSON/i);

    const missingPath = path.join(tempDir, 'does-not-exist.fluxlab.json');
    const missingRes = runCli(['validate', missingPath, '--json']);
    expect(missingRes.status).toBe(1);
    const missingPayload = JSON.parse(missingRes.stdout) as {
      valid: boolean;
      diagnostics: Array<{ message: string }>;
    };
    expect(missingPayload.valid).toBe(false);
    expect(missingPayload.diagnostics[0].message).toMatch(/File not found/i);
  });

  it('inspect --json outputs metadata, active parameters, attractors, and diagnostics', () => {
    const res = runCli(['inspect', exportedParticlePath, '--json']);
    expect(res.status).toBe(0);

    const payload = JSON.parse(res.stdout) as {
      valid: boolean;
      version: number;
      id: string;
      mode: string;
      palette: { id: string; name: string };
      timeScale: number;
      activeParameters: Record<string, unknown>;
      attractors: Array<{ id: string; x: number; y: number; strength: number }>;
      warnings: number;
    };

    expect(payload.valid).toBe(true);
    expect(payload.version).toBe(1);
    expect(payload.id).toBe('cyber-boids-swarm');
    expect(payload.mode).toBe('particles');
    expect(payload.palette.id).toBe('cyber');
    expect(payload.timeScale).toBe(1);
    expect(payload.activeParameters.behavior).toBe('boids');
    expect(payload.attractors.length).toBe(2);
    expect(payload.warnings).toBe(0);
  });

  it('simulate --steps 8 --json succeeds with finite deterministic metrics across all 4 modes', () => {
    const cases: Array<{ mode: string; file: string; keys: string[] }> = [
      {
        mode: 'fluid',
        file: exportedFluidPath,
        keys: ['kineticEnergy', 'maxSpeed', 'meanDye', 'meanDivergence'],
      },
      {
        mode: 'reaction',
        file: exportedReactionPath,
        keys: ['meanU', 'meanV', 'patternVariance'],
      },
      {
        mode: 'waves',
        file: exportedWavePath,
        keys: ['waveEnergy', 'maxAmplitude'],
      },
      {
        mode: 'particles',
        file: exportedParticlePath,
        keys: ['count', 'meanSpeed', 'spread'],
      },
    ];

    for (const c of cases) {
      const res1 = runCli(['simulate', c.file, '--steps', '8', '--json']);
      const res2 = runCli(['simulate', c.file, '--steps', '8', '--json']);

      expect(res1.status).toBe(0);
      expect(res2.status).toBe(0);

      const p1 = JSON.parse(res1.stdout) as {
        mode: string;
        steps: number;
        durationMs: number;
        stepsPerSec: number;
        metrics: Record<string, number>;
      };
      const p2 = JSON.parse(res2.stdout) as {
        metrics: Record<string, number>;
      };

      expect(p1.mode).toBe(c.mode);
      expect(p1.steps).toBe(8);
      expect(Number.isFinite(p1.durationMs)).toBe(true);
      expect(Number.isFinite(p1.stepsPerSec)).toBe(true);

      for (const k of c.keys) {
        expect(Number.isFinite(p1.metrics[k])).toBe(true);
      }
      expect(p2.metrics).toStrictEqual(p1.metrics);
    }
  });

  it('benchmark --steps 4 --runs 2 --json reports valid timing stats and physics metrics', () => {
    const res = runCli([
      'benchmark',
      exportedWavePath,
      '--steps',
      '4',
      '--runs',
      '2',
      '--json',
    ]);
    expect(res.status).toBe(0);

    const payload = JSON.parse(res.stdout) as {
      mode: string;
      steps: number;
      runs: number;
      minMs: number;
      medianMs: number;
      meanMs: number;
      maxMs: number;
      msPerStep: number;
      stepsPerSec: number;
      totalDurationMs: number;
      metrics: Record<string, number>;
    };

    expect(payload.mode).toBe('waves');
    expect(payload.steps).toBe(4);
    expect(payload.runs).toBe(2);
    expect(payload.minMs).toBeGreaterThanOrEqual(0);
    expect(payload.medianMs).toBeGreaterThanOrEqual(payload.minMs);
    expect(payload.maxMs).toBeGreaterThanOrEqual(payload.medianMs);
    expect(payload.meanMs).toBeGreaterThanOrEqual(0);
    expect(payload.msPerStep).toBeGreaterThanOrEqual(0);
    expect(payload.stepsPerSec).toBeGreaterThanOrEqual(0);
    expect(payload.totalDurationMs).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(payload.metrics.waveEnergy)).toBe(true);
    expect(Number.isFinite(payload.metrics.maxAmplitude)).toBe(true);
  });

  it('produces readable text output for presets, inspect, simulate, and benchmark', () => {
    const presetsText = runCli(['presets']);
    expect(presetsText.status).toBe(0);
    expect(presetsText.stdout).toContain('FluxLab Presets (12)');
    expect(presetsText.stdout).toContain('neon-vortex-smoke');

    const inspectText = runCli(['inspect', exportedParticlePath]);
    expect(inspectText.status).toBe(0);
    expect(inspectText.stdout).toContain('FluxLab Configuration Inspection');
    expect(inspectText.stdout).toContain('Validation  : PASS');

    const simText = runCli(['simulate', exportedFluidPath, '--steps', '4']);
    expect(simText.status).toBe(0);
    expect(simText.stdout).toContain('FluxLab Headless Simulation');
    expect(simText.stdout).toContain('Kinetic Energy');

    const benchText = runCli(['benchmark', exportedWavePath, '--steps', '4', '--runs', '2']);
    expect(benchText.status).toBe(0);
    expect(benchText.stdout).toContain('FluxLab Headless Physics Benchmark');
    expect(benchText.stdout).toContain('Mean Runtime');
  });

  it('accepts UTF-8 BOM-prefixed config files and rejects invalid configs on inspect/simulate/benchmark', () => {
    const bomPath = path.join(tempDir, 'bom.fluxlab.json');
    const raw = fs.readFileSync(exportedFluidPath, 'utf8');
    fs.writeFileSync(bomPath, `\uFEFF${raw}`, 'utf8');

    const bomRes = runCli(['validate', bomPath, '--json']);
    expect(bomRes.status).toBe(0);
    expect((JSON.parse(bomRes.stdout) as { valid: boolean }).valid).toBe(true);

    for (const cmd of ['inspect', 'simulate', 'benchmark'] as const) {
      const res = runCli([cmd, invalidConfigPath, '--json']);
      expect(res.status).toBe(1);
      const payload = JSON.parse(res.stdout) as { ok: boolean; error: string };
      expect(payload.ok).toBe(false);
      expect(payload.error.length).toBeGreaterThan(0);
    }
  });

  it('exits non-zero (code 1 per CLI contract) on unknown commands and invalid flags/arguments', () => {
    const invalidCases: Array<{ args: string[]; pattern: RegExp }> = [
      { args: ['unknown-cmd'], pattern: /Unknown command/i },
      { args: ['presets', '--mode', 'invalid-mode'], pattern: /Unknown simulation mode/i },
      { args: ['presets', '--export', 'no-such-preset'], pattern: /not found/i },
      { args: ['validate'], pattern: /Missing required file/i },
      { args: ['inspect'], pattern: /Missing required file/i },
      { args: ['simulate'], pattern: /Missing required file/i },
      { args: ['benchmark'], pattern: /Missing required file/i },
      { args: ['simulate', exportedFluidPath, '--steps', '0'], pattern: /must be between/i },
      { args: ['simulate', exportedFluidPath, '--steps', 'abc'], pattern: /Invalid value/i },
      { args: ['benchmark', exportedFluidPath, '--runs', '99'], pattern: /must be between/i },
    ];

    for (const testCase of invalidCases) {
      const textRes = runCli(testCase.args);
      expect(textRes.status).toBe(1);
      expect(textRes.stderr).toMatch(testCase.pattern);

      const jsonRes = runCli([...testCase.args, '--json']);
      expect(jsonRes.status).toBe(1);
      const parsed = JSON.parse(jsonRes.stdout) as { ok: boolean; error: string };
      expect(parsed.ok).toBe(false);
      expect(parsed.error).toMatch(testCase.pattern);
    }
  });
});
