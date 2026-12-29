import type { Candle, StockQuote, XauUsdSpotQuote } from '../types/market.ts';
import {
  calculateATR,
  calculateEMA,
  calculateRFactor,
  calculateRSI,
  calculateVWAP,
  classifySignal,
  round2,
} from './indicators.ts';

/**
 * Parses OKX /api/v5/market/candles rows `[tsMs, open, high, low, close, vol, volCcy, ...]`
 * into ascending chronological OHLCV `Candle[]` sorted oldest -> newest.
 */
export function normalizeOkxXauCandles(rows: string[][], maxBars = 120): Candle[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const parsed: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const tsSec = Math.floor(Number(row[0]) / 1000);
    const open = round2(Number(row[1]));
    const high = round2(Number(row[2]));
    const low = round2(Number(row[3]));
    const close = round2(Number(row[4]));
    const volCcy = Number(row[6] ?? row[5] ?? 0);
    const volume =
      Number.isFinite(volCcy) && volCcy >= 0 ? Math.max(1, Math.round(volCcy)) : 1;

    if (
      !Number.isFinite(tsSec) ||
      tsSec <= 0 ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      close <= 0
    ) {
      continue;
    }

    parsed.push({
      time: tsSec,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
    });
  }

  parsed.sort((a, b) => a.time - b.time);
  return parsed.slice(-maxBars);
}

/**
 * Adapts live XAU/USD Spot + OHLCV candles into a `StockQuote` for `LiveChart` & alerts.
 */
export function buildXauUsdStockQuote(
  spot: XauUsdSpotQuote | null,
  candles: Candle[],
  prevPrice?: number,
): StockQuote {
  const lastCandle = candles[candles.length - 1];
  const price = round2(spot?.price ?? lastCandle?.close ?? 0);
  const prevClose = round2(spot?.prevClose ?? candles[0]?.open ?? price);
  const open = round2(spot?.open24h ?? candles[0]?.open ?? price);
  const high = round2(
    spot?.dayHigh ?? (candles.length > 0 ? Math.max(...candles.map((c) => c.high), price) : price),
  );
  const low = round2(
    spot?.dayLow ?? (candles.length > 0 ? Math.min(...candles.map((c) => c.low), price) : price),
  );

  const change = round2(spot?.change ?? price - prevClose);
  const changePct = round2(
    spot?.changePct ?? (prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0),
  );

  const effectiveCandles: Candle[] =
    candles.length > 0
      ? candles
      : price > 0
        ? [
            {
              time: Math.floor(Date.now() / 1000),
              open: prevClose || price,
              high: Math.max(price, prevClose || price),
              low: Math.min(price, prevClose || price),
              close: price,
              volume: 100,
            },
          ]
        : [];

  const closes = effectiveCandles.map((c) => c.close);
  const vwapArr = calculateVWAP(effectiveCandles);
  const vwap = round2(vwapArr[vwapArr.length - 1] ?? price);
  const vwapDiffPct = round2(vwap > 0 ? ((price - vwap) / vwap) * 100 : 0);

  const ema20Arr = calculateEMA(closes, 20);
  const ema50Arr = calculateEMA(closes, 50);
  const ema20 = round2(ema20Arr[ema20Arr.length - 1] ?? price);
  const ema50 = round2(ema50Arr[ema50Arr.length - 1] ?? price);

  const rsiArr = calculateRSI(closes, 14);
  const rsi = round2(rsiArr[rsiArr.length - 1] ?? 50);
  const atr = calculateATR(effectiveCandles, 14);

  const recentVols = effectiveCandles.slice(-24).map((c) => c.volume);
  const avgBarVol =
    recentVols.length > 0
      ? recentVols.reduce((sum, v) => sum + v, 0) / recentVols.length
      : 100;
  const lastVol = lastCandle?.volume ?? avgBarVol;
  const relVolume = round2(Math.max(0.2, Math.min(6, lastVol / Math.max(avgBarVol, 1))));
  const rFactor = calculateRFactor(relVolume, changePct, rsi);
  const signal = classifySignal({ changePct, relVolume, rsi, vwapDiffPct });

  const tickDir: StockQuote['tickDir'] =
    typeof prevPrice === 'number' && prevPrice > 0
      ? price > prevPrice
        ? 'up'
        : price < prevPrice
          ? 'down'
          : 'flat'
      : 'flat';

  const spreadLabel =
    spot && spot.spread >= 0
      ? `Spread $${spot.spread.toFixed(2)} (${spot.spreadBps.toFixed(1)} bps)`
      : 'Spot Gold / US Dollar';

  return {
    symbol: 'XAUUSD',
    name: `Spot Gold / US Dollar · ${spreadLabel}`,
    market: 'US',
    sector: 'Commodities · Spot FX',
    price,
    prevClose,
    open,
    high,
    low,
    change,
    changePct,
    volume: spot?.volume24hOz ?? Math.round(recentVols.reduce((s, v) => s + v, 0)),
    avgVolume: Math.max(1, Math.round(avgBarVol * 24)),
    relVolume,
    vwap,
    vwapDiffPct,
    ema20,
    ema50,
    rsi,
    atr,
    rFactor,
    marketCapLabel: 'Spot FX',
    signal,
    tickDir,
    tickSeq: 0,
    volatility: 0.85,
    candles: effectiveCandles,
    sparkline: closes.slice(-28),
  };
}
