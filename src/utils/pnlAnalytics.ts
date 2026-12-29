import type {
  ClosedPaperTrade,
  ExitReason,
  InstrumentType,
  MarketCode,
  PaperPosition,
} from '../types/market';
import { getTodayKey } from './autoTrader';

export type PnLTimeframe = 'ALL' | 'TODAY' | '7D' | '30D';
export type PnLInstrumentFilter = 'ALL' | 'FUT' | 'OPT';

export interface EquityPoint {
  index: number;
  label: string;
  timestamp: number;
  pnl: number;
  cumulativePnL: number;
  equity: number;
  drawdown: number;
  drawdownPct: number;
  contractLabel: string;
  isLive?: boolean;
}

export interface DailyPnLRow {
  dayKey: string;
  label: string;
  pnl: number;
  cumulativePnL: number;
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRatePct: number;
  bestSymbol: string;
  bestPnL: number;
}

export interface InstrumentBreakdownRow {
  key: InstrumentType;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  pnl: number;
  avgPnL: number;
}

export interface SectorBreakdownRow {
  sector: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  pnl: number;
}

export interface ExitBreakdownRow {
  reason: ExitReason;
  label: string;
  count: number;
  wins: number;
  pnl: number;
  sharePct: number;
}

export interface TradeHighlight {
  id: string;
  symbol: string;
  contractLabel: string;
  pnl: number;
  pnlPct: number;
  closedAt: number;
}

export interface TradingPerformanceReport {
  market: MarketCode;
  timeframe: PnLTimeframe;
  instrumentFilter: PnLInstrumentFilter;
  startingCapital: number;
  realizedPnL: number;
  unrealizedPnL: number;
  totalPnL: number;
  netEquity: number;
  roiPct: number;
  marginInUse: number;
  availableMargin: number;
  sinceTimestamp: number | null;
  totalClosedLegs: number;
  distinctTradesCount: number;
  openCount: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRatePct: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null; // null when no trades; Infinity when grossProfit > 0 and grossLoss === 0
  avgWin: number;
  avgLoss: number;
  payoffRatio: number | null;
  expectancy: number;
  bestTrade: TradeHighlight | null;
  worstTrade: TradeHighlight | null;
  maxDrawdown: number; // positive number representing peak-to-trough drop
  maxDrawdownPct: number; // positive percentage
  currentStreak: { type: 'WIN' | 'LOSS' | 'NONE'; count: number };
  maxWinStreak: number;
  maxLossStreak: number;
  avgHoldMinutes: number;
  filteredClosedTrades: ClosedPaperTrade[];
  filteredOpenPositions: PaperPosition[];
  equityCurve: EquityPoint[];
  dailyBreakdown: DailyPnLRow[]; // sorted newest-first for ledger table
  dailySeriesAsc: DailyPnLRow[]; // sorted oldest-first for charts
  byInstrument: InstrumentBreakdownRow[];
  bySector: SectorBreakdownRow[];
  byExitReason: ExitBreakdownRow[];
}

export const EXIT_REASON_DISPLAY: Record<ExitReason, string> = {
  T2_HIT: 'T2 Target',
  T1_HIT: 'T1 Partial',
  SL_HIT: 'SL Hit',
  MANUAL: 'Manual Close',
  BIAS_REVERSAL: 'Bias Reversal',
};

const INSTRUMENT_LABELS: Record<InstrumentType, string> = {
  FUT: 'Futures',
  OPT_CE: 'Calls (CE)',
  OPT_PE: 'Puts (PE)',
};

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function formatDayShort(dayKey: string): string {
  const parts = dayKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dayKey;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function matchesInstrument(
  inst: InstrumentType | undefined,
  filter: PnLInstrumentFilter,
): boolean {
  if (filter === 'ALL') return true;
  const normalized: InstrumentType = inst ?? 'FUT';
  if (filter === 'FUT') return normalized === 'FUT';
  return normalized === 'OPT_CE' || normalized === 'OPT_PE';
}

function getTimeframeCutoffMs(timeframe: PnLTimeframe, nowMs: number): number {
  if (timeframe === 'ALL') return 0;
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  if (timeframe === 'TODAY') return d.getTime();
  if (timeframe === '7D') return d.getTime() - 6 * 24 * 60 * 60 * 1000;
  return d.getTime() - 29 * 24 * 60 * 60 * 1000;
}

/**
 * Formats a currency delta compactly for navigation badges and tight chart labels.
 */
export function formatCompactPnL(value: number, market: MarketCode): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  const sym = market === 'NSE' ? '₹' : '$';
  if (market === 'NSE') {
    if (abs >= 10_000_000) return `${sign}${sym}${(abs / 10_000_000).toFixed(2)}Cr`;
    if (abs >= 100_000) return `${sign}${sym}${(abs / 100_000).toFixed(2)}L`;
    if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(1)}K`;
    return `${sign}${sym}${abs.toFixed(0)}`;
  }
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

export function formatHoldDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))}s`;
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
  }
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

