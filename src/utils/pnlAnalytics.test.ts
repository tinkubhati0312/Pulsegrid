import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClosedPaperTrade, PaperPosition } from '../types/market';
import {
  computeTradingPerformance,
  formatCompactPnL,
  formatHoldDuration,
} from './pnlAnalytics';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeTrade(overrides: Partial<ClosedPaperTrade>): ClosedPaperTrade {
  const closedAt = overrides.closedAt ?? Date.now();
  return {
    id: overrides.id ?? `t-${Math.random().toString(36).slice(2, 7)}`,
    symbol: 'RELIANCE',
    market: 'NSE',
    sector: 'Energy',
    side: 'BUY',
    quantity: 500,
    entryPrice: 1300,
    exitPrice: 1310,
    pnl: 5000,
    pnlPct: 0.77,
    exitReason: 'T2_HIT',
    biasAtEntry: 'bullish',
    openedAt: closedAt - 30 * 60_000,
    closedAt,
    note: 'test trade',
    instrumentType: 'FUT',
    contractLabel: 'RELIANCE26DECFUT',
    lotSize: 500,
    lots: 1,
    ...overrides,
  };
}

function makePos(overrides: Partial<PaperPosition>): PaperPosition {
  return {
    id: 'p1',
    symbol: 'INFY',
    market: 'NSE',
    sector: 'IT Services',
    side: 'BUY',
    quantity: 400,
    initialQuantity: 400,
    entryPrice: 40,
    currentPrice: 45,
    stopLoss: 32,
    target1: 52,
    target2: 60,
    t1Hit: false,
    rFactorAtEntry: 3.1,
    relVolumeAtEntry: 2.0,
    biasAtEntry: 'bullish',
    counterTrend: false,
    openedAt: Date.now() - 10 * 60_000,
    unrealizedPnL: 2000,
    realizedPnL: 0,
    reason: 'BUY INFY 1800 CE',
    instrumentType: 'OPT_CE',
    contractLabel: 'INFY 1800 CE',
    lotSize: 400,
    lots: 1,
    marginRequired: 16_000,
    ...overrides,
  };
}

test('computeTradingPerformance returns clean empty baseline for fresh account', () => {
  const report = computeTradingPerformance([], [], 'NSE', 500_000, 'ALL', 'ALL', 1_700_000_000_000);
  assert.equal(report.startingCapital, 500_000);
  assert.equal(report.netEquity, 500_000);
  assert.equal(report.realizedPnL, 0);
  assert.equal(report.unrealizedPnL, 0);
  assert.equal(report.roiPct, 0);
  assert.equal(report.sinceTimestamp, null);
  assert.equal(report.totalClosedLegs, 0);
  assert.equal(report.profitFactor, null);
  assert.equal(report.maxDrawdown, 0);
  assert.equal(report.equityCurve.length, 1);
  assert.equal(report.currentStreak.type, 'NONE');
});

