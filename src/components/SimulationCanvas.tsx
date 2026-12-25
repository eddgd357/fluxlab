import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Droplet,
  Eraser,
  Maximize2,
  Orbit,
} from 'lucide-react';
import type { BrushTool, TelemetryStats } from '@/core/types';
import { FluxWebGL2Engine } from '@/renderer/FluxWebGL2Engine';
import { MODE_META, useFluxStore } from '@/store/useFluxStore';

interface SimulationCanvasProps {
  onEngineReady: (engine: FluxWebGL2Engine | null, canvas: HTMLCanvasElement | null) => void;
}

const BRUSH_TOOLS: {
  id: BrushTool;
  label: string;
  keyHint: string;
  description: string;
  Icon: typeof Droplet;
  activeClass: string;
  ringColor: string;
}[] = [
  {
    id: 'splat',
    label: 'Splat',
    keyHint: '1',
    description: 'Inject dye, fluid momentum, chemical seed, or ripples',
    Icon: Droplet,
    activeClass: 'border-cyan-400/45 bg-cyan-500/20 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.2)]',
    ringColor: '#22d3ee',
  },
  {
    id: 'vortex',
    label: 'Vortex',
    keyHint: '2',
    description: 'Swirl surrounding velocity field and particles into eddies',
    Icon: Orbit,
    activeClass: 'border-violet-400/45 bg-violet-500/20 text-violet-200 shadow-[0_0_12px_rgba(167,139,250,0.2)]',
    ringColor: '#a78bfa',
  },
  {
    id: 'repel',
    label: 'Repel',
    keyHint: '3',
    description: 'Push fluid, ripples, and particles radially outward',
    Icon: Maximize2,
    activeClass: 'border-amber-400/45 bg-amber-500/20 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.2)]',
    ringColor: '#fbbf24',
  },
  {
    id: 'erase',
    label: 'Erase',
    keyHint: '4',
    description: 'Dampen velocity, clear dye, or neutralize reaction field',
    Icon: Eraser,
    activeClass: 'border-rose-400/45 bg-rose-500/20 text-rose-200 shadow-[0_0_12px_rgba(251,113,133,0.2)]',
    ringColor: '#fb7185',
  },
];

interface CursorState {
  visible: boolean;
  x: number;
  y: number;
  pressed: boolean;
}

