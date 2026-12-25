#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import type {
  CpuSimSummary,
  FluxPreset,
  SimulationConfig,
  SimulationMode,
  ValidationDiagnostic,
} from '../src/core/types';
import { PALETTES } from '../src/core/palettes';
import { runHeadlessSimulation } from '../src/core/particleSystem';
import { PRESETS, getPresetById, getPresetsByMode } from '../src/core/presets';
import { serializeConfig } from '../src/core/serialization';
import { validateConfig } from '../src/core/validator';

const CLI_VERSION = '1.0.0';
const VALID_MODES: readonly SimulationMode[] = [
  'fluid',
  'reaction',
  'waves',
  'particles',
];

const METRIC_LABELS: Record<string, string> = {
  kineticEnergy: 'Kinetic Energy',
  maxSpeed: 'Max Speed',
  meanDye: 'Mean Dye',
  meanDivergence: 'Mean Divergence',
  meanU: 'Mean Chemical U',
  meanV: 'Mean Chemical V',
  patternVariance: 'Pattern Variance',
  waveEnergy: 'Wave Energy',
  maxAmplitude: 'Max Amplitude',
  count: 'Particle Count',
  meanSpeed: 'Mean Speed',
  spread: 'Particle Spread',
};

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string | boolean>;
}

interface LoadedConfigResult {
  filePath: string;
  rawConfig: unknown;
  config: SimulationConfig | null;
  diagnostics: ValidationDiagnostic[];
  parseError?: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | boolean>();

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (token.startsWith('--')) {
      const eqIndex = token.indexOf('=');
      if (eqIndex !== -1) {
        const key = token.slice(2, eqIndex);
        const value = token.slice(eqIndex + 1);
        flags.set(key, value);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        const isBooleanFlag =
          key === 'json' || key === 'help' || key === 'version';
        if (!isBooleanFlag && next !== undefined && !next.startsWith('-')) {
          flags.set(key, next);
          i++;
        } else {
          flags.set(key, true);
        }
      }
      continue;
    }

    if (token === '-h') {
      flags.set('help', true);
      continue;
    }

    if (token === '-v') {
      flags.set('version', true);
      continue;
    }

    positionals.push(token);
  }

  return { positionals, flags };
}

