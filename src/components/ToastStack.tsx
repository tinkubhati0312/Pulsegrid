import { BellRing, X } from 'lucide-react';
import type { AlertEvent } from '../types/market';
import { formatTimeShort } from '../utils/indicators';

interface ToastStackProps {
  toasts: AlertEvent[];
  onDismiss: (id: string) => void;
  onViewChart: (symbol: string) => void;
}

export function ToastStack({ toasts, onDismiss, onViewChart }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col-reverse gap-2 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none"
      aria-live="polite"
      aria-label="Live alert notifications"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="toast-enter pointer-events-auto rounded-lg border border-amber-500/50 bg-white dark:bg-[#0F1725] shadow-lg p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 text-amber-500 shrink-0">
              <BellRing className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {toast.isTest ? 'Test Alert Triggered' : 'Alert Triggered'}
                </span>
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  {formatTimeShort(toast.timestamp)}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {toast.message}
              </p>
              <div className="mt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onViewChart(toast.symbol);
                    onDismiss(toast.id);
                  }}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  View Chart
                </button>
                <button
                  type="button"
                  onClick={() => onDismiss(toast.id)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Dismiss
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={`Dismiss alert for ${toast.symbol}`}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
