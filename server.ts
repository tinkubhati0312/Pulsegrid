import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { INDEX_SEEDS, STOCK_SEEDS, type IndexSeed, type StockSeed } from './src/data/seedStocks.ts';
import type {
  Candle,
  CryptoAssetSymbol,
  CryptoChartResponse,
  CryptoDeskResponse,
  CryptoInstrumentMode,
  CryptoMarketTicker,
  GoldAssetQuote,
  GoldDeskResponse,
  GoldIntradayPoint,
  GoldNewsItem,
  GoldNewsResponse,
  GoldOrderBook,
  GoldRelationType,
  GoldVenueCode,
  MarketChartResponse,
  MarketCode,
  MarketIndex,
  MarketQuotesResponse,
  Mt5CreateOrderInput,
  Mt5Settings,
  OrderFlowBookLevel,
  OrderFlowInstrumentKey,
  OrderFlowOrderBook,
  OrderFlowResponse,
  OrderFlowTrade,
  StockQuote,
  Timeframe,
  XauUsdChartResponse,
  XauUsdResponse,
  XauUsdSpotQuote,
  XauUsdSpreadProfile,
} from './src/types/market.ts';
import { normalizeOkxXauCandles } from './src/utils/xauusdChart.ts';
import {
  calculateATR,
  calculateEMA,
  calculateRFactor,
  calculateRSI,
  calculateVWAP,
  classifySignal,
  computeIntradayPacedRelVolume,
  round2,
} from './src/utils/indicators.ts';
import {
  buildGoldOrderBook,
  buildOrderBookWithMeta,
  computeGoldSentiment,
  computeNewsSentimentScore,
  normalizeMacroCalendar,
  parseRssItems,
  type RawBookTuple,
  type RawCalendarEvent,
} from './src/utils/goldAnalytics.ts';
import {
  Mt5QueueStore,
  buildMt5ExpertAdvisorMq5,
  sanitizeOriginForMql5,
  type Mt5AckPayload,
  type Mt5HeartbeatPayload,
} from './src/utils/mt5Bridge.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const YAHOO_HOST = 'https://query1.finance.yahoo.com';
const REQUEST_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; LiquidityObserver/1.0)',
  Accept: 'application/json',
};

const VALID_MARKETS = new Set<MarketCode>(['US']);
const VALID_TIMEFRAMES = new Set<Timeframe>(['1m', '5m', '15m', '1H', '1D']);

const TIMEFRAME_QUERY: Record<Timeframe, { interval: string; range: string }> = {
  '1m': { interval: '1m', range: '1d' },
  '5m': { interval: '5m', range: '5d' },
  '15m': { interval: '15m', range: '5d' },
  '1H': { interval: '60m', range: '1mo' },
  '1D': { interval: '1d', range: '6mo' },
};

const STOCK_BY_KEY = new Map<string, StockSeed>();
for (const seed of STOCK_SEEDS) {
  STOCK_BY_KEY.set(`${seed.market}:${seed.symbol}`, seed);
}

interface YahooChartResult {
  meta?: {
    symbol?: string;
    regularMarketPrice?: number;
    chartPreviousClose?: number;
    previousClose?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    regularMarketVolume?: number;
    regularMarketTime?: number;
  };
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      open?: Array<number | null>;
      high?: Array<number | null>;
      low?: Array<number | null>;
      close?: Array<number | null>;
      volume?: Array<number | null>;
    }>;
  };
}

interface YahooChartPayload {
  chart?: {
    result?: YahooChartResult[];
  };
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const quotesCache = new Map<MarketCode, CacheEntry<MarketQuotesResponse>>();
const inFlightQuotes = new Map<MarketCode, Promise<MarketQuotesResponse>>();
const chartCache = new Map<string, CacheEntry<MarketChartResponse>>();
const lastKnownStocks = new Map<string, StockQuote>();
const lastKnownIndices = new Map<string, MarketIndex>();

const QUOTES_TTL_MS = 15_000;
const CHART_TTL_MS = 8_000;
const FETCH_TIMEOUT_MS = 6_000;

async function fetchYahooChart(
  yahooSymbol: string,
  interval: string,
  range: string,
): Promise<YahooChartResult> {
  // Strict allowlist validation on outbound parameters prevents SSRF/path injection
  if (!/^[A-Za-z0-9^.&_-]{1,24}$/.test(yahooSymbol)) {
    throw new Error('Invalid symbol format');
  }
  const encoded = encodeURIComponent(yahooSymbol);
  const url = `${YAHOO_HOST}/v8/finance/chart/${encoded}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: REQUEST_HEADERS,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status}`);
    }
    const payload = (await response.json()) as YahooChartPayload;
    const result = payload?.chart?.result?.[0];
    if (!result || !result.meta) {
      throw new Error('Malformed upstream response');
    }
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

function parseCandles(
  timestamps: number[] | undefined,
  quoteObj:
    | {
        open?: Array<number | null>;
        high?: Array<number | null>;
        low?: Array<number | null>;
        close?: Array<number | null>;
        volume?: Array<number | null>;
      }
    | undefined,
  maxBars: number,
): Candle[] {
  if (!timestamps || !quoteObj) return [];
  const opens = quoteObj.open ?? [];
  const highs = quoteObj.high ?? [];
  const lows = quoteObj.low ?? [];
  const closes = quoteObj.close ?? [];
  const volumes = quoteObj.volume ?? [];

  const candles: Candle[] = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const t = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i];
    if (
      typeof t !== 'number' ||
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c)
    ) {
      continue;
    }
    candles.push({
      time: t,
      open: round2(o),
      high: round2(h),
      low: round2(l),
      close: round2(c),
      volume: typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0,
    });
  }

  return candles.slice(-maxBars);
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      try {
        const value = await worker(items[idx]);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

function buildLiveStock(
  seed: StockSeed,
  result: Awaited<ReturnType<typeof fetchYahooChart>>,
): StockQuote {
  const meta = result.meta!;
  // Keep full 5d 5m history for accurate time-of-day volume pacing, slice 90 bars for UI
  const allCandles = parseCandles(result.timestamp, result.indicators?.quote?.[0], 420);
  const candles = allCandles.slice(-90);
  const lastCandle = allCandles[allCandles.length - 1];

  const price = round2(
    typeof meta.regularMarketPrice === 'number'
      ? meta.regularMarketPrice
      : lastCandle?.close ?? seed.basePrice,
  );

  // Use recent prior-session close when available
  const prevClose = round2(
    typeof meta.previousClose === 'number' && meta.previousClose > 0
      ? meta.previousClose
      : typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : seed.prevClose,
  );

  // Compute day open/high/low/volume using today's session slice across full 5d history
  const dayStart = allCandles.length > 0
    ? (() => {
        const lastDate = new Date(allCandles[allCandles.length - 1].time * 1000).toDateString();
        let idx = allCandles.length - 1;
        while (idx > 0 && new Date(allCandles[idx - 1].time * 1000).toDateString() === lastDate) {
          idx -= 1;
        }
        return idx;
      })()
    : 0;
  const sessionCandles = allCandles.slice(dayStart);
  const priorCandles = allCandles.slice(0, dayStart);

  const open = round2(sessionCandles[0]?.open ?? lastCandle?.open ?? price);
  let sessionHigh = price;
  let sessionLow = price;
  let sessionVol = 0;
  for (const c of sessionCandles) {
    if (c.high > sessionHigh) sessionHigh = c.high;
    if (c.low < sessionLow) sessionLow = c.low;
    sessionVol += c.volume;
  }

  const high = round2(
    typeof meta.regularMarketDayHigh === 'number' && meta.regularMarketDayHigh > 0
      ? meta.regularMarketDayHigh
      : sessionHigh,
  );
  const low = round2(
    typeof meta.regularMarketDayLow === 'number' && meta.regularMarketDayLow > 0
      ? meta.regularMarketDayLow
      : sessionLow,
  );
  const volume =
    typeof meta.regularMarketVolume === 'number' && meta.regularMarketVolume > 0
      ? Math.round(meta.regularMarketVolume)
      : sessionVol;

  const change = round2(price - prevClose);
  const changePct = round2(prevClose > 0 ? (change / prevClose) * 100 : 0);

  // Time-of-day paced relative volume so morning sessions match TradeFinder R-Vol
  const avgDailyVol =
    priorCandles.length >= 20
      ? (() => {
          const dailyTotals = new Map<string, number>();
          for (const c of priorCandles) {
            const key = new Date(c.time * 1000).toDateString();
            dailyTotals.set(key, (dailyTotals.get(key) ?? 0) + c.volume);
          }
          const vals = Array.from(dailyTotals.values()).filter((v) => v > 0);
          return vals.length > 0
            ? vals.reduce((sum, v) => sum + v, 0) / vals.length
            : seed.avgVolume;
        })()
      : seed.avgVolume;

  const relVolume = computeIntradayPacedRelVolume(
    sessionCandles,
    priorCandles,
    volume,
    avgDailyVol,
  );

  const closes = candles.map((c) => c.close);
  const vwapSeries = calculateVWAP(sessionCandles.length >= 2 ? sessionCandles : candles);
  const vwap = round2(vwapSeries[vwapSeries.length - 1] ?? price);
  const vwapDiffPct = round2(vwap > 0 ? ((price - vwap) / vwap) * 100 : 0);

  const ema20Series = calculateEMA(closes, 20);
  const ema50Series = calculateEMA(closes, 50);
  const ema20 = round2(ema20Series[ema20Series.length - 1] ?? price);
  const ema50 = round2(ema50Series[ema50Series.length - 1] ?? price);

  const rsiSeries = calculateRSI(closes, 14);
  const rsi = round2(rsiSeries[rsiSeries.length - 1] ?? 50);
  const atr = calculateATR(candles, 14);
  const rFactor = calculateRFactor(relVolume, changePct, rsi);
  const signal = classifySignal({ changePct, relVolume, rsi, vwapDiffPct });

  const prevStored = lastKnownStocks.get(`${seed.market}:${seed.symbol}`);
  const tickDir: StockQuote['tickDir'] = prevStored
    ? price > prevStored.price
      ? 'up'
      : price < prevStored.price
        ? 'down'
        : 'flat'
    : 'flat';
  const tickSeq = (prevStored?.tickSeq ?? 0) + (tickDir !== 'flat' ? 1 : 0);

  const quote: StockQuote = {
    symbol: seed.symbol,
    name: seed.name,
    market: seed.market,
    sector: seed.sector,
    price,
    prevClose,
    open,
    high,
    low,
    change,
    changePct,
    volume,
    avgVolume: Math.round(avgDailyVol),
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
    // Trim bulk quote payload for 200+ stock speed; LiveChart fetches full history via /api/market/chart
    candles: candles.slice(-20),
    sparkline: closes.slice(-28),
  };

  lastKnownStocks.set(`${seed.market}:${seed.symbol}`, quote);
  return quote;
}

function buildLiveIndex(
  seed: IndexSeed,
  result: Awaited<ReturnType<typeof fetchYahooChart>>,
): MarketIndex {
  const meta = result.meta!;
  const value = round2(
    typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : seed.value,
  );
  const prevClose = round2(
    typeof meta.previousClose === 'number' && meta.previousClose > 0
      ? meta.previousClose
      : typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : seed.prevClose,
  );
  const change = round2(value - prevClose);
  const changePct = round2(prevClose > 0 ? (change / prevClose) * 100 : 0);
  const prevStored = lastKnownIndices.get(seed.id);
  const tickDir: MarketIndex['tickDir'] = prevStored
    ? value > prevStored.value
      ? 'up'
      : value < prevStored.value
        ? 'down'
        : 'flat'
    : 'flat';

  const indexObj: MarketIndex = {
    id: seed.id,
    name: seed.name,
    market: seed.market,
    value,
    prevClose,
    change,
    changePct,
    tickDir,
  };
  lastKnownIndices.set(seed.id, indexObj);
  return indexObj;
}

const app = express();
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '64kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/market/quotes', async (req, res) => {
  const rawMarket = String(req.query.market ?? 'US').toUpperCase() as MarketCode;
  if (!VALID_MARKETS.has(rawMarket)) {
    res.status(400).json({ error: 'Invalid market parameter. Use US.' });
    return;
  }

  const cached = quotesCache.get(rawMarket);
  const forceRefresh = req.query.force === '1';
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    res.json(cached.data);
    return;
  }

  // Share a single in-flight batch fetch across concurrent requests
  let pending = !forceRefresh ? inFlightQuotes.get(rawMarket) : undefined;
  if (!pending) {
    pending = (async (): Promise<MarketQuotesResponse> => {
      const targetStocks = STOCK_SEEDS.filter((s) => s.market === rawMarket);
      const targetIndices = INDEX_SEEDS.filter((i) => i.market === rawMarket);

      let latestExchangeTime: number | null = null;
      let failedCount = 0;

      const [stockResults, indexResults] = await Promise.all([
        runWithConcurrency(targetStocks, 20, async (seed) => {
          const data = await fetchYahooChart(seed.yahooSymbol, '5m', '5d');
          const mt = data.meta?.regularMarketTime;
          if (typeof mt === 'number' && (latestExchangeTime === null || mt > latestExchangeTime)) {
            latestExchangeTime = mt;
          }
          return buildLiveStock(seed, data);
        }),
        runWithConcurrency(targetIndices, 4, async (seed) => {
          const data = await fetchYahooChart(seed.yahooSymbol, '5m', '1d');
          return buildLiveIndex(seed, data);
        }),
      ]);

      const stocks: StockQuote[] = [];
      stockResults.forEach((r, idx) => {
        if (r.status === 'fulfilled') {
          stocks.push(r.value);
        } else {
          failedCount += 1;
          const fallback = lastKnownStocks.get(`${rawMarket}:${targetStocks[idx].symbol}`);
          if (fallback) stocks.push(fallback);
        }
      });

      const indices: MarketIndex[] = [];
      indexResults.forEach((r, idx) => {
        if (r.status === 'fulfilled') {
          indices.push(r.value);
        } else {
          failedCount += 1;
          const fallback = lastKnownIndices.get(targetIndices[idx].id);
          if (fallback) indices.push(fallback);
        }
      });

      if (stocks.length === 0) {
        throw new Error('Unable to fetch live quotes from market data provider.');
      }

      const payload: MarketQuotesResponse = {
        market: rawMarket,
        source: 'yahoo_finance',
        fetchedAt: Date.now(),
        exchangeTime: latestExchangeTime,
        partial: failedCount > 0,
        failedCount,
        indices,
        stocks,
      };

      quotesCache.set(rawMarket, {
        data: payload,
        expiresAt: Date.now() + QUOTES_TTL_MS,
      });

      return payload;
    })();

    inFlightQuotes.set(rawMarket, pending);
    pending.finally(() => {
      if (inFlightQuotes.get(rawMarket) === pending) {
        inFlightQuotes.delete(rawMarket);
      }
    });
  }

  try {
    const payload = await pending;
    res.json(payload);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to fetch live quotes from market data provider.',
    });
  }
});

