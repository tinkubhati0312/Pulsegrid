import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Download,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  ClosedPaperTrade,
  InstrumentType,
  MarketCode,
  PaperPosition,
} from '../types/market';
import { exportTradesToCSV } from '../utils/autoTrader';
import { formatPrice, formatSignedPct, formatTimeShort } from '../utils/indicators';
import {
  EXIT_REASON_DISPLAY,
  computeTradingPerformance,
  formatCompactPnL,
  formatHoldDuration,
  type DailyPnLRow,
  type EquityPoint,
  type PnLInstrumentFilter,
  type PnLTimeframe,
} from '../utils/pnlAnalytics';

interface PnLAccountViewProps {
  market: MarketCode;
  startingCapital: number;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  isDark: boolean;
  onClosePosition: (positionId: string) => void;
  onViewChart: (symbol: string) => void;
  onOpenAutoPilot: () => void;
}

const TIMEFRAMES: { id: PnLTimeframe; label: string }[] = [
  { id: 'ALL', label: 'All Time' },
  { id: 'TODAY', label: 'Today' },
  { id: '7D', label: '7D' },
  { id: '30D', label: '30D' },
];

const INSTRUMENT_FILTERS: { id: PnLInstrumentFilter; label: string }[] = [
  { id: 'ALL', label: 'All F&O' },
  { id: 'FUT', label: 'Futures' },
  { id: 'OPT', label: 'Options' },
];

function getOrderBadge(side: 'BUY' | 'SELL', inst?: InstrumentType): { label: string; cls: string } {
  if (inst === 'OPT_CE') {
    return { label: 'BUY CE', cls: 'text-emerald-600 dark:text-emerald-400' };
  }
  if (inst === 'OPT_PE') {
    return { label: 'BUY PE', cls: 'text-emerald-600 dark:text-emerald-400' };
  }
  return side === 'BUY'
    ? { label: 'BUY FUT', cls: 'text-emerald-600 dark:text-emerald-400' }
    : { label: 'SELL FUT', cls: 'text-rose-600 dark:text-rose-400' };
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${formatTimeShort(ts)}`;
}

function formatSignedMoney(val: number, market: MarketCode): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}${formatPrice(Math.abs(val), market)}`;
}

