import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMarketDepthResponse,
  classifyDepthImbalance,
  formatDepthQty,
} from './depthAnalytics.ts';

test('classifyDepthImbalance detects buyer/seller dominance and auction books', () => {
  assert.equal(classifyDepthImbalance(70000, 30000, 5, 5).imbalanceSignal, 'Strong Buyers');
  assert.equal(classifyDepthImbalance(58000, 42000, 5, 5).imbalanceSignal, 'Buyers Edge');
  assert.equal(classifyDepthImbalance(50000, 50000, 5, 5).imbalanceSignal, 'Balanced');
  assert.equal(classifyDepthImbalance(42000, 58000, 5, 5).imbalanceSignal, 'Sellers Edge');
  assert.equal(classifyDepthImbalance(20000, 80000, 5, 5).imbalanceSignal, 'Strong Sellers');
  const thin = classifyDepthImbalance(0, 10573, 0, 1);
  assert.equal(thin.imbalanceSignal, 'Auction / Thin');
  assert.equal(thin.isPostCloseOrThin, true);
});

test('buildMarketDepthResponse sorts 5-level F&O DOM, calculates spread and pressure', () => {
  const res = buildMarketDepthResponse(
    'NIFTY',
    'NIFTY26DECFUT',
    'FNO',
    {
      tsInMillis: 1798538400,
      buyBook: {
        '1': { qty: 1105, price: 25176.6 },
        '2': { qty: 65, price: 25176.5 },
        '3': { qty: 1690, price: 25176.4 },
        '4': { qty: 1040, price: 25176.3 },
        '5': { qty: 650, price: 25176.2 },
      },
      sellBook: {
        '1': { qty: 7150, price: 25176.8 },
        '2': { qty: 65, price: 25176.9 },
        '3': { qty: 2535, price: 25177.0 },
        '4': { qty: 195, price: 25177.2 },
        '5': { qty: 65, price: 25177.3 },
      },
    },
    {
      ltp: 25176.6,
      dayChange: -192.2,
      dayChangePerc: -0.76,
      volume: 50842,
      lastTradeQty: 65,
      totalBuyQty: 44915,
      totalSellQty: 162565,
      lowPriceRange: 24419.4,
      highPriceRange: 25929.8,
    },
    1000,
  );

  assert.equal(res.bids[0].price, 25176.6);
  assert.equal(res.asks[0].price, 25176.8);
  assert.equal(res.spread, 0.2);
  assert.equal(res.top5BuyQty, 4550);
  assert.equal(res.top5SellQty, 10010);
  assert.equal(res.imbalanceSignal, 'Strong Sellers');
  assert.equal(res.isPostCloseOrThin, false);
  assert.equal(res.lowerCircuit, 24419.4);
  assert.equal(res.upperCircuit, 25929.8);
  assert.equal(formatDepthQty(162565), '1.63L');
});