app.get('/api/market/chart', async (req, res) => {
  const rawMarket = String(req.query.market ?? 'US').toUpperCase() as MarketCode;
  const rawSymbol = String(req.query.symbol ?? '').toUpperCase().trim();
  const rawTimeframe = String(req.query.timeframe ?? '5m') as Timeframe;

  if (!VALID_MARKETS.has(rawMarket)) {
    res.status(400).json({ error: 'Invalid market parameter.' });
    return;
  }
  if (!VALID_TIMEFRAMES.has(rawTimeframe)) {
    res.status(400).json({ error: 'Invalid timeframe parameter.' });
    return;
  }

  const seed = STOCK_BY_KEY.get(`${rawMarket}:${rawSymbol}`);
  if (!seed) {
    res.status(404).json({ error: 'Symbol not found in market catalog.' });
    return;
  }

  const cacheKey = `${rawMarket}:${rawSymbol}:${rawTimeframe}`;
  const cached = chartCache.get(cacheKey);
  if (req.query.force !== '1' && cached && cached.expiresAt > Date.now()) {
    res.json(cached.data);
    return;
  }

  try {
    const query = TIMEFRAME_QUERY[rawTimeframe];
    const result = await fetchYahooChart(seed.yahooSymbol, query.interval, query.range);
    const candles = parseCandles(result.timestamp, result.indicators?.quote?.[0], 96);
    const meta = result.meta!;
    const lastClose = candles[candles.length - 1]?.close ?? seed.basePrice;
    const price = round2(
      typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : lastClose,
    );
    const prevClose = round2(
      typeof meta.previousClose === 'number' && meta.previousClose > 0
        ? meta.previousClose
        : typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
          ? meta.chartPreviousClose
          : seed.prevClose,
    );

    const payload: MarketChartResponse = {
      symbol: seed.symbol,
      market: seed.market,
      timeframe: rawTimeframe,
      source: 'yahoo_finance',
      fetchedAt: Date.now(),
      exchangeTime: typeof meta.regularMarketTime === 'number' ? meta.regularMarketTime : null,
      candles,
      price,
      prevClose,
    };

    chartCache.set(cacheKey, {
      data: payload,
      expiresAt: Date.now() + CHART_TTL_MS,
    });

    res.json(payload);
  } catch {
    if (cached) {
      res.json(cached.data);
      return;
    }
    res.json({
      symbol: seed.symbol,
      market: seed.market,
      timeframe: rawTimeframe,
      source: 'yahoo_finance',
      fetchedAt: Date.now(),
      exchangeTime: null,
      candles: [],
      price: seed.basePrice,
      prevClose: seed.prevClose,
    } satisfies MarketChartResponse);
  }
});

// ---- Forex Gold Futures, 5-Layer Order Book, Macro Sentiment & News ----
interface GoldAssetConfig {
  symbol: string;
  label: string;
  shortLabel: string;
  unit: string;
  relation: GoldRelationType;
}

const GOLD_PRIMARY_CONFIG: GoldAssetConfig = {
  symbol: 'GC=F',
  label: 'COMEX Gold Futures',
  shortLabel: 'Gold Fut',
  unit: '$',
  relation: 'positive',
};

const GOLD_RELATED_CONFIGS: GoldAssetConfig[] = [
  { symbol: 'DX-Y.NYB', label: 'US Dollar Index', shortLabel: 'DXY', unit: '', relation: 'inverse' },
  { symbol: '^TNX', label: 'US 10Y Treasury Yield', shortLabel: 'US10Y', unit: '%', relation: 'inverse' },
  { symbol: 'SI=F', label: 'COMEX Silver Futures', shortLabel: 'Silver', unit: '$', relation: 'positive' },
  { symbol: 'GDX', label: 'Gold Miners ETF', shortLabel: 'GDX', unit: '$', relation: 'positive' },
  { symbol: '^VIX', label: 'CBOE Volatility Index', shortLabel: 'VIX', unit: '', relation: 'safe_haven' },
  { symbol: 'CL=F', label: 'WTI Crude Oil', shortLabel: 'WTI Oil', unit: '$', relation: 'inflation' },
  { symbol: 'EURUSD=X', label: 'EUR / USD', shortLabel: 'EURUSD', unit: '', relation: 'positive' },
  { symbol: '^GSPC', label: 'S&P 500 Index', shortLabel: 'SPX', unit: '', relation: 'inverse' },
];

const GOLD_ASSETS_TTL_MS = 20_000;
const GOLD_DOM_TTL_MS = 4_000;
const GOLD_NEWS_TTL_MS = 180_000;
const XAU_SPOT_TTL_MS = 3_000;
const XAU_CANDLES_TTL_MS = 20_000;
const OKX_XAU_CT_VAL = 0.001; // 1 OKX XAU-USDT-SWAP contract = 0.001 troy oz

let goldAssetsCache: {
  expiresAt: number;
  gold: GoldAssetQuote | null;
  candles: GoldIntradayPoint[];
  related: GoldAssetQuote[];
  partial: boolean;
} | null = null;
const goldDomCache = new Map<GoldVenueCode, { expiresAt: number; book: GoldOrderBook }>();
let goldNewsCache: { expiresAt: number; data: GoldNewsResponse } | null = null;
let xauSpotCache: { expiresAt: number; spot: XauUsdSpotQuote } | null = null;
let xauCandlesCache: { expiresAt: number; candles: GoldIntradayPoint[] } | null = null;
const xauOhlcvCache = new Map<Timeframe, { expiresAt: number; candles: Candle[] }>();

function inferGoldImpact(relation: GoldRelationType, changePct: number): 'bullish' | 'bearish' | 'neutral' {
  if (Math.abs(changePct) < 0.08) return 'neutral';
  if (relation === 'inverse') return changePct < 0 ? 'bullish' : 'bearish';
  if (relation === 'positive' || relation === 'safe_haven' || relation === 'inflation') {
    return changePct > 0 ? 'bullish' : 'bearish';
  }
  return 'neutral';
}

interface YahooGoldChartPayload {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

async function fetchYahooGoldAsset(
  cfg: GoldAssetConfig,
  withCandles = false,
): Promise<{ quote: GoldAssetQuote; candles: GoldIntradayPoint[] }> {
  const url = `${YAHOO_HOST}/v8/finance/chart/${encodeURIComponent(cfg.symbol)}?interval=5m&range=1d`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!r.ok) {
    throw new Error(`Yahoo ${cfg.symbol} returned HTTP ${r.status}`);
  }
  const payload = (await r.json()) as YahooGoldChartPayload;
  const result = payload.chart?.result?.[0];
  const meta = result?.meta;
  const price = Number(meta?.regularMarketPrice ?? 0);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`Invalid price for ${cfg.symbol}`);
  }
  const prevCloseRaw = Number(meta?.chartPreviousClose ?? meta?.previousClose ?? price);
  const prevClose = Number.isFinite(prevCloseRaw) && prevCloseRaw > 0 ? prevCloseRaw : price;
  const change = round2(price - prevClose);
  const changePct = prevClose > 0 ? round2(((price - prevClose) / prevClose) * 100) : 0;

  const tsArr = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const candles: GoldIntradayPoint[] = [];
  const validCloses: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
      validCloses.push(c);
      if (withCandles && typeof tsArr[i] === 'number') {
        candles.push({ time: tsArr[i], price: round2(c) });
      }
    }
  }
  const step = Math.max(1, Math.floor(validCloses.length / 24));
  const sparkline = validCloses.filter((_, idx) => idx % step === 0).slice(-24);
  const dayHigh = Number(meta?.regularMarketDayHigh ?? Math.max(...validCloses, price));
  const dayLow = Number(meta?.regularMarketDayLow ?? Math.min(...validCloses, price));

  return {
    quote: {
      symbol: cfg.symbol,
      label: cfg.label,
      shortLabel: cfg.shortLabel,
      price,
      prevClose,
      change,
      changePct,
      dayHigh: Number.isFinite(dayHigh) ? dayHigh : price,
      dayLow: Number.isFinite(dayLow) ? dayLow : price,
      unit: cfg.unit,
      relation: cfg.relation,
      goldImpact: inferGoldImpact(cfg.relation, changePct),
      sparkline,
    },
    candles,
  };
}

