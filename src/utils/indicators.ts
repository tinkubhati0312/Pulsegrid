import type {
  AlertCondition,
  AlertRule,
  Candle,
  FilterCriteria,
  MarketCode,
  SectorStat,
  SignalLabel,
  StockQuote,
} from '../types/market';

export interface BollingerPoint {
  middle: number | null;
  upper: number | null;
  lower: number | null;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateEMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) {
    return result;
  }

  let sum = 0;
  for (let i = 0; i < period; i += 1) {
    sum += values[i];
  }
  let ema = sum / period;
  result[period - 1] = ema;

  const multiplier = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    ema = (values[i] - ema) * multiplier + ema;
    result[i] = ema;
  }

  return result;
}

export function calculateRSI(closes: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (period <= 0 || closes.length <= period) {
    return result;
  }

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= period;
  avgLoss /= period;

  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return result;
}

export function calculateVWAP(candles: Candle[]): (number | null)[] {
  let cumulativeTPV = 0;
  let cumulativeVol = 0;

  return candles.map((candle) => {
    const typicalPrice = (candle.high + candle.low + candle.close) / 3;
    const vol = Math.max(candle.volume, 0);
    cumulativeTPV += typicalPrice * vol;
    cumulativeVol += vol;
    if (cumulativeVol === 0) return null;
    return cumulativeTPV / cumulativeVol;
  });
}

export function calculateBollingerBands(
  closes: number[],
  period = 20,
  stdDevMultiplier = 2,
): BollingerPoint[] {
  const result: BollingerPoint[] = closes.map(() => ({
    middle: null,
    upper: null,
    lower: null,
  }));

  if (period <= 0 || closes.length < period) {
    return result;
  }

  for (let i = period - 1; i < closes.length; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      sum += closes[j];
    }
    const mean = sum / period;
    let sqDiff = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      sqDiff += (closes[j] - mean) ** 2;
    }
    const stdDev = Math.sqrt(sqDiff / period);
    result[i] = {
      middle: mean,
      upper: mean + stdDev * stdDevMultiplier,
      lower: mean - stdDev * stdDevMultiplier,
    };
  }

  return result;
}

export function calculateATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trueRanges: number[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close),
    );
    trueRanges.push(tr);
  }
  const window = trueRanges.slice(-period);
  const sum = window.reduce((acc, value) => acc + value, 0);
  return round2(sum / window.length);
}

/**
 * Computes time-of-day paced relative volume (TradeFinder-style intraday R-Vol).
 * Compares average volume per bar in the current session against average volume
 * per bar across prior sessions so morning hours aren't undercounted vs full days.
 */
export function computeIntradayPacedRelVolume(
  sessionCandles: Candle[],
  priorCandles: Candle[],
  sessionTotalVolume: number,
  fallbackAvgDailyVol: number,
): number {
  const validSessionBars = sessionCandles.filter((c) => c.volume > 0);
  const validPriorBars = priorCandles.filter((c) => c.volume > 0);

  if (validSessionBars.length >= 2 && validPriorBars.length >= 15) {
    const currPerBarAvg =
      validSessionBars.reduce((sum, c) => sum + c.volume, 0) /
      validSessionBars.length;
    const priorPerBarAvg =
      validPriorBars.reduce((sum, c) => sum + c.volume, 0) /
      validPriorBars.length;
    if (priorPerBarAvg > 0) {
      return round2(Math.max(0.1, Math.min(12, currPerBarAvg / priorPerBarAvg)));
    }
  }

  return round2(
    Math.max(0.1, Math.min(12, sessionTotalVolume / Math.max(fallbackAvgDailyVol, 1))),
  );
}

/**
 * Relative momentum/activity factor (TradeFinder / StockMojo style R-Factor).
 * Combines paced intraday relative volume, % move magnitude, and RSI thrust.
 */
export function calculateRFactor(
  relVolume: number,
  changePct: number,
  rsi: number,
): number {
  const volComponent = Math.min(Math.max(relVolume, 0.2), 6) * 1.15;
  const moveComponent = Math.min(Math.abs(changePct), 10) * 0.55;
  const rsiThrust = Math.abs(rsi - 50) / 22;
  return round2(Math.max(0.2, volComponent + moveComponent + rsiThrust));
}

