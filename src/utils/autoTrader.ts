import type {
  AutoTradeCandidate,
  AutoTradeRules,
  BiasFactor,
  ClosedPaperTrade,
  ExitReason,
  MarketBias,
  MarketBiasReport,
  MarketCode,
  MarketIndex,
  OISummaryItem,
  PaperPosition,
  SectorStat,
  SetupCheck,
  StockQuote,
  TradeSide,
} from '../types/market';
import { formatPrice, formatSignedPct, round2 } from './indicators';

function roundTick(value: number, tick = 0.05): number {
  return round2(Math.round(value / tick) * tick);
}

export const DEFAULT_AUTO_RULES: AutoTradeRules = {
  enabled: false,
  instrumentMode: 'FUT',
  capital: 500_000,
  riskPerTradePct: 1.0,
  maxOpenPositions: 3,
  maxTradesPerDay: 5,
  onePerSector: true,
  maxDailyLossPct: 2.0,
  minRFactor: 2.0,
  minRelVolume: 1.25,
  allowCounterTrend: false,
  rsiLongMax: 68,
  rsiShortMin: 28,
  target1RR: 1.5,
  target2RR: 2.5,
  atrStopMultiplier: 1.5,
};

export function getTodayKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function findIndexByHint(indices: MarketIndex[], hints: string[]): MarketIndex | undefined {
  return indices.find((idx) => {
    const upper = idx.name.toUpperCase();
    return hints.some((hint) => upper.includes(hint));
  });
}

/**
 * Evaluates live market regime (Bullish / Neutral / Bearish) using primary indices,
 * market breadth (advances vs declines), and volatility (VIX).
 */
export function computeMarketBias(
  indices: MarketIndex[],
  stocks: StockQuote[],
  market: MarketCode,
): MarketBiasReport {
  const marketIndices = indices.filter((i) => i.market === market);
  const marketStocks = stocks.filter((s) => s.market === market);

  const advances = marketStocks.filter((s) => s.changePct > 0).length;
  const declines = marketStocks.filter((s) => s.changePct < 0).length;
  const total = Math.max(1, marketStocks.length);
  const breadthPct = round2((advances / total) * 100);

  const factors: BiasFactor[] = [];

  // Factor 1: Primary benchmark index (±30 pts)
  const primaryIdx =
    market === 'NSE'
      ? findIndexByHint(marketIndices, ['NIFTY 50', 'NIFTY'])
      : findIndexByHint(marketIndices, ['S&P', 'SPX', 'GSPC']);
  if (primaryIdx) {
    const pts = Math.round(clamp((primaryIdx.changePct / 0.8) * 30, -30, 30));
    factors.push({
      label: primaryIdx.name,
      value: formatSignedPct(primaryIdx.changePct),
      points: pts,
      direction: pts >= 6 ? 'bullish' : pts <= -6 ? 'bearish' : 'neutral',
    });
  }

  // Factor 2: Secondary momentum index (±25 pts)
  const secondaryIdx =
    market === 'NSE'
      ? findIndexByHint(marketIndices, ['BANKNIFTY', 'BANK'])
      : findIndexByHint(marketIndices, ['NASDAQ', 'NDX']);
  if (secondaryIdx) {
    const pts = Math.round(clamp((secondaryIdx.changePct / 1.0) * 25, -25, 25));
    factors.push({
      label: secondaryIdx.name,
      value: formatSignedPct(secondaryIdx.changePct),
      points: pts,
      direction: pts >= 5 ? 'bullish' : pts <= -5 ? 'bearish' : 'neutral',
    });
  }

  // Factor 3: Internal market breadth (±35 pts)
  const breadthRatio = (advances - declines) / total; // -1 to +1
  const breadthPts = Math.round(clamp(breadthRatio * 42, -35, 35));
  factors.push({
    label: 'Market Breadth',
    value: `${advances}A / ${declines}D (${Math.round(breadthPct)}%)`,
    points: breadthPts,
    direction: breadthPts >= 8 ? 'bullish' : breadthPts <= -8 ? 'bearish' : 'neutral',
  });

  // Factor 4: Volatility index (±10 pts; rising VIX = bearish pressure)
  const vixIdx = findIndexByHint(marketIndices, ['VIX']);
  if (vixIdx) {
    const pts = Math.round(clamp((-vixIdx.changePct / 4.0) * 10, -10, 10));
    factors.push({
      label: vixIdx.name,
      value: `${vixIdx.value.toFixed(2)} (${formatSignedPct(vixIdx.changePct)})`,
      points: pts,
      direction: pts >= 3 ? 'bullish' : pts <= -3 ? 'bearish' : 'neutral',
    });
  }

  const rawScore = factors.reduce((sum, f) => sum + f.points, 0);
  const score = clamp(rawScore, -100, 100);

  let bias: MarketBias = 'neutral';
  let allowedSide: TradeSide | 'NONE' = 'NONE';
  let summary = 'Mixed index & breadth flow — stay selective or wait for a clearer trend.';

  if (score >= 20) {
    bias = 'bullish';
    allowedSide = 'BUY';
    summary =
      market === 'NSE'
        ? 'NIFTY/BANKNIFTY & breadth lean bullish — focus on BUY setups above VWAP.'
        : 'US indices & breadth lean bullish — focus on BUY setups above VWAP.';
  } else if (score <= -20) {
    bias = 'bearish';
    allowedSide = 'SELL';
    summary =
      market === 'NSE'
        ? 'NIFTY/BANKNIFTY & breadth lean bearish — focus on SELL setups below VWAP.'
        : 'US indices & breadth lean bearish — focus on SELL setups below VWAP.';
  }

  return {
    market,
    bias,
    score,
    allowedSide,
    summary,
    advances,
    declines,
    breadthPct,
    factors,
  };
}