async function fetchLiveGoldOrderBook(
  venue: GoldVenueCode,
  maxLevels = 5,
): Promise<GoldOrderBook> {
  if (venue === 'okx_xau') {
    const sz = Math.max(5, Math.min(20, Math.round(maxLevels)));
    const r = await fetch(
      `https://www.okx.com/api/v5/market/books?instId=XAU-USDT-SWAP&sz=${sz}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!r.ok) throw new Error(`OKX XAU depth HTTP ${r.status}`);
    const d = (await r.json()) as {
      data?: Array<{ bids?: string[][]; asks?: string[][] }>;
    };
    const top = d.data?.[0];
    const bids: RawBookTuple[] = (top?.bids ?? []).map((row) => ({
      price: Number(row[0]),
      qty: Number(row[1]) * OKX_XAU_CT_VAL,
      orderCount: Number.isFinite(Number(row[3])) ? Number(row[3]) : null,
    }));
    const asks: RawBookTuple[] = (top?.asks ?? []).map((row) => ({
      price: Number(row[0]),
      qty: Number(row[1]) * OKX_XAU_CT_VAL,
      orderCount: Number.isFinite(Number(row[3])) ? Number(row[3]) : null,
    }));
    return buildGoldOrderBook('okx_xau', bids, asks, Date.now(), sz);
  }

  if (venue === 'binance') {
    const lim = Math.max(5, Math.min(10, Math.round(maxLevels)));
    const r = await fetch(
      `https://data-api.binance.vision/api/v3/depth?symbol=PAXGUSDT&limit=${lim}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!r.ok) throw new Error(`Binance depth HTTP ${r.status}`);
    const d = (await r.json()) as { bids?: [string, string][]; asks?: [string, string][] };
    const bids: RawBookTuple[] = (d.bids ?? []).map(([p, q]) => ({
      price: Number(p),
      qty: Number(q),
    }));
    const asks: RawBookTuple[] = (d.asks ?? []).map(([p, q]) => ({
      price: Number(p),
      qty: Number(q),
    }));
    return buildGoldOrderBook('binance', bids, asks, Date.now(), lim);
  }

  if (venue === 'kraken') {
    const cnt = Math.max(5, Math.min(10, Math.round(maxLevels)));
    const r = await fetch(
      `https://api.kraken.com/0/public/Depth?pair=PAXGUSD&count=${cnt}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!r.ok) throw new Error(`Kraken depth HTTP ${r.status}`);
    const d = (await r.json()) as {
      result?: Record<string, { bids?: [string, string, number][]; asks?: [string, string, number][] }>;
    };
    const pairKey = Object.keys(d.result ?? {})[0];
    const book = pairKey ? d.result?.[pairKey] : undefined;
    const bids: RawBookTuple[] = (book?.bids ?? []).map(([p, q]) => ({
      price: Number(p),
      qty: Number(q),
    }));
    const asks: RawBookTuple[] = (book?.asks ?? []).map(([p, q]) => ({
      price: Number(p),
      qty: Number(q),
    }));
    return buildGoldOrderBook('kraken', bids, asks, Date.now(), cnt);
  }

  // OKX XAUT-USDT (Tether Gold 1:1 physical gold spot)
  const sz = Math.max(5, Math.min(10, Math.round(maxLevels)));
  const r = await fetch(
    `https://www.okx.com/api/v5/market/books?instId=XAUT-USDT&sz=${sz}`,
    { signal: AbortSignal.timeout(5000) },
  );
  if (!r.ok) throw new Error(`OKX depth HTTP ${r.status}`);
  const d = (await r.json()) as {
    data?: Array<{ bids?: string[][]; asks?: string[][] }>;
  };
  const top = d.data?.[0];
  const bids: RawBookTuple[] = (top?.bids ?? []).map((row) => ({
    price: Number(row[0]),
    qty: Number(row[1]),
    orderCount: Number.isFinite(Number(row[3])) ? Number(row[3]) : null,
  }));
  const asks: RawBookTuple[] = (top?.asks ?? []).map((row) => ({
    price: Number(row[0]),
    qty: Number(row[1]),
    orderCount: Number.isFinite(Number(row[3])) ? Number(row[3]) : null,
  }));
  return buildGoldOrderBook('okx', bids, asks, Date.now(), sz);
}

interface SwissquoteEntry {
  topo?: {
    platform?: string;
    server?: string;
  };
  spreadProfilePrices?: Array<{
    spreadProfile?: string;
    bid?: number;
    ask?: number;
  }>;
  ts?: number;
}

interface OkxTickerPayload {
  data?: Array<{
    last?: string;
    bidPx?: string;
    askPx?: string;
    open24h?: string;
    high24h?: string;
    low24h?: string;
    volCcy24h?: string;
    sodUtc0?: string;
    ts?: string;
  }>;
}

async function fetchXauUsdSpotQuote(force = false): Promise<XauUsdSpotQuote | null> {
  const now = Date.now();
  if (!force && xauSpotCache && xauSpotCache.expiresAt > now) {
    return xauSpotCache.spot;
  }

  const [sqRes, okxRes] = await Promise.allSettled([
    fetch('https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD', {
      signal: AbortSignal.timeout(4500),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`Swissquote HTTP ${r.status}`);
      return (await r.json()) as SwissquoteEntry[];
    }),
    fetch('https://www.okx.com/api/v5/market/ticker?instId=XAU-USDT-SWAP', {
      signal: AbortSignal.timeout(4500),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`OKX ticker HTTP ${r.status}`);
      return (await r.json()) as OkxTickerPayload;
    }),
  ]);

  const ticker = okxRes.status === 'fulfilled' ? okxRes.value.data?.[0] : undefined;
  const profilesByName = new Map<string, XauUsdSpreadProfile>();
  let sqTs = 0;

  if (sqRes.status === 'fulfilled' && Array.isArray(sqRes.value)) {
    ingestSwissquoteSpotSnapshot(sqRes.value);
    for (const entry of sqRes.value) {
      if (typeof entry.ts === 'number' && entry.ts > sqTs) sqTs = entry.ts;
      for (const p of entry.spreadProfilePrices ?? []) {
        const name = String(p.spreadProfile ?? '').toLowerCase().trim();
        const bid = Number(p.bid ?? 0);
        const ask = Number(p.ask ?? 0);
        if (!name || !Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) {
          continue;
        }
        const spread = round2(ask - bid);
        const mid = (bid + ask) / 2;
        const spreadBps = mid > 0 ? round2((spread / mid) * 10_000) : 0;
        const prev = profilesByName.get(name);
        if (!prev || spread < prev.spread) {
          profilesByName.set(name, {
            profile: name,
            bid: round2(bid),
            ask: round2(ask),
            spread,
            spreadBps,
          });
        }
      }
    }
  }

  const order = ['elite', 'prime', 'premium', 'standard'];
  const profiles = Array.from(profilesByName.values()).sort((a, b) => {
    const ia = order.indexOf(a.profile);
    const ib = order.indexOf(b.profile);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const bestProfile = profiles[0] ?? null;
  const tkLast = Number(ticker?.last ?? 0);
  const tkBid = Number(ticker?.bidPx ?? 0);
  const tkAsk = Number(ticker?.askPx ?? 0);
  const open24h = Number(ticker?.open24h ?? 0);
  const high24h = Number(ticker?.high24h ?? 0);
  const low24h = Number(ticker?.low24h ?? 0);
  const volCcy24h = Number(ticker?.volCcy24h ?? 0);
  const sodUtc0 = Number(ticker?.sodUtc0 ?? 0);

  let bid = bestProfile?.bid ?? tkBid;
  let ask = bestProfile?.ask ?? tkAsk;
  if (!(bid > 0) || !(ask >= bid)) {
    return xauSpotCache?.spot ?? null;
  }
  const price = round2((bid + ask) / 2);
  const spread = round2(ask - bid);
  const spreadBps = price > 0 ? round2((spread / price) * 10_000) : 0;

  // Use Swissquote basis-adjusted day open/high/low when available so change % stays honest
  const refOpen =
    sodUtc0 > 0
      ? sodUtc0
      : open24h > 0
        ? open24h
        : tkLast > 0
          ? tkLast
          : price;
  const change = round2(price - refOpen);
  const changePct = refOpen > 0 ? round2((change / refOpen) * 100) : 0;
  const basisDelta = tkLast > 0 ? price - tkLast : 0;
  const dayHigh = round2(high24h > 0 ? Math.max(price, high24h + basisDelta) : price);
  const dayLow = round2(low24h > 0 ? Math.min(price, low24h + basisDelta) : price);

  const spot: XauUsdSpotQuote = {
    symbol: 'XAUUSD',
    source: bestProfile ? 'swissquote' : 'okx_perp',
    price,
    bid: round2(bid),
    ask: round2(ask),
    spread,
    spreadBps,
    prevClose: round2(refOpen),
    open24h: round2(open24h > 0 ? open24h : refOpen),
    dayHigh,
    dayLow,
    change,
    changePct,
    volume24hOz: Number.isFinite(volCcy24h) && volCcy24h > 0 ? Math.round(volCcy24h) : 0,
    updatedAt: sqTs > 0 ? sqTs : Date.now(),
    profiles,
  };

  xauSpotCache = { expiresAt: Date.now() + XAU_SPOT_TTL_MS, spot };
  return spot;
}

async function fetchXauUsdOhlcvCandles(
  timeframe: Timeframe,
  force = false,
): Promise<Candle[]> {
  const now = Date.now();
  const cached = xauOhlcvCache.get(timeframe);
  if (!force && cached && cached.expiresAt > now) {
    return cached.candles;
  }
  const ttlMs = timeframe === '1m' ? 5_000 : timeframe === '5m' ? 10_000 : 20_000;
  const r = await fetch(
    `https://www.okx.com/api/v5/market/candles?instId=XAU-USDT-SWAP&bar=${encodeURIComponent(timeframe)}&limit=120`,
    { signal: AbortSignal.timeout(5500) },
  );
  if (!r.ok) {
    return cached?.candles ?? [];
  }
  const payload = (await r.json()) as { data?: string[][] };
  const candles = normalizeOkxXauCandles(Array.isArray(payload.data) ? payload.data : [], 120);
  if (candles.length > 0) {
    xauOhlcvCache.set(timeframe, { expiresAt: Date.now() + ttlMs, candles });
  }
  return candles;
}

async function fetchXauUsdCandles(force = false): Promise<GoldIntradayPoint[]> {
  const now = Date.now();
  if (!force && xauCandlesCache && xauCandlesCache.expiresAt > now) {
    return xauCandlesCache.candles;
  }
  const r = await fetch(
    'https://www.okx.com/api/v5/market/candles?instId=XAU-USDT-SWAP&bar=5m&limit=72',
    { signal: AbortSignal.timeout(5000) },
  );
  if (!r.ok) {
    return xauCandlesCache?.candles ?? [];
  }
  const payload = (await r.json()) as { data?: string[][] };
  const rows = Array.isArray(payload.data) ? payload.data : [];
  const candles: GoldIntradayPoint[] = rows
    .map((row) => ({
      time: Math.floor(Number(row[0]) / 1000),
      price: round2(Number(row[4])),
    }))
    .filter((pt) => Number.isFinite(pt.time) && pt.time > 0 && Number.isFinite(pt.price) && pt.price > 0)
    .sort((a, b) => a.time - b.time);

  if (candles.length > 0) {
    xauCandlesCache = { expiresAt: Date.now() + XAU_CANDLES_TTL_MS, candles };
  }
  return candles;
}

async function getGoldAssetsCached(force = false) {
  const now = Date.now();
  if (!force && goldAssetsCache && goldAssetsCache.expiresAt > now) {
    return goldAssetsCache;
  }
  const [primaryRes, ...relRes] = await Promise.allSettled([
    fetchYahooGoldAsset(GOLD_PRIMARY_CONFIG, true),
    ...GOLD_RELATED_CONFIGS.map((cfg) => fetchYahooGoldAsset(cfg, false)),
  ]);
  const gold = primaryRes.status === 'fulfilled' ? primaryRes.value.quote : null;
  const candles = primaryRes.status === 'fulfilled' ? primaryRes.value.candles : [];
  const related: GoldAssetQuote[] = [];
  let failed = primaryRes.status === 'rejected' ? 1 : 0;
  for (const r of relRes) {
    if (r.status === 'fulfilled') related.push(r.value.quote);
    else failed++;
  }
  const next = {
    expiresAt: Date.now() + GOLD_ASSETS_TTL_MS,
    gold,
    candles,
    related,
    partial: failed > 0,
  };
  goldAssetsCache = next;
  return next;
}

app.get('/api/market/gold', async (req, res) => {
  const rawVenue = String(req.query.venue ?? 'binance').toLowerCase().trim();
  const venue: GoldVenueCode =
    rawVenue === 'kraken' || rawVenue === 'okx' || rawVenue === 'okx_xau'
      ? rawVenue
      : 'binance';
  const force = req.query.force === '1';
  const now = Date.now();
  const maxLevels = venue === 'okx_xau' ? 10 : 5;

  try {
    const assetsPromise = getGoldAssetsCached(force);
    const cachedBook = goldDomCache.get(venue);
    const bookPromise =
      !force && cachedBook && cachedBook.expiresAt > now
        ? Promise.resolve(cachedBook.book)
        : fetchLiveGoldOrderBook(venue, maxLevels)
            .then((book) => {
              goldDomCache.set(venue, { expiresAt: Date.now() + GOLD_DOM_TTL_MS, book });
              return book;
            })
            .catch(() => cachedBook?.book ?? buildGoldOrderBook(venue, [], [], Date.now(), maxLevels));
    const spotPromise = fetchXauUsdSpotQuote(false).catch(() => xauSpotCache?.spot ?? null);

    const [assets, orderBook, xauSpot] = await Promise.all([assetsPromise, bookPromise, spotPromise]);
    const newsScore = goldNewsCache?.data.newsSentimentScore ?? 0;
    const sentiment = computeGoldSentiment(assets.gold, assets.related, orderBook, newsScore);

    res.json({
      source: 'yahoo_finance+live_book',
      fetchedAt: Date.now(),
      gold: assets.gold,
      xauSpot,
      goldCandles: assets.candles,
      orderBook,
      relatedAssets: assets.related,
      sentiment,
      partial: assets.partial,
    } satisfies GoldDeskResponse);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load gold market data.',
    });
  }
});

app.get('/api/market/xauusd', async (req, res) => {
  const rawVenue = String(req.query.venue ?? 'okx_xau').toLowerCase().trim();
  const venue: GoldVenueCode =
    rawVenue === 'kraken' || rawVenue === 'okx' || rawVenue === 'binance'
      ? rawVenue
      : 'okx_xau';
  const force = req.query.force === '1';
  const now = Date.now();
  const maxLevels = venue === 'okx_xau' ? 10 : 5;

  try {
    const cachedBook = goldDomCache.get(venue);
    const bookPromise =
      !force && cachedBook && cachedBook.expiresAt > now
        ? Promise.resolve(cachedBook.book)
        : fetchLiveGoldOrderBook(venue, maxLevels)
            .then((book) => {
              goldDomCache.set(venue, { expiresAt: Date.now() + GOLD_DOM_TTL_MS, book });
              return book;
            })
            .catch(() => cachedBook?.book ?? buildGoldOrderBook(venue, [], [], Date.now(), maxLevels));

    const [spot, candles, orderBook, assets] = await Promise.all([
      fetchXauUsdSpotQuote(force).catch(() => xauSpotCache?.spot ?? null),
      fetchXauUsdCandles(force).catch(() => xauCandlesCache?.candles ?? []),
      bookPromise,
      getGoldAssetsCached(false).catch(() => ({
        expiresAt: 0,
        gold: null,
        candles: [],
        related: [] as GoldAssetQuote[],
        partial: true,
      })),
    ]);

    const spotAsGoldQuote: GoldAssetQuote | null = spot
      ? {
          symbol: 'XAUUSD',
          label: 'Spot Gold / US Dollar',
          shortLabel: 'XAU/USD',
          price: spot.price,
          prevClose: spot.prevClose,
          change: spot.change,
          changePct: spot.changePct,
          dayHigh: spot.dayHigh,
          dayLow: spot.dayLow,
          unit: '$',
          relation: 'positive',
          goldImpact: spot.changePct > 0.08 ? 'bullish' : spot.changePct < -0.08 ? 'bearish' : 'neutral',
          sparkline: candles.slice(-24).map((c) => c.price),
        }
      : null;

    const newsScore = goldNewsCache?.data.newsSentimentScore ?? 0;
    const sentiment = computeGoldSentiment(spotAsGoldQuote ?? assets.gold, assets.related, orderBook, newsScore);
    const futuresPrice = assets.gold?.price ?? null;
    const basisVsFutures =
      spot && futuresPrice !== null ? round2(futuresPrice - spot.price) : null;

    res.json({
      source: 'swissquote+okx_dom',
      fetchedAt: Date.now(),
      spot,
      futuresPrice,
      basisVsFutures,
      candles,
      orderBook,
      relatedAssets: assets.related,
      sentiment,
      partial: assets.partial || !spot,
    } satisfies XauUsdResponse);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load XAUUSD spot & DOM data.',
    });
  }
});

