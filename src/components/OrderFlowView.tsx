import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Pause, Play, RefreshCw } from 'lucide-react';
import type {
  OrderFlowInstrumentKey,
  OrderFlowResponse,
} from '../types/market';
import {
  buildOrderFlowReport,
  formatExactFlowPrice,
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
  getDefaultTickStep,
  getTickStepOptions,
  type OrderFlowRegime,
  type OrderFlowTimeframeSec,
} from '../utils/orderFlowAnalytics';
import { FootprintChart } from './FootprintChart';
import { FootprintBubbleChart } from './FootprintBubbleChart';
import { OrderFlowVisualCharts } from './OrderFlowVisualCharts';
import { OrderFlowVcpPanel } from './OrderFlowVcpPanel';
import { aggregateCandlesByFactor, type VcpCandleLike } from '../utils/orderFlowVcp';
import {
  clearLockedEntryForKey,
  dismissClosedBannerForKey,
  loadLockedEntryStore,
  makeLockedEntryKey,
  reconcileLockedFootprintEntry,
  saveLockedEntryStore,
  type LockedEntryStore,
} from '../utils/lockedFootprintEntry';
import {
  mergeOrderFlowTrades,
  shouldFetchFullSnapshot,
} from '../utils/orderFlowMerge';
import {
  getHorizonForTimeframeSec,
  getHorizonLabel,
  isEntryAllowedForTimeframeSec,
} from '../utils/tradeHorizon';

interface AssetItem {
  key: OrderFlowInstrumentKey;
  label: string;
  tvSymbol: string;
}

const FLOW_ASSETS: AssetItem[] = [
  { key: 'BTC-FUT', label: 'BTC Perp', tvSymbol: 'OKX:BTCUSDT.P' },
  { key: 'XAUUSD', label: 'XAU/USD Spot', tvSymbol: 'OANDA:XAUUSD' },
  { key: 'ETH-FUT', label: 'ETH Perp', tvSymbol: 'OKX:ETHUSDT.P' },
  { key: 'BTC-SPOT', label: 'BTC Spot', tvSymbol: 'OKX:BTCUSDT' },
  { key: 'ETH-SPOT', label: 'ETH Spot', tvSymbol: 'OKX:ETHUSDT' },
];

const FLOW_TIMEFRAMES: Array<{ sec: OrderFlowTimeframeSec; label: string }> = [
  { sec: 15, label: '15s' },
  { sec: 30, label: '30s' },
  { sec: 60, label: '1m' },
  { sec: 180, label: '3m' },
  { sec: 300, label: '5m' },
  { sec: 900, label: '15m' },
  { sec: 3600, label: '1H' },
  { sec: 14400, label: '4H' },
];

const ROW_COUNT_OPTIONS = [32, 48, 64, 80] as const;
const BAR_COUNT_OPTIONS = [6, 8] as const;

