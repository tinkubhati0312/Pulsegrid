import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { MarketIndex, StockQuote } from '../types/market';
import { formatSignedPct } from '../utils/indicators';

interface MarketPulseStripProps {
  indices: MarketIndex[];
  stocks: StockQuote[];
}

export function MarketPulseStrip({ indices, stocks }: MarketPulseStripProps) {
  const advances = stocks.filter((s) => s.changePct >= 0).length;
  const declines = stocks.length - advances;
  const advPct = stocks.length > 0 ? (advances / stocks.length) * 100 : 50;

  return (
    <section
      aria-label="Market indices and breadth"
      className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] rounded-lg shadow-2xs divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800/80"
    >
      {indices.map((idx) => {
        const up = idx.change >= 0;
        const flashClass =
          idx.tickDir === 'up'
            ? 'flash-up'
            : idx.tickDir === 'down'
              ? 'flash-down'
              : '';
        return (
          <div
            key={idx.id}
            className={`px-4 py-3 flex flex-col justify-between min-w-0 transition-colors ${flashClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                {idx.name}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-mono-num font-medium shrink-0 ${
                  up
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {up ? (
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {formatSignedPct(idx.changePct)}
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-base font-semibold font-mono-num text-slate-900 dark:text-slate-100 tracking-tight">
                {idx.value.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                {idx.change >= 0 ? '+' : ''}
                {idx.change.toFixed(2)}
              </span>
            </div>
          </div>
        );
      })}

      {/* Market Breadth block */}
      <div className="col-span-2 lg:col-span-1 px-4 py-3 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-500 dark:text-slate-400">
            Market Breadth
          </span>
          <span className="font-mono-num text-slate-700 dark:text-slate-300">
            {advances} / {declines}
          </span>
        </div>
        <div className="mt-2">
          <div
            className="h-2 w-full rounded-sm overflow-hidden bg-rose-500/30 flex"
            role="progressbar"
            aria-label="Advancing versus declining stocks"
            aria-valuenow={advances}
            aria-valuemin={0}
            aria-valuemax={stocks.length}
          >
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${advPct}%` }}
            />
            <div
              className="h-full bg-rose-500 transition-all duration-300"
              style={{ width: `${100 - advPct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono-num">
            <span className="text-emerald-600 dark:text-emerald-400">
              {advances} Advances
            </span>
            <span className="text-rose-600 dark:text-rose-400">
              {declines} Declines
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