app.get('/api/market/xauusd/chart', async (req, res) => {
  const rawTf = String(req.query.tf ?? req.query.timeframe ?? '5m').trim() as Timeframe;
  const timeframe: Timeframe = VALID_TIMEFRAMES.has(rawTf) ? rawTf : '5m';
  const force = req.query.force === '1';

  try {
    const [candles, spot] = await Promise.all([
      fetchXauUsdOhlcvCandles(timeframe, force),
      fetchXauUsdSpotQuote(force).catch(() => xauSpotCache?.spot ?? null),
    ]);
    res.json({
      symbol: 'XAUUSD',
      timeframe,
      source: 'okx_xau_swap',
      fetchedAt: Date.now(),
      candles,
      spot,
    } satisfies XauUsdChartResponse);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load XAU/USD candlestick data.',
    });
  }
});

// ---------- Live BTC & ETH Spot + Perpetual Futures Endpoints ----------

type CryptoKey = 'BTC-SPOT' | 'BTC-FUT' | 'ETH-SPOT' | 'ETH-FUT';

interface CryptoInstMeta {
  key: CryptoKey;
  asset: CryptoAssetSymbol;
  mode: CryptoInstrumentMode;
  instId: string;
  label: string;
  pairLabel: string;
  ctVal: number; // spot = 1 coin, BTC-USDT-SWAP = 0.01 BTC, ETH-USDT-SWAP = 0.1 ETH
}

const CRYPTO_META: Record<CryptoKey, CryptoInstMeta> = {
  'BTC-SPOT': {
    key: 'BTC-SPOT',
    asset: 'BTC',
    mode: 'SPOT',
    instId: 'BTC-USDT',
    label: 'BTC/USDT Spot',
    pairLabel: 'BTC/USDT (Spot)',
    ctVal: 1,
  },
  'BTC-FUT': {
    key: 'BTC-FUT',
    asset: 'BTC',
    mode: 'FUT',
    instId: 'BTC-USDT-SWAP',
    label: 'BTC-PERP Futures',
    pairLabel: 'BTC/USDT Perp (0.01 BTC/ct)',
    ctVal: 0.01,
  },
  'ETH-SPOT': {
    key: 'ETH-SPOT',
    asset: 'ETH',
    mode: 'SPOT',
    instId: 'ETH-USDT',
    label: 'ETH/USDT Spot',
    pairLabel: 'ETH/USDT (Spot)',
    ctVal: 1,
  },
  'ETH-FUT': {
    key: 'ETH-FUT',
    asset: 'ETH',
    mode: 'FUT',
    instId: 'ETH-USDT-SWAP',
    label: 'ETH-PERP Futures',
    pairLabel: 'ETH/USDT Perp (0.1 ETH/ct)',
    ctVal: 0.1,
  },
};

const CRYPTO_DESK_TTL_MS = 4_000;
const CRYPTO_CANDLES_TTL_MS = 20_000;
const CRYPTO_META_TTL_MS = 30_000;
let cryptoDeskCache: { expiresAt: number; data: CryptoDeskResponse } | null = null;
const cryptoChartCache = new Map<string, { expiresAt: number; candles: Candle[] }>();
const cryptoBookCache = new Map<string, GoldOrderBook>();
let cryptoFundOiCache: {
  expiresAt: number;
  btcFunding?: { fundingRatePct?: number; nextFundingTime?: number };
  ethFunding?: { fundingRatePct?: number; nextFundingTime?: number };
  oiMap: Map<string, number>;
} | null = null;

interface OkxCryptoTickerRow {
  instId?: string;
  last?: string;
  bidPx?: string;
  askPx?: string;
  open24h?: string;
  high24h?: string;
  low24h?: string;
  vol24h?: string;
  volCcy24h?: string;
  sodUtc0?: string;
  ts?: string;
}

function buildCryptoTickerFromOkx(
  meta: CryptoInstMeta,
  row: OkxCryptoTickerRow | undefined,
  extras?: { fundingRatePct?: number; nextFundingTime?: number; openInterestUsd?: number },
): CryptoMarketTicker | null {
  if (!row) return null;
  const last = Number(row.last ?? 0);
  const bidRaw = Number(row.bidPx ?? 0);
  const askRaw = Number(row.askPx ?? 0);
  const bid = Number.isFinite(bidRaw) && bidRaw > 0 ? bidRaw : last;
  const ask = Number.isFinite(askRaw) && askRaw >= bid ? askRaw : bid;
  const price = bid > 0 && ask >= bid ? round2((bid + ask) / 2) : round2(last);
  if (!(price > 0)) return null;

  const spread = round2(Math.max(0, ask - bid));
  const spreadBps = price > 0 ? round2((spread / price) * 10_000) : 0;
  const sod = Number(row.sodUtc0 ?? 0);
  const open24hRaw = Number(row.open24h ?? 0);
  const refOpen = sod > 0 ? sod : open24hRaw > 0 ? open24hRaw : price;
  const high24hRaw = Number(row.high24h ?? price);
  const low24hRaw = Number(row.low24h ?? price);
  const change = round2(price - refOpen);
  const changePct = refOpen > 0 ? round2((change / refOpen) * 100) : 0;
  const volBase = Number(row.volCcy24h ?? 0);
  const rawVol = Number(row.vol24h ?? 0);
  const volume24h =
    meta.mode === 'FUT'
      ? Math.round((rawVol > 0 ? rawVol * meta.ctVal : volBase) * 100) / 100
      : Math.round((rawVol > 0 ? rawVol : volBase) * 100) / 100;
  const volume24hUsd = Math.round(volume24h * price);

  return {
    asset: meta.asset,
    mode: meta.mode,
    instId: meta.instId,
    label: meta.label,
    price,
    bid: round2(bid),
    ask: round2(ask),
    spread,
    spreadBps,
    open24h: round2(open24hRaw > 0 ? open24hRaw : refOpen),
    high24h: round2(Math.max(price, Number.isFinite(high24hRaw) && high24hRaw > 0 ? high24hRaw : price)),
    low24h: round2(Math.min(price, Number.isFinite(low24hRaw) && low24hRaw > 0 ? low24hRaw : price)),
    change,
    changePct,
    volume24h,
    volume24hUsd,
    ...(extras?.fundingRatePct !== undefined ? { fundingRatePct: extras.fundingRatePct } : {}),
    ...(extras?.nextFundingTime !== undefined ? { nextFundingTime: extras.nextFundingTime } : {}),
    ...(extras?.openInterestUsd !== undefined ? { openInterestUsd: extras.openInterestUsd } : {}),
    updatedAt: Number(row.ts ?? 0) || Date.now(),
  };
}

async function fetchOkxCryptoBook(meta: CryptoInstMeta, sz = 10): Promise<GoldOrderBook> {
  const prev = cryptoBookCache.get(meta.instId);
  try {
    const r = await fetch(
      `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(meta.instId)}&sz=${sz}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!r.ok) throw new Error(`OKX book HTTP ${r.status}`);
    const payload = (await r.json()) as {
      code?: string;
      data?: Array<{ bids?: string[][]; asks?: string[][] }>;
    };
    const top = payload.data?.[0];
    const bids: RawBookTuple[] = (top?.bids ?? []).map((row) => ({
      price: Number(row[0]),
      qty: Number(row[1]) * meta.ctVal,
      orderCount: Number.isFinite(Number(row[3])) ? Number(row[3]) : null,
    }));
    const asks: RawBookTuple[] = (top?.asks ?? []).map((row) => ({
      price: Number(row[0]),
      qty: Number(row[1]) * meta.ctVal,
      orderCount: Number.isFinite(Number(row[3])) ? Number(row[3]) : null,
    }));
    if (bids.length > 0 && asks.length > 0) {
      const built = buildOrderBookWithMeta(
        meta.mode === 'FUT' ? 'okx_xau' : 'okx',
        meta.mode === 'FUT' ? `OKX ${meta.asset} Perp` : `OKX ${meta.asset} Spot`,
        meta.pairLabel,
        bids,
        asks,
        Date.now(),
        sz,
      );
      cryptoBookCache.set(meta.instId, built);
      return built;
    }
    if (prev && prev.bids.length > 0 && prev.asks.length > 0) {
      return prev;
    }
  } catch {
    if (prev && prev.bids.length > 0 && prev.asks.length > 0) {
      return prev;
    }
  }
  return buildOrderBookWithMeta(
    meta.mode === 'FUT' ? 'okx_xau' : 'okx',
    meta.mode === 'FUT' ? `OKX ${meta.asset} Perp` : `OKX ${meta.asset} Spot`,
    meta.pairLabel,
    [],
    [],
    Date.now(),
    sz,
  );
}

async function fetchOkxCryptoCandles(
  meta: CryptoInstMeta,
  timeframe: Timeframe,
  limit = 120,
  force = false,
): Promise<Candle[]> {
  const cacheKey = `${meta.instId}:${timeframe}:${limit}`;
  const now = Date.now();
  const cached = cryptoChartCache.get(cacheKey);
  const ttlMs = timeframe === '1m' ? 5_000 : timeframe === '5m' ? 12_000 : CRYPTO_CANDLES_TTL_MS;
  if (!force && cached && cached.expiresAt > now) {
    return cached.candles;
  }
  try {
    const r = await fetch(
      `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(meta.instId)}&bar=${encodeURIComponent(timeframe)}&limit=${limit}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!r.ok) return cached?.candles ?? [];
    const payload = (await r.json()) as { data?: string[][] };
    const candles = normalizeOkxXauCandles(Array.isArray(payload.data) ? payload.data : [], limit);
    if (candles.length > 0) {
      cryptoChartCache.set(cacheKey, { expiresAt: Date.now() + ttlMs, candles });
    }
    return candles.length > 0 ? candles : (cached?.candles ?? []);
  } catch {
    return cached?.candles ?? [];
  }
}

