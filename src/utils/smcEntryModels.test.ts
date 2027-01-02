import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../types/market.ts';
import { analyzeSmartMoney } from './smcAnalytics.ts';
import {
  analyzeSmcEntryModels,
  detectAmdPo3Model,
  detectChochMssModel,
  detectCisd,
  detectCrtModel,
  detectSilverBulletModel,
  detectSmtDivergenceModel,
  detectStandaloneCisdModel,
  detectTurtleSoupModel,
  detectUnicornModel,
  getSilverBulletSession,
} from './smcEntryModels.ts';

function makeBar(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 100,
): Candle {
  return { time, open, high, low, close, volume };
}

test('CRT detects bullish and bearish sweep + close back inside HTF range with strict levels', () => {
  const base = Date.parse('2026-12-01T10:00:00Z');
  const bullCandles: Candle[] = [
    makeBar(base, 100, 104, 98, 102),
    makeBar(base + 3600e3, 102, 105, 99, 103),
    makeBar(base + 2 * 3600e3, 103, 106, 100, 104),
    makeBar(base + 3 * 3600e3, 104, 108, 101, 105),
    makeBar(base + 4 * 3600e3, 105, 110, 100, 107), // prev HTF ref [100, 110]
    makeBar(base + 5 * 3600e3, 104, 104.5, 97, 102.5), // sweep below 100, close inside
  ];
  const bull = detectCrtModel(bullCandles, '1h', 5);
  assert.equal(bull.status, 'CONFIRMED');
  assert.equal(bull.direction, 'BUY');
  assert.ok(bull.stopLoss! < bull.entryMid! && bull.entryMid! < bull.tp1! && bull.tp1! < bull.tp2!);
  assert.equal(bull.tp2, 110);

  const bearCandles: Candle[] = [
    ...bullCandles.slice(0, 5),
    makeBar(base + 5 * 3600e3, 107, 113, 106, 108), // sweep above 110, close inside
  ];
  const bear = detectCrtModel(bearCandles, '1h', 5);
  assert.equal(bear.status, 'CONFIRMED');
  assert.equal(bear.direction, 'SELL');
  assert.ok(bear.tp2! < bear.tp1! && bear.tp1! < bear.entryMid! && bear.entryMid! < bear.stopLoss!);
  assert.equal(bear.tp2, 100);
});

test('CISD detects body close breaking opening price of last opposing candle series', () => {
  const base = Date.parse('2026-12-01T10:00:00Z');
  const bars: Candle[] = [
    makeBar(base, 100, 104, 99, 103),
    makeBar(base + 60e3, 103, 103.5, 100, 101), // opposing bear start open=103
    makeBar(base + 120e3, 101, 101.5, 98, 99), // opposing bear end
    makeBar(base + 180e3, 99, 105, 98.5, 104), // closes > 103 -> CISD confirmed!
  ];
  const res = detectCisd(bars, 3, 'BUY');
  assert.equal(res.confirmed, true);
  assert.equal(res.level, 103);

  const weakBars: Candle[] = [
    ...bars.slice(0, 3),
    makeBar(base + 180e3, 99, 103.5, 98.5, 102), // closes < 103 -> not confirmed
  ];
  assert.equal(detectCisd(weakBars, 3, 'BUY').confirmed, false);
});

test('AMD / PO3 detects tight accumulation -> Judas swing low -> bullish distribution displacement', () => {
  const base = Date.parse('2026-12-01T10:00:00Z');
  const bars: Candle[] = [
    makeBar(base, 100, 103, 97, 101),
    makeBar(base + 60e3, 101, 104, 98, 102),
    makeBar(base + 120e3, 102, 105, 99, 101),
    makeBar(base + 180e3, 101, 104, 98, 102),
    makeBar(base + 240e3, 101, 102, 100, 101.5),
    makeBar(base + 300e3, 101.5, 102, 100, 100.5),
    makeBar(base + 360e3, 100.5, 101.9, 100.1, 101.4),
    makeBar(base + 420e3, 101.4, 102, 100.2, 101.1),
    makeBar(base + 480e3, 101.1, 101.8, 100, 100.6),
    makeBar(base + 540e3, 100.5, 100.8, 97.5, 98.2),
    makeBar(base + 600e3, 98.3, 102.2, 98.1, 101.8),
    makeBar(base + 660e3, 101.8, 103.5, 101.4, 103.0),
  ];
  const model = detectAmdPo3Model(bars, 2.5);
  assert.equal(model.status, 'CONFIRMED');
  assert.equal(model.direction, 'BUY');
  assert.ok(model.stopLoss! < model.entryMid! && model.entryMid! < model.tp1! && model.tp1! < model.tp2!);
});

test('getSilverBulletSession identifies London, NY AM, NY PM 1-hour windows DST-safely', () => {
  const nyAmEst = Date.parse('2026-12-01T15:25:00Z');
  assert.equal(getSilverBulletSession(nyAmEst).windowName, 'NY AM Silver Bullet');

  const londonEst = Date.parse('2026-12-01T08:10:00Z');
  assert.equal(getSilverBulletSession(londonEst).windowName, 'London Silver Bullet');

  const nyPmEst = Date.parse('2026-12-01T19:45:00Z');
  assert.equal(getSilverBulletSession(nyPmEst).windowName, 'NY PM Silver Bullet');

  const offWin = Date.parse('2026-12-01T17:30:00Z');
  const s4 = getSilverBulletSession(offWin);
  assert.equal(s4.active, false);
  assert.ok(s4.nextWindowLabel.includes('NY PM Silver Bullet'));
});

