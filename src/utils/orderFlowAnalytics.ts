import type {
  OrderFlowInstrumentKey,
  OrderFlowOrderBook,
  OrderFlowTrade,
} from '../types/market';
import {
  analyzeVcpOrderFlow,
  type VcpCandleLike,
  type VcpOrderFlowAnalysis,
} from './orderFlowVcp';

export type OrderFlowTimeframeSec = 15 | 30 | 60 | 180 | 300 | 900 | 3600 | 14400;

export interface FootprintLevel {
  price: number;
  bidVol: number; // Aggressive market sells hitting the bid
  askVol: number; // Aggressive market buys lifting the ask
  totalVol: number;
  delta: number;
  tradeCount: number;
  imbalance: 'BUY' | 'SELL' | 'NONE';
  imbalanceRatio: number;
  isPoc: boolean;
}

export interface FootprintBar {
  bucketTs: number; // Unix seconds start of bar
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
  delta: number;
  cvd: number;
  tradeCount: number;
  pocPrice: number;
  pocVolume: number;
  maxCellVolume: number;
  buyImbalances: number;
  sellImbalances: number;
  levels: FootprintLevel[]; // Sorted high price -> low price
  isContextCandle?: boolean; // Real historical OHLCV bar predating live tick capture (no fabricated Bid x Ask)
}

export interface VolumeProfileRow {
  price: number;
  bidVol: number;
  askVol: number;
  totalVol: number;
  delta: number;
  isPoc: boolean;
  inValueArea: boolean;
}

export interface OrderFlowCvdPoint {
  bucketTs: number;
  label: string;
  cvd: number;
  delta: number;
  close: number;
}

export type OrderFlowRegime =
  | 'AGGRESSIVE_BUYING'
  | 'AGGRESSIVE_SELLING'
  | 'BULLISH_ABSORPTION'
  | 'BEARISH_ABSORPTION'
  | 'BALANCED';

export interface OrderFlowSummary {
  totalVolume: number;
  buyVolume: number;
  sellVolume: number;
  buyPct: number;
  netDelta: number;
  cvd: number;
  tradeCount: number;
  tradesPerMin: number;
  avgTradeSize: number;
  pocPrice: number;
  vah: number;
  val: number;
  whaleThreshold: number;
  isUniformTickStream: boolean;
  buyImbalanceTotal: number;
  sellImbalanceTotal: number;
  regime: OrderFlowRegime;
  headline: string;
  interpretation: string;
}

export interface OrderFlowBookMetrics {
  bestBid: number;
  bestAsk: number;
  spread: number;
  bidTotal: number;
  askTotal: number;
  buyPressurePct: number;
  topBidWall: { price: number; size: number; notional: number } | null;
  topAskWall: { price: number; size: number; notional: number } | null;
}

export interface OrderFlowReport {
  tickSize: number;
  timeframeSec: OrderFlowTimeframeSec;
  priceLadder: number[]; // Sorted high -> low for aligned footprint matrix
  bars: FootprintBar[];
  priceProfile: VolumeProfileRow[];
  cvdSeries: OrderFlowCvdPoint[];
  largeTrades: OrderFlowTrade[];
  recentTrades: OrderFlowTrade[];
  summary: OrderFlowSummary;
  bookMetrics: OrderFlowBookMetrics | null;
  vcp: VcpOrderFlowAnalysis;
  totalBarCount: number;
}

export function getTickStepOptions(key: OrderFlowInstrumentKey): number[] {
  if (key === 'BTC-FUT' || key === 'BTC-SPOT') {
    return [0.01, 0.05, 0.1, 0.25, 0.5, 1, 5, 10, 25, 50];
  }
  if (key === 'ETH-FUT' || key === 'ETH-SPOT') {
    return [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];
  }
  // XAUUSD FX Spot (0.01 through 1.00 + 2.00)
  return [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2];
}