function computeRiskLevels(
  stock: StockQuote,
  side: TradeSide,
  rules: AutoTradeRules,
  counterTrend: boolean,
  oi?: OISummaryItem,
): {
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskPerShare: number;
  quantity: number;
  capitalRequired: number;
  riskAmount: number;
  instrumentType: 'FUT' | 'OPT_CE' | 'OPT_PE';
  contractLabel: string;
  lotSize: number;
  lots: number;
  expiry: string;
  strike: number;
  marginRequired: number;
  entryBasis: number;
  fnoAvailable: boolean;
} {
  const spotEntry = round2(stock.price);
  const fallbackAtr = spotEntry * 0.0045;
  const effectiveAtr = stock.atr > 0 ? stock.atr : fallbackAtr;
  const minRiskPerShare = Math.max(0.05, spotEntry * 0.0025);
  const maxRiskPerShare = spotEntry * 0.025;

  const atrDistance = clamp(
    effectiveAtr * rules.atrStopMultiplier,
    minRiskPerShare,
    maxRiskPerShare,
  );

  let spotStop =
    side === 'BUY' ? spotEntry - atrDistance : spotEntry + atrDistance;

  // Prefer VWAP-anchored protective stop when VWAP sits within a sensible intraday distance
  if (stock.vwap > 0) {
    if (side === 'BUY' && stock.vwap < spotEntry) {
      const vwapStop = stock.vwap * 0.999;
      const dist = spotEntry - vwapStop;
      if (dist >= minRiskPerShare && dist < atrDistance) {
        spotStop = vwapStop;
      }
    } else if (side === 'SELL' && stock.vwap > spotEntry) {
      const vwapStop = stock.vwap * 1.001;
      const dist = vwapStop - spotEntry;
      if (dist >= minRiskPerShare && dist < atrDistance) {
        spotStop = vwapStop;
      }
    }
  }

  spotStop = round2(spotStop);
  const spotRisk = round2(Math.max(minRiskPerShare, Math.abs(spotEntry - spotStop)));
  const spotT1 = round2(
    side === 'BUY'
      ? spotEntry + spotRisk * rules.target1RR
      : spotEntry - spotRisk * rules.target1RR,
  );
  const spotT2 = round2(
    side === 'BUY'
      ? spotEntry + spotRisk * rules.target2RR
      : spotEntry - spotRisk * rules.target2RR,
  );

  // Halve risk allocation for counter-trend trades to protect capital
  const effectiveRiskPct = counterTrend
    ? rules.riskPerTradePct * 0.5
    : rules.riskPerTradePct;
  const targetRiskBudget = Math.max(0, (rules.capital * effectiveRiskPct) / 100);
  const mode = rules.instrumentMode === 'OPT' ? 'OPT' : 'FUT';

  // NSE: Strictly use verified live F&O lot sizes, contracts & premiums from Groww
  if (stock.market === 'NSE') {
    const hasFno = Boolean(oi?.available && oi.lotSize && oi.lotSize > 0);
    if (hasFno && oi) {
      const lotSize = Math.max(1, Math.round(oi.lotSize!));
      const expiry = oi.nearFutureExpiry || oi.currentExpiry || '';

      if (mode === 'OPT') {
        const optLtp = side === 'BUY' ? oi.atmCallLtp : oi.atmPutLtp;
        if (optLtp && optLtp > 0) {
          const strike = oi.atmStrike && oi.atmStrike > 0 ? oi.atmStrike : Math.round(spotEntry);
          const leg = side === 'BUY' ? 'CE' : 'PE';
          const entryPrice = roundTick(optLtp);
          const riskPerUnit = roundTick(Math.max(0.25, entryPrice * 0.2));
          const stopLoss = roundTick(Math.max(0.05, entryPrice - riskPerUnit));
          const target1 = roundTick(entryPrice + riskPerUnit * Math.min(2.5, rules.target1RR));
          const target2 = roundTick(entryPrice + riskPerUnit * Math.min(4.0, rules.target2RR));
          const lots = Math.max(
            1,
            Math.floor(targetRiskBudget / Math.max(0.05, riskPerUnit * lotSize)),
          );
          const quantity = lots * lotSize;
          const marginRequired = round2(entryPrice * quantity); // Option buyer pays 100% premium

          return {
            entryPrice,
            stopLoss,
            target1,
            target2,
            riskPerShare: riskPerUnit,
            quantity,
            capitalRequired: marginRequired,
            riskAmount: round2(quantity * riskPerUnit),
            instrumentType: side === 'BUY' ? 'OPT_CE' : 'OPT_PE',
            contractLabel: `${stock.symbol} ${strike} ${leg}`,
            lotSize,
            lots,
            expiry,
            strike,
            marginRequired,
            // Store spotEntry inside entryBasis for path-independent ATM delta MTM estimates
            entryBasis: spotEntry,
            fnoAvailable: true,
          };
        }
      }

      // Futures sizing (primary default mode, or when ATM option leg lacks LTP)
      const futLtp =
        oi.nearFutureLtp && oi.nearFutureLtp > 0 ? oi.nearFutureLtp : spotEntry;
      const entryBasis = round2(futLtp - spotEntry);
      const entryPrice = round2(futLtp);
      const stopLoss = round2(spotStop + entryBasis);
      const target1 = round2(spotT1 + entryBasis);
      const target2 = round2(spotT2 + entryBasis);
      const lots = Math.max(
        1,
        Math.floor(targetRiskBudget / Math.max(0.05, spotRisk * lotSize)),
      );
      const quantity = lots * lotSize;
      const marginRequired = round2(entryPrice * quantity * 0.2); // ~20% realistic NSE SPAN+Exposure est.

      return {
        entryPrice,
        stopLoss,
        target1,
        target2,
        riskPerShare: spotRisk,
        quantity,
        capitalRequired: marginRequired,
        riskAmount: round2(quantity * spotRisk),
        instrumentType: 'FUT',
        contractLabel: oi.nearFutureContract || `${stock.symbol} FUT`,
        lotSize,
        lots,
        expiry,
        strike: 0,
        marginRequired,
        entryBasis,
        fnoAvailable: true,
      };
    }

    // F&O contract still loading or stock is not in NSE F&O segment
    return {
      entryPrice: spotEntry,
      stopLoss: spotStop,
      target1: spotT1,
      target2: spotT2,
      riskPerShare: spotRisk,
      quantity: 1,
      capitalRequired: round2(spotEntry * 0.2),
      riskAmount: spotRisk,
      instrumentType: mode === 'OPT' ? (side === 'BUY' ? 'OPT_CE' : 'OPT_PE') : 'FUT',
      contractLabel: mode === 'OPT' ? `${stock.symbol} OPT` : `${stock.symbol} FUT`,
      lotSize: 1,
      lots: 1,
      expiry: '',
      strike: 0,
      marginRequired: round2(spotEntry * 0.2),
      entryBasis: 0,
      fnoAvailable: false,
    };
  }

  // US Derivatives paper simulation (100-share Options contracts or mini Futures)
  if (mode === 'OPT') {
    const lotSize = 100;
    const strike = Math.max(1, Math.round(spotEntry / 5) * 5);
    const leg = side === 'BUY' ? 'C' : 'P';
    const entryPrice = roundTick(Math.max(0.5, spotEntry * 0.035));
    const riskPerUnit = roundTick(Math.max(0.1, entryPrice * 0.2));
    const stopLoss = roundTick(Math.max(0.05, entryPrice - riskPerUnit));
    const target1 = roundTick(entryPrice + riskPerUnit * Math.min(2.5, rules.target1RR));
    const target2 = roundTick(entryPrice + riskPerUnit * Math.min(4.0, rules.target2RR));
    const lots = Math.max(
      1,
      Math.floor(targetRiskBudget / Math.max(0.05, riskPerUnit * lotSize)),
    );
    const quantity = lots * lotSize;
    const marginRequired = round2(entryPrice * quantity);

    return {
      entryPrice,
      stopLoss,
      target1,
      target2,
      riskPerShare: riskPerUnit,
      quantity,
      capitalRequired: marginRequired,
      riskAmount: round2(quantity * riskPerUnit),
      instrumentType: side === 'BUY' ? 'OPT_CE' : 'OPT_PE',
      contractLabel: `${stock.symbol} ${strike}${leg}`,
      lotSize,
      lots,
      expiry: '',
      strike,
      marginRequired,
      entryBasis: spotEntry,
      fnoAvailable: true,
    };
  }

  const maxSlotNotional = (rules.capital / Math.max(1, rules.maxOpenPositions)) * 5;
  const qtyByRisk = Math.floor(targetRiskBudget / spotRisk);
  const qtyByMargin = Math.floor(maxSlotNotional / Math.max(spotEntry, 0.01));
  const quantity = Math.max(1, Math.min(qtyByRisk, qtyByMargin));
  const marginRequired = round2(quantity * spotEntry * 0.2);

  return {
    entryPrice: spotEntry,
    stopLoss: spotStop,
    target1: spotT1,
    target2: spotT2,
    riskPerShare: spotRisk,
    quantity,
    capitalRequired: marginRequired,
    riskAmount: round2(quantity * spotRisk),
    instrumentType: 'FUT',
    contractLabel: `${stock.symbol} FUT`,
    lotSize: 1,
    lots: quantity,
    expiry: '',
    strike: 0,
    marginRequired,
    entryBasis: 0,
    fnoAvailable: true,
  };
}

