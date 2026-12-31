import type {
  FootprintBar,
  OrderFlowBookMetrics,
  OrderFlowRegime,
} from './orderFlowAnalytics';

export type VcpDirection = 'BUY' | 'SELL' | 'WAIT';

export type VcpSourceKind = 'footprint' | 'candles_5m';

export type VcpStage =
  | 'BREAKOUT_TRIGGERED'
  | 'BREAKDOWN_TRIGGERED'
  | 'BREAKOUT_READY'
  | 'COILING'
  | 'NO_PATTERN'
  | 'INSUFFICIENT_DATA';

export interface VcpContraction {
  index: number;
  label: string; // T1, T2, T3...
  startLabel: string;
  endLabel: string;
  high: number;
  low: number;
  rangeAbs: number;
  rangePct: number;
  avgBarVolume: number;
  netDelta: number;
}

export interface VcpTradePlan {
  direction: VcpDirection;
  entry: number;
  stopLoss: number;
  exitTp1: number;
  exitTp2: number;
  riskPerUnit: number;
  rrTp1: number;
  rrTp2: number;
  pivotPrice: number;
  invalidationLabel: string;
  triggerCondition: string;
  isActivePrint: boolean; // True when setup has actionable Entry/SL/TP prices to print on Footprint
}

export interface VcpConfluenceCheck {
  label: string;
  status: 'ALIGNED' | 'NEUTRAL' | 'CONFLICT';
  detail: string;
}

export interface VcpOrderFlowAnalysis {
  stage: VcpStage;
  direction: VcpDirection;
  isConfirmed: boolean;
  sourceKind: VcpSourceKind;
  analyzedBarCount: number;
  score: number; // 0-100 readiness / quality score
  contractions: VcpContraction[];
  contractionCount: number;
  tightnessRatio: number | null; // latestRange / firstRange (lower = tighter coil)
  volumeDryUpPct: number | null; // positive = volume contracted in final leg
  pivotHigh: number;
  pivotLow: number;
  rangeMid: number;
  latestPrice: number;
  avgBarRange: number;
  headline: string;
  explanation: string;
  actionSummary: string;
  plan: VcpTradePlan;
  checks: VcpConfluenceCheck[];
}

export interface VcpCandleLike {
  time?: number | string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface VcpAnalysisInput {
  bars: FootprintBar[];
  contextCandles?: VcpCandleLike[];
  tickSize: number;
  pocPrice: number;
  vah: number;
  val: number;
  regime: OrderFlowRegime;
  netDelta: number;
  buyImbalanceTotal: number;
  sellImbalanceTotal: number;
  bookMetrics: OrderFlowBookMetrics | null;
}

function formatCandleClockLabel(time: number | string | undefined, idx: number): string {
  if (typeof time === 'number' && Number.isFinite(time)) {
    const ms = time > 1e12 ? time : time * 1000;
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  if (typeof time === 'string' && time.trim().length > 0) {
    const d = new Date(time);
    if (!Number.isNaN(d.getTime())) {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    return time.slice(-5);
  }
  return `B${idx + 1}`;
}

export function contextCandlesToVcpBars(candles: VcpCandleLike[]): FootprintBar[] {
  const valid = candles.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.high >= c.low,
  );
  const sliced = valid.slice(-36);
  let cvd = 0;
  return sliced.map((c, idx) => {
    const range = Math.max(0.0001, c.high - c.low);
    const vol = Math.max(1, Number.isFinite(c.volume) && (c.volume ?? 0) > 0 ? (c.volume as number) : range);
    // Estimate signed candle pressure from close location within candle range
    const closeLoc = ((c.close - c.low) / range) * 2 - 1; // -1..+1
    const delta = vol * closeLoc * 0.45;
    cvd += delta;
    const buyVol = Math.max(0, (vol + delta) / 2);
    const sellVol = Math.max(0, (vol - delta) / 2);
    const ts =
      typeof c.time === 'number' && Number.isFinite(c.time)
        ? c.time > 1e12
          ? Math.floor(c.time / 1000)
          : c.time
        : idx;
    return {
      bucketTs: ts,
      label: formatCandleClockLabel(c.time, idx),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: vol,
      buyVolume: buyVol,
      sellVolume: sellVol,
      delta,
      cvd,
      tradeCount: 0,
      pocPrice: (c.high + c.low + c.close) / 3,
      pocVolume: 0,
      maxCellVolume: 0,
      buyImbalances: delta > 0 ? 1 : 0,
      sellImbalances: delta < 0 ? 1 : 0,
      levels: [],
    };
  });
}

export function aggregateCandlesByFactor(
  candles: VcpCandleLike[],
  factor: number,
): VcpCandleLike[] {
  const valid = candles.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.high >= c.low,
  );
  const step = Math.max(1, Math.floor(factor));
  if (step <= 1 || valid.length === 0) return valid;

  const aggregated: VcpCandleLike[] = [];
  for (let i = 0; i < valid.length; i += step) {
    const chunk = valid.slice(i, i + step);
    if (chunk.length === 0) continue;
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;
    let hasVolume = false;
    for (const c of chunk) {
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      if (typeof c.volume === 'number' && Number.isFinite(c.volume)) {
        volume += c.volume;
        hasVolume = true;
      }
    }
    aggregated.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high,
      low,
      close: chunk[chunk.length - 1].close,
      volume: hasVolume ? volume : undefined,
    });
  }
  return aggregated;
}

