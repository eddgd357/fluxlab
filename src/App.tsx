import { useCallback, useEffect, useRef, useState } from 'react';
import type { FluxWebGL2Engine } from '@/renderer/FluxWebGL2Engine';
import { ControlsSidebar } from '@/components/ControlsSidebar';
import { ExportModal } from '@/components/ExportModal';
import { PresetModal } from '@/components/PresetModal';
import { ShortcutsModal } from '@/components/ShortcutsModal';
import { SimulationCanvas } from '@/components/SimulationCanvas';
import { ToastContainer } from '@/components/ToastContainer';
import { TopBar } from '@/components/TopBar';
import { useFluxStore } from '@/store/useFluxStore';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    const inputType = target instanceof HTMLInputElement ? target.type : '';
    // Allow global simulation shortcuts while adjusting range sliders
    if (tag === 'INPUT' && inputType === 'range') return false;
    return true;
  }
  return target.isContentEditable;
}

export function App() {
  const engineRef = useRef<FluxWebGL2Engine | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);

  const handleEngineReady = useCallback(
    (engine: FluxWebGL2Engine | null, canvasEl: HTMLCanvasElement | null) => {
      engineRef.current = engine;
      setCanvas(canvasEl);
    },
    [],
  );

  const handleBurst = useCallback(() => {
    engineRef.current?.triggerBurst();
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.reset();
    useFluxStore.getState().addToast('Field reset to initial seed', 'info');
  }, []);

  const handleClear = useCallback(() => {
    engineRef.current?.clear();
    useFluxStore.getState().addToast('Simulation field cleared', 'info');
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (isEditableTarget(event.target)) return;

      const store = useFluxStore.getState();
      const hasMod = event.ctrlKey || event.metaKey;

      // Undo / Redo
      if (hasMod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }
      if (hasMod && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        store.redo();
        return;
      }

      if (hasMod || event.altKey) return;

      const anyModalOpen =
        store.presetsOpen || store.exportOpen || store.shortcutsOpen;

      if (event.key === '?') {
        event.preventDefault();
        store.setShortcutsOpen(!store.shortcutsOpen);
        return;
      }

      if (anyModalOpen) return;

      switch (event.key) {
        case ' ':
          event.preventDefault();
          store.setPlaying(!store.isPlaying);
          break;
        case 'b':
        case 'B':
          event.preventDefault();
          handleBurst();
          break;
        case 'r':
        case 'R':
          event.preventDefault();
          handleReset();
          break;
        case 'c':
        case 'C':
          event.preventDefault();
          handleClear();
          break;
        case 'p':
        case 'P':
          event.preventDefault();
          store.setPresetsOpen(true);
          break;
        case 'e':
        case 'E':
          event.preventDefault();
          store.setExportOpen(true);
          break;
        case '1':
          store.setBrushTool('splat');
          break;
        case '2':
          store.setBrushTool('vortex');
          break;
        case '3':
          store.setBrushTool('repel');
          break;
        case '4':
          store.setBrushTool('erase');
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBurst, handleClear, handleReset]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#06080d] text-slate-100">
      <TopBar
        onBurst={handleBurst}
        onReset={handleReset}
        onClear={handleClear}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <main
          aria-label="Simulation viewport"
          className="flex-1 min-w-0 h-full flex overflow-hidden"
        >
          <SimulationCanvas onEngineReady={handleEngineReady} />
        </main>
        <ControlsSidebar
          onBurst={handleBurst}
          onReset={handleReset}
          onClear={handleClear}
        />
      </div>

      <PresetModal />
      <ExportModal canvas={canvas} />
      <ShortcutsModal />
      <ToastContainer />
    </div>
  );
}

export default App;
