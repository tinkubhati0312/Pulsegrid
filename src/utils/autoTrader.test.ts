import assert from 'node:assert/strict';
import test from 'node:test';
import type { MarketIndex, OISummaryItem, SectorStat, StockQuote } from '../types/market';
import {
  DEFAULT_AUTO_RULES,
  computeDailyPnL,
  computeDailyTradesTaken,
  computeMarketBias,
  createPaperPositionFromCandidate,
  evaluateAutoTradeCandidates,
  exportTradesToCSV,
  getTodayKey,
  isDailyLossLimitHit,
  isDailyTradeLimitHit,
  pickTopTradeSetups,
  processPaperPositionsTick,
  resolveLivePositionPrice,
} from './autoTrader';

function makeIndex(overrides: Partial<MarketIndex>): MarketIndex {
  return {
    id: 'idx',
    name: 'NIFTY 50',
    market: 'NSE',
    value: 25000,
    prevClose: 25000,
    change: 0,
    changePct: 0,
    tickDir: 'flat',
    ...overrides,
  };
}

function makeStock(overrides: Partial<StockQuote>): StockQuote {
  return {
    symbol: 'TEST',
    name: 'Test Corp',
    market: 'NSE',
    sector: 'Banking',
    price: 500,
    prevClose: 500,
    open: 500,
    high: 505,
    low: 495,
    change: 0,
    changePct: 0,
    volume: 100_000,
    avgVolume: 100_000,
    relVolume: 1.5,
    vwap: 500,
    vwapDiffPct: 0,
    ema20: 500,
    ema50: 498,
    rsi: 50,
    atr: 3,
    rFactor: 2.5,
    marketCapLabel: 'Large Cap',
    signal: 'Consolidating',
    tickDir: 'flat',
    tickSeq: 1,
    volatility: 0.01,
    candles: [],
    sparkline: [],
    ...overrides,
  };
}

const sampleSectors: SectorStat[] = [
  {
    sector: 'Defence',
    stockCount: 3,
    avgChangePct: -1.8,
    advances: 0,
    declines: 3,
    avgRFactor: 3.4,
    totalVolume: 1_000_000,
    topGainer: { symbol: 'BHEL', changePct: -0.5 },
    topLaggard: { symbol: 'HAL', changePct: -3.2 },
  },
  {
    sector: 'Pharma',
    stockCount: 2,
    avgChangePct: 0.8,
    advances: 2,
    declines: 0,
    avgRFactor: 2.6,
    totalVolume: 500_000,
    topGainer: { symbol: 'SUNPHARMA', changePct: 1.1 },
    topLaggard: { symbol: 'DRREDDY', changePct: 0.5 },
  },
];

test('computeMarketBias identifies bearish NSE regime with SELL allowed', () => {
  const indices = [
    makeIndex({ id: 'nifty', name: 'NIFTY 50', changePct: -0.75 }),
    makeIndex({ id: 'bank', name: 'BANKNIFTY', changePct: -0.95 }),
    makeIndex({ id: 'vix', name: 'INDIA VIX', value: 14.2, changePct: 3.5 }),
  ];
  const stocks = [
    makeStock({ symbol: 'A', changePct: -1.2 }),
    makeStock({ symbol: 'B', changePct: -0.8 }),
    makeStock({ symbol: 'C', changePct: -0.5 }),
    makeStock({ symbol: 'D', changePct: 0.4 }),
  ];

  const report = computeMarketBias(indices, stocks, 'NSE');
  assert.equal(report.bias, 'bearish');
  assert.equal(report.allowedSide, 'SELL');
  assert.ok(report.score <= -20);
  assert.equal(report.advances, 1);
  assert.equal(report.declines, 3);
});

test('computeMarketBias identifies bullish regime and neutral chop', () => {
  const bull = computeMarketBias(
    [
      makeIndex({ id: 'nifty', name: 'NIFTY 50', changePct: 0.85 }),
      makeIndex({ id: 'bank', name: 'BANKNIFTY', changePct: 1.1 }),
      makeIndex({ id: 'vix', name: 'INDIA VIX', changePct: -4.2 }),
    ],
    [
      makeStock({ symbol: 'A', changePct: 1.5 }),
      makeStock({ symbol: 'B', changePct: 0.9 }),
      makeStock({ symbol: 'C', changePct: 0.6 }),
    ],
    'NSE',
  );
  assert.equal(bull.bias, 'bullish');
  assert.equal(bull.allowedSide, 'BUY');
  assert.ok(bull.score >= 20);

  const flat = computeMarketBias(
    [
      makeIndex({ id: 'nifty', name: 'NIFTY 50', changePct: 0.02 }),
      makeIndex({ id: 'bank', name: 'BANKNIFTY', changePct: -0.05 }),
    ],
    [
      makeStock({ symbol: 'A', changePct: 0.2 }),
      makeStock({ symbol: 'B', changePct: -0.2 }),
    ],
    'NSE',
  );
  assert.equal(flat.bias, 'neutral');
  assert.equal(flat.allowedSide, 'NONE');
});

