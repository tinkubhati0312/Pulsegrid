import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/market';
import { analyzeMonkLockedFib, inferTimeframeSec } from './monkLockedFib';

function makeSeries(prices: Array<[number, number, number, number]>, startSec = 1767225600, stepSec = 900): Candle[] {
  return prices.map(([open, high, low, close], i) => ({
    time: startSec + i * stepSec,
    open,
    high,
    low,
    close,
    volume: 100 + i,
  }));
}

function makeWaveCandles(count = 140, startSec = 1767225600, stepSec = 900): Candle[] {
  const out: Candle[] = [];
  let prev = 100;
  for (let i = 0; i < count; i++) {
    // Multi-frequency wave that reliably produces ST, IT, and LT highs/lows
    const wave =
      Math.sin(i * 0.65) * 3.5 +
      Math.sin(i * 0.19) * 8.0 +
      Math.sin(i * 0.06) * 14.0 +
      i * 0.08;
    const close = 100 + wave;
    const open = prev;
    const wickPad = 0.8 + (i % 3) * 0.25;
    const high = Math.max(open, close) + wickPad;
    const low = Math.min(open, close) - wickPad;
    out.push({ time: startSec + i * stepSec, open, high, low, close, volume: 100 + i * 2 });
    prev = close;
  }
  return out;
}

