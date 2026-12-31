import type { Candle } from '../types/market';

export type SmcBias = 'BULLISH' | 'BEARISH' | 'RANGING';

export type SmcZoneKind = 'BULLISH_OB' | 'BEARISH_OB' | 'BULLISH_FVG' | 'BEARISH_FVG';

export type SmcStructureType = 'BOS' | 'CHOCH';

export type SmcLiquiditySide = 'BSL' | 'SSL';

export type SmcPriceZone = 'PREMIUM' | 'EQUILIBRIUM' | 'DISCOUNT';

export type SmcActionVerdict =
  | 'LOOK_FOR_BUY'
  | 'WAIT_FOR_DISCOUNT_BUY'
  | 'LOOK_FOR_SELL'
  | 'WAIT_FOR_PREMIUM_SELL'
  | 'WAIT_FOR_CONFIRMATION';

export type SmcStructureTier = 'STL' | 'STH' | 'ITL' | 'ITH' | 'LTL' | 'LTH';

export interface SmcSwingPoint {
  index: number;
  time: number;
  price: number;
  type: 'HIGH' | 'LOW';
  label?: 'HH' | 'HL' | 'LH' | 'LL';
  tier?: SmcStructureTier;
}

export interface SmcStructureHierarchySummary {
  latestSth: SmcSwingPoint | null;
  latestStl: SmcSwingPoint | null;
  latestIth: SmcSwingPoint | null;
  latestItl: SmcSwingPoint | null;
  latestLth: SmcSwingPoint | null;
  latestLtl: SmcSwingPoint | null;
  counts: {
    sth: number;
    stl: number;
    ith: number;
    itl: number;
    lth: number;
    ltl: number;
  };
  macroBias: SmcBias;
  intermediateBias: SmcBias;
}

export interface SmcStructureBreak {
  id: string;
  type: SmcStructureType;
  direction: 'BULLISH' | 'BEARISH';
  price: number;
  fromIndex: number;
  breakIndex: number;
  time: number;
  description: string;
}

export interface SmcOrderBlock {
  id: string;
  kind: 'BULLISH_OB' | 'BEARISH_OB';
  index: number;
  time: number;
  low: number;
  high: number;
  mid: number;
  mitigated: boolean;
  mitigatedAtIndex?: number;
  touches: number;
  impulseRatio: number;
  reason: string;
}

export interface SmcFairValueGap {
  id: string;
  kind: 'BULLISH_FVG' | 'BEARISH_FVG';
  index: number;
  time: number;
  low: number;
  high: number;
  mid: number;
  size: number;
  status: 'OPEN' | 'PARTIAL' | 'FILLED';
}

export type SmcFlippedZoneStatus = 'ACTIVE' | 'TESTED' | 'INVALIDATED';

export interface SmcBreakerBlock {
  id: string;
  kind: 'BULLISH_BREAKER' | 'BEARISH_BREAKER';
  index: number;
  flipIndex: number;
  time: number;
  flipTime: number;
  low: number;
  high: number;
  mid: number;
  sweptLevel: number;
  status: SmcFlippedZoneStatus;
  reason: string;
}

export interface SmcMitigationBlock {
  id: string;
  kind: 'BULLISH_MITIGATION' | 'BEARISH_MITIGATION';
  index: number;
  flipIndex: number;
  time: number;
  flipTime: number;
  low: number;
  high: number;
  mid: number;
  status: SmcFlippedZoneStatus;
  reason: string;
}

export interface SmcInverseFvg {
  id: string;
  kind: 'BULLISH_IFVG' | 'BEARISH_IFVG';
  originKind: 'BULLISH_FVG' | 'BEARISH_FVG';
  index: number;
  flipIndex: number;
  time: number;
  flipTime: number;
  low: number;
  high: number;
  mid: number;
  status: SmcFlippedZoneStatus;
  reason: string;
}

export interface SmcBalancedPriceRange {
  id: string;
  bias: 'BULLISH' | 'BEARISH';
  index: number;
  time: number;
  low: number;
  high: number;
  mid: number;
  bullFvgId: string;
  bearFvgId: string;
  status: SmcFlippedZoneStatus;
  reason: string;
}

export interface SmcLiquidityPool {
  id: string;
  side: SmcLiquiditySide;
  price: number;
  touches: number;
  indices: number[];
  swept: boolean;
  sweepIndex?: number;
  sweepTime?: number;
  label: string;
}

export interface SmcLiquiditySweep {
  id: string;
  side: SmcLiquiditySide;
  level: number;
  wickExtreme: number;
  closePrice: number;
  index: number;
  time: number;
  explanation: string;
}

export interface SmcDealingRange {
  high: number;
  low: number;
  highIndex: number;
  lowIndex: number;
  equilibrium: number;
  oteLongHigh: number; // 0.618 retracement from high
  oteLongLow: number; // 0.786 retracement from high
  oteShortLow: number; // 0.618 retracement from low
  oteShortHigh: number; // 0.786 retracement from low
  positionPct: number; // 0 = range low, 100 = range high
  zone: SmcPriceZone;
}

export interface SmcEventItem {
  id: string;
  kind: 'SWEEP' | 'CHOCH' | 'BOS' | 'OB' | 'FVG' | 'BREAKER' | 'MITIGATION' | 'IFVG' | 'BPR';
  direction: 'BULLISH' | 'BEARISH';
  title: string;
  detail: string;
  price: number;
  time: number;
  index: number;
}

export interface SmcChecklistStep {
  label: string;
  status: 'MET' | 'PENDING' | 'WARNING';
  detail: string;
}

export interface SmcTradePlan {
  verdict: SmcActionVerdict;
  actionLabel: string;
  bias: SmcBias;
  entryLow: number;
  entryHigh: number;
  entryMid: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  riskRewardTp1: number;
  riskRewardTp2: number;
  invalidationText: string;
  poiLabel: string;
  checklist: SmcChecklistStep[];
}

export interface SmcAnalysisReport {
  symbol: string;
  timeframe: string;
  currentPrice: number;
  candleCount: number;
  bias: SmcBias;
  confidencePct: number;
  structureHeadline: string;
  swings: SmcSwingPoint[];
  structureHierarchy: SmcStructureHierarchySummary;
  structureBreaks: SmcStructureBreak[];
  orderBlocks: SmcOrderBlock[];
  breakerBlocks: SmcBreakerBlock[];
  mitigationBlocks: SmcMitigationBlock[];
  fvgs: SmcFairValueGap[];
  inverseFvgs: SmcInverseFvg[];
  bprs: SmcBalancedPriceRange[];
  liquidityPools: SmcLiquidityPool[];
  sweeps: SmcLiquiditySweep[];
  dealingRange: SmcDealingRange;
  recentEvents: SmcEventItem[];
  narrativeHeadline: string;
  narrativeSummary: string;
  narrativeBullets: string[];
  tradePlan: SmcTradePlan;
}

export interface SmcAnalyzeOptions {
  symbol: string;
  timeframe: string;
  swingLookback?: number;
  domBuyPct?: number | null;
}

function smartDecimals(price: number): number {
  const abs = Math.abs(price);
  if (abs >= 100) return 2;
  if (abs >= 1) return 2;
  return 4;
}

function roundPrice(val: number, ref: number): number {
  const d = smartDecimals(ref);
  const f = 10 ** d;
  return Math.round(val * f) / f;
}

export function formatSmcPrice(val: number, ref?: number): string {
  if (!Number.isFinite(val)) return '—';
  const d = smartDecimals(ref ?? val);
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

export function detectAverageRange(candles: Candle[]): number {
  if (candles.length === 0) return 1;
  const sample = candles.slice(-30);
  const sum = sample.reduce((acc, c) => acc + Math.max(0, c.high - c.low), 0);
  return Math.max(sum / sample.length, candles[candles.length - 1].close * 0.0005);
}

export function detectSwingPoints(candles: Candle[], lookback = 3): SmcSwingPoint[] {
  const len = candles.length;
  if (len < lookback * 2 + 1) return [];

  const raw: SmcSwingPoint[] = [];
  for (let i = lookback; i < len - lookback; i++) {
    const curr = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= curr.high) isHigh = false;
      if (candles[j].low <= curr.low) isLow = false;
    }
    if (isHigh) {
      raw.push({ index: i, time: curr.time, price: curr.high, type: 'HIGH' });
    }
    if (isLow) {
      raw.push({ index: i, time: curr.time, price: curr.low, type: 'LOW' });
    }
  }

  // Deduplicate adjacent same-type pivots keeping the more extreme one
  const filtered: SmcSwingPoint[] = [];
  for (const pt of raw) {
    const last = filtered[filtered.length - 1];
    if (last && last.type === pt.type) {
      const replace =
        pt.type === 'HIGH' ? pt.price >= last.price : pt.price <= last.price;
      if (replace) filtered[filtered.length - 1] = pt;
    } else {
      filtered.push(pt);
    }
  }

  let prevHigh: number | null = null;
  let prevLow: number | null = null;
  const labeled = filtered.map((pt): SmcSwingPoint => {
    if (pt.type === 'HIGH') {
      const label = prevHigh === null ? undefined : pt.price > prevHigh ? 'HH' : 'LH';
      prevHigh = pt.price;
      return { ...pt, label, tier: 'STH' };
    }
    const label = prevLow === null ? undefined : pt.price > prevLow ? 'HL' : 'LL';
    prevLow = pt.price;
    return { ...pt, label, tier: 'STL' };
  });

  return classifyStructureHierarchy(labeled).swings;
}

