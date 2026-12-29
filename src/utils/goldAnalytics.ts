import type {
  DepthImbalanceLabel,
  GoldAssetQuote,
  GoldDomLevel,
  GoldNewsCategory,
  GoldNewsItem,
  GoldOrderBook,
  GoldSentimentFactor,
  GoldSentimentReport,
  GoldVenueCode,
  MacroCalendarEvent,
  MarketBias,
} from '../types/market.ts';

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

export const GOLD_VENUE_META: Record<GoldVenueCode, { name: string; pairLabel: string }> = {
  okx_xau: { name: 'OKX XAU Perp', pairLabel: 'XAU/USDT (0.001 oz/ct)' },
  binance: { name: 'Binance Spot', pairLabel: 'PAXG/USDT' },
  kraken: { name: 'Kraken Spot', pairLabel: 'PAXG/USD' },
  okx: { name: 'OKX Spot', pairLabel: 'XAUT/USDT' },
};

function classifyImbalance(buyPct: number, hasDepth: boolean): DepthImbalanceLabel {
  if (!hasDepth) return 'Auction / Thin';
  if (buyPct >= 65) return 'Strong Buyers';
  if (buyPct >= 55) return 'Buyers Edge';
  if (buyPct <= 35) return 'Strong Sellers';
  if (buyPct <= 45) return 'Sellers Edge';
  return 'Balanced';
}

export interface RawBookTuple {
  price: number;
  qty: number;
  orderCount?: number | null;
}

/**
 * Builds a normalized DOM order book (5 or 10 layers) with cumulative depth, spread, and pressure
 * for any venue/pair metadata.
 */
export function buildOrderBookWithMeta(
  venue: GoldVenueCode,
  venueName: string,
  pairLabel: string,
  rawBids: RawBookTuple[],
  rawAsks: RawBookTuple[],
  nowMs = Date.now(),
  maxLevels = 5,
): GoldOrderBook {
  const limit = Math.max(1, Math.min(20, Math.round(maxLevels)));

  const sortedBids = rawBids
    .filter((b) => Number.isFinite(b.price) && b.price > 0 && Number.isFinite(b.qty) && b.qty > 0)
    .sort((a, b) => b.price - a.price)
    .slice(0, limit);
  const sortedAsks = rawAsks
    .filter((a) => Number.isFinite(a.price) && a.price > 0 && Number.isFinite(a.qty) && a.qty > 0)
    .sort((a, b) => a.price - b.price)
    .slice(0, limit);

  let bidCum = 0;
  const bids: GoldDomLevel[] = sortedBids.map((b, idx) => {
    bidCum += b.qty;
    return {
      level: idx + 1,
      price: round2(b.price),
      qty: round4(b.qty),
      totalQty: round4(bidCum),
      orderCount: b.orderCount ?? null,
    };
  });

  let askCum = 0;
  const asks: GoldDomLevel[] = sortedAsks.map((a, idx) => {
    askCum += a.qty;
    return {
      level: idx + 1,
      price: round2(a.price),
      qty: round4(a.qty),
      totalQty: round4(askCum),
      orderCount: a.orderCount ?? null,
    };
  });

  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 0;
  const hasBoth = bestBid > 0 && bestAsk > 0;
  const spread = hasBoth && bestAsk >= bestBid ? round2(bestAsk - bestBid) : null;
  const midPrice = hasBoth ? round2((bestBid + bestAsk) / 2) : bestBid || bestAsk;
  const spreadPct =
    spread !== null && midPrice > 0 ? round4((spread / midPrice) * 100) : null;

  const top5BidQty = round4(bids.slice(0, 5).reduce((sum, b) => sum + b.qty, 0));
  const top5AskQty = round4(asks.slice(0, 5).reduce((sum, a) => sum + a.qty, 0));
  const totalBidQty = round4(bidCum);
  const totalAskQty = round4(askCum);
  const totalQty = totalBidQty + totalAskQty;
  const buyPressurePct = totalQty > 0 ? round2((totalBidQty / totalQty) * 100) : 50;

  return {
    venue,
    venueName,
    pairLabel,
    fetchedAt: nowMs,
    midPrice,
    spread,
    spreadPct,
    top5BidQty,
    top5AskQty,
    totalBidQty,
    totalAskQty,
    depthLevels: limit,
    buyPressurePct,
    imbalanceLabel: classifyImbalance(buyPressurePct, totalQty > 0),
    bids,
    asks,
  };
}

