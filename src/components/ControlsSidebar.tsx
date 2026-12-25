import { useId } from 'react';
import {
  Eraser,
  LayoutGrid,
  RotateCcw,
  Sliders,
  Zap,
} from 'lucide-react';
import type { ParticleBehavior } from '@/core/types';
import { PALETTE_LIST } from '@/core/palettes';
import { PRESETS } from '@/core/presets';
import {
  MODE_META,
  paletteToCssGradient,
  useFluxStore,
} from '@/store/useFluxStore';

interface ControlsSidebarProps {
  onBurst: () => void;
  onReset: () => void;
  onClear: () => void;
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  onChange: (value: number) => void;
}

function SliderControl({
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
}: SliderControlProps) {
  const sliderId = useId();
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] select-none">
        <label htmlFor={sliderId} className="text-slate-300 font-medium cursor-pointer">
          {label}
        </label>
        <span className="font-mono tabular-nums text-[11px] text-slate-200 bg-white/[0.04] border border-white/[0.06] rounded px-1.5 py-0.5">
          {displayValue}
        </span>
      </div>
      <input
        id={sliderId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={displayValue}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="fl-slider w-full cursor-pointer"
      />
    </div>
  );
}

interface ToggleControlProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function ToggleControl({ label, description, checked, onChange }: ToggleControlProps) {
  const labelId = useId();
  const descId = useId();
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
      <div className="min-w-0">
        <div id={labelId} className="text-[11px] font-medium text-slate-200">
          {label}
        </div>
        {description && (
          <div id={descId} className="text-[10px] text-slate-400 truncate">
            {description}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descId : undefined}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
          checked
            ? 'border-cyan-400/50 bg-cyan-500/35'
            : 'border-white/[0.12] bg-white/[0.06]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

const PARTICLE_BEHAVIORS: { id: ParticleBehavior; label: string }[] = [
  { id: 'galaxy', label: 'Galaxy' },
  { id: 'curl', label: 'Curl' },
  { id: 'boids', label: 'Boids' },
  { id: 'vortex', label: 'Vortex' },
];

const FLUID_RESOLUTIONS = [128, 256, 384] as const;

export function ControlsSidebar({ onBurst, onReset, onClear }: ControlsSidebarProps) {
  const config = useFluxStore((s) => s.config);
  const activePresetId = useFluxStore((s) => s.activePresetId);
  const loadPreset = useFluxStore((s) => s.loadPreset);
  const setPalette = useFluxStore((s) => s.setPalette);
  const setTimeScale = useFluxStore((s) => s.setTimeScale);
  const updateFluid = useFluxStore((s) => s.updateFluid);
  const updateReaction = useFluxStore((s) => s.updateReaction);
  const updateWaves = useFluxStore((s) => s.updateWaves);
  const updateParticles = useFluxStore((s) => s.updateParticles);
  const setPresetsOpen = useFluxStore((s) => s.setPresetsOpen);

  const modeMeta = MODE_META[config.mode];
  const activePreset = PRESETS.find((p) => p.id === activePresetId);
  const modePresets = PRESETS.filter((p) => p.mode === config.mode);

  return (
    <aside
      aria-label="Simulation controls"
      className="w-[320px] shrink-0 h-full min-h-0 flex flex-col border-l border-white/[0.08] bg-[#0c1018]/94 backdrop-blur-xl shadow-[inset_1px_0_0_rgba(255,255,255,0.03)] z-20"
    >
      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-4">
        {/* Active Preset Card + Quick Switch Pills */}
        <section className="rounded-xl border border-white/[0.08] bg-[#101624]/80 p-3 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${modeMeta.badgeClass}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${modeMeta.dotClass}`}
                    aria-hidden="true"
                  />
                  {modeMeta.engineLabel}
                </span>
              </div>
              <h2 className="mt-1.5 text-[13px] font-semibold text-slate-100 truncate">
                {activePreset ? activePreset.name : config.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setPresetsOpen(true)}
              title="Browse all 12 presets"
              className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[10px] font-medium text-slate-300 hover:border-cyan-400/35 hover:text-cyan-200 transition-colors shrink-0 cursor-pointer"
            >
              <LayoutGrid className="h-3 w-3" aria-hidden="true" />
              <span>All {PRESETS.length}</span>
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-400">
            {activePreset?.description ??
              config.description ??
              'Interactive real-time GPU simulation environment. Tune parameters or drag directly across the field.'}
          </p>

          {/* Quick-switch pills for the active mode */}
          {modePresets.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {modePresets.map((preset) => {
                const selected = preset.id === activePresetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => loadPreset(preset.id)}
                    className={`rounded-md border px-2 py-1 text-[10px] font-medium transition-all cursor-pointer ${
                      selected
                        ? modeMeta.bgActiveClass
                        : 'border-white/[0.07] bg-white/[0.03] text-slate-400 hover:border-white/[0.18] hover:text-slate-200'
                    }`}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Color Palette Swatches */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Color Palette
            </h3>
            <span className="font-mono text-[10px] text-slate-400 capitalize">
              {config.palette}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {PALETTE_LIST.map((palette) => {
              const selected = config.palette === palette.id;
              return (
                <button
                  key={palette.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setPalette(palette.id)}
                  title={`${palette.name} — ${palette.description}`}
                  className={`group flex flex-col overflow-hidden rounded-lg border p-1 transition-all cursor-pointer ${
                    selected
                      ? 'border-cyan-400/70 bg-cyan-500/10 ring-1 ring-cyan-400/40 shadow-[0_0_12px_rgba(34,211,238,0.2)]'
                      : 'border-white/[0.08] bg-[#101522]/80 hover:border-white/[0.22]'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="h-4 w-full rounded-[4px]"
                    style={{ background: paletteToCssGradient(palette) }}
                  />
                  <span
                    className={`mt-1 truncate text-center text-[10px] font-medium ${
                      selected ? 'text-cyan-200' : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  >
                    {palette.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Time Scale */}
        <section className="space-y-2.5 border-t border-white/[0.07] pt-3">
          <div className="flex items-center gap-1.5">
            <Sliders className="h-3 w-3 text-slate-400" aria-hidden="true" />
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Temporal Scale
            </h3>
          </div>
          <SliderControl
            label="Time Scale"
            value={config.timeScale}
            min={0.2}
            max={2.0}
            step={0.05}
            displayValue={`${config.timeScale.toFixed(2)}×`}
            onChange={setTimeScale}
          />
        </section>

        {/* Mode-Specific Live Physics Parameters */}
        <section className="space-y-3 border-t border-white/[0.07] pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              {modeMeta.label} Physics
            </h3>
            <span className={`font-mono text-[10px] ${modeMeta.textClass}`}>Live GPU</span>
          </div>

          {config.mode === 'fluid' && (
            <div className="space-y-3">
              {/* Sim Resolution Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Grid Resolution</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {config.fluid.simResolution}×{config.fluid.simResolution}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Grid resolution"
                  className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.07] bg-[#070a10]/85 p-0.5"
                >
                  {FLUID_RESOLUTIONS.map((res) => {
                    const active = config.fluid.simResolution === res;
                    return (
                      <button
                        key={res}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateFluid({ simResolution: res })}
                        className={`rounded-md py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent'
                        }`}
                      >
                        {res}²
                      </button>
                    );
                  })}
                </div>
              </div>

              <SliderControl
                label="Velocity Dissipation"
                value={config.fluid.velocityDissipation}
                min={0.05}
                max={2.0}
                step={0.01}
                displayValue={config.fluid.velocityDissipation.toFixed(2)}
                onChange={(v) => updateFluid({ velocityDissipation: v })}
              />
              <SliderControl
                label="Dye Dissipation"
                value={config.fluid.dyeDissipation}
                min={0.05}
                max={2.0}
                step={0.01}
                displayValue={config.fluid.dyeDissipation.toFixed(2)}
                onChange={(v) => updateFluid({ dyeDissipation: v })}
              />
              <SliderControl
                label="Curl / Vorticity"
                value={config.fluid.curlStrength}
                min={0}
                max={60}
                step={1}
                displayValue={`${Math.round(config.fluid.curlStrength)}`}
                onChange={(v) => updateFluid({ curlStrength: v })}
              />
              <SliderControl
                label="Pressure Iterations"
                value={config.fluid.pressureIterations}
                min={8}
                max={40}
                step={1}
                displayValue={`${Math.round(config.fluid.pressureIterations)}`}
                onChange={(v) => updateFluid({ pressureIterations: Math.round(v) })}
              />
              <SliderControl
                label="Brush Size"
                value={config.fluid.splatRadius}
                min={0.005}
                max={0.08}
                step={0.001}
                displayValue={config.fluid.splatRadius.toFixed(3)}
                onChange={(v) => updateFluid({ splatRadius: v })}
              />
              <SliderControl
                label="Brush Force"
                value={config.fluid.splatForce}
                min={1}
                max={12}
                step={0.1}
                displayValue={config.fluid.splatForce.toFixed(1)}
                onChange={(v) => updateFluid({ splatForce: v })}
              />
              <SliderControl
                label="HDR Bloom"
                value={config.fluid.bloomIntensity}
                min={0}
                max={1.5}
                step={0.05}
                displayValue={config.fluid.bloomIntensity.toFixed(2)}
                onChange={(v) => updateFluid({ bloomIntensity: v })}
              />
              <ToggleControl
                label="Auto-Emitters"
                description="Continuous ambient vortex jets"
                checked={config.fluid.autoEmitters}
                onChange={(checked) => updateFluid({ autoEmitters: checked })}
              />
            </div>
          )}

          {config.mode === 'reaction' && (
            <div className="space-y-3">
              <SliderControl
                label="Feed Rate (f)"
                value={config.reaction.feedRate}
                min={0.01}
                max={0.09}
                step={0.0005}
                displayValue={config.reaction.feedRate.toFixed(4)}
                onChange={(v) => updateReaction({ feedRate: v })}
              />
              <SliderControl
                label="Kill Rate (k)"
                value={config.reaction.killRate}
                min={0.03}
                max={0.08}
                step={0.0005}
                displayValue={config.reaction.killRate.toFixed(4)}
                onChange={(v) => updateReaction({ killRate: v })}
              />
              <SliderControl
                label="Diffusion U"
                value={config.reaction.diffU}
                min={0.5}
                max={1.5}
                step={0.01}
                displayValue={config.reaction.diffU.toFixed(2)}
                onChange={(v) => updateReaction({ diffU: v })}
              />
              <SliderControl
                label="Diffusion V"
                value={config.reaction.diffV}
                min={0.1}
                max={0.8}
                step={0.01}
                displayValue={config.reaction.diffV.toFixed(2)}
                onChange={(v) => updateReaction({ diffV: v })}
              />
              <SliderControl
                label="Substeps / Frame"
                value={config.reaction.stepsPerFrame}
                min={2}
                max={16}
                step={1}
                displayValue={`${Math.round(config.reaction.stepsPerFrame)}`}
                onChange={(v) => updateReaction({ stepsPerFrame: Math.round(v) })}
              />
              <SliderControl
                label="Brush Size"
                value={config.reaction.brushRadius}
                min={0.01}
                max={0.08}
                step={0.001}
                displayValue={config.reaction.brushRadius.toFixed(3)}
                onChange={(v) => updateReaction({ brushRadius: v })}
              />
            </div>
          )}

          {config.mode === 'waves' && (
            <div className="space-y-3">
              <SliderControl
                label="Damping"
                value={config.waves.damping}
                min={0.95}
                max={0.999}
                step={0.001}
                displayValue={config.waves.damping.toFixed(3)}
                onChange={(v) => updateWaves({ damping: v })}
              />
              <SliderControl
                label="Wave Speed (c²)"
                value={config.waves.waveSpeed}
                min={0.05}
                max={0.48}
                step={0.01}
                displayValue={config.waves.waveSpeed.toFixed(2)}
                onChange={(v) => updateWaves({ waveSpeed: v })}
              />
              <SliderControl
                label="Caustic Strength"
                value={config.waves.causticStrength}
                min={0.2}
                max={1.0}
                step={0.02}
                displayValue={config.waves.causticStrength.toFixed(2)}
                onChange={(v) => updateWaves({ causticStrength: v })}
              />
              <SliderControl
                label="Drop Radius"
                value={config.waves.dropRadius}
                min={0.008}
                max={0.06}
                step={0.001}
                displayValue={config.waves.dropRadius.toFixed(3)}
                onChange={(v) => updateWaves({ dropRadius: v })}
              />
              <ToggleControl
                label="Auto-Rain"
                description="Gentle periodic surface droplets"
                checked={config.waves.autoRain}
                onChange={(checked) => updateWaves({ autoRain: checked })}
              />
            </div>
          )}

          {config.mode === 'particles' && (
            <div className="space-y-3">
              {/* Particle Behavior Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Swarm Behavior</span>
                  <span className="font-mono text-[10px] text-emerald-300 capitalize">
                    {config.particles.behavior}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Swarm behavior"
                  className="grid grid-cols-4 gap-1 rounded-lg border border-white/[0.07] bg-[#070a10]/85 p-0.5"
                >
                  {PARTICLE_BEHAVIORS.map((item) => {
                    const active = config.particles.behavior === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateParticles({ behavior: item.id })}
                        className={`rounded-md py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                            : 'border border-transparent text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <SliderControl
                label="Particle Count"
                value={config.particles.count}
                min={8000}
                max={100000}
                step={2000}
                displayValue={`${Math.round(config.particles.count / 1000)}K`}
                onChange={(v) => updateParticles({ count: Math.round(v) })}
              />
              <SliderControl
                label="Gravity"
                value={config.particles.gravity}
                min={0.1}
                max={4.0}
                step={0.05}
                displayValue={config.particles.gravity.toFixed(2)}
                onChange={(v) => updateParticles({ gravity: v })}
              />
              <SliderControl
                label="Turbulence"
                value={config.particles.turbulence}
                min={0.1}
                max={3.0}
                step={0.05}
                displayValue={config.particles.turbulence.toFixed(2)}
                onChange={(v) => updateParticles({ turbulence: v })}
              />
              <SliderControl
                label="Damping"
                value={config.particles.damping}
                min={0.9}
                max={0.998}
                step={0.001}
                displayValue={config.particles.damping.toFixed(3)}
                onChange={(v) => updateParticles({ damping: v })}
              />
              <SliderControl
                label="Point Size"
                value={config.particles.pointSize}
                min={1.0}
                max={5.0}
                step={0.1}
                displayValue={`${config.particles.pointSize.toFixed(1)} px`}
                onChange={(v) => updateParticles({ pointSize: v })}
              />
              <SliderControl
                label="Trail Fade"
                value={config.particles.trailFade}
                min={0.02}
                max={0.35}
                step={0.01}
                displayValue={config.particles.trailFade.toFixed(2)}
                onChange={(v) => updateParticles({ trailFade: v })}
              />
            </div>
          )}
        </section>
      </div>

      {/* Sticky Quick Actions Footer */}
      <div className="shrink-0 border-t border-white/[0.08] bg-[#090d14]/95 px-3.5 py-2.5 space-y-2 select-none">
        <button
          type="button"
          onClick={onBurst}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/18 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/28 shadow-[0_0_18px_rgba(34,211,238,0.18)] transition-all cursor-pointer"
        >
          <Zap className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
          <span>Trigger Burst</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onReset}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.09] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
            <span>Reset Seed</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-rose-400/35 hover:bg-rose-500/15 hover:text-rose-200 transition-colors cursor-pointer"
          >
            <Eraser className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
            <span>Clear Field</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
