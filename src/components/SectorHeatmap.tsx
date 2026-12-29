import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { SectorStat } from '../types/market';
import { formatSignedPct, formatVolume } from '../utils/indicators';

interface SectorHeatmapProps {
  stats: SectorStat[];
  onSelectSector: (sector: string) => void;
}

export function SectorHeatmap({ stats, onSelectSector }: SectorHeatmapProps) {
  const maxAbs = Math.max(
    1,
    ...stats.map((s) => Math.abs(s.avgChangePct)),
  );

  return (
    <section aria-label="Sector performance heatmap" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Sector Scope
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Relative intraday strength across sectors. Select any sector to filter the screener.
          </p>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
          {stats.length} sectors tracked
        </span>
      </div>

      <div
        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${
          stats.length >= 9 ? 'xl:grid-cols-5' : ''
        } gap-4`}
      >
        {stats.map((stat) => {
          const isUp = stat.avgChangePct >= 0;
          const intensity = Math.min(1, Math.abs(stat.avgChangePct) / maxAbs);
          const barWidth = Math.max(8, Math.round(intensity * 100));
          const advRatio =
            stat.stockCount > 0 ? (stat.advances / stat.stockCount) * 100 : 50;

          return (
            <button
              key={stat.sector}
              type="button"
              onClick={() => onSelectSector(stat.sector)}
              className="text-left p-5 rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors group shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {stat.sector}
                  </h3>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {stat.stockCount} {stat.stockCount === 1 ? 'stock' : 'stocks'} · RF {stat.avgRFactor.toFixed(2)}
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-0.5 text-base font-bold font-mono-num shrink-0 ${
                    isUp
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isUp ? (
                    <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
                  )}
                  {formatSignedPct(stat.avgChangePct)}
                </span>
              </div>

              {/* Magnitude bar */}
              <div className="mt-4 h-1.5 w-full rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    isUp ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>

              {/* Breadth + volume metadata */}
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-mono-num">
                  {stat.advances} Adv / {stat.declines} Dec ({Math.round(advRatio)}%)
                </span>
                <span className="text-slate-500 dark:text-slate-400 font-mono-num">
                  Vol {formatVolume(stat.totalVolume)}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono-num">
                <span className="text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                  Top: {stat.topGainer.symbol} {formatSignedPct(stat.topGainer.changePct)}
                </span>
                {stat.topLaggard.symbol !== stat.topGainer.symbol && (
                  <span className="text-rose-600 dark:text-rose-400 whitespace-nowrap">
                    Lag: {stat.topLaggard.symbol} {formatSignedPct(stat.topLaggard.changePct)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