function getStringFlag(
  flags: Map<string, string | boolean>,
  name: string
): string | undefined {
  const value = flags.get(name);
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function hasFlag(
  flags: Map<string, string | boolean>,
  name: string
): boolean {
  return flags.has(name);
}

function parsePositiveIntFlag(
  flags: Map<string, string | boolean>,
  name: string,
  defaultValue: number,
  min: number,
  max: number
): { value: number; error?: string } {
  if (!flags.has(name)) {
    return { value: defaultValue };
  }
  const raw = flags.get(name);
  if (typeof raw !== 'string') {
    return { value: defaultValue, error: `Option --${name} requires an integer value.` };
  }
  if (!/^\d+$/.test(raw.trim())) {
    return {
      value: defaultValue,
      error: `Invalid value "${raw}" for --${name}; expected an integer between ${min} and ${max}.`,
    };
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return {
      value: defaultValue,
      error: `Option --${name} (${parsed}) must be between ${min} and ${max}.`,
    };
  }
  return { value: parsed };
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  if (Number.isInteger(value) && Math.abs(value) >= 100) {
    return value.toLocaleString('en-US');
  }
  if (value === 0) {
    return '0';
  }
  const abs = Math.abs(value);
  if (abs < 0.0001) {
    return value.toExponential(4);
  }
  if (abs < 1) {
    return value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  }
  return value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function padRight(text: string, width: number): string {
  if (text.length >= width) {
    return text;
  }
  return text + ' '.repeat(width - text.length);
}

function printJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function emitError(message: string, asJson: boolean, extra?: Record<string, unknown>): never {
  if (asJson) {
    printJson({
      ok: false,
      error: message,
      ...(extra ?? {}),
    });
  } else {
    process.stderr.write(`Error: ${message}\n`);
  }
  process.exit(1);
}

function printHelp(): void {
  const helpText = [
    `FluxLab CLI v${CLI_VERSION}`,
    'Standalone zero-dependency physics preset manager, validator, and headless runner.',
    '',
    'USAGE:',
    '  fluxlab <command> [options]',
    '',
    'COMMANDS:',
    '  help                                          Show this help message',
    '  presets [options]                             List or export built-in simulation presets',
    '  validate <file.fluxlab.json> [--json]         Validate config schema and CFL stability bounds',
    '  inspect <file.fluxlab.json> [--json]          Inspect parameters, attractors, and diagnostics',
    '  simulate <file.fluxlab.json> [options]        Run deterministic headless CPU physics simulation',
    '  benchmark <file.fluxlab.json> [options]       Benchmark headless solver throughput across runs',
    '',
    'OPTIONS:',
    '  --mode <fluid|reaction|waves|particles>       Filter presets by physics simulation mode',
    '  --export <preset-id>                          Export a built-in preset as .fluxlab.json',
    '  --out <file>                                  Write exported preset JSON to a file path',
    '  --steps <n>                                   Number of simulation steps (default: 30)',
    '  --runs <n>                                    Benchmark iterations (default: 3)',
    '  --json                                        Emit machine-readable JSON output',
    '  -h, --help                                    Display help text',
    '  -v, --version                                 Display CLI version',
    '',
    'EXAMPLES:',
    '  fluxlab presets',
    '  fluxlab presets --mode fluid --json',
    '  fluxlab presets --export neon-vortex-smoke --out smoke.fluxlab.json',
    '  fluxlab validate smoke.fluxlab.json',
    '  fluxlab inspect smoke.fluxlab.json --json',
    '  fluxlab simulate smoke.fluxlab.json --steps 40',
    '  fluxlab benchmark smoke.fluxlab.json --steps 50 --runs 5 --json',
    '',
    'EXIT CODES:',
    '  0  Command succeeded (or configuration passed validation without errors)',
    '  1  Invalid arguments, I/O error, malformed JSON, or validation error',
    '',
  ].join('\n');

  process.stdout.write(helpText);
}

function loadConfigFile(fileArg: string): LoadedConfigResult {
  const resolved = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(resolved)) {
    return {
      filePath: resolved,
      rawConfig: null,
      config: null,
      diagnostics: [
        {
          severity: 'error',
          message: `File not found: ${fileArg}`,
        },
      ],
      parseError: `File not found: ${fileArg}`,
    };
  }

  let rawText: string;
  try {
    rawText = fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      filePath: resolved,
      rawConfig: null,
      config: null,
      diagnostics: [
        {
          severity: 'error',
          message: `Unable to read file "${fileArg}": ${detail}`,
        },
      ],
      parseError: `Unable to read file "${fileArg}": ${detail}`,
    };
  }

  let parsed: unknown;
  try {
    const normalizedText =
      rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
    parsed = JSON.parse(normalizedText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      filePath: resolved,
      rawConfig: null,
      config: null,
      diagnostics: [
        {
          severity: 'error',
          message: `Malformed JSON: ${detail}`,
        },
      ],
      parseError: `Malformed JSON: ${detail}`,
    };
  }

  const candidate = parsed as SimulationConfig;
  const diagnostics = validateConfig(candidate);
  const hasErrors = diagnostics.some((d) => d.severity === 'error');

  return {
    filePath: resolved,
    rawConfig: parsed,
    config: hasErrors ? null : candidate,
    diagnostics,
  };
}

