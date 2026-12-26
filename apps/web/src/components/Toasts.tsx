import { CheckCircle2, AlertTriangle, Info, XCircle, X } from "lucide-react";
import { useAppStore } from "../store/useAppStore";

const styleMap = {
  info: "border-cyan-500/40 bg-slate-900/95 text-cyan-100",
  success: "border-emerald-500/40 bg-slate-900/95 text-emerald-100",
  warning: "border-amber-500/40 bg-slate-900/95 text-amber-100",
  error: "border-rose-500/40 bg-slate-900/95 text-rose-100",
};

const iconMap = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => {
        const Icon = iconMap[t.level];
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-md text-sm ${styleMap[t.level]}`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" />
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              onClick={() => dismiss(t.id)}
              className="opacity-60 hover:opacity-100 transition cursor-pointer"
              aria-label="Закрыть"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
