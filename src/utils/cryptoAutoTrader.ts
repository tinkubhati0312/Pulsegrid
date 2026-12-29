import type {
  Candle,
  ClosedPaperTrade,
  CryptoAssetSymbol,
  CryptoDeskResponse,
  CryptoInstrumentMode,
  CryptoMarketTicker,
  ExitReason,
  GoldIntradayPoint,
  GoldOrderBook,
  MarketBias,
  PaperPosition,
  SetupCheck,
  StockQuote,
  TradeSide,
} from '../types/market.ts';
import { computeUnrealizedPnL, getTodayKey } from './autoTrader.ts';
import {
  calculateATR,
  calculateEMA,
  calculateRSI,
  calculateVWAP,
  classifySignal,
} from './indicators.ts';
import { computeDomWallStats, type DomWallStats } from './xauusdAutoTrader.ts';

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10_000) / 10_000;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export type CryptoDeskSymbol = 'BTC-SPOT' | 'BTC-FUT' | 'ETH-SPOT' | 'ETH-FUT';
export type CryptoAssetFilter = 'ALL' | 'BTC' | 'ETH';

export const CRYPTO_DESK_SYMBOLS: CryptoDeskSymbol[] = [
  'BTC-SPOT',
  'BTC-FUT',
  'ETH-SPOT',
  'ETH-FUT',
];

export interface CryptoAutoRules {
  enabled: boolean;
  spotEnabled: boolean;
  futuresEnabled: boolean;
  assetFilter: CryptoAssetFilter;
  capital: number;
  riskPerTradePct: number;
  futuresLeverage: number; // 1x - 10x
  maxOpenPositions: number;
  maxTradesPerDay: number;
  maxDailyLossPct: number;
  minConfidence: number;
  domTriggerPct: number;
  exitOnDomFlip: boolean;
}

export const DEFAULT_CRYPTO_AUTO_RULES: CryptoAutoRules = {
  enabled: false,
  spotEnabled: true,
  futuresEnabled: true,
  assetFilter: 'ALL',
  capital: 25_000,
  riskPerTradePct: 1.0,
  futuresLeverage: 5,
  maxOpenPositions: 2,
  maxTradesPerDay: 6,
  maxDailyLossPct: 3.0,
  minConfidence: 60,
  domTriggerPct: 55,
  exitOnDomFlip: false,
};

export interface CryptoTradePlan {
  id: string;
  symbol: CryptoDeskSymbol;
  asset: CryptoAssetSymbol;
  mode: CryptoInstrumentMode;
  instId: string;
  title: string;
  subtitle: string;
  side: TradeSide;
  contractLabel: string;
  quantity: number; // Coins (e.g. 0.05 BTC or 0.80 ETH)
  leverage: number; // 1 for Spot, futuresLeverage for Perp Futures
  notionalUsd: number;
  marginRequired: number;
  riskAmount: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskPerCoin: number;
  rrT1: number;
  rrT2: number;
  confidence: number;
  domBuyPressurePct: number;
  fundingRatePct?: number;
  basisUsd?: number;
  qualified: boolean;
  checks: SetupCheck[];
  reason: string;
}

export interface CryptoAutoEvaluation {
  btcBias: MarketBias;
  ethBias: MarketBias;
  btcScore: number;
  ethScore: number;
  domBySymbol: Record<CryptoDeskSymbol, DomWallStats>;
  domFlipAgainst: Record<CryptoDeskSymbol, (side: TradeSide) => boolean>;
  plans: CryptoTradePlan[];
  qualifiedPlans: CryptoTradePlan[];
}

export function isCryptoPosition(
  pos: Pick<PaperPosition, 'symbol' | 'sector'>,
): boolean {
  return (
    CRYPTO_DESK_SYMBOLS.includes(pos.symbol as CryptoDeskSymbol) ||
    pos.sector === 'Crypto Spot' ||
    pos.sector === 'Crypto Futures'
  );
}

export function getCryptoAssetFromSymbol(symbol: string): CryptoAssetSymbol {
  return symbol.toUpperCase().startsWith('ETH') ? 'ETH' : 'BTC';
}

export function getCryptoModeFromPosition(
  pos: Pick<PaperPosition, 'symbol' | 'sector'>,
): CryptoInstrumentMode {
  if (pos.symbol.toUpperCase().endsWith('-SPOT') || pos.sector === 'Crypto Spot') {
    return 'SPOT';
  }
  return 'FUT';
}

export function formatCryptoCoinQty(qty: number, asset: CryptoAssetSymbol): string {
  const clean = round4(qty);
  const dec = clean >= 1 ? 3 : 4;
  return `${clean.toFixed(dec)} ${asset}`;
}

