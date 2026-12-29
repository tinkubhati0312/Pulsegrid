import assert from 'node:assert/strict';
import test from 'node:test';
import type { Mt5OrderCommand } from '../types/market.ts';
import {
  calculateMt5RiskLots,
  computeMt5LedgerStats,
  estimateMt5XauMargin,
  exportMt5OrdersCsv,
} from './mt5Risk.ts';

test('calculateMt5RiskLots sizes conservatively and respects min/max lot caps', () => {
  // $10,000 equity, 1% risk = $100; $8 SL on 100 oz/lot => $800/lot => floor(0.125)=0.12 lots
  const normal = calculateMt5RiskLots({
    equity: 10000,
    riskPct: 1,
    slDistanceUsd: 8,
    maxLots: 0.5,
  });
  assert.equal(normal.lots, 0.12);
  assert.equal(normal.riskBudgetUsd, 100);
  assert.equal(normal.actualRiskUsd, 96);
  assert.equal(normal.cappedByMaxLots, false);
  assert.equal(normal.flooredToMinLot, false);

  // Capped by maxLots
  const capped = calculateMt5RiskLots({
    equity: 50000,
    riskPct: 2,
    slDistanceUsd: 5,
    maxLots: 0.25,
  });
  assert.equal(capped.lots, 0.25);
  assert.equal(capped.cappedByMaxLots, true);

  // Floored to 0.01 minimum lot when budget is tiny
  const tiny = calculateMt5RiskLots({
    equity: 200,
    riskPct: 1,
    slDistanceUsd: 10,
    maxLots: 0.5,
  });
  assert.equal(tiny.lots, 0.01);
  assert.equal(tiny.flooredToMinLot, true);
});

test('estimateMt5XauMargin scales with leverage and contract size', () => {
  // 0.10 lots * 100 oz * $3000 / 100x leverage = $300
  assert.equal(estimateMt5XauMargin({ lots: 0.1, price: 3000, leverage: 100 }), 300);
  assert.equal(estimateMt5XauMargin({ lots: 0.1, price: 3000, leverage: 500 }), 60);
  assert.equal(estimateMt5XauMargin({ lots: 0, price: 3000, leverage: 100 }), 0);
});

test('computeMt5LedgerStats and exportMt5OrdersCsv handle statuses and neutralize formulas', () => {
  const base: Mt5OrderCommand = {
    id: 'mt5-1',
    idempotencyKey: 'k-1',
    action: 'BUY',
    symbol: 'XAUUSD',
    brokerSymbol: 'XAUUSDm',
    lots: 0.05,
    entryPrice: 3000,
    stopLoss: 2992,
    target: 3016,
    slippagePoints: 30,
    magicNumber: 123,
    comment: '=HYPERLINK("bad")',
    source: 'manual',
    mode: 'ea_bridge',
    status: 'FILLED',
    createdAt: Date.UTC(2026, 11, 29, 10, 0, 0),
    updatedAt: Date.UTC(2026, 11, 29, 10, 0, 2),
    fillPrice: 3000.1,
    brokerTicket: 4242,
    requestedBy: 'user',
  };
  const orders: Mt5OrderCommand[] = [
    base,
    { ...base, id: 'mt5-2', status: 'REJECTED', error: 'Market closed' },
    { ...base, id: 'mt5-3', status: 'DRY_RUN' },
    { ...base, id: 'mt5-4', status: 'QUEUED' },
  ];

  const stats = computeMt5LedgerStats(orders);
  assert.equal(stats.total, 4);
  assert.equal(stats.filled, 1);
  assert.equal(stats.rejected, 1);
  assert.equal(stats.dryRun, 1);
  assert.equal(stats.queued, 1);
  assert.equal(stats.fillRatePct, 50);

  const csv = exportMt5OrdersCsv(orders);
  assert.ok(csv.includes("'=HYPERLINK(\"\"bad\"\")"));
  assert.ok(csv.includes('4242'));
});
