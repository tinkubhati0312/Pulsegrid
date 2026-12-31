import { useEffect, useRef, useState } from 'react';
import { BellPlus, ExternalLink, Loader2, Search, X } from 'lucide-react';
import {
  TRADINGVIEW_INTERVALS,
  TRADINGVIEW_QUICK_PRESETS,
  sanitizeTradingViewSymbolInput,
  type TradingViewInterval,
  type TradingViewSymbolResult,
} from '../utils/tradingView';

interface TradingViewChartPanelProps {
  symbol: string;
  onSelectSymbol: (tvSymbol: string) => void;
  interval: TradingViewInterval;
  onIntervalChange: (interval: TradingViewInterval) => void;
  isDark: boolean;
  onOpenAlertModal?: () => void;
}

const SEARCH_ASSET_TYPES: { id: string; label: string }[] = [
  { id: '', label: 'All' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'forex', label: 'Forex' },
  { id: 'stock', label: 'Stocks' },
  { id: 'futures', label: 'Futures' },
  { id: 'index', label: 'Indices' },
];

export function TradingViewChartPanel({
  symbol,
  onSelectSymbol,
  interval,
  onIntervalChange,
  isDark,
  onOpenAlertModal,
}: TradingViewChartPanelProps) {
  const widgetHostRef = useRef<HTMLDivElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState('');
  const [searchType, setSearchType] = useState('');
  const [results, setResults] = useState<TradingViewSymbolResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Close dropdown when clicking outside
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  // Debounced TradingView global symbol search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/tradingview/search?q=${encodeURIComponent(trimmed)}&type=${encodeURIComponent(searchType)}`,
        );
        const payload = (await res.json()) as {
          results?: TradingViewSymbolResult[];
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok) {
          setResults([]);
          setSearchError(payload.error ?? 'Search unavailable');
        } else {
          setResults(Array.isArray(payload.results) ? payload.results : []);
          setActiveIndex(0);
          setSearchError(null);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
          setSearchError('Unable to reach TradingView symbol search');
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, searchType]);

  // Mount / refresh official TradingView Advanced Real-Time Chart widget
  useEffect(() => {
    const host = widgetHostRef.current;
    if (!host) return;
    host.innerHTML = '';

    const widgetSlot = document.createElement('div');
    widgetSlot.className = 'tradingview-widget-container__widget w-full h-full';
    host.appendChild(widgetSlot);

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.text = JSON.stringify({
      autosize: true,
      width: '100%',
      height: '100%',
      symbol,
      interval,
      timezone: 'Etc/UTC',
      theme: isDark ? 'dark' : 'light',
      style: '1',
      locale: 'en',
      allow_symbol_change: true,
      hide_top_toolbar: false,
      hide_side_toolbar: false,
      withdateranges: true,
      details: false,
      hotlist: false,
      calendar: false,
      backgroundColor: isDark ? '#0B111E' : '#FFFFFF',
      gridColor: isDark ? 'rgba(30, 41, 59, 0.5)' : 'rgba(226, 232, 240, 0.7)',
      support_host: 'https://www.tradingview.com',
    });
    host.appendChild(script);

    return () => {
      host.innerHTML = '';
    };
  }, [symbol, interval, isDark]);

  const chooseResult = (tvSym: string) => {
    const clean = sanitizeTradingViewSymbolInput(tvSym);
    if (!clean) return;
    onSelectSymbol(clean);
    setDropdownOpen(false);
    setQuery('');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (dropdownOpen && results[activeIndex]) {
      chooseResult(results[activeIndex].tvSymbol);
      return;
    }
    const direct = sanitizeTradingViewSymbolInput(query);
    if (direct) {
      chooseResult(direct);
    }
  };

  return (
    <section
      aria-label="TradingView interactive chart workspace"
      className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden shadow-2xs flex flex-col"
    >
      {/* Top TradingView Search & Controls Header */}
      <div className="p-3.5 border-b border-slate-200/80 dark:border-slate-800/80 space-y-3 shrink-0">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Active TradingView Symbol + Interval Switcher */}
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                TradingView Live Chart
              </div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white font-mono-num">
                  {symbol}
                </h2>
                <a
                  href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  TradingView
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>

            <div
              role="group"
              aria-label="Chart timeframe"
              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-100/80 dark:bg-[#0A101B] p-0.5"
            >
              {TRADINGVIEW_INTERVALS.map((tf) => {
                const active = interval === tf.id;
                return (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => onIntervalChange(tf.id)}
                    aria-pressed={active}
                    className={`px-2 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tf.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Any TradingView Symbol */}
          <div className="flex flex-wrap items-center gap-2 flex-1 xl:max-w-[620px] xl:justify-end">
            <div ref={searchBoxRef} className="relative flex-1 min-w-[260px]">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    role="searchbox"
                    inputMode="search"
                    value={query}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setDropdownOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (!dropdownOpen || results.length === 0) return;
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setActiveIndex((prev) => Math.min(results.length - 1, prev + 1));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActiveIndex((prev) => Math.max(0, prev - 1));
                      } else if (e.key === 'Escape') {
                        setDropdownOpen(false);
                      }
                    }}
                    placeholder="Search any TradingView symbol (XAUUSD, BTCUSDT.P, RELIANCE, NVDA, EURUSD...)"
                    aria-label="Search any TradingView symbol"
                    className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setResults([]);
                      }}
                      aria-label="Clear symbol search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={searchType}
                  onChange={(e) => setSearchType(e.target.value)}
                  aria-label="Filter TradingView search by asset class"
                  className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0A101B] text-slate-700 dark:text-slate-200"
                >
                  {SEARCH_ASSET_TYPES.map((t) => (
                    <option key={t.id || 'all'} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>

                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Load Chart
                </button>
              </form>

              {/* Live Search Autocomplete Results */}
              {dropdownOpen && query.trim().length > 0 && (
                <div
                  role="listbox"
                  aria-label="TradingView symbol suggestions"
                  className="absolute z-40 left-0 right-0 mt-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1725] shadow-xl max-h-80 overflow-y-auto grid-scroll divide-y divide-slate-100 dark:divide-slate-800/80"
                >
                  {searching && (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" aria-hidden="true" />
                      Searching TradingView directory...
                    </div>
                  )}

                  {!searching && searchError && (
                    <div className="px-3 py-2.5 text-xs text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
                      <span>{searchError}</span>
                      <button
                        type="button"
                        onClick={() => chooseResult(query)}
                        className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                      >
                        Load &quot;{query.toUpperCase()}&quot; directly
                      </button>
                    </div>
                  )}

                  {!searching && !searchError && results.length === 0 && (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                      <span>No matching symbols returned.</span>
                      <button
                        type="button"
                        onClick={() => chooseResult(query)}
                        className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                      >
                        Open &quot;{query.toUpperCase()}&quot; anyway
                      </button>
                    </div>
                  )}

                  {results.map((item, idx) => (
                    <button
                      key={`${item.tvSymbol}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={idx === activeIndex}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => chooseResult(item.tvSymbol)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors ${
                        idx === activeIndex
                          ? 'bg-blue-50 dark:bg-blue-500/15'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold font-mono-num text-slate-900 dark:text-white">
                            {item.tvSymbol}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            {item.type}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.description}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {item.exchange}
                        </span>
                        {item.currency && (
                          <div className="text-[10px] font-mono-num text-slate-400">
                            {item.currency}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {onOpenAlertModal && (
              <button
                type="button"
                onClick={onOpenAlertModal}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-700 dark:text-slate-200 hover:border-amber-500/60 transition-colors whitespace-nowrap shrink-0"
              >
                <BellPlus className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                Set Alert
              </button>
            )}
          </div>
        </div>

        {/* Quick Global TradingView Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            Quick Jump:
          </span>
          {TRADINGVIEW_QUICK_PRESETS.map((preset) => {
            const active = symbol === preset.tvSymbol;
            return (
              <button
                key={preset.tvSymbol}
                type="button"
                onClick={() => onSelectSymbol(preset.tvSymbol)}
                aria-pressed={active}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-[#0A101B] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200/80 dark:border-slate-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TradingView Widget Viewport — definite height wrapper prevents iframe 150px collapse */}
      <div className="relative w-full h-[660px] min-h-[600px] shrink-0">
        <div
          ref={widgetHostRef}
          data-testid="tradingview-chart-host"
          className="tradingview-widget-container absolute inset-0 w-full h-full [&>iframe]:!w-full [&>iframe]:!h-full [&>iframe]:block"
        />
      </div>
    </section>
  );
}
