import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BellPlus,
  Bot,
  CandlestickChart,
  Coins,
  RefreshCw,
  Star,
} from 'lucide-react';
import type {
  AlertRule,
  CryptoDeskResponse,
  CryptoMarketTicker,
} from '../types/market';
import type { CryptoDeskSymbol } from '../utils/cryptoAutoTrader';
import { formatSignedPct, formatTimeShort } from '../utils/indicators';
import { mapAppSymbolToTradingView } from '../utils/tradingView';
import { XauUsdDomPanel } from './XauUsdDomPanel';

interface CryptoDeskViewProps {
  data: CryptoDeskResponse | null;
  isDark: boolean;
  alerts: AlertRule[];
  watchlist: Set<string>;
  onToggleWatchlist: (symbol: string) => void;
  onOpenAlertModal: (symbol: string, presetPrice?: number) => void;
  onOpenCryptoAutoPilot: () => void;
  onOpenChart?: (tvSymbol: string) => void;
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
  alerts,
  watchlist,
  onToggleWatchlist,
  onOpenAlertModal,
  onOpenCryptoAutoPilot,
  onOpenChart,
  onRefreshDesk,
}: CryptoDeskViewProps) {
  const [selectedSymbol, setSelectedSymbol] = useState<CryptoDeskSymbol>('BTC-FUT');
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
  const tvSymbol = mapAppSymbolToTradingView(selectedSymbol);
  const activeBook = data?.orderBooks[selectedSymbol] ?? null;
  const activeAlertsCount = alerts.filter((a) => a.symbol === selectedSymbol && a.enabled).length;
  const isStarred = watchlist.has(selectedSymbol);
  const t = selectedEntry.ticker;

  const handleManualRefresh = () => {
    setRefreshing(true);
    onRefreshDesk?.();
    window.setTimeout(() => setRefreshing(false), 350);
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
            Select Spot or Perpetual Futures cards below to inspect live 10L liquidity depth, funding, open interest, or launch the TradingView chart.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleManualRefresh}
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
          const cardTicker = inst.ticker;
          const up = (cardTicker?.changePct ?? 0) >= 0;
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
                {cardTicker && (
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
                    {formatSignedPct(cardTicker.changePct)}
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono-num">
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {cardTicker ? fmtCryptoUsd(cardTicker.price) : 'Loading...'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  24h Vol {fmtCompactUsd(cardTicker?.volume24hUsd)}
                </span>
              </div>

              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400">
                <span>
                  {dom
                    ? `DOM ${dom.buyPressurePct.toFixed(0)}% Bid`
                    : `Sprd ${cardTicker ? cardTicker.spreadBps.toFixed(2) : '—'} bps`}
                </span>
                {cardTicker?.mode === 'FUT' ? (
                  <span>
                    Fund{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {cardTicker.fundingRatePct !== undefined
                        ? `${cardTicker.fundingRatePct >= 0 ? '+' : ''}${cardTicker.fundingRatePct.toFixed(4)}%`
                        : '—'}
                    </strong>
                    {cardTicker.basisUsd !== undefined && (
                      <>
                        {' · '}Basis {cardTicker.basisUsd >= 0 ? '+' : ''}${cardTicker.basisUsd.toFixed(1)}
                      </>
                    )}
                  </span>
                ) : (
                  <span>
                    24h L/H{' '}
                    {cardTicker
                      ? `${cardTicker.low24h.toLocaleString('en-US', { maximumFractionDigits: 0 })}–${cardTicker.high24h.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                      : '—'}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Execution Telemetry + Live 10-Layer DOM Workspace (No inline chart) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,1fr)] gap-4 items-start">
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Selected Contract · {mode === 'SPOT' ? 'Spot Market' : 'Perpetual Swap'}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2.5 font-mono-num">
                <span className="text-lg font-bold text-slate-900 dark:text-white font-sans">
                  {selectedEntry.title}
                </span>
                <span className="text-3xl font-bold text-slate-900 dark:text-white">
                  {t ? fmtCryptoUsd(t.price) : '—'}
                </span>
                {t && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-sm font-semibold ${
                      t.changePct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {t.changePct >= 0 ? (
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
                    )}
                    {formatSignedPct(t.changePct)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleWatchlist(selectedSymbol)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  isStarred
                    ? 'border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={isStarred ? 'currentColor' : 'none'} />
                {isStarred ? 'Saved' : 'Watchlist'}
              </button>
              <button
                type="button"
                onClick={() => onOpenAlertModal(selectedSymbol, t?.price)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-700 dark:text-slate-200 hover:border-amber-500/60 transition-colors"
              >
                <BellPlus className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                Set Alert{activeAlertsCount > 0 ? ` (${activeAlertsCount})` : ''}
              </button>
              {onOpenChart && (
                <button
                  type="button"
                  onClick={() => onOpenChart(tvSymbol)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-blue-500/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/15 transition-colors whitespace-nowrap"
                >
                  <CandlestickChart className="w-3.5 h-3.5" aria-hidden="true" />
                  Open {tvSymbol}
                </button>
              )}
            </div>
          </div>

          {/* 24h Range Progress */}
          {t && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                <span>24h Low {fmtCryptoUsd(t.low24h)}</span>
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  24h Range Position
                </span>
                <span>24h High {fmtCryptoUsd(t.high24h)}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${t.changePct >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                  style={{
                    width: `${Math.max(
                      4,
                      Math.min(
                        100,
                        ((t.price - t.low24h) / Math.max(0.01, t.high24h - t.low24h)) * 100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Contract & Derivatives Telemetry Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-mono-num">
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Best Bid / Ask
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {t ? `${fmtCryptoUsd(t.bid)} / ${fmtCryptoUsd(t.ask)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Spread (bps)
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {t ? `${t.spreadBps.toFixed(2)} bps` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                24h Turnover
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {fmtCompactUsd(t?.volume24hUsd)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                24h Volume ({asset})
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {t
                  ? `${t.volume24h.toLocaleString('en-US', { maximumFractionDigits: 1 })} ${asset}`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                {mode === 'FUT' ? 'Funding · Next' : 'Execution Mode'}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {mode === 'FUT' && t
                  ? `${t.fundingRatePct !== undefined ? `${t.fundingRatePct >= 0 ? '+' : ''}${t.fundingRatePct.toFixed(4)}%` : '—'} · ${formatFundingCountdown(t.nextFundingTime)}`
                  : '1× Spot Cash'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                {mode === 'FUT' ? 'Open Interest · Basis' : 'TradingView Symbol'}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                {mode === 'FUT' && t ? (
                  <>
                    <span>{fmtCompactUsd(t.openInterestUsd)}</span>
                    {t.basisUsd !== undefined && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400">
                        ({t.basisUsd >= 0 ? '+' : ''}${t.basisUsd.toFixed(1)})
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-blue-600 dark:text-blue-400">{tvSymbol}</span>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Charts are consolidated on the dedicated TradingView Charts tab.</span>
            <span className="font-mono-num">
              {t?.instId ?? selectedSymbol}
            </span>
          </div>
        </section>

        {/* Right: Live 10-Layer DOM Order Book */}
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-3 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              Live {t?.instId ?? selectedSymbol} Order Book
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