/**
 * Builds a normalized Gold DOM order book (5 or 10 layers) with cumulative depth, spread, and pressure.
 */
export function buildGoldOrderBook(
  venue: GoldVenueCode,
  rawBids: RawBookTuple[],
  rawAsks: RawBookTuple[],
  nowMs = Date.now(),
  maxLevels = 5,
): GoldOrderBook {
  const meta = GOLD_VENUE_META[venue];
  return buildOrderBookWithMeta(
    venue,
    meta.name,
    meta.pairLabel,
    rawBids,
    rawAsks,
    nowMs,
    maxLevels,
  );
}

export function classifyGoldNewsCategory(title: string): Exclude<GoldNewsCategory, 'ALL'> {
  const t = title.toLowerCase();
  if (
    /\b(nfp|non-?farm|payroll|payrolls|unemployment|jobless|jolts|adp|labor market|employment|jobs report)\b/.test(
      t,
    )
  ) {
    return 'NFP';
  }
  if (
    /\b(cpi|ppi|pce|inflation|consumer price|producer price|deflation|core inflation)\b/.test(t)
  ) {
    return 'CPI';
  }
  if (
    /\b(fed|fomc|powell|federal reserve|rate cut|rate hike|interest rate|dot plot|fed speech|hawkish|dovish|central bank)\b/.test(
      t,
    )
  ) {
    return 'FED';
  }
  if (/\b(dollar|dxy|treasury|yield|yields|bond|usd|greenback|eur\/usd)\b/.test(t)) {
    return 'USD';
  }
  return 'GOLD';
}

const BULLISH_GOLD_RE =
  /\b(rate cut|cuts rates|dovish|safe[- ]?haven|rally|rallies|surges|soars|jumps|record high|all-time high|weak dollar|dollar falls|dollar slips|dollar drops|dollar weakens|yields fall|yields drop|yields ease|geopolitical|war|tension|conflict|tariffs|uncertainty|central bank buying|gold buys|cooling inflation|lower cpi|softer cpi|weak jobs|slowdown|recession|hedge|runs out of room to raise|hike odds ease|could rise|lifts gold|boosts gold|attracts bids)\b/i;

const BEARISH_GOLD_RE =
  /\b(rate hike|hikes rates|hawkish|higher for longer|strong dollar|firm dollar|dollar surges|dollar climbs|dollar gains|dollar strengthens|yields surge|yields rise|yields jump|yields cap|cap gains|sell[- ]?off|plunges|tumbles|slumps|slides|falls|drops|hotter cpi|hot inflation|strong payrolls|beats forecast|blowout jobs|profit[- ]?taking|risk[- ]?on|bears still in control|worst year|could fall)\b/i;

export function classifyGoldNewsImpact(title: string): 'bullish' | 'bearish' | 'neutral' {
  let score = 0;
  const bullMatches = title.match(new RegExp(BULLISH_GOLD_RE.source, 'gi'));
  const bearMatches = title.match(new RegExp(BEARISH_GOLD_RE.source, 'gi'));
  if (bullMatches) score += bullMatches.length;
  if (bearMatches) score -= bearMatches.length;
  if (score > 0) return 'bullish';
  if (score < 0) return 'bearish';
  return 'neutral';
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Safely parses RSS 2.0 XML items without DOM or HTML execution.
 */
export function parseRssItems(xml: string, fallbackSource: string, maxItems = 16): GoldNewsItem[] {
  const items: GoldNewsItem[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRe.exec(xml)) !== null && items.length < maxItems) {
    const block = match[1];
    const titleRaw = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const linkRaw = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? '';
    const pubRaw = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? '';
    const sourceRaw = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? '';

    let title = decodeXmlEntities(titleRaw);
    const link = decodeXmlEntities(linkRaw);
    if (!title || !isSafeHttpUrl(link)) continue;

    let source = decodeXmlEntities(sourceRaw) || fallbackSource;
    // Google News appends " - Publisher" to title
    const dashIdx = title.lastIndexOf(' - ');
    if (dashIdx > 25 && !sourceRaw) {
      source = title.slice(dashIdx + 3).trim();
      title = title.slice(0, dashIdx).trim();
    } else if (dashIdx > 25 && sourceRaw && title.endsWith(` - ${source}`)) {
      title = title.slice(0, dashIdx).trim();
    }

    const parsedDate = Date.parse(decodeXmlEntities(pubRaw));
    const publishedAt = Number.isFinite(parsedDate) ? parsedDate : Date.now();
    const idHash = Math.abs(
      Array.from(link).reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) | 0, 0),
    );

    items.push({
      id: `gn-${idHash}-${items.length}`,
      title: title.slice(0, 220),
      link,
      source: source.slice(0, 48),
      publishedAt,
      category: classifyGoldNewsCategory(title),
      goldImpact: classifyGoldNewsImpact(title),
    });
  }

  return items;
}