function regimeTone(regime: OrderFlowRegime): { text: string; bg: string } {
  if (regime === 'AGGRESSIVE_BUYING' || regime === 'BULLISH_ABSORPTION') {
    return { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/8' };
  }
  if (regime === 'AGGRESSIVE_SELLING' || regime === 'BEARISH_ABSORPTION') {
    return { text: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500/8' };
  }
  return { text: 'text-slate-700 dark:text-slate-200', bg: 'bg-transparent' };
}

function formatTradeClock(tsMs: number): string {
  if (!Number.isFinite(tsMs)) return '—';
  return new Date(tsMs).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatUsdCompact(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

interface OrderFlowViewProps {
  isDark: boolean;
  onOpenChart: (tvSymbol: string) => void;
  initialInstrument?: OrderFlowInstrumentKey;
  initialTimeframeSec?: OrderFlowTimeframeSec;
  jumpNonce?: number;
}

export function OrderFlowView({
  isDark,
  onOpenChart,
  initialInstrument,
  initialTimeframeSec,
  jumpNonce,
}: OrderFlowViewProps) {
  const [selectedKey, setSelectedKey] = useState<OrderFlowInstrumentKey>(
    initialInstrument ?? 'BTC-FUT',
  );
  const [timeframeSec, setTimeframeSec] = useState<OrderFlowTimeframeSec>(
    initialTimeframeSec ?? 300,
  );
  const [tickSize, setTickSize] = useState<number>(() =>
    getDefaultTickStep(
      initialInstrument ?? 'BTC-FUT',
      (initialInstrument ?? 'BTC-FUT').startsWith('BTC')
        ? 51000
        : (initialInstrument ?? 'BTC-FUT').startsWith('ETH')
          ? 2600
          : 3560,
    ),
  );
  const [maxPriceRows, setMaxPriceRows] = useState<number>(48);
  const [maxBars, setMaxBars] = useState<number>(8);
  const [isLivePoll, setIsLivePoll] = useState<boolean>(true);
  const [tapeMode, setTapeMode] = useState<'all' | 'whales'>('all');

  const [data, setData] = useState<OrderFlowResponse | null>(null);
  const [contextFeed, setContextFeed] = useState<{
    tfSec: OrderFlowTimeframeSec;
    candles: VcpCandleLike[];
  }>({ tfSec: 60, candles: [] });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lockedStore, setLockedStore] = useState<LockedEntryStore>(() => loadLockedEntryStore());
  const inflightRef = useRef(false);
  const activeKeyRef = useRef<OrderFlowInstrumentKey>(selectedKey);
  const tradesRef = useRef<{
    key: OrderFlowInstrumentKey;
    newestTs: number;
    count: number;
    wasBackfilling: boolean;
  }>({ key: selectedKey, newestTs: 0, count: 0, wasBackfilling: false });

  activeKeyRef.current = selectedKey;

  const assetMeta = FLOW_ASSETS.find((a) => a.key === selectedKey) ?? FLOW_ASSETS[0];
  const tickOptions = useMemo(() => getTickStepOptions(selectedKey), [selectedKey]);

  const fetchOrderFlow = useCallback(
    async (force = false, showSpinner = false) => {
      if (inflightRef.current && !force) return;
      const reqKey = selectedKey;
      inflightRef.current = true;
      if (showSpinner) setLoading(true);
      setError(null);
      try {
        const metaRef = tradesRef.current;
        const canDelta =
          !force &&
          metaRef.key === reqKey &&
          metaRef.count > 0 &&
          metaRef.newestTs > 0;
        const url = `/api/market/orderflow?inst=${encodeURIComponent(reqKey)}${force ? '&force=1' : ''}${canDelta ? `&sinceTs=${metaRef.newestTs}` : ''}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Order flow feed returned HTTP ${res.status}`);
        const json = (await res.json()) as OrderFlowResponse;
        if (activeKeyRef.current !== reqKey) return;

        let needsFullBackfillRefresh = false;
        setData((prev) => {
          const baseTrades =
            prev && prev.key === reqKey && json.isDelta ? prev.trades : [];
          const merged = mergeOrderFlowTrades(
            baseTrades,
            json.trades ?? [],
            20_000,
          );
          const wasBackfilling =
            tradesRef.current.key === reqKey ? tradesRef.current.wasBackfilling : false;
          const isBackfilling = Boolean(json.backfilling);

          tradesRef.current = {
            key: reqKey,
            newestTs: merged.newestTs,
            count: merged.trades.length,
            wasBackfilling: isBackfilling,
          };

          if (
            json.isDelta &&
            shouldFetchFullSnapshot({
              clientTradeCount: merged.trades.length,
              serverBufferedCount: json.bufferedTradeCount ?? 0,
              wasBackfilling,
              isBackfilling,
              lastNewestTs: merged.newestTs,
            })
          ) {
            needsFullBackfillRefresh = true;
          }

          return {
            ...json,
            trades: merged.trades,
            isDelta: false,
          };
        });

        // If the server just finished backfilling older live trades, pull the full 8-bar snapshot immediately
        if (needsFullBackfillRefresh && activeKeyRef.current === reqKey) {
          const fullRes = await fetch(
            `/api/market/orderflow?inst=${encodeURIComponent(reqKey)}`,
          );
          if (fullRes.ok && activeKeyRef.current === reqKey) {
            const fullJson = (await fullRes.json()) as OrderFlowResponse;
            setData((prev) => {
              const merged = mergeOrderFlowTrades(
                prev && prev.key === reqKey ? prev.trades : [],
                fullJson.trades ?? [],
                20_000,
              );
              tradesRef.current = {
                key: reqKey,
                newestTs: merged.newestTs,
                count: merged.trades.length,
                wasBackfilling: Boolean(fullJson.backfilling),
              };
              return { ...fullJson, trades: merged.trades, isDelta: false };
            });
          }
        }
      } catch (err) {
        if (activeKeyRef.current === reqKey) {
          setError(err instanceof Error ? err.message : 'Unable to fetch live order flow');
        }
      } finally {
        inflightRef.current = false;
        if (activeKeyRef.current === reqKey) setLoading(false);
      }
    },
    [selectedKey],
  );

  // Reset tick step and snappy FX Spot bar cadence when switching instrument
  const handleSelectAsset = (nextKey: OrderFlowInstrumentKey) => {
    setSelectedKey(nextKey);
    activeKeyRef.current = nextKey;
    tradesRef.current = { key: nextKey, newestTs: 0, count: 0, wasBackfilling: false };
    const defaultStep = getDefaultTickStep(
      nextKey,
      nextKey.startsWith('BTC') ? 51000 : nextKey.startsWith('ETH') ? 2600 : 3560,
    );
    setTickSize(defaultStep);
    setTimeframeSec(nextKey === 'XAUUSD' ? 15 : 60);
    setData(null);
    setContextFeed({ tfSec: nextKey === 'XAUUSD' ? 15 : 60, candles: [] });
    setLoading(true);
  };

  // Support deep jumps from ActiveSetupsBar or CommandPalette
  useEffect(() => {
    if (!jumpNonce || !initialInstrument) return;
    if (initialInstrument !== selectedKey) {
      setSelectedKey(initialInstrument);
      activeKeyRef.current = initialInstrument;
      tradesRef.current = { key: initialInstrument, newestTs: 0, count: 0, wasBackfilling: false };
      const defaultStep = getDefaultTickStep(
        initialInstrument,
        initialInstrument.startsWith('BTC') ? 51000 : initialInstrument.startsWith('ETH') ? 2600 : 3560,
      );
      setTickSize(defaultStep);
      setData(null);
      setLoading(true);
    }
    if (initialTimeframeSec) {
      setTimeframeSec(initialTimeframeSec);
      setContextFeed({ tfSec: initialTimeframeSec, candles: [] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpNonce]);

  // Fetch real live OHLCV candles matching selected bar timeframe (aggregate 3x 1m for 3m, 4x 1H for 4H)
  const vcpTimeframeLabel =
    timeframeSec === 15
      ? '15s'
      : timeframeSec === 30
        ? '30s'
        : timeframeSec === 60
          ? '1m'
          : timeframeSec === 180
            ? '3m'
            : timeframeSec === 900
              ? '15m'
              : timeframeSec === 3600
                ? '1H'
                : timeframeSec === 14400
                  ? '4H'
                  : '5m';
  const entryHorizon = getHorizonForTimeframeSec(timeframeSec);
  const entryHorizonAllowed = isEntryAllowedForTimeframeSec(timeframeSec);
  const entryHorizonLabel = getHorizonLabel(entryHorizon);

  useEffect(() => {
    let cancelled = false;
    const apiTf =
      timeframeSec === 60 || timeframeSec === 180
        ? '1m'
        : timeframeSec === 900
          ? '15m'
          : timeframeSec === 3600 || timeframeSec === 14400
            ? '1H'
            : '5m';
    const loadContextCandles = async () => {
      try {
        let url = '';
        if (selectedKey === 'XAUUSD') {
          url = `/api/market/xauusd/chart?tf=${apiTf}`;
        } else {
          const asset = selectedKey.startsWith('BTC') ? 'BTC' : 'ETH';
          const mode = selectedKey.endsWith('FUT') ? 'FUT' : 'SPOT';
          url = `/api/market/crypto/chart?asset=${asset}&mode=${mode}&tf=${apiTf}`;
        }
        const res = await fetch(url);
        if (!res.ok) return;
        const json = (await res.json()) as { candles?: VcpCandleLike[] };
        if (!cancelled && Array.isArray(json?.candles)) {
          const nextCandles =
            timeframeSec === 14400
              ? aggregateCandlesByFactor(json.candles, 4)
              : timeframeSec === 180
                ? aggregateCandlesByFactor(json.candles, 3)
                : json.candles;
          setContextFeed({ tfSec: timeframeSec, candles: nextCandles });
        }
      } catch {
        // Non-blocking: VCP will fall back cleanly to live footprint bars once >=6 accumulate
      }
    };
    void loadContextCandles();
    const id = window.setInterval(() => void loadContextCandles(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [selectedKey, timeframeSec]);

  // Initial load when instrument changes
  useEffect(() => {
    void fetchOrderFlow(true, true);
  }, [fetchOrderFlow]);

  // Fast live polling loop (every 2.5s when Live Poll is active)
  useEffect(() => {
    if (!isLivePoll) return;
    const id = window.setInterval(() => {
      void fetchOrderFlow(false, false);
    }, 2500);
    return () => window.clearInterval(id);
  }, [isLivePoll, fetchOrderFlow]);

  const activeContextCandles =
    contextFeed.tfSec === timeframeSec ? contextFeed.candles : [];

  const report = useMemo(
    () =>
      buildOrderFlowReport(data?.trades ?? [], data?.orderBook ?? null, {
        timeframeSec,
        tickSize,
        imbalanceRatio: 3,
        maxBars,
        maxPriceRows,
        contextCandles: activeContextCandles,
        footprintContextCandles:
          timeframeSec >= 60 ? activeContextCandles : undefined,
      }),
    [data, timeframeSec, tickSize, maxBars, maxPriceRows, activeContextCandles],
  );

  const activeLockKey = makeLockedEntryKey(selectedKey, timeframeSec);
  const activeLockedEntry = lockedStore.active[activeLockKey] ?? null;
  const activeLastClosed = lockedStore.lastClosed[activeLockKey] ?? null;

  // Lock confirmed Footprint VCP entries on Intraday & Swing timeframes only; keep active until SL or TP2 hits
  useEffect(() => {
    if (!entryHorizonAllowed) return;
    if (!data || !Number.isFinite(data.lastPrice) || data.lastPrice <= 0) return;
    setLockedStore((prev) => {
      const result = reconcileLockedFootprintEntry({
        store: prev,
        instrumentKey: selectedKey,
        timeframeSec,
        timeframeLabel: vcpTimeframeLabel,
        liveVcp: report.vcp,
        currentPrice: data.lastPrice,
        trades: data.trades,
      });
      if (!result.changed) return prev;
      saveLockedEntryStore(result.store);
      return result.store;
    });
  }, [data, report.vcp, selectedKey, timeframeSec, vcpTimeframeLabel, entryHorizonAllowed]);

  const handleClearLocked = useCallback(() => {
    setLockedStore((prev) => {
      const next = clearLockedEntryForKey(prev, activeLockKey);
      if (next !== prev) saveLockedEntryStore(next);
      return next;
    });
  }, [activeLockKey]);

  const handleDismissClosed = useCallback(() => {
    setLockedStore((prev) => {
      const next = dismissClosedBannerForKey(prev, activeLockKey);
      if (next !== prev) saveLockedEntryStore(next);
      return next;
    });
  }, [activeLockKey]);

  const rTone = regimeTone(report.summary.regime);
  const tapeRows = tapeMode === 'whales' ? report.largeTrades : report.recentTrades;
  const topProfileRows = useMemo(
    () => [...report.priceProfile].sort((a, b) => b.totalVol - a.totalVol).slice(0, 10),
    [report.priceProfile],
  );
  const maxProfileVol = Math.max(
    0.0001,
    ...topProfileRows.map((r) => r.totalVol),
  );

  return (
    <div className="space-y-3">
      {/* Compact Header & Controls Toolbar (single-elevation, zero duplicate global refresh) */}
      <div className="space-y-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
            <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              Order Flow &amp; Footprint
            </h1>
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {data?.source === 'swissquote_fx_spot'
                ? 'Swissquote FX Spot BBO · Tick-Rule Footprint & CVD'
                : 'OKX live trades · Bid × Ask Footprint, CVD & DOM'}
              {data?.backfilling && report.bars.filter((b) => !b.isContextCandle).length < maxBars && (
                <span className="ml-2 text-blue-600 dark:text-blue-400 font-medium">
                  · Syncing {maxBars} bars…
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsLivePoll((v) => !v)}
              aria-pressed={isLivePoll}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                isLivePoll
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300'
              }`}
            >
              {isLivePoll ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {isLivePoll ? 'Live 2.5s' : 'Paused'}
            </button>
            <button
              type="button"
              onClick={() => void fetchOrderFlow(true, false)}
              disabled={loading}
              aria-label="Force sync order flow feed"
              title="Force sync order flow feed"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onOpenChart(assetMeta.tvSymbol)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/15 transition-colors whitespace-nowrap"
            >
              TradingView
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Asset Switcher */}
          <div className="inline-flex max-w-full overflow-x-auto items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-0.5">
            {FLOW_ASSETS.map((item) => {
              const active = selectedKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectAsset(item.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Tick Step Bucket */}
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>Tick Step</span>
              <select
                aria-label="Footprint price bucket size"
                value={tickSize}
                onChange={(e) => setTickSize(Number(e.target.value))}
                className="px-2 py-1 text-xs font-mono-num font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {tickOptions.map((step) => (
                  <option key={step} value={step}>
                    ${step}
                  </option>
                ))}
              </select>
            </label>

            {/* Footprint Row Depth */}
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>Rows</span>
              <select
                aria-label="Footprint price ladder row count"
                value={maxPriceRows}
                onChange={(e) => setMaxPriceRows(Number(e.target.value))}
                className="px-2 py-1 text-xs font-mono-num font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {ROW_COUNT_OPTIONS.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>

            {/* Footprint Bar Cluster Window (6-8 bars) */}
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>Bars</span>
              <select
                aria-label="Footprint bar cluster count"
                value={maxBars}
                onChange={(e) => setMaxBars(Number(e.target.value))}
                className="px-2 py-1 text-xs font-mono-num font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {BAR_COUNT_OPTIONS.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>

            {/* Timeframe Selector */}
            <div className="inline-flex max-w-full overflow-x-auto items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                Bar
              </span>
              <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-0.5">
                {FLOW_TIMEFRAMES.map((tf) => {
                  const active = timeframeSec === tf.sec;
                  return (
                    <button
                      key={tf.sec}
                      type="button"
                      onClick={() => setTimeframeSec(tf.sec)}
                      className={`px-2 py-1 text-xs font-mono-num font-medium rounded transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tf.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Initial Loading State */}
      {loading && !data && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-10 text-center space-y-2">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-500" />
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Loading real tick-by-tick trades for {assetMeta.label}…
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Backfilling recent exchange prints &amp; 20-level DOM depth to populate Footprint clusters
          </p>
        </div>
      )}

      {/* Error State */}
      {error && !data && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-950/25 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-rose-800 dark:text-rose-200">
              Unable to load live order flow feed for {assetMeta.label}
            </div>
            <div className="text-xs text-rose-700/80 dark:text-rose-300/80 mt-0.5">{error}</div>
          </div>
          <button
            type="button"
            onClick={() => void fetchOrderFlow(true, true)}
            className="px-3 py-1.5 rounded-md bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition-colors shrink-0"
          >
            Retry Feed
          </button>
        </div>
      )}

      {/* Loaded Terminal Content */}
      {data && (
        <>
          {/* Executive Order Flow Read Strip */}
          <section
            aria-label="Order Flow Summary"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800/80"
          >
            <div className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {data.source === 'swissquote_fx_spot'
                  ? `Last Spot · ${data.instId} · Swissquote LP`
                  : `Last Price · ${data.instId}`}
              </div>
              <div className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                ${formatExactFlowPrice(data.lastPrice)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                {report.summary.tradesPerMin}/min · {data.bufferedTradeCount.toLocaleString()} {data.source === 'swissquote_fx_spot' ? 'spot ticks' : 'buffered'}
              </div>
            </div>

            <div className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Net Delta / CVD ({data.unit})
              </div>
              <div
                className={`text-base font-bold font-mono-num mt-0.5 ${
                  report.summary.netDelta >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatSignedVolume(report.summary.netDelta)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                Buy Imb {report.summary.buyImbalanceTotal} · Sell Imb {report.summary.sellImbalanceTotal}
              </div>
            </div>

            <div className="p-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Aggressor Share</span>
                <span className="font-mono-num text-slate-700 dark:text-slate-200">
                  {report.summary.buyPct.toFixed(1)}% Buy
                </span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-rose-500/40 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${report.summary.buyPct}%` }}
                />
              </div>
              <div className="flex justify-between text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                <span>Buy {formatFlowVolume(report.summary.buyVolume)}</span>
                <span>Sell {formatFlowVolume(report.summary.sellVolume)}</span>
              </div>
            </div>

            <div className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                POC &amp; 70% Value Area
              </div>
              <div className="text-base font-bold font-mono-num text-amber-600 dark:text-amber-400 mt-0.5">
                ${formatFlowPrice(report.summary.pocPrice, tickSize)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                VA ${formatFlowPrice(report.summary.val, tickSize)} – ${formatFlowPrice(report.summary.vah, tickSize)}
              </div>
            </div>

            <div className={`p-3.5 ${rTone.bg}`}>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Live Order Flow Read
              </div>
              <div className={`text-[13px] font-bold mt-0.5 leading-snug ${rTone.text}`}>
                {report.summary.headline}
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                {report.summary.interpretation}
              </div>
            </div>
          </section>

          {/* VCP Pattern Analysis & Actionable Entry / SL / Exit Trade Plan */}
          <OrderFlowVcpPanel
            vcp={report.vcp}
            label={assetMeta.label}
            tickSize={tickSize}
            unit={data.unit}
            totalBarCount={report.totalBarCount}
            timeframeLabel={vcpTimeframeLabel}
            horizonLabel={entryHorizonLabel}
            entryHorizonAllowed={entryHorizonAllowed}
            currentPrice={data.lastPrice}
            lockedEntry={entryHorizonAllowed ? activeLockedEntry : null}
            lastClosed={entryHorizonAllowed ? activeLastClosed : null}
            onClearLocked={handleClearLocked}
            onDismissClosed={handleDismissClosed}
          />

          {/* Centerpiece Footprint Cluster Chart (with printed VCP Entry / SL / Exit markers) */}
          <FootprintChart
            report={report}
            label={assetMeta.label}
            unit={data.unit}
            lastPrice={data.lastPrice}
            isDark={isDark}
          />

          {/* Proportional Volume / Delta Bubble Chart for Footprint Clusters */}
          <FootprintBubbleChart
            report={report}
            label={assetMeta.label}
            unit={data.unit}
            lastPrice={data.lastPrice}
            isDark={isDark}
          />

          {/* Synchronized Visual Order Flow Charts (CVD + Delta Histogram + Live 20-Level DOM) */}
          <OrderFlowVisualCharts
            report={report}
            orderBook={data.orderBook}
            unit={data.unit}
            isDark={isDark}
          />

          {/* Live Time & Sales Tape + High Volume Price Nodes */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Time & Sales Tape */}
            <section className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {report.summary.isUniformTickStream
                      ? 'FX Spot Tick Tape (Swissquote Tick-Rule Prints)'
                      : 'Time & Sales Tape (Executed Prints)'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {report.summary.isUniformTickStream
                      ? `Impulse filter highlights ≥ $${report.summary.whaleThreshold.toFixed(2)} single-tick Spot sweeps`
                      : `Whale filter highlights top 5% trades (≥ ${formatFlowVolume(report.summary.whaleThreshold)} ${data.unit})`}
                  </p>
                </div>
                <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0B111C] p-0.5">
                  <button
                    type="button"
                    onClick={() => setTapeMode('all')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                      tapeMode === 'all'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {report.summary.isUniformTickStream ? 'All Ticks' : 'All Prints'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTapeMode('whales')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                      tapeMode === 'whales'
                        ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {report.summary.isUniformTickStream
                      ? `Impulse (${report.largeTrades.length})`
                      : `Large / Whale (${report.largeTrades.length})`}
                  </button>
                </div>
              </div>

              <div className="max-h-[300px] overflow-y-auto grid-scroll">
                <table className="w-full text-xs font-mono-num">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#0B111C] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-sans">
                    <tr>
                      <th className="py-2 px-4 text-left font-medium">Time</th>
                      <th className="py-2 px-3 text-left font-medium">Side</th>
                      <th className="py-2 px-3 text-right font-medium">Price</th>
                      <th className="py-2 px-3 text-right font-medium">
                        {report.summary.isUniformTickStream ? 'Spread' : `Size (${data.unit})`}
                      </th>
                      <th className="py-2 px-4 text-right font-medium">
                        {report.summary.isUniformTickStream ? 'Tick Δ' : 'Notional'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {tapeRows.map((t) => {
                      const isWhale = report.summary.isUniformTickStream
                        ? Math.abs(t.deltaPrice ?? 0) >= report.summary.whaleThreshold && report.summary.whaleThreshold > 0
                        : t.size >= report.summary.whaleThreshold && report.summary.whaleThreshold > 0;
                      const dPx = t.deltaPrice ?? 0;
                      return (
                        <tr
                          key={t.id}
                          className={
                            isWhale
                              ? t.side === 'buy'
                                ? 'bg-emerald-500/[0.06]'
                                : 'bg-rose-500/[0.06]'
                              : ''
                          }
                        >
                          <td className="py-1.5 px-4 text-slate-500 dark:text-slate-400">
                            {formatTradeClock(t.ts)}
                          </td>
                          <td
                            className={`py-1.5 px-3 font-semibold uppercase text-[11px] ${
                              t.side === 'buy'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {t.side === 'buy' ? 'BUY (ASK)' : 'SELL (BID)'}
                          </td>
                          <td className="py-1.5 px-3 text-right text-slate-900 dark:text-slate-100">
                            ${formatExactFlowPrice(t.price)}
                          </td>
                          <td className="py-1.5 px-3 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {report.summary.isUniformTickStream
                              ? `$${(t.spread ?? 0).toFixed(2)}`
                              : formatFlowVolume(t.size)}
                          </td>
                          <td
                            className={`py-1.5 px-4 text-right ${
                              report.summary.isUniformTickStream
                                ? dPx > 0
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : dPx < 0
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : 'text-slate-500 dark:text-slate-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {report.summary.isUniformTickStream
                              ? `${dPx > 0 ? '+' : dPx < 0 ? '-' : ''}$${Math.abs(dPx).toFixed(2)}`
                              : formatUsdCompact(t.notional)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* High-Volume Price Nodes (Volume Profile Table) */}
            <section className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Top Volume Nodes (HVN / POC)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Price buckets with highest executed institutional volume
                </p>
              </div>
              <div className="p-3 space-y-2">
                {topProfileRows.map((row) => {
                  const totalW = Math.min(100, (row.totalVol / maxProfileVol) * 100);
                  const buyShare = row.totalVol > 0 ? (row.askVol / row.totalVol) * 100 : 50;
                  return (
                    <div key={`hvn-${row.price}`} className="space-y-1 text-[11px] font-mono-num">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-semibold ${
                            row.isPoc
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          ${formatFlowPrice(row.price, tickSize)}
                          {row.isPoc ? ' · POC' : row.inValueArea ? ' · VA' : ''}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {formatFlowVolume(row.totalVol)}{' '}
                          <span
                            className={
                              row.delta >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            ({formatSignedVolume(row.delta)})
                          </span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full flex rounded-full overflow-hidden"
                          style={{ width: `${totalW}%` }}
                        >
                          <div
                            className="h-full bg-emerald-500/80"
                            style={{ width: `${buyShare}%` }}
                          />
                          <div
                            className="h-full bg-rose-500/80"
                            style={{ width: `${100 - buyShare}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