test('Unicorn, CHoCH/MSS, Standalone CISD, SMT Divergence, and full SMC Brain work cleanly', () => {
  const base = Date.parse('2026-12-01T14:15:00Z');
  const candles: Candle[] = [
    makeBar(base, 3500, 3506, 3498, 3504),
    makeBar(base + 300e3, 3504, 3508, 3501, 3503),
    makeBar(base + 600e3, 3503, 3505, 3495, 3497),
    makeBar(base + 900e3, 3497, 3502, 3496, 3501),
    makeBar(base + 1200e3, 3501, 3509, 3500, 3507),
    makeBar(base + 1500e3, 3507, 3512, 3504, 3510),
    makeBar(base + 1800e3, 3510, 3511, 3503, 3504),
    makeBar(base + 2100e3, 3504, 3505, 3496, 3498),
    makeBar(base + 2400e3, 3498, 3500, 3495.1, 3499),
    makeBar(base + 2700e3, 3499, 3503, 3498, 3502),
    makeBar(base + 3000e3, 3502, 3506, 3501, 3505),
    makeBar(base + 3300e3, 3505, 3506, 3499, 3501), // opposing bear candle open=3505
    makeBar(base + 3600e3, 3501, 3506.5, 3491, 3506), // sweep low 3491 + displacement close > 3505 (CISD!)
    makeBar(base + 3900e3, 3506, 3514, 3505, 3513), // strong bullish displacement
    makeBar(base + 4200e3, 3513, 3516, 3509, 3515),
  ];

  const baseReport = analyzeSmartMoney(candles, { symbol: 'XAUUSD', timeframe: '5m' });
  const synthReport = {
    ...baseReport,
    currentPrice: 3515,
    sweeps: [
      {
        id: 'sw-1',
        side: 'SSL' as const,
        level: 3495,
        wickExtreme: 3491,
        closePrice: 3506,
        index: 12,
        time: candles[12].time,
        explanation: 'Sweep test',
      },
    ],
    structureBreaks: [
      {
        id: 'sb-1',
        type: 'CHOCH' as const,
        direction: 'BULLISH' as const,
        price: 3506,
        fromIndex: 10,
        breakIndex: 13,
        time: candles[13].time,
        description: 'Bullish CHoCH',
      },
    ],
    breakerBlocks: [
      {
        id: 'bb-1',
        kind: 'BULLISH_BREAKER' as const,
        index: 11,
        flipIndex: 13,
        time: candles[11].time,
        flipTime: candles[13].time,
        low: 3500,
        high: 3505,
        mid: 3502.5,
        sweptLevel: 3495,
        status: 'ACTIVE' as const,
        reason: 'Breaker test',
      },
    ],
    fvgs: [
      {
        id: 'fvg-1',
        kind: 'BULLISH_FVG' as const,
        index: 14,
        time: candles[14].time,
        low: 3503,
        high: 3508,
        mid: 3505.5,
        size: 5,
        status: 'OPEN' as const,
      },
    ],
  };

  const ts = detectTurtleSoupModel(candles, synthReport, 6);
  assert.equal(ts.status, 'CONFIRMED');
  assert.equal(ts.direction, 'BUY');

  const cisdStandalone = detectStandaloneCisdModel(candles, synthReport, 6);
  assert.equal(cisdStandalone.status, 'CONFIRMED');
  assert.equal(cisdStandalone.direction, 'BUY');
  assert.equal(cisdStandalone.cisdLevel, 3505);

  const mss = detectChochMssModel(candles, synthReport, 6);
  assert.equal(mss.status, 'CONFIRMED');
  assert.equal(mss.direction, 'BUY');

  const unicorn = detectUnicornModel(candles, synthReport, 6);
  assert.equal(unicorn.status, 'CONFIRMED');
  assert.equal(unicorn.direction, 'BUY');
  assert.equal(unicorn.entryLow, 3503);
  assert.equal(unicorn.entryHigh, 3505);

  const sb = detectSilverBulletModel(candles, synthReport, 6, base + 4200e3);
  assert.equal(sb.session.active, true);
  assert.equal(sb.model.status, 'CONFIRMED');

  const smtBull = detectSmtDivergenceModel(synthReport, 6, {
    pairLabel: 'DXY',
    relation: 'inverse',
    primaryChangePct: 0.35,
    correlatedChangePct: 0.28,
  });
  assert.equal(smtBull.status, 'CONFIRMED');
  assert.equal(smtBull.direction, 'BUY');

  const smtNone = detectSmtDivergenceModel(synthReport, 6, null);
  assert.equal(smtNone.status, 'WAITING');

  const full = analyzeSmcEntryModels(candles, synthReport, '5m', base + 4200e3, {
    correlation: {
      pairLabel: 'DXY',
      relation: 'inverse',
      primaryChangePct: 0.35,
      correlatedChangePct: 0.28,
    },
    domBuyPct: 68,
  });
  assert.equal(full.models.length, 10);
  assert.equal(full.pdArrays.length, 7);
  assert.equal(full.brain.direction, 'BUY');
  assert.ok(full.brain.score >= 70);
  assert.ok(full.brain.alignedLayers >= 3);
  assert.ok(full.confirmedModels.some((m) => m.key === 'UNICORN'));
  assert.ok(full.confirmedModels.some((m) => m.key === 'HTF_LTF_REFINE'));
});
