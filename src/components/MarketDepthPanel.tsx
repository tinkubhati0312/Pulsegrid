import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { DepthImbalanceLabel, MarketDepthResponse } from '../types/market';
import { formatPrice, formatSignedPct, formatTimeShort } from '../utils/indicators';
import { formatDepthQty } from '../utils/depthAnalytics';

interface MarketDepthPanelProps {
  symbol: string;
  defaultSegment?: 'CASH' | 'FNO';
  allowSegmentSwitch?: boolean;
  contract?: string;
}

const INDEX_SYMBOLS = new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX']);

function imbalanceClass(label: DepthImbalanceLabel): string {
  switch (label) {
    case 'Strong Buyers':
    case 'Buyers Edge':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'Strong Sellers':
    case 'Sellers Edge':
      return 'text-rose-600 dark:text-rose-400';
    case 'Balanced':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function MarketDepthPanel({
  symbol,
  defaultSegment,
  allowSegmentSwitch = true,
  contract,
}: MarketDepthPanelProps) {
  const isIndex = INDEX_SYMBOLS.has(symbol.toUpperCase());
  const isSensex = symbol.toUpperCase() === 'SENSEX';

  const [segment, setSegment] = useState<'CASH' | 'FNO'>(
    isIndex ? 'FNO' : (defaultSegment ?? 'CASH'),
  );
  const [depth, setDepth] = useState<MarketDepthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSegment(isIndex ? 'FNO' : (defaultSegment ?? 'CASH'));
  }, [symbol, isIndex, defaultSegment]);

  const fetchDepth = useCallback(
    async (force = false) => {
      if (isSensex) {
        setLoading(false);
        setDepth(null);
        setError('Live 5-level DOM is currently available for NSE Cash & Futures (NIFTY, BANKNIFTY, FINNIFTY, and F&O stocks).');
        return;
      }
      if (force) setRefreshing(true);
      try {
        const params = new URLSearchParams({
          symbol,
          segment: isIndex ? 'FNO' : segment,
        });
        if (contract && (isIndex || segment === 'FNO')) {
          params.set('contract', contract);
        }
        if (force) params.set('force', '1');

        const res = await fetch(`/api/market/depth?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Depth feed HTTP ${res.status}`);
        }
        setDepth(data as MarketDepthResponse);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load market depth.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [symbol, segment, isIndex, isSensex, contract],
  );

  useEffect(() => {
    setLoading(true);
    void fetchDepth(false);
    const id = window.setInterval(() => {
      void fetchDepth(false);
    }, 5_000);
    return () => window.clearInterval(id);
  }, [fetchDepth]);

  const maxLevelQty = useMemo(() => {
    if (!depth) return 1;
    let peak = 1;
    for (const b of depth.bids) if (b.qty > peak) peak = b.qty;
    for (const a of depth.asks) if (a.qty > peak) peak = a.qty;
    return peak;
  }, [depth]);

  const hasOrderCounts = useMemo(
    () =>
      Boolean(
        depth &&
          (depth.bids.some((b) => b.orderCount !== null) ||
            depth.asks.some((a) => a.orderCount !== null)),
      ),
    [depth],
  );

  const sellPressurePct = depth ? Math.max(0, Math.round(100 - depth.buyPressurePct)) : 50;

  return (
    <section
      aria-label="Live 5-level DOM market depth"
      className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] overflow-hidden shadow-2xs"
    >
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Market Depth (5-Level DOM)
          </h3>
          <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
            {depth?.displayLabel ?? symbol} · {depth?.segment ?? segment}
          </span>
          {depth && depth.ltp > 0 && (
            <span className="text-[11px] font-mono-num font-semibold text-slate-900 dark:text-slate-100">
              {formatPrice(depth.ltp, 'NSE')}{' '}
              <span
                className={
                  depth.changePct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                ({formatSignedPct(depth.changePct)})
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {allowSegmentSwitch && !isIndex && !isSensex && (
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px]">
              <button
                type="button"
                onClick={() => setSegment('CASH')}
                className={`px-2 py-0.5 rounded font-medium ${
                  segment === 'CASH'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Cash
              </button>
              <button
                type="button"
                onClick={() => setSegment('FNO')}
                className={`px-2 py-0.5 rounded font-medium ${
                  segment === 'FNO'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Futures
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchDepth(true)}
            disabled={refreshing}
            aria-label="Refresh market depth"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Body */}
      {loading && !depth && !error && (
        <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading live 5-level order book for {symbol}...
        </div>
      )}

      {error && (
        <div className="px-4 py-4 text-xs text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-500/10">
          {error}
        </div>
      )}

      {depth && !error && (
        <div className="p-3.5 space-y-3">
          {/* Total Order Book Pressure Bar */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-mono-num text-emerald-600 dark:text-emerald-400 font-semibold">
                Buy {formatDepthQty(depth.totalBuyQty)} ({Math.round(depth.buyPressurePct)}%)
              </span>
              <span className={`font-semibold ${imbalanceClass(depth.imbalanceSignal)}`}>
                {depth.imbalanceSignal}
                {depth.spread !== null && (
                  <span className="ml-1.5 font-mono-num font-normal text-slate-500 dark:text-slate-400">
                    · Spread ₹{depth.spread.toFixed(2)}
                  </span>
                )}
              </span>
              <span className="font-mono-num text-rose-600 dark:text-rose-400 font-semibold">
                Sell {formatDepthQty(depth.totalSellQty)} ({sellPressurePct}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-sm overflow-hidden flex bg-slate-200 dark:bg-slate-800">
              {depth.totalBuyQty + depth.totalSellQty > 0 && (
                <>
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${depth.buyPressurePct}%` }}
                  />
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${sellPressurePct}%` }}
                  />
                </>
              )}
            </div>
          </div>

          {/* 5-Level Bid vs Ask DOM Ladder */}
          <div className="grid grid-cols-2 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden text-[11px] font-mono-num">
            {/* BIDS (Left) */}
            <div className="border-r border-slate-200 dark:border-slate-800">
              <div className={`grid ${hasOrderCounts ? 'grid-cols-[44px_1fr_76px]' : 'grid-cols-[1fr_76px]'} px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-sans font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400`}>
                {hasOrderCounts && <span>Ord</span>}
                <span className="text-right pr-2">Bid Qty</span>
                <span className="text-right">Bid</span>
              </div>
              {depth.bids.map((lvl) => {
                const widthPct = lvl.qty > 0 ? Math.min(100, (lvl.qty / maxLevelQty) * 100) : 0;
                return (
                  <div
                    key={`bid-${lvl.level}`}
                    className={`relative grid ${hasOrderCounts ? 'grid-cols-[44px_1fr_76px]' : 'grid-cols-[1fr_76px]'} items-center px-2.5 py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800/70`}
                  >
                    <div
                      className="absolute inset-y-0 right-0 bg-emerald-500/12 dark:bg-emerald-500/15 pointer-events-none transition-all duration-200"
                      style={{ width: `${widthPct}%` }}
                      aria-hidden="true"
                    />
                    {hasOrderCounts && (
                      <span className="relative text-slate-400 dark:text-slate-500">
                        {lvl.orderCount && lvl.orderCount > 0 ? lvl.orderCount : '—'}
                      </span>
                    )}
                    <span className="relative text-right pr-2 text-slate-700 dark:text-slate-200">
                      {lvl.qty > 0 ? lvl.qty.toLocaleString('en-IN') : '—'}
                    </span>
                    <span className="relative text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {lvl.price > 0 ? lvl.price.toFixed(2) : '—'}
                    </span>
                  </div>
                );
              })}
              <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-50/70 dark:bg-slate-900/40 border-t border-slate-200 dark:border-slate-800 text-[10px]">
                <span className="font-sans text-slate-500 dark:text-slate-400">Top-5 Buy</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {depth.top5BuyQty.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {/* ASKS (Right) */}
            <div>
              <div className={`grid ${hasOrderCounts ? 'grid-cols-[76px_1fr_44px]' : 'grid-cols-[76px_1fr]'} px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-sans font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400`}>
                <span>Ask</span>
                <span className="text-left pl-2">Ask Qty</span>
                {hasOrderCounts && <span className="text-right">Ord</span>}
              </div>
              {depth.asks.map((lvl) => {
                const widthPct = lvl.qty > 0 ? Math.min(100, (lvl.qty / maxLevelQty) * 100) : 0;
                return (
                  <div
                    key={`ask-${lvl.level}`}
                    className={`relative grid ${hasOrderCounts ? 'grid-cols-[76px_1fr_44px]' : 'grid-cols-[76px_1fr]'} items-center px-2.5 py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800/70`}
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-rose-500/12 dark:bg-rose-500/15 pointer-events-none transition-all duration-200"
                      style={{ width: `${widthPct}%` }}
                      aria-hidden="true"
                    />
                    <span className="relative font-semibold text-rose-600 dark:text-rose-400">
                      {lvl.price > 0 ? lvl.price.toFixed(2) : '—'}
                    </span>
                    <span className="relative text-left pl-2 text-slate-700 dark:text-slate-200">
                      {lvl.qty > 0 ? lvl.qty.toLocaleString('en-IN') : '—'}
                    </span>
                    {hasOrderCounts && (
                      <span className="relative text-right text-slate-400 dark:text-slate-500">
                        {lvl.orderCount && lvl.orderCount > 0 ? lvl.orderCount : '—'}
                      </span>
                    )}
                  </div>
                );
              })}
              <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-50/70 dark:bg-slate-900/40 border-t border-slate-200 dark:border-slate-800 text-[10px]">
                <span className="font-sans text-slate-500 dark:text-slate-400">Top-5 Sell</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  {depth.top5SellQty.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>

          {/* Quick Tape & Circuit Strip */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400 font-mono-num">
            <span>
              Last Qty <strong className="text-slate-800 dark:text-slate-200">{depth.lastTradeQty.toLocaleString('en-IN')}</strong>
              {depth.lowerCircuit > 0 && depth.upperCircuit > 0 && (
                <>
                  {' '}· LCL {depth.lowerCircuit.toFixed(1)} · UCL {depth.upperCircuit.toFixed(1)}
                </>
              )}
              {depth.vwapPrice !== null && <> · VWAP {depth.vwapPrice.toFixed(2)}</>}
            </span>
            <span>
              {depth.exchangeTime ? `Exch ${formatTimeShort(depth.exchangeTime * 1000)}` : `Fetched ${formatTimeShort(depth.fetchedAt)}`} · 5s poll
            </span>
          </div>

          {depth.isPostCloseOrThin && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400">
              Post-close / auction book detected (one side empty). Full 5-level live Bids &amp; Asks stream during 09:15–15:30 IST.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
