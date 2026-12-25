import {
  Download,
  Droplets,
  Eraser,
  FlaskConical,
  HelpCircle,
  LayoutGrid,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Share2,
  Sparkles,
  Undo2,
  Waves,
  Zap,
} from 'lucide-react';
import type { SimulationMode } from '@/core/types';
import { canRedo, canUndo } from '@/core/history';
import { MODE_META, MODE_ORDER, useFluxStore } from '@/store/useFluxStore';

interface TopBarProps {
  onBurst: () => void;
  onReset: () => void;
  onClear: () => void;
}

const MODE_ICONS: Record<SimulationMode, typeof Droplets> = {
  fluid: Droplets,
  reaction: FlaskConical,
  waves: Waves,
  particles: Sparkles,
};

export function TopBar({ onBurst, onReset, onClear }: TopBarProps) {
  const mode = useFluxStore((s) => s.config.mode);
  const history = useFluxStore((s) => s.history);
  const isPlaying = useFluxStore((s) => s.isPlaying);
  const setMode = useFluxStore((s) => s.setMode);
  const setPlaying = useFluxStore((s) => s.setPlaying);
  const setPresetsOpen = useFluxStore((s) => s.setPresetsOpen);
  const setExportOpen = useFluxStore((s) => s.setExportOpen);
  const setShortcutsOpen = useFluxStore((s) => s.setShortcutsOpen);
  const undo = useFluxStore((s) => s.undo);
  const redo = useFluxStore((s) => s.redo);
  const shareLink = useFluxStore((s) => s.shareLink);

  const undoAvailable = canUndo(history);
  const redoAvailable = canRedo(history);

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0c1018]/92 px-3 backdrop-blur-xl shadow-[inset_0_-1px_0_rgba(255,255,255,0.03)] select-none z-30">
      {/* Left: Brand & Mode Switcher */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 shrink-0 pr-1">
          <div className="relative flex h-7 w-7 items-center justify-center rounded-lg bg-[#0a1220] border border-cyan-400/30 shadow-[0_0_18px_rgba(34,211,238,0.28)]">
            <svg
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="fluxWaveGrad" x1="2" y1="6" x2="26" y2="22" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#22d3ee" />
                  <stop offset="52%" stopColor="#818cf8" />
                  <stop offset="100%" stopColor="#34d399" />
                </linearGradient>
                <filter id="fluxGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="1.1" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <path
                d="M3 16.5C6.2 10.5 9.2 10.5 12.2 15.2C15.2 19.9 18.6 19.4 25 10.8"
                stroke="url(#fluxWaveGrad)"
                strokeWidth="2.4"
                strokeLinecap="round"
                filter="url(#fluxGlow)"
              />
              <path
                d="M4.5 21C8.5 16.8 12.5 17.5 16.4 19.8C19.5 21.6 22.3 20.5 25 17"
                stroke="#38bdf8"
                strokeOpacity="0.65"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="22.5" cy="9.5" r="1.6" fill="#67e8f9" />
            </svg>
          </div>
          <div className="flex items-baseline gap-1.5">
            <h1 className="text-[14px] font-semibold tracking-tight text-slate-50">FluxLab</h1>
            <span className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              v1.0.0
            </span>
          </div>
        </div>

        <div className="h-5 w-px bg-white/[0.08] shrink-0" />

        {/* 4 Quick Mode Tabs */}
        <nav
          aria-label="Simulation modes"
          className="flex items-center rounded-lg border border-white/[0.08] bg-[#070a10]/90 p-0.5"
        >
          {MODE_ORDER.map((modeId) => {
            const meta = MODE_META[modeId];
            const Icon = MODE_ICONS[modeId];
            const active = mode === modeId;
            return (
              <button
                key={modeId}
                type="button"
                onClick={() => setMode(modeId)}
                aria-pressed={active}
                title={`${meta.label} — ${meta.engineLabel}`}
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? meta.bgActiveClass
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => setPresetsOpen(true)}
          title="Open Preset Gallery (P)"
          className="flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/35 hover:bg-cyan-500/10 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LayoutGrid className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
          <span>Presets</span>
        </button>
      </div>

      {/* Center / Right: Transport, Field Actions, History, Share & Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Simulation Controls */}
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#070a10]/85 p-0.5">
          <button
            type="button"
            onClick={() => setPlaying(!isPlaying)}
            aria-pressed={isPlaying}
            aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
            title={isPlaying ? 'Pause simulation (Space)' : 'Resume simulation (Space)'}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              isPlaying
                ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden xl:inline">{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={onBurst}
            title="Trigger energy burst (B)"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-200 hover:bg-cyan-500/15 hover:text-cyan-200 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            <span>Burst</span>
            <kbd
              aria-hidden="true"
              className="hidden 2xl:inline rounded bg-white/[0.06] px-1 font-mono text-[10px] text-slate-400"
            >
              B
            </kbd>
          </button>

          <button
            type="button"
            onClick={onReset}
            title="Reset field seed (R)"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 hover:bg-white/[0.07] hover:text-slate-100 whitespace-nowrap transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={onClear}
            title="Clear simulation field (C)"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 hover:bg-rose-500/15 hover:text-rose-200 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>

        {/* Undo / Redo */}
        <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#070a10]/85 p-0.5">
          <button
            type="button"
            onClick={undo}
            disabled={!undoAvailable}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="rounded-md p-1.5 text-slate-300 hover:bg-white/[0.07] hover:text-slate-100 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!redoAvailable}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="rounded-md p-1.5 text-slate-300 hover:bg-white/[0.07] hover:text-slate-100 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="h-5 w-px bg-white/[0.08]" />

        {/* Share, Export, Shortcuts */}
        <button
          type="button"
          onClick={() => {
            void shareLink();
          }}
          aria-label="Share simulation link"
          title="Copy shareable URL link"
          className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08] hover:text-white whitespace-nowrap transition-colors cursor-pointer"
        >
          <Share2 className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
          <span className="hidden xl:inline">Share</span>
        </button>

        <button
          type="button"
          onClick={() => setExportOpen(true)}
          title="Export PNG, WebM Video, or JSON (E)"
          className="flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25 shadow-[0_0_14px_rgba(34,211,238,0.16)] whitespace-nowrap transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
          <span>Export</span>
        </button>

        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 transition-colors cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