export function getMacroGoldSensitivity(title: string, category: Exclude<GoldNewsCategory, 'ALL'>): string {
  const t = title.toLowerCase();
  if (category === 'NFP') return 'Strong jobs hurt gold; weak print lifts XAU';
  if (category === 'CPI') return 'Hot inflation pressures gold; cooler CPI boosts';
  if (category === 'FED') return 'Dovish tone bullish; hawkish tone bearish for gold';
  if (t.includes('gdp')) return 'Soft GDP favors rate cuts & safe-haven gold';
  if (t.includes('retail') || t.includes('pmi') || t.includes('ism')) {
    return 'Weak activity softens USD & supports gold';
  }
  if (t.includes('crude') || t.includes('oil')) return 'Oil moves shift inflation & yield expectations';
  return 'Watch USD (DXY) & US10Y reaction on release';
}

export interface RawCalendarEvent {
  title?: string;
  country?: string;
  date?: string;
  impact?: string;
  forecast?: string;
  previous?: string;
}

export function normalizeMacroCalendar(raw: RawCalendarEvent[]): MacroCalendarEvent[] {
  const out: MacroCalendarEvent[] = [];
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i];
    const title = String(e.title ?? '').trim();
    const country = String(e.country ?? '').trim().toUpperCase();
    const date = String(e.date ?? '').trim();
    if (!title || !date) continue;

    const impactRaw = String(e.impact ?? 'Low');
    const impact: MacroCalendarEvent['impact'] =
      impactRaw === 'High' || impactRaw === 'Medium' || impactRaw === 'Holiday'
        ? impactRaw
        : 'Low';

    // Focus on USD events + major high-impact global central bank / inflation releases
    const isRelevant =
      country === 'USD' ||
      (impact === 'High' && ['EUR', 'GBP', 'JPY', 'CNY'].includes(country));
    if (!isRelevant || impact === 'Holiday') continue;

    const category = classifyGoldNewsCategory(title);
    const ts = Date.parse(date);
    out.push({
      id: `cal-${country}-${i}-${title.slice(0, 12).replace(/[^a-zA-Z0-9]/g, '')}`,
      title,
      country,
      date,
      timestamp: Number.isFinite(ts) ? ts : 0,
      impact,
      forecast: String(e.forecast ?? '').trim(),
      previous: String(e.previous ?? '').trim(),
      category,
      goldSensitivity: getMacroGoldSensitivity(title, category),
    });
  }

  return out.sort((a, b) => a.timestamp - b.timestamp).slice(0, 20);
}

export function computeNewsSentimentScore(items: GoldNewsItem[]): number {
  if (items.length === 0) return 0;
  let total = 0;
  for (const item of items) {
    if (item.goldImpact === 'bullish') total += 1;
    else if (item.goldImpact === 'bearish') total -= 1;
  }
  return Math.round(clamp((total / Math.max(4, items.length)) * 160, -100, 100));
}

/**
 * Evaluates a transparent -100 to +100 Gold Macro Sentiment Score across
 * DXY, US 10Y yields, Silver/Miners, VIX, Crude Oil, live 5-layer DOM, and news tone.
 */
