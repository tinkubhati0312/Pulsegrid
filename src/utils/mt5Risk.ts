import type { Mt5OrderCommand } from '../types/market.ts';

export const MT5_XAU_CONTRACT_SIZE = 100; // 1.00 standard XAUUSD lot = 100 troy oz
export const MT5_MIN_LOT = 0.01;
export const MT5_MAX_LOT_HARD = 5.0;

export interface Mt5LotCalcInput {
  equity: number;
  riskPct: number;
  slDistanceUsd: number;
  maxLots: number;
  contractSize?: number;
}

export interface Mt5LotCalcResult {
  lots: number;
  riskBudgetUsd: number;
  actualRiskUsd: number;
  cappedByMaxLots: boolean;
  flooredToMinLot: boolean;
}

function roundLots2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Computes conservative MT5 XAUUSD lot size from account equity, risk %, and SL distance ($/oz).
 * Always rounds down to the nearest 0.01 lot step to avoid overshooting the risk budget,
 * and respects both the user's maxLots cap and the 0.01 minimum lot.
 */
export function calculateMt5RiskLots(input: Mt5LotCalcInput): Mt5LotCalcResult {
  const equity = Number.isFinite(input.equity) && input.equity > 0 ? input.equity : 0;
  const riskPct = Number.isFinite(input.riskPct) ? Math.min(10, Math.max(0.1, input.riskPct)) : 1;
  const slDist = Number.isFinite(input.slDistanceUsd) && input.slDistanceUsd > 0 ? input.slDistanceUsd : 0;
  const contractSize =
    Number.isFinite(input.contractSize) && (input.contractSize ?? 0) > 0
      ? (input.contractSize as number)
      : MT5_XAU_CONTRACT_SIZE;
  const maxLots = Math.min(
    MT5_MAX_LOT_HARD,
    Math.max(MT5_MIN_LOT, Number.isFinite(input.maxLots) ? input.maxLots : 0.1),
  );

  const riskBudgetUsd = Number(((equity * riskPct) / 100).toFixed(2));
  if (equity <= 0 || slDist <= 0) {
    return {
      lots: MT5_MIN_LOT,
      riskBudgetUsd,
      actualRiskUsd: Number((MT5_MIN_LOT * contractSize * slDist).toFixed(2)),
      cappedByMaxLots: false,
      flooredToMinLot: true,
    };
  }

  const riskPerLot = contractSize * slDist;
  const rawLots = Math.floor((riskBudgetUsd / riskPerLot) * 100) / 100;

  let lots = rawLots;
  let flooredToMinLot = false;
  let cappedByMaxLots = false;

  if (lots < MT5_MIN_LOT) {
    lots = MT5_MIN_LOT;
    flooredToMinLot = true;
  }
  if (lots > maxLots) {
    lots = roundLots2(maxLots);
    cappedByMaxLots = true;
  }

  const actualRiskUsd = Number((lots * riskPerLot).toFixed(2));
  return {
    lots: roundLots2(lots),
    riskBudgetUsd,
    actualRiskUsd,
    cappedByMaxLots,
    flooredToMinLot,
  };
}

export function estimateMt5XauMargin(params: {
  lots: number;
  price: number;
  leverage?: number;
  contractSize?: number;
}): number {
  const lots = Number.isFinite(params.lots) && params.lots > 0 ? params.lots : 0;
  const price = Number.isFinite(params.price) && params.price > 0 ? params.price : 0;
  const leverage = Number.isFinite(params.leverage) && (params.leverage ?? 0) > 0 ? (params.leverage as number) : 100;
  const contractSize =
    Number.isFinite(params.contractSize) && (params.contractSize ?? 0) > 0
      ? (params.contractSize as number)
      : MT5_XAU_CONTRACT_SIZE;
  if (lots <= 0 || price <= 0) return 0;
  return Number(((lots * contractSize * price) / leverage).toFixed(2));
}

export interface Mt5LedgerStats {
  total: number;
  filled: number;
  dryRun: number;
  queued: number;
  sent: number;
  rejected: number;
  cancelled: number;
  fillRatePct: number;
}

export function computeMt5LedgerStats(orders: Mt5OrderCommand[]): Mt5LedgerStats {
  let filled = 0;
  let dryRun = 0;
  let queued = 0;
  let sent = 0;
  let rejected = 0;
  let cancelled = 0;
  for (const ord of orders) {
    if (ord.status === 'FILLED') filled += 1;
    else if (ord.status === 'DRY_RUN') dryRun += 1;
    else if (ord.status === 'QUEUED') queued += 1;
    else if (ord.status === 'SENT') sent += 1;
    else if (ord.status === 'REJECTED') rejected += 1;
    else if (ord.status === 'CANCELLED') cancelled += 1;
  }
  const liveResolved = filled + rejected;
  const fillRatePct = liveResolved > 0 ? Math.round((filled / liveResolved) * 100) : 0;
  return {
    total: orders.length,
    filled,
    dryRun,
    queued,
    sent,
    rejected,
    cancelled,
    fillRatePct,
  };
}

function escapeCsvCell(value: string | number | undefined): string {
  let s = value === undefined || value === null ? '' : String(value);
  // Prevent spreadsheet formula injection on user/broker text values
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportMt5OrdersCsv(orders: Mt5OrderCommand[]): string {
  const header = [
    'ID',
    'TimestampUTC',
    'Mode',
    'Source',
    'Action',
    'Symbol',
    'BrokerSymbol',
    'Lots',
    'EntryPrice',
    'FillPrice',
    'StopLoss',
    'Target',
    'Status',
    'BrokerTicket',
    'Retcode',
    'Comment',
    'Error',
  ].join(',');

  const rows = orders.map((o) =>
    [
      escapeCsvCell(o.id),
      escapeCsvCell(new Date(o.createdAt).toISOString()),
      escapeCsvCell(o.mode),
      escapeCsvCell(o.source),
      escapeCsvCell(o.action),
      escapeCsvCell(o.symbol),
      escapeCsvCell(o.brokerSymbol),
      escapeCsvCell(o.lots > 0 ? o.lots.toFixed(2) : ''),
      escapeCsvCell(o.entryPrice > 0 ? o.entryPrice.toFixed(2) : ''),
      escapeCsvCell(o.fillPrice && o.fillPrice > 0 ? o.fillPrice.toFixed(2) : ''),
      escapeCsvCell(o.stopLoss > 0 ? o.stopLoss.toFixed(2) : ''),
      escapeCsvCell(o.target > 0 ? o.target.toFixed(2) : ''),
      escapeCsvCell(o.status),
      escapeCsvCell(o.brokerTicket ?? ''),
      escapeCsvCell(o.retcode ?? ''),
      escapeCsvCell(o.comment),
      escapeCsvCell(o.error ?? ''),
    ].join(','),
  );

  return [header, ...rows].join('\n');
}