export function classifyStructureHierarchy(rawSwings: SmcSwingPoint[]): {
  swings: SmcSwingPoint[];
  summary: SmcStructureHierarchySummary;
} {
  const swings: SmcSwingPoint[] = rawSwings.map((pt) => ({
    ...pt,
    tier: pt.type === 'HIGH' ? 'STH' : 'STL',
  }));

  const highPos: number[] = [];
  const lowPos: number[] = [];
  for (let i = 0; i < swings.length; i++) {
    if (swings[i].type === 'HIGH') highPos.push(i);
    else lowPos.push(i);
  }

  // Promote STH -> ITH when strictly higher than adjacent left & right STHs
  const ithIndices: number[] = [];
  for (let k = 1; k < highPos.length - 1; k++) {
    const prev = swings[highPos[k - 1]];
    const curr = swings[highPos[k]];
    const next = swings[highPos[k + 1]];
    if (curr.price > prev.price && curr.price > next.price) {
      curr.tier = 'ITH';
      ithIndices.push(highPos[k]);
    }
  }

  // Promote STL -> ITL when strictly lower than adjacent left & right STLs
  const itlIndices: number[] = [];
  for (let k = 1; k < lowPos.length - 1; k++) {
    const prev = swings[lowPos[k - 1]];
    const curr = swings[lowPos[k]];
    const next = swings[lowPos[k + 1]];
    if (curr.price < prev.price && curr.price < next.price) {
      curr.tier = 'ITL';
      itlIndices.push(lowPos[k]);
    }
  }

  // Promote ITH -> LTH when flanked by lower ITHs on both sides
  for (let k = 1; k < ithIndices.length - 1; k++) {
    const prev = swings[ithIndices[k - 1]];
    const curr = swings[ithIndices[k]];
    const next = swings[ithIndices[k + 1]];
    if (curr.price > prev.price && curr.price > next.price) {
      curr.tier = 'LTH';
    }
  }

  // Promote ITL -> LTL when flanked by higher ITLs on both sides
  for (let k = 1; k < itlIndices.length - 1; k++) {
    const prev = swings[itlIndices[k - 1]];
    const curr = swings[itlIndices[k]];
    const next = swings[itlIndices[k + 1]];
    if (curr.price < prev.price && curr.price < next.price) {
      curr.tier = 'LTL';
    }
  }

  const pickLatest = (tier: SmcStructureTier): SmcSwingPoint | null => {
    for (let i = swings.length - 1; i >= 0; i--) {
      if (swings[i].tier === tier) return swings[i];
    }
    return null;
  };

  const ithOrHigher = swings.filter((s) => s.tier === 'ITH' || s.tier === 'LTH');
  const itlOrLower = swings.filter((s) => s.tier === 'ITL' || s.tier === 'LTL');
  const lths = swings.filter((s) => s.tier === 'LTH');
  const ltls = swings.filter((s) => s.tier === 'LTL');

  const computeSeriesBias = (hSeries: SmcSwingPoint[], lSeries: SmcSwingPoint[]): SmcBias => {
    if (hSeries.length < 2 || lSeries.length < 2) return 'RANGING';
    const hLast = hSeries[hSeries.length - 1].price;
    const hPrev = hSeries[hSeries.length - 2].price;
    const lLast = lSeries[lSeries.length - 1].price;
    const lPrev = lSeries[lSeries.length - 2].price;
    if (hLast > hPrev && lLast > lPrev) return 'BULLISH';
    if (hLast < hPrev && lLast < lPrev) return 'BEARISH';
    return 'RANGING';
  };

  return {
    swings,
    summary: {
      latestSth: pickLatest('STH') ?? swings.filter((s) => s.type === 'HIGH').slice(-1)[0] ?? null,
      latestStl: pickLatest('STL') ?? swings.filter((s) => s.type === 'LOW').slice(-1)[0] ?? null,
      latestIth: pickLatest('ITH'),
      latestItl: pickLatest('ITL'),
      latestLth: pickLatest('LTH'),
      latestLtl: pickLatest('LTL'),
      counts: {
        sth: swings.filter((s) => s.tier === 'STH').length,
        stl: swings.filter((s) => s.tier === 'STL').length,
        ith: swings.filter((s) => s.tier === 'ITH').length,
        itl: swings.filter((s) => s.tier === 'ITL').length,
        lth: lths.length,
        ltl: ltls.length,
      },
      intermediateBias: computeSeriesBias(ithOrHigher, itlOrLower),
      macroBias: computeSeriesBias(lths, ltls),
    },
  };
}

export function detectStructureBreaks(
  candles: Candle[],
  swings: SmcSwingPoint[],
  avgRange: number,
): { breaks: SmcStructureBreak[]; bias: SmcBias } {
  const breaks: SmcStructureBreak[] = [];
  let trend: 'BULLISH' | 'BEARISH' | null = null;
  let lastHigh: SmcSwingPoint | null = null;
  let lastLow: SmcSwingPoint | null = null;
  const brokenHighIds = new Set<number>();
  const brokenLowIds = new Set<number>();

  let swingCursor = 0;

  for (let i = 0; i < candles.length; i++) {
    while (swingCursor < swings.length && swings[swingCursor].index < i) {
      const s = swings[swingCursor];
      if (s.type === 'HIGH') lastHigh = s;
      else lastLow = s;
      swingCursor++;
    }

    const c = candles[i];

    // Bullish break: body close above prior swing high
    if (
      lastHigh &&
      !brokenHighIds.has(lastHigh.index) &&
      c.close > lastHigh.price &&
      c.close - lastHigh.price >= avgRange * 0.05
    ) {
      brokenHighIds.add(lastHigh.index);
      const isChoch = trend === 'BEARISH';
      const type: SmcStructureType = isChoch ? 'CHOCH' : 'BOS';
      breaks.push({
        id: `${type}-B-${i}`,
        type,
        direction: 'BULLISH',
        price: roundPrice(lastHigh.price, c.close),
        fromIndex: lastHigh.index,
        breakIndex: i,
        time: c.time,
        description: isChoch
          ? `Bullish CHoCH: closed above LH ${formatSmcPrice(lastHigh.price)} — potential shift to buying control.`
          : `Bullish BOS: closed above swing high ${formatSmcPrice(lastHigh.price)} — buyers confirmed continuation.`,
      });
      trend = 'BULLISH';
    }

    // Bearish break: body close below prior swing low
    if (
      lastLow &&
      !brokenLowIds.has(lastLow.index) &&
      c.close < lastLow.price &&
      lastLow.price - c.close >= avgRange * 0.05
    ) {
      brokenLowIds.add(lastLow.index);
      const isChoch = trend === 'BULLISH';
      const type: SmcStructureType = isChoch ? 'CHOCH' : 'BOS';
      breaks.push({
        id: `${type}-S-${i}`,
        type,
        direction: 'BEARISH',
        price: roundPrice(lastLow.price, c.close),
        fromIndex: lastLow.index,
        breakIndex: i,
        time: c.time,
        description: isChoch
          ? `Bearish CHoCH: closed below HL ${formatSmcPrice(lastLow.price)} — potential shift to selling control.`
          : `Bearish BOS: closed below swing low ${formatSmcPrice(lastLow.price)} — sellers confirmed continuation.`,
      });
      trend = 'BEARISH';
    }
  }

  // Decide overall bias using latest 2 structure breaks
  let bias: SmcBias = 'RANGING';
  if (breaks.length > 0) {
    const latest = breaks[breaks.length - 1];
    const prev = breaks.length > 1 ? breaks[breaks.length - 2] : null;
    if (latest.type === 'CHOCH' && latest.breakIndex >= candles.length - 8) {
      bias = latest.direction;
    } else if (prev && prev.direction !== latest.direction && latest.breakIndex - prev.breakIndex <= 6) {
      bias = 'RANGING';
    } else {
      bias = latest.direction;
    }
  } else if (candles.length >= 2) {
    const first = candles[Math.max(0, candles.length - 20)].close;
    const last = candles[candles.length - 1].close;
    const movePct = ((last - first) / Math.max(0.0001, first)) * 100;
    if (movePct >= 0.45) bias = 'BULLISH';
    else if (movePct <= -0.45) bias = 'BEARISH';
  }

  return { breaks, bias };
}

