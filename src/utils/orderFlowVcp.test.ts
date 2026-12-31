import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FootprintBar } from './orderFlowAnalytics';
import { aggregateCandlesByFactor, analyzeVcpOrderFlow } from './orderFlowVcp';

function makeBar(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
  delta: number,
): FootprintBar {
  return {
    bucketTs: 1_700_000_000 + idx * 60,
    label: `10:${String(idx).padStart(2, '0')}`,
    open,
    high,
    low,
    close,
    volume,
    buyVolume: Math.max(0, (volume + delta) / 2),
    sellVolume: Math.max(0, (volume - delta) / 2),
    delta,
    cvd: delta,
    tradeCount: 20,
    pocPrice: (high + low) / 2,
    pocVolume: volume * 0.4,
    maxCellVolume: volume * 0.3,
    buyImbalances: delta > 0 ? 1 : 0,
    sellImbalances: delta < 0 ? 1 : 0,
    levels: [],
  };
}

describe('orderFlowVcp', () => {
  it('guards gracefully when fewer than 6 footprint bars are available', () => {
    const res = analyzeVcpOrderFlow({
      bars: [
        makeBar(0, 3550, 3552, 3548, 3551, 100, 10),
        makeBar(1, 3551, 3553, 3549, 3552, 90, 5),
      ],
      tickSize: 0.25,
      pocPrice: 3551,
      vah: 3552,
      val: 3549,
      regime: 'BALANCED',
      netDelta: 15,
      buyImbalanceTotal: 1,
      sellImbalanceTotal: 0,
      bookMetrics: null,
    });

    assert.equal(res.stage, 'INSUFFICIENT_DATA');
    assert.equal(res.plan.isActivePrint, false);
    assert.equal(res.contractions.length, 0);
  });

  it('detects a tight bullish VCP coil ready to break out with strict SL < Entry < TP1 < TP2', () => {
    // T1 (wide 12 pts, high vol 400), T2 (medium 6 pts, vol 260), T3 (tight 2.5 pts, dry vol 110)
    const bars: FootprintBar[] = [
      makeBar(0, 3542, 3552, 3540, 3550, 420, 40),
      makeBar(1, 3550, 3551, 3541, 3543, 380, -30),
      makeBar(2, 3543, 3550, 3542, 3549, 390, 30),
      makeBar(3, 3546, 3551.5, 3545.5, 3550, 270, 25),
      makeBar(4, 3550, 3551, 3546, 3547, 250, -10),
      makeBar(5, 3547, 3551.5, 3546.5, 3550.5, 260, 35),
      makeBar(6, 3549, 3551.25, 3548.75, 3550.5, 115, 20),
      makeBar(7, 3550.5, 3551.5, 3549.25, 3551, 105, 15),
      makeBar(8, 3551, 3551.75, 3549.5, 3551.25, 110, 22),
    ];

    const res = analyzeVcpOrderFlow({
      bars,
      tickSize: 0.25,
      pocPrice: 3550,
      vah: 3551.75,
      val: 3546.5,
      regime: 'AGGRESSIVE_BUYING',
      netDelta: 147,
      buyImbalanceTotal: 5,
      sellImbalanceTotal: 1,
      bookMetrics: {
        bestBid: 3551.2,
        bestAsk: 3551.4,
        spread: 0.2,
        bidTotal: 140,
        askTotal: 90,
        buyPressurePct: 60.9,
        topBidWall: null,
        topAskWall: null,
      },
    });

    assert.equal(res.stage, 'BREAKOUT_READY');
    assert.equal(res.isConfirmed, false);
    assert.equal(res.direction, 'BUY');
    assert.equal(res.plan.isActivePrint, false, 'unconfirmed coil must NOT display active setup levels');
    assert.ok((res.tightnessRatio ?? 1) < 0.5, 'tightness ratio should reflect strong contraction');
    assert.ok((res.volumeDryUpPct ?? 0) >= 50, 'volume dry-up should be strongly positive');
    assert.ok(res.plan.stopLoss < res.plan.entry, 'SL must be below Entry for BUY');
    assert.ok(res.plan.entry < res.plan.exitTp1, 'TP1 must be above Entry for BUY');
    assert.ok(res.plan.exitTp1 < res.plan.exitTp2, 'TP2 must be above TP1 for BUY');
    assert.ok(res.plan.rrTp1 >= 1.5, 'TP1 R:R should be >= 1.5');
    assert.ok(res.score >= 75, 'High-confluence tight VCP should score strongly');
  });

  it('detects a bearish VCP breakdown with strict SL > Entry > TP1 > TP2', () => {
    const bars: FootprintBar[] = [
      makeBar(0, 51400, 51450, 51200, 51250, 350, -60),
      makeBar(1, 51250, 51420, 51220, 51380, 320, 20),
      makeBar(2, 51380, 51400, 51230, 51260, 310, -40),
      makeBar(3, 51260, 51340, 51240, 51250, 210, -35),
      makeBar(4, 51250, 51320, 51245, 51300, 190, 10),
      makeBar(5, 51300, 51315, 51240, 51250, 180, -30),
      makeBar(6, 51250, 51285, 51242, 51248, 120, -25),
      makeBar(7, 51248, 51280, 51240, 51244, 115, -28),
      // Breakdown bar closing clearly beneath coil low 51240
      makeBar(8, 51244, 51248, 51170, 51185, 290, -140),
    ];

    const res = analyzeVcpOrderFlow({
      bars,
      tickSize: 10,
      pocPrice: 51260,
      vah: 51340,
      val: 51230,
      regime: 'AGGRESSIVE_SELLING',
      netDelta: -328,
      buyImbalanceTotal: 1,
      sellImbalanceTotal: 6,
      bookMetrics: {
        bestBid: 51180,
        bestAsk: 51190,
        spread: 10,
        bidTotal: 80,
        askTotal: 160,
        buyPressurePct: 33.3,
        topBidWall: null,
        topAskWall: null,
      },
    });

    assert.equal(res.stage, 'BREAKDOWN_TRIGGERED');
    assert.equal(res.isConfirmed, true);
    assert.equal(res.direction, 'SELL');
    assert.equal(res.plan.isActivePrint, true);
    assert.ok(res.plan.stopLoss > res.plan.entry, 'SL must be above Entry for SELL');
    assert.ok(res.plan.entry > res.plan.exitTp1, 'TP1 must be below Entry for SELL');
    assert.ok(res.plan.exitTp1 > res.plan.exitTp2, 'TP2 must be below TP1 for SELL');
  });

  it('classifies widening volatile chop as NO_PATTERN while keeping reference levels ordered', () => {
    const bars: FootprintBar[] = [
      makeBar(0, 100, 102, 99, 101, 100, 5),
      makeBar(1, 101, 103, 99.5, 100, 110, -5),
      makeBar(2, 100, 106, 97, 105, 180, 10),
      makeBar(3, 105, 109, 95, 96, 220, -25),
      makeBar(4, 96, 112, 93, 110, 300, 35),
      makeBar(5, 110, 116, 92, 98, 340, -15),
    ];

    const res = analyzeVcpOrderFlow({
      bars,
      tickSize: 0.5,
      pocPrice: 102,
      vah: 108,
      val: 96,
      regime: 'BALANCED',
      netDelta: 5,
      buyImbalanceTotal: 1,
      sellImbalanceTotal: 1,
      bookMetrics: null,
    });

    assert.equal(res.stage, 'NO_PATTERN');
    assert.equal(res.isConfirmed, false);
    assert.ok((res.tightnessRatio ?? 0) > 1.2, 'expanding range ratio should exceed 1.2');
    assert.equal(res.plan.isActivePrint, false, 'choppy unconfirmed range must stay hidden');
    if (res.direction === 'BUY') {
      assert.ok(res.plan.stopLoss < res.plan.entry && res.plan.entry < res.plan.exitTp1 && res.plan.exitTp1 < res.plan.exitTp2);
    } else {
      assert.ok(res.plan.stopLoss > res.plan.entry && res.plan.entry > res.plan.exitTp1 && res.plan.exitTp1 > res.plan.exitTp2);
    }
  });

  it('rejects breakout fakeouts when Order Flow delta and imbalances contradict the break', () => {
    const bars: FootprintBar[] = [
      makeBar(0, 3542, 3552, 3540, 3550, 420, 40),
      makeBar(1, 3550, 3551, 3541, 3543, 380, -30),
      makeBar(2, 3543, 3550, 3542, 3549, 390, 30),
      makeBar(3, 3546, 3551.5, 3545.5, 3550, 270, 25),
      makeBar(4, 3550, 3551, 3546, 3547, 250, -10),
      makeBar(5, 3547, 3551.5, 3546.5, 3550.5, 260, 35),
      makeBar(6, 3549, 3551.25, 3548.75, 3550.5, 115, 20),
      makeBar(7, 3550.5, 3551.5, 3549.25, 3551, 105, 15),
      // Pokes above pivot 3551.5, but Order Flow is aggressively selling
      makeBar(8, 3551, 3552.5, 3550.25, 3552.25, 140, -60),
    ];

    const res = analyzeVcpOrderFlow({
      bars,
      tickSize: 0.25,
      pocPrice: 3550,
      vah: 3551.75,
      val: 3546.5,
      regime: 'AGGRESSIVE_SELLING',
      netDelta: -180,
      buyImbalanceTotal: 0,
      sellImbalanceTotal: 6,
      bookMetrics: null,
    });

    assert.equal(res.isConfirmed, false);
    assert.equal(res.plan.isActivePrint, false);
  });

  it('bootstraps VCP from real 5m context candles until 6 live footprint bars accumulate', () => {
    const candles = [
      { time: 1_700_000_000, open: 3542, high: 3552, low: 3540, close: 3550, volume: 420 },
      { time: 1_700_000_300, open: 3550, high: 3551, low: 3541, close: 3543, volume: 380 },
      { time: 1_700_000_600, open: 3543, high: 3550, low: 3542, close: 3549, volume: 360 },
      { time: 1_700_000_900, open: 3546, high: 3551.5, low: 3545.5, close: 3550, volume: 260 },
      { time: 1_700_001_200, open: 3550, high: 3551, low: 3546.5, close: 3547.5, volume: 240 },
      { time: 1_700_001_500, open: 3547.5, high: 3551.25, low: 3547, close: 3550.5, volume: 230 },
      { time: 1_700_001_800, open: 3549.5, high: 3551.25, low: 3549, close: 3550.75, volume: 120 },
      { time: 1_700_002_100, open: 3550.75, high: 3551.5, low: 3549.25, close: 3551, volume: 110 },
      { time: 1_700_002_400, open: 3551, high: 3551.75, low: 3549.5, close: 3551.25, volume: 105 },
    ];

    const bootstrapped = analyzeVcpOrderFlow({
      bars: [makeBar(0, 3551, 3551.5, 3550.5, 3551.2, 50, 12)],
      contextCandles: candles,
      tickSize: 0.25,
      pocPrice: 3551,
      vah: 3551.5,
      val: 3550.5,
      regime: 'AGGRESSIVE_BUYING',
      netDelta: 12,
      buyImbalanceTotal: 2,
      sellImbalanceTotal: 0,
      bookMetrics: null,
    });

    assert.equal(bootstrapped.sourceKind, 'candles_5m');
    assert.equal(bootstrapped.analyzedBarCount, 9);
    assert.equal(bootstrapped.isConfirmed, false);
    assert.equal(bootstrapped.plan.isActivePrint, false);
    assert.ok(bootstrapped.contractions.length >= 3);

    const liveBars = Array.from({ length: 8 }, (_, i) =>
      makeBar(i, 3550, 3552 - i * 0.1, 3549 + i * 0.1, 3551, 120 - i * 8, 10),
    );
    const liveResult = analyzeVcpOrderFlow({
      bars: liveBars,
      contextCandles: candles,
      tickSize: 0.25,
      pocPrice: 3551,
      vah: 3551.5,
      val: 3550.5,
      regime: 'AGGRESSIVE_BUYING',
      netDelta: 40,
      buyImbalanceTotal: 3,
      sellImbalanceTotal: 1,
      bookMetrics: null,
    });

    assert.equal(liveResult.sourceKind, 'footprint');
    assert.equal(liveResult.analyzedBarCount, 8);
  });

  it('aggregates consecutive 1H candles into accurate 4H OHLCV bars', () => {
    const hourly = [
      { time: 1_700_000_000, open: 3500, high: 3510, low: 3495, close: 3505, volume: 10 },
      { time: 1_700_003_600, open: 3505, high: 3520, low: 3502, close: 3518, volume: 15 },
      { time: 1_700_007_200, open: 3518, high: 3519, low: 3490, close: 3498, volume: 20 },
      { time: 1_700_010_800, open: 3498, high: 3512, low: 3497, close: 3511, volume: 25 },
      { time: 1_700_014_400, open: 3511, high: 3530, low: 3510, close: 3525, volume: 12 },
      { time: 1_700_018_000, open: 3525, high: 3528, low: 3515, close: 3516, volume: 18 },
      { time: 1_700_021_600, open: 3516, high: 3522, low: 3508, close: 3520, volume: 14 },
      { time: 1_700_025_200, open: 3520, high: 3540, low: 3519, close: 3538, volume: 16 },
    ];

    const h4 = aggregateCandlesByFactor(hourly, 4);
    assert.equal(h4.length, 2);
    assert.deepEqual(h4[0], {
      time: 1_700_000_000,
      open: 3500,
      high: 3520,
      low: 3490,
      close: 3511,
      volume: 70,
    });
    assert.deepEqual(h4[1], {
      time: 1_700_014_400,
      open: 3511,
      high: 3540,
      low: 3508,
      close: 3538,
      volume: 60,
    });
  });
});
