import { create } from 'zustand';
import type {
  BrushTool,
  FluidParams,
  PaletteDefinition,
  PaletteId,
  ParticleParams,
  ReactionParams,
  SimulationConfig,
  SimulationMode,
  TelemetryStats,
  WaveParams,
} from '@/core/types';
import { DEFAULT_PRESET_ID, getPresetById, PRESETS } from '@/core/presets';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/history';
import { decodeConfigFromHash, encodeConfigToHash } from '@/core/serialization';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  variant: ToastVariant;
}

export interface ModeMeta {
  id: SimulationMode;
  label: string;
  shortLabel: string;
  engineLabel: string;
  hex: string;
  ringClass: string;
  textClass: string;
  bgActiveClass: string;
  dotClass: string;
  badgeClass: string;
}

export const MODE_META: Record<SimulationMode, ModeMeta> = {
  fluid: {
    id: 'fluid',
    label: 'Fluid',
    shortLabel: 'Fluid',
    engineLabel: 'Navier-Stokes 2D',
    hex: '#22d3ee',
    ringClass: 'ring-cyan-400/40',
    textClass: 'text-cyan-300',
    bgActiveClass: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40 shadow-[0_0_16px_rgba(34,211,238,0.18)]',
    dotClass: 'bg-cyan-400',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
  },
  reaction: {
    id: 'reaction',
    label: 'Reaction',
    shortLabel: 'Reaction',
    engineLabel: 'Gray-Scott RD',
    hex: '#a78bfa',
    ringClass: 'ring-violet-400/40',
    textClass: 'text-violet-300',
    bgActiveClass: 'bg-violet-500/15 text-violet-200 border-violet-400/40 shadow-[0_0_16px_rgba(167,139,250,0.18)]',
    dotClass: 'bg-violet-400',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  },
  waves: {
    id: 'waves',
    label: 'Waves',
    shortLabel: 'Waves',
    engineLabel: 'Shallow-Water',
    hex: '#fbbf24',
    ringClass: 'ring-amber-400/40',
    textClass: 'text-amber-300',
    bgActiveClass: 'bg-amber-500/15 text-amber-200 border-amber-400/40 shadow-[0_0_16px_rgba(251,191,36,0.18)]',
    dotClass: 'bg-amber-400',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  },
  particles: {
    id: 'particles',
    label: 'Particles',
    shortLabel: 'Particles',
    engineLabel: 'GPGPU Swarm',
    hex: '#34d399',
    ringClass: 'ring-emerald-400/40',
    textClass: 'text-emerald-300',
    bgActiveClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40 shadow-[0_0_16px_rgba(52,211,153,0.18)]',
    dotClass: 'bg-emerald-400',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  },
};

export const MODE_ORDER: SimulationMode[] = ['fluid', 'reaction', 'waves', 'particles'];