async function fetchOkxSingleTicker(instId: string): Promise<OkxCryptoTickerRow | undefined> {
  try {
    const r = await fetch(
      `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(instId)}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4500) },
    );
    if (!r.ok) return undefined;
    const payload = (await r.json()) as { data?: OkxCryptoTickerRow[] };
    return payload.data?.[0];
  } catch {
    return undefined;
  }
}

async function fetchCryptoFundingAndOi(force = false) {
  const now = Date.now();
  if (!force && cryptoFundOiCache && cryptoFundOiCache.expiresAt > now) {
    return cryptoFundOiCache;
  }
  const [btcFundRes, ethFundRes, swapOiRes] = await Promise.all([
    fetch('https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP', { signal: AbortSignal.timeout(4500) })
      .then((r) => (r.ok ? (r.json() as Promise<{ data?: Array<{ fundingRate?: string; nextFundingTime?: string }> }>) : { data: [] }))
      .catch(() => ({ data: [] })),
    fetch('https://www.okx.com/api/v5/public/funding-rate?instId=ETH-USDT-SWAP', { signal: AbortSignal.timeout(4500) })
      .then((r) => (r.ok ? (r.json() as Promise<{ data?: Array<{ fundingRate?: string; nextFundingTime?: string }> }>) : { data: [] }))
      .catch(() => ({ data: [] })),
    fetch('https://www.okx.com/api/v5/public/open-interest?instType=SWAP', { signal: AbortSignal.timeout(4500) })
      .then((r) => (r.ok ? (r.json() as Promise<{ data?: Array<{ instId?: string; oiUsd?: string }> }>) : { data: [] }))
      .catch(() => ({ data: [] })),
  ]);
  const btcRow = btcFundRes.data?.[0];
  const ethRow = ethFundRes.data?.[0];
  const oiMap = new Map((swapOiRes.data ?? []).map((r) => [r.instId ?? '', Number(r.oiUsd ?? 0)]));
  const next = {
    expiresAt: Date.now() + CRYPTO_META_TTL_MS,
    btcFunding: btcRow
      ? {
          fundingRatePct: btcRow.fundingRate ? Math.round(Number(btcRow.fundingRate) * 100 * 10_000) / 10_000 : cryptoFundOiCache?.btcFunding?.fundingRatePct,
          nextFundingTime: btcRow.nextFundingTime ? Number(btcRow.nextFundingTime) : cryptoFundOiCache?.btcFunding?.nextFundingTime,
        }
      : cryptoFundOiCache?.btcFunding,
    ethFunding: ethRow
      ? {
          fundingRatePct: ethRow.fundingRate ? Math.round(Number(ethRow.fundingRate) * 100 * 10_000) / 10_000 : cryptoFundOiCache?.ethFunding?.fundingRatePct,
          nextFundingTime: ethRow.nextFundingTime ? Number(ethRow.nextFundingTime) : cryptoFundOiCache?.ethFunding?.nextFundingTime,
        }
      : cryptoFundOiCache?.ethFunding,
    oiMap: oiMap.size > 0 ? oiMap : (cryptoFundOiCache?.oiMap ?? new Map<string, number>()),
  };
  cryptoFundOiCache = next;
  return next;
}

async function fetchCryptoDeskLive(force = false): Promise<CryptoDeskResponse> {
  const now = Date.now();
  if (!force && cryptoDeskCache && cryptoDeskCache.expiresAt > now) {
    return cryptoDeskCache.data;
  }

  const prev = cryptoDeskCache?.data ?? null;

  // Step 1: Fetch 4 lightweight single tickers + cached funding/OI (avoids OKX burst rate-limit)
  const [btcSpotRow, btcFutRow, ethSpotRow, ethFutRow, fundOi] = await Promise.all([
    fetchOkxSingleTicker('BTC-USDT'),
    fetchOkxSingleTicker('BTC-USDT-SWAP'),
    fetchOkxSingleTicker('ETH-USDT'),
    fetchOkxSingleTicker('ETH-USDT-SWAP'),
    fetchCryptoFundingAndOi(force),
  ]);

  // Step 2: Fetch BTC 10-layer books, brief pause, then ETH 10-layer books + candles
  const [btcSpotBook, btcFutBook] = await Promise.all([
    fetchOkxCryptoBook(CRYPTO_META['BTC-SPOT'], 10),
    fetchOkxCryptoBook(CRYPTO_META['BTC-FUT'], 10),
  ]);
  await new Promise((resolve) => setTimeout(resolve, 65));
  const [ethSpotBook, ethFutBook, btcSpotCandles, btcFutCandles, ethSpotCandles, ethFutCandles] =
    await Promise.all([
      fetchOkxCryptoBook(CRYPTO_META['ETH-SPOT'], 10),
      fetchOkxCryptoBook(CRYPTO_META['ETH-FUT'], 10),
      fetchOkxCryptoCandles(CRYPTO_META['BTC-SPOT'], '5m', 72, force),
      fetchOkxCryptoCandles(CRYPTO_META['BTC-FUT'], '5m', 72, force),
      fetchOkxCryptoCandles(CRYPTO_META['ETH-SPOT'], '5m', 72, force),
      fetchOkxCryptoCandles(CRYPTO_META['ETH-FUT'], '5m', 72, force),
    ]);

  const btcSpot = buildCryptoTickerFromOkx(CRYPTO_META['BTC-SPOT'], btcSpotRow) ?? prev?.btcSpot ?? null;
  const ethSpot = buildCryptoTickerFromOkx(CRYPTO_META['ETH-SPOT'], ethSpotRow) ?? prev?.ethSpot ?? null;
  const btcFutures =
    buildCryptoTickerFromOkx(CRYPTO_META['BTC-FUT'], btcFutRow, {
      fundingRatePct: fundOi.btcFunding?.fundingRatePct,
      nextFundingTime: fundOi.btcFunding?.nextFundingTime,
      openInterestUsd: fundOi.oiMap.get('BTC-USDT-SWAP')
        ? Math.round(fundOi.oiMap.get('BTC-USDT-SWAP')!)
        : prev?.btcFutures?.openInterestUsd,
    }) ?? prev?.btcFutures ?? null;
  const ethFutures =
    buildCryptoTickerFromOkx(CRYPTO_META['ETH-FUT'], ethFutRow, {
      fundingRatePct: fundOi.ethFunding?.fundingRatePct,
      nextFundingTime: fundOi.ethFunding?.nextFundingTime,
      openInterestUsd: fundOi.oiMap.get('ETH-USDT-SWAP')
        ? Math.round(fundOi.oiMap.get('ETH-USDT-SWAP')!)
        : prev?.ethFutures?.openInterestUsd,
    }) ?? prev?.ethFutures ?? null;

  if (btcSpot && btcFutures) {
    btcFutures.basisUsd = round2(btcFutures.price - btcSpot.price);
    btcFutures.basisPct = btcSpot.price > 0 ? round2((btcFutures.basisUsd / btcSpot.price) * 100) : 0;
  }
  if (ethSpot && ethFutures) {
    ethFutures.basisUsd = round2(ethFutures.price - ethSpot.price);
    ethFutures.basisPct = ethSpot.price > 0 ? round2((ethFutures.basisUsd / ethSpot.price) * 100) : 0;
  }

  const toPts = (arr: Candle[]): GoldIntradayPoint[] =>
    arr.map((c) => ({ time: c.time, price: round2(c.close) }));

  const btcSpotPts = btcSpotCandles.length > 0 ? toPts(btcSpotCandles) : (prev?.candles['BTC-SPOT'] ?? []);
  const btcFutPts = btcFutCandles.length > 0 ? toPts(btcFutCandles) : (prev?.candles['BTC-FUT'] ?? []);
  const ethSpotPts = ethSpotCandles.length > 0 ? toPts(ethSpotCandles) : (prev?.candles['ETH-SPOT'] ?? []);
  const ethFutPts = ethFutCandles.length > 0 ? toPts(ethFutCandles) : (prev?.candles['ETH-FUT'] ?? []);

  const hasPartial = !btcSpot || !btcFutures || !ethSpot || !ethFutures ||
    btcSpotBook.bids.length === 0 || btcFutBook.bids.length === 0 ||
    ethSpotBook.bids.length === 0 || ethFutBook.bids.length === 0;

  const data: CryptoDeskResponse = {
    source: 'okx_crypto',
    fetchedAt: Date.now(),
    btcSpot,
    btcFutures,
    ethSpot,
    ethFutures,
    orderBooks: {
      'BTC-SPOT': btcSpotBook,
      'BTC-FUT': btcFutBook,
      'ETH-SPOT': ethSpotBook,
      'ETH-FUT': ethFutBook,
    },
    candles: {
      'BTC-SPOT': btcSpotPts,
      'BTC-FUT': btcFutPts,
      'ETH-SPOT': ethSpotPts,
      'ETH-FUT': ethFutPts,
    },
    partial: hasPartial,
  };

  cryptoDeskCache = {
    expiresAt: Date.now() + (hasPartial ? 1_200 : CRYPTO_DESK_TTL_MS),
    data,
  };
  return data;
}

app.get('/api/market/crypto', async (req, res) => {
  const force = req.query.force === '1';
  try {
    const data = await fetchCryptoDeskLive(force);
    res.json(data);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load BTC & ETH Spot/Futures data.',
    });
  }
});

app.get('/api/market/crypto/chart', async (req, res) => {
  const asset: CryptoAssetSymbol =
    String(req.query.asset ?? 'BTC').toUpperCase().trim() === 'ETH' ? 'ETH' : 'BTC';
  const mode: CryptoInstrumentMode =
    String(req.query.mode ?? 'FUT').toUpperCase().trim() === 'SPOT' ? 'SPOT' : 'FUT';
  const rawTf = String(req.query.tf ?? req.query.timeframe ?? '5m').trim() as Timeframe;
  const timeframe: Timeframe = VALID_TIMEFRAMES.has(rawTf) ? rawTf : '5m';
  const force = req.query.force === '1';
  const key: CryptoKey = `${asset}-${mode}`;
  const meta = CRYPTO_META[key];

  try {
    const [candles, desk] = await Promise.all([
      fetchOkxCryptoCandles(meta, timeframe, 120, force),
      fetchCryptoDeskLive(false).catch(() => cryptoDeskCache?.data ?? null),
    ]);
    const ticker =
      key === 'BTC-SPOT'
        ? desk?.btcSpot ?? null
        : key === 'BTC-FUT'
          ? desk?.btcFutures ?? null
          : key === 'ETH-SPOT'
            ? desk?.ethSpot ?? null
            : desk?.ethFutures ?? null;

    res.json({
      asset,
      mode,
      instId: meta.instId,
      timeframe,
      source: 'okx_crypto',
      fetchedAt: Date.now(),
      candles,
      ticker,
    } satisfies CryptoChartResponse);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load crypto candlestick data.',
    });
  }
});

// ---------------------------------------------------------------------------
// LIVE ORDER FLOW & FOOTPRINT TICK FEED (OKX REAL TRADES + 20-LEVEL BOOK)
// ---------------------------------------------------------------------------
interface OrderFlowMeta {
  key: OrderFlowInstrumentKey;
  instId: string;
  label: string;
  unit: string;
  contractSize: number; // notional multiplier (e.g. OKX BTC-SWAP = 0.01 BTC/ct, XAU-SWAP = 0.001 oz/ct)
}

const ORDER_FLOW_META: Record<OrderFlowInstrumentKey, OrderFlowMeta> = {
  'BTC-FUT': {
    key: 'BTC-FUT',
    instId: 'BTC-USDT-SWAP',
    label: 'BTC Perp',
    unit: 'ct',
    contractSize: 0.01,
  },
  'ETH-FUT': {
    key: 'ETH-FUT',
    instId: 'ETH-USDT-SWAP',
    label: 'ETH Perp',
    unit: 'ct',
    contractSize: 0.1,
  },
  XAUUSD: {
    key: 'XAUUSD',
    instId: 'XAU/USD',
    label: 'XAU/USD Spot',
    unit: 'ticks',
    contractSize: 1,
  },
  'BTC-SPOT': {
    key: 'BTC-SPOT',
    instId: 'BTC-USDT',
    label: 'BTC Spot',
    unit: 'BTC',
    contractSize: 1,
  },
  'ETH-SPOT': {
    key: 'ETH-SPOT',
    instId: 'ETH-USDT',
    label: 'ETH Spot',
    unit: 'ETH',
    contractSize: 1,
  },
};

const ORDER_FLOW_MAX_BUFFER = 20_000;
const ORDER_FLOW_RESPONSE_SNAPSHOT_MAX = 18_000;
const ORDER_FLOW_TARGET_SPAN_MS = 9.5 * 60_000; // Covers 8+ full live 1m candles on first open
const ORDER_FLOW_MAX_BACKFILL_PAGES = 160;
const ORDER_FLOW_CACHE_TTL_MS = 1800;

interface OrderFlowBufferState {
  trades: OrderFlowTrade[];
  tradeIds: Set<string>;
  backfilled: boolean;
  backfilling: boolean;
  backfillPromise: Promise<void> | null;
  lastClientAccessAt: number;
  lastResponseAt: number;
  cachedResponse: OrderFlowResponse | null;
}

const orderFlowBuffers = new Map<OrderFlowInstrumentKey, OrderFlowBufferState>();

function getOrderFlowBuffer(key: OrderFlowInstrumentKey): OrderFlowBufferState {
  let state = orderFlowBuffers.get(key);
  if (!state) {
    state = {
      trades: [],
      tradeIds: new Set<string>(),
      backfilled: false,
      backfilling: false,
      backfillPromise: null,
      lastClientAccessAt: 0,
      lastResponseAt: 0,
      cachedResponse: null,
    };
    orderFlowBuffers.set(key, state);
  }
  return state;
}

function parseOkxTrades(rawRows: unknown, contractSize: number): OrderFlowTrade[] {
  if (!Array.isArray(rawRows)) return [];
  const parsed: OrderFlowTrade[] = [];
  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = String(r.tradeId ?? '');
    const price = Number(r.px);
    const size = Number(r.sz);
    const ts = Number(r.ts);
    const side = r.side === 'sell' ? 'sell' : r.side === 'buy' ? 'buy' : null;
    if (!id || !side || !Number.isFinite(price) || !Number.isFinite(size) || !Number.isFinite(ts) || price <= 0 || size <= 0) {
      continue;
    }
    parsed.push({
      id,
      price,
      size,
      side,
      ts,
      notional: price * size * contractSize,
    });
  }
  return parsed;
}

function mergeTradesIntoBuffer(state: OrderFlowBufferState, incoming: OrderFlowTrade[]): void {
  let added = 0;
  for (const t of incoming) {
    if (state.tradeIds.has(t.id)) continue;
    state.tradeIds.add(t.id);
    state.trades.push(t);
    added++;
  }
  if (added > 0) {
    state.trades.sort((a, b) => a.ts - b.ts || Number(a.id) - Number(b.id));
    if (state.trades.length > ORDER_FLOW_MAX_BUFFER) {
      const dropCount = state.trades.length - ORDER_FLOW_MAX_BUFFER;
      const dropped = state.trades.splice(0, dropCount);
      for (const d of dropped) state.tradeIds.delete(d.id);
    }
  }
}

async function fetchOkxOrderFlowBook(
  instId: string,
  contractSize: number,
): Promise<OrderFlowOrderBook | null> {
  const res = await fetch(
    `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(instId)}&sz=20`,
    {
      headers: { Accept: 'application/json', 'User-Agent': 'LiquidityObserver/1.0' },
      signal: AbortSignal.timeout(4500),
    },
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    code?: string;
    data?: Array<{ bids?: string[][]; asks?: string[][]; ts?: string }>;
  };
  const book = json.data?.[0];
  if (!book) return null;

  const parseSide = (rows: string[][] | undefined): OrderFlowBookLevel[] => {
    let cum = 0;
    const out: OrderFlowBookLevel[] = [];
    for (const r of rows ?? []) {
      const price = Number(r[0]);
      const size = Number(r[1]);
      if (!Number.isFinite(price) || !Number.isFinite(size) || price <= 0 || size < 0) continue;
      cum += size;
      out.push({
        price,
        size,
        total: size,
        notional: price * size * contractSize,
        cumulativeSize: cum,
      });
    }
    return out;
  };

  const bids = parseSide(book.bids);
  const asks = parseSide(book.asks);
  const bidTotal = bids[bids.length - 1]?.cumulativeSize ?? 0;
  const askTotal = asks[asks.length - 1]?.cumulativeSize ?? 0;
  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 0;
  const totalSide = bidTotal + askTotal;
  return {
    bids,
    asks,
    bestBid,
    bestAsk,
    spread: bestBid > 0 && bestAsk > 0 ? Math.max(0, bestAsk - bestBid) : 0,
    bidTotal,
    askTotal,
    buyPressurePct: totalSide > 0 ? Math.round((bidTotal / totalSide) * 1000) / 10 : 50,
    updatedAt: Number(book.ts) || Date.now(),
  };
}

// ---------------------------------------------------------------------------
// REAL XAU/USD FX SPOT ORDER FLOW COLLECTOR (SWISSQUOTE MULTI-LP BBO + TICK RULE)
// ---------------------------------------------------------------------------
const SWISSQUOTE_XAU_URL =
  'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD';

interface XauSpotQuoteSnapshot {
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  ts: number;
}

const xauSpotCollector = {
  prevQuote: null as XauSpotQuoteSnapshot | null,
  lastSide: 'buy' as 'buy' | 'sell',
  seq: 0,
  lastPollAt: 0,
  lastClientAccessAt: 0,
  latestBook: null as OrderFlowOrderBook | null,
  latestMid: 0,
  inflight: null as Promise<boolean> | null,
  started: false,
};

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function buildSwissquoteLpOrderBook(entries: SwissquoteEntry[], updatedAt: number): OrderFlowOrderBook | null {
  const bidBuckets = new Map<number, { count: number; labels: string[] }>();
  const askBuckets = new Map<number, { count: number; labels: string[] }>();

  for (const entry of entries) {
    const serverTag = entry.topo?.server || entry.topo?.platform || 'LP';
    for (const p of entry.spreadProfilePrices ?? []) {
      const profile = String(p.spreadProfile ?? '').trim();
      const rawBid = Number(p.bid ?? 0);
      const rawAsk = Number(p.ask ?? 0);
      if (!Number.isFinite(rawBid) || !Number.isFinite(rawAsk) || rawBid <= 0 || rawAsk < rawBid) {
        continue;
      }
      const bidPx = round2(rawBid);
      const askPx = round2(rawAsk);
      const tag = profile ? `${profile}·${serverTag}` : serverTag;

      const bRow = bidBuckets.get(bidPx) ?? { count: 0, labels: [] };
      bRow.count += 1;
      if (bRow.labels.length < 3 && !bRow.labels.includes(tag)) bRow.labels.push(tag);
      bidBuckets.set(bidPx, bRow);

      const aRow = askBuckets.get(askPx) ?? { count: 0, labels: [] };
      aRow.count += 1;
      if (aRow.labels.length < 3 && !aRow.labels.includes(tag)) aRow.labels.push(tag);
      askBuckets.set(askPx, aRow);
    }
  }

  if (bidBuckets.size === 0 || askBuckets.size === 0) return null;

  const sortedBids = Array.from(bidBuckets.entries()).sort((a, b) => b[0] - a[0]);
  const sortedAsks = Array.from(askBuckets.entries()).sort((a, b) => a[0] - b[0]);

  let bidCum = 0;
  const bids: OrderFlowBookLevel[] = sortedBids.map(([price, info]) => {
    bidCum += info.count;
    return {
      price,
      size: info.count,
      total: info.count,
      notional: round2(price * info.count),
      cumulativeSize: bidCum,
      lpLabel: info.labels.join(', '),
    };
  });

  let askCum = 0;
  const asks: OrderFlowBookLevel[] = sortedAsks.map(([price, info]) => {
    askCum += info.count;
    return {
      price,
      size: info.count,
      total: info.count,
      notional: round2(price * info.count),
      cumulativeSize: askCum,
      lpLabel: info.labels.join(', '),
    };
  });

  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 0;
  const totalLevels = bidCum + askCum;

  return {
    bids,
    asks,
    bestBid,
    bestAsk,
    spread: bestBid > 0 && bestAsk > 0 ? round2(Math.max(0, bestAsk - bestBid)) : 0,
    bidTotal: bidCum,
    askTotal: askCum,
    buyPressurePct: totalLevels > 0 ? Math.round((bidCum / totalLevels) * 1000) / 10 : 50,
    updatedAt,
    bookKind: 'fx_lp_bbo',
    sizeUnit: 'LP feeds',
  };
}

function ingestSwissquoteSpotSnapshot(entries: SwissquoteEntry[]): boolean {
  if (!Array.isArray(entries) || entries.length === 0) return false;

  let bestQuote: {
    bid: number;
    ask: number;
    spread: number;
    ts: number;
    lpVenue: string;
    isElite: boolean;
  } | null = null;

  let latestTs = 0;
  for (const entry of entries) {
    const entryTs = typeof entry.ts === 'number' && Number.isFinite(entry.ts) ? entry.ts : 0;
    if (entryTs > latestTs) latestTs = entryTs;
    const serverName = entry.topo?.server || entry.topo?.platform || 'Swissquote';

    for (const p of entry.spreadProfilePrices ?? []) {
      const profile = String(p.spreadProfile ?? '').toLowerCase().trim();
      const bid = Number(p.bid ?? 0);
      const ask = Number(p.ask ?? 0);
      if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) continue;
      const spread = ask - bid;
      const isElite = profile === 'elite';
      if (
        !bestQuote ||
        spread < bestQuote.spread - 0.0005 ||
        (Math.abs(spread - bestQuote.spread) <= 0.0005 && isElite && !bestQuote.isElite)
      ) {
        bestQuote = {
          bid,
          ask,
          spread,
          ts: entryTs || Date.now(),
          lpVenue: `Swissquote ${serverName}${profile ? ` · ${profile}` : ''}`,
          isElite,
        };
      }
    }
  }

  if (!bestQuote) return false;

  const nowTs = Date.now();
  const quoteTs = latestTs > 0 && Math.abs(nowTs - latestTs) < 60_000 ? latestTs : nowTs;
  const book = buildSwissquoteLpOrderBook(entries, quoteTs);
  if (book) xauSpotCollector.latestBook = book;

  const mid = (bestQuote.bid + bestQuote.ask) / 2;
  xauSpotCollector.latestMid = round2(mid);

  const prev = xauSpotCollector.prevQuote;
  if (
    prev &&
    Math.abs(bestQuote.bid - prev.bid) < 0.001 &&
    Math.abs(bestQuote.ask - prev.ask) < 0.001
  ) {
    return false;
  }

  let side: 'buy' | 'sell' = xauSpotCollector.lastSide;
  let execPrice = round2(mid);
  let deltaPrice = 0;

  if (!prev) {
    side = 'buy';
    execPrice = round2(bestQuote.ask);
  } else {
    const dMid = mid - prev.mid;
    const dBid = bestQuote.bid - prev.bid;
    const dAsk = bestQuote.ask - prev.ask;
    deltaPrice = round3(dMid);

    if (dMid > 0.0005 || (Math.abs(dMid) <= 0.0005 && dBid > 0.0005)) {
      side = 'buy';
      execPrice = round2(bestQuote.ask);
    } else if (dMid < -0.0005 || (Math.abs(dMid) <= 0.0005 && dAsk < -0.0005)) {
      side = 'sell';
      execPrice = round2(bestQuote.bid);
    } else {
      side = xauSpotCollector.lastSide;
      execPrice = round2(side === 'buy' ? bestQuote.ask : bestQuote.bid);
    }
  }

  xauSpotCollector.lastSide = side;
  xauSpotCollector.prevQuote = {
    bid: bestQuote.bid,
    ask: bestQuote.ask,
    mid,
    spread: bestQuote.spread,
    ts: quoteTs,
  };

  const state = getOrderFlowBuffer('XAUUSD');
  const tickTs = Math.max(quoteTs, (state.trades[state.trades.length - 1]?.ts ?? 0) + 1);
  const trade: OrderFlowTrade = {
    id: `sq-${tickTs}-${++xauSpotCollector.seq}`,
    price: execPrice,
    size: 1,
    side,
    ts: tickTs,
    notional: execPrice,
    bid: round2(bestQuote.bid),
    ask: round2(bestQuote.ask),
    spread: round2(bestQuote.spread),
    deltaPrice,
    lpVenue: bestQuote.lpVenue,
  };

  mergeTradesIntoBuffer(state, [trade]);
  state.lastResponseAt = 0;
  return true;
}

async function pollSwissquoteXauSpot(): Promise<boolean> {
  if (xauSpotCollector.inflight) return xauSpotCollector.inflight;
  xauSpotCollector.inflight = (async () => {
    try {
      const res = await fetch(SWISSQUOTE_XAU_URL, {
        headers: { Accept: 'application/json', 'User-Agent': 'LiquidityObserver/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return false;
      const entries = (await res.json()) as SwissquoteEntry[];
      xauSpotCollector.lastPollAt = Date.now();
      return ingestSwissquoteSpotSnapshot(entries);
    } catch {
      return false;
    } finally {
      xauSpotCollector.inflight = null;
    }
  })();
  return xauSpotCollector.inflight;
}

function startXauSpotCollector(): void {
  if (xauSpotCollector.started) return;
  xauSpotCollector.started = true;

  const scheduleNext = () => {
    const isActiveViewer = Date.now() - xauSpotCollector.lastClientAccessAt < 120_000;
    const delayMs = isActiveViewer ? 850 : 2_500;
    setTimeout(() => {
      void pollSwissquoteXauSpot().finally(scheduleNext);
    }, delayMs);
  };

  void pollSwissquoteXauSpot().finally(scheduleNext);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOkxHistoryPage(
  instId: string,
  contractSize: number,
  afterId: string,
): Promise<{ trades: OrderFlowTrade[]; rateLimited: boolean }> {
  try {
    const histRes = await fetch(
      `https://www.okx.com/api/v5/market/history-trades?instId=${encodeURIComponent(instId)}&type=1&limit=100&after=${encodeURIComponent(afterId)}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'LiquidityObserver/1.0' },
        signal: AbortSignal.timeout(4500),
      },
    );
    if (histRes.status === 429) return { trades: [], rateLimited: true };
    if (!histRes.ok) return { trades: [], rateLimited: false };
    const histJson = (await histRes.json()) as { code?: string; data?: unknown };
    if (histJson?.code === '50011') return { trades: [], rateLimited: true };
    return {
      trades: parseOkxTrades(histJson?.data, contractSize),
      rateLimited: false,
    };
  } catch {
    return { trades: [], rateLimited: false };
  }
}

