import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellPlus,
  CalendarClock,
  CandlestickChart,
  ExternalLink,
  Newspaper,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  GoldDeskResponse,
  GoldNewsCategory,
  GoldNewsResponse,
  GoldVenueCode,
} from '../types/market';
import { XauUsdDomPanel } from './XauUsdDomPanel';

interface GoldDeskViewProps {
  isDark: boolean;
  onOpenGoldAutoPilot?: () => void;
  onOpenXauAutoPilot?: () => void;
  onOpenXauChart?: () => void;
  onOpenAlertModal?: (symbol: string, presetPrice?: number) => void;
}

const VENUE_TABS: { id: GoldVenueCode; label: string; sub: string }[] = [
  { id: 'okx_xau', label: 'XAU Perp 10L', sub: 'XAU/USDT' },
  { id: 'binance', label: 'Binance', sub: 'PAXG/USDT' },
  { id: 'kraken', label: 'Kraken', sub: 'PAXG/USD' },
  { id: 'okx', label: 'OKX', sub: 'XAUT/USDT' },
];

const NEWS_FILTERS: { id: GoldNewsCategory; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'FED', label: 'Fed / FOMC' },
  { id: 'CPI', label: 'CPI / Inflation' },
  { id: 'NFP', label: 'NFP / Jobs' },
  { id: 'USD', label: 'USD / Yields' },
  { id: 'GOLD', label: 'Gold / XAU' },
];

const CATEGORY_LABELS: Record<Exclude<GoldNewsCategory, 'ALL'>, string> = {
  FED: 'Fed / FOMC',
  CPI: 'CPI',
  NFP: 'NFP / Jobs',
  USD: 'USD / Yields',
  GOLD: 'Gold',
};

