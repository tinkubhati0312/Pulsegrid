import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellPlus,
  Maximize2,
  Star,
} from 'lucide-react';
import type {
  AlertRule,
  Candle,
  ChartOverlays,
  StockQuote,
  Timeframe,
} from '../types/market';
import {
  calculateBollingerBands,
  calculateEMA,
  calculateRSI,
  calculateVWAP,
  formatPrice,
  formatSignedPct,
  formatVolume,
} from '../utils/indicators';

interface LiveChartProps {
  stock: StockQuote;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  overlays: ChartOverlays;
  onToggleOverlay: (key: keyof ChartOverlays) => void;
  alertsForStock: AlertRule[];
  isWatchlisted: boolean;
  onToggleWatchlist: (symbol: string) => void;
  onOpenAlertModal: (symbol: string, presetPrice?: number) => void;
  onExpandChart?: () => void;
  isDark: boolean;
  height?: number;
  externalCandles?: Candle[];
  chartLoading?: boolean;
  chartError?: string | null;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1H', '1D'];

const OVERLAY_LABELS: { key: keyof ChartOverlays; label: string }[] = [
  { key: 'vwap', label: 'VWAP' },
  { key: 'ema20', label: 'EMA 20' },
  { key: 'ema50', label: 'EMA 50' },
  { key: 'bollinger', label: 'BB' },
  { key: 'volume', label: 'Vol' },
  { key: 'rsi', label: 'RSI' },
];

function formatAxisTime(unixSec: number, tf: Timeframe): string {
  const d = new Date(unixSec * 1000);
  if (tf === '1D') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LiveChart({
  stock,
  timeframe,
  onTimeframeChange,
  overlays,
  onToggleOverlay,
  alertsForStock,
  isWatchlisted,
  onToggleWatchlist,
  onOpenAlertModal,
  onExpandChart,
  isDark,
  height = 380,
  externalCandles,
  chartLoading = false,
  chartError = null,
}: LiveChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(640);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverPrice, setHoverPrice] = useState<number | null>(null);

  const candles = useMemo(() => {
    if (externalCandles && externalCandles.length > 0) {
      return externalCandles;
    }
    return stock.candles;
  }, [externalCandles, stock.candles]);

  const computed = useMemo(() => {
    const closes = candles.map((c) => c.close);
    return {
      vwap: calculateVWAP(candles),
      ema20: calculateEMA(closes, 20),
      ema50: calculateEMA(closes, 50),
      bb: calculateBollingerBands(closes, 20, 2),
      rsi: calculateRSI(closes, 14),
    };
  }, [candles]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 120) setCanvasWidth(w);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const priceAlerts = useMemo(
    () =>
      alertsForStock.filter(
        (a) =>
          a.enabled &&
          (a.condition === 'price_above' || a.condition === 'price_below'),
      ),
    [alertsForStock],
  );

  // Canvas geometry constants stored for mouse crosshair inversion
  const layoutRef = useRef({
    padLeft: 12,
    padRight: 68,
    padTop: 14,
    padBottom: 24,
    priceTop: 14,
    priceHeight: 220,
    minPrice: 0,
    maxPrice: 1,
    plotW: 500,
    candleCount: 1,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(canvasWidth * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padLeft = 10;
    const padRight = 72;
    const padTop = 12;
    const padBottom = 24;
    const plotW = Math.max(100, canvasWidth - padLeft - padRight);
    const totalInnerH = Math.max(120, height - padTop - padBottom);

    const rsiPaneH = overlays.rsi ? Math.round(totalInnerH * 0.24) : 0;
    const gapH = overlays.rsi ? 14 : 0;
    const priceHeight = totalInnerH - rsiPaneH - gapH;
    const priceTop = padTop;
    const rsiTop = priceTop + priceHeight + gapH;

    // Color palette matching Liquidity Observer obsidian dark / alabaster light theme
    const gridColor = isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.06)';
    const axisText = isDark ? '#94A3B8' : '#64748B';
    const bullColor = isDark ? '#10B981' : '#059669';
    const bearColor = isDark ? '#F43F5E' : '#E11D48';
    const bullVol = isDark ? 'rgba(16,185,129,0.26)' : 'rgba(5,150,105,0.20)';
    const bearVol = isDark ? 'rgba(244,63,94,0.26)' : 'rgba(225,29,72,0.20)';
    const crosshairColor = isDark ? 'rgba(148,163,184,0.5)' : 'rgba(71,85,105,0.45)';
    const bgColor = isDark ? '#0F1725' : '#FFFFFF';
    const labelBg = isDark ? '#1E293B' : '#0F172A';

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvasWidth, height);

    // Price range across candles, visible overlays, and alert lines
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 1;
    for (let i = 0; i < candles.length; i += 1) {
      const c = candles[i];
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
      if (c.volume > maxVol) maxVol = c.volume;
      if (overlays.bollinger) {
        const b = computed.bb[i];
        if (b.lower !== null && b.lower < minPrice) minPrice = b.lower;
        if (b.upper !== null && b.upper > maxPrice) maxPrice = b.upper;
      }
    }
    for (const alert of priceAlerts) {
      // Only stretch axis if alert is reasonably close (within 18% of current price)
      if (Math.abs(alert.threshold - stock.price) / stock.price <= 0.18) {
        if (alert.threshold < minPrice) minPrice = alert.threshold;
        if (alert.threshold > maxPrice) maxPrice = alert.threshold;
      }
    }

    const span = Math.max(maxPrice - minPrice, stock.price * 0.004);
    minPrice -= span * 0.08;
    maxPrice += span * 0.08;
    const priceRange = maxPrice - minPrice;

    layoutRef.current = {
      padLeft,
      padRight,
      padTop,
      padBottom,
      priceTop,
      priceHeight,
      minPrice,
      maxPrice,
      plotW,
      candleCount: candles.length,
    };

    const yForPrice = (p: number) =>
      priceTop + priceHeight - ((p - minPrice) / priceRange) * priceHeight;
    const xStep = plotW / candles.length;
    const xForIndex = (i: number) => padLeft + i * xStep + xStep / 2;
    const bodyW = Math.max(2, Math.min(10, xStep * 0.66));

    // Horizontal grid & price axis
    ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const gridSteps = 5;
    for (let i = 0; i <= gridSteps; i += 1) {
      const ratio = i / gridSteps;
      const p = maxPrice - ratio * priceRange;
      const y = Math.round(priceTop + ratio * priceHeight) + 0.5;
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = axisText;
      ctx.fillText(p.toFixed(2), padLeft + plotW + 8, y);
    }

    // Vertical time ticks
    const tickCount = Math.min(6, Math.max(3, Math.floor(plotW / 110)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i < tickCount; i += 1) {
      const idx = Math.min(
        candles.length - 1,
        Math.round((i / Math.max(1, tickCount - 1)) * (candles.length - 1)),
      );
      const x = xForIndex(idx);
      ctx.strokeStyle = gridColor;
      ctx.beginPath();
      ctx.moveTo(x, priceTop);
      ctx.lineTo(x, priceTop + priceHeight + (overlays.rsi ? gapH + rsiPaneH : 0));
      ctx.stroke();

      ctx.fillStyle = axisText;
      ctx.textAlign =
        i === 0 ? 'left' : i === tickCount - 1 ? 'right' : 'center';
      ctx.fillText(
        formatAxisTime(candles[idx].time, timeframe),
        i === 0 ? padLeft : i === tickCount - 1 ? padLeft + plotW : x,
        height - padBottom + 6,
      );
      ctx.textAlign = 'center';
    }

    // Volume bars inside bottom 22% of price pane
    if (overlays.volume) {
      const volMaxH = priceHeight * 0.24;
      for (let i = 0; i < candles.length; i += 1) {
        const c = candles[i];
        const barH = (c.volume / maxVol) * volMaxH;
        const x = xForIndex(i) - bodyW / 2;
        ctx.fillStyle = c.close >= c.open ? bullVol : bearVol;
        ctx.fillRect(x, priceTop + priceHeight - barH, bodyW, barH);
      }
    }

    // Bollinger Bands shaded band + lines
    if (overlays.bollinger) {
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < candles.length; i += 1) {
        const u = computed.bb[i].upper;
        if (u === null) continue;
        const x = xForIndex(i);
        const y = yForPrice(u);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      for (let i = candles.length - 1; i >= 0; i -= 1) {
        const l = computed.bb[i].lower;
        if (l === null) continue;
        ctx.lineTo(xForIndex(i), yForPrice(l));
      }
      ctx.closePath();
      ctx.fillStyle = isDark
        ? 'rgba(59,130,246,0.08)'
        : 'rgba(37,99,235,0.06)';
      ctx.fill();

      const drawBBLine = (key: 'upper' | 'lower') => {
        ctx.strokeStyle = isDark
          ? 'rgba(96,165,250,0.45)'
          : 'rgba(37,99,235,0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        let s = false;
        for (let i = 0; i < candles.length; i += 1) {
          const val = computed.bb[i][key];
          if (val === null) continue;
          const x = xForIndex(i);
          const y = yForPrice(val);
          if (!s) {
            ctx.moveTo(x, y);
            s = true;
          } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      drawBBLine('upper');
      drawBBLine('lower');
      ctx.restore();
    }

    // Candlesticks
    for (let i = 0; i < candles.length; i += 1) {
      const c = candles[i];
      const cx = xForIndex(i);
      const isBull = c.close >= c.open;
      const color = isBull ? bullColor : bearColor;
      const yHigh = yForPrice(c.high);
      const yLow = yForPrice(c.low);
      const yOpen = yForPrice(c.open);
      const yClose = yForPrice(c.close);

      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, yHigh);
      ctx.lineTo(Math.round(cx) + 0.5, yLow);
      ctx.stroke();

      const top = Math.min(yOpen, yClose);
      const rectH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, rectH);
    }

    // Helper for overlay line drawing
    const drawSeries = (series: (number | null)[], color: string, width = 1.5) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < series.length; i += 1) {
        const val = series[i];
        if (val === null) continue;
        const x = xForIndex(i);
        const y = yForPrice(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    if (overlays.vwap) drawSeries(computed.vwap, '#F59E0B', 1.6);
    if (overlays.ema20) drawSeries(computed.ema20, '#3B82F6', 1.4);
    if (overlays.ema50) drawSeries(computed.ema50, '#A78BFA', 1.4);

    // Active price alert lines directly on chart
    for (const alert of priceAlerts) {
      if (alert.threshold < minPrice || alert.threshold > maxPrice) continue;
      const y = yForPrice(alert.threshold);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#D97706';
      ctx.fillRect(padLeft + 4, y - 9, 86, 17);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `ALERT ${alert.threshold.toFixed(1)}`,
        padLeft + 8,
        y - 0.5,
      );
      ctx.restore();
    }

    // Current live price dashed line + axis pill
    const lastPriceY = yForPrice(stock.price);
    const liveColor = stock.changePct >= 0 ? bullColor : bearColor;
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = liveColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, lastPriceY);
    ctx.lineTo(padLeft + plotW, lastPriceY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = liveColor;
    ctx.fillRect(padLeft + plotW + 2, lastPriceY - 9, padRight - 4, 18);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 10.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(stock.price.toFixed(2), padLeft + plotW + 7, lastPriceY);
    ctx.restore();

    // RSI (14) sub-pane
    if (overlays.rsi) {
      ctx.strokeStyle = isDark ? '#1E293B' : '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, rsiTop - 6);
      ctx.lineTo(padLeft + plotW, rsiTop - 6);
      ctx.stroke();

      const yForRsi = (r: number) => rsiTop + rsiPaneH - (r / 100) * rsiPaneH;

      // 30 / 70 guide bands
      ctx.save();
      ctx.fillStyle = isDark
        ? 'rgba(148,163,184,0.06)'
        : 'rgba(100,116,139,0.06)';
      ctx.fillRect(padLeft, yForRsi(70), plotW, yForRsi(30) - yForRsi(70));
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.3)';
      [30, 70].forEach((lvl) => {
        const y = yForRsi(lvl);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.fillStyle = axisText;
        ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(lvl), padLeft + plotW + 8, y);
      });
      ctx.restore();

      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < computed.rsi.length; i += 1) {
        const val = computed.rsi[i];
        if (val === null) continue;
        const x = xForIndex(i);
        const y = yForRsi(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = axisText;
      ctx.font = '10px "Manrope", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`RSI(14): ${stock.rsi.toFixed(1)}`, padLeft + 4, rsiTop - 2);
    }

    // Hover Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < candles.length) {
      const cx = xForIndex(hoverIdx);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = crosshairColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, priceTop);
      ctx.lineTo(cx, priceTop + priceHeight + (overlays.rsi ? gapH + rsiPaneH : 0));
      ctx.stroke();

      if (hoverPrice !== null && hoverPrice >= minPrice && hoverPrice <= maxPrice) {
        const hy = yForPrice(hoverPrice);
        ctx.beginPath();
        ctx.moveTo(padLeft, hy);
        ctx.lineTo(padLeft + plotW, hy);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.fillStyle = labelBg;
        ctx.fillRect(padLeft + plotW + 2, hy - 9, padRight - 4, 18);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '10.5px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(hoverPrice.toFixed(2), padLeft + plotW + 7, hy);
      }
      ctx.restore();
    }
  }, [
    candles,
    canvasWidth,
    computed,
    height,
    hoverIdx,
    hoverPrice,
    isDark,
    overlays,
    priceAlerts,
    stock.changePct,
    stock.price,
    stock.rsi,
    timeframe,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const L = layoutRef.current;

    if (x < L.padLeft || x > L.padLeft + L.plotW) {
      setHoverIdx(null);
      setHoverPrice(null);
      return;
    }

    const idx = Math.floor(((x - L.padLeft) / L.plotW) * L.candleCount);
    setHoverIdx(Math.max(0, Math.min(L.candleCount - 1, idx)));

    if (y >= L.priceTop && y <= L.priceTop + L.priceHeight) {
      const ratio = (y - L.priceTop) / L.priceHeight;
      setHoverPrice(L.maxPrice - ratio * (L.maxPrice - L.minPrice));
    } else {
      setHoverPrice(null);
    }
  };

  const activeCandle =
    hoverIdx !== null && candles[hoverIdx]
      ? candles[hoverIdx]
      : candles[candles.length - 1];
  const isUp = stock.change >= 0;
  const dayRangePct = Math.max(
    0,
    Math.min(
      100,
      ((stock.price - stock.low) / Math.max(stock.high - stock.low, 0.01)) * 100,
    ),
  );

  return (
    <div className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden flex flex-col">
      {/* Header row */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className={`text-base font-bold tracking-tight whitespace-nowrap ${stock.symbol === 'XAUUSD' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
              {stock.symbol}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {stock.name}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{stock.symbol === 'XAUUSD' ? 'SPOT FX' : stock.market}</span>
            <span aria-hidden="true">·</span>
            <span>{stock.sector}</span>
            <span aria-hidden="true">·</span>
            <span>{stock.signal}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 leading-tight">
              {formatPrice(stock.price, stock.market)}
            </div>
            <div
              className={`inline-flex items-center gap-0.5 text-xs font-mono-num font-medium ${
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
              {stock.change >= 0 ? '+' : ''}
              {stock.change.toFixed(2)} ({formatSignedPct(stock.changePct)})
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleWatchlist(stock.symbol)}
              aria-label={
                isWatchlisted
                  ? `Remove ${stock.symbol} from watchlist`
                  : `Add ${stock.symbol} to watchlist`
              }
              className={`p-2 rounded-md border transition-colors ${
                isWatchlisted
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-500'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Star
                className="w-4 h-4"
                fill={isWatchlisted ? 'currentColor' : 'none'}
              />
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenAlertModal(
                  stock.symbol,
                  hoverPrice !== null
                    ? Math.round(hoverPrice * 100) / 100
                    : undefined,
                )
              }
              aria-label={`Create alert for ${stock.symbol}`}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:border-blue-500/50 transition-colors"
            >
              <BellPlus className="w-4 h-4" />
            </button>
            {onExpandChart && (
              <button
                type="button"
                onClick={onExpandChart}
                aria-label={`Expand chart for ${stock.symbol}`}
                className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Timeframe + Overlays Toolbar */}
      <div className="px-4 py-2 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 dark:bg-[#0A101B]">
        <div
          className="flex items-center gap-0.5 bg-slate-200/70 dark:bg-slate-800/80 p-0.5 rounded-md"
          role="group"
          aria-label="Chart timeframe"
        >
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange(tf)}
              className={`px-2.5 py-1 text-xs font-mono-num font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                timeframe === tf
                  ? 'bg-white dark:bg-[#0F1725] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-1 flex-wrap"
          role="group"
          aria-label="Technical indicator overlays"
        >
          {OVERLAY_LABELS.map(({ key, label }) => {
            const active = overlays[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => onToggleOverlay(key)}
                aria-pressed={active}
                className={`px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-500/60 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live OHLC readout strip */}
      {activeCandle && (
        <div className="px-4 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono-num text-slate-600 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/70">
          <span>
            O <strong className="text-slate-900 dark:text-slate-200">{activeCandle.open.toFixed(2)}</strong>
          </span>
          <span>
            H <strong className="text-slate-900 dark:text-slate-200">{activeCandle.high.toFixed(2)}</strong>
          </span>
          <span>
            L <strong className="text-slate-900 dark:text-slate-200">{activeCandle.low.toFixed(2)}</strong>
          </span>
          <span>
            C{' '}
            <strong
              className={
                activeCandle.close >= activeCandle.open
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {activeCandle.close.toFixed(2)}
            </strong>
          </span>
          <span>
            Vol <strong className="text-slate-900 dark:text-slate-200">{formatVolume(activeCandle.volume)}</strong>
          </span>
          {overlays.vwap && (
            <span className="text-amber-600 dark:text-amber-400">
              VWAP {stock.vwap.toFixed(2)}
            </span>
          )}
          {overlays.ema20 && (
            <span className="text-blue-600 dark:text-blue-400">
              E20 {stock.ema20.toFixed(2)}
            </span>
          )}
        </div>
      )}

      {/* Interactive Canvas */}
      <div ref={containerRef} className="w-full relative select-none">
        {chartLoading && (
          <div className="absolute top-2 left-3 z-10 text-[11px] font-medium text-blue-600 dark:text-blue-400 bg-white/90 dark:bg-[#0F1725]/90 px-2 py-0.5 rounded">
            Loading live {timeframe} bars...
          </div>
        )}
        {chartError && !chartLoading && (
          <div className="absolute top-2 left-3 z-10 text-[11px] font-medium text-amber-600 dark:text-amber-400 bg-white/90 dark:bg-[#0F1725]/90 px-2 py-0.5 rounded">
            {chartError}
          </div>
        )}
        <canvas
          ref={canvasRef}
          data-testid="live-chart-canvas"
          aria-label={`Live candlestick chart for ${stock.symbol} on ${timeframe} timeframe`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setHoverIdx(null);
            setHoverPrice(null);
          }}
          onDoubleClick={() => {
            if (hoverPrice !== null) {
              onOpenAlertModal(stock.symbol, Math.round(hoverPrice * 100) / 100);
            }
          }}
          className="block w-full cursor-crosshair"
        />
      </div>

      {/* Key intraday stats footer */}
      <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/60 dark:bg-[#0A101B] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <div className="text-slate-500 dark:text-slate-400">Day Range</div>
          <div className="mt-1 flex items-center gap-2 font-mono-num text-slate-900 dark:text-slate-200">
            <span>{stock.low.toFixed(1)}</span>
            <div className="flex-1 h-1.5 rounded-sm bg-slate-200 dark:bg-slate-700 relative">
              <div
                className="w-1.5 h-3 -top-[3px] bg-blue-500 rounded-[1px] absolute -translate-x-1/2"
                style={{ left: `${dayRangePct}%` }}
              />
            </div>
            <span>{stock.high.toFixed(1)}</span>
          </div>
        </div>
        <div>
          <div className="text-slate-500 dark:text-slate-400">R-Vol / R-Factor</div>
          <div className="mt-1 font-mono-num font-medium text-slate-900 dark:text-slate-200">
            {stock.relVolume.toFixed(2)}x · {stock.rFactor.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-slate-500 dark:text-slate-400">RSI (14) / ATR</div>
          <div className="mt-1 font-mono-num font-medium text-slate-900 dark:text-slate-200">
            {stock.rsi.toFixed(1)} · {stock.atr.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-slate-500 dark:text-slate-400">
            Active Alerts ({priceAlerts.length})
          </div>
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenAlertModal(stock.symbol)}
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium whitespace-nowrap"
            >
              + Set Alert at Price
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