export function paletteToCssGradient(palette: PaletteDefinition): string {
  const maxChannel = palette.stops.reduce((acc, s) => {
    return Math.max(acc, s.color[0], s.color[1], s.color[2]);
  }, 0);
  const scale = maxChannel <= 1.001 ? 255 : 1;

  const stops = palette.stops
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((stop) => {
      const r = Math.round(Math.min(255, Math.max(0, stop.color[0] * scale)));
      const g = Math.round(Math.min(255, Math.max(0, stop.color[1] * scale)));
      const b = Math.round(Math.min(255, Math.max(0, stop.color[2] * scale)));
      const pct = Math.round(stop.position * 100);
      return `rgb(${r}, ${g}, ${b}) ${pct}%`;
    });

  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

function cloneConfig(config: SimulationConfig): SimulationConfig {
  return {
    ...config,
    fluid: { ...config.fluid },
    reaction: { ...config.reaction },
    waves: { ...config.waves },
    particles: { ...config.particles },
    attractors: config.attractors.map((a) => ({ ...a })),
  };
}

function resolveInitialConfig(): { config: SimulationConfig; activePresetId: string | null } {
  if (typeof window !== 'undefined' && window.location.hash.length > 1) {
    try {
      const decoded = decodeConfigFromHash(window.location.hash);
      if (decoded) {
        const matched = PRESETS.find((preset) => preset.id === decoded.id);
        return {
          config: cloneConfig(decoded),
          activePresetId: matched ? matched.id : null,
        };
      }
    } catch {
      // Ignore malformed hash and boot default preset
    }
  }

  const defaultPreset = getPresetById(DEFAULT_PRESET_ID) ?? PRESETS[0];
  return {
    config: cloneConfig(defaultPreset.config),
    activePresetId: defaultPreset.id,
  };
}

let toastCounter = 0;

export interface FluxStoreState {
  config: SimulationConfig;
  history: HistoryState<SimulationConfig>;
  activePresetId: string | null;
  brushTool: BrushTool;
  isPlaying: boolean;
  telemetry: TelemetryStats;
  engineError: string | null;
  presetsOpen: boolean;
  exportOpen: boolean;
  shortcutsOpen: boolean;
  toasts: ToastMessage[];

  loadPreset: (presetId: string) => void;
  importConfig: (config: SimulationConfig) => void;
  setMode: (mode: SimulationMode) => void;
  setPalette: (palette: PaletteId) => void;
  setTimeScale: (timeScale: number) => void;
  updateFluid: (patch: Partial<FluidParams>) => void;
  updateReaction: (patch: Partial<ReactionParams>) => void;
  updateWaves: (patch: Partial<WaveParams>) => void;
  updateParticles: (patch: Partial<ParticleParams>) => void;
  setBrushTool: (tool: BrushTool) => void;
  setPlaying: (playing: boolean) => void;
  undo: () => void;
  redo: () => void;
  shareLink: () => Promise<void>;
  setTelemetry: (telemetry: TelemetryStats) => void;
  setEngineError: (error: string | null) => void;
  setPresetsOpen: (open: boolean) => void;
  setExportOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  addToast: (message: string, variant?: ToastVariant) => void;
  removeToast: (id: string) => void;
}

const initial = resolveInitialConfig();

export const useFluxStore = create<FluxStoreState>((set, get) => ({
  config: initial.config,
  history: createHistory(initial.config),
  activePresetId: initial.activePresetId,
  brushTool: 'splat',
  isPlaying: true,
  telemetry: {
    fps: 0,
    frameMs: 0,
    width: 0,
    height: 0,
    activeMode: initial.config.mode,
    gridOrCount: '—',
  },
  engineError: null,
  presetsOpen: false,
  exportOpen: false,
  shortcutsOpen: false,
  toasts: [],

  loadPreset: (presetId) => {
    const preset = getPresetById(presetId);
    if (!preset) return;
    const nextConfig = cloneConfig(preset.config);
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
      activePresetId: preset.id,
      engineError: null,
    }));
    get().addToast(`Loaded preset "${preset.name}"`, 'info');
  },

  importConfig: (importedConfig) => {
    const nextConfig = cloneConfig(importedConfig);
    const matched = PRESETS.find((p) => p.id === nextConfig.id);
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
      activePresetId: matched ? matched.id : null,
      engineError: null,
    }));
    get().addToast(`Imported "${nextConfig.name}"`, 'success');
  },

  setMode: (mode) => {
    const current = get().config;
    if (current.mode === mode) return;
    const defaultIds: Record<SimulationMode, string> = {
      fluid: 'neon-vortex-smoke',
      reaction: 'labyrinth-fingerprint',
      waves: 'caustic-rain-pond',
      particles: 'curl-nebula-flow',
    };
    const preset = getPresetById(defaultIds[mode]) ?? PRESETS.find((p) => p.mode === mode);
    if (preset) {
      const nextConfig = cloneConfig(preset.config);
      set((state) => ({
        config: nextConfig,
        history: pushHistory(state.history, nextConfig),
        activePresetId: preset.id,
        engineError: null,
      }));
      return;
    }
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      mode,
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
      activePresetId: null,
    }));
  },

  setPalette: (palette) => {
    const current = get().config;
    if (current.palette === palette) return;
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      palette,
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
    }));
  },

  setTimeScale: (timeScale) => {
    const clamped = Math.min(2.0, Math.max(0.2, Number(timeScale.toFixed(2))));
    const current = get().config;
    if (current.timeScale === clamped) return;
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      timeScale: clamped,
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
    }));
  },

  updateFluid: (patch) => {
    const current = get().config;
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      fluid: { ...current.fluid, ...patch },
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
    }));
  },

  updateReaction: (patch) => {
    const current = get().config;
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      reaction: { ...current.reaction, ...patch },
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
    }));
  },

  updateWaves: (patch) => {
    const current = get().config;
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      waves: { ...current.waves, ...patch },
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
    }));
  },

  updateParticles: (patch) => {
    const current = get().config;
    const nextConfig: SimulationConfig = {
      ...cloneConfig(current),
      particles: { ...current.particles, ...patch },
    };
    set((state) => ({
      config: nextConfig,
      history: pushHistory(state.history, nextConfig),
    }));
  },

  setBrushTool: (brushTool) => set({ brushTool }),

  setPlaying: (isPlaying) => set({ isPlaying }),

  undo: () => {
    const state = get();
    if (!canUndo(state.history)) return;
    const nextHistory = undoHistory(state.history);
    const nextConfig = cloneConfig(nextHistory.present);
    const matched = PRESETS.find((p) => p.id === nextConfig.id);
    set({
      history: nextHistory,
      config: nextConfig,
      activePresetId: matched ? matched.id : null,
    });
  },

  redo: () => {
    const state = get();
    if (!canRedo(state.history)) return;
    const nextHistory = redoHistory(state.history);
    const nextConfig = cloneConfig(nextHistory.present);
    const matched = PRESETS.find((p) => p.id === nextConfig.id);
    set({
      history: nextHistory,
      config: nextConfig,
      activePresetId: matched ? matched.id : null,
    });
  },

  shareLink: async () => {
    const { config, addToast } = get();
    try {
      const encoded = encodeConfigToHash(config);
      const hash = encoded.startsWith('#') ? encoded : `#${encoded}`;
      if (typeof window !== 'undefined') {
        const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
        window.history.replaceState(null, '', hash);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          addToast('Shareable simulation link copied to clipboard', 'success');
        } else {
          addToast('URL hash updated — copy address bar to share', 'info');
        }
      }
    } catch {
      addToast('Could not encode share link', 'error');
    }
  },

  setTelemetry: (telemetry) => set({ telemetry }),
  setEngineError: (engineError) => set({ engineError }),
  setPresetsOpen: (presetsOpen) => set({ presetsOpen }),
  setExportOpen: (exportOpen) => set({ exportOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),

  addToast: (message, variant = 'info') => {
    const id = `toast-${++toastCounter}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id, message, variant }],
    }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().removeToast(id);
      }, 3200);
    }
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));