export function classifySignal(params: {
  changePct: number;
  relVolume: number;
  rsi: number;
  vwapDiffPct: number;
}): SignalLabel {
  const { changePct, relVolume, rsi, vwapDiffPct } = params;

  if (relVolume >= 1.5 && changePct >= 0.8) return 'Volume Breakout';
  if (changePct <= -1.2 && vwapDiffPct < -0.2) return 'Support Breakdown';
  if (rsi >= 68) return 'RSI Overbought';
  if (rsi <= 32) return 'RSI Oversold';
  if (vwapDiffPct > 0 && changePct >= 0.2) return 'VWAP Reclaim';
  if (Math.abs(changePct) >= 1.2) return 'Strong Momentum';
  return 'Consolidating';
}

export function matchesPreset(
  stock: StockQuote,
  preset: FilterCriteria['preset'],
): boolean {
  switch (preset) {
    case 'top5':
      return true;
    case 'momentum':
      return Math.abs(stock.changePct) >= 0.9 || stock.rFactor >= 2.2;
    case 'volume_breakout':
      return stock.relVolume >= 1.25;
    case 'r_factor':
      return stock.rFactor >= 2.0;
    case 'vwap_cross':
      return stock.vwapDiffPct > 0 && stock.changePct >= 0;
    case 'rsi_extreme':
      return stock.rsi >= 65 || stock.rsi <= 35;
    case 'bearish':
      return stock.changePct <= -0.5;
    case 'all':
    default:
      return true;
  }
}

export function getPresetDescription(preset: FilterCriteria['preset']): string {
  switch (preset) {
    case 'top5':
      return 'Top 5 bias-aligned setups for today (ranked by confidence & R-Factor)';
    case 'momentum':
      return 'Qualifies when |Chg %| ≥ 0.9% or R-Factor ≥ 2.2';
    case 'volume_breakout':
      return 'Qualifies when intraday paced R-Vol ≥ 1.25x average';
    case 'r_factor':
      return 'Qualifies when R-Factor ≥ 2.0 (volume pace + move + RSI thrust)';
    case 'vwap_cross':
      return 'Qualifies when price trades above VWAP and day change ≥ 0%';
    case 'rsi_extreme':
      return 'Qualifies when RSI(14) ≥ 65 (overbought) or ≤ 35 (oversold)';
    case 'bearish':
      return 'Qualifies when day change ≤ -0.5% (short-side weakness)';
    case 'all':
    default:
      return 'Showing all tracked live symbols sorted by R-Factor';
  }
}

export function getConditionLabel(condition: AlertCondition): string {
  switch (condition) {
    case 'price_above':
      return 'Price crosses above';
    case 'price_below':
      return 'Price crosses below';
    case 'change_pct_above':
      return 'Change % reaches above';
    case 'change_pct_below':
      return 'Change % drops below';
    case 'rel_vol_above':
      return 'Relative volume above';
    case 'rsi_above':
      return 'RSI (14) crosses above';
    case 'rsi_below':
      return 'RSI (14) crosses below';
    case 'r_factor_above':
      return 'R-Factor crosses above';
  }
}

export function getMetricForCondition(
  stock: StockQuote,
  condition: AlertCondition,
): number {
  switch (condition) {
    case 'price_above':
    case 'price_below':
      return stock.price;
    case 'change_pct_above':
    case 'change_pct_below':
      return stock.changePct;
    case 'rel_vol_above':
      return stock.relVolume;
    case 'rsi_above':
    case 'rsi_below':
      return stock.rsi;
    case 'r_factor_above':
      return stock.rFactor;
  }
}

export function evaluateAlertRule(
  rule: AlertRule,
  curr: StockQuote,
  prev: StockQuote | undefined,
  nowMs: number,
): { triggered: boolean; observedValue: number; message: string } | null {
  if (!rule.enabled) return null;
  if (rule.symbol !== curr.symbol || rule.market !== curr.market) return null;

  if (
    rule.lastTriggeredAt !== null &&
    nowMs - rule.lastTriggeredAt < rule.cooldownSec * 1000
  ) {
    return null;
  }

  const currVal = getMetricForCondition(curr, rule.condition);
  const prevVal = prev ? getMetricForCondition(prev, rule.condition) : null;

  let hit = false;
  switch (rule.condition) {
    case 'price_above':
    case 'change_pct_above':
    case 'rel_vol_above':
    case 'rsi_above':
    case 'r_factor_above':
      hit =
        prevVal !== null
          ? prevVal < rule.threshold && currVal >= rule.threshold
          : currVal >= rule.threshold;
      break;
    case 'price_below':
    case 'change_pct_below':
    case 'rsi_below':
      hit =
        prevVal !== null
          ? prevVal > rule.threshold && currVal <= rule.threshold
          : currVal <= rule.threshold;
      break;
  }

  if (!hit) return null;

  const formattedObserved =
    rule.condition.startsWith('price_')
      ? formatPrice(currVal, curr.market)
      : rule.condition.startsWith('change_pct_')
        ? `${currVal >= 0 ? '+' : ''}${currVal.toFixed(2)}%`
        : rule.condition === 'rel_vol_above'
          ? `${currVal.toFixed(2)}x`
          : currVal.toFixed(1);

  const formattedTarget =
    rule.condition.startsWith('price_')
      ? formatPrice(rule.threshold, curr.market)
      : rule.condition.startsWith('change_pct_')
        ? `${rule.threshold >= 0 ? '+' : ''}${rule.threshold.toFixed(2)}%`
        : rule.condition === 'rel_vol_above'
          ? `${rule.threshold.toFixed(2)}x`
          : rule.threshold.toFixed(1);

  return {
    triggered: true,
    observedValue: round2(currVal),
    message: `${curr.symbol}: ${getConditionLabel(rule.condition)} ${formattedTarget} (now ${formattedObserved})`,
  };
}