describe('Monk ICT Masterpiece | Locked Fib', () => {
  it('handles insufficient candles safely', () => {
    const tiny = makeSeries([
      [100, 102, 99, 101],
      [101, 103, 100, 102],
    ]);
    const report = analyzeMonkLockedFib(tiny);
    assert.equal(report.lockedFib.ready, false);
    assert.equal(report.swings.length, 0);
    assert.equal(report.currentPrice, 102);
  });

  it('infers timeframe seconds from candle timestamps', () => {
    const candles = makeWaveCandles(20, 1767225600, 900);
    assert.equal(inferTimeframeSec(candles), 900);
  });

  it('promotes ST -> IT -> LT swings and locks Fibonacci levels with exact math', () => {
    const candles = makeWaveCandles(160);
    const report = analyzeMonkLockedFib(candles, {
      fibMode: 'SMART_EXTREME',
      invertFib: false,
      negExt: -1.616,
      guardMS: true,
    });

    assert.ok(report.swings.length > 10, 'should detect swing pivots');
    assert.ok(report.swings.some((s) => s.tier === 'IT'), 'should promote IT swings');
    assert.equal(report.lockedFib.ready, true, 'should lock a Fibonacci range');
    assert.equal(report.lockedFib.levels.length, 9, 'should emit all 9 Fib levels');
    assert.ok((report.lockedFib.lockH ?? 0) > (report.lockedFib.lockL ?? 0));

    const l0 = report.lockedFib.levels.find((l) => l.key === '0')!;
    const l05 = report.lockedFib.levels.find((l) => l.key === '0.5')!;
    const l1 = report.lockedFib.levels.find((l) => l.key === '1')!;
    const lNeg = report.lockedFib.levels.find((l) => l.key === 'negExt')!;
    const l1618 = report.lockedFib.levels.find((l) => l.key === '1.618')!;

    assert.ok(Math.abs(l05.price - (l0.price + l1.price) / 2) < 1e-6, '0.500 must be exact midpoint');
    assert.ok(Math.abs(lNeg.price - (l0.price + (l1.price - l0.price) * -1.616)) < 1e-6);
    assert.ok(Math.abs(l1618.price - (l0.price + (l1.price - l0.price) * 1.618)) < 1e-6);
  });

  it('respects invertFib and negExt = -1.618 options', () => {
    const candles = makeWaveCandles(160);
    const normal = analyzeMonkLockedFib(candles, { invertFib: false, negExt: -1.616 });
    const inv = analyzeMonkLockedFib(candles, { invertFib: true, negExt: -1.618 });

    assert.equal(normal.lockedFib.ready, true);
    assert.equal(inv.lockedFib.ready, true);
    const n0 = normal.lockedFib.levels.find((l) => l.key === '0')!;
    const n1 = normal.lockedFib.levels.find((l) => l.key === '1')!;
    const i0 = inv.lockedFib.levels.find((l) => l.key === '0')!;
    const i1 = inv.lockedFib.levels.find((l) => l.key === '1')!;
    const iNeg = inv.lockedFib.levels.find((l) => l.key === 'negExt')!;

    assert.ok(Math.abs(n0.price - i1.price) < 1e-6, 'invertFib swaps 0 and 1 anchors');
    assert.ok(Math.abs(n1.price - i0.price) < 1e-6);
    assert.equal(iNeg.label, '-1.618');
  });

  it('filters swings and events to start at anchorTime when Anchor Mode is enabled', () => {
    const candles = makeWaveCandles(140);
    const anchorIdx = 60;
    const anchorTime = candles[anchorIdx].time;
    const report = analyzeMonkLockedFib(candles, {
      useAnchor: true,
      anchorTime,
    });

    assert.equal(report.anchorEnabled, true);
    assert.equal(report.anchorIndex, anchorIdx);
    for (const s of report.swings) {
      assert.ok(s.index >= anchorIdx, `swing at ${s.index} must be >= anchorIndex ${anchorIdx}`);
    }
    for (const ev of report.structureEvents) {
      assert.ok(ev.index >= anchorIdx, `event at ${ev.index} must be >= anchorIndex ${anchorIdx}`);
    }
    assert.ok(report.atr10 > 0, 'ATR warms up from earlier bars');
  });

  it('detects bullish FVG and flips it to Bearish IFVG when closed below', () => {
    const base: Array<[number, number, number, number]> = [
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      // c[10]: candle 1 of FVG (high=101)
      [100, 101, 99, 100.5],
      // c[11]: strong bullish displacement candle (body=7, tiny wicks)
      [101, 108.2, 100.8, 108],
      // c[12]: candle 3 of FVG (low=104 > 101 -> Bullish FVG 101..104)
      [108, 109, 104, 107],
      // c[13]: close cleanly below 101 -> flips to Bearish IFVG
      [107, 107.2, 99.5, 100],
      [100, 101, 99, 100.5],
    ];
    const candles = makeSeries(base);
    const flipped = analyzeMonkLockedFib(candles, { fvgFlip: true });
    assert.ok(flipped.fvgs.some((g) => g.isInverted && g.tag === '-IFVG'), 'should flip +FVG into -IFVG');

    const noFlip = analyzeMonkLockedFib(candles, { fvgFlip: false });
    assert.ok(noFlip.fvgs.every((g) => !g.isInverted), 'fvgFlip=false must not invert gaps');
  });

  it('detects Volume Imbalance (VI) between non-overlapping bodies with overlapping wicks', () => {
    const base: Array<[number, number, number, number]> = [
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      [100, 101, 99, 100],
      // c[5]: close=101, high=102.5
      [99.5, 102.5, 99.2, 101],
      // c[6]: open=103 > 101, low=102 < 102.5 (wicks overlap), prev high 102.5 < mn 103
      [103, 105, 102, 104.5],
    ];
    const candles = makeSeries(base);
    const report = analyzeMonkLockedFib(candles);
    assert.ok(report.volumeImbalances.some((v) => v.side === 'BULL'), 'should detect bullish VI');
  });

  it('detects New York Killzones and NY Midnight Open on intraday bars', () => {
    // 2026-01-05 00:00 UTC-4 is 04:00 UTC (unix 1767585600)
    const startUtcSec = Math.floor(Date.UTC(2026, 0, 5, 4, 0, 0) / 1000);
    const candles = makeWaveCandles(48, startUtcSec, 1800); // 30m bars spanning 24h from 00:00 UTC-4
    const report = analyzeMonkLockedFib(candles, {
      sessionClock: 'UTC-4',
      timeframeSec: 1800,
    });

    assert.ok(report.midnightOpen !== null, 'should detect NY Midnight Open');
    assert.equal(report.midnightOpen?.price, candles[0].open);
    assert.ok(report.killzones.some((k) => k.session === 'LONDON_OPEN'), 'should detect London Open');
    assert.ok(report.killzones.some((k) => k.session === 'NY_OPEN'), 'should detect NY Open');
    assert.ok(report.killzones.some((k) => k.session === 'LONDON_CLOSE'), 'should detect London Close');
    assert.ok(report.killzones.some((k) => k.session === 'ASIA'), 'should detect Asian session');
  });
});
