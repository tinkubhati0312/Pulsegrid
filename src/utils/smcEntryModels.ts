import type { Candle } from '../types/market.ts';
import type { SmcAnalysisReport } from './smcAnalytics.ts';
import { detectAverageRange, formatSmcPrice } from './smcAnalytics.ts';

export type SmcEntryModelLayer = 'CONTEXT' | 'TRIGGER' | 'COMBO';

export type SmcEntryModelKey =
  | 'CRT'
  | 'TURTLE_SOUP'
  | 'AMD_PO3'
  | 'SILVER_BULLET'
  | 'CISD'
  | 'CHOCH_MSS'
  | 'BOS_CONT'
  | 'UNICORN'
  | 'SMT_DIV'
  | 'HTF_LTF_REFINE';

export type SmcEntryModelStatus = 'CONFIRMED' | 'WAITING';

export interface SmcCorrelationContext {
  pairLabel: string; // e.g., 'DXY' or 'ETH'
  relation: 'inverse' | 'positive';
  primaryChangePct: number;
  correlatedChangePct: number;
  correlatedPrice?: number;
  /** Optional second check, e.g., Silver XAG for Gold */
  secondaryLabel?: string;
  secondaryChangePct?: number;
}

export interface SmcSilverBulletSession {
  active: boolean;
  windowName: string | null;
  windowHoursNy: string;
  nyClockLabel: string;
  nextWindowLabel: string;
}

export interface SmcEntryModelResult {
  key: SmcEntryModelKey;
  layer: SmcEntryModelLayer;
  title: string;
  shortLabel: string;
  status: SmcEntryModelStatus;
  direction: 'BUY' | 'SELL' | null;
  summary: string;
  ruleSteps: string[];
  entryLow: number | null;
  entryHigh: number | null;
  entryMid: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  rrTp1: number | null;
  rrTp2: number | null;
  cisdConfirmed: boolean;
  cisdLevel: number | null;
  contextLabel: string;
  timestamp: number | null;
}

export interface SmcPdArraySummaryItem {
  key: 'OB' | 'FVG' | 'IFVG' | 'BPR' | 'BREAKER' | 'MITIGATION' | 'OTE';
  label: string;
  activeCount: number;
  nearestDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  nearestZoneLabel: string;
  distancePct: number | null;
  description: string;
}

export type SmcBrainPhase =
  | 'ACCUMULATING_LONG'
  | 'ACCUMULATING_SHORT'
  | 'HUNTING_BSL'
  | 'HUNTING_SSL'
  | 'NEUTRAL_COIL';

export interface SmcLiquidityTarget {
  label: string;
  price: number;
  distancePct: number;
  swept: boolean;
}

export interface SmcBrainVerdict {
  phase: SmcBrainPhase;
  phaseLabel: string;
  direction: 'BUY' | 'SELL' | 'WAIT';
  score: number; // 0..100 confluence
  alignedLayers: number; // 0..4 (Context, Trigger, PD Array, Combo/DOM)
  totalLayers: 4;
  headline: string;
  playbook: string;
  bslTarget: SmcLiquidityTarget | null; // Big-money buy-side stops above
  sslTarget: SmcLiquidityTarget | null; // Big-money sell-side stops below
  buyVotes: number;
  sellVotes: number;
  layerStatus: {
    context: 'BUY' | 'SELL' | 'WAIT';
    trigger: 'BUY' | 'SELL' | 'WAIT';
    pdArray: 'BUY' | 'SELL' | 'WAIT';
    combo: 'BUY' | 'SELL' | 'WAIT';
  };
}

export interface SmcEntryModelsReport {
  models: SmcEntryModelResult[];
  confirmedModels: SmcEntryModelResult[];
  pdArrays: SmcPdArraySummaryItem[];
  silverBulletSession: SmcSilverBulletSession;
  brain: SmcBrainVerdict;
}

interface NyParts {
  hour: number;
  minute: number;
  label: string;
}

const NY_WINDOWS: ReadonlyArray<{
  name: string;
  startHour: number;
  endHour: number;
  hoursLabel: string;
}> = [
  { name: 'London Silver Bullet', startHour: 3, endHour: 4, hoursLabel: '03:00–04:00 NY' },
  { name: 'NY AM Silver Bullet', startHour: 10, endHour: 11, hoursLabel: '10:00–11:00 NY' },
  { name: 'NY PM Silver Bullet', startHour: 14, endHour: 15, hoursLabel: '14:00–15:00 NY' },
];

const nyFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
});

function getNyParts(timestampMs: number): NyParts {
  const parts = nyFormatter.formatToParts(new Date(timestampMs));
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return { hour, minute, label: `${hh}:${mm} NY` };
}