export function formatCryptoContractLabel(
  symbol: CryptoDeskSymbol | string,
  qty: number,
): string {
  const asset = getCryptoAssetFromSymbol(symbol);
  const mode = symbol.endsWith('-SPOT') ? 'Spot' : 'Perp';
  return `${asset}/USDT ${mode} (${formatCryptoCoinQty(qty, asset)})`;
}

/**
 * Converts a live BTC/ETH Spot or Futures ticker + OHLCV candles into a StockQuote
 * so the shared LiveChart canvas renders indicators (VWAP, EMA20, EMA50, BB, RSI) cleanly.
 */
export function cryptoTickerToStockQuote(
  ticker: CryptoMarketTicker | null,
  candles: Candle[],
  fallbackPts: GoldIntradayPoint[] = [],
): StockQuote {
  const asset: CryptoAssetSymbol = ticker?.asset ?? 'BTC';
  const mode: CryptoInstrumentMode = ticker?.mode ?? 'FUT';
  const sym: CryptoDeskSymbol = `${asset}-${mode}`;
  const price = ticker?.price ?? candles[candles.length - 1]?.close ?? fallbackPts[fallbackPts.length - 1]?.price ?? 0;
  const open24h = ticker?.open24h && ticker.open24h > 0 ? ticker.open24h : price;
  const high24h = ticker?.high24h && ticker.high24h > 0 ? ticker.high24h : price;
  const low24h = ticker?.low24h && ticker.low24h > 0 ? ticker.low24h : price;
  const change = ticker?.change ?? round2(price - open24h);
  const changePct = ticker?.changePct ?? (open24h > 0 ? round2((change / open24h) * 100) : 0);

  const syntheticCandles: Candle[] =
    candles.length > 0
      ? candles
      : fallbackPts.map((pt, i) => {
          const prev = i > 0 ? fallbackPts[i - 1].price : pt.price;
          return {
            time: pt.time,
            open: prev,
            high: Math.max(prev, pt.price),
            low: Math.min(prev, pt.price),
            close: pt.price,
            volume: 100,
          };
        });

  const closes = syntheticCandles.map((c) => c.close);
  const vwapSeries = calculateVWAP(syntheticCandles);
  const ema20Series = calculateEMA(closes, 20);
  const ema50Series = calculateEMA(closes, 50);
  const rsiSeries = calculateRSI(closes, 14);
  const atrRaw = calculateATR(syntheticCandles, 14);

  const vwap = round2(vwapSeries[vwapSeries.length - 1] ?? price);
  const ema20 = round2(ema20Series[ema20Series.length - 1] ?? price);
  const ema50 = round2(ema50Series[ema50Series.length - 1] ?? price);
  const rsi = round2(rsiSeries[rsiSeries.length - 1] ?? 50);
  const atr = round2(atrRaw > 0 ? atrRaw : Math.max(1, price * 0.005));
  const vwapDiffPct = vwap > 0 ? round2(((price - vwap) / vwap) * 100) : 0;

  const vols = syntheticCandles.map((c) => c.volume);
  const avgBarVol =
    vols.length > 1
      ? vols.slice(0, -1).reduce((s, v) => s + v, 0) / (vols.length - 1)
      : vols[0] ?? 1;
  const lastVol = vols[vols.length - 1] ?? avgBarVol;
  const relVolume = avgBarVol > 0 ? round2(clamp(lastVol / avgBarVol, 0.4, 6)) : 1;
  const rFactor = round2(clamp(Math.abs(changePct) * 0.55 + relVolume * 0.9, 0.5, 5));

  return {
    symbol: sym,
    name:
      mode === 'SPOT'
        ? `${asset}/USDT Spot (OKX)`
        : `${asset}/USDT Perpetual Futures (OKX)`,
    market: 'US',
    sector: mode === 'SPOT' ? 'Crypto Spot' : 'Crypto Futures',
    price: round2(price),
    prevClose: round2(open24h),
    open: round2(open24h),
    high: round2(high24h),
    low: round2(low24h),
    change: round2(change),
    changePct: round2(changePct),
    volume: Math.round(ticker?.volume24hUsd ?? ticker?.volume24h ?? 0),
    avgVolume: Math.round(ticker?.volume24hUsd ?? ticker?.volume24h ?? 0),
    relVolume,
    vwap,
    vwapDiffPct,
    ema20,
    ema50,
    rsi,
    atr,
    rFactor,
    marketCapLabel:
      mode === 'FUT' && ticker?.openInterestUsd
        ? `OI $${(ticker.openInterestUsd / 1_000_000_000).toFixed(2)}B`
        : '24/7 Spot',
    signal: classifySignal({ changePct, relVolume, rsi, vwapDiffPct }),
    tickDir: change > 0 ? 'up' : change < 0 ? 'down' : 'flat',
    tickSeq: 1,
    volatility: round2(price > 0 ? (atr / price) * 100 : 1),
    candles: syntheticCandles,
    sparkline: closes.slice(-24),
  };
}

