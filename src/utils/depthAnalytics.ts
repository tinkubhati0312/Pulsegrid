import type {
  DepthImbalanceLabel,
  DepthLevel,
  MarketDepthResponse,
} from '../types/market';
import { round2 } from './indicators.ts';

export interface RawGrowwDepthEntry {
  orderCount?: number | null;
  price?: number | null;
  qty?: number | null;
  empty?: boolean;
}

export interface RawGrowwDepthBook {
  buyBook?: Record<string, RawGrowwDepthEntry | undefined> | null;
  sellBook?: Record<string, RawGrowwDepthEntry | undefined> | null;
  symbol?: string;
  tsInMillis?: number | null;
}

export interface RawGrowwLivePrice {
  ltp?: number | null;
  dayChange?: number | null;
  dayChangePerc?: number | null;
  volume?: number | null;
  lastTradeQty?: number | null;
  totalBuyQty?: number | null;
  totalSellQty?: number | null;
  lowPriceRange?: number | null;
  highPriceRange?: number | null;
  vwapPrice?: number | null;
  tsInMillis?: number | null;
}

export function classifyDepthImbalance(
  totalBuyQty: number,
  totalSellQty: number,
  activeBidLevels: number,
  activeAskLevels: number,
): { buyPressurePct: number; imbalanceSignal: DepthImbalanceLabel; isPostCloseOrThin: boolean } {
  const isPostCloseOrThin = activeBidLevels === 0 || activeAskLevels === 0;
  const combined = totalBuyQty + totalSellQty;

  if (combined <= 0) {
    return {
      buyPressurePct: 50,
      imbalanceSignal: 'Auction / Thin',
      isPostCloseOrThin: true,
    };
  }

  const buyPressurePct = round2((totalBuyQty / combined) * 100);
  if (isPostCloseOrThin) {
    return {
      buyPressurePct,
      imbalanceSignal: 'Auction / Thin',
      isPostCloseOrThin: true,
    };
  }

  let imbalanceSignal: DepthImbalanceLabel = 'Balanced';
  if (buyPressurePct >= 65) imbalanceSignal = 'Strong Buyers';
  else if (buyPressurePct >= 55) imbalanceSignal = 'Buyers Edge';
  else if (buyPressurePct <= 35) imbalanceSignal = 'Strong Sellers';
  else if (buyPressurePct <= 45) imbalanceSignal = 'Sellers Edge';

  return { buyPressurePct, imbalanceSignal, isPostCloseOrThin: false };
}

export function formatDepthQty(qty: number): string {
  const abs = Math.abs(qty);
  if (abs >= 1e7) return `${(qty / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${(qty / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${(qty / 1e3).toFixed(1)}K`;
  return `${Math.round(qty)}`;
}

function normalizeBookLevels(
  book: Record<string, RawGrowwDepthEntry | undefined> | null | undefined,
  side: 'bid' | 'ask',
): DepthLevel[] {
  const levels: DepthLevel[] = [];
  for (let i = 1; i <= 5; i += 1) {
    const raw = book?.[String(i)];
    const price = Number(raw?.price ?? 0);
    const qty = Math.max(0, Math.round(Number(raw?.qty ?? 0)));
    const orderCount =
      typeof raw?.orderCount === 'number' && Number.isFinite(raw.orderCount)
        ? Math.max(0, Math.round(raw.orderCount))
        : null;
    levels.push({
      level: i,
      price: price > 0 && qty > 0 ? round2(price) : 0,
      qty: price > 0 ? qty : 0,
      orderCount,
    });
  }

  // Sort active rows (bids high->low, asks low->high), keep empty rows at the bottom
  const active = levels
    .filter((l) => l.price > 0 && l.qty > 0)
    .sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  const empty = levels.filter((l) => !(l.price > 0 && l.qty > 0));
  return [...active, ...empty].map((lvl, idx) => ({ ...lvl, level: idx + 1 }));
}

export function buildMarketDepthResponse(
  symbol: string,
  displayLabel: string,
  segment: 'CASH' | 'FNO',
  rawBook: RawGrowwDepthBook,
  rawPrice: RawGrowwLivePrice | null | undefined,
  nowMs = Date.now(),
): MarketDepthResponse {
  const bids = normalizeBookLevels(rawBook.buyBook, 'bid');
  const asks = normalizeBookLevels(rawBook.sellBook, 'ask');

  const top5BuyQty = bids.reduce((sum, l) => sum + l.qty, 0);
  const top5SellQty = asks.reduce((sum, l) => sum + l.qty, 0);

  const rawTotalBuy = Number(rawPrice?.totalBuyQty);
  const rawTotalSell = Number(rawPrice?.totalSellQty);
  const totalBuyQty =
    Number.isFinite(rawTotalBuy) && rawTotalBuy >= 0
      ? Math.round(rawTotalBuy)
      : top5BuyQty;
  const totalSellQty =
    Number.isFinite(rawTotalSell) && rawTotalSell >= 0
      ? Math.round(rawTotalSell)
      : top5SellQty;

  const activeBidLevels = bids.filter((l) => l.price > 0 && l.qty > 0).length;
  const activeAskLevels = asks.filter((l) => l.price > 0 && l.qty > 0).length;
  const { buyPressurePct, imbalanceSignal, isPostCloseOrThin } =
    classifyDepthImbalance(totalBuyQty, totalSellQty, activeBidLevels, activeAskLevels);

  const bestBid = bids[0]?.price > 0 ? bids[0].price : 0;
  const bestAsk = asks[0]?.price > 0 ? asks[0].price : 0;
  const spread =
    bestBid > 0 && bestAsk > 0 ? round2(bestAsk - bestBid) : null;
  const spreadPct =
    spread !== null && bestBid > 0
      ? round2((spread / bestBid) * 100)
      : null;

  const rawTs = Number(rawBook.tsInMillis ?? rawPrice?.tsInMillis ?? 0);
  const exchangeTime = rawTs > 0 ? (rawTs > 1e12 ? Math.floor(rawTs / 1000) : Math.floor(rawTs)) : null;

  const vwap = Number(rawPrice?.vwapPrice);

  return {
    symbol: symbol.toUpperCase(),
    displayLabel,
    segment,
    source: 'groww_nse_depth',
    fetchedAt: nowMs,
    exchangeTime,
    ltp: round2(Number(rawPrice?.ltp ?? 0)),
    change: round2(Number(rawPrice?.dayChange ?? 0)),
    changePct: round2(Number(rawPrice?.dayChangePerc ?? 0)),
    volume: Math.max(0, Math.round(Number(rawPrice?.volume ?? 0))),
    lastTradeQty: Math.max(0, Math.round(Number(rawPrice?.lastTradeQty ?? 0))),
    totalBuyQty,
    totalSellQty,
    top5BuyQty,
    top5SellQty,
    buyPressurePct,
    spread,
    spreadPct,
    imbalanceSignal,
    lowerCircuit: round2(Number(rawPrice?.lowPriceRange ?? 0)),
    upperCircuit: round2(Number(rawPrice?.highPriceRange ?? 0)),
    vwapPrice: Number.isFinite(vwap) && vwap > 0 ? round2(vwap) : null,
    isPostCloseOrThin,
    bids,
    asks,
  };
}
