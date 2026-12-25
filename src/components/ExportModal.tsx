import { useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileJson,
  Film,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { ModalDialog } from '@/components/ModalDialog';
import { deserializeConfig } from '@/core/serialization';
import {
  exportCanvasPng,
  exportCanvasVideo,
  exportConfigJson,
  isVideoRecordingSupported,
} from '@/export/exportManager';
import { MODE_META, useFluxStore } from '@/store/useFluxStore';

interface ExportModalProps {
  canvas: HTMLCanvasElement | null;
}

const VIDEO_DURATIONS = [3, 5, 8] as const;

export function ExportModal({ canvas }: ExportModalProps) {
  const open = useFluxStore((s) => s.exportOpen);
  const setOpen = useFluxStore((s) => s.setExportOpen);
  const config = useFluxStore((s) => s.config);
  const telemetry = useFluxStore((s) => s.telemetry);
  const isPlaying = useFluxStore((s) => s.isPlaying);
  const importConfig = useFluxStore((s) => s.importConfig);
  const addToast = useFluxStore((s) => s.addToast);

  const [pngBusy, setPngBusy] = useState(false);
  const [videoDuration, setVideoDuration] = useState<(typeof VIDEO_DURATIONS)[number]>(5);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);

  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoSupported = isVideoRecordingSupported();

  useEffect(() => {
    if (!open) {
      setImportError(null);
    }
  }, [open]);

  const modeMeta = MODE_META[config.mode];
  const dimsLabel =
    telemetry.width > 0 && telemetry.height > 0
      ? `${telemetry.width} × ${telemetry.height} px`
      : canvas
        ? `${canvas.width} × ${canvas.height} px`
        : 'Viewport resolution';

  const handleExportPng = async () => {
    if (!canvas) {
      addToast('Simulation canvas is not ready yet', 'warning');
      return;
    }
    setPngBusy(true);
    try {
      await exportCanvasPng(canvas, config.name || 'fluxlab-snapshot');
      addToast('High-resolution PNG snapshot exported', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export PNG snapshot';
      addToast(msg, 'error');
    } finally {
      setPngBusy(false);
    }
  };

  const handleExportVideo = async () => {
    if (!canvas) {
      addToast('Simulation canvas is not ready yet', 'warning');
      return;
    }
    setVideoBusy(true);
    setVideoProgress(0);
    try {
      await exportCanvasVideo(
        canvas,
        config.name || 'fluxlab-loop',
        videoDuration,
        (pct) => setVideoProgress(pct),
      );
      addToast(`Exported ${videoDuration}s WebM video loop`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to record WebM video';
      addToast(msg, 'error');
    } finally {
      setVideoBusy(false);
    }
  };

  const handleExportJson = () => {
    try {
      exportConfigJson(config);
      addToast('Simulation configuration exported as JSON', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export configuration';
      addToast(msg, 'error');
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImportError(null);
    try {
      const text = await file.text();
      const parsed = deserializeConfig(text);
      importConfig(parsed);
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to parse configuration JSON.';
      setImportError(msg);
      addToast('Import failed — invalid configuration file', 'error');
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        if (!videoBusy) {
          setOpen(false);
        }
      }}
      labelledBy={titleId}
      dismissible={!videoBusy}
      className="w-[calc(100vw-2rem)] max-w-xl rounded-2xl border border-white/[0.1] bg-[#0c1018]/96 shadow-[0_28px_72px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-500/15 text-cyan-300">
            <Download className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-sm font-semibold text-slate-100">
              Export Studio
            </h1>
            <p className="text-[11px] text-slate-400">
              Capture lossless frames, real-time WebM loops, or portable JSON configs
            </p>
          </div>
        </div>
        <button
          type="button"
          autoFocus
          disabled={videoBusy}
          onClick={() => setOpen(false)}
          aria-label="Close export dialog"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-slate-100 disabled:opacity-40 transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-[75vh] overflow-y-auto p-5 space-y-4">
        {/* Active Session Summary Strip */}
        <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${modeMeta.dotClass}`}
              aria-hidden="true"
            />
            <span className="font-semibold text-slate-100 truncate">{config.name}</span>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${modeMeta.badgeClass}`}>
              {modeMeta.label}
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-400 shrink-0 ml-2">{dimsLabel}</span>
        </div>

        {/* 1. High-Res PNG Snapshot */}
        <div className="rounded-xl border border-white/[0.08] bg-[#101522]/85 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-500/12 text-cyan-300">
                <Camera className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-[13px] font-semibold text-slate-100">
                  High-Res PNG Snapshot
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Lossless RGBA capture directly from the live WebGL2 framebuffer ({dimsLabel}).
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!canvas || pngBusy || videoBusy}
              onClick={() => {
                void handleExportPng();
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/18 px-3 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/28 disabled:opacity-45 transition-colors cursor-pointer"
            >
              {pngBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Capture PNG</span>
            </button>
          </div>
        </div>

        {/* 2. Animated WebM Video Loop */}
        <div className="rounded-xl border border-white/[0.08] bg-[#101522]/85 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-violet-400/25 bg-violet-500/12 text-violet-300">
                <Film className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-[13px] font-semibold text-slate-100">
                  Animated WebM Video Loop
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  60 FPS hardware-encoded VP9/VP8 stream directly from the live GPU canvas.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div className="flex items-center gap-1.5" role="group" aria-label="Recording duration">
              <span className="text-[11px] text-slate-400 mr-1">Duration:</span>
              {VIDEO_DURATIONS.map((sec) => {
                const selected = videoDuration === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    disabled={videoBusy}
                    aria-pressed={selected}
                    onClick={() => setVideoDuration(sec)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'border-violet-400/45 bg-violet-500/20 text-violet-200'
                        : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={!canvas || !videoSupported || videoBusy || pngBusy}
              onClick={() => {
                void handleExportVideo();
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-violet-400/40 bg-violet-500/18 px-3 py-1.5 text-xs font-semibold text-violet-100 hover:bg-violet-500/28 disabled:opacity-45 transition-colors cursor-pointer"
            >
              {videoBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{videoBusy ? `Recording ${videoProgress}%` : `Record ${videoDuration}s`}</span>
            </button>
          </div>

          {!isPlaying && !videoBusy && (
            <p className="text-[11px] text-amber-300/90">
              Simulation is currently paused — resume playback for animated motion capture.
            </p>
          )}

          {!videoSupported && (
            <p className="text-[11px] text-amber-300/90">
              WebM canvas recording is not supported in this browser environment.
            </p>
          )}

          {videoBusy && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-violet-200">
                <span>Encoding live WebM stream...</span>
                <span>{videoProgress}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="WebM recording progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.max(0, videoProgress))}
                className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400 transition-all duration-100"
                  style={{ width: `${Math.min(100, Math.max(0, videoProgress))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* 3. Portable .fluxlab.json Export / Import */}
        <div className="rounded-xl border border-white/[0.08] bg-[#101522]/85 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/12 text-emerald-300">
              <FileJson className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[13px] font-semibold text-slate-100">
                Portable .fluxlab.json Config
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Save all physics parameters and palette state to disk or import a saved experiment.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={videoBusy}
              onClick={handleExportJson}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-45 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              disabled={videoBusy}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-white/[0.1] disabled:opacity-45 transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import JSON</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.fluxlab.json,application/json"
              aria-label="Import configuration JSON file"
              onChange={(e) => {
                void handleImportFile(e);
              }}
              className="hidden"
            />
          </div>

          {importError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200"
            >
              {importError}
            </div>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