export function computeGoldSentiment(
  gold: GoldAssetQuote | null,
  relatedAssets: GoldAssetQuote[],
  orderBook: GoldOrderBook,
  newsSentimentScore = 0,
): GoldSentimentReport {
  const bySym = new Map(relatedAssets.map((a) => [a.symbol, a]));
  const factors: GoldSentimentFactor[] = [];
  let score = 0;

  const addFactor = (label: string, detail: string, rawPoints: number) => {
    const pts = Math.round(clamp(rawPoints, -25, 25));
    score += pts;
    const direction: MarketBias = pts >= 3 ? 'bullish' : pts <= -3 ? 'bearish' : 'neutral';
    factors.push({ label, detail, points: pts, direction });
  };

  // 1. DXY (inverse driver — biggest FX weight)
  const dxy = bySym.get('DX-Y.NYB');
  if (dxy) {
    addFactor(
      'US Dollar (DXY)',
      `${dxy.changePct >= 0 ? '+' : ''}${dxy.changePct.toFixed(2)}% (inverse)`,
      -dxy.changePct * 35,
    );
  }

  // 2. US 10Y Treasury Yield (inverse real-rate proxy)
  const tnx = bySym.get('^TNX');
  if (tnx) {
    addFactor(
      'US 10Y Yield',
      `${tnx.price.toFixed(2)}% (${tnx.changePct >= 0 ? '+' : ''}${tnx.changePct.toFixed(2)}%)`,
      -tnx.changePct * 12,
    );
  }

  // 3. Silver & Gold Miners confirmation
  const silver = bySym.get('SI=F');
  const gdx = bySym.get('GDX');
  if (silver || gdx) {
    const avg =
      silver && gdx
        ? (silver.changePct + gdx.changePct) / 2
        : (silver?.changePct ?? gdx?.changePct ?? 0);
    addFactor(
      'Silver / Miners',
      `${silver ? `SI ${silver.changePct >= 0 ? '+' : ''}${silver.changePct.toFixed(2)}%` : ''}${silver && gdx ? ' · ' : ''}${gdx ? `GDX ${gdx.changePct >= 0 ? '+' : ''}${gdx.changePct.toFixed(2)}%` : ''}`,
      avg * 8,
    );
  }

  // 4. VIX safe-haven bid
  const vix = bySym.get('^VIX');
  if (vix) {
    addFactor(
      'Risk / VIX',
      `${vix.price.toFixed(1)} (${vix.changePct >= 0 ? '+' : ''}${vix.changePct.toFixed(2)}%)`,
      vix.changePct * 2.5,
    );
  }

  // 5. Crude Oil inflation tailwind
  const oil = bySym.get('CL=F');
  if (oil) {
    addFactor(
      'Crude Oil (Inflation)',
      `${oil.changePct >= 0 ? '+' : ''}${oil.changePct.toFixed(2)}%`,
      oil.changePct * 5,
    );
  }

  // 6. Live multi-layer DOM Order Book Pressure
  const domDelta = orderBook.buyPressurePct - 50;
  const domLayers = orderBook.depthLevels ?? Math.max(orderBook.bids.length, orderBook.asks.length, 5);
  addFactor(
    `${domLayers}-Layer DOM Flow`,
    `${orderBook.buyPressurePct.toFixed(1)}% Bid / ${(100 - orderBook.buyPressurePct).toFixed(1)}% Ask`,
    domDelta * 0.45,
  );

  // 7. Macro News Tone (optional when cached)
  if (newsSentimentScore !== 0) {
    addFactor(
      'Macro News Tone',
      newsSentimentScore > 0 ? 'Net bullish headlines' : 'Net bearish headlines',
      newsSentimentScore * 0.15,
    );
  }

  const finalScore = Math.round(clamp(score, -100, 100));
  const label: MarketBias =
    finalScore >= 18 ? 'bullish' : finalScore <= -18 ? 'bearish' : 'neutral';

  let summary =
    'Mixed macro signals — gold trading between balanced USD/yield flows and safe-haven demand.';
  if (label === 'bullish') {
    summary =
      'Tailwinds dominate — softer dollar/yields, metals confirmation, or bid depth favor gold upside.';
  } else if (label === 'bearish') {
    summary =
      'Headwinds dominate — firmer USD/yields, softer silver/miners, or ask depth pressure gold.';
  }

  const goldPrice = gold?.price ?? orderBook.midPrice ?? 0;
  const goldSilverRatio =
    goldPrice > 0 && silver && silver.price > 0 ? round2(goldPrice / silver.price) : null;
  const inr = bySym.get('INR=X');
  // Estimated Indian MCX parity: 1 troy oz = 31.1035g -> (USD/oz * USD/INR / 31.1035) * 10 * ~1.06 import/GST duty est.
  const estimatedMcxPer10g =
    goldPrice > 0 && inr && inr.price > 0
      ? Math.round(((goldPrice * inr.price) / 31.1035) * 10 * 1.06)
      : null;
  const futuresBasis =
    gold && gold.price > 0 && orderBook.midPrice > 0
      ? round2(gold.price - orderBook.midPrice)
      : null;

  return {
    score: finalScore,
    label,
    summary,
    goldSilverRatio,
    estimatedMcxPer10g,
    futuresBasis,
    factors,
  };
}