export function detectOrderBlocks(
  candles: Candle[],
  breaks: SmcStructureBreak[],
  avgRange: number,
): SmcOrderBlock[] {
  const obs: SmcOrderBlock[] = [];
  const usedCandleIdx = new Set<number>();

  for (const brk of breaks) {
    const searchStart = Math.max(0, brk.breakIndex - 12);
    const searchEnd = brk.breakIndex - 1;
    let foundIdx = -1;

    if (brk.direction === 'BULLISH') {
      for (let i = searchEnd; i >= searchStart; i--) {
        if (candles[i].close < candles[i].open) {
          foundIdx = i;
          break;
        }
      }
    } else {
      for (let i = searchEnd; i >= searchStart; i--) {
        if (candles[i].close > candles[i].open) {
          foundIdx = i;
          break;
        }
      }
    }

    if (foundIdx === -1 || usedCandleIdx.has(foundIdx)) continue;
    usedCandleIdx.add(foundIdx);

    const obCandle = candles[foundIdx];
    const obRange = Math.max(obCandle.high - obCandle.low, avgRange * 0.1);
    const brkMove = Math.abs(candles[brk.breakIndex].close - obCandle.close);
    const impulseRatio = Math.round((brkMove / obRange) * 10) / 10;

    let mitigated = false;
    let mitigatedAtIndex: number | undefined;
    let touches = 0;

    for (let j = brk.breakIndex + 1; j < candles.length; j++) {
      const cj = candles[j];
      if (brk.direction === 'BULLISH') {
        if (cj.low <= obCandle.high && cj.high >= obCandle.low) touches++;
        if (cj.close < obCandle.low) {
          mitigated = true;
          mitigatedAtIndex = j;
          break;
        }
      } else {
        if (cj.high >= obCandle.low && cj.low <= obCandle.high) touches++;
        if (cj.close > obCandle.high) {
          mitigated = true;
          mitigatedAtIndex = j;
          break;
        }
      }
    }

    obs.push({
      id: `${brk.direction === 'BULLISH' ? 'BOB' : 'SOB'}-${foundIdx}`,
      kind: brk.direction === 'BULLISH' ? 'BULLISH_OB' : 'BEARISH_OB',
      index: foundIdx,
      time: obCandle.time,
      low: roundPrice(obCandle.low, obCandle.close),
      high: roundPrice(obCandle.high, obCandle.close),
      mid: roundPrice((obCandle.low + obCandle.high) / 2, obCandle.close),
      mitigated,
      mitigatedAtIndex,
      touches,
      impulseRatio,
      reason:
        brk.direction === 'BULLISH'
          ? `Last bearish candle before ${brk.type} upward displacement (${impulseRatio}x impulse).`
          : `Last bullish candle before ${brk.type} downward displacement (${impulseRatio}x impulse).`,
    });
  }

  return obs;
}

export function detectFairValueGaps(
  candles: Candle[],
  avgRange: number,
): SmcFairValueGap[] {
  const gaps: SmcFairValueGap[] = [];
  const minSize = avgRange * 0.18;

  for (let i = 2; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c3 = candles[i];

    // Bullish FVG: c3.low > c1.high
    if (c3.low > c1.high && c3.low - c1.high >= minSize) {
      const low = roundPrice(c1.high, c3.close);
      const high = roundPrice(c3.low, c3.close);
      let status: SmcFairValueGap['status'] = 'OPEN';
      for (let j = i + 1; j < candles.length; j++) {
        if (candles[j].low <= low) {
          status = 'FILLED';
          break;
        }
        if (candles[j].low < high) {
          status = 'PARTIAL';
        }
      }
      gaps.push({
        id: `BFVG-${i}`,
        kind: 'BULLISH_FVG',
        index: i - 1,
        time: candles[i - 1].time,
        low,
        high,
        mid: roundPrice((low + high) / 2, c3.close),
        size: roundPrice(high - low, c3.close),
        status,
      });
    }

    // Bearish FVG: c3.high < c1.low
    if (c1.low > c3.high && c1.low - c3.high >= minSize) {
      const low = roundPrice(c3.high, c3.close);
      const high = roundPrice(c1.low, c3.close);
      let status: SmcFairValueGap['status'] = 'OPEN';
      for (let j = i + 1; j < candles.length; j++) {
        if (candles[j].high >= high) {
          status = 'FILLED';
          break;
        }
        if (candles[j].high > low) {
          status = 'PARTIAL';
        }
      }
      gaps.push({
        id: `SFVG-${i}`,
        kind: 'BEARISH_FVG',
        index: i - 1,
        time: candles[i - 1].time,
        low,
        high,
        mid: roundPrice((low + high) / 2, c3.close),
        size: roundPrice(high - low, c3.close),
        status,
      });
    }
  }

  return gaps;
}

function trackFlippedZoneStatus(
  candles: Candle[],
  startAfterIndex: number,
  direction: 'BULLISH' | 'BEARISH',
  low: number,
  high: number,
): SmcFlippedZoneStatus {
  let tested = false;
  for (let i = startAfterIndex + 1; i < candles.length; i++) {
    const c = candles[i];
    if (direction === 'BULLISH') {
      if (c.close < low) return 'INVALIDATED';
      if (c.low <= high && c.high >= low) tested = true;
    } else {
      if (c.close > high) return 'INVALIDATED';
      if (c.high >= low && c.low <= high) tested = true;
    }
  }
  return tested ? 'TESTED' : 'ACTIVE';
}

