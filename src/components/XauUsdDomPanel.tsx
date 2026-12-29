import { useMemo } from 'react';
import { Layers } from 'lucide-react';
import type { GoldOrderBook, GoldVenueCode } from '../types/market';
import { computeDomWallStats } from '../utils/xauusdAutoTrader';

interface XauUsdDomPanelProps {
  orderBook: GoldOrderBook | null;
  venue: GoldVenueCode;
  onVenueChange?: (venue: GoldVenueCode) => void;
  isDark?: boolean;
  compact?: boolean;
  loading?: boolean;
  instrumentLabel?: string;
  unitLabel?: string;
}

const DOM_VENUES: { id: GoldVenueCode; label: string }[] = [
  { id: 'okx_xau', label: 'XAU Perp (10L)' },
  { id: 'binance', label: 'PAXG' },
  { id: 'kraken', label: 'Kraken' },
  { id: 'okx', label: 'XAUT' },
];

export function XauUsdDomPanel({
  orderBook,
  venue,
  onVenueChange,
  isDark = true,
  compact = false,
  loading = false,
  instrumentLabel = 'XAU/USD',
  unitLabel = 'oz',
}: XauUsdDomPanelProps) {
  const stats = useMemo(() => computeDomWallStats(orderBook), [orderBook]);

  const maxCumQty = useMemo(() => {
    if (!orderBook) return 1;
    return Math.max(
      0.0001,
      ...orderBook.bids.map((b) => b.totalQty),
      ...orderBook.asks.map((a) => a.totalQty),
    );
  }, [orderBook]);

  const hasRows = Boolean(
    orderBook && (orderBook.bids.length > 0 || orderBook.asks.length > 0),
  );
  const depthCount = orderBook?.depthLevels ?? orderBook?.bids.length ?? 5;
  const bidWallPrice = stats.strongestBidWall?.price ?? null;
  const askWallPrice = stats.strongestAskWall?.price ?? null;
  const showOrdCol = stats.hasOrderCounts;

  const signalColor =
    stats.domSignal === 'Strong Buy' || stats.domSignal === 'Buy Edge'
      ? 'text-emerald-600 dark:text-emerald-400'
      : stats.domSignal === 'Strong Sell' || stats.domSignal === 'Sell Edge'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-slate-500 dark:text-slate-400';

  return (
    <section
      aria-label={`Live ${instrumentLabel} order book depth of market`}
      className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-4 flex flex-col gap-3 h-full shadow-2xs"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
            <span>{depthCount}-Layer {instrumentLabel} DOM</span>
          </h3>
          <p className="text-[11px] text-slate-400 truncate">
            {orderBook
              ? `${orderBook.venueName} · ${orderBook.pairLabel}`
              : 'Connecting to live order book...'}
          </p>
        </div>

        <span className={`text-[11px] font-bold font-mono-num whitespace-nowrap ${signalColor}`}>
          {stats.domSignal} · {stats.bidAskRatio.toFixed(2)}×
        </span>
      </div>

      {/* Optional Venue Switcher */}
      {onVenueChange && (
        <div
          role="group"
          aria-label="XAUUSD order book venue"
          className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-100/80 dark:bg-[#0A101B] self-start"
        >
          {DOM_VENUES.map((v) => {
            const active = venue === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => onVenueChange(v.id)}
                aria-pressed={active}
                className={`px-2 py-0.5 rounded text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {v.label}
              </button>
            );
          })}
        </div>
      )}

      {!hasRows ? (
        <div className="flex-1 min-h-[220px] flex items-center justify-center text-xs text-slate-400">
          {loading
            ? `Loading live ${instrumentLabel} order book...`
            : 'Order book temporarily unavailable — try refreshing.'}
        </div>
      ) : (
        <>
          {/* Bid / Ask Pressure Bar */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-mono-num mb-1">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                Bids {stats.buyPressurePct.toFixed(1)}% ({stats.totalBidOz.toFixed(2)} {unitLabel})
              </span>
              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                Asks {(100 - stats.buyPressurePct).toFixed(1)}% ({stats.totalAskOz.toFixed(2)} {unitLabel})
              </span>
            </div>
            <svg
              viewBox="0 0 100 6"
              preserveAspectRatio="none"
              className="w-full h-2 rounded-sm overflow-hidden block"
              aria-hidden="true"
            >
              <rect x={0} y={0} width={100} height={6} fill="#ef4444" />
              <rect x={0} y={0} width={stats.buyPressurePct} height={6} fill="#10b981" />
            </svg>
          </div>

          {/* Side-by-Side Depth Ladder */}
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
            {/* Bids */}
            <div>
              <div className="flex justify-between text-[10px] uppercase text-slate-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                <span>{showOrdCol ? `Ord · ${unitLabel}` : `Qty (${unitLabel})`}</span>
                <span>Bid</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {orderBook!.bids.map((b) => {
                  const pct = Math.max(5, Math.round((b.totalQty / maxCumQty) * 100));
                  const isWall = bidWallPrice !== null && b.price === bidWallPrice && b.qty > 0;
                  return (
                    <div
                      key={`xb-${b.level}`}
                      className={`relative ${compact ? 'py-1' : 'py-1'} px-1 flex items-center justify-between overflow-hidden ${
                        isWall ? 'font-bold' : ''
                      }`}
                    >
                      <svg
                        viewBox="0 0 100 22"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <rect
                          x={100 - pct}
                          y={0}
                          width={pct}
                          height={22}
                          fill={
                            isWall
                              ? isDark
                                ? 'rgba(16,185,129,0.28)'
                                : 'rgba(16,185,129,0.22)'
                              : isDark
                                ? 'rgba(16,185,129,0.14)'
                                : 'rgba(16,185,129,0.11)'
                          }
                        />
                      </svg>
                      <span className="relative text-slate-700 dark:text-slate-300 truncate">
                        {showOrdCol && b.orderCount !== null ? (
                          <span className="text-[10px] text-slate-400 mr-1">{b.orderCount}</span>
                        ) : null}
                        {b.qty.toFixed(b.qty >= 10 ? 2 : 3)}
                      </span>
                      <span className="relative font-semibold text-emerald-600 dark:text-emerald-400">
                        {b.price.toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Asks */}
            <div>
              <div className="flex justify-between text-[10px] uppercase text-slate-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                <span>Ask</span>
                <span>{showOrdCol ? `${unitLabel} · Ord` : `Qty (${unitLabel})`}</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {orderBook!.asks.map((a) => {
                  const pct = Math.max(5, Math.round((a.totalQty / maxCumQty) * 100));
                  const isWall = askWallPrice !== null && a.price === askWallPrice && a.qty > 0;
                  return (
                    <div
                      key={`xa-${a.level}`}
                      className={`relative ${compact ? 'py-1' : 'py-1'} px-1 flex items-center justify-between overflow-hidden ${
                        isWall ? 'font-bold' : ''
                      }`}
                    >
                      <svg
                        viewBox="0 0 100 22"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <rect
                          x={0}
                          y={0}
                          width={pct}
                          height={22}
                          fill={
                            isWall
                              ? isDark
                                ? 'rgba(239,68,68,0.28)'
                                : 'rgba(239,68,68,0.22)'
                              : isDark
                                ? 'rgba(239,68,68,0.14)'
                                : 'rgba(239,68,68,0.11)'
                          }
                        />
                      </svg>
                      <span className="relative font-semibold text-rose-600 dark:text-rose-400">
                        {a.price.toFixed(2)}
                      </span>
                      <span className="relative text-slate-700 dark:text-slate-300 truncate">
                        {a.qty.toFixed(a.qty >= 10 ? 2 : 3)}
                        {showOrdCol && a.orderCount !== null ? (
                          <span className="text-[10px] text-slate-400 ml-1">{a.orderCount}</span>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Strongest Bid & Ask Wall Callouts */}
          <div className="mt-auto space-y-2">
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
              <div className="rounded border border-emerald-500/20 bg-emerald-50/50 dark:bg-emerald-500/5 px-2.5 py-1.5">
                <div className="text-[10px] uppercase font-sans text-slate-500 dark:text-slate-400">
                  Bid Wall · Liq
                </div>
                <div className="font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                  {stats.strongestBidWall
                    ? `$${stats.strongestBidWall.price.toFixed(2)} (${stats.strongestBidWall.qtyOz.toFixed(2)} ${unitLabel})`
                    : '—'}
                </div>
                <div className="text-[10px] text-slate-400">
                  ${stats.bidNotionalUsd.toLocaleString('en-US')} total
                </div>
              </div>

              <div className="rounded border border-rose-500/20 bg-rose-50/50 dark:bg-rose-500/5 px-2.5 py-1.5">
                <div className="text-[10px] uppercase font-sans text-slate-500 dark:text-slate-400">
                  Ask Wall · Liq
                </div>
                <div className="font-semibold text-rose-600 dark:text-rose-400 truncate">
                  {stats.strongestAskWall
                    ? `$${stats.strongestAskWall.price.toFixed(2)} (${stats.strongestAskWall.qtyOz.toFixed(2)} ${unitLabel})`
                    : '—'}
                </div>
                <div className="text-[10px] text-slate-400">
                  ${stats.askNotionalUsd.toLocaleString('en-US')} total
                </div>
              </div>
            </div>

            {/* Microprice & Spread Footer */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400">
              <span>
                Micro <strong className="text-slate-800 dark:text-slate-200">${stats.microPrice.toFixed(2)}</strong>
              </span>
              <span>
                Spread {stats.spread !== null ? `$${stats.spread.toFixed(2)}` : '—'}
                {stats.spreadBps !== null ? ` (${stats.spreadBps.toFixed(2)} bps)` : ''}
              </span>
              {stats.hasOrderCounts && <span>{stats.totalOrders} orders</span>}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
