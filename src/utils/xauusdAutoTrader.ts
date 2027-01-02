import type {
  ClosedPaperTrade,
  ExitReason,
  GoldAssetQuote,
  GoldDomLevel,
  GoldNewsResponse,
  GoldOrderBook,
  MacroCalendarEvent,
  MarketBias,
  PaperPosition,
  SetupCheck,
  TradeSide,
  XauUsdResponse,
} from '../types/market.ts';
import { computeUnrealizedPnL, getTodayKey } from './autoTrader.ts';
import {
  computeGoldIntradayLevels,
  detectMacroBlackout,
  type GoldMacroLevels,
} from './goldAutoTrader.ts';
import { compactReasonNote, type ExplanationStep } from './goldGuard.ts';
import {
  TRADEIFY_25K_BALANCE,
  TRADEIFY_METALS_LEVERAGE,
  getTradeifyStageSpec,
  isTradeifyWeekendCutoff,
  type TradeifyStage,
} from './tradeifyRules.ts';

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10_000) / 10_000;
}

function roundTick(n: number, tick = 0.05): number {
  if (!Number.isFinite(n)) return 0;
  return round2(Math.round(n / tick) * tick);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export type XauLotCode = '0.01' | '0.10' | '1.00';
export type XauStrategyMode = 'auto' | 'pullback' | 'breakout' | 'dom_scalp';
export type XauSetupKind = 'PULLBACK' | 'BREAKOUT' | 'DOM_SCALP';

export interface XauUsdAutoRules {
  enabled: boolean;
  lotCode: XauLotCode; // 0.01 = 1 oz, 0.10 = 10 oz, 1.00 = 100 oz (standard FX lot)
  leverage: number; // Tradeify FX CFD Metals = 1:15
  strategyMode: XauStrategyMode;
  capital: number; // Tradeify 25K 2-Step Lite = $25,000
  riskPerTradePct: number; // Conservative 0.5% ($125 on $25K -> 8 losses cushion on $1,000 static floor)
  maxTradesPerDay: number; // Strict 2/day cap to prevent overtrading
  maxDailyLossPct: number; // Soft self-imposed guard (Official Tradeify 2-Step Lite daily loss = None)
  minSentimentScore: number; // Strict macro filter (min 25 to skip choppy noise)
  domTriggerPct: number; // e.g., 65% bid/ask imbalance threshold for DOM scalp
  eventBlackoutMin: number; // Funded enforces mandatory >=5m around High-impact USD events
  exitOnMacroFlip: boolean;
  exitOnDomFlip: boolean;
  // Tradeify FX CFD 25K 2-Step Lite rule controls
  tradeifyStage?: TradeifyStage;
  strictConfluenceOnly?: boolean; // Requires Macro + Price Trigger + DOM + DXY + Spread + Safety all passing
  maxSpreadUsd?: number; // Blocks entries when spread widens above e.g. $0.60
  cooldownMinutes?: number; // Cooldown between closed & next auto entry (default 30m)
  enforceWeekendFlat?: boolean; // Auto-flatten & block before Friday close (no weekend hold)
  softDailyLossGuard?: boolean; // Optional self-imposed daily stop (Tradeify official daily limit = None)
}

export const DEFAULT_XAU_AUTO_RULES: XauUsdAutoRules = {
  enabled: false,
  lotCode: '0.01',
  leverage: TRADEIFY_METALS_LEVERAGE, // 1:15 official Metals leverage
  strategyMode: 'auto',
  capital: TRADEIFY_25K_BALANCE, // $25,000
  riskPerTradePct: 0.5, // $125/trade risk
  maxTradesPerDay: 2,
  maxDailyLossPct: 1.0, // Soft $250/day stop to protect $1,000 static floor
  minSentimentScore: 25,
  domTriggerPct: 65,
  eventBlackoutMin: 15, // Covers mandatory ±5m in Funded + safe buffer
  exitOnMacroFlip: true,
  exitOnDomFlip: false,
  tradeifyStage: 'phase1',
  strictConfluenceOnly: true,
  maxSpreadUsd: 0.6,
  cooldownMinutes: 30,
  enforceWeekendFlat: true,
  softDailyLossGuard: false,
};

export const XAU_LOT_SPECS: Record<
  XauLotCode,
  {
    code: XauLotCode;
    label: string;
    ozPerLot: number;
    dollarPerPoint: number;
    pipValueUsd: number;
  }
> = {
  '0.01': {
    code: '0.01',
    label: '0.01 Lot (1 oz)',
    ozPerLot: 1,
    dollarPerPoint: 1,
    pipValueUsd: 0.1,
  },
  '0.10': {
    code: '0.10',
    label: '0.10 Lot (10 oz)',
    ozPerLot: 10,
    dollarPerPoint: 10,
    pipValueUsd: 1,
  },
  '1.00': {
    code: '1.00',
    label: '1.00 Lot (100 oz)',
    ozPerLot: 100,
    dollarPerPoint: 100,
    pipValueUsd: 10,
  },
};

export interface DomWallInfo {
  price: number;
  qtyOz: number;
  notionalUsd: number;
  orderCount: number | null;
  sharePct: number;
}

export interface DomWallStats {
  totalBidOz: number;
  totalAskOz: number;
  bidNotionalUsd: number;
  askNotionalUsd: number;
  buyPressurePct: number;
  bidAskRatio: number;
  microPrice: number;
  midPrice: number;
  spread: number | null;
  spreadBps: number | null;
  totalOrders: number;
  hasOrderCounts: boolean;
  strongestBidWall: DomWallInfo | null;
  strongestAskWall: DomWallInfo | null;
  domSignal: 'Strong Buy' | 'Buy Edge' | 'Balanced' | 'Sell Edge' | 'Strong Sell';
}

export interface XauUsdTradePlan {
  id: string;
  kind: XauSetupKind;
  title: string;
  subtitle: string;
  side: TradeSide;
  lotCode: XauLotCode;
  contractLabel: string;
  lotSize: number;
  lots: number;
  quantity: number; // total oz
  entryMin: number;
  entryMax: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskPerOz: number;
  rrT1: number;
  rrT2: number;
  riskAmount: number;
  marginRequired: number;
  triggered: boolean;
  qualified: boolean;
  checks: SetupCheck[];
  reason: string;
  explanationTitle: string;
  explanationSummary: string;
  explanationSteps: ExplanationStep[];
}

export interface XauUsdAutoEvaluation {
  bias: MarketBias;
  sentimentScore: number;
  levels: GoldMacroLevels | null;
  dxy: GoldAssetQuote | null;
  us10y: GoldAssetQuote | null;
  domStats: DomWallStats;
  domDivergence: string | null;
  basisVsFutures: number | null;
  macroBlackout: { active: boolean; event: MacroCalendarEvent | null; minutesAway: number | null };
  nextHighImpact: { event: MacroCalendarEvent; minutesAway: number } | null;
  macroAlignedSide: TradeSide | 'NONE';
  macroFlipAgainst: (side: TradeSide) => boolean;
  domFlipAgainst: (side: TradeSide) => boolean;
  plans: XauUsdTradePlan[];
  preferredPlan: XauUsdTradePlan | null;
}

export function isXauUsdPosition(
  pos: Pick<PaperPosition, 'symbol' | 'sector'>,
): boolean {
  return pos.symbol === 'XAUUSD' || pos.sector === 'Spot Gold FX';
}

function pickStrongestWall(levels: GoldDomLevel[], totalQty: number): DomWallInfo | null {
  if (levels.length === 0 || totalQty <= 0) return null;
  let best = levels[0];
  for (const lvl of levels) {
    if (lvl.qty > best.qty) best = lvl;
  }
  return {
    price: best.price,
    qtyOz: round4(best.qty),
    notionalUsd: Math.round(best.price * best.qty),
    orderCount: best.orderCount,
    sharePct: round2((best.qty / totalQty) * 100),
  };
}

/**
 * Computes institutional order-book metrics (microprice, bid/ask ratio, resting walls,
 * USD liquidity notional) from any 5-layer or 10-layer Gold DOM snapshot.
 */
export function computeDomWallStats(orderBook: GoldOrderBook | null): DomWallStats {
  if (!orderBook || (orderBook.bids.length === 0 && orderBook.asks.length === 0)) {
    return {
      totalBidOz: 0,
      totalAskOz: 0,
      bidNotionalUsd: 0,
      askNotionalUsd: 0,
      buyPressurePct: 50,
      bidAskRatio: 1,
      microPrice: 0,
      midPrice: orderBook?.midPrice ?? 0,
      spread: orderBook?.spread ?? null,
      spreadBps: orderBook?.spreadPct !== null && orderBook?.spreadPct !== undefined
        ? round2(orderBook.spreadPct * 100)
        : null,
      totalOrders: 0,
      hasOrderCounts: false,
      strongestBidWall: null,
      strongestAskWall: null,
      domSignal: 'Balanced',
    };
  }

  const totalBidOz = round4(orderBook.bids.reduce((s, l) => s + l.qty, 0));
  const totalAskOz = round4(orderBook.asks.reduce((s, l) => s + l.qty, 0));
  const bidNotionalUsd = Math.round(orderBook.bids.reduce((s, l) => s + l.price * l.qty, 0));
  const askNotionalUsd = Math.round(orderBook.asks.reduce((s, l) => s + l.price * l.qty, 0));
  const totalOz = totalBidOz + totalAskOz;
  const buyPressurePct = totalOz > 0 ? round2((totalBidOz / totalOz) * 100) : 50;
  const bidAskRatio =
    totalAskOz > 0 ? round2(totalBidOz / totalAskOz) : totalBidOz > 0 ? 9.99 : 1;

  const bestBid = orderBook.bids[0];
  const bestAsk = orderBook.asks[0];
  let microPrice = orderBook.midPrice;
  if (bestBid && bestAsk && bestBid.qty + bestAsk.qty > 0) {
    // Weighted microprice shifts toward the side with heavier resting demand
    microPrice = round2(
      (bestBid.price * bestAsk.qty + bestAsk.price * bestBid.qty) /
        (bestBid.qty + bestAsk.qty),
    );
  }

  let totalOrders = 0;
  let hasOrderCounts = false;
  for (const l of [...orderBook.bids, ...orderBook.asks]) {
    if (typeof l.orderCount === 'number' && Number.isFinite(l.orderCount)) {
      totalOrders += l.orderCount;
      hasOrderCounts = true;
    }
  }

  let domSignal: DomWallStats['domSignal'] = 'Balanced';
  if (buyPressurePct >= 62) domSignal = 'Strong Buy';
  else if (buyPressurePct >= 54) domSignal = 'Buy Edge';
  else if (buyPressurePct <= 38) domSignal = 'Strong Sell';
  else if (buyPressurePct <= 46) domSignal = 'Sell Edge';

  return {
    totalBidOz,
    totalAskOz,
    bidNotionalUsd,
    askNotionalUsd,
    buyPressurePct,
    bidAskRatio,
    microPrice,
    midPrice: orderBook.midPrice,
    spread: orderBook.spread,
    spreadBps: orderBook.spreadPct !== null ? round2(orderBook.spreadPct * 100) : null,
    totalOrders,
    hasOrderCounts,
    strongestBidWall: pickStrongestWall(orderBook.bids, totalBidOz),
    strongestAskWall: pickStrongestWall(orderBook.asks, totalAskOz),
    domSignal,
  };
}

function sizeXauPosition(
  spotPrice: number,
  riskPerOz: number,
  rules: XauUsdAutoRules,
  riskScale = 1,
): {
  lotCode: XauLotCode;
  contractLabel: string;
  lotSize: number;
  lots: number;
  quantity: number;
  riskAmount: number;
  marginRequired: number;
} {
  const spec = XAU_LOT_SPECS[rules.lotCode] ?? XAU_LOT_SPECS['0.10'];
  const leverage = clamp(Number(rules.leverage) || 100, 1, 500);
  const riskBudget = Math.max(0, (rules.capital * rules.riskPerTradePct * riskScale) / 100);
  const riskPerUnit = Math.max(0.5, riskPerOz * spec.ozPerLot);
  const marginPerUnit = Math.max(10, (spotPrice * spec.ozPerLot) / leverage);
  const maxByRisk = Math.floor(riskBudget / riskPerUnit);
  const maxByMargin = Math.floor(Math.max(0, rules.capital * 0.75) / marginPerUnit);
  const lots = Math.max(1, Math.min(Math.max(1, maxByRisk), Math.max(1, maxByMargin)));
  const quantity = lots * spec.ozPerLot;
  const lotDisp = (quantity / 100).toFixed(2);
  return {
    lotCode: spec.code,
    contractLabel: `XAUUSD ${lotDisp} Lot (${quantity} oz)`,
    lotSize: spec.ozPerLot,
    lots,
    quantity,
    riskAmount: round2(riskPerOz * quantity),
    marginRequired: round2((spotPrice * quantity) / leverage),
  };
}

/**
 * Pure XAUUSD Spot Auto-Pilot evaluator combining:
 * - Institutional Swissquote Spot XAU/USD BBO
 * - 10-layer live DOM order book (pressure %, resting walls, microprice)
 * - 5m intraday structure (Pullback shelf, Day High/Low Breakout/Breakdown)
 * - Macro Sentiment (DXY, US10Y, Silver/GDX, VIX, News) & USD Event Blackout Guard
 */
export function evaluateXauUsdAutoPilot(
  data: XauUsdResponse | null,
  newsData: GoldNewsResponse | null,
  rules: XauUsdAutoRules,
  nowMs = Date.now(),
): XauUsdAutoEvaluation {
  const calendar = newsData?.calendar ?? [];
  const stageSpec = getTradeifyStageSpec(rules.tradeifyStage ?? 'phase1');
  // Funded stage mandates >= ±5m news restriction; eval stages respect user buffer (0 disables)
  const effectiveBlackoutMin = stageSpec.newsTradingAllowed
    ? Math.max(0, rules.eventBlackoutMin ?? 0)
    : Math.max(stageSpec.newsBlackoutMinutes, rules.eventBlackoutMin ?? 5);
  const { macroBlackout, nextHighImpact } = detectMacroBlackout(
    calendar,
    effectiveBlackoutMin,
    nowMs,
  );
  const weekendCutoff =
    rules.enforceWeekendFlat === false
      ? { blockNewEntries: false, forceFlatten: false, reason: null }
      : isTradeifyWeekendCutoff(nowMs);
  const maxSpreadUsd = Math.max(0.1, rules.maxSpreadUsd ?? 0.6);

  const domStats = computeDomWallStats(data?.orderBook ?? null);
  const dxy = data?.relatedAssets.find((a) => a.symbol === 'DX-Y.NYB') ?? null;
  const us10y = data?.relatedAssets.find((a) => a.symbol === '^TNX') ?? null;
  const score = data?.sentiment.score ?? 0;
  const minScore = Math.max(1, rules.minSentimentScore);
  const bias: MarketBias =
    score >= minScore ? 'bullish' : score <= -minScore ? 'bearish' : 'neutral';
  const macroAlignedSide: TradeSide | 'NONE' =
    bias === 'bullish' ? 'BUY' : bias === 'bearish' ? 'SELL' : 'NONE';

  const macroFlipAgainst = (side: TradeSide): boolean => {
    if (!dxy || !us10y) return false;
    if (side === 'SELL') return dxy.changePct <= -0.05 && us10y.changePct <= -0.05;
    return dxy.changePct >= 0.05 && us10y.changePct >= 0.05;
  };

  const domFlipAgainst = (side: TradeSide): boolean => {
    if (domStats.totalBidOz + domStats.totalAskOz <= 0) return false;
    if (side === 'BUY') return domStats.buyPressurePct <= 32;
    return domStats.buyPressurePct >= 68;
  };

  let domDivergence: string | null = null;
  if (bias === 'bearish' && domStats.buyPressurePct >= 56) {
    domDivergence = `DOM shows ${domStats.buyPressurePct.toFixed(1)}% bid support — watch for absorption before shorting lows.`;
  } else if (bias === 'bullish' && domStats.buyPressurePct <= 44) {
    domDivergence = `DOM shows ${(100 - domStats.buyPressurePct).toFixed(1)}% ask pressure — prefer pullback entries over chasing highs.`;
  }

  const spot = data?.spot ?? null;
  if (!spot || !data) {
    return {
      bias,
      sentimentScore: score,
      levels: null,
      dxy,
      us10y,
      domStats,
      domDivergence,
      basisVsFutures: data?.basisVsFutures ?? null,
      macroBlackout,
      nextHighImpact,
      macroAlignedSide,
      macroFlipAgainst,
      domFlipAgainst,
      plans: [],
      preferredPlan: null,
    };
  }

  const spotAsAsset: GoldAssetQuote = {
    symbol: 'XAUUSD',
    label: 'Spot Gold / US Dollar',
    shortLabel: 'XAU/USD',
    price: spot.price,
    prevClose: spot.prevClose,
    change: spot.change,
    changePct: spot.changePct,
    dayHigh: spot.dayHigh,
    dayLow: spot.dayLow,
    unit: '$',
    relation: 'positive',
    goldImpact: spot.changePct >= 0 ? 'bullish' : 'bearish',
    sparkline: [],
  };

  const levels = computeGoldIntradayLevels(spotAsAsset, data.candles);
  const minRisk = Math.max(4.5, roundTick(levels.avg5mMove * 3.0));
  const maxRisk = Math.max(15, roundTick(levels.dayRange * 0.35));
  const buffer = Math.max(0.6, roundTick(levels.avg5mMove * 0.45));
  const domThresh = clamp(rules.domTriggerPct || 60, 52, 85);

  const dxySupports = (side: TradeSide) =>
    !dxy ? false : side === 'SELL' ? dxy.changePct > 0 : dxy.changePct < 0;
  const domSupports = (side: TradeSide) => {
    if (domStats.totalBidOz + domStats.totalAskOz <= 0) return false;
    return side === 'BUY' ? domStats.buyPressurePct >= 52 : domStats.buyPressurePct <= 48;
  };
  const domScalpTriggered = (side: TradeSide) => {
    if (domStats.totalBidOz + domStats.totalAskOz <= 0) return false;
    return side === 'BUY'
      ? domStats.buyPressurePct >= domThresh
      : domStats.buyPressurePct <= 100 - domThresh;
  };

  const buildChecks = (
    side: TradeSide,
    triggerPassed: boolean,
    triggerDetail: string,
    isDomScalp = false,
  ): SetupCheck[] => [
    {
      label: isDomScalp ? 'DOM Surge' : 'Macro Bias',
      passed: isDomScalp
        ? domScalpTriggered(side)
        : bias !== 'neutral' && side === macroAlignedSide,
      detail: isDomScalp
        ? `${domStats.buyPressurePct.toFixed(1)}% Bid (need ${side === 'BUY' ? `≥${domThresh}` : `≤${100 - domThresh}`}%)`
        : bias === 'neutral'
          ? `Score ${score} (need ±${minScore})`
          : `Score ${score >= 0 ? '+' : ''}${score} (${bias.toUpperCase()})`,
    },
    {
      label: 'Price Trigger',
      passed: triggerPassed,
      detail: triggerDetail,
    },
    {
      label: 'DOM Align',
      passed: domSupports(side),
      detail: `${domStats.buyPressurePct.toFixed(1)}% Bid / ${(100 - domStats.buyPressurePct).toFixed(1)}% Ask`,
    },
    {
      label: 'DXY Align',
      passed: dxySupports(side),
      detail: dxy ? `DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%` : 'DXY n/a',
    },
    {
      label: 'Event Clear',
      passed: !macroBlackout.active,
      detail: macroBlackout.active
        ? `${macroBlackout.event?.title ?? 'USD Event'} in ${macroBlackout.minutesAway}m`
        : nextHighImpact
          ? `Next: ${nextHighImpact.event.title}`
          : 'No USD blackout',
    },
  ];

  const makePlan = (opts: {
    id: string;
    kind: XauSetupKind;
    title: string;
    subtitle: string;
    side: TradeSide;
    entryMin: number;
    entryMax: number;
    entryPrice: number;
    rawStop: number;
    rrT1: number;
    rrT2: number;
    riskScale?: number;
    triggered: boolean;
    triggerDetail: string;
    requireMacro?: boolean;
  }): XauUsdTradePlan => {
    const rawRisk = Math.abs(opts.rawStop - opts.entryPrice);
    const localMin = opts.kind === 'DOM_SCALP' ? Math.max(3.5, minRisk * 0.75) : minRisk;
    const riskPerOz = roundTick(clamp(rawRisk, localMin, maxRisk));
    const stopLoss = roundTick(
      opts.side === 'SELL' ? opts.entryPrice + riskPerOz : opts.entryPrice - riskPerOz,
    );
    const target1 = roundTick(
      opts.side === 'SELL'
        ? opts.entryPrice - riskPerOz * opts.rrT1
        : opts.entryPrice + riskPerOz * opts.rrT1,
    );
    const target2 = roundTick(
      opts.side === 'SELL'
        ? opts.entryPrice - riskPerOz * opts.rrT2
        : opts.entryPrice + riskPerOz * opts.rrT2,
    );
    const sizing = sizeXauPosition(opts.entryPrice, riskPerOz, rules, opts.riskScale ?? 1);
    const isDomScalp = opts.kind === 'DOM_SCALP';
    const domOpposesMacro =
      isDomScalp && bias !== 'neutral' && opts.side !== macroAlignedSide;
    const checks = buildChecks(opts.side, opts.triggered, opts.triggerDetail, isDomScalp);
    if (domOpposesMacro) {
      checks[0] = {
        label: 'Direction Lock',
        passed: false,
        detail: `DOM ${opts.side} opposes ${bias.toUpperCase()} macro (${score >= 0 ? '+' : ''}${score})`,
      };
    }
    const spreadWide = Number.isFinite(spot.spread) && spot.spread > maxSpreadUsd;
    const strictConfluence = rules.strictConfluenceOnly !== false;
    const domAligned = checks[2].passed;
    const dxyAligned = checks[3].passed;
    const coreGate = isDomScalp
      ? checks[0].passed &&
        !domOpposesMacro &&
        (rules.strategyMode === 'dom_scalp' || domScalpTriggered(opts.side))
      : bias !== 'neutral' && opts.side === macroAlignedSide;
    const confluenceGate = strictConfluence ? domAligned && dxyAligned : true;
    const qualified =
      coreGate &&
      confluenceGate &&
      opts.triggered &&
      !macroBlackout.active &&
      !domOpposesMacro &&
      !spreadWide &&
      !weekendCutoff.blockNewEntries;
    const firstFailed = spreadWide
      ? { label: 'Spread Guard', detail: `$${spot.spread.toFixed(2)} > $${maxSpreadUsd.toFixed(2)} max` }
      : weekendCutoff.blockNewEntries
        ? { label: 'Weekend Cutoff', detail: weekendCutoff.reason ?? 'No weekend hold' }
        : checks.find((c) => !c.passed);

    const macroText = dxy || us10y
      ? `Macro ${bias.toUpperCase()} (${score >= 0 ? '+' : ''}${score}${dxy ? `, DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%` : ''}${us10y ? `, US10Y ${us10y.changePct >= 0 ? '+' : ''}${us10y.changePct.toFixed(2)}%` : ''})`
      : `Macro ${bias.toUpperCase()} (${score >= 0 ? '+' : ''}${score})`;

    const domWallRef =
      opts.side === 'BUY' ? domStats.strongestBidWall : domStats.strongestAskWall;
    const domText =
      domStats.totalBidOz + domStats.totalAskOz > 0
        ? `${domStats.buyPressurePct.toFixed(1)}% Bid / ${(100 - domStats.buyPressurePct).toFixed(1)}% Ask (${domStats.domSignal}${domWallRef ? `, ${opts.side === 'BUY' ? 'Bid' : 'Ask'} wall $${domWallRef.price.toFixed(2)}` : ''})`
        : 'Order book unavailable';

    const explanationSteps: ExplanationStep[] = [
      {
        factor: 'Macro Bias',
        status: domOpposesMacro
          ? 'fail'
          : bias === 'neutral'
            ? 'warn'
            : opts.side === macroAlignedSide
              ? 'pass'
              : 'warn',
        detail: domOpposesMacro
          ? `Blocked: DOM favors ${opts.side}, but macro bias is ${bias.toUpperCase()} (${score >= 0 ? '+' : ''}${score}). Avoiding counter-trend flip.`
          : bias === 'neutral'
            ? `Neutral macro score (${score >= 0 ? '+' : ''}${score}, need ±${minScore}).${dxy ? ` DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%.` : ''}`
            : `${macroText} aligns with ${opts.side}.`,
      },
      {
        factor: 'Price Structure',
        status: opts.triggered ? 'pass' : 'fail',
        detail: opts.triggerDetail,
      },
      {
        factor: '10L DOM Flow',
        status: domSupports(opts.side) ? 'pass' : 'warn',
        detail: domText,
      },
      {
        factor: 'Risk & Exit Plan',
        status: 'pass',
        detail: `Entry $${roundTick(opts.entryPrice).toFixed(2)} · SL $${stopLoss.toFixed(2)} (risk $${sizing.riskAmount.toFixed(0)}) · T1 $${target1.toFixed(2)} (cut 50% & SL→Cost) · T2 $${target2.toFixed(2)} (${opts.rrT2}R).`,
      },
      {
        factor: 'Safety Guards',
        status: macroBlackout.active || spreadWide || weekendCutoff.blockNewEntries ? 'fail' : 'pass',
        detail: macroBlackout.active
          ? `Paused for ${macroBlackout.event?.title ?? 'High-impact USD event'} (${macroBlackout.minutesAway}m).`
          : weekendCutoff.blockNewEntries
            ? weekendCutoff.reason ?? 'Tradeify Friday cutoff active (no weekend hold).'
            : spreadWide
              ? `Blocked: spread $${spot.spread.toFixed(2)} exceeds $${maxSpreadUsd.toFixed(2)} max.`
              : `Tradeify ${stageSpec.shortLabel} clear · Spread $${spot.spread.toFixed(2)} · 1-dir lock active.`,
      },
    ];

    const explanationTitle = qualified
      ? `Why ${opts.side} XAUUSD · ${opts.title}`
      : `${opts.side} ${opts.title} · ${domOpposesMacro ? 'Blocked (Bias Conflict)' : 'Waiting'}`;

    const explanationSummary = qualified
      ? `${opts.side} triggered on ${opts.title} at $${roundTick(opts.entryPrice).toFixed(2)}: ${macroText}, ${opts.triggerDetail}, and DOM reads ${domStats.buyPressurePct.toFixed(1)}% Bid. Risk $${sizing.riskAmount.toFixed(0)} with SL $${stopLoss.toFixed(2)}, 50% booked at T1 $${target1.toFixed(2)} (SL moved to cost), runner to T2 $${target2.toFixed(2)}.`
      : domOpposesMacro
        ? `Entry blocked because DOM leans ${opts.side} (${domStats.buyPressurePct.toFixed(1)}% Bid) while macro bias is ${bias.toUpperCase()} (${score >= 0 ? '+' : ''}${score}). Auto-Pilot refuses to flip opposite to the prevailing Gold direction.`
        : `Not triggered yet — waiting on ${firstFailed?.label ?? 'Trigger'} (${firstFailed?.detail ?? ''}). ${macroText}.`;

    const reason = qualified
      ? compactReasonNote(
          `${opts.side} ${opts.title}: Score ${score >= 0 ? '+' : ''}${score} (${bias.toUpperCase()})${dxy ? `, DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%` : ''} · ${opts.triggerDetail} · DOM ${domStats.buyPressurePct.toFixed(0)}% Bid · SL $${stopLoss.toFixed(2)} / T1 $${target1.toFixed(2)} / T2 $${target2.toFixed(2)}`,
        )
      : compactReasonNote(
          domOpposesMacro
            ? `Blocked: DOM ${opts.side} conflicts with ${bias.toUpperCase()} bias (${score >= 0 ? '+' : ''}${score})`
            : `Waiting: ${firstFailed?.label ?? 'Trigger'} (${firstFailed?.detail ?? ''})`,
        );

    return {
      id: opts.id,
      kind: opts.kind,
      title: opts.title,
      subtitle: opts.subtitle,
      side: opts.side,
      ...sizing,
      entryMin: roundTick(Math.min(opts.entryMin, opts.entryMax)),
      entryMax: roundTick(Math.max(opts.entryMin, opts.entryMax)),
      entryPrice: roundTick(opts.entryPrice),
      stopLoss,
      target1,
      target2,
      riskPerOz,
      rrT1: opts.rrT1,
      rrT2: opts.rrT2,
      triggered: opts.triggered,
      qualified,
      checks,
      reason,
      explanationTitle,
      explanationSummary,
      explanationSteps,
    };
  };

  // Setup 1: 5m Liquidity Pullback (with macro bias)
  const pbSide: TradeSide = bias === 'bullish' ? 'BUY' : 'SELL';
  const pbEntryMin =
    pbSide === 'SELL'
      ? Math.max(levels.shelfLow, levels.price + 0.4)
      : Math.min(levels.shelfHigh, levels.price - 0.4);
  const pbEntryMax =
    pbSide === 'SELL'
      ? Math.max(pbEntryMin + 2.5, levels.shelfHigh)
      : Math.min(pbEntryMin - 2.5, levels.shelfLow);
  const pbTriggered =
    pbSide === 'SELL'
      ? levels.price >= levels.shelfLow && levels.price <= levels.shelfHigh + buffer
      : levels.price <= levels.shelfHigh && levels.price >= levels.shelfLow - buffer;
  const pbEntry = pbTriggered
    ? levels.price
    : roundTick((levels.shelfLow + levels.shelfHigh) / 2);
  const pbPlan = makePlan({
    id: 'xau-pullback',
    kind: 'PULLBACK',
    title: pbSide === 'SELL' ? 'Pullback Short' : 'Pullback Long',
    subtitle: '5m supply/demand shelf retest',
    side: pbSide,
    entryMin: pbEntryMin,
    entryMax: pbEntryMax,
    entryPrice: pbEntry,
    rawStop: pbSide === 'SELL' ? levels.swingHigh + buffer : levels.swingLow - buffer,
    rrT1: 1.4,
    rrT2: 2.5,
    triggered: pbTriggered,
    triggerDetail: pbTriggered
      ? `In shelf $${roundTick(Math.min(pbEntryMin, pbEntryMax)).toFixed(2)}–$${roundTick(Math.max(pbEntryMin, pbEntryMax)).toFixed(2)}`
      : `Spot $${levels.price.toFixed(2)} outside shelf`,
  });

  // Setup 2: Day High / Day Low Breakout or Breakdown
  const brSide: TradeSide = bias === 'bullish' ? 'BUY' : 'SELL';
  const brTrigger = brSide === 'SELL' ? roundTick(levels.dayLow - 0.4) : roundTick(levels.dayHigh + 0.4);
  const brPriorTrigger =
    brSide === 'SELL' ? roundTick(levels.priorLow - 0.4) : roundTick(levels.priorHigh + 0.4);
  const brTriggered =
    brSide === 'SELL'
      ? levels.price <= brTrigger ||
        (levels.price <= roundTick(levels.dayLow + 0.1) && levels.price <= brPriorTrigger)
      : levels.price >= brTrigger ||
        (levels.price >= roundTick(levels.dayHigh - 0.1) && levels.price >= brPriorTrigger);
  const brPlan = makePlan({
    id: 'xau-breakout',
    kind: 'BREAKOUT',
    title: brSide === 'SELL' ? 'Breakdown Short' : 'Breakout Long',
    subtitle:
      brSide === 'SELL'
        ? `Break below day low ($${levels.dayLow.toFixed(2)})`
        : `Break above day high ($${levels.dayHigh.toFixed(2)})`,
    side: brSide,
    entryMin: brSide === 'SELL' ? brTrigger - 1.2 : brTrigger,
    entryMax: brSide === 'SELL' ? brTrigger : brTrigger + 1.2,
    entryPrice: brTriggered ? levels.price : brTrigger,
    rawStop: brSide === 'SELL' ? levels.shelfHigh + buffer : levels.shelfLow - buffer,
    rrT1: 1.3,
    rrT2: 2.4,
    triggered: brTriggered,
    triggerDetail: brTriggered
      ? `Cleared $${(brSide === 'SELL' ? Math.max(brTrigger, brPriorTrigger) : Math.min(brTrigger, brPriorTrigger)).toFixed(2)}`
      : `Needs ${brSide === 'SELL' ? '≤' : '≥'} $${brTrigger.toFixed(2)}`,
  });

  // Intraday & Swing trades only — DOM scalp entries are excluded
  const plans = [pbPlan, brPlan];
  let preferredPlan: XauUsdTradePlan | null = null;
  if (rules.strategyMode === 'pullback') {
    preferredPlan = pbPlan;
  } else if (rules.strategyMode === 'breakout') {
    preferredPlan = brPlan;
  } else {
    // Auto (including any legacy 'dom_scalp' saved value) strictly follows Intraday/Swing Pullback & Breakout
    preferredPlan =
      plans.find(
        (p) =>
          p.qualified &&
          (macroAlignedSide === 'NONE' || p.side === macroAlignedSide),
      ) ?? pbPlan;
  }

  return {
    bias,
    sentimentScore: score,
    levels,
    dxy,
    us10y,
    domStats,
    domDivergence,
    basisVsFutures: data.basisVsFutures,
    macroBlackout,
    nextHighImpact,
    macroAlignedSide,
    macroFlipAgainst,
    domFlipAgainst,
    plans,
    preferredPlan,
  };
}

/**
 * Converts an XAUUSD trade plan into a Firestore-safe PaperPosition
 * (market: 'US', instrumentType: 'FUT', sector: 'Spot Gold FX' — passes existing firestore.rules).
 */
export function createXauUsdPositionFromPlan(
  plan: XauUsdTradePlan,
  bias: MarketBias,
  nowMs = Date.now(),
): PaperPosition {
  return {
    id: `pos-xauusd-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    symbol: 'XAUUSD',
    market: 'US',
    sector: 'Spot Gold FX',
    side: plan.side,
    quantity: plan.quantity,
    initialQuantity: plan.quantity,
    entryPrice: plan.entryPrice,
    currentPrice: plan.entryPrice,
    stopLoss: plan.stopLoss,
    target1: plan.target1,
    target2: plan.target2,
    t1Hit: false,
    rFactorAtEntry: 0,
    relVolumeAtEntry: 0,
    biasAtEntry: bias,
    counterTrend: plan.kind === 'DOM_SCALP',
    openedAt: nowMs,
    unrealizedPnL: 0,
    realizedPnL: 0,
    reason: plan.reason,
    instrumentType: 'FUT',
    contractLabel: plan.contractLabel,
    lotSize: plan.lotSize,
    lots: plan.lots,
    expiry: '',
    strike: 0,
    marginRequired: plan.marginRequired,
    entryBasis: 0,
  };
}

export interface XauUsdTickResult {
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  events: { symbol: string; market: 'US'; message: string; reason: ExitReason }[];
}

export function processXauUsdPaperTick(
  openPositions: PaperPosition[],
  liveSpotPrice: number,
  macroFlipAgainst: ((side: TradeSide) => boolean) | null,
  domFlipAgainst: ((side: TradeSide) => boolean) | null,
  rules: XauUsdAutoRules,
  nowMs = Date.now(),
): XauUsdTickResult {
  const nextOpen: PaperPosition[] = [];
  const newlyClosed: ClosedPaperTrade[] = [];
  const events: XauUsdTickResult['events'] = [];

  if (!Number.isFinite(liveSpotPrice) || liveSpotPrice <= 0) {
    return { openPositions, closedTrades: newlyClosed, events };
  }
  const price = round2(liveSpotPrice);

  for (const pos of openPositions) {
    if (!isXauUsdPosition(pos)) {
      nextOpen.push(pos);
      continue;
    }

    const isBuy = pos.side === 'BUY';
    const baseLotDisp = (pos.quantity / 100).toFixed(2);
    const label = pos.contractLabel || `XAUUSD ${baseLotDisp} Lot (${pos.quantity} oz)`;
    const lotSize = Math.max(1, pos.lotSize ?? 10);
    const currentLots = Math.max(1, Math.round(pos.quantity / lotSize));

    const formatXauLabel = (qtyOz: number): string => {
      const q = round2(qtyOz);
      return `XAUUSD ${(q / 100).toFixed(2)} Lot (${q} oz)`;
    };

    const buildClosed = (
      exitPrice: number,
      qty: number,
      lotsCount: number,
      exitReason: ExitReason,
      note: string,
      suffix: string,
      overrideLabel?: string,
    ): ClosedPaperTrade => {
      const cleanQty = round2(qty);
      const pnl = computeUnrealizedPnL(
        { side: pos.side, entryPrice: pos.entryPrice, quantity: cleanQty },
        exitPrice,
      );
      const pnlPct = round2(
        ((isBuy ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) /
          Math.max(pos.entryPrice, 0.01)) *
          100,
      );
      return {
        id: `close-${pos.id}-${suffix}-${nowMs}`,
        symbol: 'XAUUSD',
        market: 'US',
        sector: 'Spot Gold FX',
        side: pos.side,
        quantity: cleanQty,
        entryPrice: pos.entryPrice,
        exitPrice,
        pnl,
        pnlPct,
        exitReason,
        biasAtEntry: pos.biasAtEntry,
        openedAt: pos.openedAt,
        closedAt: nowMs,
        note,
        instrumentType: 'FUT',
        contractLabel: overrideLabel ?? formatXauLabel(cleanQty),
        lotSize,
        lots: Math.max(1, lotsCount),
        expiry: '',
        strike: 0,
      };
    };

    // 1. Stop Loss priority
    const slHit = isBuy ? price <= pos.stopLoss : price >= pos.stopLoss;
    if (slHit) {
      const exitPrice = round2(pos.stopLoss);
      const trade = buildClosed(
        exitPrice,
        pos.quantity,
        currentLots,
        'SL_HIT',
        pos.t1Hit ? 'Cost SL hit after T1' : 'XAUUSD Stop Loss hit',
        'sl',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: 'XAUUSD',
        market: 'US',
        reason: 'SL_HIT',
        message: `XAUUSD Auto Exit (SL) ${pos.side} ${label} @ $${exitPrice.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // Helper for 50% TP1 partial cut (works for 0.01L/0.10L/1.00L single or multi-unit positions)
    const bookQty = pos.quantity >= 0.02 ? round2(pos.quantity * 0.5) : 0;
    const remainQty = round2(pos.quantity - bookQty);

    // 2. Target 2 reached: if T1 was not yet booked, book 50% at T1 and 50% at T2
    const t2Hit = isBuy ? price >= pos.target2 : price <= pos.target2;
    if (t2Hit) {
      const exitPrice2 = round2(pos.target2);
      if (!pos.t1Hit && bookQty > 0 && remainQty > 0) {
        const exitPrice1 = round2(pos.target1);
        const bookLots = Math.max(1, Math.round(bookQty / lotSize));
        const remLots = Math.max(1, Math.round(remainQty / lotSize));
        const t1Trade = buildClosed(
          exitPrice1,
          bookQty,
          bookLots,
          'T1_HIT',
          `Booked 50% (${bookQty} oz) at T1 · SL at Cost`,
          't1',
        );
        const t2Trade = buildClosed(
          exitPrice2,
          remainQty,
          remLots,
          'T2_HIT',
          `XAUUSD Target 2 reached on remaining ${remainQty} oz`,
          't2',
        );
        newlyClosed.push(t1Trade, t2Trade);
        const combinedPnl = round2(t1Trade.pnl + t2Trade.pnl);
        events.push({
          symbol: 'XAUUSD',
          market: 'US',
          reason: 'T2_HIT',
          message: `XAUUSD Auto Exit (T1+T2) ${pos.side} ${label} · T1 $${exitPrice1.toFixed(2)} + T2 $${exitPrice2.toFixed(2)} (+$${combinedPnl.toFixed(2)})`,
        });
        continue;
      }

      const trade = buildClosed(
        exitPrice2,
        pos.quantity,
        currentLots,
        'T2_HIT',
        'XAUUSD Target 2 reached',
        't2',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: 'XAUUSD',
        market: 'US',
        reason: 'T2_HIT',
        message: `XAUUSD Auto Exit (T2) ${pos.side} ${label} @ $${exitPrice2.toFixed(2)} (+$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 2b. Tradeify FX Friday close / weekend auto-flatten (no weekend holding allowed)
    if (rules.enforceWeekendFlat !== false && isTradeifyWeekendCutoff(nowMs).forceFlatten) {
      const trade = buildClosed(
        price,
        pos.quantity,
        currentLots,
        'BIAS_REVERSAL',
        'Tradeify Friday cutoff — auto-flat before weekend close',
        'wknd',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: 'XAUUSD',
        market: 'US',
        reason: 'BIAS_REVERSAL',
        message: `Tradeify Weekend Guard: Auto-closed ${pos.side} ${label} @ $${price.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 3. Optional Macro Flip Exit
    if (
      rules.exitOnMacroFlip &&
      !pos.counterTrend &&
      macroFlipAgainst &&
      macroFlipAgainst(pos.side)
    ) {
      const trade = buildClosed(
        price,
        pos.quantity,
        currentLots,
        'BIAS_REVERSAL',
        'Both DXY & US10Y reversed against XAUUSD',
        'flip',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: 'XAUUSD',
        market: 'US',
        reason: 'BIAS_REVERSAL',
        message: `XAUUSD Macro Flip Exit ${pos.side} ${label} @ $${price.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 4. Optional DOM Flip Exit
    if (rules.exitOnDomFlip && domFlipAgainst && domFlipAgainst(pos.side)) {
      const trade = buildClosed(
        price,
        pos.quantity,
        currentLots,
        'BIAS_REVERSAL',
        'Order-book imbalance flipped strongly against trade',
        'domflip',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: 'XAUUSD',
        market: 'US',
        reason: 'BIAS_REVERSAL',
        message: `XAUUSD DOM Flip Exit ${pos.side} ${label} @ $${price.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 5. Target 1: cut 50% quantity, keep rest open to T2, move SL to entry cost
    const t1Hit = !pos.t1Hit && (isBuy ? price >= pos.target1 : price <= pos.target1);
    if (t1Hit) {
      const exitPrice = round2(pos.target1);
      const bookLots = Math.max(1, Math.round(bookQty / lotSize));
      const remainLots = Math.max(1, Math.round(remainQty / lotSize));
      let partialPnl = 0;

      if (bookQty > 0) {
        const trade = buildClosed(
          exitPrice,
          bookQty,
          bookLots,
          'T1_HIT',
          `Booked 50% (${bookQty} oz) at T1 · SL at Cost`,
          't1',
        );
        partialPnl = trade.pnl;
        newlyClosed.push(trade);
      }

      const ratio = pos.quantity > 0 ? remainQty / pos.quantity : 0.5;
      nextOpen.push({
        ...pos,
        quantity: remainQty,
        lots: remainLots,
        contractLabel: formatXauLabel(remainQty),
        marginRequired:
          pos.marginRequired !== undefined ? round2(pos.marginRequired * ratio) : undefined,
        currentPrice: price,
        stopLoss: pos.entryPrice,
        t1Hit: true,
        realizedPnL: round2(pos.realizedPnL + partialPnl),
        unrealizedPnL: computeUnrealizedPnL(
          { side: pos.side, entryPrice: pos.entryPrice, quantity: remainQty },
          price,
        ),
      });
      events.push({
        symbol: 'XAUUSD',
        market: 'US',
        reason: 'T1_HIT',
        message:
          bookQty > 0
            ? `XAUUSD T1 Hit ${formatXauLabel(bookQty)} @ $${exitPrice.toFixed(2)} (+$${partialPnl.toFixed(2)}) · SL at Cost`
            : `XAUUSD T1 Hit ${label} @ $${exitPrice.toFixed(2)} · SL at Cost`,
      });
      continue;
    }

    // Still open — update live MTM
    nextOpen.push({
      ...pos,
      currentPrice: price,
      unrealizedPnL: computeUnrealizedPnL(pos, price),
    });
  }

  return { openPositions: nextOpen, closedTrades: newlyClosed, events };
}

export function computeXauUsdDailyStats(
  openPositions: PaperPosition[],
  closedTrades: ClosedPaperTrade[],
  dayKey = getTodayKey(),
): {
  tradesTaken: number;
  realized: number;
  unrealized: number;
  total: number;
  winRate: number;
  openCount: number;
} {
  const xauOpen = openPositions.filter(isXauUsdPosition);
  const xauClosedToday = closedTrades.filter(
    (t) => isXauUsdPosition(t) && getTodayKey(t.closedAt) === dayKey,
  );
  const seen = new Set<string>();
  for (const p of xauOpen) {
    if (getTodayKey(p.openedAt) === dayKey) seen.add(`${p.symbol}:${p.side}:${p.openedAt}`);
  }
  for (const t of closedTrades) {
    if (isXauUsdPosition(t) && getTodayKey(t.openedAt) === dayKey) {
      seen.add(`${t.symbol}:${t.side}:${t.openedAt}`);
    }
  }
  const realized = round2(xauClosedToday.reduce((s, t) => s + t.pnl, 0));
  const unrealized = round2(xauOpen.reduce((s, p) => s + p.unrealizedPnL, 0));
  const wins = xauClosedToday.filter((t) => t.pnl > 0).length;
  return {
    tradesTaken: seen.size,
    realized,
    unrealized,
    total: round2(realized + unrealized),
    winRate: xauClosedToday.length > 0 ? Math.round((wins / xauClosedToday.length) * 100) : 0,
    openCount: xauOpen.length,
  };
}

export function buildXauUsdBrokerTicket(plan: XauUsdTradePlan): string {
  return [
    `${plan.side} ${plan.contractLabel} (Spot FX XAU/USD)`,
    `Setup: ${plan.title} (${plan.subtitle})`,
    `Volume: ${(plan.quantity / 100).toFixed(2)} lots (${plan.quantity} oz) | Entry: $${plan.entryPrice.toFixed(2)}`,
    `Est. Margin: $${plan.marginRequired.toLocaleString('en-US')} | Stop Loss: $${plan.stopLoss.toFixed(2)} (Risk: $${plan.riskAmount.toFixed(2)})`,
    `Target 1: $${plan.target1.toFixed(2)} (${plan.rrT1}R) | Target 2: $${plan.target2.toFixed(2)} (${plan.rrT2}R)`,
  ].join('\n');
}

function csvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportXauUsdTradesCsv(trades: ClosedPaperTrade[]): string {
  const header = [
    'Closed At',
    'Opened At',
    'Volume',
    'Side',
    'Ounces',
    'Entry ($)',
    'Exit ($)',
    'P&L ($)',
    'P&L (%)',
    'Exit Reason',
    'Bias At Entry',
    'Note',
  ];
  const onlyXau = trades.filter(isXauUsdPosition);
  const rows = onlyXau.map((t) => [
    new Date(t.closedAt).toISOString(),
    new Date(t.openedAt).toISOString(),
    t.contractLabel || `XAUUSD ${(t.quantity / 100).toFixed(2)} Lot`,
    t.side,
    t.quantity,
    t.entryPrice.toFixed(2),
    t.exitPrice.toFixed(2),
    t.pnl.toFixed(2),
    t.pnlPct.toFixed(2),
    t.exitReason,
    t.biasAtEntry,
    t.note || '',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
