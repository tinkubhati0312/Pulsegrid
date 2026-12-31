import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  BellPlus,
  CandlestickChart,
  Star,
} from 'lucide-react';
import type {
  SortDirection,
  SortField,
  StockQuote,
} from '../types/market';
import {
  formatPrice,
  formatSignedPct,
  formatVolume,
} from '../utils/indicators';

interface ScreenerTableProps {
  stocks: StockQuote[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  watchlist: Set<string>;
  onToggleWatchlist: (symbol: string) => void;
  onOpenAlertModal: (symbol: string) => void;
  onViewChart?: (symbol: string) => void;
  alertCountBySymbol: Map<string, number>;
  sortField: SortField;
  sortDirection: SortDirection;
  onSortChange: (field: SortField) => void;
  onResetFilters: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  compact?: boolean;
}

interface ColumnDef {
  field: SortField;
  label: string;
  align: 'left' | 'right';
}

const FULL_COLUMNS: ColumnDef[] = [
  { field: 'symbol', label: 'Symbol', align: 'left' },
  { field: 'price', label: 'LTP', align: 'right' },
  { field: 'changePct', label: 'Chg %', align: 'right' },
  { field: 'volume', label: 'Volume', align: 'right' },
  { field: 'relVolume', label: 'R-Vol', align: 'right' },
  { field: 'rFactor', label: 'R-Factor', align: 'right' },
  { field: 'rsi', label: 'RSI(14)', align: 'right' },
  { field: 'vwapDiffPct', label: 'vs VWAP', align: 'right' },
];

const COMPACT_COLUMNS: ColumnDef[] = [
  { field: 'symbol', label: 'Symbol', align: 'left' },
  { field: 'price', label: 'LTP', align: 'right' },
  { field: 'changePct', label: 'Chg %', align: 'right' },
  { field: 'relVolume', label: 'R-Vol', align: 'right' },
  { field: 'rFactor', label: 'R-Factor', align: 'right' },
  { field: 'rsi', label: 'RSI', align: 'right' },
];

export function ScreenerTable({
  stocks,
  selectedSymbol,
  onSelectSymbol,
  watchlist,
  onToggleWatchlist,
  onOpenAlertModal,
  onViewChart,
  alertCountBySymbol,
  sortField,
  sortDirection,
  onSortChange,
  onResetFilters,
  emptyTitle = 'No stocks match your current filters',
  emptyDescription = 'Adjust your search query, scanner preset, or threshold filters to see matching symbols.',
  compact = false,
}: ScreenerTableProps) {
  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 opacity-40" aria-hidden="true" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-500" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-500" aria-hidden="true" />
    );
  };

  if (stocks.length === 0) {
    return (
      <div className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg px-6 py-14 text-center shadow-2xs">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {emptyTitle}
        </p>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          {emptyDescription}
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
        >
          Reset Filters
        </button>
      </div>
    );
  }

  const activeColumns = compact ? COMPACT_COLUMNS : FULL_COLUMNS;

  return (
    <div className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden shadow-2xs">
      <div className="overflow-x-auto grid-scroll">
        <table
          className={`w-full text-left border-collapse ${
            compact ? 'min-w-[600px]' : 'min-w-[780px]'
          }`}
        >
          <thead>
            <tr className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0A101B]">
              <th className="w-8 px-2.5 py-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span className="sr-only">Watchlist</span>
              </th>
              {activeColumns.map((col) => (
                <th
                  key={col.field}
                  scope="col"
                  className={`px-2.5 py-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSortChange(col.field)}
                    className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap ${
                      col.align === 'right' ? 'flex-row-reverse' : ''
                    }`}
                  >
                    <span>{col.label}</span>
                    {renderSortIcon(col.field)}
                  </button>
                </th>
              ))}
              <th
                scope="col"
                className="px-3 py-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Signal
              </th>
              <th
                scope="col"
                className="px-3 py-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 text-right whitespace-nowrap"
              >
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {stocks.map((stock) => {
              const isSelected = stock.symbol === selectedSymbol;
              const isStarred = watchlist.has(stock.symbol);
              const isUp = stock.changePct >= 0;
              const alertCount = alertCountBySymbol.get(stock.symbol) ?? 0;
              const flashClass =
                stock.tickDir === 'up'
                  ? 'flash-up'
                  : stock.tickDir === 'down'
                    ? 'flash-down'
                    : '';

              return (
                <tr
                  key={stock.symbol}
                  className={`transition-colors ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-500/12'
                      : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/35'
                  }`}
                >
                  <td className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(stock.symbol)}
                      aria-label={
                        isStarred
                          ? `Remove ${stock.symbol} from watchlist`
                          : `Add ${stock.symbol} to watchlist`
                      }
                      className={`p-1 rounded transition-colors ${
                        isStarred
                          ? 'text-amber-500'
                          : 'text-slate-300 dark:text-slate-600 hover:text-amber-500'
                      }`}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        fill={isStarred ? 'currentColor' : 'none'}
                      />
                    </button>
                  </td>
                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSymbol(stock.symbol);
                        onViewChart?.(stock.symbol);
                      }}
                      className="text-left group"
                    >
                      <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {stock.symbol}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[116px]">
                        {stock.sector}
                      </div>
                    </button>
                  </td>
                  <td
                    className={`px-2.5 py-2.5 text-right font-mono-num text-[13px] font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap ${flashClass}`}
                  >
                    {formatPrice(stock.price, stock.market)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-mono-num text-[13px] font-medium whitespace-nowrap">
                    <span
                      className={`inline-flex items-center justify-end gap-0.5 ${
                        isUp
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isUp ? (
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {formatSignedPct(stock.changePct)}
                    </span>
                  </td>
                  {!compact && (
                    <td className="px-2.5 py-2.5 text-right font-mono-num text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatVolume(stock.volume)}
                    </td>
                  )}
                  <td
                    className={`px-2.5 py-2.5 text-right font-mono-num text-xs font-medium whitespace-nowrap ${
                      stock.relVolume >= 1.8
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stock.relVolume.toFixed(2)}x
                  </td>
                  <td
                    className={`px-2.5 py-2.5 text-right font-mono-num text-xs font-medium whitespace-nowrap ${
                      stock.rFactor >= 3.2
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stock.rFactor.toFixed(2)}
                  </td>
                  <td
                    className={`px-2.5 py-2.5 text-right font-mono-num text-xs whitespace-nowrap ${
                      stock.rsi >= 70
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : stock.rsi <= 32
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stock.rsi.toFixed(1)}
                  </td>
                  {!compact && (
                    <td
                      className={`px-2.5 py-2.5 text-right font-mono-num text-xs whitespace-nowrap ${
                        stock.vwapDiffPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedPct(stock.vwapDiffPct)}
                    </td>
                  )}
                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <span
                      className={`text-xs font-medium ${
                        stock.signal === 'Volume Breakout' ||
                        stock.signal === 'VWAP Reclaim'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : stock.signal === 'Support Breakdown' ||
                              stock.signal === 'RSI Overbought'
                            ? 'text-rose-600 dark:text-rose-400'
                            : stock.signal === 'Strong Momentum' ||
                                stock.signal === 'RSI Oversold'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {stock.signal}
                    </span>
                  </td>
                  <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1">
                      {onViewChart && (
                        <button
                          type="button"
                          onClick={() => onViewChart(stock.symbol)}
                          aria-label={`Open ${stock.symbol} chart in TradingView`}
                          title={`Open ${stock.symbol} in TradingView Charts`}
                          className="inline-flex items-center p-1 rounded text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <CandlestickChart className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenAlertModal(stock.symbol)}
                        aria-label={`Set alert for ${stock.symbol}`}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors ${
                          alertCount > 0
                            ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-500/10'
                            : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <BellPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        {alertCount > 0 && (
                          <span className="font-mono-num">{alertCount}</span>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
