import type { MarketCode, Timeframe } from '../types/market';

export type TradingViewInterval = '1' | '5' | '15' | '60' | '240' | 'D' | 'W';

export interface TradingViewIntervalOption {
  id: TradingViewInterval;
  label: string;
}

export const TRADINGVIEW_INTERVALS: TradingViewIntervalOption[] = [
  { id: '1', label: '1m' },
  { id: '5', label: '5m' },
  { id: '15', label: '15m' },
  { id: '60', label: '1H' },
  { id: '240', label: '4H' },
  { id: 'D', label: '1D' },
  { id: 'W', label: '1W' },
];

export interface TradingViewQuickPreset {
  tvSymbol: string;
  label: string;
}

export const TRADINGVIEW_QUICK_PRESETS: TradingViewQuickPreset[] = [
  { tvSymbol: 'OANDA:XAUUSD', label: 'XAU/USD' },
  { tvSymbol: 'COMEX:GC1!', label: 'COMEX Gold' },
  { tvSymbol: 'OKX:BTCUSDT', label: 'BTC Spot' },
  { tvSymbol: 'OKX:BTCUSDT.P', label: 'BTC Perp' },
  { tvSymbol: 'OKX:ETHUSDT', label: 'ETH Spot' },
  { tvSymbol: 'OKX:ETHUSDT.P', label: 'ETH Perp' },
  { tvSymbol: 'NSE:NIFTY', label: 'NIFTY 50' },
  { tvSymbol: 'NSE:RELIANCE', label: 'RELIANCE' },
  { tvSymbol: 'NASDAQ:NVDA', label: 'NVDA' },
  { tvSymbol: 'FX:EURUSD', label: 'EUR/USD' },
];

export interface TradingViewSymbolResult {
  tvSymbol: string;
  symbol: string;
  description: string;
  exchange: string;
  type: string;
  currency?: string;
}

export function mapTimeframeToTradingViewInterval(tf: Timeframe): TradingViewInterval {
  switch (tf) {
    case '1m':
      return '1';
    case '5m':
      return '5';
    case '15m':
      return '15';
    case '1H':
      return '60';
    case '1D':
      return 'D';
    default:
      return '5';
  }
}

export function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, '').trim();
}

export function sanitizeTradingViewSymbolInput(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  // Allow exchange prefixes, ticker letters/digits, dots (e.g. .P), dashes, underscores, slashes, exclamation (e.g. GC1!)
  return cleaned.replace(/[^A-Z0-9:._\-!/]/g, '').slice(0, 40);
}

const KNOWN_US_NYSE_SYMBOLS = new Set([
  'JPM',
  'V',
  'MA',
  'UNH',
  'JNJ',
  'PG',
  'HD',
  'BAC',
  'KO',
  'DIS',
  'WMT',
  'XOM',
  'CVX',
  'LLY',
  'BRK.B',
  'CRM',
  'ORCL',
  'IBM',
  'CAT',
  'BA',
  'GS',
  'MS',
  'PFE',
  'MCD',
  'NKE',
]);

export function mapAppSymbolToTradingView(
  symbol: string,
  market?: MarketCode,
): string {
  const upperRaw = symbol.trim().toUpperCase().replace(/\s+/g, '');
  if (!upperRaw) return 'OANDA:XAUUSD';

  // Precious metals & crypto aliases used across the desks
  if (upperRaw === 'XAUUSD' || upperRaw === 'XAU/USD' || upperRaw === 'XAU') {
    return 'OANDA:XAUUSD';
  }
  if (upperRaw === 'GC=F' || upperRaw === 'GC' || upperRaw === 'MGC' || upperRaw === 'GOLD') {
    return 'COMEX:GC1!';
  }
  if (upperRaw === 'XAGUSD' || upperRaw === 'SILVER') return 'OANDA:XAGUSD';
  if (upperRaw === 'BTC-SPOT' || upperRaw === 'BTC-USDT' || upperRaw === 'BTCUSDT') {
    return 'OKX:BTCUSDT';
  }
  if (upperRaw === 'BTC-FUT' || upperRaw === 'BTC-USDT-SWAP' || upperRaw === 'BTCUSDT.P') {
    return 'OKX:BTCUSDT.P';
  }
  if (upperRaw === 'ETH-SPOT' || upperRaw === 'ETH-USDT' || upperRaw === 'ETHUSDT') {
    return 'OKX:ETHUSDT';
  }
  if (upperRaw === 'ETH-FUT' || upperRaw === 'ETH-USDT-SWAP' || upperRaw === 'ETHUSDT.P') {
    return 'OKX:ETHUSDT.P';
  }
  if (upperRaw === 'M&M' && market === 'NSE') return 'NSE:M_M';

  // Known indices
  if (upperRaw === 'NIFTY' || upperRaw === 'NIFTY50' || upperRaw === '^NSEI') return 'NSE:NIFTY';
  if (upperRaw === 'BANKNIFTY' || upperRaw === '^NSEBANK') return 'NSE:BANKNIFTY';
  if (upperRaw === 'SENSEX' || upperRaw === '^BSESN') return 'BSE:SENSEX';

  const clean = sanitizeTradingViewSymbolInput(upperRaw);
  if (!clean) return 'OANDA:XAUUSD';
  if (clean.includes(':')) return clean;

  // Yahoo suffix handling
  if (clean.endsWith('.NS')) return `NSE:${clean.slice(0, -3).replace(/[^A-Z0-9_&-]/g, '_')}`;
  if (clean.endsWith('.BO')) return `BSE:${clean.slice(0, -3).replace(/[^A-Z0-9_&-]/g, '_')}`;

  // Explicit market hint
  if (market === 'NSE') {
    // TradingView expects M_M for M&M, etc.
    const nseTicker = clean.replace(/&/g, '_').replace(/-/g, '_');
    return `NSE:${nseTicker}`;
  }
  if (market === 'US') {
    const exchange = KNOWN_US_NYSE_SYMBOLS.has(clean) ? 'NYSE' : 'NASDAQ';
    return `${exchange}:${clean}`;
  }

  return clean;
}

export interface RawTradingViewSearchRow {
  symbol?: string;
  description?: string;
  exchange?: string;
  prefix?: string;
  type?: string;
  currency_code?: string;
  provider_id?: string;
}

export function normalizeTradingViewSearchRow(
  row: RawTradingViewSearchRow,
): TradingViewSymbolResult | null {
  const symbol = typeof row.symbol === 'string' ? stripHtmlTags(row.symbol).toUpperCase() : '';
  if (!symbol) return null;

  const rawPrefix =
    typeof row.prefix === 'string' && row.prefix.trim()
      ? stripHtmlTags(row.prefix)
      : typeof row.exchange === 'string'
        ? stripHtmlTags(row.exchange)
        : '';
  const exchange = rawPrefix.toUpperCase().replace(/\s+/g, '');
  const tvSymbol = exchange ? `${exchange}:${symbol}` : symbol;

  const description =
    typeof row.description === 'string' && row.description.trim()
      ? stripHtmlTags(row.description)
      : symbol;
  const type = typeof row.type === 'string' && row.type.trim() ? row.type.trim().toLowerCase() : 'symbol';
  const currency =
    typeof row.currency_code === 'string' && row.currency_code.trim()
      ? row.currency_code.trim().toUpperCase()
      : undefined;

  return {
    tvSymbol,
    symbol,
    description,
    exchange: exchange || 'GLOBAL',
    type,
    ...(currency ? { currency } : {}),
  };
}