function handlePresets(flags: Map<string, string | boolean>, asJson: boolean): void {
  const modeArg = getStringFlag(flags, 'mode');
  const exportId = getStringFlag(flags, 'export');
  const outFile = getStringFlag(flags, 'out');

  if (flags.has('mode') && !modeArg) {
    emitError(
      `Option --mode requires one of: ${VALID_MODES.join(', ')}.`,
      asJson
    );
  }

  let modeFilter: SimulationMode | undefined;
  if (modeArg !== undefined) {
    if (!VALID_MODES.includes(modeArg as SimulationMode)) {
      emitError(
        `Unknown simulation mode "${modeArg}". Expected one of: ${VALID_MODES.join(', ')}.`,
        asJson
      );
    }
    modeFilter = modeArg as SimulationMode;
  }

  if (flags.has('export') && !exportId) {
    emitError('Option --export requires a preset ID.', asJson);
  }

  if (flags.has('out') && !outFile) {
    emitError('Option --out requires a destination file path.', asJson);
  }

  if (exportId !== undefined) {
    const preset = getPresetById(exportId);
    if (!preset) {
      const available = PRESETS.map((p) => p.id).join(', ');
      emitError(
        `Preset "${exportId}" not found. Available presets: ${available}`,
        asJson
      );
    }

    const serialized = `${serializeConfig(preset.config, true)}\n`;

    if (outFile !== undefined) {
      const resolvedOut = path.resolve(process.cwd(), outFile);
      try {
        fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
        fs.writeFileSync(resolvedOut, serialized, 'utf8');
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        emitError(`Failed to write "${outFile}": ${detail}`, asJson);
      }

      if (asJson) {
        printJson({
          exported: true,
          presetId: preset.id,
          name: preset.name,
          mode: preset.mode,
          palette: preset.config.palette,
          outputPath: outFile,
        });
      } else {
        process.stdout.write(
          `Exported preset "${preset.id}" (${preset.mode}) -> ${outFile}\n`
        );
      }
      return;
    }

    // No --out supplied: write serialized config JSON directly to stdout
    process.stdout.write(serialized);
    return;
  }

  const list: FluxPreset[] =
    modeFilter !== undefined ? getPresetsByMode(modeFilter) : PRESETS;

  if (asJson) {
    printJson({
      count: list.length,
      mode: modeFilter ?? 'all',
      presets: list.map((preset) => ({
        id: preset.id,
        name: preset.name,
        mode: preset.mode,
        category: preset.category,
        palette: preset.config.palette,
        description: preset.description,
      })),
    });
    return;
  }

  const headerTitle = modeFilter
    ? `FluxLab Presets — ${modeFilter} (${list.length})`
    : `FluxLab Presets (${list.length})`;

  const idWidth = Math.max(24, ...list.map((p) => p.id.length + 2));
  const modeWidth = 12;
  const paletteWidth = 13;

  const lines: string[] = [
    headerTitle,
    '='.repeat(headerTitle.length),
    `${padRight('ID', idWidth)}${padRight('MODE', modeWidth)}${padRight('PALETTE', paletteWidth)}NAME`,
    '-'.repeat(idWidth + modeWidth + paletteWidth + 26),
  ];

  for (const preset of list) {
    lines.push(
      `${padRight(preset.id, idWidth)}${padRight(preset.mode, modeWidth)}${padRight(preset.config.palette, paletteWidth)}${preset.name}`
    );
  }

  lines.push('');
  lines.push(
    'Tip: Export any preset with `fluxlab presets --export <id> --out <file.fluxlab.json>`.'
  );
  process.stdout.write(`${lines.join('\n')}\n`);
}

function handleValidate(fileArg: string | undefined, asJson: boolean): void {
  if (!fileArg) {
    emitError('Missing required file argument: fluxlab validate <file.fluxlab.json>', asJson);
  }

  const loaded = loadConfigFile(fileArg);
  const errors = loaded.diagnostics.filter((d) => d.severity === 'error');
  const warnings = loaded.diagnostics.filter((d) => d.severity === 'warning');
  const valid = errors.length === 0;

  if (asJson) {
    printJson({
      valid,
      file: fileArg,
      errors: errors.length,
      warnings: warnings.length,
      diagnostics: loaded.diagnostics,
    });
    process.exit(valid ? 0 : 1);
  }

  const statusLabel = valid ? 'VALID' : 'INVALID';
  process.stdout.write(
    `[${statusLabel}] ${fileArg} (${errors.length} error${errors.length === 1 ? '' : 's'}, ${warnings.length} warning${warnings.length === 1 ? '' : 's'})\n`
  );

  for (const diag of loaded.diagnostics) {
    const tag = diag.severity === 'error' ? 'ERROR' : 'WARN ';
    const loc = diag.path ? ` (${diag.path})` : '';
    process.stdout.write(`  [${tag}]${loc} ${diag.message}\n`);
  }

  process.exit(valid ? 0 : 1);
}

function getActiveParameters(config: SimulationConfig): Record<string, number | string | boolean> {
  switch (config.mode) {
    case 'fluid':
      return { ...config.fluid };
    case 'reaction':
      return { ...config.reaction };
    case 'waves':
      return { ...config.waves };
    case 'particles':
      return { ...config.particles };
  }
}