test('evaluateAutoTradeCandidates qualifies aligned setups and blocks RSI/VWAP/bias violations', () => {
  const bias = computeMarketBias(
    [
      makeIndex({ id: 'nifty', name: 'NIFTY 50', changePct: -0.8 }),
      makeIndex({ id: 'bank', name: 'BANKNIFTY', changePct: -1.0 }),
    ],
    [
      makeStock({ symbol: 'HAL', changePct: -2.0 }),
      makeStock({ symbol: 'BEL', changePct: -1.5 }),
      makeStock({ symbol: 'SUN', changePct: 0.8 }),
    ],
    'NSE',
  );

  const stocks = [
    // Valid SHORT: bearish aligned, high RF/RVol, below VWAP, RSI in safe zone
    makeStock({
      symbol: 'HAL',
      sector: 'Defence',
      price: 5000,
      vwap: 5025,
      vwapDiffPct: -0.5,
      changePct: -2.4,
      rFactor: 4.1,
      relVolume: 2.2,
      rsi: 38,
      atr: 20,
    }),
    // Blocked SHORT: RSI too low (anti-chase guard)
    makeStock({
      symbol: 'HINDALCO',
      sector: 'Defence',
      price: 900,
      vwap: 906,
      vwapDiffPct: -0.66,
      changePct: -1.8,
      rFactor: 3.4,
      relVolume: 1.5,
      rsi: 21,
      atr: 5,
    }),
    // Blocked COUNTER-TREND LONG when allowCounterTrend is false
    makeStock({
      symbol: 'SUNPHARMA',
      sector: 'Pharma',
      price: 2100,
      vwap: 2092,
      vwapDiffPct: 0.38,
      changePct: 1.1,
      rFactor: 2.8,
      relVolume: 1.8,
      rsi: 58,
      atr: 9,
    }),
  ];

  const strict = evaluateAutoTradeCandidates(stocks, bias, sampleSectors, {
    ...DEFAULT_AUTO_RULES,
    allowCounterTrend: false,
  });
  const hal = strict.find((c) => c.symbol === 'HAL')!;
  const hind = strict.find((c) => c.symbol === 'HINDALCO')!;
  const sun = strict.find((c) => c.symbol === 'SUNPHARMA')!;

  assert.equal(hal.qualified, true);
  assert.equal(hal.side, 'SELL');
  assert.ok(hal.stopLoss > hal.entryPrice);
  assert.ok(hal.target1 < hal.entryPrice);
  assert.ok(hal.target2 < hal.target1);
  assert.ok(hal.quantity >= 1);
  assert.equal(hind.qualified, false);
  assert.equal(sun.qualified, false);

  // When allowCounterTrend is true, SUNPHARMA qualifies with 0.5x risk budget
  const relaxed = evaluateAutoTradeCandidates(stocks, bias, sampleSectors, {
    ...DEFAULT_AUTO_RULES,
    allowCounterTrend: true,
    capital: 500_000,
  });
  const sunAllowed = relaxed.find((c) => c.symbol === 'SUNPHARMA')!;
  assert.equal(sunAllowed.qualified, true);
  assert.equal(sunAllowed.counterTrend, true);
});