function normalizeCandleTimeMs(t: number): number {
  return t < 1e12 ? t * 1000 : t;
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function getSilverBulletSession(nowMs = Date.now()): SmcSilverBulletSession {
  const ny = getNyParts(nowMs);
  const minutesNow = ny.hour * 60 + ny.minute;

  for (const w of NY_WINDOWS) {
    if (ny.hour === w.startHour) {
      return {
        active: true,
        windowName: w.name,
        windowHoursNy: w.hoursLabel,
        nyClockLabel: ny.label,
        nextWindowLabel: `Live now (${w.hoursLabel})`,
      };
    }
  }

  let bestWindow = NY_WINDOWS[0];
  let bestDelta = 24 * 60 + 1;
  for (const w of NY_WINDOWS) {
    const startMin = w.startHour * 60;
    const delta = startMin > minutesNow ? startMin - minutesNow : 24 * 60 - minutesNow + startMin;
    if (delta < bestDelta) {
      bestDelta = delta;
      bestWindow = w;
    }
  }

  const hrs = Math.floor(bestDelta / 60);
  const mins = bestDelta % 60;
  return {
    active: false,
    windowName: null,
    windowHoursNy: bestWindow.hoursLabel,
    nyClockLabel: ny.label,
    nextWindowLabel: `${bestWindow.name} in ${hrs > 0 ? `${hrs}h ` : ''}${mins}m (${bestWindow.hoursLabel})`,
  };
}

function computeRr(entry: number, sl: number, tp: number): number | null {
  const risk = Math.abs(entry - sl);
  const reward = Math.abs(tp - entry);
  if (risk <= 0 || !Number.isFinite(reward)) return null;
  return Math.round((reward / risk) * 10) / 10;
}

/**
 * CISD (Change in State of Delivery):
 * Checks if candle close at or shortly after `triggerIndex` breaks the opening price
 * of the most recent consecutive opposing candle run.
 */
export function detectCisd(
  candles: Candle[],
  triggerIndex: number,
  direction: 'BUY' | 'SELL',
): { confirmed: boolean; level: number | null; confirmIndex: number | null } {
  if (candles.length < 3 || triggerIndex < 1 || triggerIndex >= candles.length) {
    return { confirmed: false, level: null, confirmIndex: null };
  }

  const isOpposing = (c: Candle) =>
    direction === 'BUY' ? c.close < c.open : c.close > c.open;

  let endIdx = triggerIndex - 1;
  while (endIdx >= 0 && !isOpposing(candles[endIdx])) {
    endIdx -= 1;
  }
  if (endIdx < 0) return { confirmed: false, level: null, confirmIndex: null };

  let startIdx = endIdx;
  while (startIdx - 1 >= 0 && isOpposing(candles[startIdx - 1]) && endIdx - startIdx < 4) {
    startIdx -= 1;
  }

  const level = candles[startIdx].open;
  const maxCheck = Math.min(candles.length - 1, triggerIndex + 2);
  for (let i = triggerIndex; i <= maxCheck; i += 1) {
    const c = candles[i];
    if (direction === 'BUY' && c.close > level) {
      return { confirmed: true, level, confirmIndex: i };
    }
    if (direction === 'SELL' && c.close < level) {
      return { confirmed: true, level, confirmIndex: i };
    }
  }

  return { confirmed: false, level, confirmIndex: null };
}

function isIntradayLowTf(tf: string): boolean {
  const norm = tf.trim().toLowerCase();
  return norm === '1m' || norm === '3m' || norm === '5m' || norm === '15m';
}

function waitingModel(
  key: SmcEntryModelKey,
  layer: SmcEntryModelLayer,
  title: string,
  shortLabel: string,
  summary: string,
  ruleSteps: string[],
  contextLabel: string,
): SmcEntryModelResult {
  return {
    key,
    layer,
    title,
    shortLabel,
    status: 'WAITING',
    direction: null,
    summary,
    ruleSteps,
    entryLow: null,
    entryHigh: null,
    entryMid: null,
    stopLoss: null,
    tp1: null,
    tp2: null,
    rrTp1: null,
    rrTp2: null,
    cisdConfirmed: false,
    cisdLevel: null,
    contextLabel,
    timestamp: null,
  };
}

/**
 * 1. CRT (Candle Range Theory)
 */
export function detectCrtModel(
  candles: Candle[],
  timeframe: string,
  avgRange: number,
): SmcEntryModelResult {
  const title = 'CRT (Candle Range Theory)';
  const ruleSteps = [
    'Previous HTF candle High/Low marked as dealing range',
    'Price sweeps outside the range high or low (liquidity grab)',
    'Candle closes back strictly inside the range → target opposite edge',
  ];

  if (candles.length < 6 || avgRange <= 0) {
    return waitingModel(
      'CRT',
      'CONTEXT',
      title,
      'CRT',
      'Waiting for enough candles to define the prior HTF range.',
      ruleSteps,
      'Need ≥ 6 bars',
    );
  }

  const useSyntheticHtf = isIntradayLowTf(timeframe) && candles.length >= 10;
  const buffer = avgRange * 0.12;
  const maxScan = Math.min(3, candles.length - (useSyntheticHtf ? 5 : 2));

  for (let offset = 0; offset < maxScan; offset += 1) {
    const idx = candles.length - 1 - offset;
    const bar = candles[idx];
    let refHigh: number;
    let refLow: number;
    let refLabel: string;

    if (useSyntheticHtf) {
      const slice = candles.slice(idx - 4, idx);
      refHigh = Math.max(...slice.map((c) => c.high));
      refLow = Math.min(...slice.map((c) => c.low));
      refLabel = `HTF 4-Bar Range (${formatSmcPrice(refLow, bar.close)}–${formatSmcPrice(refHigh, bar.close)})`;
    } else {
      const prev = candles[idx - 1];
      refHigh = prev.high;
      refLow = prev.low;
      refLabel = `Prev ${timeframe.toUpperCase()} Range (${formatSmcPrice(refLow, bar.close)}–${formatSmcPrice(refHigh, bar.close)})`;
    }

    const rangeSpan = refHigh - refLow;
    if (rangeSpan <= avgRange * 0.25) continue;
    const refMid = refLow + rangeSpan / 2;

    if (bar.low < refLow && bar.close > refLow && bar.close < refHigh) {
      const entry = bar.close;
      const sl = bar.low - buffer;
      const risk = entry - sl;
      if (risk > 0 && refHigh > entry) {
        const tp1 = refMid > entry ? refMid : entry + risk * 1.2;
        const tp2 = Math.max(refHigh, tp1 + risk * 0.5);
        const cisd = detectCisd(candles, idx, 'BUY');
        return {
          key: 'CRT',
          layer: 'CONTEXT',
          title,
          shortLabel: 'CRT',
          status: 'CONFIRMED',
          direction: 'BUY',
          summary: `Swept ${formatSmcPrice(refLow, entry)} range low and closed back inside at ${formatSmcPrice(entry, entry)}. Targeting range midpoint & opposite high ${formatSmcPrice(refHigh, entry)}.`,
          ruleSteps,
          entryLow: Math.min(refLow + rangeSpan * 0.05, entry),
          entryHigh: entry,
          entryMid: entry,
          stopLoss: sl,
          tp1,
          tp2,
          rrTp1: computeRr(entry, sl, tp1),
          rrTp2: computeRr(entry, sl, tp2),
          cisdConfirmed: cisd.confirmed,
          cisdLevel: cisd.level,
          contextLabel: refLabel,
          timestamp: normalizeCandleTimeMs(bar.time),
        };
      }
    }

    if (bar.high > refHigh && bar.close < refHigh && bar.close > refLow) {
      const entry = bar.close;
      const sl = bar.high + buffer;
      const risk = sl - entry;
      if (risk > 0 && refLow < entry) {
        const tp1 = refMid < entry ? refMid : entry - risk * 1.2;
        const tp2 = Math.min(refLow, tp1 - risk * 0.5);
        const cisd = detectCisd(candles, idx, 'SELL');
        return {
          key: 'CRT',
          layer: 'CONTEXT',
          title,
          shortLabel: 'CRT',
          status: 'CONFIRMED',
          direction: 'SELL',
          summary: `Swept ${formatSmcPrice(refHigh, entry)} range high and closed back inside at ${formatSmcPrice(entry, entry)}. Targeting range midpoint & opposite low ${formatSmcPrice(refLow, entry)}.`,
          ruleSteps,
          entryLow: entry,
          entryHigh: Math.max(refHigh - rangeSpan * 0.05, entry),
          entryMid: entry,
          stopLoss: sl,
          tp1,
          tp2,
          rrTp1: computeRr(entry, sl, tp1),
          rrTp2: computeRr(entry, sl, tp2),
          cisdConfirmed: cisd.confirmed,
          cisdLevel: cisd.level,
          contextLabel: refLabel,
          timestamp: normalizeCandleTimeMs(bar.time),
        };
      }
    }
  }

  return waitingModel(
    'CRT',
    'CONTEXT',
    title,
    'CRT',
    'No sweep + close back inside the previous HTF candle range yet.',
    ruleSteps,
    useSyntheticHtf ? 'Watching HTF 4-bar range' : `Watching prev ${timeframe.toUpperCase()} candle`,
  );
}

/**
 * 2. Turtle Soup (Sweep Fakeout Reversal)
 */
export function detectTurtleSoupModel(
  candles: Candle[],
  report: SmcAnalysisReport,
  avgRange: number,
): SmcEntryModelResult {
  const title = 'Turtle Soup (Sweep Reversal)';
  const ruleSteps = [
    'Identify resting liquidity (prior Swing High/Low or EQH/EQL)',
    'Price breaks level by a wick/spike (stop-hunt fakeout)',
    'Closes back inside level → immediate counter-move reversal',
  ];

  if (candles.length < 10 || avgRange <= 0) {
    return waitingModel(
      'TURTLE_SOUP',
      'CONTEXT',
      title,
      'Turtle Soup',
      'Waiting for clean swing highs/lows or EQH/EQL pools.',
      ruleSteps,
      'Need ≥ 10 bars',
    );
  }

  const buffer = avgRange * 0.14;
  const recentCutoff = Math.max(0, candles.length - 8);
  const recentSweeps = [...report.sweeps]
    .filter((s) => s.index >= recentCutoff)
    .sort((a, b) => b.index - a.index);

  for (const sweep of recentSweeps) {
    const bar = candles[sweep.index];
    if (!bar) continue;

    if (sweep.side === 'SSL' && sweep.closePrice > sweep.level && sweep.wickExtreme < sweep.level) {
      const entry = sweep.closePrice;
      const sl = sweep.wickExtreme - buffer;
      const risk = entry - sl;
      if (risk <= 0) continue;
      const oppPool = report.liquidityPools
        .filter((p) => p.side === 'BSL' && p.price > entry)
        .sort((a, b) => a.price - b.price)[0];
      const oppSwing = [...report.swings]
        .filter((sw) => sw.type === 'HIGH' && sw.price > entry)
        .sort((a, b) => a.price - b.price)[0];
      const rawTp2 = oppPool?.price ?? oppSwing?.price ?? entry + risk * 2.5;
      const tp2 = Math.max(rawTp2, entry + risk * 2.0);
      const tp1 = Math.min(entry + (tp2 - entry) * 0.5, Math.max(entry + risk * 1.1, report.dealingRange.equilibrium));
      const adjustedTp1 = tp1 > entry && tp1 < tp2 ? tp1 : entry + (tp2 - entry) * 0.5;
      const cisd = detectCisd(candles, sweep.index, 'BUY');
      return {
        key: 'TURTLE_SOUP',
        layer: 'CONTEXT',
        title,
        shortLabel: 'Turtle Soup',
        status: 'CONFIRMED',
        direction: 'BUY',
        summary: `SSL / EQL fakeout below ${formatSmcPrice(sweep.level, entry)} swept to ${formatSmcPrice(sweep.wickExtreme, entry)} and snapped back above. Immediate reversal long hunting BSL stops.`,
        ruleSteps,
        entryLow: sweep.level,
        entryHigh: entry,
        entryMid: entry,
        stopLoss: sl,
        tp1: adjustedTp1,
        tp2,
        rrTp1: computeRr(entry, sl, adjustedTp1),
        rrTp2: computeRr(entry, sl, tp2),
        cisdConfirmed: cisd.confirmed,
        cisdLevel: cisd.level,
        contextLabel: oppPool ? 'SSL Sweep → BSL Target' : 'SSL Fakeout Reversal',
        timestamp: normalizeCandleTimeMs(sweep.time),
      };
    }

    if (sweep.side === 'BSL' && sweep.closePrice < sweep.level && sweep.wickExtreme > sweep.level) {
      const entry = sweep.closePrice;
      const sl = sweep.wickExtreme + buffer;
      const risk = sl - entry;
      if (risk <= 0) continue;
      const oppPool = report.liquidityPools
        .filter((p) => p.side === 'SSL' && p.price < entry)
        .sort((a, b) => b.price - a.price)[0];
      const oppSwing = [...report.swings]
        .filter((sw) => sw.type === 'LOW' && sw.price < entry)
        .sort((a, b) => b.price - a.price)[0];
      const rawTp2 = oppPool?.price ?? oppSwing?.price ?? entry - risk * 2.5;
      const tp2 = Math.min(rawTp2, entry - risk * 2.0);
      const tp1 = Math.max(entry - (entry - tp2) * 0.5, Math.min(entry - risk * 1.1, report.dealingRange.equilibrium));
      const adjustedTp1 = tp1 < entry && tp1 > tp2 ? tp1 : entry - (entry - tp2) * 0.5;
      const cisd = detectCisd(candles, sweep.index, 'SELL');
      return {
        key: 'TURTLE_SOUP',
        layer: 'CONTEXT',
        title,
        shortLabel: 'Turtle Soup',
        status: 'CONFIRMED',
        direction: 'SELL',
        summary: `BSL / EQH fakeout above ${formatSmcPrice(sweep.level, entry)} swept to ${formatSmcPrice(sweep.wickExtreme, entry)} and rejected below. Immediate reversal short hunting SSL stops.`,
        ruleSteps,
        entryLow: entry,
        entryHigh: sweep.level,
        entryMid: entry,
        stopLoss: sl,
        tp1: adjustedTp1,
        tp2,
        rrTp1: computeRr(entry, sl, adjustedTp1),
        rrTp2: computeRr(entry, sl, tp2),
        cisdConfirmed: cisd.confirmed,
        cisdLevel: cisd.level,
        contextLabel: oppPool ? 'BSL Sweep → SSL Target' : 'BSL Fakeout Reversal',
        timestamp: normalizeCandleTimeMs(sweep.time),
      };
    }
  }

  return waitingModel(
    'TURTLE_SOUP',
    'CONTEXT',
    title,
    'Turtle Soup',
    'No recent fakeout sweep of a clean swing high/low or EQH/EQL pool.',
    ruleSteps,
    `${report.liquidityPools.filter((p) => !p.swept).length} unswept pools`,
  );
}

/**
 * 3. AMD / PO3 (Power of 3)
 */
export function detectAmdPo3Model(
  candles: Candle[],
  avgRange: number,
): SmcEntryModelResult {
  const title = 'AMD / PO3 (Power of 3)';
  const ruleSteps = [
    'Accumulation: Tight consolidation range builds orders on both sides',
    'Manipulation: Judas swing falsely breaks outside the range',
    'Distribution: Strong displacement close reverses through the range',
  ];

  if (candles.length < 12 || avgRange <= 0) {
    return waitingModel(
      'AMD_PO3',
      'CONTEXT',
      title,
      'AMD / PO3',
      'Waiting for a tight accumulation range followed by a Judas swing.',
      ruleSteps,
      'Need ≥ 12 bars',
    );
  }

  const buffer = avgRange * 0.14;
  const distStart = candles.length - 1;
  const distEnd = Math.max(8, candles.length - 4);

  for (let dIdx = distStart; dIdx >= distEnd; dIdx -= 1) {
    const distBar = candles[dIdx];
    const distRange = distBar.high - distBar.low;
    const distBody = Math.abs(distBar.close - distBar.open);
    if (distRange <= 0 || distBody / distRange < 0.45) continue;

    for (let accLen = 6; accLen >= 4; accLen -= 1) {
      const manipStart = dIdx - 3;
      const actualAccEnd = Math.max(accLen, manipStart);
      if (actualAccEnd - accLen < 0) continue;

      for (let mIdx = dIdx - 1; mIdx >= Math.max(accLen, dIdx - 3); mIdx -= 1) {
        const accSlice = candles.slice(mIdx - accLen, mIdx);
        if (accSlice.length < 4) continue;
        const boxHigh = Math.max(...accSlice.map((c) => c.high));
        const boxLow = Math.min(...accSlice.map((c) => c.low));
        const boxRange = boxHigh - boxLow;
        if (boxRange <= avgRange * 0.4 || boxRange > avgRange * 3.8) continue;

        const manipSlice = candles.slice(mIdx, dIdx);
        if (manipSlice.length === 0) continue;
        const manipLow = Math.min(...manipSlice.map((c) => c.low));
        const manipHigh = Math.max(...manipSlice.map((c) => c.high));
        const boxMid = boxLow + boxRange / 2;

        if (
          manipLow < boxLow - avgRange * 0.12 &&
          distBar.close > distBar.open &&
          distBar.close >= boxMid &&
          distBar.close < boxHigh + boxRange * 0.5
        ) {
          const entry = distBar.close;
          const sl = Math.min(manipLow, distBar.low) - buffer;
          const risk = entry - sl;
          if (risk <= 0) continue;
          const tp1 = Math.max(boxHigh, entry + risk * 1.1);
          const tp2 = Math.max(boxHigh + boxRange * 0.85, tp1 + risk * 0.8);
          const cisd = detectCisd(candles, dIdx, 'BUY');
          return {
            key: 'AMD_PO3',
            layer: 'CONTEXT',
            title,
            shortLabel: 'AMD / PO3',
            status: 'CONFIRMED',
            direction: 'BUY',
            summary: `Accumulation (${formatSmcPrice(boxLow, entry)}–${formatSmcPrice(boxHigh, entry)}) → Judas sweep low (${formatSmcPrice(manipLow, entry)}) → Bullish distribution close.`,
            ruleSteps,
            entryLow: boxLow,
            entryHigh: entry,
            entryMid: entry,
            stopLoss: sl,
            tp1,
            tp2,
            rrTp1: computeRr(entry, sl, tp1),
            rrTp2: computeRr(entry, sl, tp2),
            cisdConfirmed: cisd.confirmed,
            cisdLevel: cisd.level,
            contextLabel: `Range ${formatSmcPrice(boxLow, entry)}–${formatSmcPrice(boxHigh, entry)}`,
            timestamp: normalizeCandleTimeMs(distBar.time),
          };
        }

        if (
          manipHigh > boxHigh + avgRange * 0.12 &&
          distBar.close < distBar.open &&
          distBar.close <= boxMid &&
          distBar.close > boxLow - boxRange * 0.5
        ) {
          const entry = distBar.close;
          const sl = Math.max(manipHigh, distBar.high) + buffer;
          const risk = sl - entry;
          if (risk <= 0) continue;
          const tp1 = Math.min(boxLow, entry - risk * 1.1);
          const tp2 = Math.min(boxLow - boxRange * 0.85, tp1 - risk * 0.8);
          const cisd = detectCisd(candles, dIdx, 'SELL');
          return {
            key: 'AMD_PO3',
            layer: 'CONTEXT',
            title,
            shortLabel: 'AMD / PO3',
            status: 'CONFIRMED',
            direction: 'SELL',
            summary: `Accumulation (${formatSmcPrice(boxLow, entry)}–${formatSmcPrice(boxHigh, entry)}) → Judas sweep high (${formatSmcPrice(manipHigh, entry)}) → Bearish distribution close.`,
            ruleSteps,
            entryLow: entry,
            entryHigh: boxHigh,
            entryMid: entry,
            stopLoss: sl,
            tp1,
            tp2,
            rrTp1: computeRr(entry, sl, tp1),
            rrTp2: computeRr(entry, sl, tp2),
            cisdConfirmed: cisd.confirmed,
            cisdLevel: cisd.level,
            contextLabel: `Range ${formatSmcPrice(boxLow, entry)}–${formatSmcPrice(boxHigh, entry)}`,
            timestamp: normalizeCandleTimeMs(distBar.time),
          };
        }
      }
    }
  }

  return waitingModel(
    'AMD_PO3',
    'CONTEXT',
    title,
    'AMD / PO3',
    'Waiting for a completed Accumulation → Judas Swing → Distribution displacement.',
    ruleSteps,
    'Scanning PO3 cycles',
  );
}

/**
 * 4. Silver Bullet (ICT Fixed 1-Hour Session Window)
 */
export function detectSilverBulletModel(
  candles: Candle[],
  report: SmcAnalysisReport,
  avgRange: number,
  nowMs = Date.now(),
): { model: SmcEntryModelResult; session: SmcSilverBulletSession } {
  const session = getSilverBulletSession(nowMs);
  const title = 'Silver Bullet (1-Hr Window)';
  const ruleSteps = [
    'Wait for 1-hr killzone: London 03–04, NY AM 10–11, or NY PM 14–15 NY',
    'Confirm a liquidity sweep inside or entering the window',
    'Enter on the 3-candle Fair Value Gap (FVG) created after the sweep',
  ];

  if (candles.length < 6 || avgRange <= 0) {
    return {
      session,
      model: waitingModel(
        'SILVER_BULLET',
        'CONTEXT',
        title,
        'Silver Bullet',
        `Next window: ${session.nextWindowLabel}. Need ≥ 6 candles.`,
        ruleSteps,
        session.active ? `LIVE · ${session.windowName}` : session.nextWindowLabel,
      ),
    };
  }

  const buffer = avgRange * 0.14;
  const recentCutoff = Math.max(2, candles.length - 12);
  const activeFvgs = [...report.fvgs]
    .filter((f) => f.status !== 'FILLED' && f.index >= recentCutoff)
    .sort((a, b) => b.index - a.index);

  for (const fvg of activeFvgs) {
    const fvgBar = candles[fvg.index];
    if (!fvgBar) continue;
    const ny = getNyParts(normalizeCandleTimeMs(fvgBar.time));
    const matchedWin = NY_WINDOWS.find((w) => ny.hour === w.startHour);
    if (!matchedWin) continue;

    const expectedSweepSide = fvg.kind === 'BULLISH_FVG' ? 'SSL' : 'BSL';
    const alignedSweep = [...report.sweeps]
      .filter(
        (s) =>
          s.side === expectedSweepSide &&
          s.index <= fvg.index &&
          fvg.index - s.index <= 6,
      )
      .sort((a, b) => b.index - a.index)[0];

    if (!alignedSweep) continue;

    const entryLow = Math.min(fvg.low, fvg.high);
    const entryHigh = Math.max(fvg.low, fvg.high);
    const entryMid = fvg.mid;

    if (fvg.kind === 'BULLISH_FVG') {
      const sl = Math.min(alignedSweep.wickExtreme, entryLow) - buffer;
      const risk = entryMid - sl;
      if (risk <= 0) continue;
      const tp1 = entryMid + risk * 1.5;
      const tp2 = entryMid + risk * 2.5;
      const cisd = detectCisd(candles, fvg.index, 'BUY');
      return {
        session,
        model: {
          key: 'SILVER_BULLET',
          layer: 'CONTEXT',
          title,
          shortLabel: 'Silver Bullet',
          status: 'CONFIRMED',
          direction: 'BUY',
          summary: `${matchedWin.name} (${matchedWin.hoursLabel}): SSL sweep at ${formatSmcPrice(alignedSweep.level, entryMid)} followed by bullish FVG entry (${formatSmcPrice(entryLow, entryMid)}–${formatSmcPrice(entryHigh, entryMid)}).`,
          ruleSteps,
          entryLow,
          entryHigh,
          entryMid,
          stopLoss: sl,
          tp1,
          tp2,
          rrTp1: computeRr(entryMid, sl, tp1),
          rrTp2: computeRr(entryMid, sl, tp2),
          cisdConfirmed: cisd.confirmed,
          cisdLevel: cisd.level,
          contextLabel: matchedWin.hoursLabel,
          timestamp: normalizeCandleTimeMs(fvgBar.time),
        },
      };
    }

    const sl = Math.max(alignedSweep.wickExtreme, entryHigh) + buffer;
    const risk = sl - entryMid;
    if (risk <= 0) continue;
    const tp1 = entryMid - risk * 1.5;
    const tp2 = entryMid - risk * 2.5;
    const cisd = detectCisd(candles, fvg.index, 'SELL');
    return {
      session,
      model: {
        key: 'SILVER_BULLET',
        layer: 'CONTEXT',
        title,
        shortLabel: 'Silver Bullet',
        status: 'CONFIRMED',
        direction: 'SELL',
        summary: `${matchedWin.name} (${matchedWin.hoursLabel}): BSL sweep at ${formatSmcPrice(alignedSweep.level, entryMid)} followed by bearish FVG entry (${formatSmcPrice(entryLow, entryMid)}–${formatSmcPrice(entryHigh, entryMid)}).`,
        ruleSteps,
        entryLow,
        entryHigh,
        entryMid,
        stopLoss: sl,
        tp1,
        tp2,
        rrTp1: computeRr(entryMid, sl, tp1),
        rrTp2: computeRr(entryMid, sl, tp2),
        cisdConfirmed: cisd.confirmed,
        cisdLevel: cisd.level,
        contextLabel: matchedWin.hoursLabel,
        timestamp: normalizeCandleTimeMs(fvgBar.time),
      },
    };
  }

  return {
    session,
    model: waitingModel(
      'SILVER_BULLET',
      'CONTEXT',
      title,
      'Silver Bullet',
      session.active
        ? `${session.windowName} is LIVE (${session.windowHoursNy}) — waiting for Sweep + FVG alignment.`
        : `Outside 1-hr window (${session.nyClockLabel}). Next: ${session.nextWindowLabel}.`,
      ruleSteps,
      session.active ? `LIVE · ${session.windowName}` : session.nextWindowLabel,
    ),
  };
}

/**
 * 5. Standalone CISD (Change in State of Delivery) — Early Trigger before CHoCH/MSS
 */
export function detectStandaloneCisdModel(
  candles: Candle[],
  report: SmcAnalysisReport,
  avgRange: number,
): SmcEntryModelResult {
  const title = 'CISD (Change in State of Delivery)';
  const ruleSteps = [
    'Liquidity sweep grabs stops on one side (SSL or BSL)',
    'Price breaks & closes strictly past the open of the last opposing candle series',
    'Early reversal trigger before full CHoCH / MSS forms (tight SL)',
  ];

  if (candles.length < 6 || avgRange <= 0) {
    return waitingModel(
      'CISD',
      'TRIGGER',
      title,
      'CISD',
      'Waiting for a liquidity sweep followed by opposing delivery shift.',
      ruleSteps,
      'Need ≥ 6 bars',
    );
  }

  const buffer = avgRange * 0.14;
  const recentCutoff = Math.max(0, candles.length - 8);
  const recentSweeps = [...report.sweeps]
    .filter((s) => s.index >= recentCutoff)
    .sort((a, b) => b.index - a.index);

  for (const sweep of recentSweeps) {
    const dir: 'BUY' | 'SELL' = sweep.side === 'SSL' ? 'BUY' : 'SELL';
    const cisd = detectCisd(candles, sweep.index, dir);
    if (!cisd.confirmed || cisd.level === null || cisd.confirmIndex === null) continue;
    const confirmBar = candles[cisd.confirmIndex];
    if (!confirmBar) continue;
    const entry = confirmBar.close;

    if (dir === 'BUY') {
      const sl = sweep.wickExtreme - buffer;
      const risk = entry - sl;
      if (risk <= 0) continue;
      const tp1 = entry + risk * 1.5;
      const tp2 = Math.max(report.dealingRange.high, entry + risk * 2.5);
      return {
        key: 'CISD',
        layer: 'TRIGGER',
        title,
        shortLabel: 'CISD',
        status: 'CONFIRMED',
        direction: 'BUY',
        summary: `SSL sweep at ${formatSmcPrice(sweep.wickExtreme, entry)} followed by bullish body close above opposing candle open (${formatSmcPrice(cisd.level, entry)}). Early shift confirmed before CHoCH.`,
        ruleSteps,
        entryLow: cisd.level,
        entryHigh: entry,
        entryMid: entry,
        stopLoss: sl,
        tp1,
        tp2,
        rrTp1: computeRr(entry, sl, tp1),
        rrTp2: computeRr(entry, sl, tp2),
        cisdConfirmed: true,
        cisdLevel: cisd.level,
        contextLabel: `Delivery Shift @ ${formatSmcPrice(cisd.level, entry)}`,
        timestamp: normalizeCandleTimeMs(confirmBar.time),
      };
    }

    const sl = sweep.wickExtreme + buffer;
    const risk = sl - entry;
    if (risk <= 0) continue;
    const tp1 = entry - risk * 1.5;
    const tp2 = Math.min(report.dealingRange.low, entry - risk * 2.5);
    return {
      key: 'CISD',
      layer: 'TRIGGER',
      title,
      shortLabel: 'CISD',
      status: 'CONFIRMED',
      direction: 'SELL',
      summary: `BSL sweep at ${formatSmcPrice(sweep.wickExtreme, entry)} followed by bearish body close below opposing candle open (${formatSmcPrice(cisd.level, entry)}). Early shift confirmed before CHoCH.`,
      ruleSteps,
      entryLow: entry,
      entryHigh: cisd.level,
      entryMid: entry,
      stopLoss: sl,
      tp1,
      tp2,
      rrTp1: computeRr(entry, sl, tp1),
      rrTp2: computeRr(entry, sl, tp2),
      cisdConfirmed: true,
      cisdLevel: cisd.level,
      contextLabel: `Delivery Shift @ ${formatSmcPrice(cisd.level, entry)}`,
      timestamp: normalizeCandleTimeMs(confirmBar.time),
    };
  }

  return waitingModel(
    'CISD',
    'TRIGGER',
    title,
    'CISD',
    'No sweep + opposing-series open body break detected in recent bars.',
    ruleSteps,
    'Waiting for sweep → shift',
  );
}

/**
 * 6. CHoCH / MSS (Market Structure Shift with Displacement)
 */
export function detectChochMssModel(
  candles: Candle[],
  report: SmcAnalysisReport,
  avgRange: number,
): SmcEntryModelResult {
  const title = 'CHoCH / MSS (Structure Shift)';
  const ruleSteps = [
    'Price breaks prior counter-trend swing High (bullish) or Low (bearish)',
    'Break candle displays strong displacement (body ≥ 50% of range)',
    'Enter on pullback/retest of origin OB/FVG or shift level',
  ];

  if (candles.length < 10 || avgRange <= 0) {
    return waitingModel(
      'CHOCH_MSS',
      'TRIGGER',
      title,
      'CHoCH / MSS',
      'Waiting for a displacement break of counter-trend swing structure.',
      ruleSteps,
      'Need ≥ 10 bars',
    );
  }

  const buffer = avgRange * 0.16;
  const recentCutoff = Math.max(0, candles.length - 10);
  const recentChoch = [...report.structureBreaks]
    .filter((b) => b.type === 'CHOCH' && b.breakIndex >= recentCutoff)
    .sort((a, b) => b.breakIndex - a.breakIndex);

  for (const brk of recentChoch) {
    const breakBar = candles[brk.breakIndex];
    if (!breakBar) continue;
    const range = breakBar.high - breakBar.low;
    const body = Math.abs(breakBar.close - breakBar.open);
    const strongDisplacement = range >= avgRange * 0.85 && range > 0 && body / range >= 0.48;
    if (!strongDisplacement) continue;

    const dir: 'BUY' | 'SELL' = brk.direction === 'BULLISH' ? 'BUY' : 'SELL';
    const cisd = detectCisd(candles, brk.breakIndex, dir);

    // Prefer nearest open OB/FVG for pullback entry
    if (dir === 'BUY') {
      const fvg = [...report.fvgs]
        .filter((f) => f.kind === 'BULLISH_FVG' && f.status !== 'FILLED' && f.index >= brk.fromIndex)
        .sort((a, b) => b.index - a.index)[0];
      const entryLow = fvg ? fvg.low : brk.price - avgRange * 0.2;
      const entryHigh = fvg ? fvg.high : brk.price + avgRange * 0.1;
      const entryMid = fvg ? fvg.mid : brk.price;
      const sl = Math.min(breakBar.low, entryLow) - buffer;
      const risk = entryMid - sl;
      if (risk <= 0) continue;
      const tp1 = entryMid + risk * 1.5;
      const tp2 = Math.max(report.dealingRange.high, entryMid + risk * 2.5);
      return {
        key: 'CHOCH_MSS',
        layer: 'TRIGGER',
        title,
        shortLabel: 'CHoCH / MSS',
        status: 'CONFIRMED',
        direction: 'BUY',
        summary: `Bullish MSS displacement broke ${formatSmcPrice(brk.price, entryMid)} (${Math.round((body / range) * 100)}% body). Enter on ${fvg ? 'FVG retest' : 'shift retest'} targeting buy-side liquidity.`,
        ruleSteps,
        entryLow,
        entryHigh,
        entryMid,
        stopLoss: sl,
        tp1,
        tp2,
        rrTp1: computeRr(entryMid, sl, tp1),
        rrTp2: computeRr(entryMid, sl, tp2),
        cisdConfirmed: cisd.confirmed,
        cisdLevel: cisd.level,
        contextLabel: fvg ? 'MSS + Bullish FVG' : `MSS @ ${formatSmcPrice(brk.price, entryMid)}`,
        timestamp: normalizeCandleTimeMs(brk.time),
      };
    }

    const fvg = [...report.fvgs]
      .filter((f) => f.kind === 'BEARISH_FVG' && f.status !== 'FILLED' && f.index >= brk.fromIndex)
      .sort((a, b) => b.index - a.index)[0];
    const entryLow = fvg ? fvg.low : brk.price - avgRange * 0.1;
    const entryHigh = fvg ? fvg.high : brk.price + avgRange * 0.2;
    const entryMid = fvg ? fvg.mid : brk.price;
    const sl = Math.max(breakBar.high, entryHigh) + buffer;
    const risk = sl - entryMid;
    if (risk <= 0) continue;
    const tp1 = entryMid - risk * 1.5;
    const tp2 = Math.min(report.dealingRange.low, entryMid - risk * 2.5);
    return {
      key: 'CHOCH_MSS',
      layer: 'TRIGGER',
      title,
      shortLabel: 'CHoCH / MSS',
      status: 'CONFIRMED',
      direction: 'SELL',
      summary: `Bearish MSS displacement broke ${formatSmcPrice(brk.price, entryMid)} (${Math.round((body / range) * 100)}% body). Enter on ${fvg ? 'FVG retest' : 'shift retest'} targeting sell-side liquidity.`,
      ruleSteps,
      entryLow,
      entryHigh,
      entryMid,
      stopLoss: sl,
      tp1,
      tp2,
      rrTp1: computeRr(entryMid, sl, tp1),
      rrTp2: computeRr(entryMid, sl, tp2),
      cisdConfirmed: cisd.confirmed,
      cisdLevel: cisd.level,
      contextLabel: fvg ? 'MSS + Bearish FVG' : `MSS @ ${formatSmcPrice(brk.price, entryMid)}`,
      timestamp: normalizeCandleTimeMs(brk.time),
    };
  }

  return waitingModel(
    'CHOCH_MSS',
    'TRIGGER',
    title,
    'CHoCH / MSS',
    'No recent counter-trend structure shift with strong displacement body.',
    ruleSteps,
    'Monitoring swing breaks',
  );
}

/**
 * 7. BOS Continuation (Trend Pullback into OB / FVG / Discount-Premium)
 */
export function detectBosContinuationModel(
  candles: Candle[],
  report: SmcAnalysisReport,
  avgRange: number,
): SmcEntryModelResult {
  const title = 'BOS Continuation (Trend Pullback)';
  const ruleSteps = [
    'Confirm BOS in the prevailing institutional trend direction',
    'Wait for pullback into Discount (BUY) or Premium (SELL) OB/FVG',
    'Enter continuation targeting next external liquidity pool',
  ];

  if (candles.length < 10 || avgRange <= 0) {
    return waitingModel(
      'BOS_CONT',
      'TRIGGER',
      title,
      'BOS Cont.',
      'Waiting for trend Break of Structure + pullback into a POI.',
      ruleSteps,
      'Need ≥ 10 bars',
    );
  }

  const buffer = avgRange * 0.16;
  const recentCutoff = Math.max(0, candles.length - 16);
  const latestBos = [...report.structureBreaks]
    .filter((b) => b.type === 'BOS' && b.breakIndex >= recentCutoff)
    .sort((a, b) => b.breakIndex - a.breakIndex)[0];

  if (!latestBos) {
    return waitingModel(
      'BOS_CONT',
      'TRIGGER',
      title,
      'BOS Cont.',
      'No recent BOS continuation signal inside the active window.',
      ruleSteps,
      `Bias: ${report.bias}`,
    );
  }

  const cur = report.currentPrice;
  if (latestBos.direction === 'BULLISH' && report.dealingRange.zone !== 'PREMIUM') {
    const ob = report.orderBlocks.find((o) => o.kind === 'BULLISH_OB' && !o.mitigated);
    const fvg = report.fvgs.find((f) => f.kind === 'BULLISH_FVG' && f.status !== 'FILLED');
    const zone = fvg ?? ob;
    if (zone && cur >= zone.low - avgRange * 0.6 && cur <= zone.high + avgRange * 1.2) {
      const entryLow = zone.low;
      const entryHigh = zone.high;
      const entryMid = zone.mid;
      const sl = entryLow - buffer;
      const risk = entryMid - sl;
      if (risk > 0) {
        const tp1 = Math.max(latestBos.price, entryMid + risk * 1.4);
        const tp2 = Math.max(report.dealingRange.high + risk * 0.5, tp1 + risk * 1.0);
        const cisd = detectCisd(candles, latestBos.breakIndex, 'BUY');
        return {
          key: 'BOS_CONT',
          layer: 'TRIGGER',
          title,
          shortLabel: 'BOS Cont.',
          status: 'CONFIRMED',
          direction: 'BUY',
          summary: `Bullish BOS above ${formatSmcPrice(latestBos.price, cur)} with price pulling back into ${report.dealingRange.zone} ${fvg ? 'FVG' : 'OB'} (${formatSmcPrice(entryLow, cur)}–${formatSmcPrice(entryHigh, cur)}).`,
          ruleSteps,
          entryLow,
          entryHigh,
          entryMid,
          stopLoss: sl,
          tp1,
          tp2,
          rrTp1: computeRr(entryMid, sl, tp1),
          rrTp2: computeRr(entryMid, sl, tp2),
          cisdConfirmed: cisd.confirmed,
          cisdLevel: cisd.level,
          contextLabel: `${report.dealingRange.zone} · ${fvg ? 'FVG' : 'OB'} Pullback`,
          timestamp: normalizeCandleTimeMs(latestBos.time),
        };
      }
    }
  }

  if (latestBos.direction === 'BEARISH' && report.dealingRange.zone !== 'DISCOUNT') {
    const ob = report.orderBlocks.find((o) => o.kind === 'BEARISH_OB' && !o.mitigated);
    const fvg = report.fvgs.find((f) => f.kind === 'BEARISH_FVG' && f.status !== 'FILLED');
    const zone = fvg ?? ob;
    if (zone && cur <= zone.high + avgRange * 0.6 && cur >= zone.low - avgRange * 1.2) {
      const entryLow = zone.low;
      const entryHigh = zone.high;
      const entryMid = zone.mid;
      const sl = entryHigh + buffer;
      const risk = sl - entryMid;
      if (risk > 0) {
        const tp1 = Math.min(latestBos.price, entryMid - risk * 1.4);
        const tp2 = Math.min(report.dealingRange.low - risk * 0.5, tp1 - risk * 1.0);
        const cisd = detectCisd(candles, latestBos.breakIndex, 'SELL');
        return {
          key: 'BOS_CONT',
          layer: 'TRIGGER',
          title,
          shortLabel: 'BOS Cont.',
          status: 'CONFIRMED',
          direction: 'SELL',
          summary: `Bearish BOS below ${formatSmcPrice(latestBos.price, cur)} with price pulling back into ${report.dealingRange.zone} ${fvg ? 'FVG' : 'OB'} (${formatSmcPrice(entryLow, cur)}–${formatSmcPrice(entryHigh, cur)}).`,
          ruleSteps,
          entryLow,
          entryHigh,
          entryMid,
          stopLoss: sl,
          tp1,
          tp2,
          rrTp1: computeRr(entryMid, sl, tp1),
          rrTp2: computeRr(entryMid, sl, tp2),
          cisdConfirmed: cisd.confirmed,
          cisdLevel: cisd.level,
          contextLabel: `${report.dealingRange.zone} · ${fvg ? 'FVG' : 'OB'} Pullback`,
          timestamp: normalizeCandleTimeMs(latestBos.time),
        };
      }
    }
  }

  return waitingModel(
    'BOS_CONT',
    'TRIGGER',
    title,
    'BOS Cont.',
    `BOS detected (${latestBos.direction}) — waiting for pullback into aligned ${latestBos.direction === 'BULLISH' ? 'Discount' : 'Premium'} OB/FVG.`,
    ruleSteps,
    `Zone: ${report.dealingRange.zone}`,
  );
}

/**
 * 8. Unicorn Model (A+ Overlap of Breaker Block + Fair Value Gap)
 */
export function detectUnicornModel(
  candles: Candle[],
  report: SmcAnalysisReport,
  avgRange: number,
): SmcEntryModelResult {
  const title = 'Unicorn Model (Breaker + FVG)';
  const ruleSteps = [
    'Locate an active Breaker Block (swept OB that flipped direction)',
    'Confirm an open/partial same-direction FVG overlapping the Breaker',
    'Enter inside the exact overlap zone — highest-probability SMC setup',
  ];

  const activeBreakers = report.breakerBlocks.filter((b) => b.status !== 'INVALIDATED');
  const openFvgs = report.fvgs.filter((f) => f.status !== 'FILLED');
  const buffer = Math.max(avgRange * 0.15, report.currentPrice * 0.0002);

  for (const bb of activeBreakers) {
    const wantFvgKind = bb.kind === 'BULLISH_BREAKER' ? 'BULLISH_FVG' : 'BEARISH_FVG';
    for (const fvg of openFvgs) {
      if (fvg.kind !== wantFvgKind) continue;
      const overlapLow = Math.max(bb.low, fvg.low);
      const overlapHigh = Math.min(bb.high, fvg.high);
      if (overlapHigh <= overlapLow) continue;

      const entryMid = (overlapLow + overlapHigh) / 2;
      if (bb.kind === 'BULLISH_BREAKER') {
        const sl = Math.min(bb.low, fvg.low) - buffer;
        const risk = entryMid - sl;
        if (risk <= 0) continue;
        const tp1 = entryMid + risk * 1.8;
        const tp2 = Math.max(report.dealingRange.high, entryMid + risk * 3.0);
        const cisd = detectCisd(candles, bb.flipIndex, 'BUY');
        return {
          key: 'UNICORN',
          layer: 'COMBO',
          title,
          shortLabel: 'Unicorn',
          status: 'CONFIRMED',
          direction: 'BUY',
          summary: `A+ Bullish Unicorn: Breaker Block (${formatSmcPrice(bb.low, entryMid)}–${formatSmcPrice(bb.high, entryMid)}) overlaps Bullish FVG (${formatSmcPrice(overlapLow, entryMid)}–${formatSmcPrice(overlapHigh, entryMid)}).`,
          ruleSteps,
          entryLow: overlapLow,
          entryHigh: overlapHigh,
          entryMid,
          stopLoss: sl,
          tp1,
          tp2,
          rrTp1: computeRr(entryMid, sl, tp1),
          rrTp2: computeRr(entryMid, sl, tp2),
          cisdConfirmed: cisd.confirmed,
          cisdLevel: cisd.level,
          contextLabel: 'Breaker ∩ FVG (A+)',
          timestamp: normalizeCandleTimeMs(Math.max(bb.flipTime, fvg.time)),
        };
      }

      const sl = Math.max(bb.high, fvg.high) + buffer;
      const risk = sl - entryMid;
      if (risk <= 0) continue;
      const tp1 = entryMid - risk * 1.8;
      const tp2 = Math.min(report.dealingRange.low, entryMid - risk * 3.0);
      const cisd = detectCisd(candles, bb.flipIndex, 'SELL');
      return {
        key: 'UNICORN',
        layer: 'COMBO',
        title,
        shortLabel: 'Unicorn',
        status: 'CONFIRMED',
        direction: 'SELL',
        summary: `A+ Bearish Unicorn: Breaker Block (${formatSmcPrice(bb.low, entryMid)}–${formatSmcPrice(bb.high, entryMid)}) overlaps Bearish FVG (${formatSmcPrice(overlapLow, entryMid)}–${formatSmcPrice(overlapHigh, entryMid)}).`,
        ruleSteps,
        entryLow: overlapLow,
        entryHigh: overlapHigh,
        entryMid,
        stopLoss: sl,
        tp1,
        tp2,
        rrTp1: computeRr(entryMid, sl, tp1),
        rrTp2: computeRr(entryMid, sl, tp2),
        cisdConfirmed: cisd.confirmed,
        cisdLevel: cisd.level,
        contextLabel: 'Breaker ∩ FVG (A+)',
        timestamp: normalizeCandleTimeMs(Math.max(bb.flipTime, fvg.time)),
      };
    }
  }

  return waitingModel(
    'UNICORN',
    'COMBO',
    title,
    'Unicorn',
    activeBreakers.length === 0
      ? 'No active Breaker Block yet to pair with an open FVG.'
      : `Monitoring ${activeBreakers.length} Breaker Block(s) for FVG overlap.`,
    ruleSteps,
    `${activeBreakers.length} BB · ${openFvgs.length} FVG`,
  );
}

/**
 * 9. SMT Divergence (Real Correlated Asset Feed — DXY for XAU/USD, BTC↔ETH for Crypto)
 */
export function detectSmtDivergenceModel(
  report: SmcAnalysisReport,
  avgRange: number,
  correlation?: SmcCorrelationContext | null,
): SmcEntryModelResult {
  const title = 'SMT Divergence (Smart Money Crack)';
  const ruleSteps = [
    'Compare primary asset against live correlated benchmark (DXY / ETH)',
    'Spot inverse/positive correlation breakdown (one side fails to confirm)',
    'Confirms big-money accumulation / distribution behind the move',
  ];

  if (!correlation || !Number.isFinite(correlation.primaryChangePct) || !Number.isFinite(correlation.correlatedChangePct)) {
    return waitingModel(
      'SMT_DIV',
      'COMBO',
      title,
      'SMT Div.',
      'No live correlated pair attached for this symbol (active on XAU/USD vs DXY and BTC vs ETH).',
      ruleSteps,
      'No live pair feed',
    );
  }

  const p = correlation.primaryChangePct;
  const c = correlation.correlatedChangePct;
  const cur = report.currentPrice;
  const buffer = Math.max(avgRange * 0.25, cur * 0.0005);

  let divSide: 'BUY' | 'SELL' | null = null;
  let detail = '';

  if (correlation.relation === 'inverse') {
    // e.g., Gold vs DXY (normally opposite). If DXY rises strongly while Gold holds flat/green -> Bullish SMT!
    if (c >= 0.12 && p >= -0.05) {
      divSide = 'BUY';
      detail = `${correlation.pairLabel} is up +${c.toFixed(2)}% yet ${report.symbol} refused to dump (${p >= 0 ? '+' : ''}${p.toFixed(2)}%) — institutional accumulation absorption.`;
    } else if (c <= -0.12 && p <= 0.05) {
      divSide = 'SELL';
      detail = `${correlation.pairLabel} is down ${c.toFixed(2)}% yet ${report.symbol} refused to rally (${p >= 0 ? '+' : ''}${p.toFixed(2)}%) — institutional distribution weakness.`;
    }
  } else {
    // Positive correlation (e.g., BTC vs ETH)
    const spread = p - c;
    if (spread >= 0.8 && c <= 0.1) {
      divSide = 'BUY';
      detail = `${report.symbol} (${p >= 0 ? '+' : ''}${p.toFixed(2)}%) is outperforming ${correlation.pairLabel} (${c >= 0 ? '+' : ''}${c.toFixed(2)}%) by +${spread.toFixed(2)}% — relative SMT accumulation.`;
    } else if (spread <= -0.8 && c >= -0.1) {
      divSide = 'SELL';
      detail = `${report.symbol} (${p >= 0 ? '+' : ''}${p.toFixed(2)}%) is lagging ${correlation.pairLabel} (${c >= 0 ? '+' : ''}${c.toFixed(2)}%) by ${spread.toFixed(2)}% — relative SMT distribution.`;
    }
  }

  if (divSide === 'BUY') {
    const sl = Math.min(report.dealingRange.low, cur - buffer * 2);
    const risk = Math.max(cur - sl, buffer);
    const tp1 = cur + risk * 1.5;
    const tp2 = Math.max(report.dealingRange.high, cur + risk * 2.5);
    return {
      key: 'SMT_DIV',
      layer: 'COMBO',
      title,
      shortLabel: 'SMT Div.',
      status: 'CONFIRMED',
      direction: 'BUY',
      summary: detail,
      ruleSteps,
      entryLow: cur - risk * 0.15,
      entryHigh: cur,
      entryMid: cur,
      stopLoss: sl,
      tp1,
      tp2,
      rrTp1: computeRr(cur, sl, tp1),
      rrTp2: computeRr(cur, sl, tp2),
      cisdConfirmed: false,
      cisdLevel: null,
      contextLabel: `vs ${correlation.pairLabel} (${c >= 0 ? '+' : ''}${c.toFixed(2)}%)`,
      timestamp: Date.now(),
    };
  }

  if (divSide === 'SELL') {
    const sl = Math.max(report.dealingRange.high, cur + buffer * 2);
    const risk = Math.max(sl - cur, buffer);
    const tp1 = cur - risk * 1.5;
    const tp2 = Math.min(report.dealingRange.low, cur - risk * 2.5);
    return {
      key: 'SMT_DIV',
      layer: 'COMBO',
      title,
      shortLabel: 'SMT Div.',
      status: 'CONFIRMED',
      direction: 'SELL',
      summary: detail,
      ruleSteps,
      entryLow: cur,
      entryHigh: cur + risk * 0.15,
      entryMid: cur,
      stopLoss: sl,
      tp1,
      tp2,
      rrTp1: computeRr(cur, sl, tp1),
      rrTp2: computeRr(cur, sl, tp2),
      cisdConfirmed: false,
      cisdLevel: null,
      contextLabel: `vs ${correlation.pairLabel} (${c >= 0 ? '+' : ''}${c.toFixed(2)}%)`,
      timestamp: Date.now(),
    };
  }

  return waitingModel(
    'SMT_DIV',
    'COMBO',
    title,
    'SMT Div.',
    `${report.symbol} (${p >= 0 ? '+' : ''}${p.toFixed(2)}%) moving normally with ${correlation.pairLabel} (${c >= 0 ? '+' : ''}${c.toFixed(2)}%) — no correlation crack yet.`,
    ruleSteps,
    `vs ${correlation.pairLabel} aligned`,
  );
}

/**
 * 10. HTF → LTF Refinement (Full A+ Execution Stack)
 */
export function detectHtfLtfRefinementModel(
  report: SmcAnalysisReport,
  avgRange: number,
  contextModels: SmcEntryModelResult[],
  triggerModels: SmcEntryModelResult[],
): SmcEntryModelResult {
  const title = 'HTF → LTF Refinement (A+ Stack)';
  const ruleSteps = [
    'HTF Context: Price inside Discount/Premium POI or CRT/AMD range',
    'LTF Trigger: Sweep + CISD / CHoCH-MSS confirms shift',
    'Precision Entry: Enter at aligned FVG / BPR / IFVG with tight SL',
  ];

  const buffer = Math.max(avgRange * 0.12, report.currentPrice * 0.0002);

  for (const dir of ['BUY', 'SELL'] as const) {
    const htfZoneOk =
      dir === 'BUY'
        ? report.dealingRange.zone === 'DISCOUNT' ||
          contextModels.some((m) => m.status === 'CONFIRMED' && m.direction === 'BUY')
        : report.dealingRange.zone === 'PREMIUM' ||
          contextModels.some((m) => m.status === 'CONFIRMED' && m.direction === 'SELL');

    const triggerHit = triggerModels.find((m) => m.status === 'CONFIRMED' && m.direction === dir);
    const contextHit = contextModels.find((m) => m.status === 'CONFIRMED' && m.direction === dir);
    if (!htfZoneOk || !triggerHit) continue;

    const wantFvg = dir === 'BUY' ? 'BULLISH_FVG' : 'BEARISH_FVG';
    const wantBprBias: 'BULLISH' | 'BEARISH' = dir === 'BUY' ? 'BULLISH' : 'BEARISH';
    const bpr = report.bprs.find((b) => b.bias === wantBprBias && b.status !== 'INVALIDATED');
    const fvg = report.fvgs.find((f) => f.kind === wantFvg && f.status !== 'FILLED');
    const zone = bpr ?? fvg;
    if (!zone) continue;

    const entryLow = zone.low;
    const entryHigh = zone.high;
    const entryMid = zone.mid;

    if (dir === 'BUY') {
      const sl = entryLow - buffer;
      const risk = entryMid - sl;
      if (risk <= 0) continue;
      const tp1 = Math.max(report.dealingRange.equilibrium, entryMid + risk * 1.5);
      const tp2 = Math.max(report.dealingRange.high, tp1 + risk * 1.0);
      return {
        key: 'HTF_LTF_REFINE',
        layer: 'COMBO',
        title,
        shortLabel: 'HTF→LTF',
        status: 'CONFIRMED',
        direction: 'BUY',
        summary: `Full 3-step stack: ${contextHit ? contextHit.shortLabel : report.dealingRange.zone} → ${triggerHit.shortLabel} → ${bpr ? 'Bullish BPR' : 'Bullish FVG'} (${formatSmcPrice(entryLow, entryMid)}–${formatSmcPrice(entryHigh, entryMid)}).`,
        ruleSteps,
        entryLow,
        entryHigh,
        entryMid,
        stopLoss: sl,
        tp1,
        tp2,
        rrTp1: computeRr(entryMid, sl, tp1),
        rrTp2: computeRr(entryMid, sl, tp2),
        cisdConfirmed: triggerHit.cisdConfirmed,
        cisdLevel: triggerHit.cisdLevel,
        contextLabel: `${contextHit ? contextHit.shortLabel : 'DISCOUNT'} → ${triggerHit.shortLabel} → ${bpr ? 'BPR' : 'FVG'}`,
        timestamp: triggerHit.timestamp ?? Date.now(),
      };
    }

    const sl = entryHigh + buffer;
    const risk = sl - entryMid;
    if (risk <= 0) continue;
    const tp1 = Math.min(report.dealingRange.equilibrium, entryMid - risk * 1.5);
    const tp2 = Math.min(report.dealingRange.low, tp1 - risk * 1.0);
    return {
      key: 'HTF_LTF_REFINE',
      layer: 'COMBO',
      title,
      shortLabel: 'HTF→LTF',
      status: 'CONFIRMED',
      direction: 'SELL',
      summary: `Full 3-step stack: ${contextHit ? contextHit.shortLabel : report.dealingRange.zone} → ${triggerHit.shortLabel} → ${bpr ? 'Bearish BPR' : 'Bearish FVG'} (${formatSmcPrice(entryLow, entryMid)}–${formatSmcPrice(entryHigh, entryMid)}).`,
      ruleSteps,
      entryLow,
      entryHigh,
      entryMid,
      stopLoss: sl,
      tp1,
      tp2,
      rrTp1: computeRr(entryMid, sl, tp1),
      rrTp2: computeRr(entryMid, sl, tp2),
      cisdConfirmed: triggerHit.cisdConfirmed,
      cisdLevel: triggerHit.cisdLevel,
      contextLabel: `${contextHit ? contextHit.shortLabel : 'PREMIUM'} → ${triggerHit.shortLabel} → ${bpr ? 'BPR' : 'FVG'}`,
      timestamp: triggerHit.timestamp ?? Date.now(),
    };
  }

  return waitingModel(
    'HTF_LTF_REFINE',
    'COMBO',
    title,
    'HTF→LTF',
    'Waiting for HTF POI + Sweep/CISD/MSS + FVG/BPR to align in the same direction.',
    ruleSteps,
    'Need 3-step alignment',
  );
}

/**
 * Layer 3 — Full PD Array Inventory (OB, FVG, IFVG, BPR, Breaker, Mitigation, OTE 62–79%)
 */
export function buildPdArraySummary(report: SmcAnalysisReport): SmcPdArraySummaryItem[] {
  const px = report.currentPrice || 1;
  const distPct = (level: number) => round2(((level - px) / px) * 100);

  const openObs = report.orderBlocks.filter((o) => !o.mitigated);
  const nearestOb = [...openObs].sort((a, b) => Math.abs(a.mid - px) - Math.abs(b.mid - px))[0];

  const openFvgs = report.fvgs.filter((f) => f.status !== 'FILLED');
  const nearestFvg = [...openFvgs].sort((a, b) => Math.abs(a.mid - px) - Math.abs(b.mid - px))[0];

  const activeIfvgs = report.inverseFvgs.filter((f) => f.status !== 'INVALIDATED');
  const nearestIfvg = [...activeIfvgs].sort((a, b) => Math.abs(a.mid - px) - Math.abs(b.mid - px))[0];

  const activeBprs = report.bprs.filter((b) => b.status !== 'INVALIDATED');
  const nearestBpr = [...activeBprs].sort((a, b) => Math.abs(a.mid - px) - Math.abs(b.mid - px))[0];

  const activeBreakers = report.breakerBlocks.filter((b) => b.status !== 'INVALIDATED');
  const nearestBb = [...activeBreakers].sort((a, b) => Math.abs(a.mid - px) - Math.abs(b.mid - px))[0];

  const activeMitigs = report.mitigationBlocks.filter((m) => m.status !== 'INVALIDATED');
  const nearestMb = [...activeMitigs].sort((a, b) => Math.abs(a.mid - px) - Math.abs(b.mid - px))[0];

  const dr = report.dealingRange;
  const isBullBias = report.bias !== 'BEARISH';
  const oteLow = isBullBias ? dr.oteLongLow : dr.oteShortLow;
  const oteHigh = isBullBias ? dr.oteLongHigh : dr.oteShortHigh;
  const oteSweetSpot = isBullBias
    ? dr.high - (dr.high - dr.low) * 0.705
    : dr.low + (dr.high - dr.low) * 0.705;
  const inOte = px >= Math.min(oteLow, oteHigh) && px <= Math.max(oteLow, oteHigh);

  return [
    {
      key: 'OB',
      label: 'Order Block (OB)',
      activeCount: openObs.length,
      nearestDirection: nearestOb ? (nearestOb.kind === 'BULLISH_OB' ? 'BULLISH' : 'BEARISH') : 'NEUTRAL',
      nearestZoneLabel: nearestOb ? `${formatSmcPrice(nearestOb.low, px)}–${formatSmcPrice(nearestOb.high, px)}` : '—',
      distancePct: nearestOb ? distPct(nearestOb.mid) : null,
      description: 'Last opposing candle before strong displacement.',
    },
    {
      key: 'FVG',
      label: 'Fair Value Gap (FVG)',
      activeCount: openFvgs.length,
      nearestDirection: nearestFvg ? (nearestFvg.kind === 'BULLISH_FVG' ? 'BULLISH' : 'BEARISH') : 'NEUTRAL',
      nearestZoneLabel: nearestFvg ? `${formatSmcPrice(nearestFvg.low, px)}–${formatSmcPrice(nearestFvg.high, px)}` : '—',
      distancePct: nearestFvg ? distPct(nearestFvg.mid) : null,
      description: '3-candle imbalance zone (50% CE sweet spot).',
    },
    {
      key: 'IFVG',
      label: 'Inverse FVG (IFVG)',
      activeCount: activeIfvgs.length,
      nearestDirection: nearestIfvg ? (nearestIfvg.kind === 'BULLISH_IFVG' ? 'BULLISH' : 'BEARISH') : 'NEUTRAL',
      nearestZoneLabel: nearestIfvg ? `${formatSmcPrice(nearestIfvg.low, px)}–${formatSmcPrice(nearestIfvg.high, px)}` : '—',
      distancePct: nearestIfvg ? distPct(nearestIfvg.mid) : null,
      description: 'Failed FVG flipped into opposite support/resistance.',
    },
    {
      key: 'BPR',
      label: 'Balanced Price Range (BPR)',
      activeCount: activeBprs.length,
      nearestDirection: nearestBpr ? nearestBpr.bias : 'NEUTRAL',
      nearestZoneLabel: nearestBpr ? `${formatSmcPrice(nearestBpr.low, px)}–${formatSmcPrice(nearestBpr.high, px)}` : '—',
      distancePct: nearestBpr ? distPct(nearestBpr.mid) : null,
      description: 'Overlapping Bull + Bear FVG institutional magnet.',
    },
    {
      key: 'BREAKER',
      label: 'Breaker Block',
      activeCount: activeBreakers.length,
      nearestDirection: nearestBb ? (nearestBb.kind === 'BULLISH_BREAKER' ? 'BULLISH' : 'BEARISH') : 'NEUTRAL',
      nearestZoneLabel: nearestBb ? `${formatSmcPrice(nearestBb.low, px)}–${formatSmcPrice(nearestBb.high, px)}` : '—',
      distancePct: nearestBb ? distPct(nearestBb.mid) : null,
      description: 'OB that swept liquidity then failed & flipped.',
    },
    {
      key: 'MITIGATION',
      label: 'Mitigation Block',
      activeCount: activeMitigs.length,
      nearestDirection: nearestMb ? (nearestMb.kind === 'BULLISH_MITIGATION' ? 'BULLISH' : 'BEARISH') : 'NEUTRAL',
      nearestZoneLabel: nearestMb ? `${formatSmcPrice(nearestMb.low, px)}–${formatSmcPrice(nearestMb.high, px)}` : '—',
      distancePct: nearestMb ? distPct(nearestMb.mid) : null,
      description: 'Failed swing break (no sweep) → retest zone.',
    },
    {
      key: 'OTE',
      label: 'OTE (62%–79% · 70.5%)',
      activeCount: inOte ? 1 : 0,
      nearestDirection: isBullBias ? 'BULLISH' : 'BEARISH',
      nearestZoneLabel: `${formatSmcPrice(oteSweetSpot, px)} (${formatSmcPrice(Math.min(oteLow, oteHigh), px)}–${formatSmcPrice(Math.max(oteLow, oteHigh), px)})`,
      distancePct: distPct(oteSweetSpot),
      description: inOte ? 'Price sits inside institutional OTE pocket.' : 'Optimal Fib retracement (70.5% sweet spot).',
    },
  ];
}

function voteLayer(models: SmcEntryModelResult[]): 'BUY' | 'SELL' | 'WAIT' {
  const buy = models.filter((m) => m.status === 'CONFIRMED' && m.direction === 'BUY').length;
  const sell = models.filter((m) => m.status === 'CONFIRMED' && m.direction === 'SELL').length;
  if (buy > sell) return 'BUY';
  if (sell > buy) return 'SELL';
  return 'WAIT';
}

/**
 * Institutional SMC Brain: Synthesizes all 4 layers into an Accumulation & Stop-Hunt Verdict.
 */
export function buildSmcBrainVerdict(
  report: SmcAnalysisReport,
  models: SmcEntryModelResult[],
  pdArrays: SmcPdArraySummaryItem[],
  domBuyPct?: number | null,
): SmcBrainVerdict {
  const px = report.currentPrice || 1;
  const contextModels = models.filter((m) => m.layer === 'CONTEXT');
  const triggerModels = models.filter((m) => m.layer === 'TRIGGER');
  const comboModels = models.filter((m) => m.layer === 'COMBO');

  const buyVotes = models.filter((m) => m.status === 'CONFIRMED' && m.direction === 'BUY').length;
  const sellVotes = models.filter((m) => m.status === 'CONFIRMED' && m.direction === 'SELL').length;

  const contextDir = voteLayer(contextModels);
  const triggerDir = voteLayer(triggerModels);
  const comboDir = voteLayer(comboModels);

  // Layer 3 PD Array vote: Discount/Demand + bullish nearest POI vs Premium/Supply
  const bullPd = pdArrays.filter((p) => p.activeCount > 0 && p.nearestDirection === 'BULLISH').length;
  const bearPd = pdArrays.filter((p) => p.activeCount > 0 && p.nearestDirection === 'BEARISH').length;
  const pdDir: 'BUY' | 'SELL' | 'WAIT' =
    report.dealingRange.zone === 'DISCOUNT' && bullPd >= bearPd
      ? 'BUY'
      : report.dealingRange.zone === 'PREMIUM' && bearPd >= bullPd
        ? 'SELL'
        : 'WAIT';

  const domFavorsBuy = typeof domBuyPct === 'number' && domBuyPct >= 56;
  const domFavorsSell = typeof domBuyPct === 'number' && domBuyPct <= 44;

  // Liquidity stop-hunt targets (where retail stop-losses rest)
  const bslPool = [...report.liquidityPools]
    .filter((p) => p.side === 'BSL' && !p.swept && p.price > px)
    .sort((a, b) => a.price - b.price)[0];
  const sslPool = [...report.liquidityPools]
    .filter((p) => p.side === 'SSL' && !p.swept && p.price < px)
    .sort((a, b) => b.price - a.price)[0];

  const bslTarget: SmcLiquidityTarget | null = bslPool
    ? {
        label: bslPool.label,
        price: bslPool.price,
        distancePct: round2(((bslPool.price - px) / px) * 100),
        swept: false,
      }
    : report.dealingRange.high > px
      ? {
          label: 'Range High (BSL)',
          price: report.dealingRange.high,
          distancePct: round2(((report.dealingRange.high - px) / px) * 100),
          swept: false,
        }
      : null;

  const sslTarget: SmcLiquidityTarget | null = sslPool
    ? {
        label: sslPool.label,
        price: sslPool.price,
        distancePct: round2(((sslPool.price - px) / px) * 100),
        swept: false,
      }
    : report.dealingRange.low < px
      ? {
          label: 'Range Low (SSL)',
          price: report.dealingRange.low,
          distancePct: round2(((report.dealingRange.low - px) / px) * 100),
          swept: false,
        }
      : null;

  const direction: 'BUY' | 'SELL' | 'WAIT' =
    buyVotes >= 2 && buyVotes > sellVotes
      ? 'BUY'
      : sellVotes >= 2 && sellVotes > buyVotes
        ? 'SELL'
        : contextDir !== 'WAIT' && contextDir === triggerDir
          ? contextDir
          : 'WAIT';

  const alignedLayers =
    direction === 'WAIT'
      ? 0
      : [contextDir, triggerDir, pdDir, comboDir].filter((d) => d === direction).length;

  const rawScore =
    direction === 'WAIT'
      ? Math.min(45, Math.max(buyVotes, sellVotes) * 18 + (pdDir !== 'WAIT' ? 12 : 0))
      : Math.min(
          98,
          30 +
            alignedLayers * 14 +
            Math.max(buyVotes, sellVotes) * 5 +
            ((direction === 'BUY' && domFavorsBuy) || (direction === 'SELL' && domFavorsSell) ? 8 : 0),
        );

  let phase: SmcBrainPhase = 'NEUTRAL_COIL';
  let phaseLabel = 'Neutral Coil (Wait for Sweep)';
  let headline = 'Big money has not tipped its hand yet — let stops build.';
  let playbook =
    'Avoid middle-of-range chop. Wait for a liquidity sweep (SSL below or BSL above) followed by CISD / MSS before scaling in.';

  if (direction === 'BUY') {
    if (alignedLayers >= 3 || triggerDir === 'BUY') {
      phase = 'HUNTING_BSL';
      phaseLabel = 'Long Expansion → Hunting BSL Stops';
      headline = `Accumulation confirmed — targeting ${bslTarget ? `${bslTarget.label} (${formatSmcPrice(bslTarget.price, px)})` : 'buy-side stops above'}.`;
      playbook = `Enter on pullbacks to aligned Discount / FVG / Breaker zones, keep SL below the swept SSL wick, and scale out into resting buy-side stop-losses.`;
    } else {
      phase = 'ACCUMULATING_LONG';
      phaseLabel = 'Accumulating Longs in Discount';
      headline = `Institutions absorbing sell-side liquidity near ${formatSmcPrice(px, px)}.`;
      playbook = `Build patiently only on confirmed CISD/MSS trigger — do not front-run before stops are cleared.`;
    }
  } else if (direction === 'SELL') {
    if (alignedLayers >= 3 || triggerDir === 'SELL') {
      phase = 'HUNTING_SSL';
      phaseLabel = 'Short Expansion → Hunting SSL Stops';
      headline = `Distribution confirmed — targeting ${sslTarget ? `${sslTarget.label} (${formatSmcPrice(sslTarget.price, px)})` : 'sell-side stops below'}.`;
      playbook = `Sell pullbacks into Premium / FVG / Breaker zones, protect SL above the swept BSL wick, and trail down into resting sell-side stop-losses.`;
    } else {
      phase = 'ACCUMULATING_SHORT';
      phaseLabel = 'Distributing Shorts in Premium';
      headline = `Institutions absorbing buy-side liquidity near ${formatSmcPrice(px, px)}.`;
      playbook = `Wait for CISD / MSS confirmation before scaling short so you avoid getting stopped out by one more Judas spike.`;
    }
  } else if (buyVotes === 1 && sellVotes === 0) {
    phase = 'ACCUMULATING_LONG';
    phaseLabel = 'Early Long Watch (1 Model)';
    headline = `1 bullish clue detected — need a 2nd confirming layer before entry.`;
  } else if (sellVotes === 1 && buyVotes === 0) {
    phase = 'ACCUMULATING_SHORT';
    phaseLabel = 'Early Short Watch (1 Model)';
    headline = `1 bearish clue detected — need a 2nd confirming layer before entry.`;
  }

  return {
    phase,
    phaseLabel,
    direction,
    score: Math.round(rawScore),
    alignedLayers,
    totalLayers: 4,
    headline,
    playbook,
    bslTarget,
    sslTarget,
    buyVotes,
    sellVotes,
    layerStatus: {
      context: contextDir,
      trigger: triggerDir,
      pdArray: pdDir,
      combo: comboDir,
    },
  };
}

export function analyzeSmcEntryModels(
  candles: Candle[],
  report: SmcAnalysisReport,
  timeframe: string,
  nowMs = Date.now(),
  options?: {
    correlation?: SmcCorrelationContext | null;
    domBuyPct?: number | null;
  },
): SmcEntryModelsReport {
  const avgRange = detectAverageRange(candles);
  const crt = detectCrtModel(candles, timeframe, avgRange);
  const turtleSoup = detectTurtleSoupModel(candles, report, avgRange);
  const amd = detectAmdPo3Model(candles, avgRange);
  const sb = detectSilverBulletModel(candles, report, avgRange, nowMs);

  const cisd = detectStandaloneCisdModel(candles, report, avgRange);
  const chochMss = detectChochMssModel(candles, report, avgRange);
  const bosCont = detectBosContinuationModel(candles, report, avgRange);

  const unicorn = detectUnicornModel(candles, report, avgRange);
  const smtDiv = detectSmtDivergenceModel(report, avgRange, options?.correlation ?? null);
  const htfLtf = detectHtfLtfRefinementModel(
    report,
    avgRange,
    [crt, turtleSoup, amd, sb.model],
    [cisd, chochMss, bosCont],
  );

  const models: SmcEntryModelResult[] = [
    crt,
    turtleSoup,
    amd,
    sb.model,
    cisd,
    chochMss,
    bosCont,
    unicorn,
    smtDiv,
    htfLtf,
  ];
  const confirmedModels = models.filter((m) => m.status === 'CONFIRMED');
  const pdArrays = buildPdArraySummary(report);
  const brain = buildSmcBrainVerdict(report, models, pdArrays, options?.domBuyPct ?? null);

  return {
    models,
    confirmedModels,
    pdArrays,
    silverBulletSession: sb.session,
    brain,
  };
}