export function detectBreakerAndMitigationBlocks(
  candles: Candle[],
  orderBlocks: SmcOrderBlock[],
  swings: SmcSwingPoint[],
  sweeps: SmcLiquiditySweep[],
  avgRange: number,
): {
  breakerBlocks: SmcBreakerBlock[];
  mitigationBlocks: SmcMitigationBlock[];
} {
  const breakerBlocks: SmcBreakerBlock[] = [];
  const mitigationBlocks: SmcMitigationBlock[] = [];
  const seenRangeKeys = new Set<string>();

  // 1. Classify invalidated Order Blocks into Breaker (with sweep/HH-LL stop-hunt) vs Mitigation (failure swing without sweep)
  for (const ob of orderBlocks) {
    if (!ob.mitigated || ob.mitigatedAtIndex === undefined) continue;
    const flipIdx = ob.mitigatedAtIndex;
    const flipCandle = candles[flipIdx];
    if (!flipCandle) continue;

    if (ob.kind === 'BULLISH_OB') {
      // Invalidated Bullish OB becomes Bearish supply flip
      let legHigh = -Infinity;
      let legHighIdx = ob.index;
      for (let i = ob.index; i <= flipIdx; i++) {
        if (candles[i].high > legHigh) {
          legHigh = candles[i].high;
          legHighIdx = i;
        }
      }
      const priorHigh = swings
        .filter((s) => s.type === 'HIGH' && s.index < ob.index)
        .slice(-1)[0];
      const sweptViaPool = sweeps.some(
        (swp) => swp.side === 'BSL' && swp.index >= ob.index && swp.index <= flipIdx,
      );
      const sweptPriorHigh = Boolean(priorHigh && legHigh > priorHigh.price + avgRange * 0.05);
      const isBreaker = sweptViaPool || sweptPriorHigh;
      const status = trackFlippedZoneStatus(candles, flipIdx, 'BEARISH', ob.low, ob.high);
      const key = `BEAR:${ob.index}`;
      seenRangeKeys.add(key);

      if (isBreaker) {
        const sweptLevel = roundPrice(priorHigh?.price ?? legHigh, flipCandle.close);
        breakerBlocks.push({
          id: `BB-S-${ob.index}`,
          kind: 'BEARISH_BREAKER',
          index: ob.index,
          flipIndex: flipIdx,
          time: ob.time,
          flipTime: flipCandle.time,
          low: ob.low,
          high: ob.high,
          mid: ob.mid,
          sweptLevel,
          status,
          reason: `Swept high above ${formatSmcPrice(sweptLevel, flipCandle.close)} (candle #${legHighIdx}) then closed below Bullish OB ${formatSmcPrice(ob.low, flipCandle.close)} — Bearish Breaker supply.`,
        });
      } else {
        mitigationBlocks.push({
          id: `MB-S-${ob.index}`,
          kind: 'BEARISH_MITIGATION',
          index: ob.index,
          flipIndex: flipIdx,
          time: ob.time,
          flipTime: flipCandle.time,
          low: ob.low,
          high: ob.high,
          mid: ob.mid,
          status,
          reason: `Failed to take prior high before breaking Bullish OB ${formatSmcPrice(ob.low, flipCandle.close)} — Bearish Mitigation Block.`,
        });
      }
    } else {
      // Invalidated Bearish OB becomes Bullish demand flip
      let legLow = Infinity;
      let legLowIdx = ob.index;
      for (let i = ob.index; i <= flipIdx; i++) {
        if (candles[i].low < legLow) {
          legLow = candles[i].low;
          legLowIdx = i;
        }
      }
      const priorLow = swings
        .filter((s) => s.type === 'LOW' && s.index < ob.index)
        .slice(-1)[0];
      const sweptViaPool = sweeps.some(
        (swp) => swp.side === 'SSL' && swp.index >= ob.index && swp.index <= flipIdx,
      );
      const sweptPriorLow = Boolean(priorLow && legLow < priorLow.price - avgRange * 0.05);
      const isBreaker = sweptViaPool || sweptPriorLow;
      const status = trackFlippedZoneStatus(candles, flipIdx, 'BULLISH', ob.low, ob.high);
      const key = `BULL:${ob.index}`;
      seenRangeKeys.add(key);

      if (isBreaker) {
        const sweptLevel = roundPrice(priorLow?.price ?? legLow, flipCandle.close);
        breakerBlocks.push({
          id: `BB-B-${ob.index}`,
          kind: 'BULLISH_BREAKER',
          index: ob.index,
          flipIndex: flipIdx,
          time: ob.time,
          flipTime: flipCandle.time,
          low: ob.low,
          high: ob.high,
          mid: ob.mid,
          sweptLevel,
          status,
          reason: `Swept low below ${formatSmcPrice(sweptLevel, flipCandle.close)} (candle #${legLowIdx}) then closed above Bearish OB ${formatSmcPrice(ob.high, flipCandle.close)} — Bullish Breaker demand.`,
        });
      } else {
        mitigationBlocks.push({
          id: `MB-B-${ob.index}`,
          kind: 'BULLISH_MITIGATION',
          index: ob.index,
          flipIndex: flipIdx,
          time: ob.time,
          flipTime: flipCandle.time,
          low: ob.low,
          high: ob.high,
          mid: ob.mid,
          status,
          reason: `Failed to break prior low before closing above Bearish OB ${formatSmcPrice(ob.high, flipCandle.close)} — Bullish Mitigation Block.`,
        });
      }
    }
  }

  // 2. Also detect classic failure-swing Mitigation Blocks directly from swings (LH/HL without sweep broken by body close)
  for (let i = 2; i < swings.length; i++) {
    const sPrevSame = swings[i - 2];
    const sPivot = swings[i - 1];
    const sFail = swings[i];

    // Bearish Failure Swing: High (sPrevSame) -> Low (sPivot) -> Lower High (sFail < sPrevSame) -> close below sPivot
    if (sPrevSame.type === 'HIGH' && sPivot.type === 'LOW' && sFail.type === 'HIGH' && sFail.price < sPrevSame.price) {
      let flipIdx = -1;
      for (let k = sFail.index + 1; k < candles.length; k++) {
        if (candles[k].close < sPivot.price - avgRange * 0.04) {
          flipIdx = k;
          break;
        }
      }
      if (flipIdx === -1) continue;
      // Find last bearish (down-close) candle before failure peak LH inside [sPivot.index .. sFail.index]
      let blockIdx = sFail.index;
      for (let cIdx = sFail.index; cIdx >= sPivot.index; cIdx--) {
        if (candles[cIdx].close < candles[cIdx].open) {
          blockIdx = cIdx;
          break;
        }
      }
      const key = `BEAR:${blockIdx}`;
      if (seenRangeKeys.has(key)) continue;
      const blk = candles[blockIdx];
      const flipCandle = candles[flipIdx];
      const low = roundPrice(blk.low, flipCandle.close);
      const high = roundPrice(blk.high, flipCandle.close);
      const alreadyTracked = mitigationBlocks.some(
        (m) => m.kind === 'BEARISH_MITIGATION' && Math.abs(m.index - blockIdx) <= 2,
      );
      if (alreadyTracked) continue;
      seenRangeKeys.add(key);
      mitigationBlocks.push({
        id: `MB-FS-S-${blockIdx}`,
        kind: 'BEARISH_MITIGATION',
        index: blockIdx,
        flipIndex: flipIdx,
        time: blk.time,
        flipTime: flipCandle.time,
        low,
        high,
        mid: roundPrice((low + high) / 2, flipCandle.close),
        status: trackFlippedZoneStatus(candles, flipIdx, 'BEARISH', low, high),
        reason: `Lower-High failure swing (${formatSmcPrice(sFail.price, flipCandle.close)} < ${formatSmcPrice(sPrevSame.price, flipCandle.close)}) followed by close below ${formatSmcPrice(sPivot.price, flipCandle.close)} — trapped longs mitigate here.`,
      });
    }

    // Bullish Failure Swing: Low (sPrevSame) -> High (sPivot) -> Higher Low (sFail > sPrevSame) -> close above sPivot
    if (sPrevSame.type === 'LOW' && sPivot.type === 'HIGH' && sFail.type === 'LOW' && sFail.price > sPrevSame.price) {
      let flipIdx = -1;
      for (let k = sFail.index + 1; k < candles.length; k++) {
        if (candles[k].close > sPivot.price + avgRange * 0.04) {
          flipIdx = k;
          break;
        }
      }
      if (flipIdx === -1) continue;
      let blockIdx = sFail.index;
      for (let cIdx = sFail.index; cIdx >= sPivot.index; cIdx--) {
        if (candles[cIdx].close > candles[cIdx].open) {
          blockIdx = cIdx;
          break;
        }
      }
      const key = `BULL:${blockIdx}`;
      if (seenRangeKeys.has(key)) continue;
      const blk = candles[blockIdx];
      const flipCandle = candles[flipIdx];
      const low = roundPrice(blk.low, flipCandle.close);
      const high = roundPrice(blk.high, flipCandle.close);
      const alreadyTracked = mitigationBlocks.some(
        (m) => m.kind === 'BULLISH_MITIGATION' && Math.abs(m.index - blockIdx) <= 2,
      );
      if (alreadyTracked) continue;
      seenRangeKeys.add(key);
      mitigationBlocks.push({
        id: `MB-FS-B-${blockIdx}`,
        kind: 'BULLISH_MITIGATION',
        index: blockIdx,
        flipIndex: flipIdx,
        time: blk.time,
        flipTime: flipCandle.time,
        low,
        high,
        mid: roundPrice((low + high) / 2, flipCandle.close),
        status: trackFlippedZoneStatus(candles, flipIdx, 'BULLISH', low, high),
        reason: `Higher-Low failure swing (${formatSmcPrice(sFail.price, flipCandle.close)} > ${formatSmcPrice(sPrevSame.price, flipCandle.close)}) followed by close above ${formatSmcPrice(sPivot.price, flipCandle.close)} — trapped shorts mitigate here.`,
      });
    }
  }

  return {
    breakerBlocks: breakerBlocks.filter((b) => b.status !== 'INVALIDATED'),
    mitigationBlocks: mitigationBlocks.filter((m) => m.status !== 'INVALIDATED'),
  };
}

export function detectInverseFvgs(
  candles: Candle[],
  fvgs: SmcFairValueGap[],
): SmcInverseFvg[] {
  const inverseFvgs: SmcInverseFvg[] = [];

  for (const gap of fvgs) {
    // gap.index is the middle FVG candle; third FVG candle is gap.index + 1
    const startSearch = gap.index + 2;
    if (startSearch >= candles.length) continue;

    if (gap.kind === 'BULLISH_FVG') {
      let flipIdx = -1;
      for (let j = startSearch; j < candles.length; j++) {
        if (candles[j].close < gap.low) {
          flipIdx = j;
          break;
        }
      }
      if (flipIdx === -1) continue;
      const status = trackFlippedZoneStatus(candles, flipIdx, 'BEARISH', gap.low, gap.high);
      if (status === 'INVALIDATED') continue;
      inverseFvgs.push({
        id: `IFVG-S-${gap.index}`,
        kind: 'BEARISH_IFVG',
        originKind: 'BULLISH_FVG',
        index: gap.index,
        flipIndex: flipIdx,
        time: gap.time,
        flipTime: candles[flipIdx].time,
        low: gap.low,
        high: gap.high,
        mid: gap.mid,
        status,
        reason: `Bullish FVG ${formatSmcPrice(gap.low, gap.mid)}–${formatSmcPrice(gap.high, gap.mid)} was closed below on candle #${flipIdx} — flipped to Bearish IFVG resistance.`,
      });
    } else {
      let flipIdx = -1;
      for (let j = startSearch; j < candles.length; j++) {
        if (candles[j].close > gap.high) {
          flipIdx = j;
          break;
        }
      }
      if (flipIdx === -1) continue;
      const status = trackFlippedZoneStatus(candles, flipIdx, 'BULLISH', gap.low, gap.high);
      if (status === 'INVALIDATED') continue;
      inverseFvgs.push({
        id: `IFVG-B-${gap.index}`,
        kind: 'BULLISH_IFVG',
        originKind: 'BEARISH_FVG',
        index: gap.index,
        flipIndex: flipIdx,
        time: gap.time,
        flipTime: candles[flipIdx].time,
        low: gap.low,
        high: gap.high,
        mid: gap.mid,
        status,
        reason: `Bearish FVG ${formatSmcPrice(gap.low, gap.mid)}–${formatSmcPrice(gap.high, gap.mid)} was closed above on candle #${flipIdx} — flipped to Bullish IFVG support.`,
      });
    }
  }

  return inverseFvgs;
}

export function detectBalancedPriceRanges(
  candles: Candle[],
  fvgs: SmcFairValueGap[],
  avgRange: number,
): SmcBalancedPriceRange[] {
  const bullGaps = fvgs.filter((g) => g.kind === 'BULLISH_FVG');
  const bearGaps = fvgs.filter((g) => g.kind === 'BEARISH_FVG');
  const bprs: SmcBalancedPriceRange[] = [];
  const minOverlap = Math.max(avgRange * 0.08, 1e-6);

  for (const bull of bullGaps) {
    for (const bear of bearGaps) {
      if (Math.abs(bull.index - bear.index) > 35) continue;
      const overlapLow = Math.max(bull.low, bear.low);
      const overlapHigh = Math.min(bull.high, bear.high);
      if (overlapHigh - overlapLow < minOverlap) continue;

      const laterIdx = Math.max(bull.index, bear.index);
      const bias: 'BULLISH' | 'BEARISH' = bull.index >= bear.index ? 'BULLISH' : 'BEARISH';
      const refCandle = candles[Math.min(candles.length - 1, laterIdx + 1)];
      const low = roundPrice(overlapLow, refCandle.close);
      const high = roundPrice(overlapHigh, refCandle.close);
      const mid = roundPrice((low + high) / 2, refCandle.close);
      const status = trackFlippedZoneStatus(candles, laterIdx + 1, bias, low, high);
      if (status === 'INVALIDATED') continue;

      const dup = bprs.some(
        (existing) =>
          existing.bias === bias &&
          Math.max(existing.low, low) < Math.min(existing.high, high) &&
          Math.abs(existing.mid - mid) <= avgRange * 0.25,
      );
      if (dup) continue;

      bprs.push({
        id: `BPR-${bull.index}-${bear.index}`,
        bias,
        index: laterIdx,
        time: candles[laterIdx]?.time ?? bull.time,
        low,
        high,
        mid,
        bullFvgId: bull.id,
        bearFvgId: bear.id,
        status,
        reason: `${bias === 'BULLISH' ? 'Bullish' : 'Bearish'} Balanced Price Range (overlapping Bear & Bull FVGs ${formatSmcPrice(low, mid)}–${formatSmcPrice(high, mid)}) — double-imbalance institutional magnet.`,
      });
    }
  }

  bprs.sort((a, b) => b.index - a.index);
  return bprs.slice(0, 6);
}