function computeMomentumScore(
  ticker: CryptoMarketTicker | null,
  points: GoldIntradayPoint[],
  dom: DomWallStats,
): {
  score: number;
  bias: MarketBias;
  avg5mMove: number;
  emaFast: number;
  emaSlow: number;
  swingLow: number;
  swingHigh: number;
} {
  if (!ticker || ticker.price <= 0) {
    return {
      score: 0,
      bias: 'neutral',
      avg5mMove: 0,
      emaFast: 0,
      emaSlow: 0,
      swingLow: 0,
      swingHigh: 0,
    };
  }

  const closes = points.map((p) => p.price).filter((p) => Number.isFinite(p) && p > 0);
  if (closes.length === 0) closes.push(ticker.price);

  const emaFastSeries = calculateEMA(closes, Math.min(9, closes.length));
  const emaSlowSeries = calculateEMA(closes, Math.min(21, closes.length));
  const emaFast = emaFastSeries[emaFastSeries.length - 1] ?? ticker.price;
  const emaSlow = emaSlowSeries[emaSlowSeries.length - 1] ?? ticker.price;

  let moveSum = 0;
  for (let i = 1; i < closes.length; i += 1) {
    moveSum += Math.abs(closes[i] - closes[i - 1]);
  }
  const avg5mMove =
    closes.length > 1 ? moveSum / (closes.length - 1) : ticker.price * 0.0025;

  const recentWindow = closes.slice(-18);
  const swingLow = Math.min(...recentWindow);
  const swingHigh = Math.max(...recentWindow);

  let rawScore = 0;
  // 1. 24h drift (+/- 30 pts)
  rawScore += clamp(ticker.changePct * 7.5, -30, 30);
  // 2. Short-term 5m EMA stack (+/- 30 pts)
  const emaSpreadPct = emaSlow > 0 ? ((emaFast - emaSlow) / emaSlow) * 100 : 0;
  const priceVsFastPct = emaFast > 0 ? ((ticker.price - emaFast) / emaFast) * 100 : 0;
  rawScore += clamp(emaSpreadPct * 45 + priceVsFastPct * 35, -30, 30);
  // 3. 10-layer DOM pressure (+/- 30 pts)
  rawScore += clamp((dom.buyPressurePct - 50) * 1.4, -30, 30);
  // 4. Futures funding / basis nuance (+/- 10 pts)
  if (ticker.mode === 'FUT' && typeof ticker.fundingRatePct === 'number') {
    if (ticker.fundingRatePct > 0.04) rawScore -= 6; // Overheated longs
    else if (ticker.fundingRatePct < -0.02) rawScore += 6; // Squeeze potential
    else rawScore += clamp(ticker.fundingRatePct * 150, -5, 5);
  }

  const score = Math.round(clamp(rawScore, -100, 100));
  const bias: MarketBias = score >= 14 ? 'bullish' : score <= -14 ? 'bearish' : 'neutral';

  return {
    score,
    bias,
    avg5mMove,
    emaFast,
    emaSlow,
    swingLow,
    swingHigh,
  };
}

function sizeCryptoPosition(
  symbol: CryptoDeskSymbol,
  asset: CryptoAssetSymbol,
  mode: CryptoInstrumentMode,
  entryPrice: number,
  riskPerCoin: number,
  rules: CryptoAutoRules,
): {
  quantity: number;
  leverage: number;
  notionalUsd: number;
  marginRequired: number;
  riskAmount: number;
  contractLabel: string;
} {
  const leverage = mode === 'SPOT' ? 1 : clamp(Math.round(rules.futuresLeverage || 5), 1, 10);
  const capital = Math.max(100, rules.capital || 25_000);
  const riskBudget = Math.max(5, (capital * clamp(rules.riskPerTradePct || 1, 0.1, 10)) / 100);
  const minStep = asset === 'BTC' ? 0.002 : 0.02; // Even multiples so 50% TP1 split leaves >= 0.001 / 0.01

  const rawByRisk = riskBudget / Math.max(1, riskPerCoin);
  const maxNotional = capital * leverage * (mode === 'SPOT' ? 0.45 : 0.6);
  const maxByMargin = maxNotional / Math.max(1, entryPrice);
  const capped = Math.min(rawByRisk, maxByMargin);
  const steps = Math.max(1, Math.floor(capped / minStep));
  const quantity = round4(steps * minStep);
  const notionalUsd = round2(quantity * entryPrice);
  const marginRequired = round2(notionalUsd / leverage);
  const riskAmount = round2(quantity * riskPerCoin);

  return {
    quantity,
    leverage,
    notionalUsd,
    marginRequired,
    riskAmount,
    contractLabel: formatCryptoContractLabel(symbol, quantity),
  };
}

