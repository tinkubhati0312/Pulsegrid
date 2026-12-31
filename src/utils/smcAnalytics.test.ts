import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/market';
import {
  analyzeSmartMoney,
  computeDealingRange,
  detectAverageRange,
  detectFairValueGaps,
  detectLiquidityPoolsAndSweeps,
  detectOrderBlocks,
  detectStructureBreaks,
  detectSwingPoints,
  formatSmcPrice,
} from './smcAnalytics';

const BASE_TIME = 1_700_000_000;

function makeCandles(
  specs: Array<[open: number, high: number, low: number, close: number, volume?: number]>,
  stepSec = 900,
): Candle[] {
  return specs.map(([open, high, low, close, volume = 1000], idx) => ({
    time: BASE_TIME + idx * stepSec,
    open,
    high,
    low,
    close,
    volume,
  }));
}

function buildBullishTrendCandles(): Candle[] {
  // Wave pattern:
  // Low around 100 -> High 110 -> Pullback HL 105 -> Break up to 118 (leaves FVG + Bull OB)
  // -> Pullback HL 112 -> Break up to 126 -> Pullback into Discount/OB around 114
  const closes = [
    102, 101, 100, 101, 103, 106, 108, 110, // swing low idx 2 (100), swing high idx 7 (110)
    109, 107, 105.5, 105, 106, 108, 111, 115, 118, // swing low idx 11 (105), BOS above 110 at idx 14-16
    117, 116, 114, 112.5, 112, 113, 116, 120, 124, 126, // swing high idx 16 (118), swing low idx 21 (112), BOS above 118
    125, 123, 120, 118, 116, 114.5, 114, 114.2, 115, // pullback into Discount below EQ (~113)
  ];

  const specs: Array<[number, number, number, number, number]> = [];
  for (let i = 0; i < closes.length; i++) {
    const prev = i === 0 ? closes[0] - 0.5 : closes[i - 1];
    const close = closes[i];
    const open = prev;
    const isPeak = i === 7 || i === 16 || i === 26;
    const isTrough = i === 2 || i === 11 || i === 21;
    let high = Math.max(open, close) + (isPeak ? 1.1 : 0.3);
    let low = Math.min(open, close) - (isTrough ? 1.1 : 0.3);
    // Inject clean bullish FVG during displacement candle idx 15 (between idx 14 high and idx 16 low)
    if (i === 14) {
      high = 111.2;
      low = 107.8;
    } else if (i === 15) {
      high = 115.6;
      low = 110.8;
    } else if (i === 16) {
      high = 119.4;
      low = 114.0;
    }
    specs.push([open, high, low, close, 1500]);
  }
  return makeCandles(specs);
}

function buildBearishChochCandles(): Candle[] {
  // Initial bullish structure (Low 100 -> High 110 -> HL 106 -> HH 116)
  // then sharp selloff breaking below HL 106 -> Bearish CHoCH
  const pts: Array<[number, number, number, number]> = [
    [101, 102, 100.2, 101.2],
    [101.2, 101.5, 99.8, 100.0],
    [100.0, 100.6, 99.0, 99.5], // swing low ~99
    [99.5, 102.0, 99.4, 101.8],
    [101.8, 104.5, 101.5, 104.0],
    [104.0, 107.0, 103.8, 106.5],
    [106.5, 109.5, 106.2, 109.0],
    [109.0, 110.5, 108.5, 109.8], // swing high 110.5
    [109.8, 110.0, 107.8, 108.2],
    [108.2, 108.6, 106.8, 107.2],
    [107.2, 107.5, 105.8, 106.2], // swing low (HL) 105.8
    [106.2, 108.2, 106.0, 108.0],
    [108.0, 111.4, 107.9, 111.0], // BOS up
    [111.0, 114.2, 110.8, 113.8],
    [113.8, 116.5, 113.2, 115.6], // HH 116.5
    [115.6, 116.0, 114.0, 114.2],
    [114.2, 114.8, 112.0, 112.4], // Last bullish candle before drop would be idx 14/15 if adjusted
    [112.4, 113.0, 109.5, 110.0],
    [110.0, 110.2, 106.5, 107.0],
    [107.0, 107.4, 103.8, 104.2], // CHoCH below 105.8
    [104.2, 104.8, 101.8, 102.2],
    [102.2, 103.5, 101.5, 103.0],
    [103.0, 106.0, 102.8, 105.5],
    [105.5, 109.2, 105.2, 108.8], // Rally back into Premium
  ];
  return makeCandles(pts);
}

