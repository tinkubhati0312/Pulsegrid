import assert from 'node:assert/strict';
import test from 'node:test';
import type { GoldDeskResponse, GoldNewsResponse, XauUsdResponse } from '../types/market.ts';
import {
  canOpenGoldTrade,
  compactReasonNote,
  getActiveGoldExposure,
  isAnyGoldPosition,
} from './goldGuard.ts';
import { DEFAULT_GOLD_AUTO_RULES, evaluateGoldAutoPilot } from './goldAutoTrader.ts';
import { DEFAULT_XAU_AUTO_RULES, evaluateXauUsdAutoPilot } from './xauusdAutoTrader.ts';

const EMPTY_NEWS: GoldNewsResponse = {
  fetchedAt: 1_700_000_000_000,
  calendar: [],
  news: [],
  newsSentimentScore: 0,
};

test('isAnyGoldPosition matches XAUUSD spot and COMEX GC=F futures but ignores equities/crypto', () => {
  assert.equal(isAnyGoldPosition({ symbol: 'XAUUSD', sector: 'Spot Gold FX' }), true);
  assert.equal(isAnyGoldPosition({ symbol: 'GC=F', sector: 'Gold Futures' }), true);
  assert.equal(isAnyGoldPosition({ symbol: 'MGC', sector: 'Other' }), true);
  assert.equal(isAnyGoldPosition({ symbol: 'BTC-SPOT', sector: 'Crypto Spot' }), false);
  assert.equal(isAnyGoldPosition({ symbol: 'NVDA', sector: 'Technology' }), false);
});

test('canOpenGoldTrade blocks simultaneous opposing BUY/SELL and duplicate entries across Gold desks', () => {
  // Flat -> allowed
  assert.equal(canOpenGoldTrade([], 'BUY').allowed, true);
  assert.equal(canOpenGoldTrade([{ symbol: 'BTC-SPOT', sector: 'Crypto Spot', side: 'SELL' }], 'BUY').allowed, true);

  // Open BUY on XAUUSD blocks SELL on GC=F AND blocks another BUY on GC=F
  const openXauBuy = [{ symbol: 'XAUUSD', sector: 'Spot Gold FX', side: 'BUY' as const }];
  const blockSell = canOpenGoldTrade(openXauBuy, 'SELL');
  assert.equal(blockSell.allowed, false);
  assert.ok(blockSell.blockedReason?.includes('BUY and SELL cannot run at the same time'));

  const blockDupBuy = canOpenGoldTrade(openXauBuy, 'BUY');
  assert.equal(blockDupBuy.allowed, false);
  assert.ok(blockDupBuy.blockedReason?.includes('Close it first'));

  // Open SELL on GC=F blocks BUY on XAUUSD
  const openGcSell = [{ symbol: 'GC=F', sector: 'Gold Futures', side: 'SELL' as const }];
  const blockBuy = canOpenGoldTrade(openGcSell, 'BUY');
  assert.equal(blockBuy.allowed, false);
  assert.ok(blockBuy.blockedReason?.includes('open SELL'));

  // Conflict detection on legacy mixed positions
  const conflict = getActiveGoldExposure([...openXauBuy, ...openGcSell]);
  assert.equal(conflict.hasConflict, true);
  assert.equal(conflict.count, 2);
});

test('compactReasonNote trims whitespace and enforces Firestore 240-char safety limit', () => {
  const long = `BUY XAUUSD  ${'very detailed logic '.repeat(25)}`;
  const compacted = compactReasonNote(long, 232);
  assert.ok(compacted.length <= 232);
  assert.ok(!compacted.includes('  '));
  assert.ok(compacted.endsWith('…'));
});