function EquityCurveChart({
  points,
  startingCapital,
  market,
  isDark,
}: {
  points: EquityPoint[];
  startingCapital: number;
  market: MarketCode;
  isDark: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 760;
  const height = 228;
  const padL = 62;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { minY, maxY } = useMemo(() => {
    const vals = points.map((p) => p.equity);
    vals.push(startingCapital);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi === lo) {
      const pad = Math.max(100, startingCapital * 0.01);
      lo -= pad;
      hi += pad;
    } else {
      const spread = hi - lo;
      lo -= spread * 0.14;
      hi += spread * 0.14;
    }
    return { minY: lo, maxY: hi };
  }, [points, startingCapital]);

  const toX = (i: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const toY = (val: number) =>
    padT + plotH - ((val - minY) / Math.max(1e-6, maxY - minY)) * plotH;

  const baselineY = toY(startingCapital);
  const lastPoint = points[points.length - 1];
  const isPositive = (lastPoint?.cumulativePnL ?? 0) >= 0;
  const stroke = isPositive
    ? isDark
      ? '#34d399'
      : '#059669'
    : isDark
      ? '#f87171'
      : '#dc2626';
  const fillId = isPositive ? 'eqGradPos' : 'eqGradNeg';
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const labelFill = isDark ? '#64748b' : '#94a3b8';

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(2)} ${toY(p.equity).toFixed(2)}`)
    .join(' ');
  const areaPath =
    points.length > 1
      ? `${linePath} L ${toX(points.length - 1).toFixed(2)} ${(padT + plotH).toFixed(2)} L ${toX(0).toFixed(2)} ${(padT + plotH).toFixed(2)} Z`
      : '';

  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const yTicks = [maxY, (maxY + minY) / 2, minY];

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[228px] overflow-visible select-none"
        role="img"
        aria-label="Account equity curve chart"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={isDark ? 0.28 : 0.2} />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((val, i) => {
          const y = toY(val);
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke={gridStroke}
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill={labelFill}
                fontSize="10"
                className="font-mono-num"
              >
                {formatCompactPnL(val - startingCapital, market)}
              </text>
            </g>
          );
        })}

        {/* Starting capital dashed baseline */}
        <line
          x1={padL}
          x2={width - padR}
          y1={baselineY}
          y2={baselineY}
          stroke={isDark ? '#475569' : '#94a3b8'}
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {areaPath && <path d={areaPath} fill={`url(#${fillId})`} />}
        {points.length > 1 && (
          <path d={linePath} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
        )}

        {/* Single dot when only starting capital or one trade */}
        {points.map((p, i) => {
          const cx = toX(i);
          const cy = toY(p.equity);
          const isHovered = hoverIdx === i;
          return (
            <g key={p.index}>
              {(points.length <= 24 || isHovered || i === points.length - 1) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : p.isLive ? 4.5 : 3}
                  fill={stroke}
                  stroke={isDark ? '#0F1725' : '#ffffff'}
                  strokeWidth={isHovered ? 2 : 1.5}
                />
              )}
              <rect
                x={
                  points.length <= 1
                    ? padL
                    : cx - Math.max(8, plotW / Math.max(1, points.length) / 2)
                }
                y={padT}
                width={
                  points.length <= 1
                    ? plotW
                    : Math.max(16, plotW / Math.max(1, points.length))
                }
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {activePoint && (
          <line
            x1={toX(activePoint.index)}
            x2={toX(activePoint.index)}
            y1={padT}
            y2={padT + plotH}
            stroke={isDark ? '#64748b' : '#94a3b8'}
            strokeDasharray="3 3"
            strokeWidth="1"
            pointerEvents="none"
          />
        )}

        {/* X axis labels */}
        <text x={padL} y={height - 6} fill={labelFill} fontSize="10" textAnchor="start">
          {points[0]?.label ?? 'Start'}
        </text>
        {points.length > 2 && (
          <text
            x={padL + plotW / 2}
            y={height - 6}
            fill={labelFill}
            fontSize="10"
            textAnchor="middle"
          >
            {points[Math.floor(points.length / 2)]?.label ?? ''}
          </text>
        )}
        <text
          x={width - padR}
          y={height - 6}
          fill={labelFill}
          fontSize="10"
          textAnchor="end"
        >
          {points[points.length - 1]?.label ?? 'Now'}
        </text>
      </svg>

      {activePoint && (
        <div
          className="pointer-events-none absolute top-1 left-16 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0A101B]/95 shadow-sm text-[11px] font-mono-num"
        >
          <div className="font-semibold text-slate-900 dark:text-white">
            {activePoint.contractLabel}{' '}
            <span className="font-normal text-slate-400">· {activePoint.label}</span>
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-slate-600 dark:text-slate-300">
            <span>Eq {formatPrice(activePoint.equity, market)}</span>
            <span
              className={
                activePoint.cumulativePnL >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              Net {formatSignedMoney(activePoint.cumulativePnL, market)}
            </span>
            {activePoint.drawdown > 0 && (
              <span className="text-rose-500">DD -{activePoint.drawdownPct.toFixed(2)}%</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DailyPnLBarsChart({
  days,
  market,
  isDark,
}: {
  days: DailyPnLRow[];
  market: MarketCode;
  isDark: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const recent = days.slice(-14);
  const width = 380;
  const height = 228;
  const padL = 52;
  const padR = 12;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxAbs = Math.max(
    100,
    ...recent.map((d) => Math.abs(d.pnl)),
  );
  const zeroY = padT + plotH / 2;
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const labelFill = isDark ? '#64748b' : '#94a3b8';

  const barGap = 6;
  const barW =
    recent.length > 0
      ? Math.max(8, Math.min(28, (plotW - barGap * (recent.length - 1)) / recent.length))
      : 16;
  const totalBarsW = recent.length * barW + Math.max(0, recent.length - 1) * barGap;
  const startX = padL + Math.max(0, (plotW - totalBarsW) / 2);

  const active = hoverIdx !== null && recent[hoverIdx] ? recent[hoverIdx] : null;

  if (recent.length === 0) {
    return (
      <div className="h-[228px] flex items-center justify-center text-xs text-slate-400 dark:text-slate-500">
        Closed daily P&amp;L bars will appear after your first completed trade.
      </div>
    );
  }

  const showLabelAt = (i: number, len: number) => {
    if (len <= 4) return true;
    if (i === 0 || i === len - 1) return true;
    if (len <= 8) return i % 2 === 0 && i !== len - 2;
    return i % 3 === 0 && i < len - 2;
  };

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[228px] overflow-visible select-none"
        role="img"
        aria-label="Daily realized P&L bar chart"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1={padL} x2={width - padR} y1={padT} y2={padT} stroke={gridStroke} strokeWidth="1" />
        <line x1={padL} x2={width - padR} y1={padT + plotH} y2={padT + plotH} stroke={gridStroke} strokeWidth="1" />
        <line
          x1={padL}
          x2={width - padR}
          y1={zeroY}
          y2={zeroY}
          stroke={isDark ? '#475569' : '#94a3b8'}
          strokeWidth="1"
        />

        <text x={padL - 6} y={padT + 4} textAnchor="end" fill={labelFill} fontSize="10" className="font-mono-num">
          {formatCompactPnL(maxAbs, market)}
        </text>
        <text x={padL - 6} y={zeroY + 3} textAnchor="end" fill={labelFill} fontSize="10" className="font-mono-num">
          0
        </text>
        <text x={padL - 6} y={padT + plotH + 3} textAnchor="end" fill={labelFill} fontSize="10" className="font-mono-num">
          {formatCompactPnL(-maxAbs, market)}
        </text>

        {recent.map((d, i) => {
          const x = startX + i * (barW + barGap);
          const barH = Math.max(3, (Math.abs(d.pnl) / maxAbs) * (plotH / 2 - 4));
          const y = d.pnl >= 0 ? zeroY - barH : zeroY;
          const color =
            d.pnl >= 0
              ? isDark
                ? hoverIdx === i ? '#6ee7b7' : '#10b981'
                : hoverIdx === i ? '#059669' : '#10b981'
              : isDark
                ? hoverIdx === i ? '#fca5a5' : '#ef4444'
                : hoverIdx === i ? '#dc2626' : '#ef4444';
          return (
            <g key={d.dayKey} onMouseEnter={() => setHoverIdx(i)}>
              <rect x={x} y={y} width={barW} height={barH} rx={2.5} fill={color} />
              {showLabelAt(i, recent.length) && (
                <text
                  x={x + barW / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fill={labelFill}
                  fontSize="9.5"
                >
                  {d.label}
                </text>
              )}
              <rect x={x - 2} y={padT} width={barW + 4} height={plotH} fill="transparent" />
            </g>
          );
        })}
      </svg>

      {active && (
        <div className="pointer-events-none absolute top-1 right-2 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0A101B]/95 shadow-sm text-[11px] font-mono-num">
          <div className="font-semibold text-slate-900 dark:text-white">{active.label}</div>
          <div
            className={
              active.pnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }
          >
            {formatSignedMoney(active.pnl, market)} ({active.trades}T · {active.wins}W/{active.losses}L)
          </div>
        </div>
      )}
    </div>
  );
}

export function PnLAccountView({
  market,
  startingCapital,
  openPositions,
  closedTrades,
  isDark,
  onClosePosition,
  onViewChart,
  onOpenAutoPilot,
}: PnLAccountViewProps) {
  const [timeframe, setTimeframe] = useState<PnLTimeframe>('ALL');
  const [instrumentFilter, setInstrumentFilter] = useState<PnLInstrumentFilter>('ALL');
  const [detailTab, setDetailTab] = useState<'ledger' | 'daily' | 'breakdown' | 'exits'>('ledger');
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');

  const report = useMemo(
    () =>
      computeTradingPerformance(
        closedTrades,
        openPositions,
        market,
        startingCapital,
        timeframe,
        instrumentFilter,
      ),
    [closedTrades, openPositions, market, startingCapital, timeframe, instrumentFilter],
  );

  const ledgerTrades = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.filteredClosedTrades.filter((t) => {
      if (outcomeFilter === 'WIN' && t.pnl <= 0) return false;
      if (outcomeFilter === 'LOSS' && t.pnl >= 0) return false;
      if (!q) return true;
      return (
        t.symbol.toLowerCase().includes(q) ||
        (t.contractLabel ?? '').toLowerCase().includes(q) ||
        t.sector.toLowerCase().includes(q)
      );
    });
  }, [report.filteredClosedTrades, search, outcomeFilter]);

  const handleExportCSV = () => {
    if (report.filteredClosedTrades.length === 0) return;
    const csv = exportTradesToCSV(report.filteredClosedTrades);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `liquidity-observer-pnl-${market.toLowerCase()}-${timeframe.toLowerCase()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const profitFactorLabel =
    report.profitFactor === null
      ? '—'
      : report.profitFactor === Infinity
        ? '∞'
        : report.profitFactor.toFixed(2);
  const maxSectorAbs = Math.max(1, ...report.bySector.map((s) => Math.abs(s.pnl)));
  const sinceLabel = report.sinceTimestamp
    ? new Date(report.sinceTimestamp).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'No trades yet';

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Account P&amp;L &amp; Performance
            </h2>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {market} F&amp;O · Since {sinceLabel}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Full Auto-Pilot account equity curve, realized &amp; open MTM P&amp;L, drawdowns, win rate, and trade statement.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Timeframe Switcher */}
          <div
            role="group"
            aria-label="Performance timeframe"
            className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#0A101B] p-0.5"
          >
            {TIMEFRAMES.map((tf) => {
              const active = timeframe === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          {/* Instrument Filter */}
          <div
            role="group"
            aria-label="Instrument filter"
            className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#0A101B] p-0.5"
          >
            {INSTRUMENT_FILTERS.map((inst) => {
              const active = instrumentFilter === inst.id;
              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => setInstrumentFilter(inst.id)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {inst.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={report.filteredClosedTrades.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            CSV
          </button>

          <button
            type="button"
            onClick={onOpenAutoPilot}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            Auto-Pilot
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Primary Trading Account KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Net Account Equity
          </div>
          <div className="mt-1 text-lg font-bold font-mono-num text-slate-900 dark:text-white">
            {formatPrice(report.netEquity, market)}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono-num">
            <span
              className={`whitespace-nowrap ${
                report.roiPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }`}
            >
              {formatSignedPct(report.roiPct)} ROI
            </span>
            <span className="text-slate-400 whitespace-nowrap">
              · Start {formatCompactPnL(report.startingCapital, market).replace('+', '')}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Realized P&amp;L
          </div>
          <div
            className={`mt-1 text-lg font-bold font-mono-num ${
              report.realizedPnL > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : report.realizedPnL < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatSignedMoney(report.realizedPnL, market)}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono-num text-slate-400">
            <span className="whitespace-nowrap">GP {formatCompactPnL(report.grossProfit, market)}</span>
            <span className="whitespace-nowrap">· GL {formatCompactPnL(report.grossLoss, market)}</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Open MTM / Margin
          </div>
          <div
            className={`mt-1 text-lg font-bold font-mono-num ${
              report.unrealizedPnL > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : report.unrealizedPnL < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatSignedMoney(report.unrealizedPnL, market)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-num text-slate-400 truncate">
            {report.openCount} open · Free {formatCompactPnL(report.availableMargin, market).replace('+', '')}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Win Rate / PF
          </div>
          <div className="mt-1 text-lg font-bold font-mono-num text-slate-900 dark:text-white">
            {report.totalClosedLegs > 0 ? `${report.winRatePct.toFixed(1)}%` : '—'}{' '}
            <span className="text-sm font-semibold text-blue-600 dark:text-blue-400">
              · {profitFactorLabel}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono-num text-slate-400">
            {report.wins}W · {report.losses}L · {report.breakeven}BE ({report.totalClosedLegs} exits)
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Max Drawdown
          </div>
          <div
            className={`mt-1 text-lg font-bold font-mono-num ${
              report.maxDrawdown > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {report.maxDrawdown > 0 ? `-${formatPrice(report.maxDrawdown, market)}` : formatPrice(0, market)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-num text-slate-400">
            -{report.maxDrawdownPct.toFixed(2)}% · Streak{' '}
            {report.currentStreak.type === 'NONE'
              ? '—'
              : `${report.currentStreak.count}${report.currentStreak.type === 'WIN' ? 'W' : 'L'}`}
          </div>
        </div>
      </div>

      {/* Equity Curve + Daily P&L Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.75fr)_minmax(300px,1fr)] gap-4">
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Equity Curve &amp; Cumulative P&amp;L
              </h3>
              <p className="text-[11px] text-slate-400">
                Chronological closed trades plus live open MTM mark-to-market
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-mono-num font-semibold">
              {report.totalPnL >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
              )}
              <span
                className={
                  report.totalPnL >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                {formatSignedMoney(report.totalPnL, market)} ({formatSignedPct(report.roiPct)})
              </span>
            </div>
          </div>
          <EquityCurveChart
            points={report.equityCurve}
            startingCapital={report.startingCapital}
            market={market}
            isDark={isDark}
          />
        </section>

        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Daily Realized P&amp;L
              </h3>
              <p className="text-[11px] text-slate-400">Last 14 active trading days</p>
            </div>
            <BarChart3 className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <DailyPnLBarsChart days={report.dailySeriesAsc} market={market} isDark={isDark} />
        </section>
      </div>

      {/* Detailed Statistics Grid */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] px-4 py-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-x-4 gap-y-3">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Avg Win</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-emerald-600 dark:text-emerald-400">
            {report.wins > 0 ? formatSignedMoney(report.avgWin, market) : '—'}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Avg Loss</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-rose-600 dark:text-rose-400">
            {report.losses > 0 ? formatSignedMoney(report.avgLoss, market) : '—'}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Payoff (W/L)</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-slate-900 dark:text-white">
            {report.payoffRatio !== null ? `${report.payoffRatio.toFixed(2)}x` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Expectancy</div>
          <div
            className={`mt-0.5 text-xs font-semibold font-mono-num ${
              report.expectancy > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : report.expectancy < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {report.totalClosedLegs > 0 ? formatSignedMoney(report.expectancy, market) : '—'}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Best Trade</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-emerald-600 dark:text-emerald-400 truncate">
            {report.bestTrade ? formatSignedMoney(report.bestTrade.pnl, market) : '—'}
          </div>
          {report.bestTrade && (
            <div className="text-[10px] text-slate-400 truncate">{report.bestTrade.symbol}</div>
          )}
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Worst Trade</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-rose-600 dark:text-rose-400 truncate">
            {report.worstTrade ? formatSignedMoney(report.worstTrade.pnl, market) : '—'}
          </div>
          {report.worstTrade && (
            <div className="text-[10px] text-slate-400 truncate">{report.worstTrade.symbol}</div>
          )}
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Avg Hold</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-slate-900 dark:text-white">
            {formatHoldDuration(report.avgHoldMinutes)}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Max Streaks</div>
          <div className="mt-0.5 text-xs font-semibold font-mono-num text-slate-900 dark:text-white">
            <span className="text-emerald-600 dark:text-emerald-400">{report.maxWinStreak}W</span>
            {' / '}
            <span className="text-rose-600 dark:text-rose-400">{report.maxLossStreak}L</span>
          </div>
        </div>
      </div>

      {/* Detailed Ledger & Breakdown Section */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
        <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4 overflow-x-auto grid-scroll">
            {[
              { id: 'ledger' as const, label: `Trade Ledger (${report.filteredClosedTrades.length})` },
              { id: 'daily' as const, label: `Daily P&L (${report.dailyBreakdown.length})` },
              { id: 'breakdown' as const, label: 'Instrument & Sector' },
              { id: 'exits' as const, label: 'Exit Analysis' },
            ].map((tab) => {
              const active = detailTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDetailTab(tab.id)}
                  className={`pb-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                    active
                      ? 'border-blue-600 text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {detailTab === 'ledger' && (
            <div className="flex items-center gap-2 pb-2">
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter symbol or sector..."
                  className="pl-7 pr-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 w-44 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#0A101B] p-0.5">
                {(['ALL', 'WIN', 'LOSS'] as const).map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setOutcomeFilter(o)}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors ${
                      outcomeFilter === o
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {o === 'ALL' ? 'All' : o === 'WIN' ? 'Wins' : 'Losses'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Tab 1: Complete Trade Ledger (+ Active Open Positions) */}
        {detailTab === 'ledger' && (
          <div className="overflow-x-auto grid-scroll">
            {report.filteredOpenPositions.length > 0 && (
              <div className="border-b border-slate-200 dark:border-slate-800 bg-blue-50/40 dark:bg-blue-950/15 px-4 py-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400 mb-2">
                  Active Open Positions ({report.filteredOpenPositions.length}) · Margin Used{' '}
                  {formatPrice(report.marginInUse, market)}
                </div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-blue-100 dark:divide-slate-800/70">
                    {report.filteredOpenPositions.map((pos) => {
                      const badge = getOrderBadge(pos.side, pos.instrumentType);
                      const qtyLabel =
                        pos.symbol === 'XAUUSD'
                          ? `${(pos.quantity / 100).toFixed(2)}L (${pos.quantity} oz)`
                          : pos.symbol === 'BTC-SPOT' || pos.symbol === 'BTC-FUT'
                            ? `${pos.quantity.toFixed(4)} BTC`
                            : pos.symbol === 'ETH-SPOT' || pos.symbol === 'ETH-FUT'
                              ? `${pos.quantity.toFixed(3)} ETH`
                              : (pos.lotSize ?? 1) > 1
                                ? `${Math.round((pos.quantity / (pos.lotSize ?? 1)) * 100) / 100}L (${pos.quantity})`
                                : `${pos.lots ?? 1}L (${pos.quantity})`;
                      return (
                        <tr key={pos.id} className="hover:bg-blue-50/60 dark:hover:bg-slate-800/30">
                          <td className="py-1.5 pr-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onViewChart(pos.symbol)}
                              className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline"
                            >
                              {pos.contractLabel || pos.symbol}
                            </button>
                          </td>
                          <td className={`py-1.5 pr-3 font-semibold whitespace-nowrap ${badge.cls}`}>
                            {badge.label}
                          </td>
                          <td className="py-1.5 pr-3 font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {qtyLabel}
                          </td>
                          <td className="py-1.5 pr-3 font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatPrice(pos.entryPrice, market)} → {formatPrice(pos.currentPrice, market)}
                          </td>
                          <td
                            className={`py-1.5 pr-3 font-mono-num font-semibold text-right whitespace-nowrap ${
                              pos.unrealizedPnL >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            <div>{formatSignedMoney(pos.unrealizedPnL, market)}</div>
                            {pos.t1Hit && pos.realizedPnL !== 0 && (
                              <div className="text-[10px] font-medium text-emerald-600/80 dark:text-emerald-400/80">
                                T1 {formatSignedMoney(pos.realizedPnL, market)} booked · SL @ Cost
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onClosePosition(pos.id)}
                              className="px-2 py-0.5 rounded text-[11px] font-semibold border border-slate-300 dark:border-slate-700 hover:bg-rose-600 hover:border-rose-600 hover:text-white transition-colors"
                            >
                              Close
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {ledgerTrades.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {report.totalClosedLegs === 0
                    ? 'No closed F&O trades recorded in this period yet'
                    : 'No trades match your current filter'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {report.totalClosedLegs === 0
                    ? 'Enable Auto-Trade or execute a paper Futures/Options setup in Auto-Pilot to start building your equity curve.'
                    : 'Clear the search box or switch the outcome filter to view all trades.'}
                </p>
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50/80 dark:bg-[#0A101B]/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-semibold">Closed</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Contract</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Order</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Lots (Qty)</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Entry → Exit</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Hold</th>
                    <th className="py-2.5 px-3 text-right font-semibold">P&amp;L</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Exit</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Bias</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {ledgerTrades.map((t) => {
                    const badge = getOrderBadge(t.side, t.instrumentType);
                    const holdMin =
                      t.closedAt >= t.openedAt && t.openedAt > 0
                        ? (t.closedAt - t.openedAt) / 60_000
                        : 0;
                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTime(t.closedAt)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewChart(t.symbol)}
                            className="font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline"
                          >
                            {t.contractLabel || `${t.symbol} FUT`}
                          </button>
                          <div className="text-[10px] text-slate-400">{t.sector}</div>
                        </td>
                        <td className={`py-2.5 px-3 font-semibold whitespace-nowrap ${badge.cls}`}>
                          {badge.label}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {t.symbol === 'BTC-SPOT' || t.symbol === 'BTC-FUT'
                            ? `${t.quantity.toFixed(4)} BTC`
                            : t.symbol === 'ETH-SPOT' || t.symbol === 'ETH-FUT'
                              ? `${t.quantity.toFixed(3)} ETH`
                              : (
                                  <>
                                    {t.lots ?? 1}L <span className="text-slate-400">({t.quantity})</span>
                                  </>
                                )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatPrice(t.entryPrice, market)} → {formatPrice(t.exitPrice, market)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatHoldDuration(holdMin)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num font-semibold whitespace-nowrap">
                          <span
                            className={
                              t.pnl > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : t.pnl < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {formatSignedMoney(t.pnl, market)}
                          </span>
                          <div className="text-[10px] font-normal text-slate-400">
                            {formatSignedPct(t.pnlPct)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {EXIT_REASON_DISPLAY[t.exitReason] ?? t.exitReason}
                        </td>
                        <td className="py-2.5 px-4 uppercase text-[10px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {t.biasAtEntry}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 2: Daily P&L Statement */}
        {detailTab === 'daily' && (
          <div className="overflow-x-auto grid-scroll">
            {report.dailyBreakdown.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No completed trading days in this period yet.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50/80 dark:bg-[#0A101B]/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-semibold">Date</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Exits</th>
                    <th className="py-2.5 px-3 text-right font-semibold">W / L / BE</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Win %</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Top Mover</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Day P&amp;L</th>
                    <th className="py-2.5 px-4 text-right font-semibold">Cumulative</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {report.dailyBreakdown.map((d) => (
                    <tr key={d.dayKey} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {d.label}{' '}
                        <span className="font-mono-num text-[10px] font-normal text-slate-400">
                          {d.dayKey}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {d.trades}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 dark:text-slate-400">
                        {d.wins}W / {d.losses}L / {d.breakeven}BE
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {d.winRatePct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {d.bestSymbol}{' '}
                        <span
                          className={`font-mono-num text-[11px] ${
                            d.bestPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          ({formatSignedMoney(d.bestPnL, market)})
                        </span>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num font-semibold whitespace-nowrap ${
                          d.pnl > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : d.pnl < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {formatSignedMoney(d.pnl, market)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                          d.cumulativePnL >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedMoney(d.cumulativePnL, market)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 3: Instrument & Sector Breakdown */}
        {detailTab === 'breakdown' && (
          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                Performance by F&amp;O Instrument
              </h4>
              <table className="w-full text-xs">
                <thead className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 text-left font-semibold">Instrument</th>
                    <th className="py-2 text-right font-semibold">Exits</th>
                    <th className="py-2 text-right font-semibold">Win %</th>
                    <th className="py-2 text-right font-semibold">Avg P&amp;L</th>
                    <th className="py-2 text-right font-semibold">Net P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {report.byInstrument.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2.5 font-semibold text-slate-900 dark:text-white">
                        {row.label}
                      </td>
                      <td className="py-2.5 text-right font-mono-num text-slate-600 dark:text-slate-300">
                        {row.trades}
                      </td>
                      <td className="py-2.5 text-right font-mono-num text-slate-600 dark:text-slate-300">
                        {row.trades > 0 ? `${row.winRatePct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 text-right font-mono-num text-slate-500 dark:text-slate-400">
                        {row.trades > 0 ? formatSignedMoney(row.avgPnL, market) : '—'}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono-num font-semibold ${
                          row.pnl > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.pnl < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {formatSignedMoney(row.pnl, market)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                Performance by Sector
              </h4>
              {report.bySector.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No sector stats yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {report.bySector.map((s) => {
                    const widthPct = Math.max(4, Math.round((Math.abs(s.pnl) / maxSectorAbs) * 100));
                    return (
                      <div key={s.sector} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {s.sector}{' '}
                            <span className="font-normal font-mono-num text-[11px] text-slate-400">
                              {s.trades}T · {s.winRatePct.toFixed(0)}% W
                            </span>
                          </span>
                          <span
                            className={`font-mono-num font-semibold ${
                              s.pnl > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : s.pnl < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            {formatSignedMoney(s.pnl, market)}
                          </span>
                        </div>
                        <svg
                          viewBox="0 0 100 6"
                          preserveAspectRatio="none"
                          className="w-full h-1.5 rounded-full overflow-hidden block"
                          aria-hidden="true"
                        >
                          <rect
                            x={0}
                            y={0}
                            width={100}
                            height={6}
                            fill={isDark ? '#1e293b' : '#f1f5f9'}
                          />
                          <rect
                            x={0}
                            y={0}
                            width={widthPct}
                            height={6}
                            rx={3}
                            fill={s.pnl >= 0 ? '#10b981' : '#ef4444'}
                          />
                        </svg>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: Exit Analysis */}
        {detailTab === 'exits' && (
          <div className="overflow-x-auto grid-scroll">
            {report.byExitReason.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No exits recorded in this period yet.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50/80 dark:bg-[#0A101B]/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-semibold">Exit Reason</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Count</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Share</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Win Count</th>
                    <th className="py-2.5 px-4 text-right font-semibold">Total P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {report.byExitReason.map((ex) => (
                    <tr key={ex.reason} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                        {ex.label}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {ex.count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-500 dark:text-slate-400">
                        {ex.sharePct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 dark:text-slate-300">
                        {ex.wins}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num font-semibold ${
                          ex.pnl > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : ex.pnl < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {formatSignedMoney(ex.pnl, market)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