export function filterAndSortStocks(
  stocks: StockQuote[],
  criteria: FilterCriteria,
  watchlistSymbols: Set<string>,
  watchlistOnly: boolean,
): StockQuote[] {
  const query = criteria.search.trim().toLowerCase();
  const minChange = criteria.minChangePct.trim() === '' ? null : Number(criteria.minChangePct);
  const minRVol = criteria.minRelVolume.trim() === '' ? null : Number(criteria.minRelVolume);

  const filtered = stocks.filter((stock) => {
    if (watchlistOnly && !watchlistSymbols.has(stock.symbol)) return false;

    if (query) {
      const hay = `${stock.symbol} ${stock.name} ${stock.sector}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }

    if (criteria.sector !== 'All' && stock.sector !== criteria.sector) {
      return false;
    }

    if (minChange !== null && Number.isFinite(minChange) && stock.changePct < minChange) {
      return false;
    }

    if (minRVol !== null && Number.isFinite(minRVol) && stock.relVolume < minRVol) {
      return false;
    }

    return matchesPreset(stock, criteria.preset);
  });

  const multiplier = criteria.sortDirection === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    if (criteria.sortField === 'symbol') {
      return a.symbol.localeCompare(b.symbol) * multiplier;
    }
    const diff = a[criteria.sortField] - b[criteria.sortField];
    if (diff !== 0) return diff * multiplier;
    return a.symbol.localeCompare(b.symbol);
  });
}

export function aggregateSectorStats(stocks: StockQuote[]): SectorStat[] {
  const bySector = new Map<string, StockQuote[]>();
  for (const stock of stocks) {
    const bucket = bySector.get(stock.sector) ?? [];
    bucket.push(stock);
    bySector.set(stock.sector, bucket);
  }

  const stats: SectorStat[] = [];
  for (const [sector, list] of bySector.entries()) {
    const avgChangePct =
      list.reduce((sum, item) => sum + item.changePct, 0) / list.length;
    const avgRFactor =
      list.reduce((sum, item) => sum + item.rFactor, 0) / list.length;
    const totalVolume = list.reduce((sum, item) => sum + item.volume, 0);
    const advances = list.filter((item) => item.changePct >= 0).length;
    const declines = list.length - advances;

    const sorted = [...list].sort((a, b) => b.changePct - a.changePct);
    const topGainer = sorted[0];
    const topLaggard = sorted[sorted.length - 1];

    stats.push({
      sector,
      stockCount: list.length,
      avgChangePct: round2(avgChangePct),
      advances,
      declines,
      avgRFactor: round2(avgRFactor),
      totalVolume,
      topGainer: { symbol: topGainer.symbol, changePct: topGainer.changePct },
      topLaggard: { symbol: topLaggard.symbol, changePct: topLaggard.changePct },
    });
  }

  return stats.sort((a, b) => b.avgChangePct - a.avgChangePct);
}

export function formatPrice(value: number, market: MarketCode): string {
  const currency = market === 'NSE' ? '₹' : '$';
  return `${currency}${value.toLocaleString(market === 'NSE' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatVolume(volume: number): string {
  if (volume >= 1_000_000_000) return `${(volume / 1_000_000_000).toFixed(2)}B`;
  if (volume >= 1_000_000) return `${(volume / 1_000_000).toFixed(2)}M`;
  if (volume >= 1_000) return `${(volume / 1_000).toFixed(1)}K`;
  return String(Math.round(volume));
}

export function formatSignedPct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

export function formatTimeShort(timestampMs: number): string {
  const d = new Date(timestampMs);
  return d.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
