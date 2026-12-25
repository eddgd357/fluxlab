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

export function ToastContainer() {
  const toasts = useFluxStore((s) => s.toasts);
  const removeToast = useFluxStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-14 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none px-4"
    >
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        const Icon = style.Icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border ${style.border} bg-[#0c1018]/92 px-3.5 py-2 text-xs font-medium text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl`}
          >
            <Icon className={`h-3.5 w-3.5 shrink-0 ${style.iconClass}`} />
            <span className="max-w-[360px] truncate">{toast.message}</span>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              aria-label="Dismiss notification"
              className="ml-1 rounded-md p-0.5 text-slate-400 hover:bg-white/10 hover:text-slate-100 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
