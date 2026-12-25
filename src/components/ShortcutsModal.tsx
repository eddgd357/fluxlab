import { useId } from 'react';
import { Keyboard, X } from 'lucide-react';
import { ModalDialog } from '@/components/ModalDialog';
import { useFluxStore } from '@/store/useFluxStore';

interface ShortcutEntry {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutEntry[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Simulation Playback',
    items: [
      { keys: ['Space'], description: 'Play or pause GPU simulation' },
      { keys: ['B'], description: 'Trigger energy burst impulse' },
      { keys: ['R'], description: 'Reset field to initial seed' },
      { keys: ['C'], description: 'Clear active field / canvas' },
    ],
  },
  {
    title: 'Brush Tools & Modes',
    items: [
      { keys: ['1'], description: 'Splat / Inject brush tool' },
      { keys: ['2'], description: 'Vortex swirl brush tool' },
      { keys: ['3'], description: 'Repel radial push tool' },
      { keys: ['4'], description: 'Erase / Dampen brush tool' },
    ],
  },
  {
    title: 'Workspace & History',
    items: [
      { keys: ['Ctrl', 'Z'], description: 'Undo parameter change' },
      { keys: ['Ctrl', 'Shift', 'Z'], description: 'Redo parameter change' },
      { keys: ['P'], description: 'Open Preset Gallery' },
      { keys: ['E'], description: 'Open Export Studio' },
      { keys: ['?'], description: 'Toggle Keyboard Shortcuts' },
      { keys: ['Esc'], description: 'Close active modal dialog' },
    ],
  },
];

export function ShortcutsModal() {
  const open = useFluxStore((s) => s.shortcutsOpen);
  const setOpen = useFluxStore((s) => s.setShortcutsOpen);
  const titleId = useId();

  return (
    <ModalDialog
      open={open}
      onClose={() => setOpen(false)}
      labelledBy={titleId}
      className="w-[calc(100vw-2rem)] max-w-lg rounded-2xl border border-white/[0.1] bg-[#0c1018]/95 shadow-[0_24px_64px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-2xl"
    >
      <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300">
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-sm font-semibold text-slate-100">
              Keyboard Shortcuts
            </h1>
            <p className="text-[11px] text-slate-400">
              Rapid controls for live GPU physics exploration
            </p>
          </div>
        </div>
        <button
          type="button"
          autoFocus
          onClick={() => setOpen(false)}
          aria-label="Close shortcuts dialog"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-slate-100 transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-5">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title} className="space-y-2">
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              {group.title}
            </h2>
            <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-white/[0.02]">
              {group.items.map((item) => (
                <div
                  key={item.description}
                  className="flex items-center justify-between px-3.5 py-2 text-xs"
                >
                  <span className="text-slate-300">{item.description}</span>
                  <div className="flex items-center gap-1">
                    {item.keys.map((keyLabel) => (
                      <kbd
                        key={keyLabel}
                        className="min-w-[24px] rounded-md border border-white/[0.12] bg-[#121825] px-1.5 py-0.5 text-center font-mono text-[10px] font-medium text-slate-200 shadow-[inset_0_-1px_0_rgba(0,0,0,0.45)]"
                      >
                        {keyLabel}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-white/[0.08] bg-white/[0.015] px-5 py-2.5 text-[11px] text-slate-400 shrink-0">
        <span>Drag directly on the viewport to inject force or matter</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1 text-xs font-medium text-slate-200 hover:bg-white/[0.1] transition-colors cursor-pointer"
        >
          Done
        </button>
      </div>
    </ModalDialog>
  );
}