function formatAssetPrice(price: number, symbol: string): string {
  if (!Number.isFinite(price)) return '—';
  if (symbol === 'EURUSD=X') return price.toFixed(4);
  if (symbol === '^TNX') return `${price.toFixed(3)}%`;
  if (symbol === 'INR=X') return `₹${price.toFixed(2)}`;
  if (symbol === 'DX-Y.NYB' || symbol === '^VIX') return price.toFixed(2);
  if (symbol === '^GSPC') return price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatCalendarTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function GoldDeskView({
  isDark,
  onOpenGoldAutoPilot,
  onOpenXauAutoPilot,
  onOpenXauChart,
  onOpenAlertModal,
}: GoldDeskViewProps) {
  const [venue, setVenue] = useState<GoldVenueCode>('okx_xau');
  const [liveOn, setLiveOn] = useState(true);
  const [desk, setDesk] = useState<GoldDeskResponse | null>(null);
  const [newsData, setNewsData] = useState<GoldNewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [newsLoading, setNewsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newsFilter, setNewsFilter] = useState<GoldNewsCategory>('ALL');

  const fetchDesk = useCallback(async (targetVenue: GoldVenueCode, force = false) => {
    try {
      const qs = `venue=${encodeURIComponent(targetVenue)}${force ? '&force=1' : ''}`;
      const res = await fetch(`/api/market/gold?${qs}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as GoldDeskResponse;
      setDesk(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live gold data');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchNews = useCallback(async (force = false) => {
    try {
      const res = await fetch(`/api/market/gold-news${force ? '?force=1' : ''}`);
      if (!res.ok) return;
      const json = (await res.json()) as GoldNewsResponse;
      setNewsData(json);
    } catch {
      // Transient network error — keep existing headlines/calendar and retry on next poll
    } finally {
      setNewsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDesk(venue);
    if (!liveOn) return;
    const id = window.setInterval(() => {
      void fetchDesk(venue);
    }, 5_000);
    return () => window.clearInterval(id);
  }, [venue, liveOn, fetchDesk]);

  useEffect(() => {
    void fetchNews();
    const id = window.setInterval(() => {
      void fetchNews();
    }, 180_000);
    return () => window.clearInterval(id);
  }, [fetchNews]);

  const filteredNews = useMemo(() => {
    const all = newsData?.news ?? [];
    if (newsFilter === 'ALL') return all;
    return all.filter((item) => item.category === newsFilter);
  }, [newsData, newsFilter]);

  const gold = desk?.gold ?? null;
  const xauSpot = desk?.xauSpot ?? null;
  const book = desk?.orderBook ?? null;
  const sentiment = desk?.sentiment ?? null;
  const maxCumQty = useMemo(() => {
    if (!book) return 1;
    return Math.max(
      0.0001,
      ...book.bids.map((b) => b.totalQty),
      ...book.asks.map((a) => a.totalQty),
    );
  }, [book]);

  const sentimentPct = sentiment ? ((sentiment.score + 100) / 200) * 100 : 50;

  return (
    <div className="space-y-4">
      {/* Header Strip */}
      <div className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] px-4 py-3.5 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              XAU/USD Spot &amp; Gold Desk
            </h2>
            {gold && (
              <div className="inline-flex items-baseline gap-2 font-mono-num">
                <span className="text-base font-bold text-amber-600 dark:text-amber-400">
                  ${gold.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    gold.changePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {gold.changePct >= 0 ? '+' : ''}
                  {gold.changePct.toFixed(2)}%
                </span>
              </div>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
            <span className="whitespace-nowrap">COMEX GC=F Live</span>
            {xauSpot && (
              <span className="inline-flex flex-wrap items-center gap-x-1.5 text-slate-700 dark:text-slate-200 font-semibold">
                <span className="whitespace-nowrap">XAU/USD Spot ${xauSpot.price.toFixed(2)}</span>
                <span className="font-normal text-slate-400 whitespace-nowrap">
                  (Sprd ${xauSpot.spread.toFixed(2)}
                  {gold ? ` · Basis ${gold.price - xauSpot.price >= 0 ? '+' : ''}$${(gold.price - xauSpot.price).toFixed(2)}` : ''})
                </span>
              </span>
            )}
            {!xauSpot && sentiment?.futuresBasis !== null && sentiment?.futuresBasis !== undefined && (
              <span className="whitespace-nowrap">
                Basis {sentiment.futuresBasis >= 0 ? '+' : ''}
                ${sentiment.futuresBasis.toFixed(2)}
              </span>
            )}
            {sentiment?.goldSilverRatio !== null && sentiment?.goldSilverRatio !== undefined && (
              <span className="whitespace-nowrap">Au/Ag {sentiment.goldSilverRatio.toFixed(1)}</span>
            )}
            {sentiment?.estimatedMcxPer10g !== null && sentiment?.estimatedMcxPer10g !== undefined && (
              <span className="whitespace-nowrap">
                Est. MCX ₹{sentiment.estimatedMcxPer10g.toLocaleString('en-IN')}/10g
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 w-full xl:w-auto xl:shrink-0">
          <div
            role="group"
            aria-label="Gold order book venue"
            className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#0A101B] p-0.5"
          >
            {VENUE_TABS.map((t) => {
              const active = venue === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setVenue(t.id)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setLiveOn((v) => !v)}
            aria-pressed={liveOn}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
              liveOn
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-600 dark:text-slate-300'
            }`}
          >
            {liveOn ? <Pause className="w-3 h-3" aria-hidden="true" /> : <Play className="w-3 h-3" aria-hidden="true" />}
            {liveOn ? '5s Live' : 'Paused'}
          </button>

          <button
            type="button"
            onClick={() => {
              void fetchDesk(venue, true);
              void fetchNews(true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>

          {onOpenXauAutoPilot && (
            <button
              type="button"
              onClick={onOpenXauAutoPilot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              Auto-Trade XAUUSD
            </button>
          )}

          {onOpenGoldAutoPilot && (
            <button
              type="button"
              onClick={onOpenGoldAutoPilot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-700 transition-colors whitespace-nowrap"
            >
              Auto-Trade Gold
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-950/20 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          Live feed notice: {error}
        </div>
      )}

      {/* Row 1: XAU/USD Spot & COMEX Benchmark Telemetry | Live 10-Layer DOM */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(340px,1fr)] gap-4 items-start">
        <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                XAU/USD Spot · COMEX GC=F Benchmark
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-2.5 font-mono-num">
                <span className="text-3xl font-bold text-slate-900 dark:text-white">
                  {xauSpot ? `$${xauSpot.price.toFixed(2)}` : gold ? `$${gold.price.toFixed(2)}` : '—'}
                </span>
                {xauSpot && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-sm font-semibold ${
                      xauSpot.changePct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {xauSpot.changePct >= 0 ? (
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
                    )}
                    {xauSpot.change >= 0 ? '+' : ''}
                    {xauSpot.change.toFixed(2)} ({xauSpot.changePct >= 0 ? '+' : ''}
                    {xauSpot.changePct.toFixed(2)}%)
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenAlertModal && xauSpot && (
                <button
                  type="button"
                  onClick={() => onOpenAlertModal('XAUUSD', xauSpot.price)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-700 dark:text-slate-200 hover:border-amber-500/60 transition-colors whitespace-nowrap"
                >
                  <BellPlus className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                  Set Alert
                </button>
              )}
              {onOpenXauChart && (
                <button
                  type="button"
                  onClick={onOpenXauChart}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-blue-500/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/15 transition-colors whitespace-nowrap"
                >
                  <CandlestickChart className="w-3.5 h-3.5" aria-hidden="true" />
                  Open TradingView Chart
                </button>
              )}
            </div>
          </div>

          {/* 24h Range Progress */}
          {xauSpot && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                <span>24h Low ${xauSpot.dayLow.toFixed(2)}</span>
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Spot Range Position
                </span>
                <span>24h High ${xauSpot.dayHigh.toFixed(2)}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
                <div
                  className="h-full bg-amber-500 rounded-full"
                  style={{
                    width: `${Math.max(
                      4,
                      Math.min(
                        100,
                        ((xauSpot.price - xauSpot.dayLow) /
                          Math.max(0.01, xauSpot.dayHigh - xauSpot.dayLow)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Key Spot & COMEX Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-mono-num">
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Spot Bid / Ask
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {xauSpot ? `$${xauSpot.bid.toFixed(2)} / $${xauSpot.ask.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Spread
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {xauSpot ? `$${xauSpot.spread.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                COMEX GC=F / Prev
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {gold ? `$${gold.price.toFixed(2)} / $${gold.prevClose.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Futures Basis
              </div>
              <div className="mt-0.5 font-semibold text-amber-600 dark:text-amber-400">
                {gold && xauSpot
                  ? `${gold.price - xauSpot.price >= 0 ? '+' : ''}$${(gold.price - xauSpot.price).toFixed(2)}`
                  : sentiment?.futuresBasis !== null && sentiment?.futuresBasis !== undefined
                    ? `${sentiment.futuresBasis >= 0 ? '+' : ''}$${sentiment.futuresBasis.toFixed(2)}`
                    : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Au / Ag Ratio
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {sentiment?.goldSilverRatio !== null && sentiment?.goldSilverRatio !== undefined
                  ? sentiment.goldSilverRatio.toFixed(1)
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                Est. MCX / 10g
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {sentiment?.estimatedMcxPer10g !== null && sentiment?.estimatedMcxPer10g !== undefined
                  ? `₹${sentiment.estimatedMcxPer10g.toLocaleString('en-IN')}`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Charts are consolidated on the dedicated TradingView Charts tab.</span>
            {gold && (
              <span className="font-mono-num">
                COMEX Range ${gold.dayLow.toFixed(2)} – ${gold.dayHigh.toFixed(2)}
              </span>
            )}
          </div>
        </section>

        {/* Order Book (DOM): full 10-layer institutional panel for XAU Perp, 5-layer view for physical gold tokens */}
        {venue === 'okx_xau' ? (
          <XauUsdDomPanel
            orderBook={book}
            venue={venue}
            isDark={isDark}
            loading={loading}
          />
        ) : (
        <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-4 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {book?.depthLevels ?? 5}-Layer Gold Order Book (DOM)
              </h3>
              <p className="text-[11px] text-slate-400">
                {book ? `${book.venueName} · ${book.pairLabel} (1:1 physical gold proxy)` : 'Connecting to live order book...'}
              </p>
            </div>
            {book && (
              <span
                className={`text-[11px] font-semibold whitespace-nowrap ${
                  book.buyPressurePct >= 55
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : book.buyPressurePct <= 45
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {book.imbalanceLabel}
              </span>
            )}
          </div>

          {!book || (book.bids.length === 0 && book.asks.length === 0) ? (
            <div className="flex-1 min-h-[210px] flex items-center justify-center text-xs text-slate-400">
              {loading ? 'Loading 5-layer gold book...' : 'Order book temporarily unavailable — try switching venue.'}
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-3">
              {/* Bid / Ask Pressure Meter */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono-num mb-1">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Bids {book.buyPressurePct.toFixed(1)}% ({book.top5BidQty.toFixed(2)} oz)
                  </span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    Asks {(100 - book.buyPressurePct).toFixed(1)}% ({book.top5AskQty.toFixed(2)} oz)
                  </span>
                </div>
                <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="w-full h-2 rounded-full overflow-hidden block" aria-hidden="true">
                  <rect x={0} y={0} width={100} height={6} fill="#ef4444" />
                  <rect x={0} y={0} width={book.buyPressurePct} height={6} fill="#10b981" />
                </svg>
              </div>

              {/* 5-Layer Side-by-Side Ladder */}
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
                {/* Bids Column */}
                <div>
                  <div className="flex justify-between text-[10px] uppercase text-slate-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                    <span>Qty (oz)</span>
                    <span>Bid</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {book.bids.map((b) => {
                      const pct = Math.max(6, Math.round((b.totalQty / maxCumQty) * 100));
                      return (
                        <div key={`b-${b.level}`} className="relative py-1.5 px-1 flex items-center justify-between overflow-hidden">
                          <svg
                            viewBox="0 0 100 24"
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            aria-hidden="true"
                          >
                            <rect
                              x={100 - pct}
                              y={0}
                              width={pct}
                              height={24}
                              fill={isDark ? 'rgba(16,185,129,0.16)' : 'rgba(16,185,129,0.13)'}
                            />
                          </svg>
                          <span className="relative text-slate-700 dark:text-slate-300">
                            {b.qty.toFixed(3)}
                          </span>
                          <span className="relative font-semibold text-emerald-600 dark:text-emerald-400">
                            {b.price.toFixed(2)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Asks Column */}
                <div>
                  <div className="flex justify-between text-[10px] uppercase text-slate-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                    <span>Ask</span>
                    <span>Qty (oz)</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {book.asks.map((a) => {
                      const pct = Math.max(6, Math.round((a.totalQty / maxCumQty) * 100));
                      return (
                        <div key={`a-${a.level}`} className="relative py-1.5 px-1 flex items-center justify-between overflow-hidden">
                          <svg
                            viewBox="0 0 100 24"
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            aria-hidden="true"
                          >
                            <rect
                              x={0}
                              y={0}
                              width={pct}
                              height={24}
                              fill={isDark ? 'rgba(239,68,68,0.16)' : 'rgba(239,68,68,0.13)'}
                            />
                          </svg>
                          <span className="relative font-semibold text-rose-600 dark:text-rose-400">
                            {a.price.toFixed(2)}
                          </span>
                          <span className="relative text-slate-700 dark:text-slate-300">
                            {a.qty.toFixed(3)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Real 5-Level Liquidity Summary (USD Notional + Spread bps + Futures Basis) */}
              <div className="mt-auto space-y-2.5">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      Bid Liquidity (L1–5)
                    </div>
                    <div className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">
                      $
                      {Math.round(
                        book.bids.reduce((sum, b) => sum + b.price * b.qty, 0),
                      ).toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      Ask Liquidity (L1–5)
                    </div>
                    <div className="font-mono-num font-semibold text-rose-600 dark:text-rose-400">
                      $
                      {Math.round(
                        book.asks.reduce((sum, a) => sum + a.price * a.qty, 0),
                      ).toLocaleString('en-US')}
                    </div>
                  </div>
                </div>

                {/* Spread / Mid / Basis Footer */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  <span>Mid ${book.midPrice.toFixed(2)}</span>
                  <span>
                    Spread {book.spread !== null ? `$${book.spread.toFixed(2)}` : '—'}
                    {book.spreadPct !== null
                      ? ` (${(book.spreadPct * 100).toFixed(2)} bps)`
                      : ''}
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>
        )}
      </div>

      {/* Row 2: Gold Macro Sentiment Score + Related Macro Drivers */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(320px,0.92fr)_minmax(0,1.38fr)] gap-4">
        {/* Gold Macro Sentiment Score */}
        <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-4 flex flex-col">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Gold Market Sentiment
              </h3>
              <p className="text-[11px] text-slate-400">Macro drivers + {book?.depthLevels ?? 5}-layer DOM + news tone</p>
            </div>
            {sentiment && (
              <div className="text-right">
                <div
                  className={`inline-flex items-center gap-0.5 text-sm font-bold uppercase ${
                    sentiment.label === 'bullish'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : sentiment.label === 'bearish'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {sentiment.label === 'bullish' && <ArrowUpRight className="w-4 h-4" aria-hidden="true" />}
                  {sentiment.label === 'bearish' && <ArrowDownRight className="w-4 h-4" aria-hidden="true" />}
                  {sentiment.label}
                </div>
                <div className="text-[11px] font-mono-num text-slate-400">
                  {sentiment.score >= 0 ? '+' : ''}{sentiment.score} / 100
                </div>
              </div>
            )}
          </div>

          <div className="mt-3">
            <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="w-full h-2 rounded-full overflow-hidden block" aria-hidden="true">
              <defs>
                <linearGradient id="goldSentBar" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#ef4444" />
                  <stop offset="50%" stopColor="#64748b" />
                  <stop offset="100%" stopColor="#10b981" />
                </linearGradient>
              </defs>
              <rect x={0} y={0} width={100} height={8} fill="url(#goldSentBar)" />
              <rect x={Math.max(0, Math.min(97, sentimentPct - 1.5))} y={0} width={3} height={8} fill="#ffffff" />
            </svg>
            <div className="flex justify-between text-[10px] text-slate-400 mt-1 font-mono-num">
              <span>-100 Bearish</span>
              <span>0 Neutral</span>
              <span>+100 Bullish</span>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 flex-1">
            {(sentiment?.factors ?? []).map((f) => (
              <div
                key={f.label}
                className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-0"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{f.label}</div>
                  <div className="text-[10px] text-slate-400 truncate font-mono-num">{f.detail}</div>
                </div>
                <span
                  className={`font-mono-num font-semibold whitespace-nowrap ${
                    f.points > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : f.points < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {f.points > 0 ? '+' : ''}{f.points} pts
                </span>
              </div>
            ))}
          </div>

          {sentiment && (
            <p className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              {sentiment.summary}
            </p>
          )}
        </section>

        {/* Related Assets Correlation Grid */}
        <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Related Macro Assets &amp; Gold Drivers
              </h3>
              <p className="text-[11px] text-slate-400">
                Live cross-asset moves showing real-time tailwinds vs headwinds for Gold
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {(desk?.relatedAssets ?? []).map((asset) => {
            const impactText =
              asset.goldImpact === 'bullish'
                ? 'Bullish Au'
                : asset.goldImpact === 'bearish'
                  ? 'Bearish Au'
                  : 'Neutral';
            return (
              <div
                key={asset.symbol}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0A101B] p-2.5 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                    {asset.shortLabel}
                  </span>
                  <span className="text-[9px] uppercase text-slate-400">
                    {asset.relation === 'inverse' ? 'Inv' : asset.relation === 'safe_haven' ? 'Fear' : asset.relation === 'inflation' ? 'Infl' : asset.relation === 'fx' ? 'FX' : 'Pos'}
                  </span>
                </div>
                <div className="mt-1 text-xs font-bold font-mono-num text-slate-900 dark:text-slate-100">
                  {formatAssetPrice(asset.price, asset.symbol)}
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono-num">
                  <span
                    className={
                      asset.changePct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-rose-600 dark:text-rose-400 font-semibold'
                    }
                  >
                    {asset.changePct >= 0 ? '+' : ''}{asset.changePct.toFixed(2)}%
                  </span>
                </div>
                <div
                  className={`mt-1 pt-1 border-t border-slate-200/70 dark:border-slate-800/80 text-[10px] font-semibold ${
                    asset.goldImpact === 'bullish'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : asset.goldImpact === 'bearish'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {impactText}
                </div>
              </div>
            );
          })}
        </div>
        </section>
      </div>

      {/* Row 3: Economic Calendar (NFP, CPI, Fed) + Gold Macro News Feed on SAME page */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)] gap-4">
        {/* Macro Economic Calendar */}
        <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                Macro Calendar (NFP · CPI · Fed)
              </h3>
              <p className="text-[11px] text-slate-400">Live weekly releases driving gold volatility</p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[460px] overflow-y-auto grid-scroll">
            {newsLoading && !newsData ? (
              <div className="p-6 text-center text-xs text-slate-400">Loading macro calendar...</div>
            ) : (newsData?.calendar ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No high/medium USD macro releases scheduled for this feed window.
              </div>
            ) : (
              (newsData?.calendar ?? []).map((ev) => (
                <div key={ev.id} className="px-4 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/25">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold font-mono-num text-slate-500 dark:text-slate-400">
                          {ev.country}
                        </span>
                        <span
                          className={`text-[10px] font-semibold uppercase ${
                            ev.impact === 'High'
                              ? 'text-rose-600 dark:text-rose-400'
                              : ev.impact === 'Medium'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {ev.impact}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {ev.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{ev.goldSensitivity}</div>
                    </div>
                    <div className="text-right shrink-0 font-mono-num text-[10px] text-slate-400">
                      <div>{formatCalendarTime(ev.date)}</div>
                      {(ev.forecast || ev.previous) && (
                        <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                          {ev.forecast ? `F: ${ev.forecast}` : ''}
                          {ev.forecast && ev.previous ? ' · ' : ''}
                          {ev.previous ? `P: ${ev.previous}` : ''}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Live Gold & Macro News Feed */}
        <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Newspaper className="w-3.5 h-3.5 text-blue-500" aria-hidden="true" />
                Live Gold &amp; Macro News
              </h3>
              <p className="text-[11px] text-slate-400">
                Real-time headlines on Gold, NFP, CPI, Fed speeches &amp; USD
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {NEWS_FILTERS.map((f) => {
                const active = newsFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setNewsFilter(f.id)}
                    aria-pressed={active}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[460px] overflow-y-auto grid-scroll">
            {newsLoading && !newsData ? (
              <div className="p-6 text-center text-xs text-slate-400">Loading live gold news...</div>
            ) : filteredNews.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No headlines matched this topic filter yet.
              </div>
            ) : (
              filteredNews.map((item) => (
                <a
                  key={item.id}
                  href={item.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block px-4 py-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors group"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 leading-snug">
                        {item.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px]">
                        <span className="font-semibold text-blue-600 dark:text-blue-400 uppercase">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">{item.source}</span>
                        <span className="text-slate-400 font-mono-num">
                          {formatRelativeTime(item.publishedAt)}
                        </span>
                        {item.goldImpact !== 'neutral' && (
                          <span
                            className={`font-semibold ${
                              item.goldImpact === 'bullish'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {item.goldImpact === 'bullish' ? 'Bullish Gold' : 'Bearish Gold'}
                          </span>
                        )}
                      </div>
                    </div>
                    <ExternalLink
                      className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-500 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  </div>
                </a>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