function buildPlanForInstrument(
  symbol: CryptoDeskSymbol,
  ticker: CryptoMarketTicker | null,
  orderBook: GoldOrderBook | null,
  points: GoldIntradayPoint[],
  rules: CryptoAutoRules,
): CryptoTradePlan | null {
  if (!ticker || ticker.price <= 0) return null;

  const asset = ticker.asset;
  const mode = ticker.mode;
  const dom = computeDomWallStats(orderBook);
  const mom = computeMomentumScore(ticker, points, dom);
  const domThresh = clamp(rules.domTriggerPct || 55, 51, 80);

  // Spot is long-only (BUY); Futures takes directional side (BUY or SELL)
  const side: TradeSide =
    mode === 'SPOT' ? 'BUY' : mom.score < 0 ? 'SELL' : 'BUY';

  const entryPrice = round2(
    side === 'BUY' ? (ticker.ask > 0 ? ticker.ask : ticker.price) : ticker.bid > 0 ? ticker.bid : ticker.price,
  );

  // Bounded volatility risk per coin
  const minRisk = round2(entryPrice * (asset === 'BTC' ? 0.0035 : 0.0045));
  const maxRisk = round2(entryPrice * (asset === 'BTC' ? 0.022 : 0.028));
  const baseVolRisk = Math.max(minRisk, mom.avg5mMove * 3.2);

  let rawStopDist = baseVolRisk;
  if (side === 'BUY') {
    const structStop = mom.swingLow > 0 ? entryPrice - mom.swingLow * 0.9985 : baseVolRisk;
    const domStop =
      dom.strongestBidWall && dom.strongestBidWall.price < entryPrice
        ? entryPrice - dom.strongestBidWall.price * 0.9985
        : baseVolRisk;
    rawStopDist = Math.max(baseVolRisk, Math.min(structStop, domStop) || baseVolRisk);
  } else {
    const structStop = mom.swingHigh > 0 ? mom.swingHigh * 1.0015 - entryPrice : baseVolRisk;
    const domStop =
      dom.strongestAskWall && dom.strongestAskWall.price > entryPrice
        ? dom.strongestAskWall.price * 1.0015 - entryPrice
        : baseVolRisk;
    rawStopDist = Math.max(baseVolRisk, Math.min(structStop, domStop) || baseVolRisk);
  }

  const riskPerCoin = round2(clamp(rawStopDist, minRisk, maxRisk));
  const stopLoss = round2(side === 'BUY' ? entryPrice - riskPerCoin : entryPrice + riskPerCoin);
  const rrT1 = 1.5;
  const rrT2 = 2.5;
  const target1 = round2(
    side === 'BUY' ? entryPrice + riskPerCoin * rrT1 : entryPrice - riskPerCoin * rrT1,
  );
  const target2 = round2(
    side === 'BUY' ? entryPrice + riskPerCoin * rrT2 : entryPrice - riskPerCoin * rrT2,
  );

  const sizing = sizeCryptoPosition(symbol, asset, mode, entryPrice, riskPerCoin, rules);

  const modeEnabled = mode === 'SPOT' ? rules.spotEnabled : rules.futuresEnabled;
  const assetAllowed = rules.assetFilter === 'ALL' || rules.assetFilter === asset;
  const trendAligned =
    mode === 'SPOT'
      ? mom.score >= 12 && ticker.price >= mom.emaSlow * 0.996
      : Math.abs(mom.score) >= 14;
  const domAligned =
    dom.totalBidOz + dom.totalAskOz > 0
      ? side === 'BUY'
        ? dom.buyPressurePct >= domThresh
        : dom.buyPressurePct <= 100 - domThresh
      : false;

  const spreadOk = ticker.spreadBps <= 12;
  const confidenceRaw =
    50 +
    Math.round(Math.abs(mom.score) * 0.32) +
    (domAligned ? 14 : -8) +
    (trendAligned ? 8 : -10) +
    (spreadOk ? 4 : -6);
  const confidence = clamp(confidenceRaw, 15, 98);
  const confOk = confidence >= clamp(rules.minConfidence || 60, 40, 95);

  const checks: SetupCheck[] = [
    {
      label: mode === 'SPOT' ? 'Spot Sleeve' : 'Futures Sleeve',
      passed: modeEnabled && assetAllowed,
      detail: !assetAllowed
        ? `Filter set to ${rules.assetFilter} only`
        : modeEnabled
          ? `${mode} enabled (${sizing.leverage}×)`
          : `${mode} disabled in settings`,
    },
    {
      label: 'Trend & Momentum',
      passed: trendAligned,
      detail:
        mode === 'SPOT'
          ? `Score ${mom.score >= 0 ? '+' : ''}${mom.score} (Spot BUY needs ≥ +12)`
          : `Score ${mom.score >= 0 ? '+' : ''}${mom.score} (${side})`,
    },
    {
      label: '10L DOM Pressure',
      passed: domAligned,
      detail:
        side === 'BUY'
          ? `${dom.buyPressurePct.toFixed(1)}% Bid (need ≥${domThresh}%)`
          : `${(100 - dom.buyPressurePct).toFixed(1)}% Ask (need ≥${domThresh}%)`,
    },
    {
      label: 'Confidence Gate',
      passed: confOk && spreadOk,
      detail: `${confidence}% (need ≥${rules.minConfidence}%) · Spread ${ticker.spreadBps.toFixed(2)} bps`,
    },
  ];

  const qualified = modeEnabled && assetAllowed && trendAligned && domAligned && confOk && spreadOk;
  const failed = checks.find((c) => !c.passed);

  return {
    id: `plan-${symbol.toLowerCase()}`,
    symbol,
    asset,
    mode,
    instId: ticker.instId,
    title: `${asset} ${mode === 'SPOT' ? 'Spot' : `Perp (${sizing.leverage}×)`} ${side}`,
    subtitle:
      mode === 'SPOT'
        ? `OKX ${ticker.instId} · Long-only accumulation`
        : `OKX ${ticker.instId} · Funding ${ticker.fundingRatePct !== undefined ? `${ticker.fundingRatePct >= 0 ? '+' : ''}${ticker.fundingRatePct.toFixed(4)}%` : 'Live'}`,
    side,
    contractLabel: sizing.contractLabel,
    quantity: sizing.quantity,
    leverage: sizing.leverage,
    notionalUsd: sizing.notionalUsd,
    marginRequired: sizing.marginRequired,
    riskAmount: sizing.riskAmount,
    entryPrice,
    stopLoss,
    target1,
    target2,
    riskPerCoin,
    rrT1,
    rrT2,
    confidence,
    domBuyPressurePct: dom.buyPressurePct,
    fundingRatePct: ticker.fundingRatePct,
    basisUsd: ticker.basisUsd,
    qualified,
    checks,
    reason: qualified
      ? `${side} ${sizing.contractLabel} · ${confidence}% conf · DOM ${dom.buyPressurePct.toFixed(0)}% Bid`
      : `Waiting: ${failed?.label ?? 'Trigger'} (${failed?.detail ?? ''})`,
  };
}

