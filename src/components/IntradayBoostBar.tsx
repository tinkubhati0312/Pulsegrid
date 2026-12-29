import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { StockQuote } from '../types/market';
import { formatPrice, formatSignedPct } from '../utils/indicators';

interface IntradayBoostBarProps {
  stocks: StockQuote[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
}

/**
 * TradeFinder / StockMojo style Intraday Boost split panel.
 * Always surfaces the highest R-Factor qualifying Bullish and Bearish stocks.
 */
export function IntradayBoostBar({
  stocks,
  selectedSymbol,
  onSelectSymbol,
}: IntradayBoostBarProps) {
  const bullish = [...stocks]
    .filter((s) => s.changePct > 0)
    .sort((a, b) => b.rFactor - a.rFactor || b.changePct - a.changePct)
    .slice(0, 5);

  const bearish = [...stocks]
    .filter((s) => s.changePct < 0)
    .sort((a, b) => b.rFactor - a.rFactor || a.changePct - b.changePct)
    .slice(0, 5);

  const maxRFactor = Math.max(
    1,
    ...[...bullish, ...bearish].map((s) => s.rFactor),
  );

  const renderList = (
    title: string,
    subtitle: string,
    items: StockQuote[],
    isBull: boolean,
  ) => (
    <div className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden shadow-2xs">
      <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0A101B] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {isBull ? (
            <ArrowUpRight className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowDownRight className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
          )}
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {title}
          </h3>
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          {subtitle}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400 text-center">
          No {isBull ? 'advancing' : 'declining'} symbols currently in this market.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {items.map((stock) => {
            const active = stock.symbol === selectedSymbol;
            const barPct = Math.max(12, Math.round((stock.rFactor / maxRFactor) * 100));
            return (
              <button
                key={stock.symbol}
                type="button"
                onClick={() => onSelectSymbol(stock.symbol)}
                className={`w-full px-4 py-2 flex items-center gap-3 text-left transition-colors ${
                  active
                    ? 'bg-blue-50/80 dark:bg-blue-500/12'
                    : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/35'
                }`}
              >
                <div className="w-24 shrink-0 min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {stock.symbol}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                    {stock.sector}
                  </div>
                </div>

                {/* Relative R-Factor strength bar */}
                <div className="flex-1 min-w-[64px]">
                  <div className="flex items-center justify-between text-[10.5px] font-mono-num mb-1">
                    <span className="text-slate-500 dark:text-slate-400">
                      R-Fac <strong className="text-blue-600 dark:text-blue-400">{stock.rFactor.toFixed(2)}</strong>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {stock.relVolume.toFixed(2)}x
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        isBull ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>

                <div className="w-20 text-right font-mono-num shrink-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {formatPrice(stock.price, stock.market)}
                  </div>
                  <div
                    className={`text-[11px] font-medium ${
                      isBull
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatSignedPct(stock.changePct)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-label="Intraday boost R-Factor leaders"
      className="grid grid-cols-1 lg:grid-cols-2 gap-4"
    >
      {renderList(
        'Intraday Boost · Bullish R-Factor Leaders',
        'Top 5 advancing by R-Factor',
        bullish,
        true,
      )}
      {renderList(
        'Intraday Boost · Bearish R-Factor Movers',
        'Top 5 declining by R-Factor',
        bearish,
        false,
      )}
    </section>
  );
}
