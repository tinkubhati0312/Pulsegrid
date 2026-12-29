import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateSectorStats,
  calculateBollingerBands,
  calculateEMA,
  calculateRFactor,
  calculateRSI,
  calculateVWAP,
  classifySignal,
  evaluateAlertRule,
  filterAndSortStocks,
} from './indicators';
import type { AlertRule, Candle, StockQuote } from '../types/market';

function makeStock(overrides: Partial<StockQuote> = {}): StockQuote {
  return {
    symbol: 'INFY',
    name: 'Infosys Ltd',
    market: 'NSE',
    sector: 'IT Services',
    price: 1900,
    prevClose: 1850,
    open: 1860,
    high: 1910,
    low: 1855,
    change: 50,
    changePct: 2.7,
    volume: 10_000_000,
    avgVolume: 5_000_000,
    relVolume: 2.0,
    vwap: 1880,
    vwapDiffPct: 1.06,
    ema20: 1875,
    ema50: 1860,
    rsi: 68,
    atr: 14.2,
    rFactor: 4.1,
    marketCapLabel: '8.0L Cr',
    signal: 'Volume Breakout',
    tickDir: 'up',
    tickSeq: 1,
    volatility: 0.0028,
    candles: [],
    sparkline: [1860, 1880, 1900],
    ...overrides,
  };
}

test('calculateEMA seeds with SMA and tracks upward drift', () => {
  const values = [10, 11, 12, 13, 14, 15];
  const ema = calculateEMA(values, 3);
  assert.equal(ema[0], null);
  assert.equal(ema[1], null);
  assert.equal(ema[2], 11);
  assert.ok(ema[5] !== null && ema[5] > ema[2]!);
});

test('calculateRSI returns 100 on monotonic rise and ~50 on flat series', () => {
  const rising = Array.from({ length: 20 }, (_, i) => 100 + i * 2);
  const rsiRising = calculateRSI(rising, 14);
  assert.equal(rsiRising[14], 100);

  const oscillating = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 100 : 102));
  const rsiOsc = calculateRSI(oscillating, 14);
  const last = rsiOsc[rsiOsc.length - 1];
  assert.ok(last !== null && last > 40 && last < 65);
});

test('calculateVWAP weights typical price by volume', () => {
  const candles: Candle[] = [
    { time: 1, open: 100, high: 100, low: 100, close: 100, volume: 100 },
    { time: 2, open: 200, high: 200, low: 200, close: 200, volume: 300 },
  ];
  const vwap = calculateVWAP(candles);
  assert.equal(vwap[0], 100);
  assert.equal(vwap[1], 175);
});

test('calculateBollingerBands produces ordered lower <= middle <= upper', () => {
  const closes = [100, 102, 101, 103, 105, 104, 106, 108, 107, 109];
  const bb = calculateBollingerBands(closes, 5, 2);
  assert.equal(bb[3].middle, null);
  const last = bb[bb.length - 1];
  assert.ok(last.lower !== null && last.middle !== null && last.upper !== null);
  assert.ok(last.lower < last.middle && last.middle < last.upper);
});

test('calculateRFactor rises with volume and momentum', () => {
  const quiet = calculateRFactor(0.8, 0.2, 51);
  const surging = calculateRFactor(2.8, 3.5, 74);
  assert.ok(surging > quiet);
});

test('classifySignal distinguishes breakout, breakdown, and extreme RSI', () => {
  assert.equal(
    classifySignal({ changePct: 2.4, relVolume: 2.1, rsi: 64, vwapDiffPct: 0.8 }),
    'Volume Breakout',
  );
  assert.equal(
    classifySignal({ changePct: -2.2, relVolume: 1.4, rsi: 36, vwapDiffPct: -0.9 }),
    'Support Breakdown',
  );
  assert.equal(
    classifySignal({ changePct: 1.1, relVolume: 1.2, rsi: 76, vwapDiffPct: 1.2 }),
    'RSI Overbought',
  );
});

