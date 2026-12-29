import assert from 'node:assert/strict';
import test from 'node:test';
import type { GoldDeskResponse, GoldNewsResponse } from '../types/market.ts';
import {
  DEFAULT_GOLD_AUTO_RULES,
  computeGoldDailyStats,
  createGoldPositionFromPlan,
  detectMacroBlackout,
  evaluateGoldAutoPilot,
  exportGoldTradesCsv,
  processGoldPaperTick,
} from './goldAutoTrader.ts';

function makeDesk(overrides?: {
  price?: number;
  score?: number;
  dxyChg?: number;
  tnxChg?: number;
  buyPct?: number;
  dayHigh?: number;
  dayLow?: number;
  candles?: number[];
}): GoldDeskResponse {
  const price = overrides?.price ?? 3568.2;
  const dxyChg = overrides?.dxyChg ?? 0.26;
  const tnxChg = overrides?.tnxChg ?? 0.48;
  const score = overrides?.score ?? -25;
  const buyPct = overrides?.buyPct ?? 58;
  const prices = overrides?.candles ?? [
    3619, 3622, 3630, 3635, 3628, 3618, 3609, 3604,
    3601, 3594, 3589, 3586, 3578, 3576, 3575, 3577,
    3576, 3575, 3578, 3575, 3570, 3569, 3568.2,
  ];
  return {
    source: 'yahoo_finance+live_book',
    fetchedAt: 1_700_000_000_000,
    gold: {
      symbol: 'GC=F',
      label: 'COMEX Gold Futures',
      shortLabel: 'Gold Fut',
      price,
      prevClose: 3603.1,
      change: price - 3603.1,
      changePct: -0.97,
      dayHigh: overrides?.dayHigh ?? 3637.7,
      dayLow: overrides?.dayLow ?? 3566.5,
      unit: '$',
      relation: 'positive',
      goldImpact: score < 0 ? 'bearish' : 'bullish',
      sparkline: prices,
    },
    goldCandles: prices.map((p, i) => ({ time: 1_700_000_000 + i * 300, price: p })),
    orderBook: {
      venue: 'binance',
      venueName: 'Binance Spot',
      pairLabel: 'PAXG/USDT',
      fetchedAt: 1_700_000_000_000,
      midPrice: 3542.2,
      spread: 0.01,
      spreadPct: 0.0003,
      top5BidQty: 3,
      top5AskQty: 2,
      buyPressurePct: buyPct,
      imbalanceLabel: buyPct >= 55 ? 'Buyers Edge' : 'Balanced',
      bids: [],
      asks: [],
    },
    relatedAssets: [
      {
        symbol: 'DX-Y.NYB',
        label: 'US Dollar Index',
        shortLabel: 'DXY',
        price: 106.68,
        prevClose: 106.4,
        change: dxyChg,
        changePct: dxyChg,
        dayHigh: 106.7,
        dayLow: 106.2,
        unit: '',
        relation: 'inverse',
        goldImpact: dxyChg > 0 ? 'bearish' : 'bullish',
        sparkline: [],
      },
      {
        symbol: '^TNX',
        label: 'US 10Y Yield',
        shortLabel: 'US10Y',
        price: 5.06,
        prevClose: 5.03,
        change: tnxChg,
        changePct: tnxChg,
        dayHigh: 5.07,
        dayLow: 5.04,
        unit: '%',
        relation: 'inverse',
        goldImpact: tnxChg > 0 ? 'bearish' : 'bullish',
        sparkline: [],
      },
    ],
    sentiment: {
      score,
      label: score >= 18 ? 'bullish' : score <= -18 ? 'bearish' : 'neutral',
      summary: 'test',
      goldSilverRatio: 85.9,
      estimatedMcxPer10g: 113791,
      futuresBasis: 26.0,
      factors: [],
    },
    partial: false,
  };
}

const EMPTY_NEWS: GoldNewsResponse = {
  fetchedAt: 1_700_000_000_000,
  calendar: [],
  news: [],
  newsSentimentScore: -20,
};