export function evaluateCryptoAutoPilot(
  desk: CryptoDeskResponse | null,
  rules: CryptoAutoRules,
): CryptoAutoEvaluation {
  const emptyDom = computeDomWallStats(null);
  const domBySymbol: Record<CryptoDeskSymbol, DomWallStats> = {
    'BTC-SPOT': desk ? computeDomWallStats(desk.orderBooks['BTC-SPOT']) : emptyDom,
    'BTC-FUT': desk ? computeDomWallStats(desk.orderBooks['BTC-FUT']) : emptyDom,
    'ETH-SPOT': desk ? computeDomWallStats(desk.orderBooks['ETH-SPOT']) : emptyDom,
    'ETH-FUT': desk ? computeDomWallStats(desk.orderBooks['ETH-FUT']) : emptyDom,
  };

  const makeFlip =
    (sym: CryptoDeskSymbol) =>
    (side: TradeSide): boolean => {
      const stats = domBySymbol[sym];
      if (stats.totalBidOz + stats.totalAskOz <= 0) return false;
      return side === 'BUY' ? stats.buyPressurePct <= 35 : stats.buyPressurePct >= 65;
    };

  const domFlipAgainst: Record<CryptoDeskSymbol, (side: TradeSide) => boolean> = {
    'BTC-SPOT': makeFlip('BTC-SPOT'),
    'BTC-FUT': makeFlip('BTC-FUT'),
    'ETH-SPOT': makeFlip('ETH-SPOT'),
    'ETH-FUT': makeFlip('ETH-FUT'),
  };

  if (!desk) {
    return {
      btcBias: 'neutral',
      ethBias: 'neutral',
      btcScore: 0,
      ethScore: 0,
      domBySymbol,
      domFlipAgainst,
      plans: [],
      qualifiedPlans: [],
    };
  }

  const btcMom = computeMomentumScore(
    desk.btcFutures ?? desk.btcSpot,
    desk.candles['BTC-FUT'].length > 0 ? desk.candles['BTC-FUT'] : desk.candles['BTC-SPOT'],
    desk.btcFutures ? domBySymbol['BTC-FUT'] : domBySymbol['BTC-SPOT'],
  );
  const ethMom = computeMomentumScore(
    desk.ethFutures ?? desk.ethSpot,
    desk.candles['ETH-FUT'].length > 0 ? desk.candles['ETH-FUT'] : desk.candles['ETH-SPOT'],
    desk.ethFutures ? domBySymbol['ETH-FUT'] : domBySymbol['ETH-SPOT'],
  );

  const candidates: Array<CryptoTradePlan | null> = [
    buildPlanForInstrument(
      'BTC-SPOT',
      desk.btcSpot,
      desk.orderBooks['BTC-SPOT'],
      desk.candles['BTC-SPOT'],
      rules,
    ),
    buildPlanForInstrument(
      'BTC-FUT',
      desk.btcFutures,
      desk.orderBooks['BTC-FUT'],
      desk.candles['BTC-FUT'],
      rules,
    ),
    buildPlanForInstrument(
      'ETH-SPOT',
      desk.ethSpot,
      desk.orderBooks['ETH-SPOT'],
      desk.candles['ETH-SPOT'],
      rules,
    ),
    buildPlanForInstrument(
      'ETH-FUT',
      desk.ethFutures,
      desk.orderBooks['ETH-FUT'],
      desk.candles['ETH-FUT'],
      rules,
    ),
  ];

  const plans = candidates.filter((p): p is CryptoTradePlan => p !== null);
  const qualifiedPlans = plans
    .filter((p) => p.qualified)
    .sort((a, b) => b.confidence - a.confidence);

  return {
    btcBias: btcMom.bias,
    ethBias: ethMom.bias,
    btcScore: btcMom.score,
    ethScore: ethMom.score,
    domBySymbol,
    domFlipAgainst,
    plans,
    qualifiedPlans,
  };
}

