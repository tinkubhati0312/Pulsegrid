import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeFootprintBubbles } from './footprintBubble';
import type { FootprintBar, OrderFlowReport } from './orderFlowAnalytics';

function makeBar(overrides: Partial<FootprintBar> = {}): FootprintBar {
  return {
    bucketTs: 1700000000,
    label: '12:00',
    open: 100,
    high: 105,
    low: 95,
    close: 102,
    volume: 100,
    buyVolume: 60,
    sellVolume: 40,
    delta: 20,
    cvd: 20,
    tradeCount: 10,
    pocPrice: 100,
    pocVolume: 50,
    maxCellVolume: 50,
    buyImbalances: 0,
    sellImbalances: 0,
    levels: [],
    ...overrides,
  };
}

function makeReport(bars: FootprintBar[], priceLadder: number[] = [104, 102, 100], tickSize = 2): OrderFlowReport {
  return {
    tickSize,
    timeframeSec: 60,
    priceLadder,
    bars,
    priceProfile: [],
    cvdSeries: [],
    largeTrades: [],
    recentTrades: [],
    summary: {
      totalVolume: 0,
      buyVolume: 0,
      sellVolume: 0,
      buyPct: 50,
      netDelta: 0,
      cvd: 0,
      tradeCount: 0,
      tradesPerMin: 0,
      avgTradeSize: 0,
      pocPrice: 100,
      vah: 104,
      val: 100,
      whaleThreshold: 0,
      isUniformTickStream: false,
      buyImbalanceTotal: 0,
      sellImbalanceTotal: 0,
      regime: 'BALANCED',
      headline: '',
      interpretation: '',
    },
    bookMetrics: null,
    vcp: {
      detected: false,
      stage: 'NONE',
      bias: 'NEUTRAL',
      contractionCount: 0,
      rangesPct: [],
      volumeDryUpPct: 0,
      pivotHigh: null,
      pivotLow: null,
      tradePlan: null,
      confirmationChecks: [],
      summary: '',
    },
    totalBarCount: bars.length,
  } as unknown as OrderFlowReport;
}

