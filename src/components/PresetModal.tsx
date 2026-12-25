import { useEffect, useState } from 'react';
import { Check, LayoutGrid, Sparkles, X } from 'lucide-react';
import type { SimulationMode } from '@/core/types';
import { PALETTES } from '@/core/palettes';
import { PRESETS } from '@/core/presets';
import {
  MODE_META,
  MODE_ORDER,
  paletteToCssGradient,
  useFluxStore,
} from '@/store/useFluxStore';

type FilterMode = 'all' | SimulationMode;

export function PresetModal() {
  const open = useFluxStore((s) => s.presetsOpen);
  const setOpen = useFluxStore((s) => s.setPresetsOpen);
  const activePresetId = useFluxStore((s) => s.activePresetId);
  const loadPreset = useFluxStore((s) => s.loadPreset);

  const [filter, setFilter] = useState<FilterMode>('all');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  const filteredPresets =
    filter === 'all' ? PRESETS : PRESETS.filter((preset) => preset.mode === filter);

  const counts: Record<FilterMode, number> = {
    all: PRESETS.length,
    fluid: PRESETS.filter((p) => p.mode === 'fluid').length,
    reaction: PRESETS.filter((p) => p.mode === 'reaction').length,
    waves: PRESETS.filter((p) => p.mode === 'waves').length,
    particles: PRESETS.filter((p) => p.mode === 'particles').length,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Simulation Preset Gallery"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl border border-white/[0.1] bg-[#0c1018]/96 shadow-[0_28px_72px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-500/15 text-cyan-300">
              <LayoutGrid className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Preset Gallery</h2>
              <p className="text-[11px] text-slate-400">
                Curated GPU physics experiments across all four simulation engines
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close preset gallery"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Filter Tabs */}
        <div className="flex items-center gap-1.5 border-b border-white/[0.07] bg-white/[0.015] px-5 py-2.5 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              filter === 'all'
                ? 'border-white/20 bg-white/10 text-white'
                : 'border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
            <span>All</span>
            <span className="rounded bg-white/[0.08] px-1.5 font-mono text-[10px] text-slate-300">
              {counts.all}
            </span>
          </button>

          {MODE_ORDER.map((modeId) => {
            const meta = MODE_META[modeId];
            const selected = filter === modeId;
            return (
              <button
                key={modeId}
                type="button"
                onClick={() => setFilter(modeId)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  selected
                    ? meta.bgActiveClass
                    : 'border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                <span>{meta.label}</span>
                <span className="rounded bg-black/25 px-1.5 font-mono text-[10px] opacity-80">
                  {counts[modeId]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Preset Cards Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredPresets.map((preset) => {
              const meta = MODE_META[preset.mode];
              const palette = PALETTES[preset.config.palette];
              const gradient = palette
                ? paletteToCssGradient(palette)
                : 'linear-gradient(90deg, #0ea5e9, #8b5cf6)';
              const isActive = activePresetId === preset.id;

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    loadPreset(preset.id);
                    setOpen(false);
                  }}
                  className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                    isActive
                      ? 'border-cyan-400/50 bg-[#121a2a] ring-1 ring-cyan-400/30 shadow-[0_0_24px_rgba(34,211,238,0.14)]'
                      : 'border-white/[0.08] bg-[#101522]/80 hover:border-white/[0.2] hover:bg-[#141b2c]'
                  }`}
                >
                  {/* Palette Preview Header */}
                  <div className="relative h-12 w-full overflow-hidden">
                    <div
                      className="absolute inset-0 opacity-90 group-hover:scale-105 transition-transform duration-300"
                      style={{ background: gradient }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0c1018]/90 via-transparent to-black/15" />
                    <div className="relative flex h-full items-start justify-between p-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider backdrop-blur-md ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-cyan-400/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-950 shadow">
                          <Check className="h-3 w-3" />
                          Active
                        </span>
                      ) : (
                        <span className="rounded-md bg-black/45 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 backdrop-blur-sm">
                          {palette ? palette.name : preset.config.palette}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Body */}
                  <div className="flex flex-1 flex-col justify-between p-3 gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-slate-100 group-hover:text-white truncate">
                          {preset.name}
                        </h3>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                        {preset.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between border-t border-white/[0.06] pt-2 text-[10px] text-slate-500">
                      <span className="uppercase tracking-wider">{preset.category}</span>
                      <span className="font-mono text-slate-400 group-hover:text-cyan-300 transition-colors">
                        Load →
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
