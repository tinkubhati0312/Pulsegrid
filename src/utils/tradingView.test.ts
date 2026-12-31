import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mapAppSymbolToTradingView,
  mapTimeframeToTradingViewInterval,
  normalizeTradingViewSearchRow,
  sanitizeTradingViewSymbolInput,
} from './tradingView';

test('mapAppSymbolToTradingView resolves XAUUSD, Crypto, NSE, NYSE, and explicit TradingView symbols', () => {
  assert.equal(mapAppSymbolToTradingView('XAUUSD'), 'OANDA:XAUUSD');
  assert.equal(mapAppSymbolToTradingView('GC=F'), 'COMEX:GC1!');
  assert.equal(mapAppSymbolToTradingView('BTC-SPOT'), 'OKX:BTCUSDT');
  assert.equal(mapAppSymbolToTradingView('BTC-FUT'), 'OKX:BTCUSDT.P');
  assert.equal(mapAppSymbolToTradingView('ETH-SPOT'), 'OKX:ETHUSDT');
  assert.equal(mapAppSymbolToTradingView('ETH-FUT'), 'OKX:ETHUSDT.P');
  assert.equal(mapAppSymbolToTradingView('RELIANCE', 'NSE'), 'NSE:RELIANCE');
  assert.equal(mapAppSymbolToTradingView('M&M', 'NSE'), 'NSE:M_M');
  assert.equal(mapAppSymbolToTradingView('NVDA', 'US'), 'NASDAQ:NVDA');
  assert.equal(mapAppSymbolToTradingView('JPM', 'US'), 'NYSE:JPM');
  assert.equal(mapAppSymbolToTradingView('FX:EURUSD'), 'FX:EURUSD');
  assert.equal(mapAppSymbolToTradingView('BINANCE:SOLUSDT'), 'BINANCE:SOLUSDT');
});

test('mapTimeframeToTradingViewInterval maps all timeframes cleanly', () => {
  assert.equal(mapTimeframeToTradingViewInterval('1m'), '1');
  assert.equal(mapTimeframeToTradingViewInterval('5m'), '5');
  assert.equal(mapTimeframeToTradingViewInterval('15m'), '15');
  assert.equal(mapTimeframeToTradingViewInterval('1H'), '60');
  assert.equal(mapTimeframeToTradingViewInterval('1D'), 'D');
  assert.equal(sanitizeTradingViewSymbolInput('  nasdaq: aapl '), 'NASDAQ:AAPL');
});

test('normalizeTradingViewSearchRow strips HTML highlights and formats exchange prefix', () => {
  const row = normalizeTradingViewSearchRow({
    symbol: '<em>BTC</em>USDT.P',
    description: '<b>Bitcoin</b> / TetherUS Perpetual',
    prefix: 'Binance',
    exchange: 'Binance Futures',
    type: 'swap',
    currency_code: 'usdt',
  });
  assert.deepEqual(row, {
    tvSymbol: 'BINANCE:BTCUSDT.P',
    symbol: 'BTCUSDT.P',
    description: 'Bitcoin / TetherUS Perpetual',
    exchange: 'BINANCE',
    type: 'swap',
    currency: 'USDT',
  });
  assert.equal(normalizeTradingViewSearchRow({ description: 'Missing symbol' }), null);
});