function handleInspect(fileArg: string | undefined, asJson: boolean): void {
  if (!fileArg) {
    emitError('Missing required file argument: fluxlab inspect <file.fluxlab.json>', asJson);
  }

  const loaded = loadConfigFile(fileArg);
  const errors = loaded.diagnostics.filter((d) => d.severity === 'error');
  const warnings = loaded.diagnostics.filter((d) => d.severity === 'warning');

  if (!loaded.config) {
    const summary = errors
      .map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))
      .join('; ');
    emitError(
      loaded.parseError ?? `Configuration failed validation: ${summary}`,
      asJson,
      {
        file: fileArg,
        valid: false,
        diagnostics: loaded.diagnostics,
      }
    );
  }

  const config = loaded.config;
  const paletteDef = PALETTES[config.palette];
  const activeParameters = getActiveParameters(config);

  if (asJson) {
    printJson({
      file: fileArg,
      valid: true,
      version: config.version,
      id: config.id,
      name: config.name,
      description: config.description ?? null,
      mode: config.mode,
      palette: {
        id: config.palette,
        name: paletteDef ? paletteDef.name : config.palette,
      },
      timeScale: config.timeScale,
      activeParameters,
      attractors: config.attractors,
      warnings: warnings.length,
      diagnostics: loaded.diagnostics,
    });
    return;
  }

  const lines: string[] = [
    `FluxLab Configuration Inspection`,
    `================================`,
    `File        : ${fileArg}`,
    `Name        : ${config.name}`,
    `ID          : ${config.id}`,
    `Schema      : v${config.version}`,
    `Mode        : ${config.mode}`,
    `Palette     : ${config.palette}${paletteDef ? ` (${paletteDef.name})` : ''}`,
    `Time Scale  : ${formatNumber(config.timeScale)}x`,
    `Attractors  : ${config.attractors.length}`,
  ];

  if (config.description) {
    lines.push(`Description : ${config.description}`);
  }

  lines.push('');
  lines.push(`Active ${config.mode.toUpperCase()} Parameters:`);
  for (const [key, val] of Object.entries(activeParameters)) {
    const formatted = typeof val === 'number' ? formatNumber(val) : String(val);
    lines.push(`  ${padRight(key, 22)} ${formatted}`);
  }

  if (config.attractors.length > 0) {
    lines.push('');
    lines.push('Attractors:');
    for (const att of config.attractors) {
      lines.push(
        `  - ${att.id}: (${formatNumber(att.x)}, ${formatNumber(att.y)}) strength=${formatNumber(att.strength)}`
      );
    }
  }

  lines.push('');
  lines.push(
    `Validation  : PASS (${warnings.length} warning${warnings.length === 1 ? '' : 's'})`
  );
  for (const warn of warnings) {
    const loc = warn.path ? ` (${warn.path})` : '';
    lines.push(`  [WARN]${loc} ${warn.message}`);
  }

  process.stdout.write(`${lines.join('\n')}\n`);
}

function handleSimulate(
  fileArg: string | undefined,
  flags: Map<string, string | boolean>,
  asJson: boolean
): void {
  if (!fileArg) {
    emitError('Missing required file argument: fluxlab simulate <file.fluxlab.json>', asJson);
  }

  const stepsParsed = parsePositiveIntFlag(flags, 'steps', 30, 1, 10000);
  if (stepsParsed.error) {
    emitError(stepsParsed.error, asJson);
  }

  const loaded = loadConfigFile(fileArg);
  if (!loaded.config) {
    const errors = loaded.diagnostics.filter((d) => d.severity === 'error');
    const summary = errors
      .map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))
      .join('; ');
    emitError(
      loaded.parseError ?? `Cannot simulate invalid config: ${summary}`,
      asJson,
      { file: fileArg, diagnostics: loaded.diagnostics }
    );
  }

  const config = loaded.config;
  const summary: CpuSimSummary = runHeadlessSimulation(config, stepsParsed.value);
  const stepsPerSec =
    summary.durationMs > 0 ? (summary.steps / summary.durationMs) * 1000 : 0;

  if (asJson) {
    printJson({
      file: fileArg,
      id: config.id,
      name: config.name,
      mode: summary.mode,
      steps: summary.steps,
      durationMs: Number(summary.durationMs.toFixed(3)),
      stepsPerSec: Number(stepsPerSec.toFixed(2)),
      metrics: summary.metrics,
    });
    return;
  }

  const lines: string[] = [
    `FluxLab Headless Simulation`,
    `===========================`,
    `Config      : ${config.name} (${config.id})`,
    `Mode        : ${summary.mode}`,
    `Steps       : ${summary.steps}`,
    `Runtime     : ${summary.durationMs.toFixed(2)} ms (${stepsPerSec.toFixed(1)} steps/s)`,
    '',
    'Physics Metrics:',
  ];

  for (const [key, value] of Object.entries(summary.metrics)) {
    const label = METRIC_LABELS[key] ?? key;
    lines.push(`  ${padRight(label, 20)} ${formatNumber(value)}`);
  }

  process.stdout.write(`${lines.join('\n')}\n`);
}