function getBufferSpanMs(state: OrderFlowBufferState): number {
  if (state.trades.length < 2) return 0;
  return state.trades[state.trades.length - 1].ts - state.trades[0].ts;
}

function startOkxBackfill(
  meta: { key: OrderFlowInstrumentKey; instId: string; contractSize: number },
  state: OrderFlowBufferState,
): Promise<void> {
  if (state.backfillPromise) return state.backfillPromise;
  if (state.trades.length === 0) return Promise.resolve();
  if (state.backfilled && getBufferSpanMs(state) >= ORDER_FLOW_TARGET_SPAN_MS) {
    return Promise.resolve();
  }

  state.backfilling = true;
  state.backfillPromise = (async () => {
    try {
      let pagesFetched = 0;
      let cursorIdStr = state.trades[0]?.id;
      let rateLimitHits = 0;
      const BATCH_SIZE = 3;

      while (
        cursorIdStr &&
        pagesFetched < ORDER_FLOW_MAX_BACKFILL_PAGES &&
        state.trades.length < ORDER_FLOW_MAX_BUFFER &&
        getBufferSpanMs(state) < ORDER_FLOW_TARGET_SPAN_MS
      ) {
        const numericCursor = Number(cursorIdStr);
        const batchAfterIds: string[] = [];
        if (Number.isFinite(numericCursor) && numericCursor > 1000) {
          for (let i = 0; i < BATCH_SIZE; i++) {
            batchAfterIds.push(String(numericCursor - i * 100));
          }
        } else {
          batchAfterIds.push(cursorIdStr);
        }

        const results = await Promise.all(
          batchAfterIds.map((id) => fetchOkxHistoryPage(meta.instId, meta.contractSize, id)),
        );
        pagesFetched += batchAfterIds.length;

        let gotAny = false;
        let sawRateLimit = false;
        let oldestIdInBatch: string | null = null;
        let oldestIdNum = Infinity;

        for (const r of results) {
          if (r.rateLimited) sawRateLimit = true;
          if (r.trades.length === 0) continue;
          gotAny = true;
          mergeTradesIntoBuffer(state, r.trades);
          const pageOldest = r.trades[r.trades.length - 1];
          if (pageOldest) {
            const pNum = Number(pageOldest.id);
            if (Number.isFinite(pNum) && pNum < oldestIdNum) {
              oldestIdNum = pNum;
              oldestIdInBatch = pageOldest.id;
            } else if (!oldestIdInBatch) {
              oldestIdInBatch = pageOldest.id;
            }
          }
        }

        if (sawRateLimit) {
          rateLimitHits += 1;
          if (rateLimitHits >= 4) break;
          await sleepMs(900);
          continue;
        }
        rateLimitHits = 0;

        if (!gotAny || !oldestIdInBatch || oldestIdInBatch === cursorIdStr) break;
        cursorIdStr = oldestIdInBatch;
        // Keep API cache fresh as older live history fills in
        state.lastResponseAt = 0;
        await sleepMs(240);
      }
      state.backfilled = true;
    } finally {
      state.backfilling = false;
      state.backfillPromise = null;
      state.lastResponseAt = 0;
    }
  })();

  return state.backfillPromise;
}

