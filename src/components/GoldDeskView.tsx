import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ExternalLink,
  Newspaper,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  Candle,
  ChartOverlays,
  GoldDeskResponse,
  GoldIntradayPoint,
  GoldNewsCategory,
  GoldNewsResponse,
  GoldVenueCode,
  Timeframe,
  XauUsdChartResponse,
} from '../types/market';
import { buildXauUsdStockQuote } from '../utils/xauusdChart';
import { LiveChart } from './LiveChart';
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

function GoldIntradayChart({
  points,
  prevClose,
  isDark,
}: {
  points: GoldIntradayPoint[];
  prevClose: number;
  isDark: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 460;
  const height = 220;
  const padL = 54;
  const padR = 12;
  const padT = 16;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  if (points.length === 0) {
    return (
      <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
        Loading COMEX Gold intraday curve...
      </div>
    );
  }

  const prices = points.map((p) => p.price);
  let minY = Math.min(...prices, prevClose > 0 ? prevClose : prices[0]);
  let maxY = Math.max(...prices, prevClose > 0 ? prevClose : prices[0]);
  if (maxY === minY) {
    minY -= 2;
    maxY += 2;
  } else {
    const pad = (maxY - minY) * 0.14;
    minY -= pad;
    maxY += pad;
  }

  const toX = (i: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const toY = (v: number) => padT + plotH - ((v - minY) / Math.max(1e-6, maxY - minY)) * plotH;

  const last = points[points.length - 1];
  const isUp = prevClose > 0 ? last.price >= prevClose : last.price >= points[0].price;
  const stroke = isUp
    ? isDark ? '#fbbf24' : '#d97706'
    : isDark ? '#f87171' : '#dc2626';
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const labelFill = isDark ? '#64748b' : '#94a3b8';

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(2)} ${toY(p.price).toFixed(2)}`)
    .join(' ');
  const areaPath =
    points.length > 1
      ? `${linePath} L ${toX(points.length - 1).toFixed(2)} ${(padT + plotH).toFixed(2)} L ${toX(0).toFixed(2)} ${(padT + plotH).toFixed(2)} Z`
      : '';

  const active = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const yTicks = [maxY, (maxY + minY) / 2, minY];

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[220px] select-none overflow-visible"
        role="img"
        aria-label="COMEX Gold futures intraday price chart"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const clamped = Math.max(padL, Math.min(width - padR, relX));
          const idx = Math.round(((clamped - padL) / plotW) * (points.length - 1));
          setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="goldCurveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={isDark ? 0.28 : 0.2} />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((val, i) => {
          const y = toY(val);
          return (
            <g key={i}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke={gridStroke} strokeWidth="1" />
              <text
                x={padL - 7}
                y={y + 4}
                textAnchor="end"
                fill={labelFill}
                fontSize="10"
                className="font-mono-num"
              >
                {val.toFixed(0)}
              </text>
            </g>
          );
        })}

        {prevClose > 0 && (
          <line
            x1={padL}
            x2={width - padR}
            y1={toY(prevClose)}
            y2={toY(prevClose)}
            stroke={isDark ? '#475569' : '#94a3b8'}
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}

        {areaPath && <path d={areaPath} fill="url(#goldCurveFill)" />}
        <path d={linePath} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />

        {active && (
          <g pointerEvents="none">
            <line
              x1={toX(hoverIdx!)}
              x2={toX(hoverIdx!)}
              y1={padT}
              y2={padT + plotH}
              stroke={isDark ? '#64748b' : '#94a3b8'}
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <circle
              cx={toX(hoverIdx!)}
              cy={toY(active.price)}
              r={4.5}
              fill={stroke}
              stroke={isDark ? '#0F1725' : '#ffffff'}
              strokeWidth="2"
            />
          </g>
        )}

        <text x={padL} y={height - 5} fill={labelFill} fontSize="9.5" textAnchor="start">
          {new Date(points[0].time * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
        </text>
        <text x={width - padR} y={height - 5} fill={labelFill} fontSize="9.5" textAnchor="end">
          {new Date(last.time * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
        </text>
      </svg>

      {active && (
        <div className="pointer-events-none absolute top-1 left-14 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0A101B]/95 text-[11px] font-mono-num">
          <span className="font-semibold text-slate-900 dark:text-white">
            ${active.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>{' '}
          <span className="text-slate-400">
            · {new Date(active.time * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      )}
    </div>
  );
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
  const [chartTab, setChartTab] = useState<'xauusd' | 'comex'>('xauusd');
  const [xauTf, setXauTf] = useState<Timeframe>('5m');
  const [xauCandles, setXauCandles] = useState<Candle[]>([]);
  const [xauChartLoading, setXauChartLoading] = useState(true);
  const [xauOverlays, setXauOverlays] = useState<ChartOverlays>({
    vwap: true,
    ema20: true,
    ema50: false,
    bollinger: false,
    volume: true,
    rsi: false,
  });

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

  const fetchXauCandles = useCallback(async (tf: Timeframe, force = false) => {
    try {
      const qs = `tf=${encodeURIComponent(tf)}${force ? '&force=1' : ''}`;
      const res = await fetch(`/api/market/xauusd/chart?${qs}`);
      if (!res.ok) return;
      const json = (await res.json()) as XauUsdChartResponse;
      if (Array.isArray(json.candles) && json.candles.length > 0) {
        setXauCandles(json.candles);
      }
    } catch {
      // Retain existing candles during transient hiccup
    } finally {
      setXauChartLoading(false);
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
    setXauChartLoading(true);
    void fetchXauCandles(xauTf);
    if (!liveOn) return;
    const pollMs = xauTf === '1m' ? 5_000 : 12_000;
    const id = window.setInterval(() => {
      void fetchXauCandles(xauTf);
    }, pollMs);
    return () => window.clearInterval(id);
  }, [xauTf, liveOn, fetchXauCandles]);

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
  const xauStockQuote = useMemo(
    () => buildXauUsdStockQuote(xauSpot, xauCandles),
    [xauSpot, xauCandles],
  );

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
              void fetchXauCandles(xauTf, true);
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

      {/* Row 1: Interactive XAU/USD Candlestick Chart (or COMEX GC=F) | Live 10-Layer DOM */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.42fr)_minmax(340px,0.98fr)] gap-4 items-start">
        <div className="space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div
              role="group"
              aria-label="Gold chart feed"
              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A101B] p-0.5"
            >
              <button
                type="button"
                onClick={() => setChartTab('xauusd')}
                aria-pressed={chartTab === 'xauusd'}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  chartTab === 'xauusd'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                XAU/USD Spot Candles
              </button>
              <button
                type="button"
                onClick={() => setChartTab('comex')}
                aria-pressed={chartTab === 'comex'}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  chartTab === 'comex'
                    ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                COMEX GC=F Curve
              </button>
            </div>
            {xauSpot && (
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Bid ${xauSpot.bid.toFixed(2)} · Ask ${xauSpot.ask.toFixed(2)} · Spread ${xauSpot.spread.toFixed(2)}
              </span>
            )}
          </div>

          {chartTab === 'xauusd' ? (
            <LiveChart
              stock={xauStockQuote}
              timeframe={xauTf}
              onTimeframeChange={setXauTf}
              overlays={xauOverlays}
              onToggleOverlay={(key) =>
                setXauOverlays((prev) => ({ ...prev, [key]: !prev[key] }))
              }
              alertsForStock={[]}
              isWatchlisted={false}
              onToggleWatchlist={() => {
                if (onOpenXauChart) onOpenXauChart();
              }}
              onOpenAlertModal={(sym, price) => {
                if (onOpenAlertModal) onOpenAlertModal(sym, price);
                else if (onOpenXauChart) onOpenXauChart();
              }}
              onExpandChart={onOpenXauChart}
              isDark={isDark}
              height={410}
              externalCandles={xauCandles}
              chartLoading={xauChartLoading && xauCandles.length === 0}
            />
          ) : (
            <section className="rounded-lg border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-4 flex flex-col">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    COMEX Gold Futures (GC=F) Intraday
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    5-minute live futures curve vs previous settle
                  </p>
                </div>
                {gold && (
                  <div className="text-right font-mono-num text-[11px] text-slate-400 shrink-0 whitespace-nowrap">
                    <div>H ${gold.dayHigh.toFixed(2)}</div>
                    <div>L ${gold.dayLow.toFixed(2)}</div>
                  </div>
                )}
              </div>
              <div className="my-4">
                <GoldIntradayChart
                  points={desk?.goldCandles ?? []}
                  prevClose={gold?.prevClose ?? 0}
                  isDark={isDark}
                />
              </div>
              <div className="mt-auto pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono-num text-slate-400">
                <span>Prev Settle ${gold ? gold.prevClose.toFixed(2) : '—'}</span>
                <span>
                  Day Chg{' '}
                  <span
                    className={
                      (gold?.change ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {gold ? `${gold.change >= 0 ? '+' : ''}${gold.change.toFixed(2)} (${gold.changePct >= 0 ? '+' : ''}${gold.changePct.toFixed(2)}%)` : '—'}
                  </span>
                </span>
              </div>
            </section>
          )}
        </div>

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