/**
 * Pure broker-style performance engine computing account equity, drawdown,
 * win rate, profit factor, expectancy, streaks, equity curve, and breakdowns.
 */
export function computeTradingPerformance(
  closedTrades: ClosedPaperTrade[],
  openPositions: PaperPosition[],
  market: MarketCode,
  startingCapital: number,
  timeframe: PnLTimeframe = 'ALL',
  instrumentFilter: PnLInstrumentFilter = 'ALL',
  nowMs = Date.now(),
): TradingPerformanceReport {
  const safeCapital = Math.max(1, Number.isFinite(startingCapital) ? startingCapital : 500_000);
  const cutoffMs = getTimeframeCutoffMs(timeframe, nowMs);

  const marketClosedAll = closedTrades.filter((t) => t.market === market);
  const marketOpenAll = openPositions.filter((p) => p.market === market);

  // Determine earliest account activity timestamp regardless of active timeframe filter
  let sinceTimestamp: number | null = null;
  for (const t of marketClosedAll) {
    const ts = Number.isFinite(t.openedAt) ? t.openedAt : t.closedAt;
    if (ts > 0 && (sinceTimestamp === null || ts < sinceTimestamp)) {
      sinceTimestamp = ts;
    }
  }
  for (const p of marketOpenAll) {
    if (p.openedAt > 0 && (sinceTimestamp === null || p.openedAt < sinceTimestamp)) {
      sinceTimestamp = p.openedAt;
    }
  }

  const filteredClosedDesc = marketClosedAll
    .filter((t) => t.closedAt >= cutoffMs && matchesInstrument(t.instrumentType, instrumentFilter))
    .sort((a, b) => b.closedAt - a.closedAt);

  const filteredClosedAsc = [...filteredClosedDesc].sort((a, b) => a.closedAt - b.closedAt);

  const filteredOpen = marketOpenAll.filter((p) =>
    matchesInstrument(p.instrumentType, instrumentFilter),
  );

  // Distinct trade count deduplicates T1 partial + final exit sharing (symbol, side, openedAt)
  const distinctKeys = new Set<string>();
  for (const t of filteredClosedAsc) {
    distinctKeys.add(`${t.symbol}:${t.side}:${t.openedAt}`);
  }
  for (const p of filteredOpen) {
    distinctKeys.add(`${p.symbol}:${p.side}:${p.openedAt}`);
  }

  let realizedPnL = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let totalHoldMin = 0;
  let holdCount = 0;

  let bestTrade: TradeHighlight | null = null;
  let worstTrade: TradeHighlight | null = null;

  let peakEquity = safeCapital;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let cumulative = 0;

  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let runWin = 0;
  let runLoss = 0;

  const equityCurve: EquityPoint[] = [
    {
      index: 0,
      label: 'Start',
      timestamp: filteredClosedAsc[0]?.openedAt ?? sinceTimestamp ?? nowMs,
      pnl: 0,
      cumulativePnL: 0,
      equity: safeCapital,
      drawdown: 0,
      drawdownPct: 0,
      contractLabel: 'Starting Capital',
    },
  ];

  const dailyMap = new Map<
    string,
    { pnl: number; trades: number; wins: number; losses: number; breakeven: number; bestSymbol: string; bestPnL: number }
  >();
  const instrumentMap = new Map<InstrumentType, { trades: number; wins: number; losses: number; pnl: number }>([
    ['FUT', { trades: 0, wins: 0, losses: 0, pnl: 0 }],
    ['OPT_CE', { trades: 0, wins: 0, losses: 0, pnl: 0 }],
    ['OPT_PE', { trades: 0, wins: 0, losses: 0, pnl: 0 }],
  ]);
  const sectorMap = new Map<string, { trades: number; wins: number; losses: number; pnl: number }>();
  const exitMap = new Map<ExitReason, { count: number; wins: number; pnl: number }>();

  for (let i = 0; i < filteredClosedAsc.length; i++) {
    const t = filteredClosedAsc[i];
    const pnl = Number.isFinite(t.pnl) ? t.pnl : 0;
    const contractLabel = t.contractLabel || `${t.symbol} FUT`;
    realizedPnL += pnl;
    cumulative += pnl;

    if (pnl > 0) {
      wins++;
      grossProfit += pnl;
      runWin++;
      runLoss = 0;
      if (runWin > maxWinStreak) maxWinStreak = runWin;
    } else if (pnl < 0) {
      losses++;
      grossLoss += pnl;
      runLoss++;
      runWin = 0;
      if (runLoss > maxLossStreak) maxLossStreak = runLoss;
    } else {
      breakeven++;
      runWin = 0;
      runLoss = 0;
    }

    if (t.closedAt >= t.openedAt && t.openedAt > 0) {
      totalHoldMin += (t.closedAt - t.openedAt) / 60_000;
      holdCount++;
    }

    const highlight: TradeHighlight = {
      id: t.id,
      symbol: t.symbol,
      contractLabel,
      pnl: round2(pnl),
      pnlPct: round2(t.pnlPct),
      closedAt: t.closedAt,
    };
    if (!bestTrade || pnl > bestTrade.pnl) bestTrade = highlight;
    if (!worstTrade || pnl < worstTrade.pnl) worstTrade = highlight;

    const eq = round2(safeCapital + cumulative);
    if (eq > peakEquity) peakEquity = eq;
    const dd = round2(Math.max(0, peakEquity - eq));
    const ddPct = peakEquity > 0 ? round2((dd / peakEquity) * 100) : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    equityCurve.push({
      index: i + 1,
      label: formatDayShort(getTodayKey(t.closedAt)),
      timestamp: t.closedAt,
      pnl: round2(pnl),
      cumulativePnL: round2(cumulative),
      equity: eq,
      drawdown: dd,
      drawdownPct: ddPct,
      contractLabel,
    });

    // Daily aggregation
    const dayKey = getTodayKey(t.closedAt);
    const dayBucket = dailyMap.get(dayKey) ?? {
      pnl: 0,
      trades: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      bestSymbol: t.symbol,
      bestPnL: pnl,
    };
    dayBucket.pnl += pnl;
    dayBucket.trades += 1;
    if (pnl > 0) dayBucket.wins += 1;
    else if (pnl < 0) dayBucket.losses += 1;
    else dayBucket.breakeven += 1;
    if (pnl >= dayBucket.bestPnL) {
      dayBucket.bestPnL = pnl;
      dayBucket.bestSymbol = t.symbol;
    }
    dailyMap.set(dayKey, dayBucket);

    // Instrument aggregation
    const inst: InstrumentType = t.instrumentType ?? 'FUT';
    const instBucket = instrumentMap.get(inst) ?? { trades: 0, wins: 0, losses: 0, pnl: 0 };
    instBucket.trades += 1;
    if (pnl > 0) instBucket.wins += 1;
    else if (pnl < 0) instBucket.losses += 1;
    instBucket.pnl += pnl;
    instrumentMap.set(inst, instBucket);

    // Sector aggregation
    const sector = t.sector || 'General';
    const secBucket = sectorMap.get(sector) ?? { trades: 0, wins: 0, losses: 0, pnl: 0 };
    secBucket.trades += 1;
    if (pnl > 0) secBucket.wins += 1;
    else if (pnl < 0) secBucket.losses += 1;
    secBucket.pnl += pnl;
    sectorMap.set(sector, secBucket);

    // Exit reason aggregation
    const exBucket = exitMap.get(t.exitReason) ?? { count: 0, wins: 0, pnl: 0 };
    exBucket.count += 1;
    if (pnl > 0) exBucket.wins += 1;
    exBucket.pnl += pnl;
    exitMap.set(t.exitReason, exBucket);
  }

  const unrealizedPnL = round2(
    filteredOpen.reduce((sum, p) => sum + (Number.isFinite(p.unrealizedPnL) ? p.unrealizedPnL : 0), 0),
  );
  const marginInUse = round2(
    filteredOpen.reduce(
      (sum, p) =>
        sum +
        (Number.isFinite(p.marginRequired)
          ? p.marginRequired!
          : p.entryPrice * p.quantity * 0.2),
      0,
    ),
  );

  realizedPnL = round2(realizedPnL);
  grossProfit = round2(grossProfit);
  grossLoss = round2(grossLoss);
  const totalPnL = round2(realizedPnL + unrealizedPnL);
  const netEquity = round2(safeCapital + totalPnL);
  const roiPct = round2((totalPnL / safeCapital) * 100);
  const availableMargin = round2(Math.max(0, netEquity - marginInUse));

  if (unrealizedPnL !== 0 && filteredOpen.length > 0) {
    if (netEquity > peakEquity) peakEquity = netEquity;
    const dd = round2(Math.max(0, peakEquity - netEquity));
    const ddPct = peakEquity > 0 ? round2((dd / peakEquity) * 100) : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    equityCurve.push({
      index: equityCurve.length,
      label: 'Live',
      timestamp: nowMs,
      pnl: unrealizedPnL,
      cumulativePnL: totalPnL,
      equity: netEquity,
      drawdown: dd,
      drawdownPct: ddPct,
      contractLabel: `${filteredOpen.length} Open MTM`,
      isLive: true,
    });
  }

  const totalClosedLegs = filteredClosedAsc.length;
  const winRatePct = totalClosedLegs > 0 ? round2((wins / totalClosedLegs) * 100) : 0;
  const avgWin = wins > 0 ? round2(grossProfit / wins) : 0;
  const avgLoss = losses > 0 ? round2(grossLoss / losses) : 0; // negative value
  const profitFactor =
    totalClosedLegs === 0
      ? null
      : Math.abs(grossLoss) > 0
        ? round2(grossProfit / Math.abs(grossLoss))
        : grossProfit > 0
          ? Infinity
          : 0;
  const payoffRatio =
    wins > 0 && losses > 0 && Math.abs(avgLoss) > 0
      ? round2(avgWin / Math.abs(avgLoss))
      : null;
  const expectancy = totalClosedLegs > 0 ? round2(realizedPnL / totalClosedLegs) : 0;
  const currentStreak: TradingPerformanceReport['currentStreak'] =
    runWin > 0
      ? { type: 'WIN', count: runWin }
      : runLoss > 0
        ? { type: 'LOSS', count: runLoss }
        : { type: 'NONE', count: 0 };

  // Build daily series ascending to compute cumulative P&L
  const sortedDayKeys = Array.from(dailyMap.keys()).sort();
  let runningDayPnL = 0;
  const dailySeriesAsc: DailyPnLRow[] = sortedDayKeys.map((dayKey) => {
    const d = dailyMap.get(dayKey)!;
    runningDayPnL = round2(runningDayPnL + d.pnl);
    return {
      dayKey,
      label: formatDayShort(dayKey),
      pnl: round2(d.pnl),
      cumulativePnL: runningDayPnL,
      trades: d.trades,
      wins: d.wins,
      losses: d.losses,
      breakeven: d.breakeven,
      winRatePct: d.trades > 0 ? round2((d.wins / d.trades) * 100) : 0,
      bestSymbol: d.bestSymbol,
      bestPnL: round2(d.bestPnL),
    };
  });
  const dailyBreakdown = [...dailySeriesAsc].reverse();

  const byInstrument: InstrumentBreakdownRow[] = (['FUT', 'OPT_CE', 'OPT_PE'] as InstrumentType[]).map(
    (key) => {
      const b = instrumentMap.get(key)!;
      return {
        key,
        label: INSTRUMENT_LABELS[key],
        trades: b.trades,
        wins: b.wins,
        losses: b.losses,
        winRatePct: b.trades > 0 ? round2((b.wins / b.trades) * 100) : 0,
        pnl: round2(b.pnl),
        avgPnL: b.trades > 0 ? round2(b.pnl / b.trades) : 0,
      };
    },
  );

  const bySector: SectorBreakdownRow[] = Array.from(sectorMap.entries())
    .map(([sector, b]) => ({
      sector,
      trades: b.trades,
      wins: b.wins,
      losses: b.losses,
      winRatePct: b.trades > 0 ? round2((b.wins / b.trades) * 100) : 0,
      pnl: round2(b.pnl),
    }))
    .sort((a, b) => b.pnl - a.pnl);

  const byExitReason: ExitBreakdownRow[] = Array.from(exitMap.entries())
    .map(([reason, b]) => ({
      reason,
      label: EXIT_REASON_DISPLAY[reason],
      count: b.count,
      wins: b.wins,
      pnl: round2(b.pnl),
      sharePct: totalClosedLegs > 0 ? round2((b.count / totalClosedLegs) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    market,
    timeframe,
    instrumentFilter,
    startingCapital: safeCapital,
    realizedPnL,
    unrealizedPnL,
    totalPnL,
    netEquity,
    roiPct,
    marginInUse,
    availableMargin,
    sinceTimestamp,
    totalClosedLegs,
    distinctTradesCount: distinctKeys.size,
    openCount: filteredOpen.length,
    wins,
    losses,
    breakeven,
    winRatePct,
    grossProfit,
    grossLoss,
    profitFactor,
    avgWin,
    avgLoss,
    payoffRatio,
    expectancy,
    bestTrade,
    worstTrade,
    maxDrawdown,
    maxDrawdownPct,
    currentStreak,
    maxWinStreak,
    maxLossStreak,
    avgHoldMinutes: holdCount > 0 ? round2(totalHoldMin / holdCount) : 0,
    filteredClosedTrades: filteredClosedDesc,
    filteredOpenPositions: filteredOpen,
    equityCurve,
    dailyBreakdown,
    dailySeriesAsc,
    byInstrument,
    bySector,
    byExitReason,
  };
}