test('processPaperPositionsTick books 50% at T1, trails SL to BE, and closes at T2 or SL', () => {
  const pos = createPaperPositionFromCandidate(
    {
      symbol: 'TCS',
      name: 'TCS',
      market: 'NSE',
      sector: 'IT Services',
      side: 'BUY',
      price: 1000,
      changePct: 1.2,
      rFactor: 3.1,
      relVolume: 1.8,
      vwap: 995,
      vwapDiffPct: 0.5,
      rsi: 58,
      atr: 4,
      entryPrice: 1000,
      stopLoss: 990,
      target1: 1015,
      target2: 1025,
      riskPerShare: 10,
      quantity: 10,
      capitalRequired: 10_000,
      riskAmount: 100,
      confidence: 88,
      sectorAvgRFactor: 2.2,
      counterTrend: false,
      qualified: true,
      checks: [],
      reason: 'BUY TCS',
    },
    'bullish',
    1000,
  );

  // Step 1: hit T1 -> books 5 qty @ 1015 (+75), trails SL to 1000
  const t1Res = processPaperPositionsTick(
    [pos],
    [makeStock({ symbol: 'TCS', price: 1016 })],
    2000,
  );
  assert.equal(t1Res.closedTrades.length, 1);
  assert.equal(t1Res.closedTrades[0].exitReason, 'T1_HIT');
  assert.equal(t1Res.closedTrades[0].quantity, 5);
  assert.equal(t1Res.closedTrades[0].pnl, 75);
  assert.equal(t1Res.openPositions.length, 1);
  assert.equal(t1Res.openPositions[0].quantity, 5);
  assert.equal(t1Res.openPositions[0].stopLoss, 1000);
  assert.equal(t1Res.openPositions[0].t1Hit, true);

  // Step 2: drop to BE stop -> exits remaining 5 qty @ 1000 (0 P&L)
  const beRes = processPaperPositionsTick(
    t1Res.openPositions,
    [makeStock({ symbol: 'TCS', price: 999 })],
    3000,
  );
  assert.equal(beRes.openPositions.length, 0);
  assert.equal(beRes.closedTrades.length, 1);
  assert.equal(beRes.closedTrades[0].exitReason, 'SL_HIT');
  assert.equal(beRes.closedTrades[0].pnl, 0);

  // Alternate Step 2: rally to T2 -> exits remaining 5 qty @ 1025 (+125)
  const t2Res = processPaperPositionsTick(
    t1Res.openPositions,
    [makeStock({ symbol: 'TCS', price: 1026 })],
    3000,
  );
  assert.equal(t2Res.openPositions.length, 0);
  assert.equal(t2Res.closedTrades[0].exitReason, 'T2_HIT');
  assert.equal(t2Res.closedTrades[0].pnl, 125);
});

test('daily loss circuit breaker and CSV export work cleanly', () => {
  const nowMs = Date.now();
  const dayKey = getTodayKey(nowMs);
  const closed = [
    {
      id: 't1',
      symbol: 'INFY',
      market: 'NSE' as const,
      sector: 'IT',
      side: 'SELL' as const,
      quantity: 10,
      entryPrice: 1500,
      exitPrice: 1710,
      pnl: -2100,
      pnlPct: -14,
      exitReason: 'SL_HIT' as const,
      biasAtEntry: 'bearish' as const,
      openedAt: nowMs - 10_000,
      closedAt: nowMs,
      note: 'Hit SL, "volatile"',
    },
  ];

  const pnl = computeDailyPnL(closed, [], 'NSE', dayKey);
  assert.equal(pnl.realized, -2100);
  assert.equal(pnl.winRate, 0);
  assert.equal(
    isDailyLossLimitHit(
      closed,
      [],
      { ...DEFAULT_AUTO_RULES, capital: 100_000, maxDailyLossPct: 2.0 },
      'NSE',
      dayKey,
    ),
    true,
  );

  const csv = exportTradesToCSV(closed);
  assert.ok(csv.startsWith('Closed At,Market,Symbol'));
  assert.ok(csv.includes('"Hit SL, ""volatile"""'));
});