describe('smcAnalytics', () => {
  it('formats prices cleanly with smart decimals', () => {
    assert.equal(formatSmcPrice(2645.123), '$2,645.12');
    assert.equal(formatSmcPrice(0.4567), '$0.4567');
    assert.equal(formatSmcPrice(Number.NaN), '—');
  });

  it('guards gracefully when fewer than 15 candles are supplied', () => {
    const short = makeCandles([
      [100, 101, 99, 100.5],
      [100.5, 102, 100, 101.5],
    ]);
    const report = analyzeSmartMoney(short, { symbol: 'XAUUSD', timeframe: '15m' });
    assert.equal(report.bias, 'RANGING');
    assert.equal(report.confidencePct, 0);
    assert.equal(report.tradePlan.verdict, 'WAIT_FOR_CONFIRMATION');
    assert.equal(report.swings.length, 0);
    assert.equal(report.orderBlocks.length, 0);
    assert.equal(report.fvgs.length, 0);
    assert.match(report.narrativeHeadline, /Not enough candles/i);
  });

  it('detects bullish swing points, BOS, bullish OB, and bullish FVG', () => {
    const candles = buildBullishTrendCandles();
    const avgRange = detectAverageRange(candles);
    const swings = detectSwingPoints(candles, 2);

    assert.ok(swings.length >= 4, 'should detect at least 4 swing pivots');
    assert.ok(swings.some((s) => s.label === 'HH'), 'should mark Higher High (HH)');
    assert.ok(swings.some((s) => s.label === 'HL'), 'should mark Higher Low (HL)');

    const { breaks, bias } = detectStructureBreaks(candles, swings, avgRange);
    assert.equal(bias, 'BULLISH');
    assert.ok(breaks.some((b) => b.direction === 'BULLISH' && b.type === 'BOS'));

    const obs = detectOrderBlocks(candles, breaks, avgRange);
    assert.ok(obs.some((o) => o.kind === 'BULLISH_OB'), 'should detect at least one Bullish Order Block');

    const fvgs = detectFairValueGaps(candles, avgRange);
    assert.ok(fvgs.some((g) => g.kind === 'BULLISH_FVG'), 'should detect the injected Bullish FVG');
  });

  it('detects bearish CHoCH reversal and updates narrative & sell plan', () => {
    const candles = buildBearishChochCandles();
    const report = analyzeSmartMoney(candles, {
      symbol: 'BTC-FUT',
      timeframe: '15m',
      swingLookback: 2,
      domBuyPct: 38,
    });

    assert.equal(report.bias, 'BEARISH');
    assert.ok(
      report.structureBreaks.some((b) => b.type === 'CHOCH' && b.direction === 'BEARISH'),
      'should flag Bearish CHoCH after closing below HL',
    );
    assert.ok(
      report.tradePlan.verdict === 'LOOK_FOR_SELL' ||
        report.tradePlan.verdict === 'WAIT_FOR_PREMIUM_SELL',
    );
    assert.ok(
      report.tradePlan.checklist.some((c) => c.label.includes('DOM') && c.status === 'MET'),
      'should align low DOM bid% as MET for bearish setup',
    );
    assert.ok(report.recentEvents.length >= 2);
  });

  it('detects Equal Highs (BSL) liquidity pool and wick stop-hunt sweep', () => {
    // Two equal highs around 110.0 followed by a wick to 111.2 that closes back below 109.4
    const pts: Array<[number, number, number, number]> = [
      [104, 105, 103, 104.5],
      [104.5, 107, 104, 106.5],
      [106.5, 110.0, 106.2, 109.2], // Swing High #1 = 110.0
      [109.2, 109.4, 106.0, 106.5],
      [106.5, 107.0, 104.2, 104.8], // Swing Low
      [104.8, 107.2, 104.6, 106.8],
      [106.8, 109.0, 106.5, 108.5],
      [108.5, 110.1, 108.2, 109.1], // Swing High #2 = 110.1 (EQH with #1)
      [109.1, 109.2, 106.2, 106.6],
      [106.6, 107.4, 105.0, 105.8], // Swing Low
      [105.8, 108.6, 105.6, 108.2],
      [108.2, 111.4, 108.0, 109.3], // Wick sweep above EQH ~110.05 closing back below!
      [109.3, 109.5, 106.8, 107.0],
      [107.0, 107.3, 105.2, 105.5],
      [105.5, 106.0, 104.0, 104.5],
      [104.5, 105.2, 103.5, 104.0],
    ];
    const candles = makeCandles(pts);
    const avgRange = detectAverageRange(candles);
    const swings = detectSwingPoints(candles, 2);
    const { pools, sweeps } = detectLiquidityPoolsAndSweeps(candles, swings, avgRange);

    assert.ok(
      pools.some((p) => p.side === 'BSL' && p.touches >= 2 && p.label.includes('EQH')),
      'should group equal highs into EQH BSL pool',
    );
    assert.ok(
      sweeps.some((s) => s.side === 'BSL' && s.wickExtreme > 110.1 && s.closePrice < 110.0),
      'should detect BSL wick sweep closing back below level',
    );
  });

  it('computes dealing range Equilibrium, Premium/Discount, and OTE levels accurately', () => {
    const candles = makeCandles(
      Array.from({ length: 20 }, (_, i) => {
        const base = i === 0 ? 100 : i === 10 ? 200 : 125;
        return [base, i === 10 ? 200 : base + 2, i === 0 ? 100 : base - 2, i === 19 ? 125 : base];
      }),
    );
    const range = computeDealingRange(candles, []);
    // Low = 100, High = 200 (since candle 0 low=100, candle 10 high=200) -> Wait candle 0 low is 100, others >= 123
    assert.equal(range.low, 100);
    assert.equal(range.high, 200);
    assert.equal(range.equilibrium, 150);
    assert.equal(range.positionPct, 25);
    assert.equal(range.zone, 'DISCOUNT');
    assert.equal(range.oteLongHigh, 138.2);
    assert.equal(range.oteLongLow, 121.4);
    assert.equal(range.oteShortLow, 161.8);
    assert.equal(range.oteShortHigh, 178.6);
  });

  it('flags conflicting DOM pressure as WARNING in the execution checklist', () => {
    const candles = buildBullishTrendCandles();
    const report = analyzeSmartMoney(candles, {
      symbol: 'XAUUSD',
      timeframe: '15m',
      swingLookback: 2,
      domBuyPct: 30, // heavy sell pressure against bullish structure
    });
    const domStep = report.tradePlan.checklist.find((c) => c.label.includes('DOM'));
    assert.ok(domStep, 'should include Live Order Book DOM step when domBuyPct provided');
    assert.equal(domStep.status, 'WARNING');
  });

  it('maintains strict SL/Entry/TP1/TP2 ordering for both bullish and bearish plans', () => {
    const bull = analyzeSmartMoney(buildBullishTrendCandles(), {
      symbol: 'BTC-FUT',
      timeframe: '15m',
      swingLookback: 2,
    });
    assert.ok(
      bull.tradePlan.stopLoss < bull.tradePlan.entryMid &&
        bull.tradePlan.entryMid < bull.tradePlan.tp1 &&
        bull.tradePlan.tp1 < bull.tradePlan.tp2,
      `Expected bullish SL < Entry < TP1 < TP2, got SL=${bull.tradePlan.stopLoss} Entry=${bull.tradePlan.entryMid} TP1=${bull.tradePlan.tp1} TP2=${bull.tradePlan.tp2}`,
    );

    const bear = analyzeSmartMoney(buildBearishChochCandles(), {
      symbol: 'BTC-FUT',
      timeframe: '15m',
      swingLookback: 2,
    });
    assert.ok(
      bear.tradePlan.tp2 < bear.tradePlan.tp1 &&
        bear.tradePlan.tp1 < bear.tradePlan.entryMid &&
        bear.tradePlan.entryMid < bear.tradePlan.stopLoss,
      `Expected bearish TP2 < TP1 < Entry < SL, got TP2=${bear.tradePlan.tp2} TP1=${bear.tradePlan.tp1} Entry=${bear.tradePlan.entryMid} SL=${bear.tradePlan.stopLoss}`,
    );
  });
});
