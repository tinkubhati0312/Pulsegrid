import { useId, useMemo, useState } from 'react';
import {
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
  type FootprintBar,
  type OrderFlowReport,
} from '../utils/orderFlowAnalytics';
import {
  computeFootprintBubbles,
  type FootprintBubbleFilter,
  type FootprintBubblePoint,
} from '../utils/footprintBubble';

interface FootprintBubbleChartProps {
  report: OrderFlowReport;
  label: string;
  unit: string;
  lastPrice: number;
  isDark: boolean;
}

const SVG_W = 1000;
const SVG_H = 420;
const PAD_TOP = 18;
const PAD_LEFT = 18;
const PAD_RIGHT = 84;
const PAD_BOTTOM = 58;
const PLOT_W = SVG_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_H - PAD_TOP - PAD_BOTTOM;

export function FootprintBubbleChart({
  report,
  label,
  unit,
  lastPrice,
  isDark,
}: FootprintBubbleChartProps) {
  const [filter, setFilter] = useState<FootprintBubbleFilter>('all');
  const [hoveredBubbleId, setHoveredBubbleId] = useState<string | null>(null);
  const [hoveredBar, setHoveredBar] = useState<FootprintBar | null>(null);
  const clipId = useId();

  const layout = useMemo(
    () =>
      computeFootprintBubbles(report, {
        minRadius: 4,
        maxRadius: 20,
        filter,
      }),
    [report, filter],
  );

  const hoveredBubble: FootprintBubblePoint | null = useMemo(() => {
    if (!hoveredBubbleId) return null;
    return layout.bubbles.find((b) => b.id === hoveredBubbleId) ?? null;
  }, [hoveredBubbleId, layout.bubbles]);

  const liveBarCount = useMemo(
    () => report.bars.filter((b) => !b.isContextCandle).length,
    [report.bars],
  );
  const contextBarCount = report.bars.length - liveBarCount;

  const priceSpan = Math.max(0.000001, layout.priceMax - layout.priceMin);
  const toY = (price: number): number =>
    PAD_TOP + ((layout.priceMax - price) / priceSpan) * PLOT_H;

  const barCount = Math.max(1, report.bars.length);
  const colW = PLOT_W / barCount;
  const toX = (barIndex: number): number => PAD_LEFT + (barIndex + 0.5) * colW;

  const yTicks = useMemo(() => {
    const count = 6;
    const ticks: number[] = [];
    if (layout.priceMax <= layout.priceMin) return ticks;
    for (let i = 0; i <= count; i += 1) {
      ticks.push(layout.priceMax - (i / count) * priceSpan);
    }
    return ticks;
  }, [layout.priceMax, layout.priceMin, priceSpan]);

  const pocY =
    report.summary.pocPrice > 0 && layout.priceMax > layout.priceMin
      ? toY(report.summary.pocPrice)
      : null;
  const vahY =
    report.summary.vah > 0 && layout.priceMax > layout.priceMin
      ? toY(report.summary.vah)
      : null;
  const valY =
    report.summary.val > 0 && layout.priceMax > layout.priceMin
      ? toY(report.summary.val)
      : null;
  const lastY =
    Number.isFinite(lastPrice) && lastPrice > 0 && layout.priceMax > layout.priceMin
      ? toY(lastPrice)
      : null;

  const gridColor = isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(100, 116, 139, 0.14)';
  const colDividerColor = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.10)';
  const axisTextColor = isDark ? '#94A3B8' : '#64748B';
  const dimTextColor = isDark ? '#64748B' : '#94A3B8';
  const labelTextColor = isDark ? '#F8FAFC' : '#0F172A';

  if (report.bars.length === 0 || report.priceLadder.length === 0) {
    return (
      <section
        aria-label="Footprint Bubble Chart"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-6 text-center"
      >
        <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Waiting for live bubble clusters for {label}…
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Bubbles appear strictly from executed Bid × Ask trades once bars populate.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Footprint Bubble Chart"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Footprint Bubble Chart
          </h2>
          <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
            {label} · {layout.bubbles.length}
            {filter !== 'all' ? `/${layout.totalLiveClusters}` : ''} clusters
            {contextBarCount > 0 ? ` · ${liveBarCount} live / ${contextBarCount} OHLC` : ''} · tick{' '}
            {report.tickSize} · {layout.bigCount} big
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/70 border border-emerald-500" aria-hidden="true" />
              Buy Δ
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500/70 border border-rose-500" aria-hidden="true" />
              Sell Δ
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-amber-500 bg-transparent" aria-hidden="true" />
              POC
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full border border-dashed border-sky-400 bg-transparent" aria-hidden="true" />
              Imb (≥3×)
            </span>
          </div>

          <div
            className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0B111C] p-0.5"
            role="group"
            aria-label="Bubble chart filter"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'big', label: `Big (${layout.bigCount})` },
                { id: 'imbalance', label: `Imbalance (${layout.imbalanceCount})` },
              ] as Array<{ id: FootprintBubbleFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={filter === opt.id}
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  filter === opt.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Hover Inspection Strip */}
      <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/70 dark:bg-[#0B111C] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num min-h-[28px]">
        {hoveredBubble ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">{hoveredBubble.label}</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              @{formatFlowPrice(hoveredBubble.price, report.tickSize)}
            </span>
            <span className="text-rose-600 dark:text-rose-400">
              Bid(Sell) {formatFlowVolume(hoveredBubble.bidVol)}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              Ask(Buy) {formatFlowVolume(hoveredBubble.askVol)}
            </span>
            <span
              className={
                hoveredBubble.delta >= 0
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }
            >
              Δ {formatSignedVolume(hoveredBubble.delta)}
            </span>
            <span>Vol {formatFlowVolume(hoveredBubble.totalVol)}</span>
            <span>Trades {hoveredBubble.tradeCount}</span>
            {hoveredBubble.isPoc && (
              <span className="text-amber-600 dark:text-amber-400 font-semibold">· Bar POC</span>
            )}
            {hoveredBubble.imbalance !== 'NONE' && (
              <span
                className={
                  hoveredBubble.imbalance === 'BUY'
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-rose-600 dark:text-rose-400 font-semibold'
                }
              >
                · {hoveredBubble.imbalance === 'BUY' ? 'BUY' : 'SELL'} IMB{' '}
                {hoveredBubble.imbalanceRatio >= 99
                  ? '∞'
                  : `${hoveredBubble.imbalanceRatio.toFixed(1)}×`}
              </span>
            )}
          </div>
        ) : hoveredBar ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">
              {hoveredBar.label}
              {hoveredBar.isContextCandle ? ' (OHLC Context)' : ''}
            </span>
            <span>O {formatFlowPrice(hoveredBar.open, report.tickSize)}</span>
            <span>H {formatFlowPrice(hoveredBar.high, report.tickSize)}</span>
            <span>L {formatFlowPrice(hoveredBar.low, report.tickSize)}</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              C {formatFlowPrice(hoveredBar.close, report.tickSize)}
            </span>
            <span>Vol {formatFlowVolume(hoveredBar.volume)}</span>
            {hoveredBar.isContextCandle && (
              <span className="text-slate-400 dark:text-slate-500">
                · Historical candle (no tick Bid × Ask bubbles)
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            Bubble area scales with {unit === 'ticks' ? 'tick count' : `cluster volume (${unit})`}.
            Hover any bubble or candle column to inspect exact Bid × Ask flow.
          </span>
        )}
        <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
          POC {formatFlowPrice(report.summary.pocPrice, report.tickSize)} · VA{' '}
          {formatFlowPrice(report.summary.val, report.tickSize)}–
          {formatFlowPrice(report.summary.vah, report.tickSize)}
        </span>
      </div>

      {/* Interactive SVG Bubble Matrix */}
      <div className="overflow-x-auto grid-scroll">
        <div className="min-w-[680px]">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`Footprint bubble chart for ${label} showing ${layout.bubbles.length} trade clusters`}
            onMouseLeave={() => {
              setHoveredBubbleId(null);
              setHoveredBar(null);
            }}
          >
            <defs>
              <clipPath id={clipId}>
                <rect x={PAD_LEFT} y={PAD_TOP} width={PLOT_W} height={PLOT_H} />
              </clipPath>
            </defs>

            {/* Value Area Band (VAL - VAH) */}
            {vahY !== null && valY !== null && (
              <rect
                x={PAD_LEFT}
                y={Math.max(PAD_TOP, Math.min(vahY, valY))}
                width={PLOT_W}
                height={Math.max(2, Math.abs(valY - vahY))}
                fill={isDark ? 'rgba(56, 189, 248, 0.045)' : 'rgba(14, 165, 233, 0.055)'}
                clipPath={`url(#${clipId})`}
              />
            )}

            {/* Horizontal Gridlines & Right Price Axis */}
            {yTicks.map((tickVal, idx) => {
              const y = toY(tickVal);
              return (
                <g key={`ytick-${idx}`}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={PAD_LEFT + PLOT_W}
                    y2={y}
                    stroke={gridColor}
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_LEFT + PLOT_W + 8}
                    y={y + 3.5}
                    fill={axisTextColor}
                    fontSize={10.5}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {formatFlowPrice(tickVal, report.tickSize)}
                  </text>
                </g>
              );
            })}

            {/* Bar Columns, Dividers, and Real OHLC Candle Backdrops */}
            {report.bars.map((bar, barIndex) => {
              const colX = PAD_LEFT + barIndex * colW;
              const cx = toX(barIndex);
              const isBull = bar.close >= bar.open;
              const isContext = Boolean(bar.isContextCandle);
              const isColHovered = hoveredBar?.bucketTs === bar.bucketTs;

              const wickTopRaw = toY(bar.high);
              const wickBotRaw = toY(bar.low);
              const bodyTopRaw = toY(Math.max(bar.open, bar.close));
              const bodyBotRaw = toY(Math.min(bar.open, bar.close));
              const bodyH = Math.max(2, bodyBotRaw - bodyTopRaw);
              const bodyW = Math.min(20, Math.max(8, colW * 0.22));
              const isAboveView = bar.low > layout.priceMax;
              const isBelowView = bar.high < layout.priceMin;

              const strokeCol = isContext
                ? isBull
                  ? isDark
                    ? 'rgba(16, 185, 129, 0.35)'
                    : 'rgba(5, 150, 105, 0.38)'
                  : isDark
                    ? 'rgba(244, 63, 94, 0.35)'
                    : 'rgba(225, 29, 72, 0.38)'
                : isBull
                  ? isDark
                    ? 'rgba(16, 185, 129, 0.45)'
                    : 'rgba(5, 150, 105, 0.45)'
                  : isDark
                    ? 'rgba(244, 63, 94, 0.45)'
                    : 'rgba(225, 29, 72, 0.45)';

              const fillCol = isContext
                ? isDark
                  ? 'rgba(15, 23, 37, 0.35)'
                  : 'rgba(255, 255, 255, 0.45)'
                : isBull
                  ? isDark
                    ? 'rgba(16, 185, 129, 0.12)'
                    : 'rgba(16, 185, 129, 0.10)'
                  : isDark
                    ? 'rgba(244, 63, 94, 0.12)'
                    : 'rgba(244, 63, 94, 0.10)';

              return (
                <g
                  key={`bar-${bar.bucketTs}-${barIndex}`}
                  onMouseEnter={() => {
                    setHoveredBar(bar);
                    if (isContext) setHoveredBubbleId(null);
                  }}
                >
                  {/* Column hover highlight hit zone */}
                  <rect
                    x={colX}
                    y={PAD_TOP}
                    width={colW}
                    height={PLOT_H}
                    fill={
                      isColHovered
                        ? isDark
                          ? 'rgba(148, 163, 184, 0.05)'
                          : 'rgba(15, 23, 42, 0.035)'
                        : 'transparent'
                    }
                  />
                  {/* Column divider */}
                  <line
                    x1={colX}
                    y1={PAD_TOP}
                    x2={colX}
                    y2={PAD_TOP + PLOT_H}
                    stroke={colDividerColor}
                    strokeWidth={1}
                  />

                  {/* Subtle real OHLC wick & body clipped to live plot range */}
                  <g clipPath={`url(#${clipId})`} style={{ pointerEvents: 'none' }}>
                    <line
                      x1={cx}
                      y1={wickTopRaw}
                      x2={cx}
                      y2={wickBotRaw}
                      stroke={strokeCol}
                      strokeWidth={isContext ? 1.2 : 1.5}
                      strokeDasharray={isContext ? '2 2' : undefined}
                    />
                    <rect
                      x={cx - bodyW / 2}
                      y={bodyTopRaw}
                      width={bodyW}
                      height={bodyH}
                      rx={2}
                      fill={fillCol}
                      stroke={strokeCol}
                      strokeWidth={1}
                    />
                  </g>

                  {/* Out-of-range context candle directional hints */}
                  {isAboveView && (
                    <text
                      x={cx}
                      y={PAD_TOP + 12}
                      textAnchor="middle"
                      fontSize={9}
                      fill={strokeCol}
                      style={{ pointerEvents: 'none' }}
                    >
                      ▲
                    </text>
                  )}
                  {isBelowView && (
                    <text
                      x={cx}
                      y={PAD_TOP + PLOT_H - 5}
                      textAnchor="middle"
                      fontSize={9}
                      fill={strokeCol}
                      style={{ pointerEvents: 'none' }}
                    >
                      ▼
                    </text>
                  )}
                </g>
              );
            })}

            {/* Right border of plot area */}
            <line
              x1={PAD_LEFT + PLOT_W}
              y1={PAD_TOP}
              x2={PAD_LEFT + PLOT_W}
              y2={PAD_TOP + PLOT_H}
              stroke={gridColor}
              strokeWidth={1}
            />
            {/* Bottom border of plot area */}
            <line
              x1={PAD_LEFT}
              y1={PAD_TOP + PLOT_H}
              x2={PAD_LEFT + PLOT_W}
              y2={PAD_TOP + PLOT_H}
              stroke={gridColor}
              strokeWidth={1}
            />

            {/* Dashed Amber POC Reference Line */}
            {pocY !== null && pocY >= PAD_TOP && pocY <= PAD_TOP + PLOT_H && (
              <g style={{ pointerEvents: 'none' }}>
                <line
                  x1={PAD_LEFT}
                  y1={pocY}
                  x2={PAD_LEFT + PLOT_W}
                  y2={pocY}
                  stroke={isDark ? 'rgba(245, 158, 11, 0.55)' : 'rgba(217, 119, 6, 0.55)'}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                <rect
                  x={PAD_LEFT + PLOT_W + 4}
                  y={Math.min(
                    PAD_TOP + PLOT_H - 16,
                    Math.max(PAD_TOP, pocY - 8),
                  )}
                  width={76}
                  height={16}
                  rx={3}
                  fill={isDark ? '#78350F' : '#FEF3C7'}
                  stroke={isDark ? '#D97706' : '#F59E0B'}
                  strokeWidth={0.8}
                />
                <text
                  x={PAD_LEFT + PLOT_W + 42}
                  y={Math.min(
                    PAD_TOP + PLOT_H - 4.5,
                    Math.max(PAD_TOP + 11.5, pocY + 3.5),
                  )}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={600}
                  fill={isDark ? '#FDE68A' : '#92400E'}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  POC {formatFlowPrice(report.summary.pocPrice, report.tickSize)}
                </text>
              </g>
            )}

            {/* Live Trade Cluster Bubbles (largest drawn first, smallest on top) */}
            <g clipPath={`url(#${clipId})`}>
              {layout.bubbles.map((b) => {
                const cx = toX(b.barIndex);
                const cy = toY(b.price);
                const isHovered = hoveredBubbleId === b.id;
                const fillOpacity = isHovered ? 0.85 : 0.28 + b.strength * 0.44;

                const rgb =
                  b.side === 'BUY'
                    ? '16, 185, 129'
                    : b.side === 'SELL'
                      ? '244, 63, 94'
                      : '148, 163, 184';

                const strokeColor = isHovered
                  ? isDark
                    ? '#F8FAFC'
                    : '#0F172A'
                  : b.isPoc
                    ? '#F59E0B'
                    : b.imbalance === 'BUY'
                      ? '#10B981'
                      : b.imbalance === 'SELL'
                        ? '#F43F5E'
                        : `rgba(${rgb}, ${isDark ? '0.68' : '0.78'})`;

                const strokeWidth = isHovered
                  ? 2.2
                  : b.isPoc
                    ? 2.0
                    : b.imbalance !== 'NONE'
                      ? 1.7
                      : 0.9;

                return (
                  <g
                    key={b.id}
                    className="cursor-crosshair"
                    onMouseEnter={() => {
                      setHoveredBubbleId(b.id);
                      setHoveredBar(report.bars[b.barIndex] ?? null);
                    }}
                  >
                    {b.imbalance !== 'NONE' && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={b.radius + 2.5}
                        fill="none"
                        stroke={b.imbalance === 'BUY' ? 'rgba(56, 189, 248, 0.55)' : 'rgba(244, 63, 94, 0.45)'}
                        strokeWidth={1}
                        strokeDasharray="2 2"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={b.radius}
                      fill={`rgba(${rgb}, ${fillOpacity.toFixed(2)})`}
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                    />
                    {b.radius >= 11 && (
                      <text
                        x={cx}
                        y={cy + 3}
                        textAnchor="middle"
                        fontSize={b.radius >= 15.5 ? 9.5 : 8.5}
                        fontWeight={600}
                        fill={labelTextColor}
                        stroke={isDark ? 'rgba(15, 23, 37, 0.72)' : 'rgba(255, 255, 255, 0.85)'}
                        strokeWidth={2.5}
                        paintOrder="stroke"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        style={{ pointerEvents: 'none' }}
                      >
                        {formatFlowVolume(b.totalVol)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Empty filter overlay */}
            {layout.bubbles.length === 0 && (
              <g style={{ pointerEvents: 'none' }}>
                <rect
                  x={PAD_LEFT + PLOT_W / 2 - 140}
                  y={PAD_TOP + PLOT_H / 2 - 18}
                  width={280}
                  height={36}
                  rx={6}
                  fill={isDark ? 'rgba(15, 23, 37, 0.88)' : 'rgba(255, 255, 255, 0.92)'}
                  stroke={isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(100, 116, 139, 0.25)'}
                />
                <text
                  x={PAD_LEFT + PLOT_W / 2}
                  y={PAD_TOP + PLOT_H / 2 + 4}
                  textAnchor="middle"
                  fontSize={11.5}
                  fill={axisTextColor}
                >
                  No {filter === 'big' ? 'big' : 'imbalance'} clusters in current live bars.
                </text>
              </g>
            )}

            {/* Dashed Blue Last Price Line + Axis Pill */}
            {lastY !== null && lastY >= PAD_TOP && lastY <= PAD_TOP + PLOT_H && (
              <g style={{ pointerEvents: 'none' }}>
                <line
                  x1={PAD_LEFT}
                  y1={lastY}
                  x2={PAD_LEFT + PLOT_W}
                  y2={lastY}
                  stroke={isDark ? 'rgba(56, 189, 248, 0.85)' : 'rgba(2, 132, 199, 0.85)'}
                  strokeWidth={1.1}
                  strokeDasharray="3 3"
                />
                <rect
                  x={PAD_LEFT + PLOT_W + 4}
                  y={Math.min(
                    PAD_TOP + PLOT_H - 16,
                    Math.max(PAD_TOP, lastY - 8),
                  )}
                  width={76}
                  height={16}
                  rx={3}
                  fill={isDark ? '#0284C7' : '#0369A1'}
                />
                <text
                  x={PAD_LEFT + PLOT_W + 42}
                  y={Math.min(
                    PAD_TOP + PLOT_H - 4.5,
                    Math.max(PAD_TOP + 11.5, lastY + 3.5),
                  )}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={700}
                  fill="#FFFFFF"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {formatFlowPrice(lastPrice, report.tickSize)}
                </text>
              </g>
            )}

            {/* Bottom X-axis Timestamps & Compact Bar Flow Summary */}
            {report.bars.map((bar, barIndex) => {
              const cx = toX(barIndex);
              const isContext = Boolean(bar.isContextCandle);
              const deltaColor = isContext
                ? dimTextColor
                : bar.delta > 0
                  ? isDark
                    ? '#34D399'
                    : '#059669'
                  : bar.delta < 0
                    ? isDark
                      ? '#FB7185'
                      : '#E11D48'
                    : axisTextColor;

              return (
                <g key={`xlabel-${bar.bucketTs}-${barIndex}`}>
                  <text
                    x={cx}
                    y={PAD_TOP + PLOT_H + 16}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={isContext ? 400 : 600}
                    fill={isContext ? dimTextColor : axisTextColor}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {bar.label}
                  </text>
                  <text
                    x={cx}
                    y={PAD_TOP + PLOT_H + 31}
                    textAnchor="middle"
                    fontSize={9.5}
                    fill={dimTextColor}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {isContext ? 'OHLC' : `V ${formatFlowVolume(bar.volume)}`}
                  </text>
                  <text
                    x={cx}
                    y={PAD_TOP + PLOT_H + 45}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={isContext ? 400 : 600}
                    fill={deltaColor}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {isContext ? '—' : `Δ ${formatSignedVolume(bar.delta)}`}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </section>
  );
}