test('computeTradingPerformance calculates equity, drawdown, profit factor, streaks, and breakdowns', () => {
  const now = new Date(2026, 11, 29, 14, 0, 0).getTime();
  const trades: ClosedPaperTrade[] = [
    // Day -2: +10,000 win (equity 510,000, peak 510,000)
    makeTrade({
      id: 't1',
      symbol: 'RELIANCE',
      sector: 'Energy',
      instrumentType: 'FUT',
      pnl: 10_000,
      pnlPct: 1.5,
      exitReason: 'T2_HIT',
      openedAt: now - 2 * DAY_MS - 60 * 60_000,
      closedAt: now - 2 * DAY_MS,
    }),
    // Day -1: -4,000 loss (equity 506,000, dd 4,000)
    makeTrade({
      id: 't2',
      symbol: 'TCS',
      sector: 'IT Services',
      instrumentType: 'OPT_PE',
      pnl: -4_000,
      pnlPct: -20,
      exitReason: 'SL_HIT',
      openedAt: now - DAY_MS - 30 * 60_000,
      closedAt: now - DAY_MS,
    }),
    // Day -1: -6,000 loss (equity 500,000, max dd 10,000 / 1.96%)
    makeTrade({
      id: 't3',
      symbol: 'HDFCBANK',
      sector: 'Banking',
      instrumentType: 'OPT_PE',
      pnl: -6_000,
      pnlPct: -18,
      exitReason: 'SL_HIT',
      openedAt: now - DAY_MS + 10 * 60_000,
      closedAt: now - DAY_MS + 40 * 60_000,
    }),
    // Today: +15,000 win (equity 515,000)
    makeTrade({
      id: 't4',
      symbol: 'SBIN',
      sector: 'Banking',
      instrumentType: 'FUT',
      pnl: 15_000,
      pnlPct: 2.2,
      exitReason: 'T2_HIT',
      openedAt: now - 45 * 60_000,
      closedAt: now - 15 * 60_000,
    }),
    // US trade must be excluded from NSE report
    makeTrade({
      id: 't-us',
      market: 'US',
      symbol: 'NVDA',
      pnl: 99_999,
      closedAt: now,
    }),
  ];
  const openPositions = [makePos({ unrealizedPnL: 2_500, marginRequired: 16_000 })];

  const report = computeTradingPerformance(trades, openPositions, 'NSE', 500_000, 'ALL', 'ALL', now);
  assert.equal(report.totalClosedLegs, 4);
  assert.equal(report.wins, 2);
  assert.equal(report.losses, 2);
  assert.equal(report.winRatePct, 50);
  assert.equal(report.realizedPnL, 15_000);
  assert.equal(report.unrealizedPnL, 2_500);
  assert.equal(report.totalPnL, 17_500);
  assert.equal(report.netEquity, 517_500);
  assert.equal(report.roiPct, 3.5);
  assert.equal(report.grossProfit, 25_000);
  assert.equal(report.grossLoss, -10_000);
  assert.equal(report.profitFactor, 2.5);
  assert.equal(report.avgWin, 12_500);
  assert.equal(report.avgLoss, -5_000);
  assert.equal(report.payoffRatio, 2.5);
  assert.equal(report.expectancy, 3_750);
  assert.equal(report.maxDrawdown, 10_000);
  assert.equal(report.maxDrawdownPct, 1.96);
  assert.equal(report.bestTrade?.symbol, 'SBIN');
  assert.equal(report.worstTrade?.symbol, 'HDFCBANK');
  assert.equal(report.currentStreak.type, 'WIN');
  assert.equal(report.currentStreak.count, 1);
  assert.equal(report.maxWinStreak, 1);
  assert.equal(report.maxLossStreak, 2);
  assert.equal(report.marginInUse, 16_000);
  assert.equal(report.availableMargin, 501_500);
  assert.equal(report.dailyBreakdown.length, 3);
  assert.equal(report.equityCurve.length, 6); // Start + 4 closed + 1 live MTM

  const futRow = report.byInstrument.find((r) => r.key === 'FUT')!;
  const peRow = report.byInstrument.find((r) => r.key === 'OPT_PE')!;
  assert.equal(futRow.pnl, 25_000);
  assert.equal(peRow.pnl, -10_000);
  assert.equal(report.bySector[0].sector, 'Energy'); // +10,000 top sector
});

test('timeframe and instrument filters narrow P&L stats cleanly', () => {
  const now = new Date(2026, 11, 29, 14, 0, 0).getTime();
  const trades: ClosedPaperTrade[] = [
    makeTrade({ id: 'old', instrumentType: 'FUT', pnl: 5000, closedAt: now - 40 * DAY_MS }),
    makeTrade({ id: 'today-opt', instrumentType: 'OPT_PE', pnl: 3000, closedAt: now - 10 * 60_000 }),
  ];

  const todayOnly = computeTradingPerformance(trades, [], 'NSE', 500_000, 'TODAY', 'ALL', now);
  assert.equal(todayOnly.totalClosedLegs, 1);
  assert.equal(todayOnly.realizedPnL, 3000);
  assert.equal(todayOnly.profitFactor, Infinity); // all winners

  const futOnly = computeTradingPerformance(trades, [], 'NSE', 500_000, 'ALL', 'FUT', now);
  assert.equal(futOnly.totalClosedLegs, 1);
  assert.equal(futOnly.realizedPnL, 5000);
});

test('compact currency and hold duration formatters handle edge cases', () => {
  assert.equal(formatCompactPnL(125_000, 'NSE'), '+₹1.25L');
  assert.equal(formatCompactPnL(-2_400, 'NSE'), '-₹2.4K');
  assert.equal(formatCompactPnL(12_500, 'US'), '+$12.5K');
  assert.equal(formatHoldDuration(0.5), '30s');
  assert.equal(formatHoldDuration(42), '42m');
  assert.equal(formatHoldDuration(135), '2h 15m');
});