export function detectLiquidityPoolsAndSweeps(
  candles: Candle[],
  swings: SmcSwingPoint[],
  avgRange: number,
): { pools: SmcLiquidityPool[]; sweeps: SmcLiquiditySweep[] } {
  const tolerance = avgRange * 0.45;
  const pools: SmcLiquidityPool[] = [];
  const sweeps: SmcLiquiditySweep[] = [];

  const clusterBySide = (side: SmcLiquiditySide) => {
    const pts = swings.filter((s) => (side === 'BSL' ? s.type === 'HIGH' : s.type === 'LOW'));
    const visited = new Set<number>();

    for (let i = 0; i < pts.length; i++) {
      if (visited.has(i)) continue;
      visited.add(i);
      const group = [pts[i]];
      for (let j = i + 1; j < pts.length; j++) {
        if (visited.has(j)) continue;
        if (Math.abs(pts[j].price - pts[i].price) <= tolerance) {
          visited.add(j);
          group.push(pts[j]);
        }
      }

      const avgPrice =
        group.reduce((sum, p) => sum + p.price, 0) / Math.max(1, group.length);
      const level = roundPrice(avgPrice, candles[candles.length - 1]?.close ?? avgPrice);
      const lastIdx = group[group.length - 1].index;

      // Only track pools with EQH/EQL (>=2 touches) OR prominent recent swing high/low
      const isRecentMajor = lastIdx >= Math.max(0, candles.length - 40);
      if (group.length < 2 && !isRecentMajor) continue;

      let swept = false;
      let sweepIndex: number | undefined;
      let sweepTime: number | undefined;

      for (let k = lastIdx + 1; k < candles.length; k++) {
        const ck = candles[k];
        if (side === 'BSL') {
          if (ck.high > level && ck.close < level) {
            swept = true;
            sweepIndex = k;
            sweepTime = ck.time;
            sweeps.push({
              id: `SWP-BSL-${k}`,
              side: 'BSL',
              level,
              wickExtreme: roundPrice(ck.high, ck.close),
              closePrice: roundPrice(ck.close, ck.close),
              index: k,
              time: ck.time,
              explanation: `Buy-side liquidity sweep: price wicked above ${formatSmcPrice(level)} to trigger buy-stops and closed back below at ${formatSmcPrice(ck.close)}.`,
            });
            break;
          }
          if (ck.close > level + avgRange * 0.25) {
            // Clean breakout rather than sweep
            break;
          }
        } else {
          if (ck.low < level && ck.close > level) {
            swept = true;
            sweepIndex = k;
            sweepTime = ck.time;
            sweeps.push({
              id: `SWP-SSL-${k}`,
              side: 'SSL',
              level,
              wickExtreme: roundPrice(ck.low, ck.close),
              closePrice: roundPrice(ck.close, ck.close),
              index: k,
              time: ck.time,
              explanation: `Sell-side liquidity sweep: price wicked below ${formatSmcPrice(level)} to harvest sell-stops and closed back above at ${formatSmcPrice(ck.close)}.`,
            });
            break;
          }
          if (ck.close < level - avgRange * 0.25) {
            break;
          }
        }
      }

      pools.push({
        id: `${side}-${lastIdx}`,
        side,
        price: level,
        touches: group.length,
        indices: group.map((g) => g.index),
        swept,
        sweepIndex,
        sweepTime,
        label:
          group.length >= 2
            ? side === 'BSL'
              ? `EQH · BSL (${group.length}x)`
              : `EQL · SSL (${group.length}x)`
            : side === 'BSL'
              ? 'Swing High · BSL'
              : 'Swing Low · SSL',
      });
    }
  };

  clusterBySide('BSL');
  clusterBySide('SSL');

  // Keep highest-priority pools (multi-touch or nearest)
  const latestPrice = candles[candles.length - 1]?.close ?? 0;
  pools.sort((a, b) => {
    if (a.swept !== b.swept) return a.swept ? 1 : -1;
    if (a.touches !== b.touches) return b.touches - a.touches;
    return Math.abs(a.price - latestPrice) - Math.abs(b.price - latestPrice);
  });

  sweeps.sort((a, b) => b.index - a.index);
  return { pools: pools.slice(0, 8), sweeps: sweeps.slice(0, 6) };
}

export function computeDealingRange(
  candles: Candle[],
  swings: SmcSwingPoint[],
): SmcDealingRange {
  const latestClose = candles[candles.length - 1]?.close ?? 0;
  const windowCandles = candles.slice(-60);
  const startIdx = Math.max(0, candles.length - 60);

  let high = -Infinity;
  let low = Infinity;
  let highIndex = startIdx;
  let lowIndex = startIdx;

  // Prefer recent confirmed swings; fall back to absolute window highs/lows
  const recentHighs = swings.filter((s) => s.type === 'HIGH' && s.index >= startIdx);
  const recentLows = swings.filter((s) => s.type === 'LOW' && s.index >= startIdx);

  if (recentHighs.length > 0) {
    const top = recentHighs.reduce((a, b) => (b.price > a.price ? b : a));
    high = top.price;
    highIndex = top.index;
  }
  if (recentLows.length > 0) {
    const bot = recentLows.reduce((a, b) => (b.price < a.price ? b : a));
    low = bot.price;
    lowIndex = bot.index;
  }

  for (let i = 0; i < windowCandles.length; i++) {
    if (windowCandles[i].high > high) {
      high = windowCandles[i].high;
      highIndex = startIdx + i;
    }
    if (windowCandles[i].low < low) {
      low = windowCandles[i].low;
      lowIndex = startIdx + i;
    }
  }

  if (!Number.isFinite(high) || !Number.isFinite(low) || high <= low) {
    high = latestClose * 1.01 || 100;
    low = latestClose * 0.99 || 99;
  }

  const span = high - low;
  const eq = low + span * 0.5;
  const posPct = Math.max(0, Math.min(100, ((latestClose - low) / span) * 100));
  const zone: SmcPriceZone =
    posPct >= 52 ? 'PREMIUM' : posPct <= 48 ? 'DISCOUNT' : 'EQUILIBRIUM';

  return {
    high: roundPrice(high, latestClose),
    low: roundPrice(low, latestClose),
    highIndex,
    lowIndex,
    equilibrium: roundPrice(eq, latestClose),
    oteLongHigh: roundPrice(high - span * 0.618, latestClose),
    oteLongLow: roundPrice(high - span * 0.786, latestClose),
    oteShortLow: roundPrice(low + span * 0.618, latestClose),
    oteShortHigh: roundPrice(low + span * 0.786, latestClose),
    positionPct: Math.round(posPct * 10) / 10,
    zone,
  };
}