test('XAUUSD blocks opposing DOM_SCALP when macro bias is bearish and populates explained logic', () => {
  const xauData: XauUsdResponse = {
    source: 'swissquote+okx_dom',
    fetchedAt: 1_700_000_000_000,
    spot: {
      symbol: 'XAUUSD',
      source: 'swissquote',
      price: 3560,
      bid: 3559.85,
      ask: 3560.15,
      spread: 0.3,
      spreadBps: 0.84,
      prevClose: 3590,
      open24h: 3592,
      dayHigh: 3600,
      dayLow: 3556,
      change: -30,
      changePct: -0.84,
      volume24hOz: 50000,
      updatedAt: 1_700_000_000_000,
      profiles: [],
    },
    futuresPrice: 3570,
    basisVsFutures: 10,
    candles: [3595, 3590, 3585, 3578, 3572, 3565, 3561, 3560].map((price, i) => ({
      time: 1_700_000_000 + i * 300,
      price,
    })),
    orderBook: {
      venue: 'okx_xau',
      venueName: 'OKX XAU Perp',
      pairLabel: 'XAU/USDT',
      fetchedAt: 1_700_000_000_000,
      midPrice: 3560,
      spread: 0.3,
      spreadPct: 0.0084,
      top5BidQty: 180,
      top5AskQty: 40,
      totalBidQty: 180,
      totalAskQty: 40,
      depthLevels: 10,
      buyPressurePct: 81.8,
      imbalanceLabel: 'Strong Buyers',
      bids: [{ level: 1, price: 3559.8, qty: 180, totalQty: 180, orderCount: 10 }],
      asks: [{ level: 1, price: 3560.1, qty: 40, totalQty: 40, orderCount: 4 }],
    },
    relatedAssets: [
      {
        symbol: 'DX-Y.NYB',
        label: 'DXY',
        shortLabel: 'DXY',
        price: 106.5,
        prevClose: 106.1,
        change: 0.4,
        changePct: 0.38,
        dayHigh: 106.6,
        dayLow: 106.0,
        unit: '',
        relation: 'inverse',
        goldImpact: 'bearish',
        sparkline: [],
      },
      {
        symbol: '^TNX',
        label: 'US10Y',
        shortLabel: 'US10Y',
        price: 4.6,
        prevClose: 4.56,
        change: 0.04,
        changePct: 0.88,
        dayHigh: 4.62,
        dayLow: 4.55,
        unit: '%',
        relation: 'inverse',
        goldImpact: 'bearish',
        sparkline: [],
      },
    ],
    sentiment: {
      score: -28,
      label: 'bearish',
      summary: 'Strong USD & yields',
      goldSilverRatio: 85,
      estimatedMcxPer10g: 112000,
      futuresBasis: 10,
      factors: [],
    },
    partial: false,
  };

  const res = evaluateXauUsdAutoPilot(xauData, EMPTY_NEWS, DEFAULT_XAU_AUTO_RULES, 1_700_000_000_000);
  const domScalp = res.plans.find((p) => p.kind === 'DOM_SCALP')!;
  assert.equal(domScalp.side, 'BUY');
  assert.equal(domScalp.qualified, false); // Opposes bearish macro bias!
  assert.ok(domScalp.explanationTitle.includes('Blocked'));
  assert.ok(domScalp.explanationSummary.includes('refuses to flip'));
  assert.equal(domScalp.explanationSteps.length, 5);
  assert.ok(res.preferredPlan?.side === 'SELL');
  assert.ok((res.preferredPlan?.reason.length ?? 0) <= 232);
});

test('Gold Futures auto mode refuses counter-trend RECLAIM flip and populates explained logic', () => {
  const desk: GoldDeskResponse = {
    source: 'yahoo_finance+live_book',
    fetchedAt: 1_700_000_000_000,
    gold: {
      symbol: 'GC=F',
      label: 'COMEX Gold Futures',
      shortLabel: 'Gold Fut',
      price: 3643, // strictly above prior swing high (3640) + 1.0 -> triggers counter-trend reclaim BUY
      prevClose: 3610,
      change: 33,
      changePct: 0.91,
      dayHigh: 3644,
      dayLow: 3590,
      unit: '$',
      relation: 'positive',
      goldImpact: 'bearish',
      sparkline: [],
    },
    goldCandles: [3605, 3610, 3612, 3608, 3615, 3620, 3618, 3640].map((price, i) => ({
      time: 1_700_000_000 + i * 300,
      price,
    })),
    orderBook: {
      venue: 'binance',
      venueName: 'Binance Spot',
      pairLabel: 'PAXG/USDT',
      fetchedAt: 1_700_000_000_000,
      midPrice: 3630,
      spread: 0.1,
      spreadPct: 0.003,
      top5BidQty: 5,
      top5AskQty: 5,
      buyPressurePct: 50,
      imbalanceLabel: 'Balanced',
      bids: [],
      asks: [],
    },
    relatedAssets: [
      {
        symbol: 'DX-Y.NYB',
        label: 'DXY',
        shortLabel: 'DXY',
        price: 105.5,
        prevClose: 105.9,
        change: -0.4,
        changePct: -0.38,
        dayHigh: 106,
        dayLow: 105.4,
        unit: '',
        relation: 'inverse',
        goldImpact: 'bullish',
        sparkline: [],
      },
      {
        symbol: '^TNX',
        label: 'US10Y',
        shortLabel: 'US10Y',
        price: 4.4,
        prevClose: 4.48,
        change: -0.08,
        changePct: -1.7,
        dayHigh: 4.5,
        dayLow: 4.38,
        unit: '%',
        relation: 'inverse',
        goldImpact: 'bullish',
        sparkline: [],
      },
    ],
    sentiment: {
      score: -25,
      label: 'bearish',
      summary: 'Bearish macro test',
      goldSilverRatio: 85,
      estimatedMcxPer10g: 112000,
      futuresBasis: 10,
      factors: [],
    },
    partial: false,
  };

  const evalRes = evaluateGoldAutoPilot(desk, EMPTY_NEWS, DEFAULT_GOLD_AUTO_RULES, 1_700_000_000_000);
  const reclaim = evalRes.plans.find((p) => p.kind === 'RECLAIM')!;
  assert.equal(reclaim.qualified, true);
  assert.equal(reclaim.side, 'BUY');
  // In auto mode, preferredPlan must stay aligned with macro SELL bias (never silently pick counter-trend BUY)
  assert.equal(evalRes.preferredPlan?.side, 'SELL');
  assert.equal(evalRes.preferredPlan?.explanationSteps.length, 5);
  assert.ok(reclaim.explanationSummary.includes('BUY MGC triggered'));
});