function handleBenchmark(
  fileArg: string | undefined,
  flags: Map<string, string | boolean>,
  asJson: boolean
): void {
  if (!fileArg) {
    emitError('Missing required file argument: fluxlab benchmark <file.fluxlab.json>', asJson);
  }

  const stepsParsed = parsePositiveIntFlag(flags, 'steps', 30, 1, 10000);
  if (stepsParsed.error) {
    emitError(stepsParsed.error, asJson);
  }

  const runsParsed = parsePositiveIntFlag(flags, 'runs', 3, 1, 20);
  if (runsParsed.error) {
    emitError(runsParsed.error, asJson);
  }

  const loaded = loadConfigFile(fileArg);
  if (!loaded.config) {
    const errors = loaded.diagnostics.filter((d) => d.severity === 'error');
    const summary = errors
      .map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))
      .join('; ');
    emitError(
      loaded.parseError ?? `Cannot benchmark invalid config: ${summary}`,
      asJson,
      { file: fileArg, diagnostics: loaded.diagnostics }
    );
  }

  const config = loaded.config;
  const runDurations: number[] = [];
  let lastSummary: CpuSimSummary | null = null;

  for (let i = 0; i < runsParsed.value; i++) {
    const result = runHeadlessSimulation(config, stepsParsed.value);
    runDurations.push(result.durationMs);
    lastSummary = result;
  }

  const sorted = [...runDurations].sort((a, b) => a - b);
  const totalDurationMs = runDurations.reduce((acc, v) => acc + v, 0);
  const meanMs = totalDurationMs / runDurations.length;
  const minMs = sorted[0] ?? 0;
  const maxMs = sorted[sorted.length - 1] ?? 0;
  const mid = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length % 2 === 0
      ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
      : (sorted[mid] ?? 0);
  const msPerStep = meanMs / stepsParsed.value;
  const stepsPerSec = meanMs > 0 ? (stepsParsed.value / meanMs) * 1000 : 0;

  if (asJson) {
    printJson({
      file: fileArg,
      id: config.id,
      name: config.name,
      mode: config.mode,
      steps: stepsParsed.value,
      runs: runsParsed.value,
      minMs: Number(minMs.toFixed(3)),
      medianMs: Number(medianMs.toFixed(3)),
      meanMs: Number(meanMs.toFixed(3)),
      maxMs: Number(maxMs.toFixed(3)),
      msPerStep: Number(msPerStep.toFixed(4)),
      stepsPerSec: Number(stepsPerSec.toFixed(2)),
      totalDurationMs: Number(totalDurationMs.toFixed(3)),
      metrics: lastSummary?.metrics ?? {},
    });
    return;
  }

  const lines: string[] = [
    `FluxLab Headless Physics Benchmark`,
    `==================================`,
    `Config      : ${config.name} (${config.id})`,
    `Mode        : ${config.mode}`,
    `Workload    : ${stepsParsed.value} steps x ${runsParsed.value} run${runsParsed.value === 1 ? '' : 's'}`,
    '',
    'Timing Summary:',
    `  ${padRight('Mean Runtime', 20)} ${meanMs.toFixed(2)} ms`,
    `  ${padRight('Median Runtime', 20)} ${medianMs.toFixed(2)} ms`,
    `  ${padRight('Min / Max', 20)} ${minMs.toFixed(2)} ms / ${maxMs.toFixed(2)} ms`,
    `  ${padRight('Avg Per Step', 20)} ${msPerStep.toFixed(3)} ms/step`,
    `  ${padRight('Throughput', 20)} ${stepsPerSec.toFixed(1)} steps/s`,
    `  ${padRight('Total Elapsed', 20)} ${totalDurationMs.toFixed(2)} ms`,
  ];

  if (lastSummary) {
    lines.push('');
    lines.push('Final Run Physics Metrics:');
    for (const [key, value] of Object.entries(lastSummary.metrics)) {
      const label = METRIC_LABELS[key] ?? key;
      lines.push(`  ${padRight(label, 20)} ${formatNumber(value)}`);
    }
  }

  process.stdout.write(`${lines.join('\n')}\n`);
}

function main(): void {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const asJson = hasFlag(flags, 'json');

  if (hasFlag(flags, 'version') && positionals.length === 0) {
    if (asJson) {
      printJson({ name: 'fluxlab', version: CLI_VERSION });
    } else {
      process.stdout.write(`fluxlab v${CLI_VERSION}\n`);
    }
    return;
  }

  const command = positionals[0];
  if (!command || command === 'help' || hasFlag(flags, 'help')) {
    printHelp();
    return;
  }

  switch (command) {
    case 'presets':
      handlePresets(flags, asJson);
      return;
    case 'validate':
      handleValidate(positionals[1], asJson);
      return;
    case 'inspect':
      handleInspect(positionals[1], asJson);
      return;
    case 'simulate':
      handleSimulate(positionals[1], flags, asJson);
      return;
    case 'benchmark':
      handleBenchmark(positionals[1], flags, asJson);
      return;
    default:
      emitError(
        `Unknown command "${command}". Run \`fluxlab --help\` to view available commands.`,
        asJson
      );
  }
}

main();