test('computeDailyTradesTaken deduplicates T1 partials and enforces max 5 trades/day', () => {
  const nowMs = Date.now();
  const dayKey = getTodayKey(nowMs);
  const yesterdayMs = nowMs - 24 * 60 * 60 * 1000;

  assert.equal(DEFAULT_AUTO_RULES.maxTradesPerDay, 5);

  const openPositions = [
    // Trade 1 (still open after T1 partial with same openedAt)
    {
      id: 'p1',
      symbol: 'HAL',
      market: 'NSE' as const,
      sector: 'Defence',
      side: 'SELL' as const,
      quantity: 5,
      initialQuantity: 10,
      entryPrice: 5000,
      currentPrice: 4950,
      stopLoss: 5000,
      target1: 4940,
      target2: 4900,
      t1Hit: true,
      rFactorAtEntry: 4.0,
      relVolumeAtEntry: 2.0,
      biasAtEntry: 'bearish' as const,
      counterTrend: false,
      openedAt: nowMs - 5000,
      unrealizedPnL: 250,
      realizedPnL: 300,
      reason: 'SELL HAL',
    },
  ];

  const closedTrades = [
    // Same trade 1 T1 partial exit -> MUST NOT double count
    {
      id: 'c1-t1',
      symbol: 'HAL',
      market: 'NSE' as const,
      sector: 'Defence',
      side: 'SELL' as const,
      quantity: 5,
      entryPrice: 5000,
      exitPrice: 4940,
      pnl: 300,
      pnlPct: 1.2,
      exitReason: 'T1_HIT' as const,
      biasAtEntry: 'bearish' as const,
      openedAt: nowMs - 5000,
      closedAt: nowMs - 2000,
      note: 'T1 partial',
    },
    // Trades 2, 3, 4, 5 closed today
    ...[2, 3, 4, 5].map((i) => ({
      id: `c-${i}`,
      symbol: `SYM${i}`,
      market: 'NSE' as const,
      sector: 'Banking',
      side: 'SELL' as const,
      quantity: 1,
      entryPrice: 100,
      exitPrice: 99,
      pnl: 1,
      pnlPct: 1,
      exitReason: 'T2_HIT' as const,
      biasAtEntry: 'bearish' as const,
      openedAt: nowMs - i * 1000,
      closedAt: nowMs,
      note: 'Closed',
    })),
    // Yesterday trade -> ignored
    {
      id: 'c-old',
      symbol: 'OLD',
      market: 'NSE' as const,
      sector: 'IT',
      side: 'BUY' as const,
      quantity: 1,
      entryPrice: 100,
      exitPrice: 101,
      pnl: 1,
      pnlPct: 1,
      exitReason: 'MANUAL' as const,
      biasAtEntry: 'bullish' as const,
      openedAt: yesterdayMs,
      closedAt: yesterdayMs + 1000,
      note: 'Yesterday',
    },
  ];

  assert.equal(computeDailyTradesTaken(openPositions, closedTrades, 'NSE', dayKey), 5);
  assert.equal(isDailyTradeLimitHit(openPositions, closedTrades, DEFAULT_AUTO_RULES, 'NSE', dayKey), true);
  assert.equal(
    isDailyTradeLimitHit(openPositions, closedTrades, { ...DEFAULT_AUTO_RULES, maxTradesPerDay: 6 }, 'NSE', dayKey),
    false,
  );
  // Different market untouched
  assert.equal(computeDailyTradesTaken(openPositions, closedTrades, 'US', dayKey), 0);
});

test('pickTopTradeSetups limits to Top 5 with max 1 per sector first, then fills remainder', () => {
  const makeCandidate = (
    symbol: string,
    sector: string,
    confidence: number,
    qualified = true,
  ) => ({
    symbol,
    name: symbol,
    market: 'NSE' as const,
    sector,
    side: 'SELL' as const,
    price: 100,
    changePct: -2,
    rFactor: 3,
    relVolume: 2,
    vwap: 101,
    vwapDiffPct: -1,
    rsi: 38,
    atr: 2,
    entryPrice: 100,
    stopLoss: 103,
    target1: 95.5,
    target2: 92.5,
    riskPerShare: 3,
    quantity: 10,
    capitalRequired: 1000,
    riskAmount: 30,
    confidence,
    sectorAvgRFactor: 2.5,
    counterTrend: false,
    qualified,
    checks: [],
    reason: 'test',
  });

  const pool = [
    makeCandidate('HDFCBANK', 'Banking', 96),
    makeCandidate('ICICIBANK', 'Banking', 94),
    makeCandidate('SBIN', 'Banking', 92),
    makeCandidate('HAL', 'Defence', 90),
    makeCandidate('BPCL', 'Energy', 88),
    makeCandidate('INDUSTOWER', 'Telecom', 86),
    makeCandidate('UNQUAL', 'Pharma', 99, false),
  ];

  // With 4 distinct sectors and limit 5: picks 1 from each sector first, then next best Banking stock
  const diversified = pickTopTradeSetups(pool, 5, true);
  assert.equal(diversified.length, 5);
  assert.deepEqual(
    diversified.map((c) => c.symbol),
    ['HDFCBANK', 'HAL', 'BPCL', 'INDUSTOWER', 'ICICIBANK'],
  );

  // Without sector cap: strictly by confidence
  const pureRank = pickTopTradeSetups(pool, 5, false);
  assert.deepEqual(
    pureRank.map((c) => c.symbol),
    ['HDFCBANK', 'ICICIBANK', 'SBIN', 'HAL', 'BPCL'],
  );
});

