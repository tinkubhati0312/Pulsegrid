import { useMemo, useState } from 'react';
import type { Candle } from '../types/market';
import { formatSmcPrice, type SmcAnalysisReport } from '../utils/smcAnalytics';
import type { MonkIctReport } from '../utils/monkLockedFib';

interface SmcStructureChartProps {
  candles: Candle[];
  report: SmcAnalysisReport;
  monkReport?: MonkIctReport | null;
  isDark: boolean;
}

interface LayerState {
  orderBlocks: boolean;
  advancedBlocks: boolean;
  fvgs: boolean;
  bprIfvg: boolean;
  structure: boolean;
  hierarchy: boolean;
  liquidity: boolean;
  range: boolean;
  lockedFib: boolean;
  killzones: boolean;
  monkExtras: boolean;
}

const MAX_VISIBLE = 78;

function formatCandleTime(unixSec: number, timeframe: string): string {
  if (!Number.isFinite(unixSec)) return '—';
  const d = new Date(unixSec * 1000);
  if (timeframe === '1D') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatAxisPrice(val: number, ref: number): string {
  if (!Number.isFinite(val)) return '—';
  const abs = Math.abs(ref);
  const d = abs >= 1000 ? 0 : abs >= 1 ? 2 : 4;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

export function SmcStructureChart({
  candles,
  report,
  monkReport = null,
  isDark,
}: SmcStructureChartProps) {
  const [layers, setLayers] = useState<LayerState>({
    orderBlocks: true,
    advancedBlocks: true,
    fvgs: true,
    bprIfvg: true,
    structure: true,
    hierarchy: true,
    liquidity: true,
    range: true,
    lockedFib: true,
    killzones: true,
    monkExtras: true,
  });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const toggleLayer = (key: keyof LayerState) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const view = useMemo(() => {
    const startIdx = Math.max(0, candles.length - MAX_VISIBLE);
    const slice = candles.slice(startIdx);
    const count = slice.length;

    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of slice) {
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
    }

    // Include key overlays within reasonable bounds so zones aren't clipped off-canvas
    const dr = report.dealingRange;
    if (layers.range && Number.isFinite(dr.high) && Number.isFinite(dr.low) && dr.high > dr.low) {
      const candleSpan = Math.max(0.0001, maxP - minP);
      if (dr.high <= maxP + candleSpan * 0.45) maxP = Math.max(maxP, dr.high);
      if (dr.low >= minP - candleSpan * 0.45) minP = Math.min(minP, dr.low);
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      const base = report.currentPrice || 100;
      minP = base * 0.99;
      maxP = base * 1.01;
    }

    const pad = (maxP - minP) * 0.1;
    const yMin = minP - pad;
    const yMax = maxP + pad;
    const ySpan = Math.max(0.0001, yMax - yMin);

    return { startIdx, slice, count, yMin, yMax, ySpan };
  }, [candles, report, layers.range]);

  // SVG coordinate system
  const width = 1040;
  const height = 430;
  const padLeft = 16;
  const padRight = 84;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const stepX = view.count > 0 ? plotW / view.count : plotW;
  const bodyW = Math.max(2.5, Math.min(9, stepX * 0.62));

  const xForLocal = (localIdx: number) => padLeft + (localIdx + 0.5) * stepX;
  const xForGlobal = (globalIdx: number) => xForLocal(globalIdx - view.startIdx);
  const yForPrice = (price: number) =>
    padTop + ((view.yMax - price) / view.ySpan) * plotH;

  const clampY = (y: number) => Math.max(padTop, Math.min(padTop + plotH, y));

  // Palette adapted cleanly to light/dark themes
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.16)';
  const axisText = isDark ? '#94A3B8' : '#64748B';
  const bullColor = isDark ? '#10B981' : '#059669';
  const bearColor = isDark ? '#F43F5E' : '#E11D48';
  const eqColor = isDark ? '#94A3B8' : '#64748B';
  const oteFill = isDark ? 'rgba(245,158,11,0.10)' : 'rgba(245,158,11,0.13)';
  const oteStroke = isDark ? 'rgba(251,191,36,0.45)' : 'rgba(217,119,6,0.45)';
  const premiumFill = isDark ? 'rgba(244,63,94,0.055)' : 'rgba(225,29,72,0.045)';
  const discountFill = isDark ? 'rgba(16,185,129,0.055)' : 'rgba(5,150,105,0.045)';
  const obBullFill = isDark ? 'rgba(16,185,129,0.16)' : 'rgba(5,150,105,0.13)';
  const obBearFill = isDark ? 'rgba(244,63,94,0.16)' : 'rgba(225,29,72,0.13)';
  const fvgBullFill = isDark ? 'rgba(56,189,248,0.14)' : 'rgba(2,132,199,0.11)';
  const fvgBearFill = isDark ? 'rgba(251,146,60,0.14)' : 'rgba(234,88,12,0.11)';
  const bslColor = isDark ? '#FBBF24' : '#D97706';
  const sslColor = isDark ? '#38BDF8' : '#0284C7';

  // Price axis ticks
  const ticks = useMemo(() => {
    const num = 6;
    return Array.from({ length: num }, (_, i) => {
      const price = view.yMin + (view.ySpan * i) / (num - 1);
      return { price, y: yForPrice(price) };
    });
  }, [view.yMin, view.ySpan]);

  // Time axis labels
  const timeTicks = useMemo(() => {
    if (view.count === 0) return [];
    const step = Math.max(1, Math.floor(view.count / 7));
    const list: Array<{ idx: number; label: string }> = [];
    for (let i = 0; i < view.count; i += step) {
      list.push({
        idx: i,
        label: formatCandleTime(view.slice[i].time, report.timeframe),
      });
    }
    return list;
  }, [view.slice, view.count, report.timeframe]);

  const hoveredCandle =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < view.count ? view.slice[hoverIdx] : null;

  const hoveredContext = useMemo(() => {
    if (!hoveredCandle) return null;
    const p = hoveredCandle.close;
    const zoneLabel =
      p >= report.dealingRange.equilibrium * 1.0005
        ? 'Premium'
        : p <= report.dealingRange.equilibrium * 0.9995
          ? 'Discount'
          : 'Equilibrium';
    const inOb = report.orderBlocks.find((o) => !o.mitigated && p >= o.low && p <= o.high);
    const inFvg = report.fvgs.find((g) => g.status !== 'FILLED' && p >= g.low && p <= g.high);
    const inBreaker = report.breakerBlocks.find((b) => p >= b.low && p <= b.high);
    const inMitigation = report.mitigationBlocks.find((m) => p >= m.low && p <= m.high);
    const inBpr = report.bprs.find((b) => p >= b.low && p <= b.high);
    const inIfvg = report.inverseFvgs.find((g) => p >= g.low && p <= g.high);
    return { zoneLabel, inOb, inFvg, inBreaker, inMitigation, inBpr, inIfvg };
  }, [hoveredCandle, report]);

  const activeObs = useMemo(
    () =>
      report.orderBlocks
        .filter((o) => !o.mitigated)
        .filter((o) => o.high >= view.yMin && o.low <= view.yMax)
        .slice(-6),
    [report.orderBlocks, view.yMin, view.yMax],
  );

  const activeBreakers = useMemo(
    () =>
      report.breakerBlocks
        .filter((b) => b.high >= view.yMin && b.low <= view.yMax)
        .slice(-4),
    [report.breakerBlocks, view.yMin, view.yMax],
  );

  const activeMitigations = useMemo(
    () =>
      report.mitigationBlocks
        .filter((m) => m.high >= view.yMin && m.low <= view.yMax)
        .slice(-4),
    [report.mitigationBlocks, view.yMin, view.yMax],
  );

  const activeFvgs = useMemo(
    () =>
      report.fvgs
        .filter((g) => g.status !== 'FILLED')
        .filter((g) => g.high >= view.yMin && g.low <= view.yMax)
        .slice(-6),
    [report.fvgs, view.yMin, view.yMax],
  );

  const activeBprs = useMemo(
    () =>
      report.bprs
        .filter((b) => b.high >= view.yMin && b.low <= view.yMax)
        .slice(0, 4),
    [report.bprs, view.yMin, view.yMax],
  );

  const activeIfvgs = useMemo(
    () =>
      report.inverseFvgs
        .filter((g) => g.high >= view.yMin && g.low <= view.yMax)
        .slice(-4),
    [report.inverseFvgs, view.yMin, view.yMax],
  );

  const visibleBreaks = useMemo(
    () =>
      report.structureBreaks.filter(
        (b) => b.breakIndex >= view.startIdx && b.price >= view.yMin && b.price <= view.yMax,
      ),
    [report.structureBreaks, view.startIdx, view.yMin, view.yMax],
  );

  const visiblePools = useMemo(
    () =>
      report.liquidityPools
        .filter((p) => !p.swept && p.price >= view.yMin && p.price <= view.yMax)
        .slice(0, 5),
    [report.liquidityPools, view.yMin, view.yMax],
  );

  const visibleSweeps = useMemo(
    () => report.sweeps.filter((s) => s.index >= view.startIdx),
    [report.sweeps, view.startIdx],
  );

  const visibleSwings = useMemo(
    () =>
      report.swings.filter(
        (s) => (s.label || s.tier) && s.index >= view.startIdx && s.price >= view.yMin && s.price <= view.yMax,
      ),
    [report.swings, view.startIdx, view.yMin, view.yMax],
  );

  const dr = report.dealingRange;
  const currentY = clampY(yForPrice(report.currentPrice));
  const eqY = clampY(yForPrice(dr.equilibrium));
  const highY = clampY(yForPrice(dr.high));
  const lowY = clampY(yForPrice(dr.low));
  const oteTopY = clampY(
    yForPrice(report.bias === 'BEARISH' ? dr.oteShortHigh : dr.oteLongHigh),
  );
  const oteBotY = clampY(
    yForPrice(report.bias === 'BEARISH' ? dr.oteShortLow : dr.oteLongLow),
  );

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (view.count === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = width / rect.width;
    const x = (e.clientX - rect.left) * scaleX - padLeft;
    const idx = Math.floor(x / stepX);
    if (idx >= 0 && idx < view.count) setHoverIdx(idx);
    else setHoverIdx(null);
  };

  const layerButtons: Array<{ key: keyof LayerState; label: string; dotClass: string }> = [
    { key: 'orderBlocks', label: 'Order Blocks', dotClass: 'bg-emerald-500' },
    { key: 'advancedBlocks', label: 'Breaker / Mitig.', dotClass: 'bg-purple-500' },
    { key: 'fvgs', label: 'FVG', dotClass: 'bg-sky-500' },
    { key: 'bprIfvg', label: 'BPR / IFVG', dotClass: 'bg-teal-500' },
    { key: 'structure', label: 'BOS / CHoCH', dotClass: 'bg-violet-500' },
    { key: 'hierarchy', label: 'STL / ITL / LTL', dotClass: 'bg-amber-400' },
    { key: 'liquidity', label: 'Liquidity & Sweeps', dotClass: 'bg-amber-500' },
    { key: 'range', label: 'Premium / Discount', dotClass: 'bg-slate-400' },
    { key: 'lockedFib', label: 'Locked Fib', dotClass: 'bg-emerald-400' },
    { key: 'killzones', label: 'Killzones / TDO', dotClass: 'bg-orange-500' },
    { key: 'monkExtras', label: 'SFP / VI', dotClass: 'bg-cyan-400' },
  ];

  return (
    <section
      aria-label="Smart Money Structure Chart"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Chart Header + Layer Toggles */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Structure &amp; Liquidity Map
          </h2>
          <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
            {report.symbol} · {report.timeframe} · {view.count} candles
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Chart overlays">
          {layerButtons.map((btn) => {
            const on = layers[btn.key];
            return (
              <button
                key={btn.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleLayer(btn.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  on
                    ? 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${on ? btn.dotClass : 'bg-slate-300 dark:bg-slate-700'}`}
                  aria-hidden="true"
                />
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive OHLC Readout Bar */}
      <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/70 dark:bg-[#0B111C] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num min-h-[28px]">
        {hoveredCandle ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">
              {formatCandleTime(hoveredCandle.time, report.timeframe)}
            </span>
            <span>O {formatSmcPrice(hoveredCandle.open, report.currentPrice)}</span>
            <span>H {formatSmcPrice(hoveredCandle.high, report.currentPrice)}</span>
            <span>L {formatSmcPrice(hoveredCandle.low, report.currentPrice)}</span>
            <span
              className={
                hoveredCandle.close >= hoveredCandle.open
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }
            >
              C {formatSmcPrice(hoveredCandle.close, report.currentPrice)}
            </span>
            {hoveredContext && (
              <span className="text-amber-600 dark:text-amber-400">
                · {hoveredContext.zoneLabel}
                {hoveredContext.inBpr
                  ? ` · Inside ${hoveredContext.inBpr.bias === 'BULLISH' ? 'Bull' : 'Bear'} BPR`
                  : ''}
                {hoveredContext.inBreaker
                  ? ` · Inside ${hoveredContext.inBreaker.kind === 'BULLISH_BREAKER' ? 'Bull BB' : 'Bear BB'}`
                  : ''}
                {hoveredContext.inMitigation
                  ? ` · Inside ${hoveredContext.inMitigation.kind === 'BULLISH_MITIGATION' ? 'Bull MB' : 'Bear MB'}`
                  : ''}
                {hoveredContext.inIfvg
                  ? ` · Inside ${hoveredContext.inIfvg.kind === 'BULLISH_IFVG' ? 'Bull IFVG' : 'Bear IFVG'}`
                  : ''}
                {hoveredContext.inOb
                  ? ` · Inside ${hoveredContext.inOb.kind === 'BULLISH_OB' ? 'Bull OB' : 'Bear OB'}`
                  : ''}
                {hoveredContext.inFvg
                  ? ` · Inside ${hoveredContext.inFvg.kind === 'BULLISH_FVG' ? 'Bull FVG' : 'Bear FVG'}`
                  : ''}
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-500 dark:text-slate-400">
            <span>Hover chart to inspect OHLC &amp; active SMC zones</span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              EQ 50%: <strong className="text-slate-700 dark:text-slate-200">{formatSmcPrice(dr.equilibrium, report.currentPrice)}</strong>
            </span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              Range: {formatSmcPrice(dr.low, report.currentPrice)} – {formatSmcPrice(dr.high, report.currentPrice)}
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2.5 text-[10px] font-sans text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-emerald-500/25 border border-emerald-500/60" aria-hidden="true" />
            OB
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-purple-500/25 border border-purple-500/70" aria-hidden="true" />
            Breaker/MB
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-sky-500/20 border border-dashed border-sky-500/70" aria-hidden="true" />
            FVG
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-teal-500/25 border border-teal-500/80" aria-hidden="true" />
            BPR/IFVG
          </span>
        </div>
      </div>

      {/* Responsive SVG Canvas */}
      <div className="w-full overflow-hidden select-none">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={`Smart Money Concept candlestick chart for ${report.symbol} showing structure breaks, order blocks, fair value gaps, and liquidity zones`}
        >
          {/* Grid lines */}
          {ticks.map((t, i) => (
            <g key={i}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={t.y}
                y2={t.y}
                stroke={gridColor}
                strokeWidth={1}
              />
              <text
                x={width - padRight + 8}
                y={t.y + 3.5}
                fill={axisText}
                fontSize="10.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatAxisPrice(t.price, report.currentPrice)}
              </text>
            </g>
          ))}

          {/* Monk Killzones (NY / London / Asia) & True Day Open (NY Midnight Open) */}
          {monkReport && layers.killzones && (
            <g>
              {monkReport.killzones
                .filter((kz) => kz.endIndex >= view.startIdx)
                .map((kz) => {
                  const x1 = Math.max(padLeft, xForGlobal(kz.startIndex));
                  const x2 = Math.min(width - padRight, xForGlobal(kz.endIndex));
                  const yTop = clampY(yForPrice(kz.maxH));
                  const yBot = clampY(yForPrice(kz.minL));
                  if (x2 <= x1) return null;
                  return (
                    <g key={kz.id}>
                      <rect
                        x={x1}
                        y={yTop}
                        width={Math.max(4, x2 - x1)}
                        height={Math.max(2, yBot - yTop)}
                        fill={kz.color}
                        fillOpacity={isDark ? 0.06 : 0.05}
                      />
                      <line x1={x1} x2={x2} y1={yTop} y2={yTop} stroke={kz.color} strokeWidth={1.1} strokeOpacity={0.65} />
                      <line x1={x1} x2={x2} y1={yBot} y2={yBot} stroke={kz.color} strokeWidth={1.1} strokeOpacity={0.65} />
                      {x2 - x1 >= 34 && (
                        <text
                          x={(x1 + x2) / 2}
                          y={Math.max(padTop + 10, yTop - 3)}
                          textAnchor="middle"
                          fill={kz.color}
                          fontSize="8"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, monospace"
                          opacity={0.9}
                        >
                          {kz.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

              {monkReport.midnightOpen &&
                monkReport.midnightOpen.price >= view.yMin &&
                monkReport.midnightOpen.price <= view.yMax && (
                  <g>
                    <line
                      x1={Math.max(padLeft, xForGlobal(monkReport.midnightOpen.index))}
                      x2={width - padRight}
                      y1={yForPrice(monkReport.midnightOpen.price)}
                      y2={yForPrice(monkReport.midnightOpen.price)}
                      stroke={isDark ? '#94A3B8' : '#475569'}
                      strokeWidth={1.25}
                      strokeDasharray="6 3"
                      opacity={0.85}
                    />
                    <rect
                      x={Math.max(padLeft + 2, xForGlobal(monkReport.midnightOpen.index) + 2)}
                      y={yForPrice(monkReport.midnightOpen.price) - 12}
                      width={86}
                      height={11}
                      rx={2}
                      fill={isDark ? 'rgba(11,17,28,0.88)' : 'rgba(255,255,255,0.92)'}
                    />
                    <text
                      x={Math.max(padLeft + 5, xForGlobal(monkReport.midnightOpen.index) + 5)}
                      y={yForPrice(monkReport.midnightOpen.price) - 3.5}
                      fill={isDark ? '#CBD5E1' : '#334155'}
                      fontSize="7.6"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      NY Midnight Open
                    </text>
                  </g>
                )}

              {monkReport.anchorEnabled &&
                monkReport.anchorIndex >= view.startIdx &&
                monkReport.anchorIndex < view.startIdx + view.count && (
                  <g>
                    <line
                      x1={xForGlobal(monkReport.anchorIndex)}
                      x2={xForGlobal(monkReport.anchorIndex)}
                      y1={padTop}
                      y2={padTop + plotH}
                      stroke="#FF9800"
                      strokeWidth={1.4}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={xForGlobal(monkReport.anchorIndex) + 4}
                      y={padTop + 10}
                      fill="#FF9800"
                      fontSize="8"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      ANCHOR
                    </text>
                  </g>
                )}
            </g>
          )}

          {/* Premium / Discount Dealing Range & OTE Band */}
          {layers.range && dr.high > dr.low && (
            <g>
              <rect
                x={padLeft}
                y={highY}
                width={plotW}
                height={Math.max(0, eqY - highY)}
                fill={premiumFill}
              />
              <rect
                x={padLeft}
                y={eqY}
                width={plotW}
                height={Math.max(0, lowY - eqY)}
                fill={discountFill}
              />
              {Math.abs(oteBotY - oteTopY) > 1 && (
                <rect
                  x={padLeft}
                  y={Math.min(oteTopY, oteBotY)}
                  width={plotW}
                  height={Math.abs(oteBotY - oteTopY)}
                  fill={oteFill}
                  stroke={oteStroke}
                  strokeWidth={0.8}
                  strokeDasharray="3 3"
                />
              )}
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={eqY}
                y2={eqY}
                stroke={eqColor}
                strokeWidth={1}
                strokeDasharray="5 4"
              />
              <text
                x={padLeft + 6}
                y={Math.max(padTop + 12, highY + 13)}
                fill={bearColor}
                fontSize="9.5"
                fontWeight="600"
                opacity={0.75}
              >
                PREMIUM (SELL ZONE)
              </text>
              <rect
                x={padLeft + 3}
                y={eqY - 12}
                width={108}
                height={12}
                rx={2}
                fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
              />
              <text
                x={padLeft + 6}
                y={eqY - 3}
                fill={eqColor}
                fontSize="9"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                EQ 50% · {formatAxisPrice(dr.equilibrium, report.currentPrice)}
              </text>
              <text
                x={padLeft + 6}
                y={Math.min(padTop + plotH - 5, lowY - 5)}
                fill={bullColor}
                fontSize="9.5"
                fontWeight="600"
                opacity={0.75}
              >
                DISCOUNT (BUY ZONE)
              </text>
              {Math.abs(oteBotY - oteTopY) > 12 && (
                <text
                  x={padLeft + 6}
                  y={Math.min(oteTopY, oteBotY) + 11}
                  textAnchor="start"
                  fill={bslColor}
                  fontSize="9"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  OTE 0.618–0.786
                </text>
              )}
            </g>
          )}

          {/* Unmitigated Order Blocks */}
          {layers.orderBlocks &&
            activeObs.map((ob) => {
              const xStart = Math.max(padLeft, xForGlobal(ob.index) - bodyW * 0.6);
              const rectW = Math.max(18, width - padRight - xStart);
              const yTop = clampY(yForPrice(ob.high));
              const yBot = clampY(yForPrice(ob.low));
              const h = Math.max(5, yBot - yTop);
              const isBull = ob.kind === 'BULLISH_OB';
              const stroke = isBull ? bullColor : bearColor;
              const labelText = `${isBull ? 'Bull OB' : 'Bear OB'}${ob.touches > 0 ? ` (${ob.touches}x)` : ''}`;
              const labelY = yTop + (h > 14 ? 11 : -3);
              return (
                <g key={ob.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={isBull ? obBullFill : obBearFill}
                    stroke={stroke}
                    strokeWidth={0.9}
                    strokeOpacity={0.75}
                  />
                  <rect
                    x={xStart + 3}
                    y={labelY - 8.5}
                    width={Math.max(40, labelText.length * 5.6 + 6)}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.85)' : 'rgba(255,255,255,0.88)'}
                  />
                  <text
                    x={xStart + 6}
                    y={labelY}
                    fill={stroke}
                    fontSize="8.5"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {/* Fair Value Gaps */}
          {layers.fvgs &&
            activeFvgs.map((gap) => {
              const xStart = Math.max(padLeft, xForGlobal(gap.index));
              const rectW = Math.max(18, width - padRight - xStart);
              const yTop = clampY(yForPrice(gap.high));
              const yBot = clampY(yForPrice(gap.low));
              const h = Math.max(4, yBot - yTop);
              const isBull = gap.kind === 'BULLISH_FVG';
              const stroke = isBull
                ? isDark
                  ? '#38BDF8'
                  : '#0284C7'
                : isDark
                  ? '#FB923C'
                  : '#EA580C';
              return (
                <g key={gap.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={isBull ? fvgBullFill : fvgBearFill}
                    stroke={stroke}
                    strokeWidth={0.8}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={xStart + 5}
                    y={yTop + (h > 13 ? 10 : -2.5)}
                    textAnchor="start"
                    fill={stroke}
                    fontSize="8.2"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                    opacity={0.9}
                  >
                    FVG {gap.status === 'PARTIAL' ? '½' : ''}
                  </text>
                </g>
              );
            })}

          {/* Breaker Blocks & Mitigation Blocks */}
          {layers.advancedBlocks &&
            activeBreakers.map((bb) => {
              const xStart = Math.max(padLeft, xForGlobal(bb.flipIndex));
              const rectW = Math.max(22, width - padRight - xStart);
              const yTop = clampY(yForPrice(bb.high));
              const yBot = clampY(yForPrice(bb.low));
              const h = Math.max(5, yBot - yTop);
              const isBull = bb.kind === 'BULLISH_BREAKER';
              const stroke = isBull ? (isDark ? '#C084FC' : '#7E22CE') : isDark ? '#F472B6' : '#BE185D';
              const fill = isBull
                ? isDark
                  ? 'rgba(192,132,252,0.16)'
                  : 'rgba(126,34,206,0.11)'
                : isDark
                  ? 'rgba(244,114,182,0.16)'
                  : 'rgba(190,24,93,0.11)';
              const labelText = `${isBull ? 'Bull Breaker' : 'Bear Breaker'}${bb.status === 'TESTED' ? ' ✓' : ''}`;
              const labelY = yTop + (h > 14 ? 11 : -3);
              return (
                <g key={bb.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.1}
                    strokeDasharray="6 2"
                  />
                  <rect
                    x={xStart + 3}
                    y={labelY - 8.5}
                    width={Math.max(56, labelText.length * 5.6 + 6)}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
                  />
                  <text
                    x={xStart + 6}
                    y={labelY}
                    fill={stroke}
                    fontSize="8.3"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {layers.advancedBlocks &&
            activeMitigations.map((mb) => {
              const xStart = Math.max(padLeft, xForGlobal(mb.flipIndex));
              const rectW = Math.max(22, width - padRight - xStart);
              const yTop = clampY(yForPrice(mb.high));
              const yBot = clampY(yForPrice(mb.low));
              const h = Math.max(5, yBot - yTop);
              const isBull = mb.kind === 'BULLISH_MITIGATION';
              const stroke = isBull ? (isDark ? '#818CF8' : '#4338CA') : isDark ? '#A5B4FC' : '#3730A3';
              const fill = isDark ? 'rgba(129,140,248,0.14)' : 'rgba(67,56,202,0.10)';
              const labelText = isBull ? 'Bull Mitig.' : 'Bear Mitig.';
              const labelY = yTop + (h > 14 ? 11 : -3);
              return (
                <g key={mb.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={0.95}
                    strokeDasharray="3 2"
                  />
                  <rect
                    x={xStart + 3}
                    y={labelY - 8.5}
                    width={Math.max(54, labelText.length * 5.6 + 6)}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
                  />
                  <text
                    x={xStart + 6}
                    y={labelY}
                    fill={stroke}
                    fontSize="8.2"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {/* Balanced Price Ranges (BPR) & Inverse FVGs (IFVG) */}
          {layers.bprIfvg &&
            activeBprs.map((bpr) => {
              const xStart = Math.max(padLeft, xForGlobal(bpr.index));
              const rectW = Math.max(24, width - padRight - xStart);
              const yTop = clampY(yForPrice(bpr.high));
              const yBot = clampY(yForPrice(bpr.low));
              const h = Math.max(5, yBot - yTop);
              const stroke = bpr.bias === 'BULLISH' ? (isDark ? '#2DD4BF' : '#0F766E') : isDark ? '#F59E0B' : '#B45309';
              const fill = bpr.bias === 'BULLISH'
                ? isDark
                  ? 'rgba(45,212,191,0.18)'
                  : 'rgba(15,118,110,0.12)'
                : isDark
                  ? 'rgba(245,158,11,0.18)'
                  : 'rgba(180,83,9,0.12)';
              const labelText = `BPR (${bpr.bias === 'BULLISH' ? 'Bull' : 'Bear'})`;
              const labelY = yTop + (h > 13 ? 10 : -3);
              return (
                <g key={bpr.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.15}
                  />
                  <rect
                    x={width - padRight - 72}
                    y={labelY - 8.5}
                    width={68}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.9)' : 'rgba(255,255,255,0.92)'}
                  />
                  <text
                    x={width - padRight - 6}
                    y={labelY}
                    textAnchor="end"
                    fill={stroke}
                    fontSize="8.2"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {layers.bprIfvg &&
            activeIfvgs.map((gap) => {
              const xStart = Math.max(padLeft, xForGlobal(gap.flipIndex));
              const rectW = Math.max(20, width - padRight - xStart);
              const yTop = clampY(yForPrice(gap.high));
              const yBot = clampY(yForPrice(gap.low));
              const h = Math.max(4, yBot - yTop);
              const isBull = gap.kind === 'BULLISH_IFVG';
              const stroke = isBull ? (isDark ? '#22D3EE' : '#0891B2') : isDark ? '#FB7185' : '#E11D48';
              const fill = isBull
                ? isDark
                  ? 'rgba(34,211,238,0.12)'
                  : 'rgba(8,145,178,0.10)'
                : isDark
                  ? 'rgba(251,113,133,0.12)'
                  : 'rgba(225,29,72,0.10)';
              return (
                <g key={gap.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={0.9}
                    strokeDasharray="2 2"
                  />
                  <rect
                    x={width - padRight - 64}
                    y={yTop + (h > 13 ? 10 : -2.5) - 8.5}
                    width={60}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
                  />
                  <text
                    x={width - padRight - 6}
                    y={yTop + (h > 13 ? 10 : -2.5)}
                    textAnchor="end"
                    fill={stroke}
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {isBull ? 'Bull IFVG' : 'Bear IFVG'}
                  </text>
                </g>
              );
            })}

          {/* Liquidity Pools (BSL / SSL) */}
          {layers.liquidity &&
            visiblePools.map((pool) => {
              const firstIdx = Math.max(view.startIdx, pool.indices[0] ?? view.startIdx);
              const x1 = xForGlobal(firstIdx);
              const y = yForPrice(pool.price);
              const color = pool.side === 'BSL' ? bslColor : sslColor;
              return (
                <g key={pool.id}>
                  <line
                    x1={x1}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke={color}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                    opacity={0.85}
                  />
                  <text
                    x={width - padRight - 6}
                    y={pool.side === 'BSL' ? y - 3.5 : y + 10.5}
                    textAnchor="end"
                    fill={color}
                    fontSize="9"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {pool.side} {pool.touches >= 2 ? `(${pool.touches}x)` : ''}
                  </text>
                </g>
              );
            })}

          {/* Candles */}
          {view.slice.map((c, idx) => {
            const x = xForLocal(idx);
            const up = c.close >= c.open;
            const color = up ? bullColor : bearColor;
            const yHigh = yForPrice(c.high);
            const yLow = yForPrice(c.low);
            const yOpen = yForPrice(c.open);
            const yClose = yForPrice(c.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
            return (
              <g key={c.time + '-' + idx}>
                <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.1} />
                <rect
                  x={x - bodyW / 2}
                  y={bodyTop}
                  width={bodyW}
                  height={bodyH}
                  fill={color}
                  rx={0.5}
                />
              </g>
            );
          })}

          {/* Swing Pivot Labels (HH/HL/LH/LL) + Market Structure Hierarchy (STL/STH, ITL/ITH, LTL/LTH) */}
          {(layers.structure || layers.hierarchy) &&
            visibleSwings.map((s) => {
              const x = xForGlobal(s.index);
              const isHigh = s.type === 'HIGH';
              const color =
                s.label === 'HH' || s.label === 'HL' ? bullColor : bearColor;
              const tier = s.tier ?? (isHigh ? 'STH' : 'STL');
              const isLongTerm = tier === 'LTH' || tier === 'LTL';
              const isIntermediate = tier === 'ITH' || tier === 'ITL';
              const baseY = yForPrice(s.price);
              const textLabel =
                layers.hierarchy && layers.structure
                  ? s.label
                    ? `${tier}·${s.label}`
                    : tier
                  : layers.hierarchy
                    ? tier
                    : s.label ?? '';
              if (!textLabel) return null;

              const labelY = Math.max(
                padTop + 11,
                Math.min(padTop + plotH - 4, baseY + (isHigh ? (isLongTerm ? -13 : -9) : isLongTerm ? 17 : 13)),
              );
              const boxW = Math.max(24, textLabel.length * 5.3 + 8);
              const tierColor = isLongTerm
                ? isDark
                  ? '#FBBF24'
                  : '#D97706'
                : isIntermediate
                  ? isDark
                    ? '#38BDF8'
                    : '#0284C7'
                  : color;

              return (
                <g key={`${s.type}-${s.index}`}>
                  {(isLongTerm || isIntermediate) && layers.hierarchy && (
                    <rect
                      x={x - boxW / 2}
                      y={labelY - 8.5}
                      width={boxW}
                      height={11.5}
                      rx={2}
                      fill={isDark ? 'rgba(15,23,37,0.92)' : 'rgba(255,255,255,0.95)'}
                      stroke={tierColor}
                      strokeWidth={isLongTerm ? 1.2 : 0.8}
                    />
                  )}
                  <text
                    x={x}
                    y={labelY}
                    textAnchor="middle"
                    fill={layers.hierarchy ? tierColor : color}
                    fontSize={isLongTerm ? '8.5' : isIntermediate ? '8.2' : '7.8'}
                    fontWeight={isLongTerm || isIntermediate ? '800' : '700'}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {textLabel}
                  </text>
                </g>
              );
            })}

          {/* BOS / CHoCH Break Lines */}
          {layers.structure &&
            visibleBreaks.map((brk) => {
              const x1 = Math.max(padLeft, xForGlobal(brk.fromIndex));
              const x2 = xForGlobal(brk.breakIndex);
              const y = yForPrice(brk.price);
              const isBull = brk.direction === 'BULLISH';
              const stroke = brk.type === 'CHOCH' ? (isDark ? '#C084FC' : '#7C3AED') : isBull ? bullColor : bearColor;
              const midX = (x1 + x2) / 2;
              return (
                <g key={brk.id}>
                  <line
                    x1={x1}
                    x2={x2}
                    y1={y}
                    y2={y}
                    stroke={stroke}
                    strokeWidth={1.3}
                    strokeDasharray={brk.type === 'CHOCH' ? '6 3' : '4 2'}
                  />
                  <rect
                    x={midX - 24}
                    y={y - (isBull ? 13 : -2)}
                    width={48}
                    height={12}
                    rx={2}
                    fill={isDark ? '#0F1725' : '#FFFFFF'}
                    stroke={stroke}
                    strokeWidth={0.7}
                  />
                  <text
                    x={midX}
                    y={y - (isBull ? 4 : -11)}
                    textAnchor="middle"
                    fill={stroke}
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {brk.type}
                  </text>
                </g>
              );
            })}

          {/* Liquidity Sweep Markers */}
          {layers.liquidity &&
            visibleSweeps.map((swp) => {
              const x = xForGlobal(swp.index);
              const y = yForPrice(swp.wickExtreme) + (swp.side === 'BSL' ? -10 : 10);
              const color = swp.side === 'BSL' ? bslColor : sslColor;
              return (
                <g key={swp.id}>
                  <polygon
                    points={`${x},${y - 4.5} ${x + 4.5},${y} ${x},${y + 4.5} ${x - 4.5},${y}`}
                    fill={color}
                  />
                  <text
                    x={x}
                    y={y + (swp.side === 'BSL' ? -8 : 14)}
                    textAnchor="middle"
                    fill={color}
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    SWEEP
                  </text>
                </g>
              );
            })}

          {/* Monk Locked Fibonacci Overlay */}
          {monkReport && layers.lockedFib && monkReport.lockedFib.ready && (
            <g>
              {monkReport.lockedFib.diag && (() => {
                const d = monkReport.lockedFib.diag!;
                const x1 = Math.max(padLeft, xForGlobal(d.x1));
                const x2 = Math.min(width - padRight, xForGlobal(d.x2));
                const y1 = clampY(yForPrice(d.y1));
                const y2 = clampY(yForPrice(d.y2));
                return (
                  <line
                    x1={x1}
                    x2={x2}
                    y1={y1}
                    y2={y2}
                    stroke={isDark ? 'rgba(203,213,225,0.45)' : 'rgba(71,85,105,0.45)'}
                    strokeWidth={1}
                    strokeDasharray="4 3"
                  />
                );
              })()}
              {monkReport.lockedFib.vert && (() => {
                const v = monkReport.lockedFib.vert!;
                const vx = Math.max(padLeft, Math.min(width - padRight, xForGlobal(v.x)));
                return (
                  <line
                    x1={vx}
                    x2={vx}
                    y1={clampY(yForPrice(v.y1))}
                    y2={clampY(yForPrice(v.y2))}
                    stroke={isDark ? 'rgba(203,213,225,0.35)' : 'rgba(71,85,105,0.35)'}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                );
              })()}
              {monkReport.lockedFib.levels
                .filter((lvl) => lvl.price >= view.yMin && lvl.price <= view.yMax)
                .map((lvl) => {
                  const y = yForPrice(lvl.price);
                  const rtIdx = monkReport.lockedFib.vert?.x ?? view.startIdx;
                  const x1 = Math.max(padLeft, xForGlobal(rtIdx));
                  const stroke =
                    lvl.kind === 'OTE'
                      ? isDark
                        ? '#00E676'
                        : '#059669'
                      : lvl.kind === 'EQ'
                        ? isDark
                          ? '#38BDF8'
                          : '#0284C7'
                        : lvl.kind === 'EDGE'
                          ? isDark
                            ? '#CBD5E1'
                            : '#475569'
                          : isDark
                            ? '#F59E0B'
                            : '#D97706';
                  return (
                    <g key={`mfib-${lvl.key}`}>
                      <line
                        x1={x1}
                        x2={width - padRight}
                        y1={y}
                        y2={y}
                        stroke={stroke}
                        strokeWidth={lvl.kind === 'OTE' || lvl.kind === 'EQ' ? 1.2 : 0.9}
                        strokeOpacity={0.85}
                      />
                      <rect
                        x={width - padRight - 96}
                        y={y - 9.5}
                        width={93}
                        height={11}
                        rx={2}
                        fill={isDark ? 'rgba(11,17,28,0.88)' : 'rgba(255,255,255,0.92)'}
                      />
                      <text
                        x={width - padRight - 5}
                        y={y - 1.5}
                        textAnchor="end"
                        fill={stroke}
                        fontSize="7.6"
                        fontWeight={lvl.kind === 'OTE' || lvl.kind === 'EQ' ? '700' : '600'}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {lvl.key === '0.5'
                          ? '0.50 EQ'
                          : lvl.key === '0.618'
                            ? '0.618 OTE'
                            : lvl.key === '0.786'
                              ? '0.786 OTE'
                              : lvl.key}{' '}
                        · {formatAxisPrice(lvl.price, report.currentPrice)}
                      </text>
                    </g>
                  );
                })}
            </g>
          )}

          {/* Monk Volume Imbalance (VI) & SFP / FAILED markers */}
          {monkReport && layers.monkExtras && (
            <g>
              {monkReport.volumeImbalances
                .filter((vi) => vi.index >= view.startIdx && vi.top >= view.yMin && vi.btm <= view.yMax)
                .map((vi) => {
                  const x1 = Math.max(padLeft, xForGlobal(vi.index - 1));
                  const x2 = Math.min(width - padRight, xForGlobal(vi.index) + stepX * 3);
                  const yTop = yForPrice(vi.top);
                  const yBot = yForPrice(vi.btm);
                  const viColor = isDark ? '#06B2D0' : '#0284C7';
                  return (
                    <g key={vi.id}>
                      <line x1={x1} x2={x2} y1={yTop} y2={yTop} stroke={viColor} strokeWidth={1.1} />
                      <line x1={x1} x2={x2} y1={yBot} y2={yBot} stroke={viColor} strokeWidth={1.1} />
                      <text
                        x={x2 + 2}
                        y={(yTop + yBot) / 2 + 2.5}
                        fill={viColor}
                        fontSize="7.5"
                        fontWeight="700"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        VI
                      </text>
                    </g>
                  );
                })}

              {monkReport.structureEvents
                .filter(
                  (ev) =>
                    (ev.kind === 'SFP' || ev.kind === 'FAILED') &&
                    ev.index >= view.startIdx &&
                    (ev.wickPrice ?? ev.price) >= view.yMin &&
                    (ev.wickPrice ?? ev.price) <= view.yMax,
                )
                .slice(-8)
                .map((ev) => {
                  const x = xForGlobal(ev.index);
                  const isBear = ev.direction === 'BEARISH';
                  const yBase = yForPrice(ev.wickPrice ?? ev.price);
                  const y = Math.max(padTop + 10, Math.min(padTop + plotH - 4, yBase + (isBear ? -14 : 18)));
                  const col = ev.kind === 'FAILED' ? (isDark ? '#FB7185' : '#E11D48') : isDark ? '#22D3EE' : '#0891B2';
                  return (
                    <text
                      key={ev.id}
                      x={x}
                      y={y}
                      textAnchor="middle"
                      fill={col}
                      fontSize="7.4"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {ev.label}
                    </text>
                  );
                })}
            </g>
          )}

          {/* Current Live Price Line + Axis Tag */}
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={currentY}
            y2={currentY}
            stroke={report.bias === 'BEARISH' ? bearColor : bullColor}
            strokeWidth={1.1}
            strokeDasharray="3 3"
          />
          <rect
            x={width - padRight + 2}
            y={currentY - 9}
            width={padRight - 6}
            height={18}
            rx={3}
            fill={report.bias === 'BEARISH' ? bearColor : bullColor}
          />
          <text
            x={width - padRight + 40}
            y={currentY + 3.5}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="10"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            {formatAxisPrice(report.currentPrice, report.currentPrice)}
          </text>

          {/* Time Axis Labels */}
          {timeTicks.map((t) => (
            <text
              key={t.idx}
              x={xForLocal(t.idx)}
              y={height - 11}
              textAnchor="middle"
              fill={axisText}
              fontSize="10"
              fontFamily="IBM Plex Mono, monospace"
            >
              {t.label}
            </text>
          ))}

          {/* Interactive Hover Crosshair */}
          {hoverIdx !== null && hoveredCandle && (
            <g pointerEvents="none">
              <line
                x1={xForLocal(hoverIdx)}
                x2={xForLocal(hoverIdx)}
                y1={padTop}
                y2={padTop + plotH}
                stroke={isDark ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.28)'}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yForPrice(hoveredCandle.close)}
                y2={yForPrice(hoveredCandle.close)}
                stroke={isDark ? 'rgba(226,232,240,0.25)' : 'rgba(15,23,42,0.2)'}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            </g>
          )}
        </svg>
      </div>
    </section>
  );
}
