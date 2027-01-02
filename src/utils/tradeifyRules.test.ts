import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClosedPaperTrade, PaperPosition } from '../types/market.ts';
import {
  TRADEIFY_25K_BALANCE,
  TRADEIFY_METALS_LEVERAGE,
  TRADEIFY_STATIC_FLOOR_USD,
  computeTradeifyStatus,
  getTradeifyStageSpec,
  isTradeifyWeekendCutoff,
} from './tradeifyRules.ts';

function makeClosed(pnl: number, closedAt: number, id = `t-${closedAt}`): ClosedPaperTrade {
  return {
    id,
    symbol: 'XAUUSD',
    market: 'US',
    sector: 'Spot Gold FX',
    side: 'BUY',
    quantity: 1,
    entryPrice: 3500,
    exitPrice: 3500 + pnl,
    pnl,
    pnlPct: 0,
    exitReason: pnl >= 0 ? 'T2_HIT' : 'SL_HIT',
    biasAtEntry: 'bullish',
    openedAt: closedAt - 60_000,
    closedAt,
    note: 'test',
  };
}

function makeOpen(unrealizedPnL: number): PaperPosition {
  return {
    id: 'open-1',
    symbol: 'XAUUSD',
    market: 'US',
    sector: 'Spot Gold FX',
    side: 'BUY',
    quantity: 1,
    initialQuantity: 1,
    entryPrice: 3500,
    currentPrice: 3500 + unrealizedPnL,
    stopLoss: 3490,
    target1: 3515,
    target2: 3525,
    t1Hit: false,
    rFactorAtEntry: 0,
    relVolumeAtEntry: 0,
    biasAtEntry: 'bullish',
    counterTrend: false,
    openedAt: Date.now() - 10_000,
    unrealizedPnL,
    realizedPnL: 0,
    reason: 'test',
  };
}

test('tradeifyRules stage specs match official 25K 2-Step Lite parameters', () => {
  assert.equal(TRADEIFY_25K_BALANCE, 25_000);
  assert.equal(TRADEIFY_STATIC_FLOOR_USD, 24_000);
  assert.equal(TRADEIFY_METALS_LEVERAGE, 15);

  const p1 = getTradeifyStageSpec('phase1');
  assert.equal(p1.profitTargetPct, 5);
  assert.equal(p1.profitTargetUsd, 1_250);
  assert.equal(p1.consistencyRulePct, 50);
  assert.equal(p1.consistencyDayCapUsd, 625);
  assert.equal(p1.newsTradingAllowed, true);

  const p2 = getTradeifyStageSpec('phase2');
  assert.equal(p2.profitTargetPct, 5);
  assert.equal(p2.profitTargetUsd, 1_250);
  assert.equal(p2.consistencyRulePct, 50);
  assert.equal(p2.consistencyDayCapUsd, 625);
  assert.equal(p2.newsTradingAllowed, true);

  const funded = getTradeifyStageSpec('funded');
  assert.equal(funded.profitTargetUsd, null);
  assert.equal(funded.consistencyRulePct, null);
  assert.equal(funded.newsTradingAllowed, false);
  assert.equal(funded.newsBlackoutMinutes, 5);
});

test('computeTradeifyStatus tracks static 4% floor, safety halt, and 50% consistency rule', () => {
  const day1 = Date.parse('2026-12-01T14:00:00Z');
  const day2 = Date.parse('2026-12-02T14:00:00Z');

  // Floating loss triggers safety halt at $24,125 before hard breach at $24,000
  const halted = computeTradeifyStatus({
    stage: 'phase1',
    openPositions: [makeOpen(-900)],
    closedTrades: [],
    nowMs: day1,
  });
  assert.equal(halted.equity, 24_100);
  assert.equal(halted.ddSafetyHalted, true);
  assert.equal(halted.ddBreached, false);
  assert.equal(halted.ddRemainingUsd, 100);

  // Static floor never trails upward even after +$1,250 gain
  const passedCheck = computeTradeifyStatus({
    stage: 'phase1',
    openPositions: [],
    closedTrades: [makeClosed(900, day1, 'd1'), makeClosed(350, day2, 'd2')],
    nowMs: day2,
  });
  assert.equal(passedCheck.staticFloor, 24_000);
  assert.equal(passedCheck.balance, 26_250);
  assert.equal(passedCheck.consistencyPct, 72);
  assert.equal(passedCheck.consistencyNeedsMoreProfit, true);
  assert.equal(passedCheck.targetMet, false);

  // Equal profit days ($625 + $625) pass 50% consistency rule cleanly
  const cleanPass = computeTradeifyStatus({
    stage: 'phase1',
    openPositions: [],
    closedTrades: [makeClosed(625, day1, 'd1'), makeClosed(625, day2, 'd2')],
    nowMs: day2,
  });
  assert.equal(cleanPass.consistencyPct, 50);
  assert.equal(cleanPass.consistencyNeedsMoreProfit, false);
  assert.equal(cleanPass.targetMet, true);
});

test('isTradeifyWeekendCutoff blocks Friday late entries and flattens before weekend close', () => {
  const tueMs = Date.parse('2026-12-01T14:00:00Z');
  assert.equal(isTradeifyWeekendCutoff(tueMs).blockNewEntries, false);
  assert.equal(isTradeifyWeekendCutoff(tueMs).forceFlatten, false);

  const friBlockMs = Date.parse('2026-12-04T20:45:00Z');
  assert.equal(isTradeifyWeekendCutoff(friBlockMs).blockNewEntries, true);
  assert.equal(isTradeifyWeekendCutoff(friBlockMs).forceFlatten, false);

  const friFlattenMs = Date.parse('2026-12-04T21:40:00Z');
  assert.equal(isTradeifyWeekendCutoff(friFlattenMs).blockNewEntries, true);
  assert.equal(isTradeifyWeekendCutoff(friFlattenMs).forceFlatten, true);

  const satMs = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(isTradeifyWeekendCutoff(satMs).forceFlatten, true);
});