async function pollOkxRecentTrades(meta: {
  key: OrderFlowInstrumentKey;
  instId: string;
  contractSize: number;
}): Promise<OrderFlowOrderBook | null> {
  const state = getOrderFlowBuffer(meta.key);
  const fetchRecent = fetch(
    `https://www.okx.com/api/v5/market/trades?instId=${encodeURIComponent(meta.instId)}&limit=500`,
    {
      headers: { Accept: 'application/json', 'User-Agent': 'LiquidityObserver/1.0' },
      signal: AbortSignal.timeout(5000),
    },
  ).then((r) => (r.ok ? r.json() : null));

  const [recentJson, orderBook] = await Promise.all([
    fetchRecent,
    fetchOkxOrderFlowBook(meta.instId, meta.contractSize).catch(() => null),
  ]);

  const recentTrades = parseOkxTrades(
    (recentJson as { data?: unknown } | null)?.data,
    meta.contractSize,
  );
  if (recentTrades.length > 0) {
    mergeTradesIntoBuffer(state, recentTrades);
  }
  return orderBook;
}

const cryptoWarmupState = { started: false };

function startCryptoOrderFlowWarmup(): void {
  if (cryptoWarmupState.started) return;
  cryptoWarmupState.started = true;

  const btcMeta = ORDER_FLOW_META['BTC-FUT'];
  const tickLoop = () => {
    const state = getOrderFlowBuffer(btcMeta.key);
    const isActive = Date.now() - state.lastClientAccessAt < 120_000;
    const delayMs = isActive ? 4_000 : 12_000;
    setTimeout(() => {
      void pollOkxRecentTrades(btcMeta)
        .then(() => {
          if (!state.backfilled && state.trades.length > 0 && !state.backfillPromise) {
            void startOkxBackfill(btcMeta, state);
          }
        })
        .catch(() => {})
        .finally(tickLoop);
    }, delayMs);
  };

  void pollOkxRecentTrades(btcMeta)
    .then(() => {
      const state = getOrderFlowBuffer(btcMeta.key);
      if (state.trades.length > 0) void startOkxBackfill(btcMeta, state);
    })
    .catch(() => {})
    .finally(tickLoop);
}

function sliceTradesForResponse(
  trades: OrderFlowTrade[],
  sinceTs: number,
  snapshotMax: number,
): { out: OrderFlowTrade[]; isDelta: boolean } {
  if (Number.isFinite(sinceTs) && sinceTs > 0 && trades.length > 0) {
    const cutoff = sinceTs - 1_500;
    const out: OrderFlowTrade[] = [];
    for (let i = trades.length - 1; i >= 0; i--) {
      const t = trades[i];
      if (t.ts < cutoff) break;
      out.push(t);
    }
    out.reverse();
    return { out, isDelta: true };
  }
  return {
    out: trades.length > snapshotMax ? trades.slice(-snapshotMax) : trades,
    isDelta: false,
  };
}

app.get('/api/market/orderflow', async (req, res) => {
  const rawKey = String(req.query.inst ?? 'BTC-FUT').toUpperCase().trim() as OrderFlowInstrumentKey;
  const meta = ORDER_FLOW_META[rawKey] ?? ORDER_FLOW_META['BTC-FUT'];
  const force = req.query.force === '1';
  const sinceTsRaw = Number(req.query.sinceTs ?? 0);
  const sinceTs = Number.isFinite(sinceTsRaw) && sinceTsRaw > 0 ? sinceTsRaw : 0;
  const state = getOrderFlowBuffer(meta.key);
  state.lastClientAccessAt = Date.now();

  // Real XAU/USD FX Spot Order Flow (Swissquote Live BBO + Tick Rule, zero USDT swap)
  if (meta.key === 'XAUUSD') {
    xauSpotCollector.lastClientAccessAt = Date.now();
    try {
      if (force || Date.now() - xauSpotCollector.lastPollAt >= 750 || state.trades.length === 0) {
        await pollSwissquoteXauSpot();
      }
      if (state.trades.length === 0 && !xauSpotCollector.latestBook) {
        throw new Error('Live XAU/USD Spot feed from Swissquote is temporarily unavailable.');
      }

      const latestTrade = state.trades[state.trades.length - 1];
      const lastPrice =
        xauSpotCollector.latestMid > 0
          ? xauSpotCollector.latestMid
          : latestTrade?.price ?? xauSpotCollector.latestBook?.bestBid ?? 0;

      const sliced = sliceTradesForResponse(state.trades, sinceTs, 6000);
      const payload: OrderFlowResponse = {
        key: meta.key,
        instId: meta.instId,
        label: meta.label,
        unit: meta.unit,
        source: 'swissquote_fx_spot',
        feedNote:
          'Real-time XAU/USD FX Spot LP BBO ticks (Swissquote Live5 · AT · Live7). Aggressor side is classified via live Bid/Ask Tick Rule.',
        fetchedAt: Date.now(),
        lastPrice,
        trades: sliced.out,
        bufferedTradeCount: state.trades.length,
        orderBook: xauSpotCollector.latestBook,
        backfilling: false,
        isDelta: sliced.isDelta,
      };
      state.lastResponseAt = Date.now();
      state.cachedResponse = { ...payload, trades: state.trades.slice(-6000), isDelta: false };
      res.json(payload);
      return;
    } catch (err) {
      if (state.cachedResponse) {
        res.json(state.cachedResponse);
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to load live XAU/USD Spot order flow.',
      });
      return;
    }
  }

  if (!force && state.cachedResponse && Date.now() - state.lastResponseAt < ORDER_FLOW_CACHE_TTL_MS) {
    const sliced = sliceTradesForResponse(state.trades, sinceTs, ORDER_FLOW_RESPONSE_SNAPSHOT_MAX);
    res.json({
      ...state.cachedResponse,
      trades: sliced.out,
      bufferedTradeCount: state.trades.length,
      backfilling: state.backfilling,
      isDelta: sliced.isDelta,
    });
    return;
  }

  try {
    const orderBook = await pollOkxRecentTrades(meta);

    // Kick off contiguous multi-bar backfill (up to ~9.5 min) in background without stalling UI.
    // On the very first cold request, wait up to 1.6s so initial open already shows multiple live bars.
    if (!state.backfilled && state.trades.length > 0 && !state.backfillPromise) {
      const bfPromise = startOkxBackfill(meta, state);
      if (state.trades.length < 1800) {
        await Promise.race([bfPromise, sleepMs(1600)]);
      }
    }

    const latestTrade = state.trades[state.trades.length - 1];
    const lastPrice = latestTrade?.price ?? orderBook?.bestBid ?? 0;

    const sliced = sliceTradesForResponse(state.trades, sinceTs, ORDER_FLOW_RESPONSE_SNAPSHOT_MAX);
    const payload: OrderFlowResponse = {
      key: meta.key,
      instId: meta.instId,
      label: meta.label,
      unit: meta.unit,
      source: 'okx_live_trades',
      fetchedAt: Date.now(),
      lastPrice,
      trades: sliced.out,
      bufferedTradeCount: state.trades.length,
      orderBook,
      backfilling: state.backfilling,
      isDelta: sliced.isDelta,
    };

    state.lastResponseAt = Date.now();
    state.cachedResponse = {
      ...payload,
      trades: state.trades.slice(-ORDER_FLOW_RESPONSE_SNAPSHOT_MAX),
      isDelta: false,
    };
    res.json(payload);
  } catch (err) {
    if (state.cachedResponse) {
      const sliced = sliceTradesForResponse(state.trades, sinceTs, ORDER_FLOW_RESPONSE_SNAPSHOT_MAX);
      res.json({
        ...state.cachedResponse,
        trades: sliced.out,
        bufferedTradeCount: state.trades.length,
        backfilling: state.backfilling,
        isDelta: sliced.isDelta,
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load live order flow trades.',
    });
  }
});

// ---------------------------------------------------------------------------
// TRADINGVIEW GLOBAL SYMBOL SEARCH PROXY (30s bounded LRU cache)
// ---------------------------------------------------------------------------
interface TvSearchCacheEntry {
  expiresAt: number;
  results: {
    tvSymbol: string;
    symbol: string;
    description: string;
    exchange: string;
    type: string;
    currency?: string;
  }[];
}
const TV_SEARCH_CACHE_MAX = 150;
const TV_SEARCH_ALLOWED_TYPES = new Set([
  'stock',
  'futures',
  'forex',
  'cfd',
  'crypto',
  'index',
  'bond',
  'economic',
]);
const tvSearchCache = new Map<string, TvSearchCacheEntry>();

function stripTvHtml(input: string): string {
  return input.replace(/<[^>]*>/g, '').trim();
}

app.get('/api/tradingview/search', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const query = rawQuery.slice(0, 48);
  const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : '';
  const searchType = TV_SEARCH_ALLOWED_TYPES.has(rawType) ? rawType : '';

  if (!query) {
    res.json({ query: '', results: [] });
    return;
  }

  const cacheKey = `${query.toUpperCase()}|${searchType}`;
  const cached = tvSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    // Refresh LRU position
    tvSearchCache.delete(cacheKey);
    tvSearchCache.set(cacheKey, cached);
    res.json({ query, results: cached.results });
    return;
  }

  try {
    const url = new URL('https://symbol-search.tradingview.com/symbol_search/v3/');
    url.searchParams.set('text', query);
    url.searchParams.set('hl', '0');
    url.searchParams.set('exchange', '');
    url.searchParams.set('lang', 'en');
    url.searchParams.set('search_type', searchType);
    url.searchParams.set('domain', 'production');
    url.searchParams.set('sort_by_country', 'US');

    const upstream = await fetch(url.toString(), {
      headers: {
        Origin: 'https://www.tradingview.com',
        Referer: 'https://www.tradingview.com/',
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0',
      },
      signal: AbortSignal.timeout(7000),
    });

    if (!upstream.ok) {
      throw new Error(`TradingView search HTTP ${upstream.status}`);
    }

    const payload = (await upstream.json()) as {
      symbols?: {
        symbol?: string;
        description?: string;
        exchange?: string;
        prefix?: string;
        type?: string;
        currency_code?: string;
      }[];
    };

    const seen = new Set<string>();
    const results: TvSearchCacheEntry['results'] = [];
    for (const row of payload.symbols ?? []) {
      const symbol = typeof row.symbol === 'string' ? stripTvHtml(row.symbol).toUpperCase() : '';
      if (!symbol) continue;
      const rawPrefix =
        typeof row.prefix === 'string' && row.prefix.trim()
          ? stripTvHtml(row.prefix)
          : typeof row.exchange === 'string'
            ? stripTvHtml(row.exchange)
            : '';
      const exchange = rawPrefix.toUpperCase().replace(/\s+/g, '');
      const tvSymbol = exchange ? `${exchange}:${symbol}` : symbol;
      if (seen.has(tvSymbol)) continue;
      seen.add(tvSymbol);

      const description =
        typeof row.description === 'string' && row.description.trim()
          ? stripTvHtml(row.description)
          : symbol;
      const type =
        typeof row.type === 'string' && row.type.trim() ? row.type.trim().toLowerCase() : 'symbol';
      const currency =
        typeof row.currency_code === 'string' && row.currency_code.trim()
          ? row.currency_code.trim().toUpperCase()
          : undefined;

      results.push({
        tvSymbol,
        symbol,
        description,
        exchange: exchange || 'GLOBAL',
        type,
        ...(currency ? { currency } : {}),
      });
      if (results.length >= 25) break;
    }

    if (tvSearchCache.size >= TV_SEARCH_CACHE_MAX) {
      const oldestKey = tvSearchCache.keys().next().value;
      if (oldestKey !== undefined) tvSearchCache.delete(oldestKey);
    }
    tvSearchCache.set(cacheKey, {
      expiresAt: Date.now() + 30_000,
      results,
    });

    res.json({ query, results });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach TradingView symbol search.',
      results: [],
    });
  }
});

