import type { ClosedPaperTrade, PaperPosition } from '../types/market.ts';
import { getTodayKey } from './autoTrader.ts';

export type TradeifyStage = 'phase1' | 'phase2' | 'funded';

export const TRADEIFY_25K_BALANCE = 25_000;
export const TRADEIFY_STATIC_DD_PCT = 4; // Static 4% max loss from starting balance
export const TRADEIFY_STATIC_DD_USD = (TRADEIFY_25K_BALANCE * TRADEIFY_STATIC_DD_PCT) / 100; // $1,000
export const TRADEIFY_STATIC_FLOOR_USD = TRADEIFY_25K_BALANCE - TRADEIFY_STATIC_DD_USD; // $24,000
export const TRADEIFY_SAFETY_CUSHION_USD = 125; // Halt new entries at $24,125 (3.5% loss) before $24,000 breach
export const TRADEIFY_SAFETY_FLOOR_USD = TRADEIFY_STATIC_FLOOR_USD + TRADEIFY_SAFETY_CUSHION_USD; // $24,125
export const TRADEIFY_MIN_TRADING_DAYS = 0; // No minimum trading days on 2-Step Lite
export const TRADEIFY_INACTIVITY_DAYS = 30;
export const TRADEIFY_METALS_LEVERAGE = 15; // Official Tradeify FX CFD Metals leverage (1:15)
export const TRADEIFY_WEEKEND_BLOCK_HOUR_UTC = 20; // Block new entries Fri >= 20:30 UTC
export const TRADEIFY_WEEKEND_BLOCK_MIN_UTC = 30;
export const TRADEIFY_WEEKEND_FLATTEN_HOUR_UTC = 21; // Auto-flatten Fri >= 21:30 UTC (no weekend hold)
export const TRADEIFY_WEEKEND_FLATTEN_MIN_UTC = 30;

export const TRADEIFY_LEVERAGE_BY_CLASS = {
  forex: 100,
  indices: 30,
  metals: 15,
  energy: 10,
  crypto: 3,
} as const;

export interface TradeifyStageSpec {
  id: TradeifyStage;
  label: string;
  shortLabel: string;
  profitTargetPct: number | null;
  profitTargetUsd: number | null;
  consistencyRulePct: number | null; // 50% best-day during eval; null on funded
  consistencyDayCapUsd: number | null; // e.g., $1,000 in Phase 1, $625 in Phase 2
  newsTradingAllowed: boolean;
  newsBlackoutMinutes: number; // Mandatory ±5m in funded
  profitSplitLabel: string;
  payoutFrequency: string;
}

export const TRADEIFY_STAGE_SPECS: Record<TradeifyStage, TradeifyStageSpec> = {
  phase1: {
    id: 'phase1',
    label: 'Phase 1 Evaluation (5%)',
    shortLabel: 'Phase 1',
    profitTargetPct: 5,
    profitTargetUsd: 1_250,
    consistencyRulePct: 50,
    consistencyDayCapUsd: 625,
    newsTradingAllowed: true,
    newsBlackoutMinutes: 0,
    profitSplitLabel: 'Evaluation',
    payoutFrequency: 'Advance to Phase 2 at +$1,250',
  },
  phase2: {
    id: 'phase2',
    label: 'Phase 2 Evaluation (5%)',
    shortLabel: 'Phase 2',
    profitTargetPct: 5,
    profitTargetUsd: 1_250,
    consistencyRulePct: 50,
    consistencyDayCapUsd: 625,
    newsTradingAllowed: true,
    newsBlackoutMinutes: 0,
    profitSplitLabel: 'Evaluation',
    payoutFrequency: 'Pass to Funded at +$1,250',
  },
  funded: {
    id: 'funded',
    label: 'Funded Sim Account (Daily Payout)',
    shortLabel: 'Funded',
    profitTargetPct: null,
    profitTargetUsd: null,
    consistencyRulePct: null,
    consistencyDayCapUsd: null,
    newsTradingAllowed: false,
    newsBlackoutMinutes: 5,
    profitSplitLabel: '80% (90% add-on)',
    payoutFrequency: 'Daily payouts',
  },
};

export function getTradeifyStageSpec(stage: TradeifyStage = 'phase1'): TradeifyStageSpec {
  return TRADEIFY_STAGE_SPECS[stage] ?? TRADEIFY_STAGE_SPECS.phase1;
}

export interface WeekendCutoffStatus {
  blockNewEntries: boolean;
  forceFlatten: boolean;
  reason: string | null;
}

/**
 * Tradeify FX prohibits weekend holding.
 * - Friday >= 20:30 UTC: block new entries
 * - Friday >= 21:30 UTC through Sunday < 22:00 UTC: force-flatten any open position
 */
export function isTradeifyWeekendCutoff(nowMs = Date.now()): WeekendCutoffStatus {
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const minutesOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();

  const blockAt = TRADEIFY_WEEKEND_BLOCK_HOUR_UTC * 60 + TRADEIFY_WEEKEND_BLOCK_MIN_UTC;
  const flattenAt = TRADEIFY_WEEKEND_FLATTEN_HOUR_UTC * 60 + TRADEIFY_WEEKEND_FLATTEN_MIN_UTC;

  if (day === 5) {
    if (minutesOfDay >= flattenAt) {
      return {
        blockNewEntries: true,
        forceFlatten: true,
        reason: 'Friday close cutoff (21:30 UTC) — Tradeify prohibits weekend holding.',
      };
    }
    if (minutesOfDay >= blockAt) {
      return {
        blockNewEntries: true,
        forceFlatten: false,
        reason: 'Friday late session (20:30 UTC) — new entries blocked before weekend close.',
      };
    }
  } else if (day === 6 || (day === 0 && minutesOfDay < 22 * 60)) {
    return {
      blockNewEntries: true,
      forceFlatten: true,
      reason: 'Weekend market closed — Tradeify prohibits weekend holding.',
    };
  }

  return { blockNewEntries: false, forceFlatten: false, reason: null };
}