test('NSE Futures mode sizes in verified lots with basis-adjusted levels and blocks non-F&O stocks', () => {
  const bias = computeMarketBias(
    [
      makeIndex({ id: 'nifty', name: 'NIFTY 50', changePct: 0.9 }),
      makeIndex({ id: 'bank', name: 'BANKNIFTY', changePct: 1.0 }),
    ],
    [makeStock({ symbol: 'RELIANCE', changePct: 1.5 })],
    'NSE',
  );
  const stocks = [
    makeStock({
      symbol: 'RELIANCE',
      sector: 'Energy',
      price: 1300,
      vwap: 1295,
      vwapDiffPct: 0.39,
      changePct: 1.4,
      rFactor: 3.4,
      relVolume: 2.0,
      rsi: 60,
      atr: 6,
    }),
    makeStock({
      symbol: 'CASHONLY',
      sector: 'Energy',
      price: 400,
      vwap: 398,
      vwapDiffPct: 0.5,
      changePct: 1.2,
      rFactor: 3.2,
      relVolume: 1.9,
      rsi: 58,
      atr: 2,
    }),
  ];
  const oiMap = new Map<string, OISummaryItem>([
    [
      'RELIANCE',
      {
        symbol: 'RELIANCE',
        futuresOI: 10_000_000,
        futuresChgOI: 500_000,
        futuresChgOIPct: 5,
        spotChangePct: 1.4,
        buildup: 'Long Buildup',
        pcr: 1.15,
        totalCallChgOI: 100_000,
        totalPutChgOI: 200_000,
        available: true,
        lotSize: 500,
        currentExpiry: '2026-12-31',
        atmStrike: 1300,
        nearFutureContract: 'RELIANCE26DECFUT',
        nearFutureLtp: 1312, // +12 basis over spot 1300
        nearFutureExpiry: '2026-12-31',
        atmCallLtp: 36,
        atmPutLtp: 28,
      },
    ],
    [
      'CASHONLY',
      {
        symbol: 'CASHONLY',
        futuresOI: 0,
        futuresChgOI: 0,
        futuresChgOIPct: 0,
        spotChangePct: 0,
        buildup: 'Neutral',
        pcr: 1,
        totalCallChgOI: 0,
        totalPutChgOI: 0,
        available: false,
      },
    ],
  ]);

  const candidates = evaluateAutoTradeCandidates(
    stocks,
    bias,
    [{ sector: 'Energy', stockCount: 2, avgChangePct: 1.3, advances: 2, declines: 0, avgRFactor: 3.3, totalVolume: 1_000_000, topGainer: { symbol: 'RELIANCE', changePct: 1.4 }, topLaggard: { symbol: 'CASHONLY', changePct: 1.2 } }],
    { ...DEFAULT_AUTO_RULES, instrumentMode: 'FUT', capital: 1_000_000, riskPerTradePct: 1.0 },
    oiMap,
  );

  const rel = candidates.find((c) => c.symbol === 'RELIANCE')!;
  const cash = candidates.find((c) => c.symbol === 'CASHONLY')!;

  assert.equal(rel.fnoAvailable, true);
  assert.equal(rel.instrumentType, 'FUT');
  assert.equal(rel.contractLabel, 'RELIANCE26DECFUT');
  assert.equal(rel.lotSize, 500);
  assert.equal(rel.entryBasis, 12);
  assert.equal(rel.entryPrice, 1312);
  assert.equal(rel.quantity, (rel.lots ?? 0) * 500);
  assert.ok(rel.stopLoss < rel.entryPrice);
  assert.ok(rel.target1 > rel.entryPrice);
  assert.equal(
    rel.marginRequired,
    Math.round(rel.entryPrice * rel.quantity * 0.2 * 100) / 100,
  );

  // Non-F&O NSE stock must be marked fnoAvailable: false
  assert.equal(cash.fnoAvailable, false);
});

