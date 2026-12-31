import type { MarketCode } from '../types/market';

export interface StockSeed {
  symbol: string;
  yahooSymbol: string;
  name: string;
  market: MarketCode;
  sector: string;
  basePrice: number;
  prevClose: number;
  avgVolume: number;
  marketCapLabel: string;
  volatility: number;
  bias: number;
  volumeBoost: number;
}

export interface IndexSeed {
  id: string;
  yahooSymbol: string;
  name: string;
  market: MarketCode;
  value: number;
  prevClose: number;
}

export const INDEX_SEEDS: IndexSeed[] = [
  { id: 'SPX', yahooSymbol: '^GSPC', name: 'S&P 500', market: 'US', value: 7418.97, prevClose: 7380.0 },
  { id: 'NDX', yahooSymbol: '^NDX', name: 'NASDAQ 100', market: 'US', value: 27924.64, prevClose: 27700.0 },
  { id: 'DJI', yahooSymbol: '^DJI', name: 'DOW JONES', market: 'US', value: 50481.92, prevClose: 50300.0 },
  { id: 'VIX', yahooSymbol: '^VIX', name: 'CBOE VIX', market: 'US', value: 15.43, prevClose: 15.9 },
];

export const STOCK_SEEDS: StockSeed[] = [
  // US Equities Universe (verified Yahoo Finance symbols)
  {
    symbol: 'NVDA',
    yahooSymbol: 'NVDA',
    name: 'NVIDIA Corporation',
    market: 'US',
    sector: 'Semiconductors',
    basePrice: 142.68,
    prevClose: 136.4,
    avgVolume: 215_000_000,
    marketCapLabel: '$3.5T',
    volatility: 0.0042,
    bias: 0.0008,
    volumeBoost: 1.5,
  },
  {
    symbol: 'AAPL',
    yahooSymbol: 'AAPL',
    name: 'Apple Inc.',
    market: 'US',
    sector: 'Technology',
    basePrice: 343.76,
    prevClose: 340.0,
    avgVolume: 48_000_000,
    marketCapLabel: '$5.1T',
    volatility: 0.002,
    bias: 0.00026,
    volumeBoost: 1.2,
  },
  {
    symbol: 'MSFT',
    yahooSymbol: 'MSFT',
    name: 'Microsoft Corporation',
    market: 'US',
    sector: 'Technology',
    basePrice: 448.12,
    prevClose: 441.2,
    avgVolume: 22_000_000,
    marketCapLabel: '$3.3T',
    volatility: 0.0021,
    bias: 0.00035,
    volumeBoost: 1.3,
  },
  {
    symbol: 'TSLA',
    yahooSymbol: 'TSLA',
    name: 'Tesla, Inc.',
    market: 'US',
    sector: 'Auto & EV',
    basePrice: 364.8,
    prevClose: 378.2,
    avgVolume: 88_000_000,
    marketCapLabel: '$1.1T',
    volatility: 0.0051,
    bias: -0.0007,
    volumeBoost: 1.5,
  },
  {
    symbol: 'META',
    yahooSymbol: 'META',
    name: 'Meta Platforms, Inc.',
    market: 'US',
    sector: 'Communication',
    basePrice: 618.4,
    prevClose: 601.5,
    avgVolume: 14_500_000,
    marketCapLabel: '$1.6T',
    volatility: 0.0031,
    bias: 0.00055,
    volumeBoost: 1.4,
  },
  {
    symbol: 'AMZN',
    yahooSymbol: 'AMZN',
    name: 'Amazon.com, Inc.',
    market: 'US',
    sector: 'Consumer',
    basePrice: 224.3,
    prevClose: 219.8,
    avgVolume: 39_000_000,
    marketCapLabel: '$2.3T',
    volatility: 0.0026,
    bias: 0.0004,
    volumeBoost: 1.3,
  },
  {
    symbol: 'AMD',
    yahooSymbol: 'AMD',
    name: 'Advanced Micro Devices',
    market: 'US',
    sector: 'Semiconductors',
    basePrice: 162.45,
    prevClose: 154.9,
    avgVolume: 56_000_000,
    marketCapLabel: '$262B',
    volatility: 0.0044,
    bias: 0.00075,
    volumeBoost: 1.5,
  },
  {
    symbol: 'GOOGL',
    yahooSymbol: 'GOOGL',
    name: 'Alphabet Inc.',
    market: 'US',
    sector: 'Communication',
    basePrice: 194.2,
    prevClose: 192.6,
    avgVolume: 24_000_000,
    marketCapLabel: '$2.4T',
    volatility: 0.0023,
    bias: 0.00022,
    volumeBoost: 1.2,
  },
  {
    symbol: 'PLTR',
    yahooSymbol: 'PLTR',
    name: 'Palantir Technologies',
    market: 'US',
    sector: 'Software',
    basePrice: 74.18,
    prevClose: 70.12,
    avgVolume: 64_000_000,
    marketCapLabel: '$168B',
    volatility: 0.0054,
    bias: 0.00085,
    volumeBoost: 1.6,
  },
  {
    symbol: 'JPM',
    yahooSymbol: 'JPM',
    name: 'JPMorgan Chase & Co.',
    market: 'US',
    sector: 'Financials',
    basePrice: 248.6,
    prevClose: 245.1,
    avgVolume: 9_800_000,
    marketCapLabel: '$698B',
    volatility: 0.0021,
    bias: 0.0003,
    volumeBoost: 1.2,
  },
  {
    symbol: 'NFLX',
    yahooSymbol: 'NFLX',
    name: 'Netflix, Inc.',
    market: 'US',
    sector: 'Communication',
    basePrice: 912.5,
    prevClose: 926.0,
    avgVolume: 4_200_000,
    marketCapLabel: '$392B',
    volatility: 0.0033,
    bias: -0.0004,
    volumeBoost: 1.3,
  },
  {
    symbol: 'XOM',
    yahooSymbol: 'XOM',
    name: 'Exxon Mobil Corporation',
    market: 'US',
    sector: 'Energy',
    basePrice: 118.9,
    prevClose: 120.4,
    avgVolume: 15_600_000,
    marketCapLabel: '$526B',
    volatility: 0.0022,
    bias: -0.00025,
    volumeBoost: 1.0,
  },
  {
    symbol: 'AVGO',
    yahooSymbol: 'AVGO',
    name: 'Broadcom Inc.',
    market: 'US',
    sector: 'Semiconductors',
    basePrice: 214.75,
    prevClose: 208.3,
    avgVolume: 26_000_000,
    marketCapLabel: '$1.0T',
    volatility: 0.0036,
    bias: 0.0006,
    volumeBoost: 1.4,
  },
  {
    symbol: 'COIN',
    yahooSymbol: 'COIN',
    name: 'Coinbase Global, Inc.',
    market: 'US',
    sector: 'Financials',
    basePrice: 274.2,
    prevClose: 288.5,
    avgVolume: 12_800_000,
    marketCapLabel: '$68B',
    volatility: 0.0058,
    bias: -0.0008,
    volumeBoost: 1.5,
  },
];
