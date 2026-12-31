import type { OrderFlowReport } from './orderFlowAnalytics';

export type FootprintBubbleFilter = 'all' | 'big' | 'imbalance';

export interface FootprintBubblePoint {
  id: string;
  barIndex: number;
  bucketTs: number;
  label: string;
  price: number;
  bidVol: number;
  askVol: number;
  totalVol: number;
  delta: number;
  tradeCount: number;
  isPoc: boolean;
  imbalance: 'BUY' | 'SELL' | 'NONE';
  imbalanceRatio: number;
  side: 'BUY' | 'SELL' | 'NEUTRAL';
  radius: number;
  strength: number; // 0..1 directional delta dominance
  isBig: boolean;
}

export interface FootprintBubbleLayout {
  bubbles: FootprintBubblePoint[];
  totalLiveClusters: number;
  priceMin: number;
  priceMax: number;
  maxBubbleVol: number;
  bigCount: number;
  imbalanceCount: number;
  buyBubbleCount: number;
  sellBubbleCount: number;
}

export interface ComputeFootprintBubblesOptions {
  minRadius?: number;
  maxRadius?: number;
  filter?: FootprintBubbleFilter;
  bigRatio?: number;
}

export function computeFootprintBubbles(
  report: OrderFlowReport,
  options: ComputeFootprintBubblesOptions = {},
): FootprintBubbleLayout {
  const minR = Number.isFinite(options.minRadius) ? Math.max(1, options.minRadius!) : 4;
  const maxR = Number.isFinite(options.maxRadius) ? Math.max(minR, options.maxRadius!) : 24;
  const filter: FootprintBubbleFilter = options.filter ?? 'all';
  const bigRatio = Number.isFinite(options.bigRatio) ? Math.max(0.05, Math.min(1, options.bigRatio!)) : 0.45;

  const rawBubbles: Array<{
    barIndex: number;
    bucketTs: number;
    label: string;
    price: number;
    bidVol: number;
    askVol: number;
    totalVol: number;
    delta: number;
    tradeCount: number;
    isPoc: boolean;
    imbalance: 'BUY' | 'SELL' | 'NONE';
    imbalanceRatio: number;
  }> = [];

  let maxBubbleVol = 0;

  for (let barIndex = 0; barIndex < report.bars.length; barIndex += 1) {
    const bar = report.bars[barIndex];
    if (!bar || bar.isContextCandle || bar.levels.length === 0) continue;

    for (const level of bar.levels) {
      if (!Number.isFinite(level.totalVol) || level.totalVol <= 0) continue;
      if (level.totalVol > maxBubbleVol) maxBubbleVol = level.totalVol;
      rawBubbles.push({
        barIndex,
        bucketTs: bar.bucketTs,
        label: bar.label,
        price: level.price,
        bidVol: level.bidVol,
        askVol: level.askVol,
        totalVol: level.totalVol,
        delta: level.delta,
        tradeCount: level.tradeCount,
        isPoc: level.isPoc,
        imbalance: level.imbalance,
        imbalanceRatio: level.imbalanceRatio,
      });
    }
  }

  // Derive Y-axis bounds strictly from live tick priceLadder so distant historical OHLC
  // candles never compress active live bubbles into a thin horizontal strip.
  const ladder = report.priceLadder.filter((p) => Number.isFinite(p));
  const fallbackPrices = rawBubbles.map((b) => b.price);
  const priceSource = ladder.length > 0 ? ladder : fallbackPrices;

  let priceMin = 0;
  let priceMax = 0;
  if (priceSource.length > 0) {
    const rawMin = Math.min(...priceSource);
    const rawMax = Math.max(...priceSource);
    const span = rawMax - rawMin;
    const tick = Number.isFinite(report.tickSize) && report.tickSize > 0 ? report.tickSize : 0.01;
    const pad =
      span > 0
        ? Math.max(tick * 1.5, span * 0.14)
        : Math.max(tick * 3, Math.abs(rawMax) * 0.0005 || 1);
    priceMin = rawMin - pad;
    priceMax = rawMax + pad;
  }

  if (rawBubbles.length === 0 || maxBubbleVol <= 0) {
    return {
      bubbles: [],
      totalLiveClusters: 0,
      priceMin,
      priceMax,
      maxBubbleVol: 0,
      bigCount: 0,
      imbalanceCount: 0,
      buyBubbleCount: 0,
      sellBubbleCount: 0,
    };
  }

  const bigThreshold = maxBubbleVol * bigRatio;
  let bigCount = 0;
  let imbalanceCount = 0;
  let buyBubbleCount = 0;
  let sellBubbleCount = 0;

  const allPoints: FootprintBubblePoint[] = [];

  for (const item of rawBubbles) {
    const side: 'BUY' | 'SELL' | 'NEUTRAL' =
      item.delta > 0 ? 'BUY' : item.delta < 0 ? 'SELL' : 'NEUTRAL';
    const isBig = item.totalVol >= bigThreshold;
    const ratio = Math.max(0, Math.min(1, item.totalVol / maxBubbleVol));
    const radius = Math.min(maxR, Math.max(minR, minR + Math.sqrt(ratio) * (maxR - minR)));
    const strength = Math.min(1, Math.abs(item.delta) / Math.max(0.0001, item.totalVol));

    if (isBig) bigCount += 1;
    if (item.imbalance !== 'NONE') imbalanceCount += 1;
    if (side === 'BUY') buyBubbleCount += 1;
    if (side === 'SELL') sellBubbleCount += 1;

    allPoints.push({
      id: `${item.bucketTs}-${item.price}-${item.barIndex}`,
      barIndex: item.barIndex,
      bucketTs: item.bucketTs,
      label: item.label,
      price: item.price,
      bidVol: item.bidVol,
      askVol: item.askVol,
      totalVol: item.totalVol,
      delta: item.delta,
      tradeCount: item.tradeCount,
      isPoc: item.isPoc,
      imbalance: item.imbalance,
      imbalanceRatio: item.imbalanceRatio,
      side,
      radius,
      strength,
      isBig,
    });
  }

  const filtered =
    filter === 'big'
      ? allPoints.filter((b) => b.isBig)
      : filter === 'imbalance'
        ? allPoints.filter((b) => b.imbalance !== 'NONE')
        : allPoints;

  // Draw largest bubbles first so smaller high-signal bubbles stay on top and hoverable.
  filtered.sort((a, b) => {
    if (b.radius !== a.radius) return b.radius - a.radius;
    if (b.totalVol !== a.totalVol) return b.totalVol - a.totalVol;
    if (a.barIndex !== b.barIndex) return a.barIndex - b.barIndex;
    return b.price - a.price;
  });

  return {
    bubbles: filtered,
    totalLiveClusters: allPoints.length,
    priceMin,
    priceMax,
    maxBubbleVol,
    bigCount,
    imbalanceCount,
    buyBubbleCount,
    sellBubbleCount,
  };
}