test('NSE Options mode forces BUY side for both CE and PE and resolves MTM via LTP or ATM delta', () => {
  const oiMap = new Map<string, OISummaryItem>([
    [
      'INFY',
      {
        symbol: 'INFY',
        futuresOI: 8_000_000,
        futuresChgOI: -200_000,
        futuresChgOIPct: -2.4,
        spotChangePct: -1.8,
        buildup: 'Short Buildup',
        pcr: 0.72,
        totalCallChgOI: 400_000,
        totalPutChgOI: 100_000,
        available: true,
        lotSize: 400,
        currentExpiry: '2026-12-31',
        atmStrike: 1800,
        nearFutureContract: 'INFY26DECFUT',
        nearFutureLtp: 1806,
        nearFutureExpiry: '2026-12-31',
        atmCallLtp: 44,
        atmPutLtp: 50,
      },
    ],
  ]);

  const bearBias = computeMarketBias(
    [makeIndex({ id: 'nifty', name: 'NIFTY 50', changePct: -0.9 })],
    [makeStock({ symbol: 'INFY', changePct: -1.8 })],
    'NSE',
  );
  const candidates = evaluateAutoTradeCandidates(
    [
      makeStock({
        symbol: 'INFY',
        sector: 'IT',
        price: 1795,
        vwap: 1808,
        vwapDiffPct: -0.72,
        changePct: -1.8,
        rFactor: 3.5,
        relVolume: 2.1,
        rsi: 38,
        atr: 8,
      }),
    ],
    bearBias,
    [{ sector: 'IT', stockCount: 1, avgChangePct: -1.8, advances: 0, declines: 1, avgRFactor: 3.5, totalVolume: 500_000, topGainer: { symbol: 'INFY', changePct: -1.8 }, topLaggard: { symbol: 'INFY', changePct: -1.8 } }],
    { ...DEFAULT_AUTO_RULES, instrumentMode: 'OPT', capital: 500_000, riskPerTradePct: 1.0 },
    oiMap,
  );

  const cand = candidates[0];
  assert.equal(cand.instrumentType, 'OPT_PE');
  assert.equal(cand.contractLabel, 'INFY 1800 PE');
  assert.equal(cand.entryPrice, 50);
  assert.equal(cand.stopLoss, 40); // 20% premium stop loss
  assert.equal(cand.fnoAvailable, true);

  const pos = createPaperPositionFromCandidate(cand, 'bearish', 1000);
  // Long Put must be side='BUY' so falling spot gains premium
  assert.equal(pos.side, 'BUY');
  assert.equal(pos.instrumentType, 'OPT_PE');

  // With matching live Groww quote, snap to exact option LTP
  const updatedOi: OISummaryItem = { ...oiMap.get('INFY')!, atmPutLtp: 64.25 };
  assert.equal(resolveLivePositionPrice(pos, 1770, updatedOi), 64.25);

  // Without live option quote, fallback uses path-independent ATM delta 0.50:
  // entrySpot = 1795, spot drops 20 to 1775 -> PE gains +10 -> 50 + 10 = 60
  assert.equal(resolveLivePositionPrice(pos, 1775, undefined), 60);
});