export function SimulationCanvas({ onEngineReady }: SimulationCanvasProps) {
  const config = useFluxStore((s) => s.config);
  const brushTool = useFluxStore((s) => s.brushTool);
  const isPlaying = useFluxStore((s) => s.isPlaying);
  const telemetry = useFluxStore((s) => s.telemetry);
  const engineError = useFluxStore((s) => s.engineError);
  const setBrushTool = useFluxStore((s) => s.setBrushTool);
  const setTelemetry = useFluxStore((s) => s.setTelemetry);
  const setEngineError = useFluxStore((s) => s.setEngineError);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FluxWebGL2Engine | null>(null);
  const lastPointerRef = useRef<{ nx: number; ny: number } | null>(null);
  const draggingRef = useRef(false);

  const [cursor, setCursor] = useState<CursorState>({
    visible: false,
    x: 0,
    y: 0,
    pressed: false,
  });
  const [hasInteracted, setHasInteracted] = useState(false);

  // Mount WebGL2 engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const initialConfig = useFluxStore.getState().config;
    const initialTool = useFluxStore.getState().brushTool;
    const initialPlaying = useFluxStore.getState().isPlaying;

    let engine: FluxWebGL2Engine | null = null;
    try {
      engine = new FluxWebGL2Engine(canvas, initialConfig, (stats: TelemetryStats) => {
        setTelemetry(stats);
      });
      engine.setBrushTool(initialTool);
      engine.setPlaying(initialPlaying);
      engine.start();
      engineRef.current = engine;
      setEngineError(null);
      onEngineReady(engine, canvas);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'WebGL2 context could not be initialized on this device.';
      setEngineError(message);
      onEngineReady(null, canvas);
      return;
    }

    const resizeObserver = new ResizeObserver(() => {
      engineRef.current?.resize();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      engine?.destroy();
      engineRef.current = null;
      onEngineReady(null, null);
    };
  }, [onEngineReady, setEngineError, setTelemetry]);

  // Sync live simulation config to GPU engine
  useEffect(() => {
    engineRef.current?.setConfig(config);
  }, [config]);

  // Sync brush tool
  useEffect(() => {
    engineRef.current?.setBrushTool(brushTool);
  }, [brushTool]);

  // Sync play/pause
  useEffect(() => {
    engineRef.current?.setPlaying(isPlaying);
  }, [isPlaying]);

  const computeBrushDiameterPx = (): number => {
    const container = containerRef.current;
    const minDim = container
      ? Math.min(container.clientWidth, container.clientHeight)
      : 800;

    let normalizedRadius = 0.032;
    if (config.mode === 'fluid') {
      normalizedRadius = config.fluid.splatRadius;
    } else if (config.mode === 'reaction') {
      normalizedRadius = config.reaction.brushRadius;
    } else if (config.mode === 'waves') {
      normalizedRadius = config.waves.dropRadius;
    } else {
      normalizedRadius = 0.045;
    }

    const diameter = normalizedRadius * minDim * 2.1;
    return Math.min(136, Math.max(22, Math.round(diameter)));
  };

  const getNormalizedCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const nx = Math.min(1, Math.max(0, x / rect.width));
    const ny = Math.min(1, Math.max(0, 1 - y / rect.height));
    return { x, y, nx, ny };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const coords = getNormalizedCoords(event.clientX, event.clientY);
    if (!coords) return;

    draggingRef.current = true;
    lastPointerRef.current = { nx: coords.nx, ny: coords.ny };
    setCursor({ visible: true, x: coords.x, y: coords.y, pressed: true });
    if (!hasInteracted) setHasInteracted(true);

    // Inject gentle tap impulse immediately on press
    engineRef.current?.pointerSplat(coords.nx, coords.ny, 0.002, 0.002);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = getNormalizedCoords(event.clientX, event.clientY);
    if (!coords) return;

    setCursor({
      visible: true,
      x: coords.x,
      y: coords.y,
      pressed: draggingRef.current,
    });

    if (!draggingRef.current) return;

    const prev = lastPointerRef.current;
    const dx = prev ? coords.nx - prev.nx : 0;
    const dy = prev ? coords.ny - prev.ny : 0;
    lastPointerRef.current = { nx: coords.nx, ny: coords.ny };

    engineRef.current?.pointerSplat(coords.nx, coords.ny, dx, dy);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    draggingRef.current = false;
    lastPointerRef.current = null;
    setCursor((prev) => ({ ...prev, pressed: false }));
  };

  const handlePointerLeave = () => {
    if (!draggingRef.current) {
      setCursor((prev) => ({ ...prev, visible: false }));
    }
  };

  const activeToolMeta =
    BRUSH_TOOLS.find((tool) => tool.id === brushTool) ?? BRUSH_TOOLS[0];
  const modeMeta = MODE_META[telemetry.activeMode ?? config.mode];
  const brushDiameter = computeBrushDiameterPx();
  const ringStrokeColor =
    brushTool === 'splat' ? modeMeta.hex : activeToolMeta.ringColor;

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-w-0 h-full overflow-hidden bg-[#06080d] select-none"
    >
      {/* Interactive WebGL2 Canvas */}
      <canvas
        ref={canvasRef}
        aria-label="Interactive GPU physics simulation canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        className="block h-full w-full touch-none cursor-none"
      />

      {/* Custom Circular Brush Ring Cursor */}
      {cursor.visible && !engineError && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
          style={{
            width: `${brushDiameter}px`,
            height: `${brushDiameter}px`,
            transform: `translate3d(${cursor.x - brushDiameter / 2}px, ${cursor.y - brushDiameter / 2}px, 0) scale(${cursor.pressed ? 0.92 : 1})`,
            transition: 'transform 45ms linear',
          }}
        >
          <div
            className="h-full w-full rounded-full flex items-center justify-center"
            style={{
              border: `1.5px ${brushTool === 'vortex' || brushTool === 'erase' ? 'dashed' : 'solid'} ${ringStrokeColor}`,
              boxShadow: cursor.pressed
                ? `0 0 18px ${ringStrokeColor}66, inset 0 0 12px ${ringStrokeColor}26`
                : `0 0 10px ${ringStrokeColor}33`,
              backgroundColor: cursor.pressed ? `${ringStrokeColor}12` : 'transparent',
            }}
          >
            <div
              className="h-1 w-1 rounded-full"
              style={{ backgroundColor: ringStrokeColor }}
            />
          </div>
        </div>
      )}

      {/* Subtle Top-Left Interaction Hint */}
      {!hasInteracted && !engineError && (
        <div className="pointer-events-none absolute top-3.5 left-3.5 z-10 flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#0c1018]/72 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-md">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${modeMeta.dotClass} motion-safe:animate-pulse`}
          />
          <span>Drag across canvas to sculpt · Press B for burst</span>
        </div>
      )}

      {/* Bottom-Left Quick Brush Tool Selector */}
      <div
        role="toolbar"
        aria-label="Brush tools"
        className="absolute bottom-3.5 left-3.5 z-20 flex items-center gap-1 rounded-xl border border-white/[0.1] bg-[#0c1018]/84 p-1 shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl"
      >
        {BRUSH_TOOLS.map((tool) => {
          const active = brushTool === tool.id;
          const Icon = tool.Icon;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setBrushTool(tool.id)}
              aria-pressed={active}
              title={`${tool.label} (${tool.keyHint}) — ${tool.description}`}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-all cursor-pointer ${
                active
                  ? tool.activeClass
                  : 'border-transparent text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tool.label}</span>
              <span
                aria-hidden="true"
                className="hidden sm:inline font-mono text-[9px] opacity-60"
              >
                {tool.keyHint}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bottom-Center / Right-Safe Translucent Telemetry HUD */}
      <div
        role="group"
        aria-label="Simulation telemetry"
        className="pointer-events-none absolute bottom-3.5 right-3.5 z-20 flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#0c1018]/82 px-3.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-300 shadow-[0_10px_28px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl"
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${
            isPlaying ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400'
          }`}
        />
        <span className="text-slate-100 font-medium">
          {Math.round(telemetry.fps)} FPS
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span>{telemetry.frameMs.toFixed(1)} ms</span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span>
          {telemetry.width}×{telemetry.height}
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className={`font-sans font-semibold ${modeMeta.textClass}`}>
          {modeMeta.label}
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className="text-slate-200">{telemetry.gridOrCount}</span>
      </div>

      {/* WebGL2 Diagnostic Fallback */}
      {engineError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#06080d]/92 p-6 backdrop-blur-md">
          <div className="max-w-md rounded-2xl border border-rose-400/30 bg-[#0c1018] p-6 text-center shadow-2xl space-y-3 select-text">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/15 text-rose-300">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-slate-100">
              WebGL2 Engine Unavailable
            </h2>
            <p className="text-xs leading-relaxed text-slate-400">{engineError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-1 inline-flex items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/[0.12] transition-colors cursor-pointer"
            >
              Reload Studio
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