export function analyzeSmartMoney(
  candles: Candle[],
  options: SmcAnalyzeOptions,
): SmcAnalysisReport {
  const { symbol, timeframe, swingLookback = 3, domBuyPct = null } = options;

  if (candles.length < 15) {
    const px = candles[candles.length - 1]?.close ?? 0;
    return {
      symbol,
      timeframe,
      currentPrice: px,
      candleCount: candles.length,
      bias: 'RANGING',
      confidencePct: 0,
      structureHeadline: 'Waiting for sufficient candle history',
      swings: [],
      structureHierarchy: {
        latestSth: null,
        latestStl: null,
        latestIth: null,
        latestItl: null,
        latestLth: null,
        latestLtl: null,
        counts: { sth: 0, stl: 0, ith: 0, itl: 0, lth: 0, ltl: 0 },
        intermediateBias: 'RANGING',
        macroBias: 'RANGING',
      },
      structureBreaks: [],
      orderBlocks: [],
      breakerBlocks: [],
      mitigationBlocks: [],
      fvgs: [],
      inverseFvgs: [],
      bprs: [],
      liquidityPools: [],
      sweeps: [],
      dealingRange: {
        high: px,
        low: px,
        highIndex: 0,
        lowIndex: 0,
        equilibrium: px,
        oteLongHigh: px,
        oteLongLow: px,
        oteShortLow: px,
        oteShortHigh: px,
        positionPct: 50,
        zone: 'EQUILIBRIUM',
      },
      recentEvents: [],
      narrativeHeadline: 'Not enough candles to compute SMC structure',
      narrativeSummary:
        'At least 15 OHLCV candles are required to detect swing pivots, order blocks, fair value gaps, and liquidity sweeps.',
      narrativeBullets: ['Switch timeframe or refresh live feed to load full candle history.'],
      tradePlan: {
        verdict: 'WAIT_FOR_CONFIRMATION',
        actionLabel: 'Wait for Market Data',
        bias: 'RANGING',
        entryLow: px,
        entryHigh: px,
        entryMid: px,
        stopLoss: px,
        tp1: px,
        tp2: px,
        riskRewardTp1: 0,
        riskRewardTp2: 0,
        invalidationText: 'Insufficient candle history.',
        poiLabel: 'None yet',
        checklist: [
          {
            label: 'Candle History',
            status: 'PENDING',
            detail: `Loaded ${candles.length}/15 required candles.`,
          },
        ],
      },
    };
  }

  const currentPrice = roundPrice(
    candles[candles.length - 1].close,
    candles[candles.length - 1].close,
  );
  const avgRange = detectAverageRange(candles);
  const rawSwings = detectSwingPoints(candles, swingLookback);
  const { swings, summary: structureHierarchy } = classifyStructureHierarchy(rawSwings);
  const { breaks, bias } = detectStructureBreaks(candles, swings, avgRange);
  const orderBlocks = detectOrderBlocks(candles, breaks, avgRange);
  const fvgs = detectFairValueGaps(candles, avgRange);
  const { pools, sweeps } = detectLiquidityPoolsAndSweeps(candles, swings, avgRange);
  const { breakerBlocks, mitigationBlocks } = detectBreakerAndMitigationBlocks(
    candles,
    orderBlocks,
    swings,
    sweeps,
    avgRange,
  );
  const inverseFvgs = detectInverseFvgs(candles, fvgs);
  const bprs = detectBalancedPriceRanges(candles, fvgs, avgRange);
  const dealingRange = computeDealingRange(candles, swings);

  const activeBullOB = orderBlocks
    .filter((o) => !o.mitigated && o.kind === 'BULLISH_OB' && o.low <= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.high) - Math.abs(currentPrice - b.high))[0];
  const activeBearOB = orderBlocks
    .filter((o) => !o.mitigated && o.kind === 'BEARISH_OB' && o.high >= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.low) - Math.abs(currentPrice - b.low))[0];
  const openBullFVG = fvgs
    .filter((g) => g.status !== 'FILLED' && g.kind === 'BULLISH_FVG' && g.low <= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const openBearFVG = fvgs
    .filter((g) => g.status !== 'FILLED' && g.kind === 'BEARISH_FVG' && g.high >= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];

  const activeBullBreaker = breakerBlocks
    .filter((b) => b.kind === 'BULLISH_BREAKER' && b.low <= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBearBreaker = breakerBlocks
    .filter((b) => b.kind === 'BEARISH_BREAKER' && b.high >= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBullMitigation = mitigationBlocks
    .filter((m) => m.kind === 'BULLISH_MITIGATION' && m.low <= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBearMitigation = mitigationBlocks
    .filter((m) => m.kind === 'BEARISH_MITIGATION' && m.high >= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBullIfvg = inverseFvgs
    .filter((g) => g.kind === 'BULLISH_IFVG' && g.low <= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBearIfvg = inverseFvgs
    .filter((g) => g.kind === 'BEARISH_IFVG' && g.high >= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBullBpr = bprs
    .filter((b) => b.bias === 'BULLISH' && b.low <= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];
  const activeBearBpr = bprs
    .filter((b) => b.bias === 'BEARISH' && b.high >= currentPrice)
    .sort((a, b) => Math.abs(currentPrice - a.mid) - Math.abs(currentPrice - b.mid))[0];

  const nearestBSL = pools
    .filter((p) => p.side === 'BSL' && !p.swept && p.price > currentPrice)
    .sort((a, b) => a.price - b.price)[0];
  const nearestSSL = pools
    .filter((p) => p.side === 'SSL' && !p.swept && p.price < currentPrice)
    .sort((a, b) => b.price - a.price)[0];

  const latestBreak = breaks[breaks.length - 1] ?? null;
  const latestSweep = sweeps[0] ?? null;
  const recentSweep =
    latestSweep && latestSweep.index >= candles.length - 18 ? latestSweep : null;

  // Build confidence score (transparent confluence count out of 100)
  let confidence = 35;
  if (bias !== 'RANGING') confidence += 20;
  if (latestBreak?.type === 'BOS') confidence += 10;
  if (latestBreak?.type === 'CHOCH' && latestBreak.breakIndex >= candles.length - 10) {
    confidence += 12;
  }
  if (recentSweep) {
    const alignedSweep =
      (bias === 'BULLISH' && recentSweep.side === 'SSL') ||
      (bias === 'BEARISH' && recentSweep.side === 'BSL');
    confidence += alignedSweep ? 15 : -8;
  }
  if (
    (bias === 'BULLISH' && dealingRange.zone === 'DISCOUNT') ||
    (bias === 'BEARISH' && dealingRange.zone === 'PREMIUM')
  ) {
    confidence += 15;
  } else if (dealingRange.zone === 'EQUILIBRIUM') {
    confidence += 5;
  }
  if (domBuyPct !== null && Number.isFinite(domBuyPct)) {
    if (bias === 'BULLISH' && domBuyPct >= 55) confidence += 8;
    else if (bias === 'BEARISH' && domBuyPct <= 45) confidence += 8;
    else if (
      (bias === 'BULLISH' && domBuyPct <= 42) ||
      (bias === 'BEARISH' && domBuyPct >= 58)
    ) {
      confidence -= 10;
    }
  }
  confidence = Math.max(20, Math.min(96, Math.round(confidence)));

  // Determine concrete verdict & execution blueprint
  let verdict: SmcActionVerdict = 'WAIT_FOR_CONFIRMATION';
  let actionLabel = 'Wait for Structure Confirmation';
  let entryLow = dealingRange.equilibrium;
  let entryHigh = dealingRange.equilibrium;
  let stopLoss = dealingRange.low;
  let tp1 = dealingRange.equilibrium;
  let tp2 = dealingRange.high;
  let poiLabel = '50% Equilibrium';
  let invalidationText = `A candle close outside the dealing range (${formatSmcPrice(dealingRange.low)} – ${formatSmcPrice(dealingRange.high)}) resets the current setup.`;
  const checklist: SmcChecklistStep[] = [];

  if (bias === 'BULLISH') {
    const bullPoiZone =
      activeBullBpr ??
      activeBullBreaker ??
      activeBullOB ??
      openBullFVG ??
      activeBullIfvg ??
      activeBullMitigation;
    const hasPoi = Boolean(bullPoiZone);
    const poiLow = bullPoiZone?.low ?? dealingRange.oteLongLow;
    const poiHigh = bullPoiZone?.high ?? dealingRange.oteLongHigh;
    entryLow = roundPrice(Math.min(poiLow, poiHigh), currentPrice);
    entryHigh = roundPrice(Math.max(poiLow, poiHigh), currentPrice);
    const localMid = (entryLow + entryHigh) / 2;
    poiLabel = activeBullBpr
      ? `Bullish BPR (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
      : activeBullBreaker
        ? `Bullish Breaker Block (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
        : activeBullOB
          ? `Bullish Order Block (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
          : openBullFVG
            ? `Bullish FVG (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
            : activeBullIfvg
              ? `Bullish Inverse FVG (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
              : activeBullMitigation
                ? `Bullish Mitigation Block (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
                : `OTE Discount Zone (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`;

    // Place invalidation just below the active POI (not the distant range low)
    const slRaw = hasPoi
      ? entryLow - avgRange * 0.65
      : Math.min(entryLow, dealingRange.low) - avgRange * 0.55;
    stopLoss = roundPrice(slRaw, currentPrice);
    const localRisk = Math.max(avgRange * 0.6, localMid - stopLoss);
    const rawTp2 = Math.max(
      nearestBSL?.price ?? dealingRange.high,
      localMid + localRisk * 2.2,
    );
    const rawTp1Candidate = Math.max(
      dealingRange.equilibrium,
      localMid + localRisk * 1.25,
    );
    const rawTp1 = Math.min(rawTp1Candidate, rawTp2 - localRisk * 0.65);
    tp1 = roundPrice(Math.max(localMid + localRisk * 0.85, rawTp1), currentPrice);
    tp2 = roundPrice(Math.max(rawTp2, tp1 + localRisk * 0.6), currentPrice);
    invalidationText = `Candle close below ${formatSmcPrice(stopLoss)} breaks bullish demand and invalidates longs.`;

    const inDiscountOrOte = dealingRange.zone === 'DISCOUNT' || currentPrice <= entryHigh * 1.0015;
    if (inDiscountOrOte && currentPrice >= stopLoss) {
      verdict = 'LOOK_FOR_BUY';
      actionLabel = 'Look for Bullish Entry in Demand';
    } else {
      verdict = 'WAIT_FOR_DISCOUNT_BUY';
      actionLabel = 'Wait for Pullback into Discount OB';
    }

    checklist.push(
      {
        label: 'Market Structure (STH/ITH/LTH)',
        status: 'MET',
        detail: `${latestBreak?.description ?? 'Higher highs and higher lows intact.'}${structureHierarchy.latestItl ? ` Last ITL anchored @ ${formatSmcPrice(structureHierarchy.latestItl.price, currentPrice)}.` : ''}`,
      },
      {
        label: 'Pricing Zone (Premium vs Discount)',
        status: dealingRange.zone === 'DISCOUNT' ? 'MET' : 'PENDING',
        detail:
          dealingRange.zone === 'DISCOUNT'
            ? `Price is at ${dealingRange.positionPct}% of range (Discount) — ideal institutional buy zone.`
            : `Price is at ${dealingRange.positionPct}% of range (${dealingRange.zone}) — avoid chasing highs, wait below ${formatSmcPrice(dealingRange.equilibrium)}.`,
      },
      {
        label: 'Point of Interest (OB / BB / BPR / IFVG)',
        status: hasPoi ? 'MET' : 'PENDING',
        detail: poiLabel,
      },
      {
        label: 'Liquidity Sweep Alignment',
        status:
          recentSweep?.side === 'SSL'
            ? 'MET'
            : recentSweep?.side === 'BSL'
              ? 'WARNING'
              : 'PENDING',
        detail:
          recentSweep?.side === 'SSL'
            ? recentSweep.explanation
            : recentSweep?.side === 'BSL'
              ? `Caution: recent Buy-Side sweep above ${formatSmcPrice(recentSweep.level)} — wait for pullback confirmation.`
              : `No recent SSL sweep yet. Watch ${formatSmcPrice(nearestSSL?.price ?? dealingRange.low)} for stop-hunt before entering.`,
      },
    );
  } else if (bias === 'BEARISH') {
    const bearPoiZone =
      activeBearBpr ??
      activeBearBreaker ??
      activeBearOB ??
      openBearFVG ??
      activeBearIfvg ??
      activeBearMitigation;
    const hasPoi = Boolean(bearPoiZone);
    const poiLow = bearPoiZone?.low ?? dealingRange.oteShortLow;
    const poiHigh = bearPoiZone?.high ?? dealingRange.oteShortHigh;
    entryLow = roundPrice(Math.min(poiLow, poiHigh), currentPrice);
    entryHigh = roundPrice(Math.max(poiLow, poiHigh), currentPrice);
    const localMid = (entryLow + entryHigh) / 2;
    poiLabel = activeBearBpr
      ? `Bearish BPR (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
      : activeBearBreaker
        ? `Bearish Breaker Block (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
        : activeBearOB
          ? `Bearish Order Block (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
          : openBearFVG
            ? `Bearish FVG (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
            : activeBearIfvg
              ? `Bearish Inverse FVG (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
              : activeBearMitigation
                ? `Bearish Mitigation Block (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`
                : `OTE Premium Zone (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)})`;

    // Place invalidation just above the active POI (not the distant range high)
    const slRaw = hasPoi
      ? entryHigh + avgRange * 0.65
      : Math.max(entryHigh, dealingRange.high) + avgRange * 0.55;
    stopLoss = roundPrice(slRaw, currentPrice);
    const localRisk = Math.max(avgRange * 0.6, stopLoss - localMid);
    const rawTp2 = Math.min(
      nearestSSL?.price ?? dealingRange.low,
      localMid - localRisk * 2.2,
    );
    const rawTp1Candidate = Math.min(
      dealingRange.equilibrium,
      localMid - localRisk * 1.25,
    );
    const rawTp1 = Math.max(rawTp1Candidate, rawTp2 + localRisk * 0.65);
    tp1 = roundPrice(Math.min(localMid - localRisk * 0.85, rawTp1), currentPrice);
    tp2 = roundPrice(Math.min(rawTp2, tp1 - localRisk * 0.6), currentPrice);
    invalidationText = `Candle close above ${formatSmcPrice(stopLoss)} breaks bearish supply and invalidates shorts.`;

    const inPremiumOrOte = dealingRange.zone === 'PREMIUM' || currentPrice >= entryLow * 0.9985;
    if (inPremiumOrOte && currentPrice <= stopLoss) {
      verdict = 'LOOK_FOR_SELL';
      actionLabel = 'Look for Bearish Entry in Supply';
    } else {
      verdict = 'WAIT_FOR_PREMIUM_SELL';
      actionLabel = 'Wait for Rally into Premium OB';
    }

    checklist.push(
      {
        label: 'Market Structure (STH/ITH/LTH)',
        status: 'MET',
        detail: `${latestBreak?.description ?? 'Lower highs and lower lows intact.'}${structureHierarchy.latestIth ? ` Last ITH anchored @ ${formatSmcPrice(structureHierarchy.latestIth.price, currentPrice)}.` : ''}`,
      },
      {
        label: 'Pricing Zone (Premium vs Discount)',
        status: dealingRange.zone === 'PREMIUM' ? 'MET' : 'PENDING',
        detail:
          dealingRange.zone === 'PREMIUM'
            ? `Price is at ${dealingRange.positionPct}% of range (Premium) — ideal institutional sell zone.`
            : `Price is at ${dealingRange.positionPct}% of range (${dealingRange.zone}) — avoid selling lows, wait above ${formatSmcPrice(dealingRange.equilibrium)}.`,
      },
      {
        label: 'Point of Interest (OB / BB / BPR / IFVG)',
        status: hasPoi ? 'MET' : 'PENDING',
        detail: poiLabel,
      },
      {
        label: 'Liquidity Sweep Alignment',
        status:
          recentSweep?.side === 'BSL'
            ? 'MET'
            : recentSweep?.side === 'SSL'
              ? 'WARNING'
              : 'PENDING',
        detail:
          recentSweep?.side === 'BSL'
            ? recentSweep.explanation
            : recentSweep?.side === 'SSL'
              ? `Caution: recent Sell-Side sweep below ${formatSmcPrice(recentSweep.level)} — wait for retest before shorting.`
              : `No recent BSL sweep yet. Watch ${formatSmcPrice(nearestBSL?.price ?? dealingRange.high)} for stop-hunt.`,
      },
    );
  } else {
    entryLow = roundPrice(dealingRange.oteLongLow, currentPrice);
    entryHigh = roundPrice(dealingRange.oteLongHigh, currentPrice);
    stopLoss = roundPrice(dealingRange.low - avgRange * 0.6, currentPrice);
    tp1 = roundPrice(dealingRange.equilibrium, currentPrice);
    tp2 = roundPrice(dealingRange.high, currentPrice);
    poiLabel = `Range Extremes (${formatSmcPrice(dealingRange.low)} / ${formatSmcPrice(dealingRange.high)})`;
    invalidationText = `Stay flat inside Equilibrium until a clear BOS or CHoCH closes outside ${formatSmcPrice(dealingRange.low)} or ${formatSmcPrice(dealingRange.high)}.`;

    checklist.push(
      {
        label: 'Market Structure',
        status: 'WARNING',
        detail: 'Consolidating between equal highs and lows — no confirmed directional break.',
      },
      {
        label: 'Pricing Zone (Premium vs Discount)',
        status: 'PENDING',
        detail: `Current price sits at ${dealingRange.positionPct}% of range (${dealingRange.zone}).`,
      },
      {
        label: 'Wait for Liquidity Sweep',
        status: recentSweep ? 'MET' : 'PENDING',
        detail: recentSweep
          ? recentSweep.explanation
          : `Wait for a stop-hunt sweep above ${formatSmcPrice(dealingRange.high)} or below ${formatSmcPrice(dealingRange.low)} followed by CHoCH.`,
      },
    );
  }

  if (domBuyPct !== null && Number.isFinite(domBuyPct)) {
    const domAligned =
      (bias === 'BULLISH' && domBuyPct >= 52) || (bias === 'BEARISH' && domBuyPct <= 48);
    checklist.push({
      label: 'Live Order Book (DOM) Flow',
      status: bias === 'RANGING' ? 'PENDING' : domAligned ? 'MET' : 'WARNING',
      detail: `${domBuyPct.toFixed(1)}% Bid / ${(100 - domBuyPct).toFixed(1)}% Ask pressure on live 10-layer book.`,
    });
  }

  const entryMid = roundPrice((entryLow + entryHigh) / 2, currentPrice);
  const risk = Math.max(0.0001, Math.abs(entryMid - stopLoss));
  const riskRewardTp1 = Math.round((Math.abs(tp1 - entryMid) / risk) * 100) / 100;
  const riskRewardTp2 = Math.round((Math.abs(tp2 - entryMid) / risk) * 100) / 100;

  // Construct clear institutional narrative ("What is happening right now?")
  const structureHeadline =
    bias === 'BULLISH'
      ? latestBreak?.type === 'CHOCH'
        ? 'Bullish Change of Character (CHoCH)'
        : 'Bullish Break of Structure (BOS)'
      : bias === 'BEARISH'
        ? latestBreak?.type === 'CHOCH'
          ? 'Bearish Change of Character (CHoCH)'
          : 'Bearish Break of Structure (BOS)'
        : 'Consolidation / Liquidity Building';

  const narrativeHeadline =
    bias === 'BULLISH'
      ? dealingRange.zone === 'DISCOUNT'
        ? `${symbol} is pulling back into Discount inside a Bullish structure`
        : `${symbol} is trending Bullish in ${dealingRange.zone} — avoid chasing highs`
      : bias === 'BEARISH'
        ? dealingRange.zone === 'PREMIUM'
          ? `${symbol} is rallying into Premium inside a Bearish structure`
          : `${symbol} is trending Bearish in ${dealingRange.zone} — avoid selling lows`
        : `${symbol} is building liquidity inside a range between ${formatSmcPrice(dealingRange.low)} and ${formatSmcPrice(dealingRange.high)}`;

  const narrativeBullets: string[] = [];
  if (latestBreak) narrativeBullets.push(latestBreak.description);
  if (recentSweep) narrativeBullets.push(recentSweep.explanation);
  narrativeBullets.push(
    `Dealing range is ${formatSmcPrice(dealingRange.low)} – ${formatSmcPrice(dealingRange.high)} (EQ 50% at ${formatSmcPrice(dealingRange.equilibrium)}). Price sits at ${dealingRange.positionPct}% (${dealingRange.zone}).`,
  );
  if (bias === 'BULLISH' && (activeBullOB || openBullFVG || activeBullBreaker || activeBullBpr || activeBullIfvg || activeBullMitigation)) {
    narrativeBullets.push(
      `Nearest institutional demand POI: ${poiLabel}. Smart money often retests unmitigated OB/Breaker/BPR zones before targeting ${formatSmcPrice(tp2)}.`,
    );
  } else if (bias === 'BEARISH' && (activeBearOB || openBearFVG || activeBearBreaker || activeBearBpr || activeBearIfvg || activeBearMitigation)) {
    narrativeBullets.push(
      `Nearest institutional supply POI: ${poiLabel}. Smart money often reloads shorts inside unmitigated OB/Breaker/BPR zones before targeting ${formatSmcPrice(tp2)}.`,
    );
  } else if (nearestBSL || nearestSSL) {
    narrativeBullets.push(
      `Major resting liquidity targets: ${nearestBSL ? `BSL above ${formatSmcPrice(nearestBSL.price)}` : ''}${nearestBSL && nearestSSL ? ' · ' : ''}${nearestSSL ? `SSL below ${formatSmcPrice(nearestSSL.price)}` : ''}.`,
    );
  }

  if (structureHierarchy.latestIth || structureHierarchy.latestItl || structureHierarchy.latestLth || structureHierarchy.latestLtl) {
    const parts: string[] = [];
    if (structureHierarchy.latestLth) parts.push(`LTH ${formatSmcPrice(structureHierarchy.latestLth.price, currentPrice)}`);
    if (structureHierarchy.latestLtl) parts.push(`LTL ${formatSmcPrice(structureHierarchy.latestLtl.price, currentPrice)}`);
    if (structureHierarchy.latestIth) parts.push(`ITH ${formatSmcPrice(structureHierarchy.latestIth.price, currentPrice)}`);
    if (structureHierarchy.latestItl) parts.push(`ITL ${formatSmcPrice(structureHierarchy.latestItl.price, currentPrice)}`);
    narrativeBullets.push(`Multi-tier structure anchors: ${parts.join(' · ')}.`);
  }

  const narrativeSummary =
    verdict === 'LOOK_FOR_BUY'
      ? `Smart money controls upside structure and price has returned to a Discount / Demand zone (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)}). Look for lower-timeframe confirmation to enter longs targeting ${formatSmcPrice(tp1)} and ${formatSmcPrice(tp2)}.`
      : verdict === 'WAIT_FOR_DISCOUNT_BUY'
        ? `Do not chase green candles in ${dealingRange.zone}. Wait patiently for price to pull back below ${formatSmcPrice(dealingRange.equilibrium)} into ${poiLabel} before taking a long entry.`
        : verdict === 'LOOK_FOR_SELL'
          ? `Smart money controls downside structure and price has retraced into a Premium / Supply zone (${formatSmcPrice(entryLow)}–${formatSmcPrice(entryHigh)}). Look for rejection confirmation to short targeting ${formatSmcPrice(tp1)} and ${formatSmcPrice(tp2)}.`
          : verdict === 'WAIT_FOR_PREMIUM_SELL'
            ? `Do not sell breakdowns at the bottom of the range. Wait patiently for a retracement above ${formatSmcPrice(dealingRange.equilibrium)} into ${poiLabel} before entering shorts.`
            : `Institutions are accumulating orders inside the range. Stay patient and wait for a clear sweep of ${formatSmcPrice(dealingRange.high)} or ${formatSmcPrice(dealingRange.low)} followed by a CHoCH close.`;

  // Assemble chronological recent events feed
  const events: SmcEventItem[] = [];
  for (const s of sweeps.slice(0, 3)) {
    events.push({
      id: s.id,
      kind: 'SWEEP',
      direction: s.side === 'SSL' ? 'BULLISH' : 'BEARISH',
      title: s.side === 'SSL' ? 'Sell-Side Sweep (Stop Hunt)' : 'Buy-Side Sweep (Stop Hunt)',
      detail: s.explanation,
      price: s.level,
      time: s.time,
      index: s.index,
    });
  }
  for (const b of breaks.slice(-4)) {
    events.push({
      id: b.id,
      kind: b.type,
      direction: b.direction,
      title: `${b.direction === 'BULLISH' ? 'Bullish' : 'Bearish'} ${b.type}`,
      detail: b.description,
      price: b.price,
      time: b.time,
      index: b.breakIndex,
    });
  }
  for (const bb of breakerBlocks.slice(-3)) {
    events.push({
      id: bb.id,
      kind: 'BREAKER',
      direction: bb.kind === 'BULLISH_BREAKER' ? 'BULLISH' : 'BEARISH',
      title: bb.kind === 'BULLISH_BREAKER' ? 'Bullish Breaker Block' : 'Bearish Breaker Block',
      detail: bb.reason,
      price: bb.mid,
      time: bb.flipTime,
      index: bb.flipIndex,
    });
  }
  for (const mb of mitigationBlocks.slice(-3)) {
    events.push({
      id: mb.id,
      kind: 'MITIGATION',
      direction: mb.kind === 'BULLISH_MITIGATION' ? 'BULLISH' : 'BEARISH',
      title: mb.kind === 'BULLISH_MITIGATION' ? 'Bullish Mitigation Block' : 'Bearish Mitigation Block',
      detail: mb.reason,
      price: mb.mid,
      time: mb.flipTime,
      index: mb.flipIndex,
    });
  }
  for (const bpr of bprs.slice(0, 3)) {
    events.push({
      id: bpr.id,
      kind: 'BPR',
      direction: bpr.bias,
      title: `${bpr.bias === 'BULLISH' ? 'Bullish' : 'Bearish'} Balanced Price Range (BPR)`,
      detail: bpr.reason,
      price: bpr.mid,
      time: bpr.time,
      index: bpr.index,
    });
  }
  for (const ifvg of inverseFvgs.slice(-3)) {
    events.push({
      id: ifvg.id,
      kind: 'IFVG',
      direction: ifvg.kind === 'BULLISH_IFVG' ? 'BULLISH' : 'BEARISH',
      title: ifvg.kind === 'BULLISH_IFVG' ? 'Bullish Inverse FVG' : 'Bearish Inverse FVG',
      detail: ifvg.reason,
      price: ifvg.mid,
      time: ifvg.flipTime,
      index: ifvg.flipIndex,
    });
  }
  for (const ob of orderBlocks.filter((o) => !o.mitigated).slice(-3)) {
    events.push({
      id: ob.id,
      kind: 'OB',
      direction: ob.kind === 'BULLISH_OB' ? 'BULLISH' : 'BEARISH',
      title: ob.kind === 'BULLISH_OB' ? 'Bullish Order Block' : 'Bearish Order Block',
      detail: ob.reason,
      price: ob.mid,
      time: ob.time,
      index: ob.index,
    });
  }
  for (const g of fvgs.filter((x) => x.status !== 'FILLED').slice(-3)) {
    events.push({
      id: g.id,
      kind: 'FVG',
      direction: g.kind === 'BULLISH_FVG' ? 'BULLISH' : 'BEARISH',
      title: g.kind === 'BULLISH_FVG' ? 'Bullish Fair Value Gap' : 'Bearish Fair Value Gap',
      detail: `Unfilled imbalance ${formatSmcPrice(g.low)} – ${formatSmcPrice(g.high)} (${g.status}).`,
      price: g.mid,
      time: g.time,
      index: g.index,
    });
  }
  events.sort((a, b) => b.index - a.index);

  return {
    symbol,
    timeframe,
    currentPrice,
    candleCount: candles.length,
    bias,
    confidencePct: confidence,
    structureHeadline,
    swings,
    structureHierarchy,
    structureBreaks: breaks.slice(-8),
    orderBlocks: orderBlocks.slice(-8),
    breakerBlocks: breakerBlocks.slice(-6),
    mitigationBlocks: mitigationBlocks.slice(-6),
    fvgs: fvgs.filter((g) => g.status !== 'FILLED').slice(-8),
    inverseFvgs: inverseFvgs.slice(-6),
    bprs: bprs.slice(0, 6),
    liquidityPools: pools,
    sweeps,
    dealingRange,
    recentEvents: events.slice(0, 12),
    narrativeHeadline,
    narrativeSummary,
    narrativeBullets,
    tradePlan: {
      verdict,
      actionLabel,
      bias,
      entryLow,
      entryHigh,
      entryMid,
      stopLoss,
      tp1,
      tp2,
      riskRewardTp1,
      riskRewardTp2,
      invalidationText,
      poiLabel,
      checklist,
    },
  };
}