test('T1 hit respects F&O lot boundaries for single-lot vs multi-lot positions', () => {
  const baseCand = {
    symbol: 'SBIN',
    name: 'SBI',
    market: 'NSE' as const,
    sector: 'Banking',
    side: 'BUY' as const,
    price: 800,
    changePct: 1.5,
    rFactor: 3.0,
    relVolume: 2.0,
    vwap: 795,
    vwapDiffPct: 0.63,
    rsi: 58,
    atr: 5,
    entryPrice: 805,
    stopLoss: 795,
    target1: 820,
    target2: 830,
    riskPerShare: 10,
    capitalRequired: 80500,
    riskAmount: 5000,
    confidence: 88,
    sectorAvgRFactor: 2.4,
    counterTrend: false,
    qualified: true,
    checks: [],
    reason: 'BUY SBIN FUT',
    instrumentType: 'FUT' as const,
    contractLabel: 'SBIN26DECFUT',
    entryBasis: 5,
    fnoAvailable: true,
  };

  // Single lot (500 qty): T1 trails SL to breakeven WITHOUT splitting the lot
  const singleLotPos = createPaperPositionFromCandidate(
    { ...baseCand, lotSize: 500, lots: 1, quantity: 500 },
    'bullish',
    1000,
  );
  const singleRes = processPaperPositionsTick(
    [singleLotPos],
    [makeStock({ symbol: 'SBIN', price: 816 })], // 816 + 5 basis = 821 >= T1 (820)
    2000,
  );
  assert.equal(singleRes.closedTrades.length, 0);
  assert.equal(singleRes.openPositions.length, 1);
  assert.equal(singleRes.openPositions[0].quantity, 500);
  assert.equal(singleRes.openPositions[0].lots, 1);
  assert.equal(singleRes.openPositions[0].t1Hit, true);
  assert.equal(singleRes.openPositions[0].stopLoss, 805);

  // Two lots (250 lot size => 500 qty): T1 books exactly 1 lot (250 qty) and leaves 1 lot open
  const twoLotPos = createPaperPositionFromCandidate(
    { ...baseCand, lotSize: 250, lots: 2, quantity: 500 },
    'bullish',
    1000,
  );
  const twoRes = processPaperPositionsTick(
    [twoLotPos],
    [makeStock({ symbol: 'SBIN', price: 816 })], // 816 + 5 = 821 >= T1 (820)
    2000,
  );
  assert.equal(twoRes.closedTrades.length, 1);
  assert.equal(twoRes.closedTrades[0].exitReason, 'T1_HIT');
  assert.equal(twoRes.closedTrades[0].quantity, 250);
  assert.equal(twoRes.closedTrades[0].lots, 1);
  assert.equal(twoRes.closedTrades[0].pnl, 3750); // (820 - 805) * 250
  assert.equal(twoRes.openPositions.length, 1);
  assert.equal(twoRes.openPositions[0].quantity, 250);
  assert.equal(twoRes.openPositions[0].lots, 1);
  assert.equal(twoRes.openPositions[0].stopLoss, 805);
  assert.equal(twoRes.openPositions[0].t1Hit, true);

  // Single-tick spike past T2 without prior T1 splits 50% at T1 and 50% at T2 on 2-lot NSE F&O
  const fnoSpikeRes = processPaperPositionsTick(
    [twoLotPos],
    [makeStock({ symbol: 'SBIN', price: 826 })], // 826 + 5 = 831 >= T2 (830)
    2000,
  );
  assert.equal(fnoSpikeRes.openPositions.length, 0);
  assert.equal(fnoSpikeRes.closedTrades.length, 2);
  assert.equal(fnoSpikeRes.closedTrades[0].exitReason, 'T1_HIT');
  assert.equal(fnoSpikeRes.closedTrades[0].quantity, 250);
  assert.equal(fnoSpikeRes.closedTrades[0].exitPrice, 820);
  assert.equal(fnoSpikeRes.closedTrades[1].exitReason, 'T2_HIT');
  assert.equal(fnoSpikeRes.closedTrades[1].quantity, 250);
  assert.equal(fnoSpikeRes.closedTrades[1].exitPrice, 830);

  // US equity 10-qty position: T1 halves margin and T1+T2 spike splits 5 + 5
  const usPos = createPaperPositionFromCandidate(
    {
      ...baseCand,
      symbol: 'NVDA',
      market: 'US',
      instrumentType: 'FUT',
      contractLabel: 'NVDA',
      entryBasis: 0,
      entryPrice: 100,
      stopLoss: 95,
      target1: 110,
      target2: 120,
      lotSize: 1,
      lots: 10,
      quantity: 10,
      capitalRequired: 1000,
    },
    'bullish',
    1000,
  );
  const usT1 = processPaperPositionsTick(
    [usPos],
    [makeStock({ symbol: 'NVDA', market: 'US', price: 111 })],
    2000,
  );
  assert.equal(usT1.closedTrades[0].quantity, 5);
  assert.equal(usT1.openPositions[0].quantity, 5);
  assert.equal(usT1.openPositions[0].stopLoss, 100);
  assert.equal(usT1.openPositions[0].marginRequired, 100);

  const usSpike = processPaperPositionsTick(
    [usPos],
    [makeStock({ symbol: 'NVDA', market: 'US', price: 122 })],
    2000,
  );
  assert.equal(usSpike.openPositions.length, 0);
  assert.equal(usSpike.closedTrades.length, 2);
  assert.equal(usSpike.closedTrades[0].exitReason, 'T1_HIT');
  assert.equal(usSpike.closedTrades[0].quantity, 5);
  assert.equal(usSpike.closedTrades[1].exitReason, 'T2_HIT');
  assert.equal(usSpike.closedTrades[1].quantity, 5);
});

