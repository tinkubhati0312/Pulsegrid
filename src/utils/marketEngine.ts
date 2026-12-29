import { INDEX_SEEDS, STOCK_SEEDS, type StockSeed } from '../data/seedStocks';
import type { Candle, MarketIndex, StockQuote, Timeframe } from '../types/market';
import {
  calculateATR,
  calculateEMA,
  calculateRFactor,
  calculateRSI,
  calculateVWAP,
  classifySignal,
  round2,
} from './indicators';

// Deterministic Mulberry32 PRNG so initial charts look realistic and consistent on boot
function createSeededRandom(seedStr: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildInitialCandles(seed: StockSeed, count = 90): Candle[] {
  const rand = createSeededRandom(`${seed.market}-${seed.symbol}`);
  const nowSec = Math.floor(Date.now() / 60_000) * 60;
  const candles: Candle[] = [];
  let price = seed.prevClose * (1 + (rand() - 0.5) * 0.008);
  const perBarVolBase = (seed.avgVolume / 90) * seed.volumeBoost;

  for (let i = count - 1; i >= 0; i -= 1) {
    const time = nowSec - i * 60;
    const progress = (count - i) / count;
    // Gently pull final price toward target basePrice so seed stats match expectations
    const pull = (seed.basePrice - price) * (0.04 + progress * 0.14);
    const shock = (rand() - 0.49) * seed.volatility * price * 1.4;
    const open = round2(price);
    const close = round2(Math.max(1, open + pull + shock + seed.bias * price));

    const rangeExtra = Math.abs(close - open) + rand() * seed.volatility * price * 0.85;
    const high = round2(Math.max(open, close) + rangeExtra * rand() * 0.65);
    const low = round2(Math.max(0.5, Math.min(open, close) - rangeExtra * rand() * 0.65));

    const spike = rand() > 0.88 ? 1.8 + rand() * 1.3 : 0.65 + rand() * 0.75;
    const volume = Math.round(perBarVolBase * spike);

    candles.push({ time, open, high, low, close, volume });
    price = close;
  }

  return candles;
}

function computeStockMetrics(
  seed: {
    symbol: string;
    name: string;
    market: StockQuote['market'];
    sector: string;
    prevClose: number;
    avgVolume: number;
    marketCapLabel: string;
    volatility: number;
  },
  candles: Candle[],
  tickDir: StockQuote['tickDir'],
  tickSeq: number,
): StockQuote {
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const open = candles[0].open;
  let high = -Infinity;
  let low = Infinity;
  let totalVolume = 0;

  for (const c of candles) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
    totalVolume += c.volume;
  }

  const price = round2(last.close);
  const change = round2(price - seed.prevClose);
  const changePct = round2((change / seed.prevClose) * 100);
  const relVolume = round2(Math.max(0.1, totalVolume / Math.max(seed.avgVolume, 1)));

  const vwapSeries = calculateVWAP(candles);
  const vwap = round2(vwapSeries[vwapSeries.length - 1] ?? price);
  const vwapDiffPct = round2(((price - vwap) / Math.max(vwap, 0.01)) * 100);

  const ema20Series = calculateEMA(closes, 20);
  const ema50Series = calculateEMA(closes, 50);
  const ema20 = round2(ema20Series[ema20Series.length - 1] ?? price);
  const ema50 = round2(ema50Series[ema50Series.length - 1] ?? price);

  const rsiSeries = calculateRSI(closes, 14);
  const rsi = round2(rsiSeries[rsiSeries.length - 1] ?? 50);
  const atr = calculateATR(candles, 14);
  const rFactor = calculateRFactor(relVolume, changePct, rsi);
  const signal = classifySignal({ changePct, relVolume, rsi, vwapDiffPct });

  const sparkline = closes.slice(-28);

  return {
    symbol: seed.symbol,
    name: seed.name,
    market: seed.market,
    sector: seed.sector,
    price,
    prevClose: seed.prevClose,
    open: round2(open),
    high: round2(high),
    low: round2(low),
    change,
    changePct,
    volume: totalVolume,
    avgVolume: seed.avgVolume,
    relVolume,
    vwap,
    vwapDiffPct,
    ema20,
    ema50,
    rsi,
    atr,
    rFactor,
    marketCapLabel: seed.marketCapLabel,
    signal,
    tickDir,
    tickSeq,
    volatility: seed.volatility,
    candles,
    sparkline,
  };
}

export function createInitialStocks(): StockQuote[] {
  return STOCK_SEEDS.map((seed) => {
    const candles = buildInitialCandles(seed, 90);
    return computeStockMetrics(seed, candles, 'flat', 0);
  });
}

export function createInitialIndices(): MarketIndex[] {
  return INDEX_SEEDS.map((seed) => {
    const change = round2(seed.value - seed.prevClose);
    const changePct = round2((change / seed.prevClose) * 100);
    return {
      ...seed,
      change,
      changePct,
      tickDir: 'flat',
    };
  });
}