function roundToTick(price: number, tickSize: number): number {
  const step = Math.max(0.01, tickSize);
  const rounded = Math.round(price / step) * step;
  const decimals =
    Math.abs(step - Math.round(step)) < 1e-6
      ? 0
      : Math.abs(step * 10 - Math.round(step * 10)) < 1e-6
        ? 1
        : 2;
  const factor = 10 ** Math.max(2, decimals + 1);
  return Math.round(rounded * factor) / factor;
}

function segmentBarsIntoContractions(bars: FootprintBar[]): VcpContraction[] {
  const n = bars.length;
  if (n < 6) return [];

  // Choose 3 contractions when 6-14 bars exist, or 4 when >=16 bars exist
  const segCount = n >= 16 ? 4 : 3;
  const baseSize = Math.floor(n / segCount);
  const remainder = n % segCount;

  const contractions: VcpContraction[] = [];
  let cursor = 0;
  for (let i = 0; i < segCount; i++) {
    // Give extra bars to earlier segments so the final coil (T-last) stays sharp and tight
    const extra = i < remainder ? 1 : 0;
    const end = Math.min(n, cursor + baseSize + extra);
    const slice = bars.slice(cursor, end);
    cursor = end;
    if (slice.length === 0) continue;

    let high = -Infinity;
    let low = Infinity;
    let volSum = 0;
    let deltaSum = 0;
    for (const b of slice) {
      if (b.high > high) high = b.high;
      if (b.low < low) low = b.low;
      volSum += b.volume;
      deltaSum += b.delta;
    }

    const rangeAbs = Math.max(0, high - low);
    const rangePct = high > 0 ? (rangeAbs / high) * 100 : 0;
    contractions.push({
      index: i + 1,
      label: `T${i + 1}`,
      startLabel: slice[0].label,
      endLabel: slice[slice.length - 1].label,
      high,
      low,
      rangeAbs,
      rangePct,
      avgBarVolume: volSum / slice.length,
      netDelta: deltaSum,
    });
  }

  return contractions;
}