export interface TradeifyStatusSnapshot {
  stage: TradeifyStage;
  spec: TradeifyStageSpec;
  startingBalance: number;
  realizedPnL: number;
  unrealizedPnL: number;
  balance: number;
  equity: number;
  staticFloor: number;
  safetyFloor: number;
  ddUsedUsd: number;
  ddUsedPct: number;
  ddRemainingUsd: number;
  ddBreached: boolean;
  ddSafetyHalted: boolean;
  todayRealizedUsd: number;
  todayTotalUsd: number;
  bestDayProfitUsd: number;
  totalPositiveDays: number;
  consistencyPct: number; // Best day as % of total profit (or profit target if total <= 0)
  consistencyNeedsMoreProfit: boolean;
  consistencyDayCapHit: boolean;
  targetProgressUsd: number;
  targetProgressPct: number;
  targetMet: boolean;
  weekendCutoff: WeekendCutoffStatus;
  tradingDaysCount: number;
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Evaluates live Tradeify FX 25K 2-Step Lite compliance across closed & open positions.
 * Only XAUUSD Spot CFD positions/trades should be passed in for the active CFD account.
 */
export function computeTradeifyStatus(params: {
  stage: TradeifyStage;
  startingBalance?: number;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  nowMs?: number;
}): TradeifyStatusSnapshot {
  const stage = params.stage;
  const spec = getTradeifyStageSpec(stage);
  const startingBalance =
    Number.isFinite(params.startingBalance) && (params.startingBalance ?? 0) > 0
      ? (params.startingBalance as number)
      : TRADEIFY_25K_BALANCE;
  const staticDdUsd = round2((startingBalance * TRADEIFY_STATIC_DD_PCT) / 100);
  const staticFloor = round2(startingBalance - staticDdUsd);
  const safetyCushion = round2(Math.min(TRADEIFY_SAFETY_CUSHION_USD, staticDdUsd * 0.25));
  const safetyFloor = round2(staticFloor + safetyCushion);
  const nowMs = params.nowMs ?? Date.now();
  const todayKey = getTodayKey(nowMs);

  const realizedPnL = round2(params.closedTrades.reduce((sum, t) => sum + t.pnl, 0));
  const unrealizedPnL = round2(params.openPositions.reduce((sum, p) => sum + p.unrealizedPnL, 0));
  const balance = round2(startingBalance + realizedPnL);
  const equity = round2(balance + unrealizedPnL);

  const ddUsedUsd = round2(Math.max(0, startingBalance - equity));
  const ddUsedPct = round2(staticDdUsd > 0 ? Math.min(100, (ddUsedUsd / staticDdUsd) * 100) : 0);
  const ddRemainingUsd = round2(Math.max(0, equity - staticFloor));
  const ddBreached = equity <= staticFloor;
  const ddSafetyHalted = equity <= safetyFloor;

  // Group realized PnL by local trading day
  const byDay = new Map<string, number>();
  for (const t of params.closedTrades) {
    const dk = getTodayKey(t.closedAt);
    byDay.set(dk, round2((byDay.get(dk) ?? 0) + t.pnl));
  }
  const todayRealizedUsd = round2(byDay.get(todayKey) ?? 0);
  const todayTotalUsd = round2(todayRealizedUsd + unrealizedPnL);

  let bestDayProfitUsd = 0;
  let totalPositiveDays = 0;
  for (const pnl of byDay.values()) {
    if (pnl > 0) totalPositiveDays += 1;
    if (pnl > bestDayProfitUsd) bestDayProfitUsd = pnl;
  }
  bestDayProfitUsd = round2(bestDayProfitUsd);

  const totalProfitUsd = round2(balance - startingBalance);
  const targetUsd = spec.profitTargetUsd;
  const targetProgressUsd = round2(totalProfitUsd);
  const targetProgressPct =
    targetUsd && targetUsd > 0 ? round2(Math.min(100, Math.max(0, (totalProfitUsd / targetUsd) * 100))) : 0;

  let consistencyPct = 0;
  if (bestDayProfitUsd > 0 && totalProfitUsd > 0) {
    consistencyPct = round2((bestDayProfitUsd / totalProfitUsd) * 100);
  }
  const consistencyNeedsMoreProfit =
    spec.consistencyRulePct !== null &&
    bestDayProfitUsd > 0 &&
    totalProfitUsd > 0 &&
    consistencyPct > spec.consistencyRulePct;
  const consistencyDayCapHit =
    spec.consistencyDayCapUsd !== null && todayTotalUsd >= spec.consistencyDayCapUsd;

  const targetMet =
    targetUsd !== null &&
    totalProfitUsd >= targetUsd &&
    !consistencyNeedsMoreProfit &&
    !ddBreached;

  const weekendCutoff = isTradeifyWeekendCutoff(nowMs);

  return {
    stage,
    spec,
    startingBalance,
    realizedPnL,
    unrealizedPnL,
    balance,
    equity,
    staticFloor,
    safetyFloor,
    ddUsedUsd,
    ddUsedPct,
    ddRemainingUsd,
    ddBreached,
    ddSafetyHalted,
    todayRealizedUsd,
    todayTotalUsd,
    bestDayProfitUsd,
    totalPositiveDays,
    consistencyPct,
    consistencyNeedsMoreProfit,
    consistencyDayCapHit,
    targetProgressUsd,
    targetProgressPct,
    targetMet,
    weekendCutoff,
    tradingDaysCount: byDay.size,
  };
}
