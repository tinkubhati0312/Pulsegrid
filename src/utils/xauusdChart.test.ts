import assert from 'node:assert/strict';
import test from 'node:test';
import { buildXauUsdStockQuote, normalizeOkxXauCandles } from './xauusdChart.ts';
import type { XauUsdSpotQuote } from '../types/market.ts';

test('normalizeOkxXauCandles parses newest-first OKX rows into sorted chronological OHLCV candles', () => {
  const rows: string[][] = [
    ['1735470300000', '3052.1', '3055.0', '3050.5', '3054.2', '12000', '42.4', '129000', '0'],
    ['1735470000000', '3048.0', '3053.0', '3047.5', '3052.1', '9000', '31.2', '95000', '1'],
    ['bad', '0', '0', '0', '0'],
  ];

  const candles = normalizeOkxXauCandles(rows, 100);
  assert.equal(candles.length, 2);
  assert.equal(candles[0].time, 1735470000);
  assert.equal(candles[0].open, 3048);
  assert.equal(candles[0].close, 3052.1);
  assert.equal(candles[0].volume, 31);
  assert.equal(candles[1].time, 1735470300);
  assert.equal(candles[1].high, 3055);
  assert.equal(candles[1].volume, 42);
});

test('buildXauUsdStockQuote computes valid OHLC, VWAP, EMA, RSI, ATR and spread label', () => {
  const spot: XauUsdSpotQuote = {
    symbol: 'XAUUSD',
    source: 'swissquote',
    price: 3060.5,
    bid: 3060.3,
    ask: 3060.7,
    spread: 0.4,
    spreadBps: 1.31,
    prevClose: 3040.0,
    open24h: 3042.0,
    dayHigh: 3065.0,
    dayLow: 3038.0,
    change: 20.5,
    changePct: 0.67,
    volume24hOz: 18500,
    updatedAt: Date.now(),
    profiles: [],
  };

  const candles = Array.from({ length: 30 }, (_, i) => ({
    time: 1735460000 + i * 300,
    open: 3040 + i * 0.6,
    high: 3042 + i * 0.65,
    low: 3039 + i * 0.55,
    close: 3040.5 + i * 0.65,
    volume: 120 + i * 4,
  }));

  const q = buildXauUsdStockQuote(spot, candles, 3059.0);
  assert.equal(q.symbol, 'XAUUSD');
  assert.equal(q.market, 'US');
  assert.equal(q.price, 3060.5);
  assert.equal(q.tickDir, 'up');
  assert.equal(q.candles.length, 30);
  assert.ok(q.vwap > 3000);
  assert.ok(q.ema20 > 3000);
  assert.ok(q.atr > 0);
  assert.ok(q.name.includes('Spread $0.40'));
});
