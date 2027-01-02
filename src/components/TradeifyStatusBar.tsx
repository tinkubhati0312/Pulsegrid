import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { TradeifyStage, TradeifyStatusSnapshot } from '../utils/tradeifyRules';
import { TRADEIFY_METALS_LEVERAGE, TRADEIFY_STAGE_SPECS } from '../utils/tradeifyRules';

interface TradeifyStatusBarProps {
  status: TradeifyStatusSnapshot;
  onChangeStage: (stage: TradeifyStage) => void;
  softDailyLossGuard: boolean;
  maxDailyLossPct: number;
  maxSpreadUsd: number;
  cooldownMinutes: number;
}

function fmtMoney(v: number): string {
  const sign = v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function TradeifyStatusBar({
  status,
  onChangeStage,
  softDailyLossGuard,
  maxDailyLossPct,
  maxSpreadUsd,
  cooldownMinutes,
}: TradeifyStatusBarProps) {
  const { spec } = status;
  const ddColor = status.ddBreached
    ? 'bg-rose-500'
    : status.ddSafetyHalted
      ? 'bg-rose-500'
      : status.ddUsedPct >= 65
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const stages: TradeifyStage[] = ['phase1', 'phase2', 'funded'];

  return (
    <section
      aria-label="Tradeify CFD 25K 2-Step Lite Rules and Status"
      className="rounded-lg border border-amber-500/30 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Top strip: Program title + Stage switcher */}
      <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-amber-500/[0.04] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {status.ddBreached || status.ddSafetyHalted || status.weekendCutoff.blockNewEntries ? (
            <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
          )}
          <span className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
            Tradeify FX CFD · $25K 2-Step Lite
          </span>
          <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
            Metals 1:{TRADEIFY_METALS_LEVERAGE} · Static 4% DD · Official Daily Limit: None
          </span>
        </div>

        <div
          role="group"
          aria-label="Tradeify evaluation stage"
          className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
        >
          {stages.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => onChangeStage(st)}
              aria-pressed={status.stage === st}
              className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                status.stage === st
                  ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {TRADEIFY_STAGE_SPECS[st].shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Live Metrics Grid */}
      <div className="p-3.5 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        {/* Equity / Balance */}
        <div className="p-2.5 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C]">
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">Live Equity / Balance</div>
          <div className="mt-0.5 text-sm font-bold font-mono-num text-slate-900 dark:text-white">
            {fmtMoney(status.equity)}
          </div>
          <div className="mt-0.5 text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400">
            Bal {fmtMoney(status.balance)} · Float{' '}
            <span
              className={
                status.unrealizedPnL > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : status.unrealizedPnL < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : ''
              }
            >
              {status.unrealizedPnL >= 0 ? '+' : ''}
              {fmtMoney(status.unrealizedPnL)}
            </span>
          </div>
        </div>

        {/* Static 4% Drawdown Floor */}
        <div className="p-2.5 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C]">
          <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
            <span>Static 4% Max Loss</span>
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {status.ddUsedPct.toFixed(1)}%
            </span>
          </div>
          <div className="mt-0.5 text-sm font-bold font-mono-num text-slate-900 dark:text-white">
            {fmtMoney(status.ddRemainingUsd)}{' '}
            <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">left</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div className={`h-full ${ddColor} transition-all`} style={{ width: `${Math.min(100, status.ddUsedPct)}%` }} />
          </div>
          <div className="mt-1 text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
            Floor {fmtMoney(status.staticFloor)} · Halt {fmtMoney(status.safetyFloor)}
          </div>
        </div>

        {/* Profit Target / Funded Stage */}
        <div className="p-2.5 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C]">
          <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
            <span>{spec.profitTargetUsd ? `${spec.shortLabel} Target (${spec.profitTargetPct}%)` : 'Funded Stage'}</span>
            {status.targetMet && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />}
          </div>
          {spec.profitTargetUsd ? (
            <>
              <div
                className={`mt-0.5 text-sm font-bold font-mono-num ${
                  status.targetProgressUsd >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {status.targetProgressUsd >= 0 ? '+' : ''}
                {fmtMoney(status.targetProgressUsd)}{' '}
                <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">
                  / {fmtMoney(spec.profitTargetUsd)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all"
                  style={{ width: `${Math.min(100, status.targetProgressPct)}%` }}
                />
              </div>
            </>
          ) : (
            <div className="mt-0.5 text-sm font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
              {spec.profitSplitLabel}
            </div>
          )}
          <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
            {spec.payoutFrequency} · Min days: None
          </div>
        </div>

        {/* 50% Consistency + News & Weekend Rule */}
        <div className="p-2.5 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C]">
          <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
            <span>{spec.consistencyRulePct ? '50% Best-Day Rule' : 'Funded News Rule'}</span>
            {status.consistencyNeedsMoreProfit && (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            )}
          </div>
          {spec.consistencyRulePct ? (
            <>
              <div
                className={`mt-0.5 text-sm font-bold font-mono-num ${
                  status.consistencyNeedsMoreProfit
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {status.consistencyPct.toFixed(1)}%{' '}
                <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">
                  (max 50%)
                </span>
              </div>
              <div className="mt-0.5 text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                Best {fmtMoney(status.bestDayProfitUsd)} · Day cap {fmtMoney(spec.consistencyDayCapUsd ?? 0)}
              </div>
            </>
          ) : (
            <>
              <div className="mt-0.5 text-sm font-bold text-amber-600 dark:text-amber-400">
                ±5 min Restricted
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                No consistency rule in Funded
              </div>
            </>
          )}
          <div className="mt-0.5 text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
            Sprd ≤${maxSpreadUsd.toFixed(2)} · CD {cooldownMinutes}m ·{' '}
            {softDailyLossGuard ? `Soft -${maxDailyLossPct}%` : 'Daily: No limit'}
          </div>
        </div>
      </div>

      {/* Conditional Safety Alerts */}
      {(status.ddBreached || status.ddSafetyHalted || status.weekendCutoff.blockNewEntries || status.consistencyDayCapHit) && (
        <div className="px-4 py-2 border-t border-slate-200/80 dark:border-slate-800/80 bg-rose-500/[0.06] text-[11px] font-medium text-rose-700 dark:text-rose-300 flex flex-wrap items-center gap-x-4 gap-y-1">
          {status.ddBreached && (
            <span>HARD BREACH: Equity hit static 4% floor ({fmtMoney(status.staticFloor)}).</span>
          )}
          {!status.ddBreached && status.ddSafetyHalted && (
            <span>SAFETY HALT: Equity within ${Math.round(status.safetyFloor - status.staticFloor)} of static floor — new auto entries blocked.</span>
          )}
          {status.weekendCutoff.blockNewEntries && (
            <span>WEEKEND GUARD: {status.weekendCutoff.reason}</span>
          )}
          {status.consistencyDayCapHit && spec.consistencyDayCapUsd && (
            <span className="text-amber-700 dark:text-amber-300">
              CONSISTENCY CAP: Today hit {fmtMoney(spec.consistencyDayCapUsd)} (50% of {spec.shortLabel} target) — pause entries until tomorrow to pass cleanly.
            </span>
          )}
        </div>
      )}
    </section>
  );
}