app.get('/api/market/gold-news', async (req, res) => {
  const force = req.query.force === '1';
  if (!force && goldNewsCache && goldNewsCache.expiresAt > Date.now()) {
    res.json(goldNewsCache.data);
    return;
  }

  try {
    const [calRes, gnewsGoldRes, gnewsMacroRes, yahooRssRes] = await Promise.allSettled([
      fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(7000),
      }).then(async (r) => {
        if (!r.ok) throw new Error(`Calendar HTTP ${r.status}`);
        return (await r.json()) as RawCalendarEvent[];
      }),
      fetch(
        'https://news.google.com/rss/search?q=gold+price+OR+XAUUSD+OR+COMEX+gold&hl=en-US&gl=US&ceid=US:en',
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) },
      ).then(async (r) => {
        if (!r.ok) throw new Error(`GNews Gold HTTP ${r.status}`);
        return r.text();
      }),
      fetch(
        'https://news.google.com/rss/search?q=(FOMC+OR+%22Fed+speech%22+OR+Powell+OR+CPI+OR+inflation+OR+NFP+OR+%22nonfarm+payrolls%22)+gold&hl=en-US&gl=US&ceid=US:en',
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) },
      ).then(async (r) => {
        if (!r.ok) throw new Error(`GNews Macro HTTP ${r.status}`);
        return r.text();
      }),
      fetch(
        'https://feeds.finance.yahoo.com/rss/2.0/headline?s=GC=F,GLD,DX-Y.NYB&region=US&lang=en-US',
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) },
      ).then(async (r) => {
        if (!r.ok) throw new Error(`Yahoo RSS HTTP ${r.status}`);
        return r.text();
      }),
    ]);

    const calendar =
      calRes.status === 'fulfilled' && Array.isArray(calRes.value)
        ? normalizeMacroCalendar(calRes.value)
        : [];

    const combined: GoldNewsItem[] = [];
    if (gnewsMacroRes.status === 'fulfilled') {
      combined.push(...parseRssItems(gnewsMacroRes.value, 'Google News', 14));
    }
    if (gnewsGoldRes.status === 'fulfilled') {
      combined.push(...parseRssItems(gnewsGoldRes.value, 'Google News', 12));
    }
    if (yahooRssRes.status === 'fulfilled') {
      combined.push(...parseRssItems(yahooRssRes.value, 'Yahoo Finance', 10));
    }

    const noiseRe = /^(value per security|bc-gold futures|live spot rate|daily market summary)$/i;

    // Deduplicate headlines by normalized prefix and drop wire stubs
    const seen = new Set<string>();
    const news = combined
      .filter((item) => {
        const cleanTitle = item.title.trim();
        if (cleanTitle.length < 18 || noiseRe.test(cleanTitle)) return false;
        const key = cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, 30);

    const payload: GoldNewsResponse = {
      fetchedAt: Date.now(),
      calendar,
      news,
      newsSentimentScore: computeNewsSentimentScore(news),
    };
    goldNewsCache = { expiresAt: Date.now() + GOLD_NEWS_TTL_MS, data: payload };
    res.json(payload);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to load gold macro news.',
    });
  }
});

// ============================================================================
// MetaTrader 5 (MT5) Auto-Trade Bridge API
// - Secrets live strictly in server process.env (MT5_BRIDGE_SECRET, METAAPI_*)
// - Browser mutations & status require a verified Firebase ID token
// - MT5 Expert Advisor polling endpoints require constant-time X-MT5-Token
// ============================================================================

const mt5Store = new Mt5QueueStore();
const MT5_METAAPI_BASE = 'https://mt-client-api-v1.agiliumtrade.agiliumtrade.ai';

function loadFirebaseWebApiKey(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return '';
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { apiKey?: string };
    return typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_WEB_API_KEY = loadFirebaseWebApiKey();

interface VerifiedUser {
  uid: string;
  email: string;
}

const verifiedTokenCache = new Map<string, { user: VerifiedUser; expiresAt: number }>();

function extractBearerToken(req: express.Request): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

async function verifyFirebaseIdToken(req: express.Request): Promise<VerifiedUser | null> {
  const token = extractBearerToken(req);
  if (!token || token.length < 20 || !FIREBASE_WEB_API_KEY) return null;

  const cacheKey = crypto.createHash('sha256').update(token).digest('hex');
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  try {
    const lookupUrl = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`;
    const resp = await fetch(lookupUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; disabled?: boolean }>;
    };
    const account = data.users?.[0];
    if (!account?.localId || account.disabled) return null;
    const verified: VerifiedUser = {
      uid: account.localId,
      email: account.email ?? account.localId,
    };
    if (verifiedTokenCache.size > 128) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(cacheKey, { user: verified, expiresAt: Date.now() + 60_000 });
    return verified;
  } catch {
    return null;
  }
}

function getMt5ConfigFlags() {
  const eaSecret = (process.env.MT5_BRIDGE_SECRET ?? '').trim();
  const metaToken = (process.env.METAAPI_TOKEN ?? '').trim();
  const metaAccount = (process.env.METAAPI_ACCOUNT_ID ?? '').trim();
  return {
    eaSecretConfigured: eaSecret.length >= 8,
    metaApiConfigured: metaToken.length >= 10 && metaAccount.length >= 6,
  };
}

function checkMt5BridgeToken(req: express.Request): { ok: true } | { ok: false; status: number; error: string } {
  const expected = (process.env.MT5_BRIDGE_SECRET ?? '').trim();
  if (expected.length < 8) {
    return {
      ok: false,
      status: 503,
      error: 'MT5_BRIDGE_SECRET is not configured on the server.',
    };
  }
  const headerToken = req.headers['x-mt5-token'];
  const provided = (
    typeof headerToken === 'string' ? headerToken.trim() : extractBearerToken(req)
  );
  if (!provided) {
    return { ok: false, status: 401, error: 'Missing X-MT5-Token header.' };
  }
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, status: 401, error: 'Invalid MT5 bridge token.' };
  }
  return { ok: true };
}

async function forwardOrderToMetaApi(
  order: {
    action: string;
    brokerSymbol: string;
    lots: number;
    stopLoss: number;
    target: number;
    comment: string;
    ticket?: number;
  },
): Promise<{ ok: boolean; fillPrice?: number; brokerTicket?: number; retcode?: number; error?: string }> {
  const token = (process.env.METAAPI_TOKEN ?? '').trim();
  const accountId = (process.env.METAAPI_ACCOUNT_ID ?? '').trim();
  if (!token || !accountId || !/^[A-Za-z0-9-]+$/.test(accountId)) {
    return { ok: false, error: 'MetaApi server credentials are not configured.' };
  }

  let body: Record<string, unknown>;
  if (order.action === 'BUY') {
    body = {
      actionType: 'ORDER_TYPE_BUY',
      symbol: order.brokerSymbol,
      volume: order.lots,
      ...(order.stopLoss > 0 ? { stopLoss: order.stopLoss } : {}),
      ...(order.target > 0 ? { takeProfit: order.target } : {}),
      comment: order.comment,
    };
  } else if (order.action === 'SELL') {
    body = {
      actionType: 'ORDER_TYPE_SELL',
      symbol: order.brokerSymbol,
      volume: order.lots,
      ...(order.stopLoss > 0 ? { stopLoss: order.stopLoss } : {}),
      ...(order.target > 0 ? { takeProfit: order.target } : {}),
      comment: order.comment,
    };
  } else if (order.action === 'CLOSE' && order.ticket) {
    body = { actionType: 'POSITION_CLOSE_ID', positionId: String(order.ticket) };
  } else if (order.action === 'CLOSE' || order.action === 'CLOSE_ALL') {
    body = { actionType: 'POSITIONS_CLOSE_SYMBOL', symbol: order.brokerSymbol };
  } else if (order.action === 'MODIFY_SL' && order.ticket) {
    body = {
      actionType: 'POSITION_MODIFY',
      positionId: String(order.ticket),
      stopLoss: order.stopLoss,
      ...(order.target > 0 ? { takeProfit: order.target } : {}),
    };
  } else {
    return { ok: false, error: `MetaApi action ${order.action} requires an MT5 position ticket.` };
  }

  try {
    const url = `${MT5_METAAPI_BASE}/users/current/accounts/${encodeURIComponent(accountId)}/trade`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'auth-token': token,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      numericCode?: number;
      stringCode?: string;
      message?: string;
      orderId?: string | number;
      positionId?: string | number;
      openPrice?: number;
    };
    if (!resp.ok) {
      return {
        ok: false,
        retcode: data.numericCode,
        error: data.message ?? data.stringCode ?? `MetaApi HTTP ${resp.status}`,
      };
    }
    const ticketNum = Number(data.orderId ?? data.positionId);
    return {
      ok: true,
      fillPrice: typeof data.openPrice === 'number' ? data.openPrice : undefined,
      brokerTicket: Number.isFinite(ticketNum) && ticketNum > 0 ? ticketNum : undefined,
      retcode: data.numericCode,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'MetaApi request failed.' };
  }
}

function getSafeRequestOrigin(req: express.Request): string {
  const envUrl = (process.env.APP_URL ?? '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return sanitizeOriginForMql5(envUrl);
  }
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .split(',')[0]
    .trim();
  return sanitizeOriginForMql5(`${proto}://${host}`);
}

app.get('/api/mt5/status', async (req, res) => {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json(mt5Store.getStatus(getMt5ConfigFlags()));
});

app.post('/api/mt5/settings', async (req, res) => {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const patch = (req.body ?? {}) as Partial<Mt5Settings>;
  mt5Store.updateSettings(patch);
  res.json(mt5Store.getStatus(getMt5ConfigFlags()));
});

app.post('/api/mt5/orders', async (req, res) => {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const input = (req.body ?? {}) as Mt5CreateOrderInput;
  const result = mt5Store.enqueue(input, user.email || user.uid);
  if (result.error || !result.order) {
    res.status(400).json({ error: result.error ?? 'Order rejected.' });
    return;
  }

  let finalOrder = result.order;
  if (!result.duplicate && finalOrder.mode === 'metaapi' && finalOrder.status === 'QUEUED') {
    const flags = getMt5ConfigFlags();
    if (!flags.metaApiConfigured) {
      finalOrder =
        mt5Store.markOrderResult(finalOrder.id, {
          status: 'REJECTED',
          error: 'METAAPI_TOKEN or METAAPI_ACCOUNT_ID is not configured on the server.',
        }) ?? finalOrder;
    } else {
      const forwarded = await forwardOrderToMetaApi(finalOrder);
      finalOrder =
        mt5Store.markOrderResult(finalOrder.id, {
          status: forwarded.ok ? 'FILLED' : 'REJECTED',
          fillPrice: forwarded.fillPrice,
          brokerTicket: forwarded.brokerTicket,
          retcode: forwarded.retcode,
          error: forwarded.error,
        }) ?? finalOrder;
    }
  }

  res.status(result.duplicate ? 200 : 201).json({
    order: finalOrder,
    duplicate: result.duplicate,
    status: mt5Store.getStatus(getMt5ConfigFlags()),
  });
});

app.post('/api/mt5/orders/:id/cancel', async (req, res) => {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const cancelled = mt5Store.cancelOrder(id, `Cancelled by ${user.email || user.uid}`);
  if (!cancelled) {
    res.status(404).json({ error: 'Queued order not found or already dispatched.' });
    return;
  }
  res.json({ order: cancelled, status: mt5Store.getStatus(getMt5ConfigFlags()) });
});

app.post('/api/mt5/orders/clear-dry-run', async (req, res) => {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const removed = mt5Store.clearNonAuditOrders();
  res.json({ removed, status: mt5Store.getStatus(getMt5ConfigFlags()) });
});

app.post('/api/mt5/kill-switch', async (req, res) => {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const active = Boolean((req.body as { active?: boolean })?.active ?? true);
  const closeAll = Boolean((req.body as { closeAll?: boolean })?.closeAll ?? false);
  const outcome = mt5Store.triggerKillSwitch(active, closeAll, user.email || user.uid);
  res.json({
    cancelledCount: outcome.cancelledCount,
    closeAllOrder: outcome.closeAllOrder,
    status: mt5Store.getStatus(getMt5ConfigFlags()),
  });
});

app.get('/api/mt5/ea/download', (req, res) => {
  const origin = getSafeRequestOrigin(req);
  const settings = mt5Store.getSettings();
  const mq5 = buildMt5ExpertAdvisorMq5(origin, settings.magicNumber, settings.slippagePoints);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="LiquidityObserver_MT5_Bridge.mq5"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.send(mq5);
});

app.post('/api/mt5/bridge/poll', (req, res) => {
  const auth = checkMt5BridgeToken(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  const heartbeat = (req.body ?? {}) as Mt5HeartbeatPayload;
  mt5Store.recordHeartbeat(heartbeat);
  const orders = mt5Store.claimPendingOrders();
  res.json({ ok: true, serverTime: Date.now(), orders });
});

app.post('/api/mt5/bridge/ack', (req, res) => {
  const auth = checkMt5BridgeToken(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  const ack = (req.body ?? {}) as Mt5AckPayload;
  const updated = mt5Store.acknowledgeOrder(ack);
  if (!updated) {
    res.status(404).json({ error: 'Order command not found.' });
    return;
  }
  res.json({ ok: true, order: updated });
});

async function startServer() {
  if (!IS_PROD) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-vite-client-ws',
          apply: 'serve',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* WebSocket HMR disabled in middleware mode */',
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;',
                );
            }
            return null;
          },
        },
      ],
      server: { middlewareMode: true, ws: false, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Liquidity Observer server running on http://localhost:${PORT}`);
    startXauSpotCollector();
    startCryptoOrderFlowWarmup();
  });
}

void startServer();