/**
 * Evaluates every stock against the active market bias and intraday rule checklist,
 * producing ranked F&O trade candidates with exact lot sizing, contract label, stop, and targets.
 */
export function evaluateAutoTradeCandidates(
  stocks: StockQuote[],
  biasReport: MarketBiasReport,
  sectorStats: SectorStat[],
  rules: AutoTradeRules,
  oiSummaryBySymbol?: Map<string, OISummaryItem>,
): AutoTradeCandidate[] {
  const sectorRFMap = new Map(sectorStats.map((s) => [s.sector, s.avgRFactor]));

  const candidates = stocks
    .filter((s) => s.market === biasReport.market)
    .map((stock): AutoTradeCandidate => {
      const stockDir: TradeSide = stock.changePct >= 0 ? 'BUY' : 'SELL';
      const alignedWithBias =
        biasReport.allowedSide !== 'NONE' && stockDir === biasReport.allowedSide;
      const counterTrend =
        biasReport.allowedSide !== 'NONE' && stockDir !== biasReport.allowedSide;
      const side: TradeSide =
        biasReport.allowedSide === 'NONE' ? stockDir : stockDir;

      const sectorAvgRFactor = sectorRFMap.get(stock.sector) ?? stock.rFactor;

      const biasPassed =
        biasReport.allowedSide === 'NONE'
          ? false
          : alignedWithBias ||
            (rules.allowCounterTrend &&
              stock.rFactor >= Math.max(rules.minRFactor, 2.2) &&
              Math.abs(stock.changePct) >= 0.5);

      const rfPassed = stock.rFactor >= rules.minRFactor;
      const rvolPassed = stock.relVolume >= rules.minRelVolume;
      const vwapPassed =
        side === 'BUY'
          ? stock.vwapDiffPct > 0 && stock.changePct > 0
          : stock.vwapDiffPct < 0 && stock.changePct < 0;
      const rsiPassed =
        side === 'BUY'
          ? stock.rsi <= rules.rsiLongMax && stock.rsi >= 42
          : stock.rsi >= rules.rsiShortMin && stock.rsi <= 58;
      const sectorPassed = sectorAvgRFactor >= 1.5;

      const checks: SetupCheck[] = [
        {
          label: 'Bias Align',
          passed: biasPassed,
          detail:
            biasReport.allowedSide === 'NONE'
              ? 'Market neutral — no directional edge'
              : alignedWithBias
                ? `${side} matches ${biasReport.bias.toUpperCase()} bias`
                : rules.allowCounterTrend && biasPassed
                  ? `Counter-trend allowed (0.5x risk)`
                  : `Conflicts with ${biasReport.bias.toUpperCase()} bias`,
        },
        {
          label: 'R-Factor',
          passed: rfPassed,
          detail: `${stock.rFactor.toFixed(2)} (min ${rules.minRFactor.toFixed(1)})`,
        },
        {
          label: 'R-Vol Pace',
          passed: rvolPassed,
          detail: `${stock.relVolume.toFixed(2)}x (min ${rules.minRelVolume.toFixed(2)}x)`,
        },
        {
          label: 'VWAP Hold',
          passed: vwapPassed,
          detail:
            side === 'BUY'
              ? `vs VWAP ${formatSignedPct(stock.vwapDiffPct)} (need > 0%)`
              : `vs VWAP ${formatSignedPct(stock.vwapDiffPct)} (need < 0%)`,
        },
        {
          label: 'RSI Guard',
          passed: rsiPassed,
          detail:
            side === 'BUY'
              ? `RSI ${stock.rsi.toFixed(1)} (42–${rules.rsiLongMax})`
              : `RSI ${stock.rsi.toFixed(1)} (${rules.rsiShortMin}–58)`,
        },
        {
          label: 'Sector Flow',
          passed: sectorPassed,
          detail: `${stock.sector} avg RF ${sectorAvgRFactor.toFixed(2)}`,
        },
      ];

      // Hard entry rules: first 5 checks must pass; Sector Flow boosts confidence
      const qualified =
        biasPassed && rfPassed && rvolPassed && vwapPassed && rsiPassed;

      let confidence = 0;
      if (biasPassed) confidence += alignedWithBias ? 24 : 12;
      if (rfPassed) confidence += Math.min(26, Math.round(stock.rFactor * 6));
      if (rvolPassed) confidence += Math.min(20, Math.round(stock.relVolume * 8));
      if (vwapPassed) confidence += 14;
      if (rsiPassed) confidence += 10;
      if (sectorPassed) confidence += 6;
      confidence = clamp(confidence, 0, 100);

      const levels = computeRiskLevels(
        stock,
        side,
        rules,
        counterTrend,
        oiSummaryBySymbol?.get(stock.symbol),
      );
      const firstFailed = checks.find((c) => !c.passed);
      const reason = qualified
        ? `${levels.instrumentType === 'FUT' ? side : 'BUY'} ${levels.contractLabel} · ${levels.lots} lot (${levels.quantity}) · RF ${stock.rFactor.toFixed(2)}`
        : `Blocked: ${firstFailed?.label ?? 'Criteria'} (${firstFailed?.detail ?? ''})`;

      return {
        symbol: stock.symbol,
        name: stock.name,
        market: stock.market,
        sector: stock.sector,
        side,
        price: stock.price,
        changePct: stock.changePct,
        rFactor: stock.rFactor,
        relVolume: stock.relVolume,
        vwap: stock.vwap,
        vwapDiffPct: stock.vwapDiffPct,
        rsi: stock.rsi,
        atr: stock.atr,
        ...levels,
        confidence,
        sectorAvgRFactor,
        counterTrend,
        qualified,
        checks,
        reason,
      };
    });

  return candidates.sort((a, b) => {
    if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return b.rFactor - a.rFactor;
  });
}

