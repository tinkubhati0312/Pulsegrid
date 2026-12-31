import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { OrderFlowOrderBook, OrderFlowTrade } from '../types/market';
import {
  bucketPrice,
  buildOrderFlowReport,
  computeOrderFlowBookMetrics,
  computeValueArea,
  formatExactFlowPrice,
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
  getDefaultTickStep,
  getTickStepOptions,
} from './orderFlowAnalytics';

function makeTrades(
  specs: Array<[tsSec: number, price: number, size: number, side: 'buy' | 'sell']>,
): OrderFlowTrade[] {
  return specs.map(([tsSec, price, size, side], idx) => ({
    id: String(idx + 1),
    ts: tsSec * 1000,
    price,
    size,
    side,
    notional: price * size,
  }));
}

describe('orderFlowAnalytics', () => {
  it('handles empty trade feeds safely', () => {
    const report = buildOrderFlowReport([], null, { timeframeSec: 60, tickSize: 10 });
    assert.equal(report.bars.length, 0);
    assert.equal(report.priceLadder.length, 0);
    assert.equal(report.summary.regime, 'BALANCED');
    assert.equal(report.summary.totalVolume, 0);
  });

  it('buckets prices cleanly and picks sensible default tick sizes', () => {
    assert.equal(bucketPrice(51267.4, 10), 51270);
    assert.equal(bucketPrice(3577.12, 0.25), 3577);
    assert.equal(bucketPrice(3577.22, 0.25), 3577.25);
    assert.equal(bucketPrice(3577.32, 0.5), 3577.5);
    assert.equal(getDefaultTickStep('BTC-FUT', 51200), 10);
    assert.equal(getDefaultTickStep('XAUUSD', 3577), 0.25);
    assert.equal(formatFlowPrice(51270, 10), '51,270');
    assert.equal(formatFlowPrice(3577.25, 0.25), '3,577.25');
    assert.equal(formatExactFlowPrice(3568.79), '3,568.79');
    assert.equal(formatFlowVolume(12500), '12.5K');
    assert.equal(formatSignedVolume(-150), '-150');
  });

  it('computes footprint Bid x Ask clusters, POC, Delta, CVD, and diagonal imbalances', () => {
    const base = 1_700_000_040; // aligned to 60s bucket
    const trades = makeTrades([
      // Bar 1: heavy aggressive buying at 110 lifting ask above diagonal bid 100
      [base + 2, 100, 2, 'sell'], // bid vol at 100 = 2
      [base + 4, 110, 12, 'buy'], // ask vol at 110 = 12 (6x diagonal bid 2 -> BUY imbalance!)
      [base + 6, 110, 4, 'sell'], // bid vol at 110 = 4 (POC = 110, total 16)
      [base + 8, 120, 6, 'buy'], // ask vol at 120 = 6
      // Bar 2: aggressive selling at 100 hitting bid below diagonal ask 110
      [base + 62, 120, 3, 'buy'],
      [base + 65, 110, 1, 'buy'], // ask vol at 110 = 1
      [base + 68, 100, 15, 'sell'], // bid vol at 100 = 15 (15x diagonal ask 1 -> SELL imbalance!)
      [base + 72, 100, 2, 'buy'],
    ]);

    const report = buildOrderFlowReport(trades, null, {
      timeframeSec: 60,
      tickSize: 10,
      imbalanceRatio: 3,
    });

    assert.equal(report.bars.length, 2);
    const bar1 = report.bars[0];
    assert.equal(bar1.pocPrice, 110);
    assert.equal(bar1.buyVolume, 18);
    assert.equal(bar1.sellVolume, 6);
    assert.equal(bar1.delta, 12);
    assert.equal(bar1.cvd, 12);
    assert.ok(bar1.buyImbalances >= 1, 'should detect BUY diagonal imbalance in bar 1');
    const lvl110 = bar1.levels.find((l) => l.price === 110);
    assert.equal(lvl110?.bidVol, 4);
    assert.equal(lvl110?.askVol, 12);
    assert.equal(lvl110?.imbalance, 'BUY');

    const bar2 = report.bars[1];
    assert.equal(bar2.delta, -9);
    assert.equal(bar2.cvd, 3);
    assert.ok(bar2.sellImbalances >= 1, 'should detect SELL diagonal imbalance in bar 2');
  });

  it('classifies XAU/USD Spot uniform tick streams and detects impulse sweeps cleanly', () => {
    const base = 1_700_000_010;
    const fxTicks: OrderFlowTrade[] = [
      { id: 't1', ts: base * 1000, price: 3568.5, size: 1, side: 'buy', notional: 3568.5, spread: 0.5, deltaPrice: 0.04 },
      { id: 't2', ts: (base + 2) * 1000, price: 3568.54, size: 1, side: 'buy', notional: 3568.54, spread: 0.5, deltaPrice: 0.04 },
      { id: 't3', ts: (base + 4) * 1000, price: 3568.52, size: 1, side: 'sell', notional: 3568.52, spread: 0.5, deltaPrice: -0.02 },
      { id: 't4', ts: (base + 6) * 1000, price: 3568.98, size: 1, side: 'buy', notional: 3568.98, spread: 0.5, deltaPrice: 0.46 },
    ];
    const report = buildOrderFlowReport(fxTicks, null, { timeframeSec: 15, tickSize: 0.25 });
    assert.equal(report.summary.isUniformTickStream, true);
    assert.equal(report.summary.totalVolume, 4);
    assert.equal(report.summary.netDelta, 2);
    assert.ok(report.largeTrades.some((t) => t.id === 't4'), 'should flag the $0.46 sweep as an impulse tick');
    assert.ok(!report.largeTrades.some((t) => t.id === 't3'), 'should not flag tiny -$0.02 tick as an impulse');
  });

  it('calculates 70% Value Area (POC, VAH, VAL) accurately', () => {
    const va = computeValueArea(
      [
        { price: 100, totalVol: 5 },
        { price: 101, totalVol: 20 },
        { price: 102, totalVol: 40 }, // POC
        { price: 103, totalVol: 25 },
        { price: 104, totalVol: 10 },
      ],
      0.7,
    );
    assert.equal(va.pocPrice, 102);
    assert.equal(va.val, 101);
    assert.equal(va.vah, 103);
  });

  it('detects bullish absorption when negative delta meets rising price', () => {
    const base = 1_700_000_000;
    const trades = makeTrades([
      [base + 1, 100, 30, 'sell'],
      [base + 5, 100.5, 25, 'sell'],
      [base + 10, 101, 20, 'sell'],
      [base + 15, 101.5, 20, 'buy'],
      [base + 20, 102, 10, 'buy'],
    ]);
    const report = buildOrderFlowReport(trades, null, { timeframeSec: 60, tickSize: 0.5 });
    assert.equal(report.summary.regime, 'BULLISH_ABSORPTION');
    assert.ok(report.summary.netDelta < 0);
  });

  it('extracts biggest bid and ask liquidity walls from live order book', () => {
    const book: OrderFlowOrderBook = {
      bids: [
        { price: 100, size: 10, total: 10, notional: 1000, cumulativeSize: 10 },
        { price: 99, size: 80, total: 80, notional: 7920, cumulativeSize: 90 },
      ],
      asks: [
        { price: 101, size: 15, total: 15, notional: 1515, cumulativeSize: 15 },
        { price: 102, size: 65, total: 65, notional: 6630, cumulativeSize: 80 },
      ],
      bestBid: 100,
      bestAsk: 101,
      spread: 1,
      bidTotal: 90,
      askTotal: 80,
      buyPressurePct: 52.9,
      updatedAt: Date.now(),
    };
    const m = computeOrderFlowBookMetrics(book);
    assert.ok(m);
    assert.equal(m.topBidWall?.price, 99);
    assert.equal(m.topAskWall?.price, 102);
    assert.equal(m.spread, 1);
  });

  it('supports 0.01 to 1 tick steps, 15m/1H/4H timeframes, and deeper default 48-row ladder', () => {
    for (const key of ['BTC-FUT', 'BTC-SPOT', 'ETH-FUT', 'ETH-SPOT', 'XAUUSD'] as const) {
      const opts = getTickStepOptions(key);
      assert.ok(opts.includes(0.01), `${key} should include 0.01 tick step`);
      assert.ok(opts.includes(0.05), `${key} should include 0.05 tick step`);
      assert.ok(opts.includes(0.1), `${key} should include 0.1 tick step`);
      assert.ok(opts.includes(0.25), `${key} should include 0.25 tick step`);
      assert.ok(opts.includes(0.5), `${key} should include 0.5 tick step`);
      assert.ok(opts.includes(1), `${key} should include 1 tick step`);
    }

    assert.equal(bucketPrice(3566.123, 0.01), 3566.12);
    assert.equal(formatFlowPrice(51052.14, 0.01), '51,052.14');
    assert.equal(formatFlowPrice(3566.12, 0.01), '3,566.12');

    // Generate 45 distinct tick levels spanning 0.44 and ensure default maxPriceRows >= 48 keeps all
    const base = 1_700_000_000 - (1_700_000_000 % 14400);
    const trades: OrderFlowTrade[] = Array.from({ length: 45 }, (_, i) => ({
      id: `tf-${i}`,
      ts: (base + i * 60) * 1000,
      price: Number((3560 + i * 0.01).toFixed(2)),
      size: 1,
      side: i % 2 === 0 ? 'buy' : 'sell',
      notional: 3560,
    }));

    const r15 = buildOrderFlowReport(trades, null, { timeframeSec: 900, tickSize: 0.01 });
    assert.equal(r15.bars.length, 3, '45 minutes of trades should span 3 x 15m bars');
    assert.equal(r15.priceLadder.length, 45, 'default maxPriceRows (48) should keep all 45 rows');

    const r1h = buildOrderFlowReport(trades, null, { timeframeSec: 3600, tickSize: 0.01 });
    assert.equal(r1h.bars.length, 1, '45 minutes of trades should sit inside 1 x 1H bar');

    const r4hTrades = makeTrades([
      [base + 100, 3560.01, 2, 'buy'],
      [base + 14400 + 100, 3561.5, 3, 'sell'],
    ]);
    const r4h = buildOrderFlowReport(r4hTrades, null, { timeframeSec: 14400, tickSize: 0.01 });
    assert.equal(r4h.bars.length, 2, '4H timeframe should split bars across 14400s boundary');
    assert.match(r4h.bars[0].label, /^\d{2} \d{2}:\d{2}$/, '4H bar label should show DD HH:MM');
  });

  it('keeps an 8-bar footprint cluster by prepending real OHLCV context bars without fabricating delta or imbalances', () => {
    const base = 1_700_000_000 - (1_700_000_000 % 60);
    // Only 2 live 1m trade-bucket bars
    const trades = makeTrades([
      [base + 600 + 5, 100, 3, 'buy'],
      [base + 660 + 5, 101, 2, 'sell'],
    ]);
    // 10 real preceding 1m OHLCV candles (timestamps before base + 600)
    const contextCandles = Array.from({ length: 10 }, (_, i) => ({
      time: base + i * 60,
      open: 98 + i * 0.1,
      high: 105 + i, // far outside live ladder to confirm it does not dilute active tick rows
      low: 95,
      close: 99 + i * 0.1,
      volume: 50 + i * 5,
    }));

    const r8 = buildOrderFlowReport(trades, null, {
      timeframeSec: 60,
      tickSize: 1,
      footprintContextCandles: contextCandles,
    });

    assert.equal(r8.bars.length, 8, 'default maxBars should fill to 8 aligned bars');
    assert.equal(r8.bars.filter((b) => b.isContextCandle).length, 6, '6 prior bars should be real OHLC context');
    assert.equal(r8.bars.filter((b) => !b.isContextCandle).length, 2, '2 newest bars should remain live tick bars');
    assert.deepEqual(r8.priceLadder, [101, 100], 'price ladder must stay strictly derived from live tick bars');
    assert.equal(r8.summary.totalVolume, 5, 'summary volume must reflect real live trades only');
    assert.equal(r8.summary.netDelta, 1, 'summary netDelta must reflect real live trades only');
    assert.equal(r8.bars[0].delta, 0, 'context candle must not fabricate bar delta');
    assert.equal(r8.bars[0].levels.length, 0, 'context candle must not fabricate per-price Bid x Ask cells');
    assert.ok(r8.bars[0].volume > 0, 'context candle preserves real OHLCV volume');

    const r6 = buildOrderFlowReport(trades, null, {
      timeframeSec: 60,
      tickSize: 1,
      maxBars: 6,
      footprintContextCandles: contextCandles,
    });
    assert.equal(r6.bars.length, 6, 'maxBars: 6 should produce a 6-bar cluster');
    assert.equal(r6.bars.filter((b) => b.isContextCandle).length, 4);
  });
});
