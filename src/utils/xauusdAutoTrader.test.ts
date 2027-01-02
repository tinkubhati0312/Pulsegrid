import assert from 'node:assert/strict';
import test from 'node:test';
import type { GoldNewsResponse, GoldOrderBook, XauUsdResponse } from '../types/market.ts';
import {
  DEFAULT_XAU_AUTO_RULES,
  computeDomWallStats,
  computeXauUsdDailyStats,
  createXauUsdPositionFromPlan,
  evaluateXauUsdAutoPilot,
  exportXauUsdTradesCsv,
  isXauUsdPosition,
  processXauUsdPaperTick,
} from './xauusdAutoTrader.ts';

function makeOrderBook(buyBias: 'bull' | 'bear' | 'balanced' = 'bull'): GoldOrderBook {
  const bidMult = buyBias === 'bull' ? 2.2 : buyBias === 'bear' ? 0.5 : 1.0;
  const askMult = buyBias === 'bear' ? 2.2 : buyBias === 'bull' ? 0.5 : 1.0;
  const bids = [
    { level: 1, price: 3557.5, qty: 20 * bidMult, totalQty: 20 * bidMult, orderCount: 14 },
    { level: 2, price: 3557.4, qty: 45 * bidMult, totalQty: 65 * bidMult, orderCount: 22 },
    { level: 3, price: 3557.3, qty: 15 * bidMult, totalQty: 80 * bidMult, orderCount: 8 },
  ];
  const asks = [
    { level: 1, price: 3557.8, qty: 18 * askMult, totalQty: 18 * askMult, orderCount: 11 },
    { level: 2, price: 3557.9, qty: 30 * askMult, totalQty: 48 * askMult, orderCount: 19 },
    { level: 3, price: 3558.0, qty: 12 * askMult, totalQty: 60 * askMult, orderCount: 6 },
  ];
  const totalBidQty = bids[bids.length - 1].totalQty;
  const totalAskQty = asks[asks.length - 1].totalQty;
  const buyPressurePct = Math.round((totalBidQty / (totalBidQty + totalAskQty)) * 10000) / 100;
  return {
    venue: 'okx_xau',
    venueName: 'OKX XAU Perp',
    pairLabel: 'XAU/USDT (0.001 oz/ct)',
    fetchedAt: 1_700_000_000_000,
    midPrice: 3557.65,
    spread: 0.3,
    spreadPct: 0.0084,
    top5BidQty: totalBidQty,
    top5AskQty: totalAskQty,
    totalBidQty,
    totalAskQty,
    depthLevels: 10,
    buyPressurePct,
    imbalanceLabel: buyPressurePct >= 65 ? 'Strong Buyers' : buyPressurePct <= 35 ? 'Strong Sellers' : 'Balanced',
    bids,
    asks,
  };
}

function makeXauData(overrides?: {
  price?: number;
  dayHigh?: number;
  dayLow?: number;
  score?: number;
  dxyChg?: number;
  tnxChg?: number;
  dom?: 'bull' | 'bear' | 'balanced';
  candles?: number[];
}): XauUsdResponse {
  const price = overrides?.price ?? 3557.65;
  const score = overrides?.score ?? -24;
  const dxyChg = overrides?.dxyChg ?? 0.28;
  const tnxChg = overrides?.tnxChg ?? 0.42;
  const candles = overrides?.candles ?? [
    3602, 3598, 3592, 3588, 3580, 3574, 3569, 3565, 3563, 3561, 3559, 3558.5, 3557.65,
  ];
  return {
    source: 'swissquote+okx_dom',
    fetchedAt: 1_700_000_000_000,
    spot: {
      symbol: 'XAUUSD',
      source: 'swissquote',
      price,
      bid: price - 0.15,
      ask: price + 0.15,
      spread: 0.3,
      spreadBps: 0.84,
      prevClose: 3590,
      open24h: 3592,
      dayHigh: overrides?.dayHigh ?? 3604,
      dayLow: overrides?.dayLow ?? 3556.5,
      change: price - 3590,
      changePct: -0.9,
      volume24hOz: 64200,
      updatedAt: 1_700_000_000_000,
      profiles: [
        { profile: 'elite', bid: price - 0.15, ask: price + 0.15, spread: 0.3, spreadBps: 0.84 },
      ],
    },
    futuresPrice: price + 12.5,
    basisVsFutures: 12.5,
    candles: candles.map((p, i) => ({ time: 1_700_000_000 + i * 300, price: p })),
    orderBook: makeOrderBook(overrides?.dom ?? 'bear'),
    relatedAssets: [
      {
        symbol: 'DX-Y.NYB',
        label: 'US Dollar Index',
        shortLabel: 'DXY',
        price: 106.7,
        prevClose: 106.4,
        change: dxyChg,
        changePct: dxyChg,
        dayHigh: 106.8,
        dayLow: 106.3,
        unit: '',
        relation: 'inverse',
        goldImpact: dxyChg > 0 ? 'bearish' : 'bullish',
        sparkline: [],
      },
      {
        symbol: '^TNX',
        label: 'US 10Y Treasury Yield',
        shortLabel: 'US10Y',
        price: 4.6,
        prevClose: 4.58,
        change: tnxChg,
        changePct: tnxChg,
        dayHigh: 4.62,
        dayLow: 4.55,
        unit: '%',
        relation: 'inverse',
        goldImpact: tnxChg > 0 ? 'bearish' : 'bullish',
        sparkline: [],
      },
    ],
    sentiment: {
      score,
      label: score >= 15 ? 'bullish' : score <= -15 ? 'bearish' : 'neutral',
      summary: 'test',
      goldSilverRatio: 84.5,
      estimatedMcxPer10g: 112000,
      futuresBasis: 12.5,
      factors: [],
    },
    partial: false,
  };
}