function fmtSimplePrice(price: number, tickSize: number): string {
  if (!Number.isFinite(price)) return '—';
  const d =
    Math.abs(tickSize - Math.round(tickSize)) < 1e-6 && price >= 10000
      ? 0
      : Math.abs(tickSize * 10 - Math.round(tickSize * 10)) < 1e-6
        ? 1
        : 2;
  return price.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

export function analyzeVcpOrderFlow(input: VcpAnalysisInput): VcpOrderFlowAnalysis {
  const {
    bars: liveBars,
    contextCandles,
    tickSize,
    pocPrice,
    vah,
    val,
    regime,
    netDelta,
    buyImbalanceTotal,
    sellImbalanceTotal,
    bookMetrics,
  } = input;

  // Prefer live footprint bars once >=6 bars have accumulated; otherwise bootstrap VCP from real live 5m candles
  const candleBars = contextCandles && contextCandles.length >= 6 ? contextCandlesToVcpBars(contextCandles) : [];
  const useLiveFootprint = liveBars && liveBars.length >= 6;
  const sourceKind: VcpSourceKind = useLiveFootprint ? 'footprint' : candleBars.length >= 6 ? 'candles_5m' : 'footprint';
  const bars = useLiveFootprint ? liveBars : candleBars.length >= 6 ? candleBars : liveBars;

  if (!bars || bars.length < 6) {
    const lastPx = bars && bars.length > 0 ? bars[bars.length - 1].close : pocPrice || 0;
    return {
      stage: 'INSUFFICIENT_DATA',
      direction: 'WAIT',
      isConfirmed: false,
      sourceKind,
      analyzedBarCount: bars?.length ?? 0,
      score: 0,
      contractions: [],
      contractionCount: 0,
      tightnessRatio: null,
      volumeDryUpPct: null,
      pivotHigh: lastPx,
      pivotLow: lastPx,
      rangeMid: lastPx,
      latestPrice: lastPx,
      avgBarRange: 0,
      headline: 'Collecting bars for VCP contraction scan',
      explanation: `Need at least 6 bars to measure T1 → T2 → T3 volatility contractions (currently ${bars?.length ?? 0}). Loading live 5m candle history for immediate VCP structure.`,
      actionSummary: 'Wait until T1–T3 contractions form before printing an Entry/SL/Exit trigger.',
      plan: {
        direction: 'WAIT',
        entry: lastPx,
        stopLoss: lastPx,
        exitTp1: lastPx,
        exitTp2: lastPx,
        riskPerUnit: 0,
        rrTp1: 0,
        rrTp2: 0,
        pivotPrice: lastPx,
        invalidationLabel: 'Insufficient bar history',
        triggerCondition: 'Minimum 6 footprint bars required',
        isActivePrint: false,
      },
      checks: [
        {
          label: 'Bar History',
          status: 'NEUTRAL',
          detail: `${bars?.length ?? 0} / 6 bars collected`,
        },
      ],
    };
  }

  const contractions = segmentBarsIntoContractions(bars);
  const first = contractions[0];
  const prev = contractions[contractions.length - 2];
  const last = contractions[contractions.length - 1];
  const latestBar = bars[bars.length - 1];
  const latestPrice = latestBar.close;

  // Compute average single-bar range as volatility buffer
  const avgBarRange =
    bars.reduce((s, b) => s + Math.max(0, b.high - b.low), 0) / bars.length;
  const pad = Math.max(tickSize, roundToTick(avgBarRange * 0.35, tickSize));

  // Count strict/near progressive contractions in range
  let stepDowns = 0;
  for (let i = 1; i < contractions.length; i++) {
    if (contractions[i].rangeAbs <= contractions[i - 1].rangeAbs * 1.03) {
      stepDowns++;
    }
  }

  const tightnessRatio =
    first.rangeAbs > 0 ? Math.round((last.rangeAbs / first.rangeAbs) * 100) / 100 : 1;

  // Volume dry-up: compare final contraction avg volume against T1 (or prior peak)
  const peakEarlyVol = Math.max(
    ...contractions.slice(0, -1).map((c) => c.avgBarVolume),
    0.0001,
  );
  const volumeDryUpPct = Math.round(
    ((peakEarlyVol - last.avgBarVolume) / peakEarlyVol) * 100,
  );

  // Structural pivot shelves (excluding very last bar so live breakouts trigger cleanly)
  const coilBars = bars.slice(Math.max(0, bars.length - Math.max(4, Math.floor(bars.length / 2))), bars.length - 1);
  const refBars = coilBars.length >= 2 ? coilBars : bars.slice(0, -1);
  const pivotHigh = Math.max(...refBars.map((b) => b.high));
  const pivotLow = Math.min(...refBars.map((b) => b.low));
  const rangeMid = (pivotHigh + pivotLow) / 2;
  const coilRange = Math.max(tickSize * 2, pivotHigh - pivotLow);

  // Determine structural bias (higher lows vs lower highs across contractions)
  const hasHigherLows = last.low >= first.low - avgBarRange * 0.15;
  const hasLowerHighs = last.high <= first.high + avgBarRange * 0.15;
  const pricePosInCoil =
    coilRange > 0 ? (latestPrice - pivotLow) / coilRange : 0.5;

  // Recent order flow momentum across final contraction vs overall session
  const lastLegDelta = last.netDelta;
  const recentDeltaBullish =
    lastLegDelta > 0 || regime === 'AGGRESSIVE_BUYING' || regime === 'BULLISH_ABSORPTION';
  const recentDeltaBearish =
    lastLegDelta < 0 || regime === 'AGGRESSIVE_SELLING' || regime === 'BEARISH_ABSORPTION';

  const brokenAbovePivot = latestPrice > pivotHigh + tickSize * 0.25;
  const brokenBelowPivot = latestPrice < pivotLow - tickSize * 0.25;

  // Pattern qualification flags
  const isTightening = tightnessRatio <= 0.85 || stepDowns >= contractions.length - 2;
  const isStrongCoil = tightnessRatio <= 0.72 && stepDowns >= Math.max(1, contractions.length - 2);
  const hasVolDryUp = volumeDryUpPct >= 10;

  // Decide direction (BUY vs SELL) using breakout first, then structure + order flow
  let direction: VcpDirection = 'BUY';
  if (brokenAbovePivot) {
    direction = 'BUY';
  } else if (brokenBelowPivot) {
    direction = 'SELL';
  } else {
    let bullVotes = 0;
    let bearVotes = 0;
    if (pricePosInCoil >= 0.52) bullVotes += 1.5;
    else bearVotes += 1.5;

    if (hasHigherLows && !hasLowerHighs) bullVotes += 1.5;
    else if (hasLowerHighs && !hasHigherLows) bearVotes += 1.5;
    else if (last.low > prev.low) bullVotes += 0.75;
    else if (last.high < prev.high) bearVotes += 0.75;

    if (recentDeltaBullish) bullVotes += 1.25;
    if (recentDeltaBearish) bearVotes += 1.25;
    if (buyImbalanceTotal > sellImbalanceTotal) bullVotes += 0.75;
    else if (sellImbalanceTotal > buyImbalanceTotal) bearVotes += 0.75;
    if (latestPrice >= pocPrice && pocPrice > 0) bullVotes += 0.5;
    else if (pocPrice > 0) bearVotes += 0.5;

    direction = bullVotes >= bearVotes ? 'BUY' : 'SELL';
  }

  // Confluence checks against Order Flow
  const deltaAligned =
    (direction === 'BUY' && (netDelta > 0 || regime === 'BULLISH_ABSORPTION')) ||
    (direction === 'SELL' && (netDelta < 0 || regime === 'BEARISH_ABSORPTION'));
  const imbAligned =
    (direction === 'BUY' && buyImbalanceTotal > sellImbalanceTotal) ||
    (direction === 'SELL' && sellImbalanceTotal > buyImbalanceTotal);
  const flowConfirmsBreak = deltaAligned || imbAligned;

  // Classify VCP stage — only mark BREAKOUT/BREAKDOWN TRIGGERED when Order Flow confirms the break
  let stage: VcpStage = 'NO_PATTERN';
  if (brokenAbovePivot && (isTightening || lastLegDelta > 0) && flowConfirmsBreak) {
    stage = 'BREAKOUT_TRIGGERED';
  } else if (brokenBelowPivot && (isTightening || lastLegDelta < 0) && flowConfirmsBreak) {
    stage = 'BREAKDOWN_TRIGGERED';
  } else if (isStrongCoil && (hasVolDryUp || tightnessRatio <= 0.6)) {
    stage = 'BREAKOUT_READY';
  } else if (isTightening) {
    stage = 'COILING';
  } else {
    stage = 'NO_PATTERN';
  }

  const isConfirmed =
    stage === 'BREAKOUT_TRIGGERED' || stage === 'BREAKDOWN_TRIGGERED';

  const domAligned = bookMetrics
    ? direction === 'BUY'
      ? bookMetrics.buyPressurePct >= 52
      : bookMetrics.buyPressurePct <= 48
    : null;

  const checks: VcpConfluenceCheck[] = [
    {
      label: 'Volatility Contraction',
      status: isStrongCoil ? 'ALIGNED' : isTightening ? 'NEUTRAL' : 'CONFLICT',
      detail: `${first.label}→${last.label} ratio ${Math.round(tightnessRatio * 100)}% (${stepDowns}/${contractions.length - 1} narrowing)`,
    },
    {
      label: 'Volume Dry-Up',
      status: hasVolDryUp ? 'ALIGNED' : volumeDryUpPct >= 0 ? 'NEUTRAL' : 'CONFLICT',
      detail:
        volumeDryUpPct >= 0
          ? `Final leg vol -${volumeDryUpPct}% vs peak leg`
          : `Expanding vol (+${Math.abs(volumeDryUpPct)}%) on latest leg`,
    },
    {
      label: 'Delta / Absorption',
      status: deltaAligned ? 'ALIGNED' : netDelta === 0 ? 'NEUTRAL' : 'CONFLICT',
      detail:
        regime === 'BULLISH_ABSORPTION'
          ? 'Passive bid absorption active'
          : regime === 'BEARISH_ABSORPTION'
            ? 'Passive ask absorption active'
            : netDelta >= 0
              ? 'Net positive delta flow'
              : 'Net negative delta flow',
    },
    {
      label: 'Footprint Imbalances',
      status: imbAligned
        ? 'ALIGNED'
        : buyImbalanceTotal === sellImbalanceTotal
          ? 'NEUTRAL'
          : 'CONFLICT',
      detail: `Buy ${buyImbalanceTotal} vs Sell ${sellImbalanceTotal} stacked`,
    },
  ];

  if (domAligned !== null && bookMetrics) {
    checks.push({
      label: 'DOM / LP Pressure',
      status: domAligned
        ? 'ALIGNED'
        : Math.abs(bookMetrics.buyPressurePct - 50) <= 4
          ? 'NEUTRAL'
          : 'CONFLICT',
      detail: `${bookMetrics.buyPressurePct.toFixed(1)}% Bid / ${(100 - bookMetrics.buyPressurePct).toFixed(1)}% Ask`,
    });
  }

  // Score (0-100)
  let score = 20;
  if (isStrongCoil) score += 28;
  else if (isTightening) score += 16;
  if (hasVolDryUp) score += 16;
  else if (volumeDryUpPct >= 0) score += 7;
  if (stage === 'BREAKOUT_TRIGGERED' || stage === 'BREAKDOWN_TRIGGERED') score += 14;
  else if (stage === 'BREAKOUT_READY') score += 10;
  if (deltaAligned) score += 10;
  if (imbAligned) score += 7;
  if (domAligned) score += 5;
  score = Math.max(0, Math.min(100, Math.round(score)));

  // Build strict Entry / SL / TP1 / TP2 levels grounded in VCP pivot + contraction bounds
  const minRisk = Math.max(tickSize * 2, roundToTick(avgBarRange * 0.65, tickSize));
  let entry: number;
  let stopLoss: number;
  let exitTp1: number;
  let exitTp2: number;
  let riskPerUnit: number;
  let pivotPrice: number;
  let triggerCondition: string;
  let invalidationLabel: string;

  if (direction === 'BUY') {
    pivotPrice = roundToTick(pivotHigh, tickSize);
    const rawEntry =
      stage === 'BREAKOUT_TRIGGERED'
        ? latestPrice
        : Math.max(pivotHigh + tickSize * 0.5, latestPrice + tickSize * 0.25);
    entry = roundToTick(rawEntry, tickSize);

    // Put SL beneath final contraction low (or VAL if tighter & valid) minus volatility pad
    const coilStopCandidate = Math.min(last.low, latestBar.low) - pad;
    const structuralStop =
      val > 0 && val < entry && entry - val <= coilRange * 1.4
        ? Math.min(coilStopCandidate, val - tickSize * 0.5)
        : coilStopCandidate;

    const maxAllowedRisk = Math.max(minRisk * 2.5, coilRange * 1.25);
    const rawRisk = Math.max(minRisk, Math.min(maxAllowedRisk, entry - structuralStop));
    stopLoss = roundToTick(entry - rawRisk, tickSize);
    riskPerUnit = Math.max(tickSize, entry - stopLoss);

    // TP1 targets VCP measured move or >= 1.6R; TP2 extends >= 2.6R
    const measuredMove = Math.max(first.rangeAbs, coilRange);
    const tp1Raw = Math.max(entry + riskPerUnit * 1.6, entry + measuredMove * 0.75, vah > entry + riskPerUnit ? vah : 0);
    const tp2Raw = Math.max(tp1Raw + riskPerUnit * 0.9, entry + riskPerUnit * 2.6, entry + measuredMove * 1.25);
    exitTp1 = roundToTick(tp1Raw, tickSize);
    exitTp2 = roundToTick(tp2Raw, tickSize);

    // Enforce strict ordering: SL < Entry < TP1 < TP2
    if (exitTp1 <= entry) exitTp1 = roundToTick(entry + riskPerUnit * 1.5, tickSize);
    if (exitTp2 <= exitTp1) exitTp2 = roundToTick(exitTp1 + riskPerUnit, tickSize);

    triggerCondition =
      stage === 'BREAKOUT_TRIGGERED'
        ? `Live breakout holding above ${fmtSimplePrice(pivotPrice, tickSize)} pivot`
        : `Break & close above ${fmtSimplePrice(pivotPrice, tickSize)} with positive Δ`;
    invalidationLabel = `Close below ${fmtSimplePrice(stopLoss, tickSize)} (breaks ${last.label} low)`;
  } else {
    pivotPrice = roundToTick(pivotLow, tickSize);
    const rawEntry =
      stage === 'BREAKDOWN_TRIGGERED'
        ? latestPrice
        : Math.min(pivotLow - tickSize * 0.5, latestPrice - tickSize * 0.25);
    entry = roundToTick(rawEntry, tickSize);

    const coilStopCandidate = Math.max(last.high, latestBar.high) + pad;
    const structuralStop =
      vah > 0 && vah > entry && vah - entry <= coilRange * 1.4
        ? Math.max(coilStopCandidate, vah + tickSize * 0.5)
        : coilStopCandidate;

    const maxAllowedRisk = Math.max(minRisk * 2.5, coilRange * 1.25);
    const rawRisk = Math.max(minRisk, Math.min(maxAllowedRisk, structuralStop - entry));
    stopLoss = roundToTick(entry + rawRisk, tickSize);
    riskPerUnit = Math.max(tickSize, stopLoss - entry);

    const measuredMove = Math.max(first.rangeAbs, coilRange);
    const valTarget = val > 0 && val < entry - riskPerUnit ? val : entry;
    const tp1Raw = Math.min(entry - riskPerUnit * 1.6, entry - measuredMove * 0.75, valTarget < entry ? valTarget : entry - riskPerUnit * 1.6);
    const tp2Raw = Math.min(tp1Raw - riskPerUnit * 0.9, entry - riskPerUnit * 2.6, entry - measuredMove * 1.25);
    exitTp1 = roundToTick(tp1Raw, tickSize);
    exitTp2 = roundToTick(tp2Raw, tickSize);

    // Enforce strict ordering: SL > Entry > TP1 > TP2
    if (exitTp1 >= entry) exitTp1 = roundToTick(entry - riskPerUnit * 1.5, tickSize);
    if (exitTp2 >= exitTp1) exitTp2 = roundToTick(exitTp1 - riskPerUnit, tickSize);

    triggerCondition =
      stage === 'BREAKDOWN_TRIGGERED'
        ? `Live breakdown holding below ${fmtSimplePrice(pivotPrice, tickSize)} pivot`
        : `Break & close below ${fmtSimplePrice(pivotPrice, tickSize)} with negative Δ`;
    invalidationLabel = `Close above ${fmtSimplePrice(stopLoss, tickSize)} (reclaims ${last.label} high)`;
  }

  const rrTp1 = riskPerUnit > 0 ? Math.round((Math.abs(exitTp1 - entry) / riskPerUnit) * 10) / 10 : 0;
  const rrTp2 = riskPerUnit > 0 ? Math.round((Math.abs(exitTp2 - entry) / riskPerUnit) * 10) / 10 : 0;

  let headline = '';
  let explanation = '';
  let actionSummary = '';
  const chainText = contractions.map((c) => `${c.label} ${c.rangePct.toFixed(2)}%`).join(' → ');

  if (stage === 'BREAKOUT_TRIGGERED') {
    headline = `Confirmed Bullish VCP Breakout (above ${fmtSimplePrice(pivotPrice, tickSize)})`;
    explanation = `Price expanded out of a tightening ${contractions.length}-leg coil (${chainText}) with ${volumeDryUpPct >= 0 ? `prior volume contraction (-${volumeDryUpPct}%)` : 'active order-flow surge'} and Order Flow confirmation (${buyImbalanceTotal} buy vs ${sellImbalanceTotal} sell imbalances).`;
    actionSummary = `CONFIRMED BUY setup: Entry ${fmtSimplePrice(entry, tickSize)} · SL ${fmtSimplePrice(stopLoss, tickSize)} · Exit TP1 ${fmtSimplePrice(exitTp1, tickSize)} / TP2 ${fmtSimplePrice(exitTp2, tickSize)}.`;
  } else if (stage === 'BREAKDOWN_TRIGGERED') {
    headline = `Confirmed Bearish VCP Breakdown (below ${fmtSimplePrice(pivotPrice, tickSize)})`;
    explanation = `Price broke below the ${contractions.length}-leg coil floor (${chainText}) with Order Flow confirmation (${sellImbalanceTotal} sell vs ${buyImbalanceTotal} buy imbalances).`;
    actionSummary = `CONFIRMED SELL setup: Entry ${fmtSimplePrice(entry, tickSize)} · SL ${fmtSimplePrice(stopLoss, tickSize)} · Exit TP1 ${fmtSimplePrice(exitTp1, tickSize)} / TP2 ${fmtSimplePrice(exitTp2, tickSize)}.`;
  } else if (stage === 'BREAKOUT_READY') {
    headline = `VCP Tight Coil Ready — Waiting for Confirmed Break`;
    explanation = `Volatility contracted sharply (${chainText}, tightness ${Math.round(tightnessRatio * 100)}%)${volumeDryUpPct >= 0 ? ` alongside -${volumeDryUpPct}% volume dry-up` : ''}. No trade setup is shown until price breaks with confirming Order Flow.`;
    actionSummary = `Wait for confirmed breakout/breakdown with delta & imbalance alignment.`;
  } else if (stage === 'COILING') {
    headline = `VCP Forming (${contractions.length} Legs · Waiting for Confirmation)`;
    explanation = `Range is narrowing gradually (${chainText}). Setup remains hidden until a decisive breakout or breakdown confirms with Order Flow.`;
    actionSummary = `Wait for tighter final contraction and confirmed break.`;
  } else {
    headline = `Wide / Choppy Range — No Confirmed VCP Setup`;
    explanation = `Recent legs (${chainText}) have not compressed enough to confirm a VCP setup (tightness ${Math.round(tightnessRatio * 100)}%).`;
    actionSummary = `Stay patient — Entry, SL, and Exit will appear only after a confirmed VCP setup.`;
  }

  return {
    stage,
    direction,
    isConfirmed,
    sourceKind,
    analyzedBarCount: bars.length,
    score,
    contractions,
    contractionCount: contractions.length,
    tightnessRatio,
    volumeDryUpPct,
    pivotHigh,
    pivotLow,
    rangeMid,
    latestPrice,
    avgBarRange,
    headline,
    explanation,
    actionSummary,
    plan: {
      direction,
      entry,
      stopLoss,
      exitTp1,
      exitTp2,
      riskPerUnit,
      rrTp1,
      rrTp2,
      pivotPrice,
      invalidationLabel,
      triggerCondition,
      isActivePrint: isConfirmed,
    },
    checks,
  };
}
