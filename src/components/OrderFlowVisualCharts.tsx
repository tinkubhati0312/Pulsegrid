import { useMemo } from 'react';
import type { OrderFlowOrderBook } from '../types/market';
import {
  formatExactFlowPrice,
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
  type OrderFlowReport,
} from '../utils/orderFlowAnalytics';

interface OrderFlowVisualChartsProps {
  report: OrderFlowReport;
  orderBook: OrderFlowOrderBook | null;
  unit: string;
  isDark: boolean;
}

export function OrderFlowVisualCharts({
  report,
  orderBook,
  unit,
  isDark,
}: OrderFlowVisualChartsProps) {
  const cvdSeries = report.cvdSeries;

  const cvdPlot = useMemo(() => {
    const w = 680;
    const h = 235;
    const padL = 56;
    const padR = 66;
    const padT = 18;
    const padB = 26;
    const splitY = 148;
    const deltaTop = 160;
    const deltaH = h - padB - deltaTop;
    const plotW = w - padL - padR;

    if (cvdSeries.length < 2) {
      return { w, h, padL, padR, padT, padB, splitY, deltaTop, deltaH, plotW, empty: true as const };
    }

    let minCvd = Infinity;
    let maxCvd = -Infinity;
    let minPx = Infinity;
    let maxPx = -Infinity;
    let maxAbsDelta = 0.0001;
    for (const p of cvdSeries) {
      if (p.cvd < minCvd) minCvd = p.cvd;
      if (p.cvd > maxCvd) maxCvd = p.cvd;
      if (p.close < minPx) minPx = p.close;
      if (p.close > maxPx) maxPx = p.close;
      if (Math.abs(p.delta) > maxAbsDelta) maxAbsDelta = Math.abs(p.delta);
    }
    if (minCvd === maxCvd) {
      minCvd -= 1;
      maxCvd += 1;
    }
    if (minPx === maxPx) {
      minPx -= 1;
      maxPx += 1;
    }

    const cvdSpan = maxCvd - minCvd;
    const pxSpan = maxPx - minPx;
    const topH = splitY - padT;
    const stepX = plotW / Math.max(1, cvdSeries.length - 1);

    const xAt = (i: number) => padL + i * stepX;
    const yCvd = (v: number) => padT + ((maxCvd - v) / cvdSpan) * topH;
    const yPx = (v: number) => padT + ((maxPx - v) / pxSpan) * topH;

    const cvdLine = cvdSeries
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yCvd(p.cvd).toFixed(1)}`)
      .join(' ');
    const pxLine = cvdSeries
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yPx(p.close).toFixed(1)}`)
      .join(' ');

    const zeroCvdY = minCvd <= 0 && maxCvd >= 0 ? yCvd(0) : null;
    const deltaMidY = deltaTop + deltaH / 2;

    const barW = Math.max(6, Math.min(20, (plotW / cvdSeries.length) * 0.65));

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      splitY,
      deltaTop,
      deltaH,
      plotW,
      empty: false as const,
      minCvd,
      maxCvd,
      minPx,
      maxPx,
      maxAbsDelta,
      xAt,
      yCvd,
      yPx,
      cvdLine,
      pxLine,
      zeroCvdY,
      deltaMidY,
      barW,
    };
  }, [cvdSeries]);

  const depthData = useMemo(() => {
    if (!orderBook || (orderBook.bids.length === 0 && orderBook.asks.length === 0)) return null;
    const bids = orderBook.bids.slice(0, 12);
    const asks = orderBook.asks.slice(0, 12);
    let maxSize = 0.0001;
    for (const r of [...bids, ...asks]) {
      if (r.size > maxSize) maxSize = r.size;
    }
    return { bids, asks, maxSize };
  }, [orderBook]);

  const gridStroke = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.16)';
  const axisFill = isDark ? '#94A3B8' : '#64748B';
  const bullStroke = isDark ? '#10B981' : '#059669';
  const bearStroke = isDark ? '#F43F5E' : '#E11D48';
  const pxStroke = isDark ? '#FBBF24' : '#D97706';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* LEFT: CVD + Price Overlay & Bar Delta Histogram */}
      <section className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Cumulative Volume Delta (CVD) &amp; Bar Delta
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare CVD line against price to spot institutional divergence &amp; absorption
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-500 rounded-full" aria-hidden="true" />
              CVD ({unit})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-amber-500 rounded-full" aria-hidden="true" />
              Price
            </span>
          </div>
        </div>

        <div className="p-3 flex-1 flex items-center">
          {cvdPlot.empty ? (
            <div className="w-full py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Need at least 2 time buckets to plot CVD trend. Switch to a shorter timeframe (15s / 30s) or wait for live ticks.
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${cvdPlot.w} ${cvdPlot.h}`}
              className="w-full h-auto block"
              role="img"
              aria-label="Cumulative Volume Delta line overlaid with price and per-bar delta histogram"
            >
              {/* Top chart frame lines */}
              <line
                x1={cvdPlot.padL}
                x2={cvdPlot.w - cvdPlot.padR}
                y1={cvdPlot.padT}
                y2={cvdPlot.padT}
                stroke={gridStroke}
              />
              <line
                x1={cvdPlot.padL}
                x2={cvdPlot.w - cvdPlot.padR}
                y1={cvdPlot.splitY}
                y2={cvdPlot.splitY}
                stroke={gridStroke}
              />
              {cvdPlot.zeroCvdY !== null && (
                <line
                  x1={cvdPlot.padL}
                  x2={cvdPlot.w - cvdPlot.padR}
                  y1={cvdPlot.zeroCvdY}
                  y2={cvdPlot.zeroCvdY}
                  stroke={gridStroke}
                  strokeDasharray="3 3"
                />
              )}

              {/* Left Y-Axis: CVD */}
              <text
                x={cvdPlot.padL - 8}
                y={cvdPlot.padT + 4}
                textAnchor="end"
                fill={bullStroke}
                fontSize="9.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatSignedVolume(cvdPlot.maxCvd)}
              </text>
              <text
                x={cvdPlot.padL - 8}
                y={cvdPlot.splitY + 2}
                textAnchor="end"
                fill={bearStroke}
                fontSize="9.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatSignedVolume(cvdPlot.minCvd)}
              </text>

              {/* Right Y-Axis: Price */}
              <text
                x={cvdPlot.w - cvdPlot.padR + 8}
                y={cvdPlot.padT + 4}
                fill={pxStroke}
                fontSize="9.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatFlowPrice(cvdPlot.maxPx, report.tickSize)}
              </text>
              <text
                x={cvdPlot.w - cvdPlot.padR + 8}
                y={cvdPlot.splitY + 2}
                fill={pxStroke}
                fontSize="9.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatFlowPrice(cvdPlot.minPx, report.tickSize)}
              </text>

              {/* Price line */}
              <path
                d={cvdPlot.pxLine}
                fill="none"
                stroke={pxStroke}
                strokeWidth={1.6}
                strokeDasharray="4 2"
                opacity={0.9}
              />

              {/* CVD line */}
              <path
                d={cvdPlot.cvdLine}
                fill="none"
                stroke={bullStroke}
                strokeWidth={2.1}
              />

              {cvdSeries.map((pt, i) => (
                <circle
                  key={`dot-${pt.bucketTs}`}
                  cx={cvdPlot.xAt(i)}
                  cy={cvdPlot.yCvd(pt.cvd)}
                  r={2.4}
                  fill={pt.delta >= 0 ? bullStroke : bearStroke}
                />
              ))}

              {/* Delta Histogram baseline */}
              <line
                x1={cvdPlot.padL}
                x2={cvdPlot.w - cvdPlot.padR}
                y1={cvdPlot.deltaMidY}
                y2={cvdPlot.deltaMidY}
                stroke={gridStroke}
              />
              <text
                x={cvdPlot.padL - 8}
                y={cvdPlot.deltaMidY + 3}
                textAnchor="end"
                fill={axisFill}
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
              >
                Δ 0
              </text>

              {cvdSeries.map((pt, i) => {
                const x = cvdPlot.xAt(i);
                const frac = Math.abs(pt.delta) / cvdPlot.maxAbsDelta;
                const bh = Math.max(2, frac * (cvdPlot.deltaH / 2 - 2));
                const isPos = pt.delta >= 0;
                return (
                  <rect
                    key={`bar-${pt.bucketTs}`}
                    x={x - cvdPlot.barW / 2}
                    y={isPos ? cvdPlot.deltaMidY - bh : cvdPlot.deltaMidY}
                    width={cvdPlot.barW}
                    height={bh}
                    rx={1}
                    fill={isPos ? bullStroke : bearStroke}
                    opacity={0.85}
                  />
                );
              })}

              {/* Time labels */}
              {cvdSeries.map((pt, i) => {
                const stride = Math.max(1, Math.floor(cvdSeries.length / 6));
                if (i !== 0 && i !== cvdSeries.length - 1 && i % stride !== 0) return null;
                return (
                  <text
                    key={`lbl-${pt.bucketTs}`}
                    x={cvdPlot.xAt(i)}
                    y={cvdPlot.h - 7}
                    textAnchor="middle"
                    fill={axisFill}
                    fontSize="9.5"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {pt.label}
                  </text>
                );
              })}
            </svg>
          )}
        </div>
      </section>

      {/* RIGHT: Live 20-Level Order Book Liquidity Walls (or FX Spot Multi-LP Quote Ladder) */}
      <section className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {orderBook?.bookKind === 'fx_lp_bbo'
                ? 'FX Spot LP Quote Ladder (Swissquote)'
                : 'Live Order Book Depth (DOM)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {orderBook?.bookKind === 'fx_lp_bbo'
                ? 'Live Bid / Ask tiers across Swissquote FX servers'
                : 'Top resting Bid vs Ask liquidity & spread walls'}
            </p>
          </div>
          {report.bookMetrics && (
            <span className="font-mono-num text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
              Spread ${formatExactFlowPrice(report.bookMetrics.spread)}
            </span>
          )}
        </div>

        <div className="p-3 flex-1 flex flex-col justify-between gap-3">
          {!depthData ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Live order book snapshot unavailable.
            </div>
          ) : (
            <>
              {/* Pressure Bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono-num">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Bids {report.bookMetrics?.buyPressurePct.toFixed(1)}% ({formatFlowVolume(report.bookMetrics?.bidTotal ?? 0)}
                    {orderBook?.sizeUnit ? ` ${orderBook.sizeUnit}` : ''})
                  </span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    Asks {(100 - (report.bookMetrics?.buyPressurePct ?? 50)).toFixed(1)}% ({formatFlowVolume(report.bookMetrics?.askTotal ?? 0)}
                    {orderBook?.sizeUnit ? ` ${orderBook.sizeUnit}` : ''})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-rose-500/35 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${report.bookMetrics?.buyPressurePct ?? 50}%` }}
                  />
                </div>
              </div>

              {/* Dual Side Depth Ladder */}
              <div className="grid grid-cols-2 gap-2 font-mono-num text-[10.5px]">
                {/* Bids */}
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 pb-1 border-b border-slate-100 dark:border-slate-800/70">
                    <span>{orderBook?.bookKind === 'fx_lp_bbo' ? 'LP Tier' : 'Size'}</span>
                    <span>Bid</span>
                  </div>
                  {depthData.bids.map((b) => {
                    const pct = Math.min(100, (b.size / depthData.maxSize) * 100);
                    const isWall = report.bookMetrics?.topBidWall?.price === b.price;
                    return (
                      <div key={`b-${b.price}`} className="relative flex justify-between gap-1 py-0.5 px-1 rounded-sm overflow-hidden">
                        <span
                          className="absolute inset-y-0 right-0 bg-emerald-500/20"
                          style={{ width: `${pct}%` }}
                          aria-hidden="true"
                        />
                        <span
                          className={`relative truncate max-w-[96px] ${isWall ? 'font-bold text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}`}
                          title={b.lpLabel ?? undefined}
                        >
                          {b.lpLabel ? b.lpLabel : formatFlowVolume(b.size)}
                        </span>
                        <span className="relative font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {formatExactFlowPrice(b.price)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Asks */}
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400 pb-1 border-b border-slate-100 dark:border-slate-800/70">
                    <span>Ask</span>
                    <span>{orderBook?.bookKind === 'fx_lp_bbo' ? 'LP Tier' : 'Size'}</span>
                  </div>
                  {depthData.asks.map((a) => {
                    const pct = Math.min(100, (a.size / depthData.maxSize) * 100);
                    const isWall = report.bookMetrics?.topAskWall?.price === a.price;
                    return (
                      <div key={`a-${a.price}`} className="relative flex justify-between gap-1 py-0.5 px-1 rounded-sm overflow-hidden">
                        <span
                          className="absolute inset-y-0 left-0 bg-rose-500/20"
                          style={{ width: `${pct}%` }}
                          aria-hidden="true"
                        />
                        <span className="relative font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                          {formatExactFlowPrice(a.price)}
                        </span>
                        <span
                          className={`relative truncate max-w-[96px] text-right ${isWall ? 'font-bold text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}
                          title={a.lpLabel ?? undefined}
                        >
                          {a.lpLabel ? a.lpLabel : formatFlowVolume(a.size)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Biggest Wall / Best BBO Summary */}
              {(report.bookMetrics?.topBidWall || report.bookMetrics?.topAskWall) && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
                  {orderBook?.bookKind === 'fx_lp_bbo' ? (
                    <>
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Best Spot Bid ${formatExactFlowPrice(report.bookMetrics?.bestBid ?? 0)}
                      </span>
                      <span className="text-rose-700 dark:text-rose-400">
                        Best Spot Ask ${formatExactFlowPrice(report.bookMetrics?.bestAsk ?? 0)}
                      </span>
                    </>
                  ) : (
                    <>
                      {report.bookMetrics?.topBidWall && (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Bid Wall @{formatExactFlowPrice(report.bookMetrics.topBidWall.price)} ({formatFlowVolume(report.bookMetrics.topBidWall.size)})
                        </span>
                      )}
                      {report.bookMetrics?.topAskWall && (
                        <span className="text-rose-700 dark:text-rose-400">
                          Ask Wall @{formatExactFlowPrice(report.bookMetrics.topAskWall.price)} ({formatFlowVolume(report.bookMetrics.topAskWall.size)})
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