const EMPTY_NEWS: GoldNewsResponse = {
  fetchedAt: 1_700_000_000_000,
  calendar: [],
  news: [],
  newsSentimentScore: 0,
};

test('computeDomWallStats computes microprice, walls, notional liquidity, and imbalance', () => {
  const stats = computeDomWallStats(makeOrderBook('bull'));
  assert.ok(stats.buyPressurePct > 75);
  assert.equal(stats.domSignal, 'Strong Buy');
  assert.equal(stats.hasOrderCounts, true);
  assert.equal(stats.totalOrders, 80);
  assert.equal(stats.strongestBidWall?.price, 3557.4);
  assert.equal(stats.strongestAskWall?.price, 3557.9);
  assert.ok(stats.microPrice > 3557.65); // skewed toward heavier bid book
  assert.ok(stats.bidNotionalUsd > stats.askNotionalUsd);
  assert.ok(stats.bidAskRatio > 2);
});

test('evaluateXauUsdAutoPilot emits only Intraday & Swing Pullback/Breakout plans (no DOM_SCALP)', () => {
  const data = makeXauData({
    price: 3556.0,
    dayLow: 3556.0,
    score: -30,
    dom: 'bear',
    candles: [3602, 3594, 3585, 3578, 3570, 3564, 3559, 3556.0],
  });
  const evalRes = evaluateXauUsdAutoPilot(data, EMPTY_NEWS, DEFAULT_XAU_AUTO_RULES, 1_700_000_000_000);
  assert.equal(evalRes.bias, 'bearish');
  assert.equal(evalRes.plans.length, 2);
  assert.equal(evalRes.plans.some((p) => p.kind === 'DOM_SCALP'), false);

  const breakout = evalRes.plans.find((p) => p.kind === 'BREAKOUT')!;
  assert.equal(breakout.side, 'SELL');
  assert.equal(breakout.triggered, true);
  assert.equal(breakout.qualified, true);
  assert.equal(evalRes.preferredPlan?.kind, 'BREAKOUT');

  // Legacy saved 'dom_scalp' mode safely routes to Intraday/Swing Auto
  const legacyRes = evaluateXauUsdAutoPilot(
    data,
    EMPTY_NEWS,
    { ...DEFAULT_XAU_AUTO_RULES, strategyMode: 'dom_scalp' },
    1_700_000_000_000,
  );
  assert.equal(legacyRes.preferredPlan?.kind, 'BREAKOUT');
});

