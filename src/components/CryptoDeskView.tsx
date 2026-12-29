import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  Coins,
  RefreshCw,
} from 'lucide-react';
import type {
  AlertRule,
  Candle,
  ChartOverlays,
  CryptoChartResponse,
  CryptoDeskResponse,
  CryptoMarketTicker,
  Timeframe,
} from '../types/market';
import {
  cryptoTickerToStockQuote,
  type CryptoDeskSymbol,
} from '../utils/cryptoAutoTrader';
import { formatSignedPct, formatTimeShort } from '../utils/indicators';
import { LiveChart } from './LiveChart';
import { XauUsdDomPanel } from './XauUsdDomPanel';

interface CryptoDeskViewProps {
  data: CryptoDeskResponse | null;
  isDark: boolean;
  overlays: ChartOverlays;
  onToggleOverlay: (key: keyof ChartOverlays) => void;
  alerts: AlertRule[];
  watchlist: Set<string>;
  onToggleWatchlist: (symbol: string) => void;
  onOpenAlertModal: (symbol: string, presetPrice?: number) => void;
  onOpenCryptoAutoPilot: () => void;
  onRefreshDesk?: () => void;
}

function fmtCryptoUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtCompactUsd(val?: number): string {
  if (val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  return `$${Math.round(val).toLocaleString('en-US')}`;
}

function formatFundingCountdown(nextFundingTime?: number): string {
  if (!nextFundingTime || !Number.isFinite(nextFundingTime)) return '8h cycle';
  const diffMs = Math.max(0, nextFundingTime - Date.now());
  const mins = Math.floor(diffMs / 60_000);
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h ${remMin}m`;
}

export function CryptoDeskView({
  data,
  isDark,
  overlays,
  onToggleOverlay,
  alerts,
  watchlist,
  onToggleWatchlist,
  onOpenAlertModal,
  onOpenCryptoAutoPilot,
  onRefreshDesk,
}: CryptoDeskViewProps) {
  const [selectedSymbol, setSelectedSymbol] = useState<CryptoDeskSymbol>('BTC-FUT');
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [candlesMap, setCandlesMap] = useState<Record<string, Candle[]>>({});
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const instruments: {
    symbol: CryptoDeskSymbol;
    title: string;
    tag: string;
    ticker: CryptoMarketTicker | null;
  }[] = useMemo(
    () => [
      {
        symbol: 'BTC-SPOT',
        title: 'BTC / USDT',
        tag: 'SPOT',
        ticker: data?.btcSpot ?? null,
      },
      {
        symbol: 'BTC-FUT',
        title: 'BTC-USDT-SWAP',
        tag: 'PERP FUTURES',
        ticker: data?.btcFutures ?? null,
      },
      {
        symbol: 'ETH-SPOT',
        title: 'ETH / USDT',
        tag: 'SPOT',
        ticker: data?.ethSpot ?? null,
      },
      {
        symbol: 'ETH-FUT',
        title: 'ETH-USDT-SWAP',
        tag: 'PERP FUTURES',
        ticker: data?.ethFutures ?? null,
      },
    ],
    [data],
  );

  const selectedEntry = useMemo(
    () => instruments.find((i) => i.symbol === selectedSymbol) ?? instruments[1],
    [instruments, selectedSymbol],
  );

  const asset = selectedSymbol.startsWith('ETH') ? 'ETH' : 'BTC';
  const mode = selectedSymbol.endsWith('-SPOT') ? 'SPOT' : 'FUT';
  const chartKey = `${selectedSymbol}:${timeframe}`;

  const loadChart = useCallback(
    async (force = false) => {
      setChartLoading(true);
      setChartError(null);
      try {
        const res = await fetch(
          `/api/market/crypto/chart?asset=${asset}&mode=${mode}&tf=${encodeURIComponent(timeframe)}${force ? '&force=1' : ''}`,
        );
        if (!res.ok) throw new Error(`Chart HTTP ${res.status}`);
        const payload = (await res.json()) as CryptoChartResponse;
        if (Array.isArray(payload.candles) && payload.candles.length > 0) {
          setCandlesMap((prev) => ({ ...prev, [chartKey]: payload.candles }));
        }
      } catch {
        setChartError('Showing latest cached bars');
      } finally {
        setChartLoading(false);
      }
    },
    [asset, mode, timeframe, chartKey],
  );

  useEffect(() => {
    void loadChart(false);
    const pollMs = timeframe === '1m' ? 5_000 : 12_000;
    const id = window.setInterval(() => {
      void loadChart(false);
    }, pollMs);
    return () => window.clearInterval(id);
  }, [loadChart, timeframe]);

  const activeCandles = candlesMap[chartKey] ?? [];
  const activePoints = data?.candles[selectedSymbol] ?? [];
  const chartStock = useMemo(
    () => cryptoTickerToStockQuote(selectedEntry.ticker, activeCandles, activePoints),
    [selectedEntry.ticker, activeCandles, activePoints],
  );

  const activeBook = data?.orderBooks[selectedSymbol] ?? null;

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      onRefreshDesk?.();
      await loadChart(true);
    } finally {
      window.setTimeout(() => setRefreshing(false), 350);
    }
  };

  return (
    <div className="space-y-4">
      {/* Desk Header */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Coins className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              BTC &amp; ETH Spot · Perpetual Futures Desk
            </h2>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              OKX v5 Public BBO · 10-Layer DOM ·{' '}
              {data?.fetchedAt ? `Updated ${formatTimeShort(data.fetchedAt)}` : 'Connecting...'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Select Spot or Perpetual Futures cards below to inspect multi-timeframe charts, live 10L liquidity depth, funding, and open interest.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onOpenCryptoAutoPilot}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors whitespace-nowrap"
          >
            <Bot className="w-3.5 h-3.5" aria-hidden="true" />
            Auto-Trade BTC / ETH
          </button>
        </div>
      </div>

      {/* 4 Live Spot & Futures Quote Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {instruments.map((inst) => {
          const active = selectedSymbol === inst.symbol;
          const t = inst.ticker;
          const up = (t?.changePct ?? 0) >= 0;
          const dom = data?.orderBooks[inst.symbol];
          return (
            <button
              key={inst.symbol}
              type="button"
              onClick={() => setSelectedSymbol(inst.symbol)}
              aria-pressed={active}
              className={`text-left rounded-lg border p-3.5 transition-colors ${
                active
                  ? 'border-amber-500/70 bg-amber-500/[0.06] dark:bg-amber-500/[0.08]'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {inst.title}
                  </span>
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wider ${
                      inst.symbol.endsWith('-SPOT')
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {inst.tag}
                  </span>
                </div>
                {t && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-[11px] font-mono-num font-semibold ${
                      up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {up ? (
                      <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3" aria-hidden="true" />
                    )}
                    {formatSignedPct(t.changePct)}
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono-num">
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {t ? fmtCryptoUsd(t.price) : 'Loading...'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  24h Vol {fmtCompactUsd(t?.volume24hUsd)}
                </span>
              </div>

              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400">
                <span>
                  {dom
                    ? `DOM ${dom.buyPressurePct.toFixed(0)}% Bid`
                    : `Sprd ${t ? t.spreadBps.toFixed(2) : '—'} bps`}
                </span>
                {t?.mode === 'FUT' ? (
                  <span>
                    Fund{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {t.fundingRatePct !== undefined
                        ? `${t.fundingRatePct >= 0 ? '+' : ''}${t.fundingRatePct.toFixed(4)}%`
                        : '—'}
                    </strong>
                    {t.basisUsd !== undefined && (
                      <>
                        {' · '}Basis {t.basisUsd >= 0 ? '+' : ''}${t.basisUsd.toFixed(1)}
                      </>
                    )}
                  </span>
                ) : (
                  <span>
                    24h L/H {t ? `${t.low24h.toLocaleString('en-US', { maximumFractionDigits: 0 })}–${t.high24h.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '—'}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Chart + 10-Layer DOM Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.9fr)] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          <LiveChart
            stock={chartStock}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            overlays={overlays}
            onToggleOverlay={onToggleOverlay}
            alertsForStock={alerts.filter((a) => a.symbol === selectedSymbol)}
            isWatchlisted={watchlist.has(selectedSymbol)}
            onToggleWatchlist={onToggleWatchlist}
            onOpenAlertModal={onOpenAlertModal}
            isDark={isDark}
            height={430}
            externalCandles={activeCandles}
            chartLoading={chartLoading && activeCandles.length === 0}
            chartError={chartError}
          />

          {/* Contract & Derivatives Telemetry Strip */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-num">
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Best Bid / Ask
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {selectedEntry.ticker
                  ? `${fmtCryptoUsd(selectedEntry.ticker.bid)} / ${fmtCryptoUsd(selectedEntry.ticker.ask)}`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                24h Range
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {selectedEntry.ticker
                  ? `${fmtCryptoUsd(selectedEntry.ticker.low24h)} – ${fmtCryptoUsd(selectedEntry.ticker.high24h)}`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                {mode === 'FUT' ? 'Funding · Next' : 'Spread (bps)'}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {mode === 'FUT' && selectedEntry.ticker
                  ? `${selectedEntry.ticker.fundingRatePct !== undefined ? `${selectedEntry.ticker.fundingRatePct >= 0 ? '+' : ''}${selectedEntry.ticker.fundingRatePct.toFixed(4)}%` : '—'} · ${formatFundingCountdown(selectedEntry.ticker.nextFundingTime)}`
                  : selectedEntry.ticker
                    ? `${selectedEntry.ticker.spreadBps.toFixed(2)} bps`
                    : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                {mode === 'FUT' ? 'Open Interest · Basis' : '24h Turnover'}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                {mode === 'FUT' && selectedEntry.ticker ? (
                  <>
                    <span>{fmtCompactUsd(selectedEntry.ticker.openInterestUsd)}</span>
                    {selectedEntry.ticker.basisUsd !== undefined && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400">
                        ({selectedEntry.ticker.basisUsd >= 0 ? '+' : ''}${selectedEntry.ticker.basisUsd.toFixed(1)})
                      </span>
                    )}
                  </>
                ) : (
                  fmtCompactUsd(selectedEntry.ticker?.volume24hUsd)
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Live 10-Layer DOM Order Book */}
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-3 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              Live {selectedEntry.ticker?.instId ?? selectedSymbol} Order Book
            </span>
            <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
              {mode === 'SPOT' ? '1× Spot' : 'Perp Swap'}
            </span>
          </div>
          <XauUsdDomPanel
            orderBook={activeBook}
            venue="okx"
            isDark={isDark}
            loading={!data}
            instrumentLabel={selectedEntry.title}
            unitLabel={asset}
          />
        </div>
      </div>
    </div>
  );
}