export function stepStocksTick(stocks: StockQuote[], tickNumber: number): StockQuote[] {
  const nowSec = Math.floor(Date.now() / 1000);

  return stocks.map((stock) => {
    // Update roughly 65% of symbols each tick for organic staggered terminal feel
    if (Math.random() > 0.72) {
      return stock.tickDir === 'flat' ? stock : { ...stock, tickDir: 'flat' };
    }

    const burst = Math.random() > 0.94 ? 2.6 : 1;
    const meanRevert = -((stock.price - stock.prevClose) / stock.prevClose) * 0.008;
    const stepPct = (Math.random() - 0.495) * stock.volatility * 0.95 * burst + meanRevert;
    const nextPrice = round2(Math.max(1, stock.price * (1 + stepPct)));
    const tickDir: StockQuote['tickDir'] =
      nextPrice > stock.price ? 'up' : nextPrice < stock.price ? 'down' : 'flat';

    const addedVol = Math.round((stock.avgVolume / 900) * (0.4 + Math.random() * 1.4) * burst);
    const candles = stock.candles.slice();
    const last = candles[candles.length - 1];
    const barBucket = Math.floor(nowSec / 60) * 60;

    if (barBucket > last.time) {
      candles.push({
        time: barBucket,
        open: last.close,
        high: Math.max(last.close, nextPrice),
        low: Math.min(last.close, nextPrice),
        close: nextPrice,
        volume: addedVol,
      });
      if (candles.length > 160) {
        candles.shift();
      }
    } else {
      candles[candles.length - 1] = {
        ...last,
        high: Math.max(last.high, nextPrice),
        low: Math.min(last.low, nextPrice),
        close: nextPrice,
        volume: last.volume + addedVol,
      };
    }

    return computeStockMetrics(
      {
        symbol: stock.symbol,
        name: stock.name,
        market: stock.market,
        sector: stock.sector,
        prevClose: stock.prevClose,
        avgVolume: stock.avgVolume,
        marketCapLabel: stock.marketCapLabel,
        volatility: stock.volatility,
      },
      candles,
      tickDir,
      tickNumber,
    );
  });
}

export function stepIndicesTick(indices: MarketIndex[]): MarketIndex[] {
  return indices.map((idx) => {
    if (Math.random() > 0.7) {
      return idx.tickDir === 'flat' ? idx : { ...idx, tickDir: 'flat' };
    }
    const isVix = idx.id.includes('VIX');
    const vol = isVix ? 0.004 : 0.00055;
    const nextVal = round2(Math.max(1, idx.value * (1 + (Math.random() - 0.495) * vol)));
    const change = round2(nextVal - idx.prevClose);
    const changePct = round2((change / idx.prevClose) * 100);
    return {
      ...idx,
      value: nextVal,
      change,
      changePct,
      tickDir: nextVal > idx.value ? 'up' : nextVal < idx.value ? 'down' : 'flat',
    };
  });
}

/**
 * Aggregates 1m live candles into the requested chart timeframe while preserving
 * full visual history for longer timeframes (15m, 1H, 1D).
 */
export function buildTimeframeCandles(
  oneMinCandles: Candle[],
  timeframe: Timeframe,
  symbolSeed: string,
): Candle[] {
  if (timeframe === '1m') return oneMinCandles;

  const groupSize =
    timeframe === '5m' ? 2 : timeframe === '15m' ? 3 : timeframe === '1H' ? 4 : 5;
  const stepSec =
    timeframe === '5m'
      ? 300
      : timeframe === '15m'
        ? 900
        : timeframe === '1H'
          ? 3600
          : 86400;

  // Backfill earlier synthetic bars deterministically so higher timeframe charts look full
  const rand = createSeededRandom(`${symbolSeed}-${timeframe}`);
  const aggregated: Candle[] = [];
  for (let i = 0; i < oneMinCandles.length; i += groupSize) {
    const chunk = oneMinCandles.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;
    for (const c of chunk) {
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      volume += c.volume;
    }
    aggregated.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high,
      low,
      close: chunk[chunk.length - 1].close,
      volume,
    });
  }

  const targetCount = 68;
  if (aggregated.length >= targetCount) return aggregated.slice(-targetCount);

  const missing = targetCount - aggregated.length;
  const earliest = aggregated[0];
  const prefix: Candle[] = [];
  let cursorClose = earliest.open;
  const barVolScale = timeframe === '1D' ? 4.5 : timeframe === '1H' ? 2.4 : 1.5;

  for (let i = 1; i <= missing; i += 1) {
    const drift = (rand() - 0.5) * 0.011 * cursorClose;
    const close = cursorClose;
    const open = round2(Math.max(1, close - drift));
    const spread = (Math.abs(close - open) + rand() * 0.005 * close);
    const high = round2(Math.max(open, close) + spread * rand() * 0.65);
    const low = round2(Math.max(0.5, Math.min(open, close) - spread * rand() * 0.65));
    const volume = Math.round(earliest.volume * barVolScale * (0.65 + rand() * 0.85));
    prefix.unshift({
      time: earliest.time - i * stepSec,
      open,
      high,
      low,
      close,
      volume,
    });
    cursorClose = open;
  }

  return [...prefix, ...aggregated];
}