test('evaluateAlertRule detects upward price crossover and respects cooldown', () => {
  const rule: AlertRule = {
    id: 'r1',
    symbol: 'INFY',
    market: 'NSE',
    condition: 'price_above',
    threshold: 1900,
    note: '',
    enabled: true,
    oneShot: false,
    cooldownSec: 60,
    createdAt: 0,
    lastTriggeredAt: null,
  };

  const prev = makeStock({ price: 1898 });
  const curr = makeStock({ price: 1901 });
  const hit = evaluateAlertRule(rule, curr, prev, 10_000);
  assert.ok(hit && hit.triggered);
  assert.equal(hit.observedValue, 1901);

  // Already above threshold -> should not re-trigger on next tick
  const next = makeStock({ price: 1903 });
  assert.equal(evaluateAlertRule(rule, next, curr, 80_000), null);

  // Cooldown active -> blocked
  const cooldownRule: AlertRule = { ...rule, lastTriggeredAt: 5_000 };
  assert.equal(evaluateAlertRule(cooldownRule, curr, prev, 10_000), null);
});

test('filterAndSortStocks filters by preset, search, watchlist, and sorts numerically', () => {
  const stocks = [
    makeStock({ symbol: 'INFY', changePct: 2.7, relVolume: 2.0, sector: 'IT Services' }),
    makeStock({ symbol: 'SBIN', changePct: -1.4, relVolume: 1.1, sector: 'Banking' }),
    makeStock({ symbol: 'NVDA', market: 'US', changePct: 4.1, relVolume: 2.5, sector: 'Semiconductors' }),
  ];

  const sorted = filterAndSortStocks(
    stocks,
    {
      preset: 'all',
      search: '',
      sector: 'All',
      minChangePct: '',
      minRelVolume: '',
      sortField: 'changePct',
      sortDirection: 'desc',
    },
    new Set(['SBIN']),
    false,
  );
  assert.deepEqual(
    sorted.map((s) => s.symbol),
    ['NVDA', 'INFY', 'SBIN'],
  );

  const watchOnly = filterAndSortStocks(
    stocks,
    {
      preset: 'all',
      search: '',
      sector: 'All',
      minChangePct: '',
      minRelVolume: '',
      sortField: 'symbol',
      sortDirection: 'asc',
    },
    new Set(['SBIN']),
    true,
  );
  assert.deepEqual(
    watchOnly.map((s) => s.symbol),
    ['SBIN'],
  );
});

test('aggregateSectorStats computes advances, declines, and top gainer', () => {
  const stocks = [
    makeStock({ symbol: 'TCS', sector: 'IT Services', changePct: 1.5, rFactor: 2.2 }),
    makeStock({ symbol: 'INFY', sector: 'IT Services', changePct: 3.1, rFactor: 4.0 }),
    makeStock({ symbol: 'WIPRO', sector: 'IT Services', changePct: -1.2, rFactor: 2.8 }),
  ];
  const stats = aggregateSectorStats(stocks);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].advances, 2);
  assert.equal(stats[0].declines, 1);
  assert.equal(stats[0].topGainer.symbol, 'INFY');
  assert.equal(stats[0].topLaggard.symbol, 'WIPRO');
});

test('computeIntradayPacedRelVolume paces partial morning session fairly against prior days', async () => {
  const { computeIntradayPacedRelVolume } = await import('./indicators');
  const prior = Array.from({ length: 20 }, (_, i) => ({
    time: i,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000,
  }));
  const session = [
    { time: 100, open: 100, high: 102, low: 99, close: 101, volume: 2200 },
    { time: 101, open: 101, high: 103, low: 100, close: 102, volume: 1800 },
  ];
  // 2 bars averaging 2000 vs 20 prior bars averaging 1000 => 2.0x paced R-Vol
  assert.equal(computeIntradayPacedRelVolume(session, prior, 4000, 75000), 2);
});

test('matchesPreset classifies intraday momentum, volume breakout, and R-Factor stocks', async () => {
  const { matchesPreset } = await import('./indicators');
  const leader = makeStock({ changePct: 1.4, relVolume: 1.6, rFactor: 2.6, rsi: 67, vwapDiffPct: 0.4 });
  const quiet = makeStock({ changePct: 0.1, relVolume: 0.7, rFactor: 0.9, rsi: 50, vwapDiffPct: -0.2 });

  assert.equal(matchesPreset(leader, 'momentum'), true);
  assert.equal(matchesPreset(leader, 'volume_breakout'), true);
  assert.equal(matchesPreset(leader, 'r_factor'), true);
  assert.equal(matchesPreset(leader, 'vwap_cross'), true);
  assert.equal(matchesPreset(leader, 'rsi_extreme'), true);
  assert.equal(matchesPreset(quiet, 'momentum'), false);
  assert.equal(matchesPreset(quiet, 'r_factor'), false);
});