export function createCryptoPositionFromPlan(
  plan: CryptoTradePlan,
  bias: MarketBias,
  nowMs = Date.now(),
): PaperPosition {
  return {
    id: `pos-${plan.symbol.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    symbol: plan.symbol,
    market: 'US',
    sector: plan.mode === 'SPOT' ? 'Crypto Spot' : 'Crypto Futures',
    side: plan.side,
    quantity: plan.quantity,
    initialQuantity: plan.quantity,
    entryPrice: plan.entryPrice,
    currentPrice: plan.entryPrice,
    stopLoss: plan.stopLoss,
    target1: plan.target1,
    target2: plan.target2,
    t1Hit: false,
    rFactorAtEntry: plan.leverage,
    relVolumeAtEntry: round2(plan.domBuyPressurePct / 50),
    biasAtEntry: bias,
    counterTrend: false,
    openedAt: nowMs,
    unrealizedPnL: 0,
    realizedPnL: 0,
    reason: plan.reason,
    instrumentType: 'FUT',
    contractLabel: plan.contractLabel,
    lotSize: 1,
    lots: 1,
    expiry: plan.mode === 'SPOT' ? 'SPOT' : 'PERP',
    strike: 0,
    marginRequired: plan.marginRequired,
    entryBasis: plan.basisUsd ?? 0,
  };
}

export interface CryptoTickResult {
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  events: { symbol: string; market: 'US'; message: string; reason: ExitReason }[];
}

export function processCryptoPaperTick(
  openPositions: PaperPosition[],
  pricesBySymbol: Partial<Record<CryptoDeskSymbol, number>>,
  domFlipBySymbol: Partial<Record<CryptoDeskSymbol, (side: TradeSide) => boolean>> | null,
  rules: CryptoAutoRules,
  nowMs = Date.now(),
): CryptoTickResult {
  const nextOpen: PaperPosition[] = [];
  const newlyClosed: ClosedPaperTrade[] = [];
  const events: CryptoTickResult['events'] = [];

  for (const pos of openPositions) {
    if (!isCryptoPosition(pos)) {
      nextOpen.push(pos);
      continue;
    }

    const rawLive = pricesBySymbol[pos.symbol as CryptoDeskSymbol];
    if (typeof rawLive !== 'number' || !Number.isFinite(rawLive) || rawLive <= 0) {
      nextOpen.push(pos);
      continue;
    }

    const price = round2(rawLive);
    const isBuy = pos.side === 'BUY';
    const asset = getCryptoAssetFromSymbol(pos.symbol);
    const mode = getCryptoModeFromPosition(pos);
    const sector = mode === 'SPOT' ? 'Crypto Spot' : 'Crypto Futures';
    const label = pos.contractLabel || formatCryptoContractLabel(pos.symbol, pos.quantity);

    const buildClosed = (
      exitPrice: number,
      qty: number,
      exitReason: ExitReason,
      note: string,
      suffix: string,
      overrideLabel?: string,
    ): ClosedPaperTrade => {
      const cleanQty = round4(qty);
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
        symbol: pos.symbol,
        market: 'US',
        sector,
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
        contractLabel: overrideLabel ?? formatCryptoContractLabel(pos.symbol, cleanQty),
        lotSize: 1,
        lots: 1,
        expiry: pos.expiry ?? (mode === 'SPOT' ? 'SPOT' : 'PERP'),
        strike: 0,
      };
    };

    // 1. Stop Loss priority (includes SL @ Cost after T1)
    const slHit = isBuy ? price <= pos.stopLoss : price >= pos.stopLoss;
    if (slHit) {
      const exitPrice = round2(pos.stopLoss);
      const trade = buildClosed(
        exitPrice,
        pos.quantity,
        'SL_HIT',
        pos.t1Hit ? 'Cost SL hit after T1' : `${pos.symbol} Stop Loss hit`,
        'sl',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'SL_HIT',
        message: `${pos.symbol} Auto Exit (SL) ${pos.side} ${label} @ $${exitPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 50% T1 partial cut helper
    const minSplitUnit = asset === 'BTC' ? 0.0002 : 0.002;
    const bookQty = pos.quantity >= minSplitUnit ? round4(pos.quantity * 0.5) : 0;
    const remainQty = round4(pos.quantity - bookQty);

    // 2. Target 2 reached: split T1 + T2 if T1 wasn't hit yet
    const t2Hit = isBuy ? price >= pos.target2 : price <= pos.target2;
    if (t2Hit) {
      const exitPrice2 = round2(pos.target2);
      if (!pos.t1Hit && bookQty > 0 && remainQty > 0) {
        const exitPrice1 = round2(pos.target1);
        const t1Trade = buildClosed(
          exitPrice1,
          bookQty,
          'T1_HIT',
          `Booked 50% (${formatCryptoCoinQty(bookQty, asset)}) at T1 · SL at Cost`,
          't1',
        );
        const t2Trade = buildClosed(
          exitPrice2,
          remainQty,
          'T2_HIT',
          `${pos.symbol} Target 2 reached on remaining ${formatCryptoCoinQty(remainQty, asset)}`,
          't2',
        );
        newlyClosed.push(t1Trade, t2Trade);
        const combinedPnl = round2(t1Trade.pnl + t2Trade.pnl);
        events.push({
          symbol: pos.symbol,
          market: 'US',
          reason: 'T2_HIT',
          message: `${pos.symbol} Auto Exit (T1+T2) ${pos.side} ${label} · T1 $${exitPrice1.toFixed(2)} + T2 $${exitPrice2.toFixed(2)} (+$${combinedPnl.toFixed(2)})`,
        });
        continue;
      }

      const trade = buildClosed(
        exitPrice2,
        pos.quantity,
        'T2_HIT',
        `${pos.symbol} Target 2 reached`,
        't2',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'T2_HIT',
        message: `${pos.symbol} Auto Exit (T2) ${pos.side} ${label} @ $${exitPrice2.toFixed(2)} (+$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 3. Optional 10L DOM Flip Exit
    const flipFn = domFlipBySymbol?.[pos.symbol as CryptoDeskSymbol];
    if (rules.exitOnDomFlip && flipFn && flipFn(pos.side)) {
      const trade = buildClosed(
        price,
        pos.quantity,
        'BIAS_REVERSAL',
        '10L order-book imbalance flipped strongly against position',
        'domflip',
        label,
      );
      newlyClosed.push(trade);
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'BIAS_REVERSAL',
        message: `${pos.symbol} DOM Flip Exit ${pos.side} ${label} @ $${price.toFixed(2)} (${trade.pnl >= 0 ? '+' : ''}$${trade.pnl.toFixed(2)})`,
      });
      continue;
    }

    // 4. Target 1: cut 50% Quantity, keep rest open to T2, move Stop Loss strictly to Cost (entryPrice)
    const t1Hit = !pos.t1Hit && (isBuy ? price >= pos.target1 : price <= pos.target1);
    if (t1Hit) {
      const exitPrice = round2(pos.target1);
      let partialPnl = 0;

      if (bookQty > 0 && remainQty > 0) {
        const trade = buildClosed(
          exitPrice,
          bookQty,
          'T1_HIT',
          `Booked 50% (${formatCryptoCoinQty(bookQty, asset)}) at T1 · SL at Cost`,
          't1',
        );
        partialPnl = trade.pnl;
        newlyClosed.push(trade);
      }

      const finalRemain = bookQty > 0 && remainQty > 0 ? remainQty : pos.quantity;
      const ratio = pos.quantity > 0 ? finalRemain / pos.quantity : 0.5;
      nextOpen.push({
        ...pos,
        quantity: finalRemain,
        lots: 1,
        contractLabel: formatCryptoContractLabel(pos.symbol, finalRemain),
        marginRequired:
          pos.marginRequired !== undefined ? round2(pos.marginRequired * ratio) : undefined,
        currentPrice: price,
        stopLoss: pos.entryPrice, // Strictly at Cost!
        t1Hit: true,
        realizedPnL: round2(pos.realizedPnL + partialPnl),
        unrealizedPnL: computeUnrealizedPnL(
          { side: pos.side, entryPrice: pos.entryPrice, quantity: finalRemain },
          price,
        ),
      });
      events.push({
        symbol: pos.symbol,
        market: 'US',
        reason: 'T1_HIT',
        message:
          bookQty > 0 && remainQty > 0
            ? `${pos.symbol} T1 Hit ${formatCryptoCoinQty(bookQty, asset)} @ $${exitPrice.toFixed(2)} (+$${partialPnl.toFixed(2)}) · SL at Cost`
            : `${pos.symbol} T1 Hit ${label} @ $${exitPrice.toFixed(2)} · SL at Cost`,
      });
      continue;
    }

    // 5. Still open — update live MTM
    nextOpen.push({
      ...pos,
      currentPrice: price,
      unrealizedPnL: computeUnrealizedPnL(pos, price),
    });
  }

  return { openPositions: nextOpen, closedTrades: newlyClosed, events };
}

export function computeCryptoDailyStats(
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
  const cryptoOpen = openPositions.filter(isCryptoPosition);
  const cryptoClosedToday = closedTrades.filter(
    (t) => isCryptoPosition(t) && getTodayKey(t.closedAt) === dayKey,
  );
  const seen = new Set<string>();
  for (const p of cryptoOpen) {
    if (getTodayKey(p.openedAt) === dayKey) seen.add(`${p.symbol}:${p.side}:${p.openedAt}`);
  }
  for (const t of closedTrades) {
    if (isCryptoPosition(t) && getTodayKey(t.openedAt) === dayKey) {
      seen.add(`${t.symbol}:${t.side}:${t.openedAt}`);
    }
  }
  const realized = round2(cryptoClosedToday.reduce((s, t) => s + t.pnl, 0));
  const unrealized = round2(cryptoOpen.reduce((s, p) => s + p.unrealizedPnL, 0));
  const wins = cryptoClosedToday.filter((t) => t.pnl > 0).length;
  return {
    tradesTaken: seen.size,
    realized,
    unrealized,
    total: round2(realized + unrealized),
    winRate: cryptoClosedToday.length > 0 ? Math.round((wins / cryptoClosedToday.length) * 100) : 0,
    openCount: cryptoOpen.length,
  };
}

export function buildCryptoBrokerTicket(plan: CryptoTradePlan): string {
  return [
    `${plan.side} ${plan.contractLabel} (${plan.instId})`,
    `Mode: ${plan.mode === 'SPOT' ? 'Spot (1× Cash)' : `Perpetual Futures (${plan.leverage}×)`} | Confidence: ${plan.confidence}%`,
    `Qty: ${formatCryptoCoinQty(plan.quantity, plan.asset)} | Notional: $${plan.notionalUsd.toLocaleString('en-US')} | Margin: $${plan.marginRequired.toLocaleString('en-US')}`,
    `Entry: $${plan.entryPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })} | SL: $${plan.stopLoss.toLocaleString('en-US', { minimumFractionDigits: 2 })} (Risk: $${plan.riskAmount.toFixed(2)})`,
    `T1 (50% exit · SL→Cost): $${plan.target1.toLocaleString('en-US', { minimumFractionDigits: 2 })} | T2: $${plan.target2.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
  ].join('\n');
}

function csvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCryptoTradesCsv(trades: ClosedPaperTrade[]): string {
  const header = [
    'Closed At',
    'Opened At',
    'Instrument',
    'Mode',
    'Side',
    'Qty',
    'Entry ($)',
    'Exit ($)',
    'P&L ($)',
    'P&L (%)',
    'Exit Reason',
    'Note',
  ];
  const onlyCrypto = trades.filter(isCryptoPosition);
  const rows = onlyCrypto.map((t) => [
    new Date(t.closedAt).toISOString(),
    new Date(t.openedAt).toISOString(),
    t.symbol,
    t.sector,
    t.side,
    t.quantity,
    t.entryPrice.toFixed(2),
    t.exitPrice.toFixed(2),
    t.pnl.toFixed(2),
    t.pnlPct.toFixed(2),
    t.exitReason,
    t.note || '',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
