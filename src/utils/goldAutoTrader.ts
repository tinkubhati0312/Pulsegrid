import type {
  ClosedPaperTrade,
  ExitReason,
  GoldAssetQuote,
  GoldDeskResponse,
  GoldIntradayPoint,
  GoldNewsResponse,
  MacroCalendarEvent,
  MarketBias,
  PaperPosition,
  SetupCheck,
  TradeSide,
} from '../types/market.ts';
import { computeUnrealizedPnL, getTodayKey } from './autoTrader.ts';
import { compactReasonNote, type ExplanationStep } from './goldGuard.ts';

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function roundTick(n: number, tick = 0.1): number {
  if (!Number.isFinite(n)) return 0;
  return round2(Math.round(n / tick) * tick);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export type GoldContractCode = 'MGC' | 'GC';
export type GoldStrategyMode = 'auto' | 'pullback' | 'breakdown';
export type GoldSetupKind = 'PULLBACK' | 'BREAKDOWN' | 'RECLAIM';

export interface GoldAutoRules {
  enabled: boolean;
  contract: GoldContractCode; // MGC = 10 oz micro ($10/$1), GC = 100 oz standard ($100/$1)
  strategyMode: GoldStrategyMode;
  capital: number; // USD paper capital for Gold Futures
  riskPerTradePct: number; // e.g., 1.0%
  maxTradesPerDay: number; // e.g., 3
  maxDailyLossPct: number; // e.g., 2.0%
  minSentimentScore: number; // e.g., 18
  eventBlackoutMin: number; // pause auto-entry within N mins of High-impact USD event
  exitOnMacroFlip: boolean; // auto-exit if BOTH DXY and US10Y reverse against position
}

export const DEFAULT_GOLD_AUTO_RULES: GoldAutoRules = {
  enabled: false,
  contract: 'MGC',
  strategyMode: 'auto',
  capital: 25_000,
  riskPerTradePct: 1.0,
  maxTradesPerDay: 3,
  maxDailyLossPct: 2.0,
  minSentimentScore: 18,
  eventBlackoutMin: 30,
  exitOnMacroFlip: true,
};

export const GOLD_SYMBOL_SET = new Set(['GC=F', 'MGC', 'GC']);

export const GOLD_CONTRACT_SPECS: Record<
  GoldContractCode,
  {
    code: GoldContractCode;
    label: string;
    ozPerLot: number;
    marginPerLotUsd: number; // approx intraday paper margin
    dollarPerPoint: number;
  }
> = {
  MGC: {
    code: 'MGC',
    label: 'MGC Micro Gold (10 oz)',
    ozPerLot: 10,
    marginPerLotUsd: 1_200,
    dollarPerPoint: 10,
  },
  GC: {
    code: 'GC',
    label: 'GC Gold Futures (100 oz)',
    ozPerLot: 100,
    marginPerLotUsd: 11_500,
    dollarPerPoint: 100,
  },
};

export interface GoldMacroLevels {
  price: number;
  prevClose: number;
  dayHigh: number;
  dayLow: number;
  dayRange: number;
  avg5mMove: number;
  shelfHigh: number;
  shelfLow: number;
  priorHigh: number;
  priorLow: number;
  swingHigh: number;
  swingLow: number;
  sessionOpen: number;
}

export interface GoldTradePlan {
  id: string;
  kind: GoldSetupKind;
  title: string;
  subtitle: string;
  side: TradeSide;
  contract: GoldContractCode;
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
  counterTrend: boolean;
  checks: SetupCheck[];
  reason: string;
  explanationTitle: string;
  explanationSummary: string;
  explanationSteps: ExplanationStep[];
}

export interface GoldAutoEvaluation {
  bias: MarketBias;
  sentimentScore: number;
  levels: GoldMacroLevels | null;
  dxy: GoldAssetQuote | null;
  us10y: GoldAssetQuote | null;
  domBuyPct: number;
  domDivergence: string | null;
  futuresBasis: number | null;
  estimatedMcxPer10g: number | null;
  macroBlackout: { active: boolean; event: MacroCalendarEvent | null; minutesAway: number | null };
  nextHighImpact: { event: MacroCalendarEvent; minutesAway: number } | null;
  macroAlignedSide: TradeSide | 'NONE';
  macroFlipAgainst: (side: TradeSide) => boolean;
  plans: GoldTradePlan[];
  preferredPlan: GoldTradePlan | null;
}

export function isGoldFuturesPosition(
  pos: Pick<PaperPosition, 'symbol' | 'sector'>,
): boolean {
  return pos.sector === 'Gold Futures' || GOLD_SYMBOL_SET.has(pos.symbol);
}

/**
 * Computes intraday 5m structure levels (consolidation shelf, swing high/low,
 * average 5m move) directly from live COMEX Gold candles.
 */
export function computeGoldIntradayLevels(
  gold: GoldAssetQuote,
  candles: GoldIntradayPoint[],
): GoldMacroLevels {
  const valid = candles.filter((c) => Number.isFinite(c.price) && c.price > 0);
  const price = roundTick(gold.price);
  const prevClose = roundTick(gold.prevClose > 0 ? gold.prevClose : price);
  const validPrices = valid.map((c) => c.price);
  const dayHigh = roundTick(
    gold.dayHigh > 0
      ? gold.dayHigh
      : validPrices.length > 0
        ? Math.max(...validPrices, price)
        : price,
  );
  const dayLow = roundTick(
    gold.dayLow > 0
      ? gold.dayLow
      : validPrices.length > 0
        ? Math.min(...validPrices, price)
        : price,
  );
  const dayRange = round2(Math.max(0.1, Math.max(dayHigh, price) - Math.min(dayLow, price)));

  let sumAbsMove = 0;
  let moveCount = 0;
  for (let i = 1; i < valid.length; i += 1) {
    sumAbsMove += Math.abs(valid[i].price - valid[i - 1].price);
    moveCount += 1;
  }
  const avg5mMove = round2(moveCount > 0 ? sumAbsMove / moveCount : Math.max(1.5, price * 0.0006));

  // Prior completed candles (excluding latest live bar) for live day-extreme break detection
  const priorSlice = valid.length >= 2 ? valid.slice(0, -1) : valid;
  const priorPrices = priorSlice.map((c) => c.price);
  const priorHigh = roundTick(priorPrices.length > 0 ? Math.max(...priorPrices) : dayHigh);
  const priorLow = roundTick(priorPrices.length > 0 ? Math.min(...priorPrices) : dayLow);

  // Recent 12-bar shelf (excluding the last 2 bars if a fresh breakout just happened)
  const shelfSlice =
    valid.length >= 16
      ? valid.slice(-16, -2)
      : valid.length >= 4
        ? valid.slice(0, -1)
        : valid;
  const shelfPrices = shelfSlice.map((c) => c.price);
  const shelfHigh = roundTick(shelfPrices.length > 0 ? Math.max(...shelfPrices) : price + avg5mMove * 3);
  const shelfLow = roundTick(shelfPrices.length > 0 ? Math.min(...shelfPrices) : price - avg5mMove * 3);

  // Broader 24-bar (~2h) swing high/low for structural invalidation stop placement
  const swingSlice = valid.length >= 24 ? valid.slice(-24) : valid;
  const swingPrices = swingSlice.map((c) => c.price);
  const swingHigh = roundTick(swingPrices.length > 0 ? Math.max(...swingPrices) : Math.max(shelfHigh, price + avg5mMove * 6));
  const swingLow = roundTick(swingPrices.length > 0 ? Math.min(...swingPrices) : Math.min(shelfLow, price - avg5mMove * 6));
  const sessionOpen = roundTick(valid[0]?.price ?? prevClose);

  return {
    price,
    prevClose,
    dayHigh,
    dayLow,
    dayRange,
    avg5mMove,
    shelfHigh,
    shelfLow,
    priorHigh,
    priorLow,
    swingHigh,
    swingLow,
    sessionOpen,
  };
}

/**
 * Checks upcoming High-impact USD macro events (FOMC, CPI, NFP, etc.)
 * to block automated entries right inside volatility blackout windows.
 */
export function detectMacroBlackout(
  calendar: MacroCalendarEvent[],
  blackoutMin: number,
  nowMs = Date.now(),
): {
  macroBlackout: GoldAutoEvaluation['macroBlackout'];
  nextHighImpact: GoldAutoEvaluation['nextHighImpact'];
} {
  const highUsd = calendar
    .filter((e) => e.impact === 'High' && e.country === 'USD' && e.timestamp > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  let nextHighImpact: GoldAutoEvaluation['nextHighImpact'] = null;
  const windowMs = Math.max(0, blackoutMin) * 60_000;
  // Also guard 15 minutes after release while spreads/whipsaws settle
  const postReleaseMs = Math.min(windowMs, 15 * 60_000);

  for (const ev of highUsd) {
    const diffMs = ev.timestamp - nowMs;
    const mins = Math.round(diffMs / 60_000);
    if (diffMs >= -postReleaseMs && !nextHighImpact) {
      nextHighImpact = { event: ev, minutesAway: mins };
    }
    if (windowMs > 0 && diffMs <= windowMs && diffMs >= -postReleaseMs) {
      return {
        macroBlackout: { active: true, event: ev, minutesAway: mins },
        nextHighImpact: nextHighImpact ?? { event: ev, minutesAway: mins },
      };
    }
  }

  return {
    macroBlackout: { active: false, event: null, minutesAway: null },
    nextHighImpact,
  };
}

function sizeGoldContract(
  riskPerOz: number,
  rules: GoldAutoRules,
  counterTrend: boolean,
): {
  contract: GoldContractCode;
  contractLabel: string;
  lotSize: number;
  lots: number;
  quantity: number;
  riskAmount: number;
  marginRequired: number;
} {
  const spec = GOLD_CONTRACT_SPECS[rules.contract === 'GC' ? 'GC' : 'MGC'];
  const effectiveRiskPct = counterTrend
    ? rules.riskPerTradePct * 0.5
    : rules.riskPerTradePct;
  const riskBudget = Math.max(0, (rules.capital * effectiveRiskPct) / 100);
  const riskPerLot = Math.max(1, riskPerOz * spec.ozPerLot);
  const maxLotsByRisk = Math.floor(riskBudget / riskPerLot);
  const maxLotsByMargin = Math.floor(Math.max(0, rules.capital * 0.8) / spec.marginPerLotUsd);
  const lots = Math.max(1, Math.min(Math.max(1, maxLotsByRisk), Math.max(1, maxLotsByMargin)));
  const quantity = lots * spec.ozPerLot;
  return {
    contract: spec.code,
    contractLabel: `${spec.code} (${spec.ozPerLot} oz)`,
    lotSize: spec.ozPerLot,
    lots,
    quantity,
    riskAmount: round2(riskPerOz * quantity),
    marginRequired: round2(lots * spec.marginPerLotUsd),
  };
}

/**
 * Pure Gold Futures Auto-Pilot evaluator combining:
 * - COMEX GC=F 5m structure (Pullback shelf, Day High/Low breakout, Structure reclaim)
 * - Macro Sentiment Score (DXY, US10Y, Silver/GDX, VIX, Oil, DOM, News)
 * - 5-layer spot DOM divergence check
 * - High-impact USD event blackout guard (FOMC / CPI / NFP)
 */
export function evaluateGoldAutoPilot(
  desk: GoldDeskResponse | null,
  newsData: GoldNewsResponse | null,
  rules: GoldAutoRules,
  nowMs = Date.now(),
): GoldAutoEvaluation {
  const calendar = newsData?.calendar ?? [];
  const { macroBlackout, nextHighImpact } = detectMacroBlackout(
    calendar,
    rules.eventBlackoutMin,
    nowMs,
  );

  const gold = desk?.gold ?? null;
  const dxy = desk?.relatedAssets.find((a) => a.symbol === 'DX-Y.NYB') ?? null;
  const us10y = desk?.relatedAssets.find((a) => a.symbol === '^TNX') ?? null;
  const domBuyPct = desk?.orderBook.buyPressurePct ?? 50;
  const score = desk?.sentiment.score ?? 0;
  const minScore = Math.max(1, rules.minSentimentScore);
  const bias: MarketBias =
    score >= minScore ? 'bullish' : score <= -minScore ? 'bearish' : 'neutral';
  const macroAlignedSide: TradeSide | 'NONE' =
    bias === 'bullish' ? 'BUY' : bias === 'bearish' ? 'SELL' : 'NONE';

  const macroFlipAgainst = (side: TradeSide): boolean => {
    if (!dxy || !us10y) return false;
    // For a Short Gold trade, DXY & US10Y BOTH turning red removes the macro tailwind
    if (side === 'SELL') return dxy.changePct <= -0.05 && us10y.changePct <= -0.05;
    // For a Long Gold trade, DXY & US10Y BOTH turning green removes the macro tailwind
    return dxy.changePct >= 0.05 && us10y.changePct >= 0.05;
  };

  let domDivergence: string | null = null;
  if (bias === 'bearish' && domBuyPct >= 55) {
    domDivergence = `Spot DOM shows ${domBuyPct.toFixed(1)}% bid support — prefer pullback retest over chasing the low.`;
  } else if (bias === 'bullish' && domBuyPct <= 45) {
    domDivergence = `Spot DOM shows ${(100 - domBuyPct).toFixed(1)}% ask pressure — prefer pullback entry over chasing the high.`;
  }

  if (!gold || !desk) {
    return {
      bias,
      sentimentScore: score,
      levels: null,
      dxy,
      us10y,
      domBuyPct,
      domDivergence,
      futuresBasis: null,
      estimatedMcxPer10g: null,
      macroBlackout,
      nextHighImpact,
      macroAlignedSide,
      macroFlipAgainst,
      plans: [],
      preferredPlan: null,
    };
  }

  const levels = computeGoldIntradayLevels(gold, desk.goldCandles);
  const minRisk = Math.max(6, roundTick(levels.avg5mMove * 3.5));
  const maxRisk = Math.max(18, roundTick(levels.dayRange * 0.35));
  const buffer = Math.max(0.8, roundTick(levels.avg5mMove * 0.5));
  const isBearish = bias === 'bearish';
  const trendSide: TradeSide = isBearish ? 'SELL' : 'BUY';

  const dxySupports = (side: TradeSide) =>
    !dxy ? false : side === 'SELL' ? dxy.changePct > 0 : dxy.changePct < 0;
  const yieldSupports = (side: TradeSide) =>
    !us10y ? false : side === 'SELL' ? us10y.changePct > 0 : us10y.changePct < 0;

  const buildChecks = (
    side: TradeSide,
    triggerPassed: boolean,
    triggerDetail: string,
    counterTrend: boolean,
  ): SetupCheck[] => [
    {
      label: 'Macro Bias',
      passed: counterTrend ? macroFlipAgainst(trendSide) : bias !== 'neutral' && side === macroAlignedSide,
      detail: counterTrend
        ? `DXY & US10Y reversal check`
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
      label: 'DXY Align',
      passed: dxySupports(side),
      detail: dxy ? `DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%` : 'DXY n/a',
    },
    {
      label: 'US10Y Align',
      passed: yieldSupports(side),
      detail: us10y ? `US10Y ${us10y.changePct >= 0 ? '+' : ''}${us10y.changePct.toFixed(2)}%` : 'US10Y n/a',
    },
    {
      label: 'Event Clear',
      passed: !macroBlackout.active,
      detail: macroBlackout.active
        ? `${macroBlackout.event?.title ?? 'High-impact event'} in ${macroBlackout.minutesAway}m`
        : nextHighImpact
          ? `Next: ${nextHighImpact.event.title}`
          : 'No USD event blackout',
    },
  ];

  const makePlan = (opts: {
    id: string;
    kind: GoldSetupKind;
    title: string;
    subtitle: string;
    side: TradeSide;
    entryMin: number;
    entryMax: number;
    entryPrice: number;
    rawStop: number;
    t1Override?: number;
    t2Override?: number;
    rrT1Fallback: number;
    rrT2Fallback: number;
    triggered: boolean;
    triggerDetail: string;
    counterTrend: boolean;
  }): GoldTradePlan => {
    const rawRisk = Math.abs(opts.rawStop - opts.entryPrice);
    const riskPerOz = roundTick(clamp(rawRisk, minRisk, maxRisk));
    const stopLoss = roundTick(
      opts.side === 'SELL' ? opts.entryPrice + riskPerOz : opts.entryPrice - riskPerOz,
    );
    const target1 = roundTick(
      opts.t1Override !== undefined &&
        (opts.side === 'SELL' ? opts.t1Override < opts.entryPrice - riskPerOz * 0.9 : opts.t1Override > opts.entryPrice + riskPerOz * 0.9)
        ? opts.t1Override
        : opts.side === 'SELL'
          ? opts.entryPrice - riskPerOz * opts.rrT1Fallback
          : opts.entryPrice + riskPerOz * opts.rrT1Fallback,
    );
    const target2 = roundTick(
      opts.t2Override !== undefined &&
        (opts.side === 'SELL' ? opts.t2Override < target1 - riskPerOz * 0.6 : opts.t2Override > target1 + riskPerOz * 0.6)
        ? opts.t2Override
        : opts.side === 'SELL'
          ? opts.entryPrice - riskPerOz * opts.rrT2Fallback
          : opts.entryPrice + riskPerOz * opts.rrT2Fallback,
    );
    const rrT1 = round2(Math.abs(target1 - opts.entryPrice) / Math.max(0.1, riskPerOz));
    const rrT2 = round2(Math.abs(target2 - opts.entryPrice) / Math.max(0.1, riskPerOz));
    const sizing = sizeGoldContract(riskPerOz, rules, opts.counterTrend);
    const checks = buildChecks(opts.side, opts.triggered, opts.triggerDetail, opts.counterTrend);
    const biasOk = opts.counterTrend
      ? checks[0].passed
      : bias !== 'neutral' && opts.side === macroAlignedSide;
    const qualified = biasOk && opts.triggered && !macroBlackout.active;
    const firstFailed = checks.find((c) => !c.passed);

    const macroText = `Macro ${bias.toUpperCase()} (${score >= 0 ? '+' : ''}${score}${dxy ? `, DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%` : ''}${us10y ? `, US10Y ${us10y.changePct >= 0 ? '+' : ''}${us10y.changePct.toFixed(2)}%` : ''})`;

    const explanationSteps: ExplanationStep[] = [
      {
        factor: 'Macro Bias',
        status: opts.counterTrend
          ? checks[0].passed
            ? 'warn'
            : 'fail'
          : bias === 'neutral'
            ? 'warn'
            : opts.side === macroAlignedSide
              ? 'pass'
              : 'fail',
        detail: opts.counterTrend
          ? checks[0].passed
            ? `Counter-trend reversal confirmed: both DXY & US10Y reversed against ${bias.toUpperCase()} bias.`
            : `Counter-trend blocked until BOTH DXY & US10Y reverse against ${bias.toUpperCase()} bias.`
          : bias === 'neutral'
            ? `Neutral macro score (${score >= 0 ? '+' : ''}${score}, need ±${minScore}). Waiting for clear direction.`
            : `${macroText} confirms ${opts.side} direction.`,
      },
      {
        factor: 'Price Structure',
        status: opts.triggered ? 'pass' : 'fail',
        detail: opts.triggerDetail,
      },
      {
        factor: 'Spot DOM Check',
        status:
          (opts.side === 'BUY' && domBuyPct >= 50) || (opts.side === 'SELL' && domBuyPct <= 50)
            ? 'pass'
            : 'warn',
        detail: `${domBuyPct.toFixed(1)}% Bid / ${(100 - domBuyPct).toFixed(1)}% Ask${domDivergence ? ` — ${domDivergence}` : ''}`,
      },
      {
        factor: 'Risk & Exit Plan',
        status: 'pass',
        detail: `Entry $${roundTick(opts.entryPrice).toFixed(2)} · SL $${stopLoss.toFixed(2)} (risk $${sizing.riskAmount.toFixed(0)}) · T1 $${target1.toFixed(2)} (cut 50% & SL→Cost) · T2 $${target2.toFixed(2)} (${rrT2}R).`,
      },
      {
        factor: 'Safety Guards',
        status: macroBlackout.active ? 'fail' : 'pass',
        detail: macroBlackout.active
          ? `Paused for ${macroBlackout.event?.title ?? 'High-impact USD event'} (${macroBlackout.minutesAway}m).`
          : 'Event guard clear · One-direction Gold lock active (no simultaneous BUY & SELL).',
      },
    ];

    const explanationTitle = qualified
      ? `Why ${opts.side} GC=F · ${opts.title}`
      : `${opts.side} ${opts.title} · Waiting`;

    const explanationSummary = qualified
      ? `${opts.side} ${sizing.contract} triggered on ${opts.title} at $${roundTick(opts.entryPrice).toFixed(2)}: ${macroText}, ${opts.triggerDetail}, and Spot DOM reads ${domBuyPct.toFixed(1)}% Bid. SL $${stopLoss.toFixed(2)} (risk $${sizing.riskAmount.toFixed(0)}), 50% booked at T1 $${target1.toFixed(2)} (SL→Cost), runner to T2 $${target2.toFixed(2)}.`
      : `Not triggered yet — waiting on ${firstFailed?.label ?? 'Trigger'} (${firstFailed?.detail ?? ''}). ${macroText}.`;

    const reason = qualified
      ? compactReasonNote(
          `${opts.side} ${opts.title}: Score ${score >= 0 ? '+' : ''}${score} (${bias.toUpperCase()})${dxy ? `, DXY ${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}%` : ''} · ${opts.triggerDetail} · DOM ${domBuyPct.toFixed(0)}% Bid · SL $${stopLoss.toFixed(2)} / T1 $${target1.toFixed(2)} / T2 $${target2.toFixed(2)}`,
        )
      : compactReasonNote(`Waiting: ${firstFailed?.label ?? 'Trigger'} (${firstFailed?.detail ?? ''})`);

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
      rrT1,
      rrT2,
      triggered: opts.triggered,
      qualified,
      counterTrend: opts.counterTrend,
      checks,
      reason,
      explanationTitle,
      explanationSummary,
      explanationSteps,
    };
  };

  // Setup A: Pullback Retest (better R:R into broken/reclaimed 5m shelf)
  const pbSide: TradeSide = bias === 'bullish' ? 'BUY' : 'SELL';
  const pbEntryMin =
    pbSide === 'SELL'
      ? Math.max(levels.shelfLow, levels.price + 0.5)
      : Math.min(levels.shelfHigh, levels.price - 0.5);
  const pbEntryMax =
    pbSide === 'SELL'
      ? Math.max(pbEntryMin + 2.5, levels.shelfHigh)
      : Math.min(pbEntryMin - 2.5, levels.shelfLow);
  const pbMid =
    pbSide === 'SELL'
      ? roundTick((levels.shelfLow + Math.min(levels.shelfHigh, levels.shelfLow + 6)) / 2)
      : roundTick((levels.shelfHigh + Math.max(levels.shelfLow, levels.shelfHigh - 6)) / 2);
  const pbEntryPrice =
    pbSide === 'SELL'
      ? levels.price >= levels.shelfLow && levels.price <= levels.shelfHigh + buffer
        ? levels.price
        : pbMid
      : levels.price <= levels.shelfHigh && levels.price >= levels.shelfLow - buffer
        ? levels.price
        : pbMid;
  const pbTriggered =
    pbSide === 'SELL'
      ? levels.price >= levels.shelfLow && levels.price <= levels.shelfHigh + buffer
      : levels.price <= levels.shelfHigh && levels.price >= levels.shelfLow - buffer;
  const pbPlan = makePlan({
    id: 'gold-pullback',
    kind: 'PULLBACK',
    title: pbSide === 'SELL' ? 'Pullback Short' : 'Pullback Long',
    subtitle:
      pbSide === 'SELL'
        ? 'Retest of broken 5m supply shelf'
        : 'Retest of reclaimed 5m demand shelf',
    side: pbSide,
    entryMin: pbEntryMin,
    entryMax: pbEntryMax,
    entryPrice: pbEntryPrice,
    rawStop: pbSide === 'SELL' ? levels.swingHigh + buffer : levels.swingLow - buffer,
    rrT1Fallback: 1.4,
    rrT2Fallback: 2.6,
    triggered: pbTriggered,
    triggerDetail: pbTriggered
      ? `In zone $${roundTick(Math.min(pbEntryMin, pbEntryMax)).toFixed(1)}–$${roundTick(Math.max(pbEntryMin, pbEntryMax)).toFixed(1)}`
      : `Price $${levels.price.toFixed(1)} outside $${roundTick(Math.min(pbEntryMin, pbEntryMax)).toFixed(1)}–$${roundTick(Math.max(pbEntryMin, pbEntryMax)).toFixed(1)}`,
    counterTrend: false,
  });

  // Setup B: Breakdown / Breakout Continuation beyond Day Low / Day High
  const brSide: TradeSide = bias === 'bullish' ? 'BUY' : 'SELL';
  const brTrigger = brSide === 'SELL' ? roundTick(levels.dayLow - 0.5) : roundTick(levels.dayHigh + 0.5);
  const brPriorTrigger =
    brSide === 'SELL' ? roundTick(levels.priorLow - 0.5) : roundTick(levels.priorHigh + 0.5);
  const brTriggered =
    brSide === 'SELL'
      ? levels.price <= brTrigger ||
        (levels.price <= roundTick(levels.dayLow + 0.1) && levels.price <= brPriorTrigger)
      : levels.price >= brTrigger ||
        (levels.price >= roundTick(levels.dayHigh - 0.1) && levels.price >= brPriorTrigger);
  const brPlan = makePlan({
    id: 'gold-breakdown',
    kind: 'BREAKDOWN',
    title: brSide === 'SELL' ? 'Breakdown Short' : 'Breakout Long',
    subtitle:
      brSide === 'SELL'
        ? `Clear break below day low ($${levels.dayLow.toFixed(2)})`
        : `Clear break above day high ($${levels.dayHigh.toFixed(2)})`,
    side: brSide,
    entryMin: brSide === 'SELL' ? brTrigger - 1.5 : brTrigger,
    entryMax: brSide === 'SELL' ? brTrigger : brTrigger + 1.5,
    entryPrice: brTriggered ? levels.price : brTrigger,
    rawStop: brSide === 'SELL' ? levels.shelfHigh + buffer : levels.shelfLow - buffer,
    rrT1Fallback: 1.25,
    rrT2Fallback: 2.5,
    triggered: brTriggered,
    triggerDetail: brTriggered
      ? `Cleared $${(brSide === 'SELL' ? Math.max(brTrigger, brPriorTrigger) : Math.min(brTrigger, brPriorTrigger)).toFixed(2)} (LTP $${levels.price.toFixed(2)})`
      : `Needs ${brSide === 'SELL' ? '≤' : '≥'} $${brTrigger.toFixed(2)} (LTP $${levels.price.toFixed(2)})`,
    counterTrend: false,
  });

  // Setup C: Structure Reclaim / Counter-Trend Reversal (only if swing broken + DXY/US10Y flip)
  const rcSide: TradeSide = pbSide === 'SELL' ? 'BUY' : 'SELL';
  const rcLevel = rcSide === 'BUY' ? roundTick(levels.swingHigh + 1.0) : roundTick(levels.swingLow - 1.0);
  const rcTriggered = rcSide === 'BUY' ? levels.price >= rcLevel : levels.price <= rcLevel;
  const rcPlan = makePlan({
    id: 'gold-reclaim',
    kind: 'RECLAIM',
    title: rcSide === 'BUY' ? 'Reclaim Long (0.5×)' : 'Reversal Short (0.5×)',
    subtitle:
      rcSide === 'BUY'
        ? 'Reclaims swing high + DXY/US10Y turn down'
        : 'Loses swing low + DXY/US10Y turn up',
    side: rcSide,
    entryMin: rcLevel,
    entryMax: rcSide === 'BUY' ? rcLevel + 2 : rcLevel - 2,
    entryPrice: rcTriggered ? levels.price : rcLevel,
    rawStop: rcSide === 'BUY' ? levels.shelfLow - buffer : levels.shelfHigh + buffer,
    t1Override:
      rcSide === 'BUY' && levels.prevClose > rcLevel ? levels.prevClose : undefined,
    t2Override:
      rcSide === 'BUY' && levels.sessionOpen > levels.prevClose ? levels.sessionOpen : undefined,
    rrT1Fallback: 1.2,
    rrT2Fallback: 2.4,
    triggered: rcTriggered,
    triggerDetail: rcTriggered
      ? `Reclaimed $${rcLevel.toFixed(2)}`
      : `Needs ${rcSide === 'BUY' ? '≥' : '≤'} $${rcLevel.toFixed(2)}`,
    counterTrend: true,
  });

  const plans = [pbPlan, brPlan, rcPlan];
  let preferredPlan: GoldTradePlan | null = null;
  if (rules.strategyMode === 'pullback') {
    preferredPlan = pbPlan;
  } else if (rules.strategyMode === 'breakdown') {
    preferredPlan = brPlan;
  } else {
    // Auto mode strictly follows macro-aligned setups; never whipsaws into counter-trend Reclaim
    preferredPlan =
      plans.find(
        (p) =>
          p.qualified &&
          !p.counterTrend &&
          (macroAlignedSide === 'NONE' || p.side === macroAlignedSide),
      ) ?? pbPlan;
  }

  return {
    bias,
    sentimentScore: score,
    levels,
    dxy,
    us10y,
    domBuyPct,
    domDivergence,
    futuresBasis: desk.sentiment.futuresBasis,
    estimatedMcxPer10g: desk.sentiment.estimatedMcxPer10g,
    macroBlackout,
    nextHighImpact,
    macroAlignedSide,
    macroFlipAgainst,
    plans,
    preferredPlan,
  };
}

/**
 * Converts a Gold Futures trade plan into a Firestore-safe PaperPosition
 * (uses market: 'US', instrumentType: 'FUT', sector: 'Gold Futures' so
 * existing security rules and P&L dashboards work with zero schema changes).
 */
export function createGoldPositionFromPlan(
  plan: GoldTradePlan,
  bias: MarketBias,
  nowMs = Date.now(),
): PaperPosition {
  return {
    id: `pos-gold-${plan.contract}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    symbol: 'GC=F',
    market: 'US',
    sector: 'Gold Futures',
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
    counterTrend: plan.counterTrend,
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

export interface GoldTickResult {
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  events: { symbol: string; market: 'US'; message: string; reason: ExitReason }[];
}

/**
 * Monitors open Gold Futures positions on live COMEX GC=F price ticks:
 * - SL hit -> immediate full close
 * - T2 hit -> full profit exit
 * - T1 hit -> books 50% of quantity and sets remaining SL to Cost
 * - Optional macro flip exit -> exits if BOTH DXY & US10Y reverse against trade
 */
export function processGoldPaperTick(
  openPositions: PaperPosition[],
  liveGoldPrice: number,
  macroFlipAgainst: ((side: TradeSide) => boolean) | null,
  rules: GoldAutoRules,
  nowMs = Date.now(),
): GoldTickResult {
  const nextOpen: PaperPosition[] = [];
  const newlyClosed: ClosedPaperTrade[] = [];
  const events: GoldTickResult['events'] = [];

  if (!Number.isFinite(liveGoldPrice) || liveGoldPrice <= 0) {
    return { openPositions, closedTrades: newlyClosed, events };
  }
  const price = round2(liveGoldPrice);

  for (const pos of openPositions) {
    if (!isGoldFuturesPosition(pos)) {
      nextOpen.push(pos);
      continue;
    }

    const isBuy = pos.side === 'BUY';
    const label = pos.contractLabel || 'MGC (10 oz)';
    const lotSize = Math.max(1, pos.lotSize ?? 10);
    const currentLots = Math.max(1, Math.round(pos.quantity / lotSize));

    const buildClosed = (
      exitPrice: number,
      qty: number,
      lotsCount: number,
      exitReason: ExitReason,
      note: string,
      suffix: string,
    ): ClosedPaperTrade => {
      const cleanQty = round2(qty);
      const pnl = computeUnrealizedPnL({ side: pos.side, entryPrice: pos.entryPrice, quantity: cleanQty }, exitPrice);
      const pnlPct = round2(
        ((isBuy ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) /
          Math.max(pos.entryPrice, 0.01)) *
          100,
      );
      return {
        id: `close-${pos.id}-${suffix}-${nowMs}`,
        symbol: pos.symbol,
        market: 'US',
        sector: 'Gold Futures',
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
        contractLabel: label,
        lotSize,
        lots: Math.max(1, lotsCount),
        expiry: '',
        strike: 0,
      };
    };

    // 1. Stop Loss first (strict capital protection)
    const slHit = isBuy ? price <= pos.stopLoss : price >= pos.stopLoss;
    if (slHit) {
      const exitPrice = round2(pos.stopLoss);
      const trade = buildClosed(
        exitPrice,
        pos.quantity,
        currentLots,
        'SL_HIT',
        pos.t1Hit ? 'Cost SL hit after T1' : 'Gold Futures SL triggered',
        'sl',
      );
      newlyClosed.push(trade);
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'SL_HIT',
        message: `Gold Auto Exit (SL) ${pos.side} ${label} @ $${exitPrice.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    const bookQty = pos.quantity >= 0.02 ? round2(pos.quantity * 0.5) : 0;
    const remainQty = round2(pos.quantity - bookQty);

    // 2. Target 2 reached: if T1 not yet booked, book 50% at T1 + remaining 50% at T2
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
          `Gold Futures Target 2 achieved on remaining ${remainQty} oz`,
          't2',
        );
        newlyClosed.push(t1Trade, t2Trade);
        const combinedPnl = round2(t1Trade.pnl + t2Trade.pnl);
        events.push({
          symbol: pos.symbol,
          market: 'US',
          reason: 'T2_HIT',
          message: `Gold Auto Exit (T1+T2) ${pos.side} ${label} · T1 $${exitPrice1.toFixed(2)} + T2 $${exitPrice2.toFixed(2)} (+$${combinedPnl.toFixed(2)})`,
        });
        continue;
      }

      const trade = buildClosed(
        exitPrice2,
        pos.quantity,
        currentLots,
        'T2_HIT',
        'Gold Futures Target 2 achieved',
        't2',
      );
      newlyClosed.push(trade);
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'T2_HIT',
        message: `Gold Auto Exit (T2) ${pos.side} ${label} @ $${exitPrice2.toFixed(2)} (+$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 3. Optional Macro Flip Exit (DXY + US10Y both reversed against trend trade)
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
        'Both DXY & US10Y reversed against trade',
        'flip',
      );
      newlyClosed.push(trade);
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'BIAS_REVERSAL',
        message: `Gold Macro Flip Exit ${pos.side} ${label} @ $${price.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 4. Target 1: cut 50% quantity, keep rest open to T2, move SL to entry cost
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
        symbol: pos.symbol,
        market: 'US',
        reason: 'T1_HIT',
        message:
          bookQty > 0
            ? `Gold T1 Hit ${label} @ $${exitPrice.toFixed(2)} · Booked ${bookQty} oz (+$${partialPnl.toFixed(2)}), SL at Cost`
            : `Gold T1 Hit ${label} @ $${exitPrice.toFixed(2)} · SL at Cost`,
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

export function computeGoldDailyStats(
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
  const goldOpen = openPositions.filter(isGoldFuturesPosition);
  const goldClosedToday = closedTrades.filter(
    (t) => isGoldFuturesPosition(t) && getTodayKey(t.closedAt) === dayKey,
  );
  const seen = new Set<string>();
  for (const p of goldOpen) {
    if (getTodayKey(p.openedAt) === dayKey) seen.add(`${p.symbol}:${p.side}:${p.openedAt}`);
  }
  for (const t of closedTrades) {
    if (isGoldFuturesPosition(t) && getTodayKey(t.openedAt) === dayKey) {
      seen.add(`${t.symbol}:${t.side}:${t.openedAt}`);
    }
  }
  const realized = round2(goldClosedToday.reduce((s, t) => s + t.pnl, 0));
  const unrealized = round2(goldOpen.reduce((s, p) => s + p.unrealizedPnL, 0));
  const wins = goldClosedToday.filter((t) => t.pnl > 0).length;
  return {
    tradesTaken: seen.size,
    realized,
    unrealized,
    total: round2(realized + unrealized),
    winRate: goldClosedToday.length > 0 ? Math.round((wins / goldClosedToday.length) * 100) : 0,
    openCount: goldOpen.length,
  };
}

export function buildGoldBrokerTicket(plan: GoldTradePlan): string {
  return [
    `${plan.side} ${plan.contractLabel} (COMEX GC=F)`,
    `Setup: ${plan.title} (${plan.subtitle})`,
    `Lots: ${plan.lots} x ${plan.lotSize} oz (${plan.quantity} oz) | Entry: $${plan.entryPrice.toFixed(2)}`,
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

export function exportGoldTradesCsv(trades: ClosedPaperTrade[]): string {
  const header = [
    'Closed At',
    'Opened At',
    'Contract',
    'Side',
    'Lots',
    'Ounces',
    'Entry ($)',
    'Exit ($)',
    'P&L ($)',
    'P&L (%)',
    'Exit Reason',
    'Bias At Entry',
    'Note',
  ];
  const goldOnly = trades.filter(isGoldFuturesPosition);
  const rows = goldOnly.map((t) => [
    new Date(t.closedAt).toISOString(),
    new Date(t.openedAt).toISOString(),
    t.contractLabel || 'MGC (10 oz)',
    t.side,
    t.lots ?? 1,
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