export function getDefaultTickStep(key: OrderFlowInstrumentKey, price: number): number {
  if (key === 'BTC-FUT' || key === 'BTC-SPOT') {
    return price >= 40000 ? 10 : 5;
  }
  if (key === 'ETH-FUT' || key === 'ETH-SPOT') {
    return price >= 1500 ? 1 : 0.5;
  }
  return 0.25;
}

export function getTickDecimals(tickSize: number): number {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return 2;
  if (Math.abs(tickSize - Math.round(tickSize)) < 1e-6) return 0;
  if (Math.abs(tickSize * 10 - Math.round(tickSize * 10)) < 1e-6) return 1;
  return 2;
}

export function formatFlowPrice(price: number, tickSize = 0.1): string {
  if (!Number.isFinite(price)) return '—';
  const d = Math.max(getTickDecimals(tickSize), price >= 10000 ? 0 : 1);
  return price.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

export function formatExactFlowPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const d = Math.abs(price) >= 10000 ? 1 : 2;
  return price.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

export function formatFlowVolume(vol: number): string {
  if (!Number.isFinite(vol) || Math.abs(vol) < 0.0005) return '0';
  const abs = Math.abs(vol);
  if (abs >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(vol / 1_000).toFixed(1)}K`;
  if (Math.abs(vol - Math.round(vol)) < 1e-6) return String(Math.round(vol));
  if (abs >= 100) return vol.toFixed(0);
  if (abs >= 10) return vol.toFixed(1);
  if (abs >= 1) return vol.toFixed(2);
  return vol.toFixed(3);
}

export function formatSignedVolume(vol: number): string {
  if (!Number.isFinite(vol) || Math.abs(vol) < 0.0005) return '0';
  const sign = vol > 0 ? '+' : '-';
  return `${sign}${formatFlowVolume(Math.abs(vol))}`;
}

export function bucketPrice(price: number, tickSize: number): number {
  const step = Math.max(0.01, tickSize);
  const rounded = Math.round(price / step) * step;
  const factor = 10 ** Math.max(2, getTickDecimals(step) + 1);
  return Math.round(rounded * factor) / factor;
}

function formatBucketLabel(bucketTsSec: number, tfSec: number): string {
  const d = new Date(bucketTsSec * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (tfSec < 60) {
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  if (tfSec >= 14400) {
    const dd = String(d.getDate()).padStart(2, '0');
    return `${dd} ${hh}:${mm}`;
  }
  return `${hh}:${mm}`;
}

export function computeOrderFlowBookMetrics(
  orderBook: OrderFlowOrderBook | null,
): OrderFlowBookMetrics | null {
  if (!orderBook) return null;
  let topBidWall: OrderFlowBookMetrics['topBidWall'] = null;
  for (const lvl of orderBook.bids) {
    if (!topBidWall || lvl.size > topBidWall.size) {
      topBidWall = { price: lvl.price, size: lvl.size, notional: lvl.notional };
    }
  }
  let topAskWall: OrderFlowBookMetrics['topAskWall'] = null;
  for (const lvl of orderBook.asks) {
    if (!topAskWall || lvl.size > topAskWall.size) {
      topAskWall = { price: lvl.price, size: lvl.size, notional: lvl.notional };
    }
  }
  return {
    bestBid: orderBook.bestBid,
    bestAsk: orderBook.bestAsk,
    spread: orderBook.spread,
    bidTotal: orderBook.bidTotal,
    askTotal: orderBook.askTotal,
    buyPressurePct: orderBook.buyPressurePct,
    topBidWall,
    topAskWall,
  };
}

export function computeValueArea(
  rows: Array<{ price: number; totalVol: number }>,
  pct = 0.7,
): { pocPrice: number; vah: number; val: number } {
  if (rows.length === 0) return { pocPrice: 0, vah: 0, val: 0 };
  const sortedAsc = [...rows].sort((a, b) => a.price - b.price);
  const total = sortedAsc.reduce((s, r) => s + r.totalVol, 0);
  if (total <= 0) {
    const p = sortedAsc[0].price;
    return { pocPrice: p, vah: p, val: p };
  }

  let pocIdx = 0;
  for (let i = 1; i < sortedAsc.length; i++) {
    if (sortedAsc[i].totalVol > sortedAsc[pocIdx].totalVol) pocIdx = i;
  }

  const target = total * pct;
  let acc = sortedAsc[pocIdx].totalVol;
  let lo = pocIdx;
  let hi = pocIdx;

  while (acc < target && (lo > 0 || hi < sortedAsc.length - 1)) {
    const downVol = lo > 0 ? sortedAsc[lo - 1].totalVol : -1;
    const upVol = hi < sortedAsc.length - 1 ? sortedAsc[hi + 1].totalVol : -1;
    if (upVol >= downVol && hi < sortedAsc.length - 1) {
      hi++;
      acc += sortedAsc[hi].totalVol;
    } else if (lo > 0) {
      lo--;
      acc += sortedAsc[lo].totalVol;
    } else {
      break;
    }
  }

  return {
    pocPrice: sortedAsc[pocIdx].price,
    val: sortedAsc[lo].price,
    vah: sortedAsc[hi].price,
  };
}

export interface BuildOrderFlowOptions {
  timeframeSec: OrderFlowTimeframeSec;
  tickSize: number;
  imbalanceRatio?: number;
  maxBars?: number;
  maxPriceRows?: number;
  contextCandles?: VcpCandleLike[];
  footprintContextCandles?: VcpCandleLike[];
}

function normalizeCandleTimeSec(time: number | string | undefined): number | null {
  if (typeof time === 'number' && Number.isFinite(time)) {
    return time > 1e12 ? Math.floor(time / 1000) : Math.floor(time);
  }
  if (typeof time === 'string') {
    const parsed = Date.parse(time);
    if (Number.isFinite(parsed)) return Math.floor(parsed / 1000);
  }
  return null;
}

export function buildOrderFlowReport(
  trades: OrderFlowTrade[],
  orderBook: OrderFlowOrderBook | null,
  options: BuildOrderFlowOptions,
): OrderFlowReport {
  const {
    timeframeSec,
    tickSize,
    imbalanceRatio = 3,
    maxBars = 8,
    maxPriceRows = 48,
    contextCandles,
    footprintContextCandles,
  } = options;

  const bookMetrics = computeOrderFlowBookMetrics(orderBook);

  if (!trades || trades.length === 0) {
    return {
      tickSize,
      timeframeSec,
      priceLadder: [],
      bars: [],
      priceProfile: [],
      cvdSeries: [],
      largeTrades: [],
      recentTrades: [],
      summary: {
        totalVolume: 0,
        buyVolume: 0,
        sellVolume: 0,
        buyPct: 50,
        netDelta: 0,
        cvd: 0,
        tradeCount: 0,
        tradesPerMin: 0,
        avgTradeSize: 0,
        pocPrice: 0,
        vah: 0,
        val: 0,
        whaleThreshold: 0,
        isUniformTickStream: false,
        buyImbalanceTotal: 0,
        sellImbalanceTotal: 0,
        regime: 'BALANCED',
        headline: 'Waiting for live exchange trades',
        interpretation: 'Connect to the live feed to populate real tick-by-tick footprint clusters and CVD.',
      },
      bookMetrics,
      vcp: analyzeVcpOrderFlow({
        bars: [],
        contextCandles,
        tickSize,
        pocPrice: 0,
        vah: 0,
        val: 0,
        regime: 'BALANCED',
        netDelta: 0,
        buyImbalanceTotal: 0,
        sellImbalanceTotal: 0,
        bookMetrics,
      }),
      totalBarCount: 0,
    };
  }

  const sorted = [...trades].sort((a, b) => a.ts - b.ts);
  const firstSz = sorted[0]?.size ?? 1;
  const isUniformTickStream =
    sorted.every((t) => Math.abs(t.size - firstSz) < 1e-9 && typeof t.deltaPrice === 'number');

  // Group trades into time buckets
  const barMap = new Map<
    number,
    {
      bucketTs: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      buyVolume: number;
      sellVolume: number;
      tradeCount: number;
      levels: Map<number, { bidVol: number; askVol: number; tradeCount: number }>;
    }
  >();

  const profileMap = new Map<number, { bidVol: number; askVol: number }>();

  let totalVolume = 0;
  let buyVolume = 0;
  let sellVolume = 0;

  for (const t of sorted) {
    const bucketTs = Math.floor(t.ts / 1000 / timeframeSec) * timeframeSec;
    const pBucket = bucketPrice(t.price, tickSize);

    let bar = barMap.get(bucketTs);
    if (!bar) {
      bar = {
        bucketTs,
        open: t.price,
        high: t.price,
        low: t.price,
        close: t.price,
        volume: 0,
        buyVolume: 0,
        sellVolume: 0,
        tradeCount: 0,
        levels: new Map(),
      };
      barMap.set(bucketTs, bar);
    }

    if (t.price > bar.high) bar.high = t.price;
    if (t.price < bar.low) bar.low = t.price;
    bar.close = t.price;
    bar.volume += t.size;
    bar.tradeCount++;

    totalVolume += t.size;
    if (t.side === 'buy') {
      bar.buyVolume += t.size;
      buyVolume += t.size;
    } else {
      bar.sellVolume += t.size;
      sellVolume += t.size;
    }

    let cell = bar.levels.get(pBucket);
    if (!cell) {
      cell = { bidVol: 0, askVol: 0, tradeCount: 0 };
      bar.levels.set(pBucket, cell);
    }
    if (t.side === 'buy') cell.askVol += t.size;
    else cell.bidVol += t.size;
    cell.tradeCount++;

    let prof = profileMap.get(pBucket);
    if (!prof) {
      prof = { bidVol: 0, askVol: 0 };
      profileMap.set(pBucket, prof);
    }
    if (t.side === 'buy') prof.askVol += t.size;
    else prof.bidVol += t.size;
  }

  // Sort bars chronologically and compute CVD across all available bars
  const allBarKeys = Array.from(barMap.keys()).sort((a, b) => a - b);
  let runningCvd = 0;
  let buyImbalanceTotal = 0;
  let sellImbalanceTotal = 0;

  const fullBars: FootprintBar[] = [];
  const cvdSeries: OrderFlowCvdPoint[] = [];

  for (const key of allBarKeys) {
    const raw = barMap.get(key)!;
    const delta = raw.buyVolume - raw.sellVolume;
    runningCvd += delta;

    // Sort price levels low -> high for diagonal imbalance checks
    const ascPrices = Array.from(raw.levels.keys()).sort((a, b) => a - b);
    let pocPrice = ascPrices[0] ?? raw.close;
    let pocVolume = 0;
    let maxCellVolume = 0;

    for (const p of ascPrices) {
      const c = raw.levels.get(p)!;
      const tot = c.bidVol + c.askVol;
      if (tot > pocVolume) {
        pocVolume = tot;
        pocPrice = p;
      }
      if (c.bidVol > maxCellVolume) maxCellVolume = c.bidVol;
      if (c.askVol > maxCellVolume) maxCellVolume = c.askVol;
    }

    let buyImbalances = 0;
    let sellImbalances = 0;
    const levelsAsc: FootprintLevel[] = ascPrices.map((p) => {
      const c = raw.levels.get(p)!;
      const lowerPrice = bucketPrice(p - tickSize, tickSize);
      const upperPrice = bucketPrice(p + tickSize, tickSize);
      const diagBidBelow = raw.levels.get(lowerPrice)?.bidVol ?? 0;
      const diagAskAbove = raw.levels.get(upperPrice)?.askVol ?? 0;

      // Require minimum meaningful volume so dust trades / isolated 1-tick prints don't trigger false imbalances
      const minMeaningful = isUniformTickStream
        ? Math.max(pocVolume * 0.2, 2)
        : Math.max(pocVolume * 0.08, 0.0001);
      const buyRatio = diagBidBelow > 0 ? c.askVol / diagBidBelow : c.askVol >= (isUniformTickStream ? minMeaningful : minMeaningful * 2) ? imbalanceRatio + 1 : 0;
      const sellRatio = diagAskAbove > 0 ? c.bidVol / diagAskAbove : c.bidVol >= (isUniformTickStream ? minMeaningful : minMeaningful * 2) ? imbalanceRatio + 1 : 0;

      let imbalance: FootprintLevel['imbalance'] = 'NONE';
      let ratio = 1;
      if (c.askVol >= minMeaningful && buyRatio >= imbalanceRatio && c.askVol >= c.bidVol) {
        imbalance = 'BUY';
        ratio = Math.min(99, Math.round(buyRatio * 10) / 10);
        buyImbalances++;
      } else if (c.bidVol >= minMeaningful && sellRatio >= imbalanceRatio && c.bidVol > c.askVol) {
        imbalance = 'SELL';
        ratio = Math.min(99, Math.round(sellRatio * 10) / 10);
        sellImbalances++;
      }

      return {
        price: p,
        bidVol: c.bidVol,
        askVol: c.askVol,
        totalVol: c.bidVol + c.askVol,
        delta: c.askVol - c.bidVol,
        tradeCount: c.tradeCount,
        imbalance,
        imbalanceRatio: ratio,
        isPoc: p === pocPrice,
      };
    });

    const label = formatBucketLabel(raw.bucketTs, timeframeSec);
    fullBars.push({
      bucketTs: raw.bucketTs,
      label,
      open: raw.open,
      high: raw.high,
      low: raw.low,
      close: raw.close,
      volume: raw.volume,
      buyVolume: raw.buyVolume,
      sellVolume: raw.sellVolume,
      delta,
      cvd: runningCvd,
      tradeCount: raw.tradeCount,
      pocPrice,
      pocVolume,
      maxCellVolume,
      buyImbalances,
      sellImbalances,
      levels: levelsAsc.reverse(), // High -> low for table/matrix display
    });

    cvdSeries.push({
      bucketTs: raw.bucketTs,
      label,
      cvd: runningCvd,
      delta,
      close: raw.close,
    });
  }

  const liveVisibleBars = fullBars.slice(-maxBars);
  for (const b of liveVisibleBars) {
    buyImbalanceTotal += b.buyImbalances;
    sellImbalanceTotal += b.sellImbalances;
  }

  // Keep 6-8 bar cluster context by prepending real OHLCV candles predating the live tick buffer
  let visibleBars: FootprintBar[] = liveVisibleBars;
  if (
    liveVisibleBars.length < maxBars &&
    Array.isArray(footprintContextCandles) &&
    footprintContextCandles.length > 0
  ) {
    const earliestLiveTs = liveVisibleBars[0]?.bucketTs ?? Infinity;
    const needed = maxBars - liveVisibleBars.length;
    const seenBuckets = new Set<number>(liveVisibleBars.map((b) => b.bucketTs));
    const priorCandles: FootprintBar[] = [];

    const normalized = footprintContextCandles
      .map((c) => {
        const tsSec = normalizeCandleTimeSec(c.time);
        if (
          tsSec === null ||
          !Number.isFinite(c.open) ||
          !Number.isFinite(c.high) ||
          !Number.isFinite(c.low) ||
          !Number.isFinite(c.close) ||
          c.high < c.low
        ) {
          return null;
        }
        const bucketTs = Math.floor(tsSec / timeframeSec) * timeframeSec;
        return { bucketTs, candle: c };
      })
      .filter((x): x is { bucketTs: number; candle: VcpCandleLike } => x !== null)
      .sort((a, b) => a.bucketTs - b.bucketTs);

    for (const item of normalized) {
      if (item.bucketTs >= earliestLiveTs || seenBuckets.has(item.bucketTs)) continue;
      seenBuckets.add(item.bucketTs);
      priorCandles.push({
        bucketTs: item.bucketTs,
        label: formatBucketLabel(item.bucketTs, timeframeSec),
        open: item.candle.open,
        high: item.candle.high,
        low: item.candle.low,
        close: item.candle.close,
        volume:
          typeof item.candle.volume === 'number' && Number.isFinite(item.candle.volume)
            ? Math.max(0, item.candle.volume)
            : 0,
        buyVolume: 0,
        sellVolume: 0,
        delta: 0,
        cvd: 0,
        tradeCount: 0,
        pocPrice: 0,
        pocVolume: 0,
        maxCellVolume: 0,
        buyImbalances: 0,
        sellImbalances: 0,
        levels: [],
        isContextCandle: true,
      });
    }

    if (priorCandles.length > 0) {
      visibleBars = [...priorCandles.slice(-needed), ...liveVisibleBars];
    }
  }

  // Build aligned price ladder strictly from live tick bars so distant historical candles never dilute active rows
  const ladderSet = new Set<number>();
  for (const b of liveVisibleBars) {
    for (const l of b.levels) ladderSet.add(l.price);
  }
  let priceLadder = Array.from(ladderSet).sort((a, b) => b - a);
  if (priceLadder.length > maxPriceRows) {
    const latestPrice = sorted[sorted.length - 1].price;
    const nearestIdx = priceLadder.reduce(
      (best, p, i) =>
        Math.abs(p - latestPrice) < Math.abs(priceLadder[best] - latestPrice) ? i : best,
      0,
    );
    const half = Math.floor(maxPriceRows / 2);
    let start = Math.max(0, nearestIdx - half);
    let end = start + maxPriceRows;
    if (end > priceLadder.length) {
      end = priceLadder.length;
      start = Math.max(0, end - maxPriceRows);
    }
    priceLadder = priceLadder.slice(start, end);
  }

  // Build full session Volume Profile + 70% Value Area
  const profileRaw = Array.from(profileMap.entries())
    .map(([price, v]) => ({
      price,
      bidVol: v.bidVol,
      askVol: v.askVol,
      totalVol: v.bidVol + v.askVol,
      delta: v.askVol - v.bidVol,
    }))
    .sort((a, b) => b.price - a.price);

  const { pocPrice, vah, val } = computeValueArea(profileRaw, 0.7);
  const priceProfile: VolumeProfileRow[] = profileRaw.map((r) => ({
    ...r,
    isPoc: r.price === pocPrice,
    inValueArea: r.price >= val && r.price <= vah,
  }));

  // Whale / Large trade threshold (95th percentile of sizes, or 90th percentile of tick sweeps for OTC FX Spot)
  let whaleThreshold = 0;
  let largeTrades: OrderFlowTrade[] = [];
  if (isUniformTickStream) {
    const jumpsAsc = sorted
      .map((t) => Math.abs(t.deltaPrice ?? 0))
      .filter((d) => d > 0.001)
      .sort((a, b) => a - b);
    const p90Idx = Math.max(0, Math.floor(jumpsAsc.length * 0.9) - 1);
    whaleThreshold = Math.max(0.05, Math.round((jumpsAsc[p90Idx] ?? 0.05) * 100) / 100);
    largeTrades = sorted
      .filter((t) => Math.abs(t.deltaPrice ?? 0) >= whaleThreshold)
      .reverse()
      .slice(0, 40);
  } else {
    const sizesAsc = sorted.map((t) => t.size).sort((a, b) => a - b);
    const p95Idx = Math.max(0, Math.floor(sizesAsc.length * 0.95) - 1);
    whaleThreshold = sizesAsc[p95Idx] ?? 0;
    largeTrades = sorted
      .filter((t) => t.size >= whaleThreshold && whaleThreshold > 0)
      .reverse()
      .slice(0, 40);
  }
  const recentTrades = [...sorted].reverse().slice(0, 50);

  // Order flow regime detection (aggression vs absorption)
  const spanMin = Math.max(
    0.25,
    (sorted[sorted.length - 1].ts - sorted[0].ts) / 60_000,
  );
  const netDelta = buyVolume - sellVolume;
  const buyPct = totalVolume > 0 ? Math.round((buyVolume / totalVolume) * 1000) / 10 : 50;
  const firstPrice = sorted[0].price;
  const lastPrice = sorted[sorted.length - 1].price;
  const priceMovePct = firstPrice > 0 ? ((lastPrice - firstPrice) / firstPrice) * 100 : 0;

  let regime: OrderFlowRegime = 'BALANCED';
  let headline = 'Balanced two-way order flow';
  let interpretation = `Buyers (${buyPct.toFixed(1)}%) and sellers (${(100 - buyPct).toFixed(1)}%) are contesting value around POC ${formatFlowPrice(pocPrice, tickSize)}.`;

  if (netDelta > 0 && priceMovePct <= -0.04 && buyPct >= 54) {
    regime = 'BEARISH_ABSORPTION';
    headline = 'Aggressive buying absorbed by passive sellers';
    interpretation = `Positive delta (${formatSignedVolume(netDelta)}) failed to lift price (${priceMovePct.toFixed(2)}%). Limit sellers are absorbing market buy orders — watch for downside continuation.`;
  } else if (netDelta < 0 && priceMovePct >= 0.04 && buyPct <= 46) {
    regime = 'BULLISH_ABSORPTION';
    headline = 'Aggressive selling absorbed by passive buyers';
    interpretation = `Negative delta (${formatSignedVolume(netDelta)}) failed to push price lower (+${priceMovePct.toFixed(2)}%). Limit buyers are absorbing sells — watch for upside squeeze.`;
  } else if (buyPct >= 56 && netDelta > 0) {
    regime = 'AGGRESSIVE_BUYING';
    headline = 'Buyers aggressively lifting the Ask';
    interpretation = `Market buys lead at ${buyPct.toFixed(1)}% with net delta ${formatSignedVolume(netDelta)} and ${buyImbalanceTotal} buy imbalance stack(s). Value migrating near ${formatFlowPrice(vah, tickSize)}.`;
  } else if (buyPct <= 44 && netDelta < 0) {
    regime = 'AGGRESSIVE_SELLING';
    headline = 'Sellers aggressively hitting the Bid';
    interpretation = `Market sells lead at ${(100 - buyPct).toFixed(1)}% with net delta ${formatSignedVolume(netDelta)} and ${sellImbalanceTotal} sell imbalance stack(s). Watch support near VAL ${formatFlowPrice(val, tickSize)}.`;
  }

  const vcp = analyzeVcpOrderFlow({
    bars: fullBars.slice(-48),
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
  });

  return {
    tickSize,
    timeframeSec,
    priceLadder,
    bars: visibleBars,
    priceProfile,
    cvdSeries: cvdSeries.slice(-24),
    largeTrades,
    recentTrades,
    summary: {
      totalVolume,
      buyVolume,
      sellVolume,
      buyPct,
      netDelta,
      cvd: runningCvd,
      tradeCount: sorted.length,
      tradesPerMin: Math.round((sorted.length / spanMin) * 10) / 10,
      avgTradeSize: sorted.length > 0 ? totalVolume / sorted.length : 0,
      pocPrice,
      vah,
      val,
      whaleThreshold,
      isUniformTickStream,
      buyImbalanceTotal,
      sellImbalanceTotal,
      regime,
      headline,
      interpretation,
    },
    bookMetrics,
    vcp,
    totalBarCount: fullBars.length,
  };
}