test('evaluateGoldAutoPilot builds bearish pullback, breakdown, and reclaim plans with DOM divergence', () => {
  const desk = makeDesk({ price: 3568.2, score: -25, buyPct: 58 });
  const evalRes = evaluateGoldAutoPilot(desk, EMPTY_NEWS, DEFAULT_GOLD_AUTO_RULES, 1_700_000_000_000);

  assert.equal(evalRes.bias, 'bearish');
  assert.equal(evalRes.macroAlignedSide, 'SELL');
  assert.ok(evalRes.domDivergence?.includes('bid support'));
  assert.equal(evalRes.plans.length, 3);

  const [pullback, breakdown, reclaim] = evalRes.plans;
  assert.equal(pullback.kind, 'PULLBACK');
  assert.equal(pullback.side, 'SELL');
  assert.ok(pullback.stopLoss > pullback.entryPrice);
  assert.ok(pullback.target1 < pullback.entryPrice);
  assert.ok(pullback.target2 < pullback.target1);
  assert.equal(pullback.contract, 'MGC');
  assert.equal(pullback.lotSize, 10);

  assert.equal(breakdown.kind, 'BREAKDOWN');
  assert.equal(breakdown.triggered, false);

  assert.equal(reclaim.kind, 'RECLAIM');
  assert.equal(reclaim.side, 'BUY');
  assert.equal(reclaim.counterTrend, true);
});

test('evaluateGoldAutoPilot triggers breakdown short below day low when clear of blackout', () => {
  const desk = makeDesk({ price: 3565.5, dayLow: 3566.5, score: -30 });
  const evalRes = evaluateGoldAutoPilot(
    desk,
    EMPTY_NEWS,
    { ...DEFAULT_GOLD_AUTO_RULES, strategyMode: 'auto' },
    1_700_000_000_000,
  );
  const breakdown = evalRes.plans.find((p) => p.kind === 'BREAKDOWN')!;
  assert.equal(breakdown.triggered, true);
  assert.equal(breakdown.qualified, true);
  assert.equal(evalRes.preferredPlan?.kind, 'BREAKDOWN');
});

test('detectMacroBlackout blocks auto-entry inside FOMC/CPI window', () => {
  const nowMs = Date.parse('2026-12-30T13:45:00-05:00');
  const news: GoldNewsResponse = {
    fetchedAt: nowMs,
    news: [],
    newsSentimentScore: 0,
    calendar: [
      {
        id: 'fomc',
        title: 'FOMC Meeting Minutes',
        country: 'USD',
        date: '2026-12-30T14:00:00-05:00',
        timestamp: Date.parse('2026-12-30T14:00:00-05:00'),
        impact: 'High',
        forecast: '',
        previous: '',
        category: 'FED',
        goldSensitivity: 'Hawkish hurts gold',
      },
    ],
  };
  const { macroBlackout } = detectMacroBlackout(news.calendar, 30, nowMs);
  assert.equal(macroBlackout.active, true);
  assert.equal(macroBlackout.minutesAway, 15);

  const desk = makeDesk({ price: 3565.5, dayLow: 3566.5, score: -30 });
  const evalRes = evaluateGoldAutoPilot(desk, news, DEFAULT_GOLD_AUTO_RULES, nowMs);
  assert.equal(evalRes.plans.find((p) => p.kind === 'BREAKDOWN')?.qualified, false);
});

