import { AlertTriangle, CheckCircle2, Info, Lock, XCircle } from 'lucide-react';
import type { PaperPosition, TradeSide } from '../types/market';
import type { ExplanationStep, GoldExposureSummary } from '../utils/goldGuard';

interface GoldEntryLogicCardProps {
  title: string;
  summary: string;
  side: TradeSide;
  qualified: boolean;
  steps: ExplanationStep[];
  exposure: GoldExposureSummary;
  activePosition?: PaperPosition | null;
}

export function GoldEntryLogicCard({
  title,
  summary,
  side,
  qualified,
  steps,
  exposure,
  activePosition = null,
}: GoldEntryLogicCardProps) {
  const showActive = Boolean(activePosition);
  const effectiveSide = activePosition ? activePosition.side : side;
  const sideTone =
    effectiveSide === 'BUY'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-rose-600 dark:text-rose-400';

  const borderTone = showActive
    ? activePosition?.side === 'BUY'
      ? 'border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-500/5'
      : 'border-rose-500/40 bg-rose-50/40 dark:bg-rose-500/5'
    : qualified
      ? 'border-amber-500/45 bg-amber-50/40 dark:bg-amber-500/5'
      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]';

  return (
    <section
      aria-label="Gold entry logic explanation"
      className={`p-4 rounded-lg border space-y-3 ${borderTone}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Info className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
            <span>
              {showActive
                ? 'Active Trade · Entry Logic Recorded'
                : qualified
                  ? 'Triggered Entry Logic'
                  : 'Setup Logic Preview (Why Waiting / Blocked)'}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {showActive && activePosition
              ? `${activePosition.side} ${activePosition.contractLabel || activePosition.symbol} @ $${activePosition.entryPrice.toFixed(2)}`
              : title}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num shrink-0">
          <span className={`font-bold uppercase ${sideTone}`}>
            {showActive ? `ACTIVE ${effectiveSide}` : qualified ? `TRIGGER ${side}` : `${side} WATCH`}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
              exposure.hasConflict
                ? 'border-rose-500/50 text-rose-600 dark:text-rose-400'
                : exposure.count > 0
                  ? 'border-amber-500/40 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
            {exposure.count > 0 ? `Locked: ${exposure.activeSide}` : '1-Direction Lock'}
          </span>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
        {showActive && activePosition
          ? activePosition.reason ||
            `${activePosition.side} position opened at $${activePosition.entryPrice.toFixed(2)} (SL $${activePosition.stopLoss.toFixed(2)}, T1 $${activePosition.target1.toFixed(2)}, T2 $${activePosition.target2.toFixed(2)}).`
          : summary}
      </p>

      {!showActive && steps.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2 pt-1">
          {steps.map((step) => {
            const Icon =
              step.status === 'pass'
                ? CheckCircle2
                : step.status === 'warn'
                  ? AlertTriangle
                  : XCircle;
            const iconColor =
              step.status === 'pass'
                ? 'text-emerald-600 dark:text-emerald-400'
                : step.status === 'warn'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400';

            return (
              <div
                key={step.factor}
                className="p-2.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-[#0A101B]/70 space-y-1"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${iconColor}`} aria-hidden="true" />
                  <span>{step.factor}</span>
                </div>
                <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                  {step.detail}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