describe('computeFootprintBubbles', () => {
  it('returns empty layout when there are no bars or live levels', () => {
    const empty = computeFootprintBubbles(makeReport([], []));
    assert.equal(empty.bubbles.length, 0);
    assert.equal(empty.totalLiveClusters, 0);
    assert.equal(empty.maxBubbleVol, 0);
    assert.equal(empty.bigCount, 0);
  });

  it('never emits bubbles for historical OHLC context candles', () => {
    const report = makeReport([
      makeBar({
        bucketTs: 1699999940,
        label: '11:59',
        isContextCandle: true,
        volume: 500,
        levels: [
          {
            price: 102,
            bidVol: 250,
            askVol: 250,
            totalVol: 500,
            delta: 0,
            tradeCount: 0,
            imbalance: 'NONE',
            imbalanceRatio: 1,
            isPoc: true,
          },
        ],
      }),
      makeBar({
        bucketTs: 1700000000,
        label: '12:00',
        isContextCandle: false,
        levels: [
          {
            price: 100,
            bidVol: 10,
            askVol: 30,
            totalVol: 40,
            delta: 20,
            tradeCount: 4,
            imbalance: 'BUY',
            imbalanceRatio: 3,
            isPoc: true,
          },
        ],
      }),
    ]);

    const layout = computeFootprintBubbles(report);
    assert.equal(layout.bubbles.length, 1);
    assert.equal(layout.bubbles[0].label, '12:00');
    assert.equal(layout.maxBubbleVol, 40);
  });

  it('scales radius proportionally by sqrt(volume) and sorts largest first', () => {
    const report = makeReport([
      makeBar({
        bucketTs: 1700000000,
        label: '12:00',
        levels: [
          {
            price: 104,
            bidVol: 5,
            askVol: 20,
            totalVol: 25,
            delta: 15,
            tradeCount: 2,
            imbalance: 'BUY',
            imbalanceRatio: 4,
            isPoc: false,
          },
          {
            price: 102,
            bidVol: 50,
            askVol: 50,
            totalVol: 100,
            delta: 0,
            tradeCount: 8,
            imbalance: 'NONE',
            imbalanceRatio: 1,
            isPoc: true,
          },
          {
            price: 100,
            bidVol: 40,
            askVol: 10,
            totalVol: 50,
            delta: -30,
            tradeCount: 5,
            imbalance: 'SELL',
            imbalanceRatio: 4,
            isPoc: false,
          },
        ],
      }),
    ]);

    const layout = computeFootprintBubbles(report, { minRadius: 4, maxRadius: 24 });
    assert.equal(layout.bubbles.length, 3);
    assert.equal(layout.maxBubbleVol, 100);

    // Descending radius order: 100 -> 50 -> 25
    assert.equal(layout.bubbles[0].totalVol, 100);
    assert.equal(layout.bubbles[1].totalVol, 50);
    assert.equal(layout.bubbles[2].totalVol, 25);

    // Exact area-proportional check: 25 is 1/4 of 100 -> sqrt(0.25) = 0.5 -> 4 + 0.5 * 20 = 14
    assert.equal(layout.bubbles[0].radius, 24);
    assert.equal(layout.bubbles[2].radius, 14);

    // Side classification & strength
    assert.equal(layout.bubbles[0].side, 'NEUTRAL');
    assert.equal(layout.bubbles[0].strength, 0);
    assert.equal(layout.bubbles[1].side, 'SELL');
    assert.equal(layout.bubbles[1].strength, 0.6);
    assert.equal(layout.bubbles[2].side, 'BUY');
    assert.equal(layout.bubbles[2].strength, 0.6);

    // Big threshold (0.45 * 100 = 45): 100 and 50 are big, 25 is not
    assert.equal(layout.bigCount, 2);
    assert.equal(layout.imbalanceCount, 2);
    assert.equal(layout.buyBubbleCount, 1);
    assert.equal(layout.sellBubbleCount, 1);
  });

  it('filters to big and imbalance bubbles while preserving scale', () => {
    const report = makeReport([
      makeBar({
        levels: [
          {
            price: 104,
            bidVol: 5,
            askVol: 20,
            totalVol: 25,
            delta: 15,
            tradeCount: 2,
            imbalance: 'BUY',
            imbalanceRatio: 4,
            isPoc: false,
          },
          {
            price: 102,
            bidVol: 50,
            askVol: 50,
            totalVol: 100,
            delta: 0,
            tradeCount: 8,
            imbalance: 'NONE',
            imbalanceRatio: 1,
            isPoc: true,
          },
        ],
      }),
    ]);

    const bigOnly = computeFootprintBubbles(report, { filter: 'big', minRadius: 4, maxRadius: 24 });
    assert.equal(bigOnly.bubbles.length, 1);
    assert.equal(bigOnly.bubbles[0].totalVol, 100);
    assert.equal(bigOnly.totalLiveClusters, 2);

    const imbOnly = computeFootprintBubbles(report, { filter: 'imbalance', minRadius: 4, maxRadius: 24 });
    assert.equal(imbOnly.bubbles.length, 1);
    assert.equal(imbOnly.bubbles[0].totalVol, 25);
    // Radius still scaled against global maxBubbleVol = 100
    assert.equal(imbOnly.bubbles[0].radius, 14);
  });

  it('derives padded Y-axis bounds strictly from priceLadder', () => {
    const report = makeReport(
      [
        makeBar({
          high: 200, // distant outlier candle high must not squash live ladder
          low: 10,
          levels: [
            {
              price: 102,
              bidVol: 10,
              askVol: 10,
              totalVol: 20,
              delta: 0,
              tradeCount: 2,
              imbalance: 'NONE',
              imbalanceRatio: 1,
              isPoc: true,
            },
          ],
        }),
      ],
      [104, 102, 100],
      2,
    );

    const layout = computeFootprintBubbles(report);
    assert.ok(layout.priceMin < 100);
    assert.ok(layout.priceMax > 104);
    assert.ok(layout.priceMax < 120);
    assert.ok(layout.priceMin > 80);
  });
});