export function computeUnrealizedPnL(
  position: Pick<PaperPosition, 'side' | 'entryPrice' | 'quantity'>,
  currentPrice: number,
): number {
  const diff =
    position.side === 'BUY'
      ? currentPrice - position.entryPrice
      : position.entryPrice - currentPrice;
  return round2(diff * position.quantity);
}

export function createPaperPositionFromCandidate(
  candidate: AutoTradeCandidate,
  bias: MarketBias,
  nowMs = Date.now(),
): PaperPosition {
  const safeSym = candidate.symbol.replace(/[^a-zA-Z0-9_-]/g, '_');
  const instrumentType = candidate.instrumentType ?? 'FUT';
  // Long Options (both CE and PE) are always BUY positions paying premium
  const positionSide: TradeSide =
    instrumentType === 'OPT_CE' || instrumentType === 'OPT_PE' ? 'BUY' : candidate.side;
  const lotSize = Math.max(1, candidate.lotSize ?? 1);
  const lots = Math.max(1, candidate.lots ?? Math.max(1, Math.round(candidate.quantity / lotSize)));
  const contractLabel = candidate.contractLabel ?? `${candidate.symbol} FUT`;

  return {
    id: `pos-${safeSym}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    symbol: candidate.symbol,
    market: candidate.market,
    sector: candidate.sector,
    side: positionSide,
    quantity: candidate.quantity,
    initialQuantity: candidate.quantity,
    entryPrice: candidate.entryPrice,
    currentPrice: candidate.entryPrice,
    stopLoss: candidate.stopLoss,
    target1: candidate.target1,
    target2: candidate.target2,
    t1Hit: false,
    rFactorAtEntry: candidate.rFactor,
    relVolumeAtEntry: candidate.relVolume,
    biasAtEntry: bias,
    counterTrend: candidate.counterTrend,
    openedAt: nowMs,
    unrealizedPnL: 0,
    realizedPnL: 0,
    reason: candidate.reason,
    instrumentType,
    contractLabel,
    lotSize,
    lots,
    expiry: candidate.expiry ?? '',
    strike: candidate.strike ?? 0,
    marginRequired: candidate.marginRequired ?? round2(candidate.entryPrice * candidate.quantity * 0.2),
    entryBasis: candidate.entryBasis ?? 0,
  };
}

export interface PaperTickResult {
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  events: { symbol: string; market: MarketCode; message: string; reason: ExitReason }[];
}

/**
 * Computes the live F&O contract price for a paper position using live Groww F&O quotes
 * when available, falling back to path-independent basis (Futures) or ATM delta 0.50 (Options).
 */
export function resolveLivePositionPrice(
  pos: PaperPosition,
  spotPrice: number,
  oi?: OISummaryItem,
): number {
  const inst = pos.instrumentType ?? 'FUT';
  if (inst === 'OPT_CE') {
    if (
      oi?.available &&
      oi.atmStrike === pos.strike &&
      oi.atmCallLtp &&
      oi.atmCallLtp > 0
    ) {
      return roundTick(oi.atmCallLtp);
    }
    const entrySpot = pos.entryBasis && pos.entryBasis > 0 ? pos.entryBasis : spotPrice;
    return roundTick(Math.max(0.05, pos.entryPrice + (spotPrice - entrySpot) * 0.5));
  }
  if (inst === 'OPT_PE') {
    if (
      oi?.available &&
      oi.atmStrike === pos.strike &&
      oi.atmPutLtp &&
      oi.atmPutLtp > 0
    ) {
      return roundTick(oi.atmPutLtp);
    }
    const entrySpot = pos.entryBasis && pos.entryBasis > 0 ? pos.entryBasis : spotPrice;
    return roundTick(Math.max(0.05, pos.entryPrice + (entrySpot - spotPrice) * 0.5));
  }
  // Futures
  if (
    oi?.available &&
    oi.nearFutureContract &&
    pos.contractLabel === oi.nearFutureContract &&
    oi.nearFutureLtp &&
    oi.nearFutureLtp > 0
  ) {
    return round2(oi.nearFutureLtp);
  }
  return round2(Math.max(0.05, spotPrice + (pos.entryBasis ?? 0)));
}

/**
 * Updates live F&O P&L and automatically triggers Stop-Loss, lot-aware Target 1
 * (books 50% of lots when >= 2 lots and sets remaining SL to Cost), and Target 2 exits.
 */
export function processPaperPositionsTick(
  openPositions: PaperPosition[],
  stocks: StockQuote[],
  nowMs = Date.now(),
  oiSummaryBySymbol?: Map<string, OISummaryItem>,
): PaperTickResult {
  const stockByKey = new Map(stocks.map((s) => [`${s.market}:${s.symbol}`, s]));
  const nextOpen: PaperPosition[] = [];
  const newlyClosed: ClosedPaperTrade[] = [];
  const events: PaperTickResult['events'] = [];

  for (const pos of openPositions) {
    if (
      pos.sector === 'Gold Futures' ||
      pos.sector === 'Crypto Spot' ||
      pos.sector === 'Crypto Futures' ||
      pos.symbol === 'GC=F' ||
      pos.symbol === 'MGC' ||
      pos.symbol === 'GC' ||
      pos.symbol === 'BTC-SPOT' ||
      pos.symbol === 'BTC-FUT' ||
      pos.symbol === 'ETH-SPOT' ||
      pos.symbol === 'ETH-FUT'
    ) {
      nextOpen.push(pos);
      continue;
    }
    const live = stockByKey.get(`${pos.market}:${pos.symbol}`);
    if (!live) {
      nextOpen.push(pos);
      continue;
    }

    const price = resolveLivePositionPrice(
      pos,
      live.price,
      oiSummaryBySymbol?.get(pos.symbol),
    );
    const isBuy = pos.side === 'BUY';
    const label = pos.contractLabel || pos.symbol;
    const lotSize = Math.max(1, pos.lotSize ?? 1);
    const currentLots = Math.max(1, Math.round(pos.quantity / lotSize));

    // 1. Check Stop Loss first (capital protection priority)
    const slHit = isBuy ? price <= pos.stopLoss : price >= pos.stopLoss;
    if (slHit) {
      const exitPrice = round2(pos.stopLoss);
      const pnl = computeUnrealizedPnL(pos, exitPrice);
      const pnlPct = round2(
        ((isBuy ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) /
          Math.max(pos.entryPrice, 0.01)) *
          100,
      );
      newlyClosed.push({
        id: `close-${pos.id}-sl-${nowMs}`,
        symbol: pos.symbol,
        market: pos.market,
        sector: pos.sector,
        side: pos.side,
        quantity: pos.quantity,
        entryPrice: pos.entryPrice,
        exitPrice,
        pnl,
        pnlPct,
        exitReason: 'SL_HIT',
        biasAtEntry: pos.biasAtEntry,
        openedAt: pos.openedAt,
        closedAt: nowMs,
        note: pos.t1Hit ? 'Cost SL hit after T1' : 'Stop-loss triggered',
        instrumentType: pos.instrumentType ?? 'FUT',
        contractLabel: label,
        lotSize,
        lots: currentLots,
        expiry: pos.expiry ?? '',
        strike: pos.strike ?? 0,
      });
      events.push({
        symbol: pos.symbol,
        market: pos.market,
        reason: 'SL_HIT',
        message: `Auto Exit (SL) ${pos.side} ${label} @ ${formatPrice(exitPrice, pos.market)} (${pnl >= 0 ? '+' : ''}${formatPrice(pnl, pos.market)})`,
      });
      continue;
    }

    // Compute splittable 50% T1 booking qty (multi-lot F&O or lotSize === 1)
    const bookQty =
      lotSize > 1
        ? currentLots >= 2
          ? Math.floor(currentLots / 2) * lotSize
          : 0
        : pos.quantity >= 2
          ? Math.floor(pos.quantity / 2)
          : 0;
    const remainQty = pos.quantity - bookQty;
    const remainLots = Math.max(1, Math.round(remainQty / lotSize));
    const bookLots = lotSize > 1 ? Math.round(bookQty / lotSize) : bookQty;

    // 2. Check Target 2 (if T1 wasn't hit yet and position is splittable, book 50% at T1 + 50% at T2)
    const t2Hit = isBuy ? price >= pos.target2 : price <= pos.target2;
    if (t2Hit) {
      const exitPrice2 = round2(pos.target2);
      if (!pos.t1Hit && bookQty > 0 && remainQty > 0) {
        const exitPrice1 = round2(pos.target1);
        const pnl1 = computeUnrealizedPnL(
          { side: pos.side, entryPrice: pos.entryPrice, quantity: bookQty },
          exitPrice1,
        );
        const pnlPct1 = round2(
          ((isBuy ? exitPrice1 - pos.entryPrice : pos.entryPrice - exitPrice1) /
            Math.max(pos.entryPrice, 0.01)) *
            100,
        );
        const pnl2 = computeUnrealizedPnL(
          { side: pos.side, entryPrice: pos.entryPrice, quantity: remainQty },
          exitPrice2,
        );
        const pnlPct2 = round2(
          ((isBuy ? exitPrice2 - pos.entryPrice : pos.entryPrice - exitPrice2) /
            Math.max(pos.entryPrice, 0.01)) *
            100,
        );
        newlyClosed.push(
          {
            id: `close-${pos.id}-t1-${nowMs}`,
            symbol: pos.symbol,
            market: pos.market,
            sector: pos.sector,
            side: pos.side,
            quantity: bookQty,
            entryPrice: pos.entryPrice,
            exitPrice: exitPrice1,
            pnl: pnl1,
            pnlPct: pnlPct1,
            exitReason: 'T1_HIT',
            biasAtEntry: pos.biasAtEntry,
            openedAt: pos.openedAt,
            closedAt: nowMs,
            note:
              lotSize > 1
                ? `Booked ${bookLots} lot(s) at T1 · SL at Cost`
                : 'Partial 50% booked at T1 · SL at Cost',
            instrumentType: pos.instrumentType ?? 'FUT',
            contractLabel: label,
            lotSize,
            lots: bookLots,
            expiry: pos.expiry ?? '',
            strike: pos.strike ?? 0,
          },
          {
            id: `close-${pos.id}-t2-${nowMs}`,
            symbol: pos.symbol,
            market: pos.market,
            sector: pos.sector,
            side: pos.side,
            quantity: remainQty,
            entryPrice: pos.entryPrice,
            exitPrice: exitPrice2,
            pnl: pnl2,
            pnlPct: pnlPct2,
            exitReason: 'T2_HIT',
            biasAtEntry: pos.biasAtEntry,
            openedAt: pos.openedAt,
            closedAt: nowMs,
            note: 'Target 2 achieved on remaining 50%',
            instrumentType: pos.instrumentType ?? 'FUT',
            contractLabel: label,
            lotSize,
            lots: remainLots,
            expiry: pos.expiry ?? '',
            strike: pos.strike ?? 0,
          },
        );
        events.push({
          symbol: pos.symbol,
          market: pos.market,
          reason: 'T2_HIT',
          message: `Auto Exit (T1+T2) ${pos.side} ${label} · T1 ${formatPrice(exitPrice1, pos.market)} + T2 ${formatPrice(exitPrice2, pos.market)} (+${formatPrice(round2(pnl1 + pnl2), pos.market)})`,
        });
        continue;
      }

      const pnl = computeUnrealizedPnL(pos, exitPrice2);
      const pnlPct = round2(
        ((isBuy ? exitPrice2 - pos.entryPrice : pos.entryPrice - exitPrice2) /
          Math.max(pos.entryPrice, 0.01)) *
          100,
      );
      newlyClosed.push({
        id: `close-${pos.id}-t2-${nowMs}`,
        symbol: pos.symbol,
        market: pos.market,
        sector: pos.sector,
        side: pos.side,
        quantity: pos.quantity,
        entryPrice: pos.entryPrice,
        exitPrice: exitPrice2,
        pnl,
        pnlPct,
        exitReason: 'T2_HIT',
        biasAtEntry: pos.biasAtEntry,
        openedAt: pos.openedAt,
        closedAt: nowMs,
        note: 'Full Target 2 achieved',
        instrumentType: pos.instrumentType ?? 'FUT',
        contractLabel: label,
        lotSize,
        lots: currentLots,
        expiry: pos.expiry ?? '',
        strike: pos.strike ?? 0,
      });
      events.push({
        symbol: pos.symbol,
        market: pos.market,
        reason: 'T2_HIT',
        message: `Auto Exit (T2) ${pos.side} ${label} @ ${formatPrice(exitPrice2, pos.market)} (+${formatPrice(pnl, pos.market)})`,
      });
      continue;
    }

    // 3. Check Target 1 (lot-aware partial booking + move SL to entry Cost)
    const t1Hit = !pos.t1Hit && (isBuy ? price >= pos.target1 : price <= pos.target1);
    if (t1Hit) {
      const exitPrice = round2(pos.target1);
      let partialPnl = 0;

      if (bookQty > 0) {
        partialPnl = computeUnrealizedPnL(
          { side: pos.side, entryPrice: pos.entryPrice, quantity: bookQty },
          exitPrice,
        );
        const pnlPct = round2(
          ((isBuy ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) /
            Math.max(pos.entryPrice, 0.01)) *
            100,
        );
        newlyClosed.push({
          id: `close-${pos.id}-t1-${nowMs}`,
          symbol: pos.symbol,
          market: pos.market,
          sector: pos.sector,
          side: pos.side,
          quantity: bookQty,
          entryPrice: pos.entryPrice,
          exitPrice,
          pnl: partialPnl,
          pnlPct,
          exitReason: 'T1_HIT',
          biasAtEntry: pos.biasAtEntry,
          openedAt: pos.openedAt,
          closedAt: nowMs,
          note:
            lotSize > 1
              ? `Booked ${bookLots} lot(s) at T1 · SL at Cost`
              : 'Partial 50% booked at T1 · SL at Cost',
          instrumentType: pos.instrumentType ?? 'FUT',
          contractLabel: label,
          lotSize,
          lots: bookLots,
          expiry: pos.expiry ?? '',
          strike: pos.strike ?? 0,
        });
      }

      const ratio = pos.quantity > 0 ? remainQty / pos.quantity : 0.5;
      const updated: PaperPosition = {
        ...pos,
        quantity: remainQty,
        lots: remainLots,
        marginRequired:
          pos.marginRequired !== undefined ? round2(pos.marginRequired * ratio) : undefined,
        currentPrice: price,
        stopLoss: pos.entryPrice, // Keep remaining SL strictly at entry cost
        t1Hit: true,
        realizedPnL: round2(pos.realizedPnL + partialPnl),
        unrealizedPnL: computeUnrealizedPnL(
          { side: pos.side, entryPrice: pos.entryPrice, quantity: remainQty },
          price,
        ),
      };
      nextOpen.push(updated);
      events.push({
        symbol: pos.symbol,
        market: pos.market,
        reason: 'T1_HIT',
        message:
          bookQty > 0
            ? `Target 1 Hit ${label} @ ${formatPrice(exitPrice, pos.market)} · SL at Cost`
            : `Target 1 Hit ${label} · Holding 1 lot, SL at Cost`,
      });
      continue;
    }

    // Still open — update mark-to-market price and P&L
    nextOpen.push({
      ...pos,
      currentPrice: price,
      unrealizedPnL: computeUnrealizedPnL(pos, price),
    });
  }

  return { openPositions: nextOpen, closedTrades: newlyClosed, events };
}

export function computeDailyPnL(
  closedTrades: ClosedPaperTrade[],
  openPositions: PaperPosition[],
  market: MarketCode,
  dayKey: string,
): { realized: number; unrealized: number; total: number; winRate: number; tradeCount: number } {
  const todayClosed = closedTrades.filter(
    (t) => t.market === market && getTodayKey(t.closedAt) === dayKey,
  );
  const realized = round2(todayClosed.reduce((sum, t) => sum + t.pnl, 0));
  const unrealized = round2(
    openPositions
      .filter((p) => p.market === market)
      .reduce((sum, p) => sum + p.unrealizedPnL, 0),
  );
  const wins = todayClosed.filter((t) => t.pnl > 0).length;
  return {
    realized,
    unrealized,
    total: round2(realized + unrealized),
    winRate: todayClosed.length > 0 ? Math.round((wins / todayClosed.length) * 100) : 0,
    tradeCount: todayClosed.length,
  };
}

export function isDailyLossLimitHit(
  closedTrades: ClosedPaperTrade[],
  openPositions: PaperPosition[],
  rules: AutoTradeRules,
  market: MarketCode,
  dayKey: string,
): boolean {
  const { total } = computeDailyPnL(closedTrades, openPositions, market, dayKey);
  const maxLoss = (rules.capital * rules.maxDailyLossPct) / 100;
  return maxLoss > 0 && total <= -maxLoss;
}

/**
 * Counts distinct trades entered on the given day for a market.
 * Deduplicates by symbol + side + openedAt so a T1 partial booking plus final exit
 * counts as a single trade rather than two.
 */
export function computeDailyTradesTaken(
  openPositions: PaperPosition[],
  closedTrades: ClosedPaperTrade[],
  market: MarketCode,
  dayKey: string,
): number {
  const seen = new Set<string>();
  for (const pos of openPositions) {
    if (pos.market === market && getTodayKey(pos.openedAt) === dayKey) {
      seen.add(`${pos.symbol}:${pos.side}:${pos.openedAt}`);
    }
  }
  for (const trade of closedTrades) {
    if (trade.market === market && getTodayKey(trade.openedAt) === dayKey) {
      seen.add(`${trade.symbol}:${trade.side}:${trade.openedAt}`);
    }
  }
  return seen.size;
}

export function isDailyTradeLimitHit(
  openPositions: PaperPosition[],
  closedTrades: ClosedPaperTrade[],
  rules: AutoTradeRules,
  market: MarketCode,
  dayKey: string,
): boolean {
  const cap = Math.max(1, Math.round(rules.maxTradesPerDay || 5));
  return computeDailyTradesTaken(openPositions, closedTrades, market, dayKey) >= cap;
}

/**
 * Distills a large candidate list down to the highest-conviction Top N setups
 * (default 5), optionally capping at 1 pick per sector in the primary pass so the
 * trader does not stack correlated intraday risk.
 */
export function pickTopTradeSetups(
  candidates: AutoTradeCandidate[],
  limit = 5,
  onePerSector = true,
): AutoTradeCandidate[] {
  const target = Math.max(1, Math.round(limit));
  const picked: AutoTradeCandidate[] = [];
  const pickedSymbols = new Set<string>();
  const usedSectors = new Set<string>();

  const tryPick = (pool: AutoTradeCandidate[], enforceSector: boolean) => {
    for (const c of pool) {
      if (picked.length >= target) break;
      if (pickedSymbols.has(c.symbol)) continue;
      if (enforceSector && usedSectors.has(c.sector)) continue;
      picked.push(c);
      pickedSymbols.add(c.symbol);
      usedSectors.add(c.sector);
    }
  };

  // Candidates arrive pre-sorted (qualified first -> confidence -> rFactor)
  const qualified = candidates.filter((c) => c.qualified);
  tryPick(qualified, onePerSector);
  if (picked.length < target && onePerSector) {
    tryPick(qualified, false);
  }
  return picked;
}

export function buildBrokerTicketText(c: AutoTradeCandidate): string {
  const inst = c.instrumentType ?? 'FUT';
  const sideLabel = inst === 'OPT_CE' || inst === 'OPT_PE' ? 'BUY' : c.side;
  const label = c.contractLabel || `${c.symbol} FUT`;
  const lots = c.lots ?? 1;
  const lotSize = c.lotSize ?? c.quantity;
  const margin = c.marginRequired ?? c.capitalRequired;
  return [
    `${sideLabel} ${label} (${c.market} F&O / NRML)`,
    `Lots: ${lots} x ${lotSize} (${c.quantity} qty) | Entry: ${formatPrice(c.entryPrice, c.market)}`,
    `Est. Margin: ${formatPrice(margin, c.market)} | Stop Loss: ${formatPrice(c.stopLoss, c.market)} (Risk: ${formatPrice(c.riskAmount, c.market)})`,
    `Target 1: ${formatPrice(c.target1, c.market)} | Target 2: ${formatPrice(c.target2, c.market)}`,
    `R-Factor: ${c.rFactor.toFixed(2)} | R-Vol: ${c.relVolume.toFixed(2)}x | RSI: ${c.rsi.toFixed(1)}`,
  ].join('\n');
}

export function exportTradesToCSV(trades: ClosedPaperTrade[]): string {
  const header = [
    'Closed At',
    'Market',
    'Symbol',
    'Contract',
    'Instrument',
    'Sector',
    'Side',
    'Lots',
    'Lot Size',
    'Qty',
    'Entry',
    'Exit',
    'P&L',
    'P&L %',
    'Exit Reason',
    'Bias At Entry',
    'Expiry',
    'Note',
  ].join(',');

  const escape = (v: string | number) => {
    const str = String(v);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = trades.map((t) =>
    [
      new Date(t.closedAt).toISOString(),
      t.market,
      t.symbol,
      t.contractLabel ?? `${t.symbol} FUT`,
      t.instrumentType ?? 'FUT',
      t.sector,
      t.side,
      t.lots ?? 1,
      t.lotSize ?? t.quantity,
      t.quantity,
      t.entryPrice.toFixed(2),
      t.exitPrice.toFixed(2),
      t.pnl.toFixed(2),
      t.pnlPct.toFixed(2),
      t.exitReason,
      t.biasAtEntry,
      t.expiry ?? '',
      t.note,
    ]
      .map(escape)
      .join(','),
  );

  return [header, ...rows].join('\n');
}
