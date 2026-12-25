import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useFluxStore, type ToastVariant } from '@/store/useFluxStore';

const VARIANT_STYLES: Record<
  ToastVariant,
  { border: string; iconClass: string; Icon: typeof Info }
> = {
  info: {
    border: 'border-cyan-400/25',
    iconClass: 'text-cyan-400',
    Icon: Info,
  },
  success: {
    border: 'border-emerald-400/30',
    iconClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  warning: {
    border: 'border-amber-400/30',
    iconClass: 'text-amber-400',
    Icon: AlertTriangle,
  },
  error: {
    border: 'border-rose-400/35',
    iconClass: 'text-rose-400',
    Icon: XCircle,
  },
};

const supportsNativePopover =
  typeof HTMLElement !== 'undefined' &&
  Object.hasOwn(HTMLElement.prototype, 'popover');

export function ToastContainer() {
  const toasts = useFluxStore((s) => s.toasts);
  const removeToast = useFluxStore((s) => s.removeToast);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const announcedIdsRef = useRef<Set<string>>(new Set());
  const dismissButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Promote/hide the native popover="manual" container in the top layer
  useEffect(() => {
    if (!supportsNativePopover) return;
    const el = popoverRef.current;
    if (!el) return;

    if (toasts.length > 0) {
      try {
        if (!el.matches(':popover-open')) {
          el.showPopover();
        }
      } catch {
        // Ignore if already open or temporarily disconnected
      }
    } else {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore if already closed
      }
    }
  }, [toasts.length]);

  // Announce newly added toasts via document.ariaNotify() when available,
  // with a pre-populated aria-live="polite" fallback region.
  useEffect(() => {
    const currentIds = new Set(toasts.map((t) => t.id));
    for (const id of announcedIdsRef.current) {
      if (!currentIds.has(id)) {
        announcedIdsRef.current.delete(id);
      }
    }

    const added = toasts.filter((t) => !announcedIdsRef.current.has(t.id));
    if (added.length === 0) return;

    for (const toast of added) {
      announcedIdsRef.current.add(toast.id);
    }

    const doc =
      typeof document !== 'undefined'
        ? (document as Document & { ariaNotify?: (msg: string) => void })
        : null;

    if (typeof doc?.ariaNotify === 'function') {
      for (const toast of added) {
        doc.ariaNotify(toast.message);
      }
      return;
    }

    const latestMessage = added[added.length - 1].message;
    setLiveAnnouncement('');
    const frameId = window.requestAnimationFrame(() => {
      setLiveAnnouncement(latestMessage);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [toasts]);

  const handleDismiss = (id: string) => {
    const index = toasts.findIndex((t) => t.id === id);
    const nextToast =
      index >= 0 ? toasts[index + 1] ?? toasts[index - 1] ?? null : null;

    removeToast(id);

    if (nextToast) {
      window.requestAnimationFrame(() => {
        dismissButtonsRef.current.get(nextToast.id)?.focus();
      });
    }
  };

  const toastItems = toasts.map((toast) => {
    const style = VARIANT_STYLES[toast.variant];
    const Icon = style.Icon;
    return (
      <div
        key={toast.id}
        className={`pointer-events-auto flex items-start gap-2.5 max-w-[min(360px,calc(100vw-2rem))] rounded-xl border ${style.border} bg-[#0c1018]/94 px-3.5 py-2.5 text-xs font-medium text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl motion-safe:transition-all`}
      >
        <Icon
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${style.iconClass}`}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 break-words leading-snug">
          {toast.message}
        </span>
        <button
          ref={(node) => {
            if (node) {
              dismissButtonsRef.current.set(toast.id, node);
            } else {
              dismissButtonsRef.current.delete(toast.id);
            }
          }}
          type="button"
          onClick={() => handleDismiss(toast.id)}
          aria-label="Dismiss notification"
          className="ml-1 shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-white/10 hover:text-slate-100 transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  });

  return (
    <div role="region" aria-label="Notifications">
      <div aria-live="polite" aria-atomic="true" className="visually-hidden">
        {liveAnnouncement}
      </div>

      {supportsNativePopover ? (
        <div
          ref={popoverRef}
          {...({ popover: 'manual' } as Record<string, string>)}
          className="mwg-toast-region"
        >
          {toastItems}
        </div>
      ) : (
        toasts.length > 0 && (
          <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 pointer-events-none">
            {toastItems}
          </div>
        )
      )}
    </div>
  );
}