test('processGoldPaperTick handles SL, T1 partial + BE trail, T2 full close, and macro flip', () => {
  const desk = makeDesk({ price: 3565.5, dayLow: 3566.5, score: -30 });
  const evalRes = evaluateGoldAutoPilot(
    desk,
    EMPTY_NEWS,
    { ...DEFAULT_GOLD_AUTO_RULES, capital: 100_000, riskPerTradePct: 1.0, contract: 'MGC' },
    1_700_000_000_000,
  );
  const breakdown = evalRes.plans.find((p) => p.kind === 'BREAKDOWN')!;
  const pos = createGoldPositionFromPlan(breakdown, 'bearish', 1_700_000_000_000);
  // Ensure multi-lot for partial booking check
  const multiPos = { ...pos, lots: 2, quantity: 20, initialQuantity: 20 };

  // 1. Hit T1 -> books 1 lot, moves SL to breakeven
  const t1Res = processGoldPaperTick(
    [multiPos],
    multiPos.target1 - 0.5,
    () => false,
    DEFAULT_GOLD_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(t1Res.openPositions.length, 1);
  assert.equal(t1Res.openPositions[0].t1Hit, true);
  assert.equal(t1Res.openPositions[0].lots, 1);
  assert.equal(t1Res.openPositions[0].stopLoss, multiPos.entryPrice);
  assert.equal(t1Res.closedTrades.length, 1);
  assert.equal(t1Res.closedTrades[0].exitReason, 'T1_HIT');
  assert.ok(t1Res.closedTrades[0].pnl > 0);

  // 2. Hit T2 -> closes remaining lot
  const t2Res = processGoldPaperTick(
    t1Res.openPositions,
    multiPos.target2 - 0.5,
    () => false,
    DEFAULT_GOLD_AUTO_RULES,
    1_700_000_120_000,
  );
  assert.equal(t2Res.openPositions.length, 0);
  assert.equal(t2Res.closedTrades[0].exitReason, 'T2_HIT');

  // 3. SL hit priority
  const slRes = processGoldPaperTick(
    [multiPos],
    multiPos.stopLoss + 1,
    () => false,
    DEFAULT_GOLD_AUTO_RULES,
    1_700_000_060_000,
  );
  assert.equal(slRes.openPositions.length, 0);
  assert.equal(slRes.closedTrades[0].exitReason, 'SL_HIT');
  assert.ok(slRes.closedTrades[0].pnl < 0);

  // 4. Macro flip exit when both DXY & US10Y reverse
  const flipRes = processGoldPaperTick(
    [multiPos],
    multiPos.entryPrice - 2,
    (side) => side === 'SELL',
    { ...DEFAULT_GOLD_AUTO_RULES, exitOnMacroFlip: true },
    1_700_000_060_000,
  );
  assert.equal(flipRes.openPositions.length, 0);
  assert.equal(flipRes.closedTrades[0].exitReason, 'BIAS_REVERSAL');

  const stats = computeGoldDailyStats(t1Res.openPositions, t1Res.closedTrades);
  assert.equal(stats.openCount, 1);
  assert.ok(stats.tradesTaken >= 0);

  const csv = exportGoldTradesCsv([
    ...t1Res.closedTrades.map((t) => ({ ...t, note: 'Booked 1 lot, SL trailed' })),
    {
      ...t1Res.closedTrades[0],
      id: 'non-gold',
      symbol: 'RELIANCE',
      market: 'NSE',
      sector: 'Energy',
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2); // header + 1 gold trade (non-gold filtered out)
  assert.ok(lines[0].startsWith('Closed At,Opened At,Contract,Side'));
  assert.ok(lines[1].includes('"Booked 1 lot, SL trailed"'));
});

test('evaluateGoldAutoPilot triggers live breakdown when Yahoo dayLow already matches live price', () => {
  // Prior candles ended at 3569.0; live price & Yahoo dayLow both updated to 3565.5
  const desk = makeDesk({
    price: 3565.5,
    dayLow: 3565.5,
    score: -30,
    candles: [3619, 3622, 3630, 3625, 3610, 3598, 3585, 3574, 3569, 3565.5],
  });
  const evalRes = evaluateGoldAutoPilot(desk, EMPTY_NEWS, DEFAULT_GOLD_AUTO_RULES, 1_700_000_000_000);
  const breakdown = evalRes.plans.find((p) => p.kind === 'BREAKDOWN')!;
  assert.equal(breakdown.triggered, true);
  assert.equal(breakdown.qualified, true);
});