test('evaluateXauUsdAutoPilot flags DOM divergence and blocks entries during high-impact blackout', () => {
  const data = makeXauData({ score: -25, dom: 'bull' });
  const nowMs = Date.parse('2026-12-30T13:50:00-05:00');
  const news: GoldNewsResponse = {
    fetchedAt: nowMs,
    news: [],
    newsSentimentScore: 0,
    calendar: [
      {
        id: 'cpi',
        title: 'CPI m/m',
        country: 'USD',
        date: '2026-12-30T14:00:00-05:00',
        timestamp: Date.parse('2026-12-30T14:00:00-05:00'),
        impact: 'High',
        forecast: '0.2%',
        previous: '0.3%',
        category: 'CPI',
        goldSensitivity: 'Hot CPI hurts gold',
      },
    ],
  };
  const evalRes = evaluateXauUsdAutoPilot(data, news, DEFAULT_XAU_AUTO_RULES, nowMs);
  assert.ok(evalRes.domDivergence?.includes('bid support'));
  assert.equal(evalRes.macroBlackout.active, true);
  assert.equal(evalRes.plans.every((p) => p.qualified === false), true);
});

test('processXauUsdPaperTick handles T1 partial + BE trail, T2, SL, DOM flip, and CSV export', () => {
  const data = makeXauData({ price: 3556.0, dayLow: 3556.0, score: -30, dom: 'bear' });
  const evalRes = evaluateXauUsdAutoPilot(
    data,
    EMPTY_NEWS,
    { ...DEFAULT_XAU_AUTO_RULES, capital: 50_000, riskPerTradePct: 1.0, lotCode: '0.10' },
    1_700_000_000_000,
  );
  const brPlan = evalRes.plans.find((p) => p.kind === 'BREAKOUT')!;
  const pos = createXauUsdPositionFromPlan(brPlan, 'bearish', 1_700_000_000_000);
  assert.equal(isXauUsdPosition(pos), true);
  const multi = { ...pos, lots: 2, quantity: 20, initialQuantity: 20 };

  const t1Res = processXauUsdPaperTick(
    [multi],
    multi.target1 - 0.5,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(t1Res.openPositions[0].t1Hit, true);
  assert.equal(t1Res.openPositions[0].stopLoss, multi.entryPrice);
  assert.equal(t1Res.openPositions[0].lots, 1);
  assert.equal(t1Res.closedTrades[0].exitReason, 'T1_HIT');

  const t2Res = processXauUsdPaperTick(
    t1Res.openPositions,
    multi.target2 - 0.5,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_120_000,
  );
  assert.equal(t2Res.openPositions.length, 0);
  assert.equal(t2Res.closedTrades[0].exitReason, 'T2_HIT');

  const slRes = processXauUsdPaperTick(
    [multi],
    multi.stopLoss + 1,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(slRes.closedTrades[0].exitReason, 'SL_HIT');

  const domFlipRes = processXauUsdPaperTick(
    [multi],
    multi.entryPrice - 1,
    () => false,
    (side) => side === 'SELL',
    { ...DEFAULT_XAU_AUTO_RULES, exitOnDomFlip: true },
    1_700_000_060_000,
  );
  assert.equal(domFlipRes.openPositions.length, 0);
  assert.equal(domFlipRes.closedTrades[0].exitReason, 'BIAS_REVERSAL');

  const stats = computeXauUsdDailyStats(t1Res.openPositions, t1Res.closedTrades);
  assert.equal(stats.openCount, 1);

  const csv = exportXauUsdTradesCsv([
    ...t1Res.closedTrades.map((t) => ({ ...t, note: 'T1 partial, BE trail' })),
    {
      ...t1Res.closedTrades[0],
      id: 'gold-fut',
      symbol: 'GC=F',
      sector: 'Gold Futures',
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('Closed At,Opened At,Volume,Side'));
  assert.ok(lines[1].includes('"T1 partial, BE trail"'));
});

test('processXauUsdPaperTick cuts exact 50% quantity on 1-unit 0.10L & 0.01L TP1 and splits T1+T2 spikes', () => {
  const data = makeXauData({ price: 3556.0, dayLow: 3556.0, score: -30, dom: 'bear' });
  const evalRes = evaluateXauUsdAutoPilot(
    data,
    EMPTY_NEWS,
    { ...DEFAULT_XAU_AUTO_RULES, capital: 50_000, riskPerTradePct: 1.0, lotCode: '0.10' },
    1_700_000_000_000,
  );
  const brPlan = evalRes.plans.find((p) => p.kind === 'BREAKOUT')!;

  // 1) Single-unit 0.10L (10 oz, lots = 1): TP1 must cut 5 oz, keep 5 oz open with SL @ BE, halve margin
  const single10oz = {
    ...createXauUsdPositionFromPlan(brPlan, 'bearish', 1_700_000_000_000),
    lots: 1,
    quantity: 10,
    initialQuantity: 10,
    marginRequired: 500,
  };
  const t1Res = processXauUsdPaperTick(
    [single10oz],
    single10oz.target1 - 0.5,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(t1Res.closedTrades.length, 1);
  assert.equal(t1Res.closedTrades[0].exitReason, 'T1_HIT');
  assert.equal(t1Res.closedTrades[0].quantity, 5);
  assert.equal(t1Res.closedTrades[0].contractLabel, 'XAUUSD 0.05 Lot (5 oz)');

  assert.equal(t1Res.openPositions.length, 1);
  assert.equal(t1Res.openPositions[0].t1Hit, true);
  assert.equal(t1Res.openPositions[0].quantity, 5);
  assert.equal(t1Res.openPositions[0].stopLoss, single10oz.entryPrice);
  assert.equal(t1Res.openPositions[0].marginRequired, 250);
  assert.equal(t1Res.openPositions[0].contractLabel, 'XAUUSD 0.05 Lot (5 oz)');
  assert.equal(t1Res.openPositions[0].realizedPnL, t1Res.closedTrades[0].pnl);

  // If price reverses to trailed BE SL, remaining 5 oz closes at $0 -> total realized P&L = T1 booked P&L (> 0)
  const beRes = processXauUsdPaperTick(
    t1Res.openPositions,
    single10oz.entryPrice + 0.5,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_120_000,
  );
  assert.equal(beRes.openPositions.length, 0);
  assert.equal(beRes.closedTrades[0].exitReason, 'SL_HIT');
  assert.equal(beRes.closedTrades[0].quantity, 5);
  assert.equal(beRes.closedTrades[0].pnl, 0);
  const totalBeStats = computeXauUsdDailyStats(
    [],
    [t1Res.closedTrades[0], beRes.closedTrades[0]],
    new Date(1_700_000_120_000).toISOString().slice(0, 10),
  );
  assert.equal(totalBeStats.realized, t1Res.closedTrades[0].pnl);
  assert.ok(totalBeStats.realized > 0);

  // If remaining 5 oz runs to T2 -> total P&L = 50% @ T1 + 50% @ T2
  const t2Res = processXauUsdPaperTick(
    t1Res.openPositions,
    single10oz.target2 - 0.5,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_120_000,
  );
  assert.equal(t2Res.openPositions.length, 0);
  assert.equal(t2Res.closedTrades[0].exitReason, 'T2_HIT');
  assert.equal(t2Res.closedTrades[0].quantity, 5);
  assert.equal(t2Res.closedTrades[0].contractLabel, 'XAUUSD 0.05 Lot (5 oz)');

  // 2) Micro 0.01L (1 oz): TP1 cuts 0.5 oz, keeps 0.5 oz open
  const micro1oz = {
    ...single10oz,
    id: 'xau-micro-1oz',
    quantity: 1,
    initialQuantity: 1,
    lots: 1,
    contractLabel: 'XAUUSD 0.01 Lot (1 oz)',
  };
  const microT1 = processXauUsdPaperTick(
    [micro1oz],
    micro1oz.target1 - 0.5,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(microT1.closedTrades[0].quantity, 0.5);
  assert.equal(microT1.openPositions[0].quantity, 0.5);
  assert.equal(microT1.openPositions[0].stopLoss, micro1oz.entryPrice);

  // 3) Single-tick gap past T2 without prior T1 still splits 50% at T1 and 50% at T2
  const spikeRes = processXauUsdPaperTick(
    [single10oz],
    single10oz.target2 - 1,
    () => false,
    () => false,
    DEFAULT_XAU_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(spikeRes.openPositions.length, 0);
  assert.equal(spikeRes.closedTrades.length, 2);
  assert.equal(spikeRes.closedTrades[0].exitReason, 'T1_HIT');
  assert.equal(spikeRes.closedTrades[0].quantity, 5);
  assert.equal(spikeRes.closedTrades[0].exitPrice, single10oz.target1);
  assert.equal(spikeRes.closedTrades[1].exitReason, 'T2_HIT');
  assert.equal(spikeRes.closedTrades[1].quantity, 5);
  assert.equal(spikeRes.closedTrades[1].exitPrice, single10oz.target2);
});

