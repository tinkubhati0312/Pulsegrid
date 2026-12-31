export type MarketCode = 'NSE' | 'US';

export type Timeframe = '1m' | '5m' | '15m' | '1H' | '1D';

export type NavSection =
  | 'screener'
  | 'sectors'
  | 'gold'
  | 'crypto'
  | 'smc'
  | 'orderflow'
  | 'charts'
  | 'autopilot'
  | 'pnl'
  | 'alerts'
  | 'watchlist';

export type ScannerPreset =
  | 'top5'
  | 'all'
  | 'momentum'
  | 'volume_breakout'
  | 'r_factor'
  | 'vwap_cross'
  | 'rsi_extreme'
  | 'bearish';

export type SignalLabel =
  | 'Volume Breakout'
  | 'VWAP Reclaim'
  | 'Strong Momentum'
  | 'RSI Overbought'
  | 'RSI Oversold'
  | 'Support Breakdown'
  | 'Consolidating';

export type SortField =
  | 'symbol'
  | 'price'
  | 'changePct'
  | 'volume'
  | 'relVolume'
  | 'rFactor'
  | 'rsi'
  | 'vwapDiffPct';

export type SortDirection = 'asc' | 'desc';

export interface Candle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface StockQuote {
  symbol: string;
  name: string;
  market: MarketCode;
  sector: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePct: number;
  volume: number;
  avgVolume: number;
  relVolume: number;
  vwap: number;
  vwapDiffPct: number;
  ema20: number;
  ema50: number;
  rsi: number;
  atr: number;
  rFactor: number;
  marketCapLabel: string;
  signal: SignalLabel;
  tickDir: 'up' | 'down' | 'flat';
  tickSeq: number;
  volatility: number;
  candles: Candle[];
  sparkline: number[];
}

export interface MarketIndex {
  id: string;
  name: string;
  market: MarketCode;
  value: number;
  prevClose: number;
  change: number;
  changePct: number;
  tickDir: 'up' | 'down' | 'flat';
}

export type AlertCondition =
  | 'price_above'
  | 'price_below'
  | 'change_pct_above'
  | 'change_pct_below'
  | 'rel_vol_above'
  | 'rsi_above'
  | 'rsi_below'
  | 'r_factor_above';

export interface AlertRule {
  id: string;
  symbol: string;
  market: MarketCode;
  condition: AlertCondition;
  threshold: number;
  note: string;
  enabled: boolean;
  oneShot: boolean;
  cooldownSec: number;
  createdAt: number;
  lastTriggeredAt: number | null;
}

export interface AlertEvent {
  id: string;
  ruleId: string;
  symbol: string;
  market: MarketCode;
  condition: AlertCondition;
  threshold: number;
  observedValue: number;
  priceAtTrigger: number;
  message: string;
  timestamp: number;
  isTest?: boolean;
}

export interface ChartOverlays {
  vwap: boolean;
  ema20: boolean;
  ema50: boolean;
  bollinger: boolean;
  volume: boolean;
  rsi: boolean;
}

export interface FilterCriteria {
  preset: ScannerPreset;
  search: string;
  sector: string; // 'All' or sector name
  minChangePct: string;
  minRelVolume: string;
  sortField: SortField;
  sortDirection: SortDirection;
}

export type FeedStatus = 'loading' | 'live' | 'partial' | 'error';

export interface SectorStat {
  sector: string;
  stockCount: number;
  avgChangePct: number;
  advances: number;
  declines: number;
  avgRFactor: number;
  totalVolume: number;
  topGainer: { symbol: string; changePct: number };
  topLaggard: { symbol: string; changePct: number };
}

export interface MarketQuotesResponse {
  market: MarketCode;
  source: 'yahoo_finance';
  fetchedAt: number;
  exchangeTime: number | null;
  partial: boolean;
  failedCount: number;
  indices: MarketIndex[];
  stocks: StockQuote[];
}

export interface MarketChartResponse {
  symbol: string;
  market: MarketCode;
  timeframe: Timeframe;
  source: 'yahoo_finance';
  fetchedAt: number;
  exchangeTime: number | null;
  candles: Candle[];
  price: number;
  prevClose: number;
}

export type MarketBias = 'bullish' | 'bearish' | 'neutral';

export type TradeSide = 'BUY' | 'SELL';

export interface BiasFactor {
  label: string;
  value: string;
  points: number;
  direction: MarketBias;
}

export interface MarketBiasReport {
  market: MarketCode;
  bias: MarketBias;
  score: number; // -100 to +100
  allowedSide: TradeSide | 'NONE';
  summary: string;
  advances: number;
  declines: number;
  breadthPct: number;
  factors: BiasFactor[];
}

export type InstrumentMode = 'FUT' | 'OPT';

export type InstrumentType = 'FUT' | 'OPT_CE' | 'OPT_PE';

export interface AutoTradeRules {
  enabled: boolean; // Auto-execute qualified setups on live ticks (paper mode)
  instrumentMode: InstrumentMode; // F&O only: Futures ('FUT') or ATM Options ('OPT')
  capital: number; // Total trading capital in market currency
  riskPerTradePct: number; // e.g., 1.0% of capital
  maxOpenPositions: number; // e.g., 3
  maxTradesPerDay: number; // e.g., 5 trades/day hard cap to prevent overtrading
  onePerSector: boolean; // Max 1 trade per sector in Top 5 shortlist & auto-entries
  maxDailyLossPct: number; // e.g., 2.0% daily stop circuit breaker
  minRFactor: number; // e.g., 2.0
  minRelVolume: number; // e.g., 1.25
  allowCounterTrend: boolean; // Allow high-conviction relative strength/weakness trades
  rsiLongMax: number; // Anti-chase ceiling for longs, e.g., 68
  rsiShortMin: number; // Anti-chase floor for shorts, e.g., 28
  target1RR: number; // e.g., 1.5R
  target2RR: number; // e.g., 2.5R
  atrStopMultiplier: number; // e.g., 1.5x ATR
}

export interface SetupCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface AutoTradeCandidate {
  symbol: string;
  name: string;
  market: MarketCode;
  sector: string;
  side: TradeSide;
  price: number;
  changePct: number;
  rFactor: number;
  relVolume: number;
  vwap: number;
  vwapDiffPct: number;
  rsi: number;
  atr: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskPerShare: number;
  quantity: number;
  capitalRequired: number;
  riskAmount: number;
  confidence: number; // 0-100
  sectorAvgRFactor: number;
  counterTrend: boolean;
  qualified: boolean;
  checks: SetupCheck[];
  reason: string;
  instrumentType?: InstrumentType;
  contractLabel?: string;
  lotSize?: number;
  lots?: number;
  expiry?: string;
  strike?: number;
  marginRequired?: number;
  entryBasis?: number;
  fnoAvailable?: boolean;
}

export type ExitReason = 'SL_HIT' | 'T1_HIT' | 'T2_HIT' | 'MANUAL' | 'BIAS_REVERSAL';

export interface PaperPosition {
  id: string;
  symbol: string;
  market: MarketCode;
  sector: string;
  side: TradeSide;
  quantity: number;
  initialQuantity: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  t1Hit: boolean;
  rFactorAtEntry: number;
  relVolumeAtEntry: number;
  biasAtEntry: MarketBias;
  counterTrend: boolean;
  openedAt: number;
  unrealizedPnL: number;
  realizedPnL: number;
  reason: string;
  instrumentType?: InstrumentType;
  contractLabel?: string;
  lotSize?: number;
  lots?: number;
  expiry?: string;
  strike?: number;
  marginRequired?: number;
  entryBasis?: number;
}

export interface ClosedPaperTrade {
  id: string;
  symbol: string;
  market: MarketCode;
  sector: string;
  side: TradeSide;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  pnlPct: number;
  exitReason: ExitReason;
  biasAtEntry: MarketBias;
  openedAt: number;
  closedAt: number;
  note: string;
  instrumentType?: InstrumentType;
  contractLabel?: string;
  lotSize?: number;
  lots?: number;
  expiry?: string;
  strike?: number;
}

export interface AutoPilotState {
  rules: AutoTradeRules;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  dayKey: string; // YYYY-MM-DD for daily loss tracking
}

export type OIBuildupLabel =
  | 'Long Buildup'
  | 'Short Buildup'
  | 'Short Covering'
  | 'Long Unwinding'
  | 'Neutral';

export interface OIStrikeRow {
  strike: number;
  callOI: number;
  callPrevOI: number;
  callChgOI: number;
  callLTP: number;
  callChgPct: number;
  callVolume: number;
  putOI: number;
  putPrevOI: number;
  putChgOI: number;
  putLTP: number;
  putChgPct: number;
  putVolume: number;
}

export interface OIFutureContract {
  contract: string;
  expiry: string;
  ltp: number;
  change: number;
  changePct: number;
  oi: number;
  prevOI: number;
  chgOI: number;
  chgOIPct: number;
  volume: number;
  buildup: OIBuildupLabel;
}

export interface OISnapshotResponse {
  symbol: string;
  source: 'groww_nse_fno';
  fetchedAt: number;
  spotPrice: number;
  spotChange: number;
  spotChangePct: number;
  currentExpiry: string;
  expiryDates: string[];
  lotSize: number;
  atmStrike: number;
  totalCallOI: number;
  totalPutOI: number;
  totalCallChgOI: number;
  totalPutChgOI: number;
  netChgOI: number; // totalPutChgOI - totalCallChgOI (+ bullish, - bearish)
  pcr: number;
  chgPcr: number | null;
  maxPain: number;
  callWall: { strike: number; oi: number };
  putWall: { strike: number; oi: number };
  topCallAdder: { strike: number; chgOI: number };
  topPutAdder: { strike: number; chgOI: number };
  futuresTotalOI: number;
  futuresPrevOI: number;
  futuresChgOI: number;
  futuresChgOIPct: number;
  futuresBuildup: OIBuildupLabel;
  contracts: OIFutureContract[];
  strikes: OIStrikeRow[];
}

export interface OISummaryItem {
  symbol: string;
  futuresOI: number;
  futuresChgOI: number;
  futuresChgOIPct: number;
  spotChangePct: number;
  buildup: OIBuildupLabel;
  pcr: number;
  totalCallChgOI: number;
  totalPutChgOI: number;
  available: boolean;
  lotSize?: number;
  currentExpiry?: string;
  atmStrike?: number;
  nearFutureContract?: string;
  nearFutureLtp?: number;
  nearFutureExpiry?: string;
  atmCallLtp?: number;
  atmPutLtp?: number;
}

export interface OISummaryResponse {
  source: 'groww_nse_fno';
  fetchedAt: number;
  items: OISummaryItem[];
}

export type DepthImbalanceLabel =
  | 'Strong Buyers'
  | 'Buyers Edge'
  | 'Balanced'
  | 'Sellers Edge'
  | 'Strong Sellers'
  | 'Auction / Thin';

export interface DepthLevel {
  level: number;
  price: number;
  qty: number;
  orderCount: number | null;
}

export interface MarketDepthResponse {
  symbol: string;
  displayLabel: string;
  segment: 'CASH' | 'FNO';
  source: 'groww_nse_depth';
  fetchedAt: number;
  exchangeTime: number | null;
  ltp: number;
  change: number;
  changePct: number;
  volume: number;
  lastTradeQty: number;
  totalBuyQty: number;
  totalSellQty: number;
  top5BuyQty: number;
  top5SellQty: number;
  buyPressurePct: number;
  spread: number | null;
  spreadPct: number | null;
  imbalanceSignal: DepthImbalanceLabel;
  lowerCircuit: number;
  upperCircuit: number;
  vwapPrice: number | null;
  isPostCloseOrThin: boolean;
  bids: DepthLevel[];
  asks: DepthLevel[];
}

export type GoldVenueCode = 'binance' | 'kraken' | 'okx' | 'okx_xau';

export interface GoldDomLevel {
  level: number;
  price: number;
  qty: number;
  totalQty: number;
  orderCount: number | null;
}

export interface GoldOrderBook {
  venue: GoldVenueCode;
  venueName: string;
  pairLabel: string;
  fetchedAt: number;
  midPrice: number;
  spread: number | null;
  spreadPct: number | null;
  top5BidQty: number;
  top5AskQty: number;
  buyPressurePct: number;
  imbalanceLabel: DepthImbalanceLabel;
  bids: GoldDomLevel[];
  asks: GoldDomLevel[];
  totalBidQty?: number;
  totalAskQty?: number;
  depthLevels?: number;
}

export interface XauUsdSpreadProfile {
  profile: string;
  bid: number;
  ask: number;
  spread: number;
  spreadBps: number;
}

export interface XauUsdSpotQuote {
  symbol: 'XAUUSD';
  source: 'swissquote' | 'okx_perp';
  price: number;
  bid: number;
  ask: number;
  spread: number;
  spreadBps: number;
  prevClose: number;
  open24h: number;
  dayHigh: number;
  dayLow: number;
  change: number;
  changePct: number;
  volume24hOz: number;
  updatedAt: number;
  profiles: XauUsdSpreadProfile[];
}

export interface XauUsdResponse {
  source: 'swissquote+okx_dom';
  fetchedAt: number;
  spot: XauUsdSpotQuote | null;
  futuresPrice: number | null;
  basisVsFutures: number | null;
  candles: GoldIntradayPoint[];
  orderBook: GoldOrderBook;
  relatedAssets: GoldAssetQuote[];
  sentiment: GoldSentimentReport;
  partial: boolean;
}

export type GoldRelationType = 'inverse' | 'positive' | 'safe_haven' | 'inflation' | 'fx';

export interface GoldAssetQuote {
  symbol: string;
  label: string;
  shortLabel: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  unit: string;
  relation: GoldRelationType;
  goldImpact: 'bullish' | 'bearish' | 'neutral';
  sparkline: number[];
}

export interface GoldSentimentFactor {
  label: string;
  detail: string;
  points: number;
  direction: MarketBias;
}

export interface GoldSentimentReport {
  score: number; // -100 to +100
  label: MarketBias;
  summary: string;
  goldSilverRatio: number | null;
  estimatedMcxPer10g: number | null;
  futuresBasis: number | null;
  factors: GoldSentimentFactor[];
}

export interface GoldIntradayPoint {
  time: number; // unix seconds
  price: number;
}

export interface GoldDeskResponse {
  source: 'yahoo_finance+live_book';
  fetchedAt: number;
  gold: GoldAssetQuote | null;
  xauSpot?: XauUsdSpotQuote | null;
  goldCandles: GoldIntradayPoint[];
  orderBook: GoldOrderBook;
  relatedAssets: GoldAssetQuote[];
  sentiment: GoldSentimentReport;
  partial: boolean;
}

export type GoldNewsCategory = 'ALL' | 'FED' | 'CPI' | 'NFP' | 'USD' | 'GOLD';

export interface GoldNewsItem {
  id: string;
  title: string;
  link: string;
  source: string;
  publishedAt: number;
  category: Exclude<GoldNewsCategory, 'ALL'>;
  goldImpact: 'bullish' | 'bearish' | 'neutral';
}

export interface MacroCalendarEvent {
  id: string;
  title: string;
  country: string;
  date: string;
  timestamp: number;
  impact: 'High' | 'Medium' | 'Low' | 'Holiday';
  forecast: string;
  previous: string;
  category: Exclude<GoldNewsCategory, 'ALL'>;
  goldSensitivity: string;
}

export interface GoldNewsResponse {
  fetchedAt: number;
  calendar: MacroCalendarEvent[];
  news: GoldNewsItem[];
  newsSentimentScore: number; // -100 to +100
}

// ---------- MetaTrader 5 (MT5) Auto-Trade Bridge Types ----------

export type Mt5ExecutionMode = 'dry_run' | 'ea_bridge' | 'metaapi';

export type Mt5OrderAction =
  | 'BUY'
  | 'SELL'
  | 'CLOSE'
  | 'CLOSE_ALL'
  | 'PARTIAL_CLOSE'
  | 'MODIFY_SL';

export type Mt5OrderStatus =
  | 'QUEUED'
  | 'SENT'
  | 'FILLED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'DRY_RUN';

export interface Mt5Settings {
  executionMode: Mt5ExecutionMode;
  autoPunch: boolean;
  syncExits: boolean;
  symbolMap: Record<string, string>;
  maxLots: number;
  defaultLots: number;
  maxOrdersPerDay: number;
  slippagePoints: number;
  magicNumber: number;
  maxSpreadUsd: number;
  killSwitchActive: boolean;
}

export interface Mt5CreateOrderInput {
  action: Mt5OrderAction;
  symbol: string;
  lots?: number;
  entryPrice?: number;
  stopLoss?: number;
  target?: number;
  spreadUsd?: number;
  positionRef?: string;
  ticket?: number;
  closeFraction?: number;
  comment?: string;
  idempotencyKey?: string;
  source?: 'manual' | 'autopilot' | 'kill_switch';
}

export interface Mt5OrderCommand {
  id: string;
  idempotencyKey: string;
  action: Mt5OrderAction;
  symbol: string;
  brokerSymbol: string;
  lots: number;
  entryPrice: number;
  stopLoss: number;
  target: number;
  slippagePoints: number;
  magicNumber: number;
  positionRef?: string;
  ticket?: number;
  closeFraction?: number;
  comment: string;
  source: 'manual' | 'autopilot' | 'kill_switch';
  mode: Mt5ExecutionMode;
  status: Mt5OrderStatus;
  createdAt: number;
  updatedAt: number;
  sentAt?: number;
  filledAt?: number;
  fillPrice?: number;
  brokerTicket?: number;
  retcode?: number;
  error?: string;
  requestedBy: string;
}

export interface Mt5PositionSnapshot {
  ticket: number;
  symbol: string;
  side: 'BUY' | 'SELL';
  lots: number;
  openPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  profit: number;
  swap: number;
  magic: number;
  comment: string;
  openTime: number;
}

export interface Mt5AccountSnapshot {
  broker: string;
  server: string;
  currency: string;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number;
  leverage: number;
  tradeAllowed: boolean;
  terminalConnected: boolean;
  updatedAt: number;
}

export interface Mt5StatusResponse {
  eaSecretConfigured: boolean;
  metaApiConfigured: boolean;
  connected: boolean;
  lastHeartbeatAt: number | null;
  heartbeatAgeSec: number | null;
  settings: Mt5Settings;
  ordersToday: number;
  queuedCount: number;
  account: Mt5AccountSnapshot | null;
  positions: Mt5PositionSnapshot[];
  orders: Mt5OrderCommand[];
  serverTime: number;
}

export interface XauUsdChartResponse {
  symbol: 'XAUUSD';
  timeframe: Timeframe;
  source: 'okx_xau_swap';
  fetchedAt: number;
  candles: Candle[];
  spot: XauUsdSpotQuote | null;
}

// ---------- BTC & ETH Spot & Futures Types ----------

export type CryptoAssetSymbol = 'BTC' | 'ETH';
export type CryptoInstrumentMode = 'SPOT' | 'FUT';

export interface CryptoMarketTicker {
  asset: CryptoAssetSymbol;
  mode: CryptoInstrumentMode;
  instId: string; // e.g. BTC-USDT, BTC-USDT-SWAP, ETH-USDT, ETH-USDT-SWAP
  label: string;
  price: number;
  bid: number;
  ask: number;
  spread: number;
  spreadBps: number;
  open24h: number;
  high24h: number;
  low24h: number;
  change: number;
  changePct: number;
  volume24h: number; // base asset coins
  volume24hUsd: number;
  fundingRatePct?: number; // Futures only (e.g. 0.0100 = 0.01%)
  nextFundingTime?: number;
  openInterestUsd?: number; // Futures only
  basisUsd?: number; // Futures - Spot
  basisPct?: number;
  updatedAt: number;
}

export interface CryptoDeskResponse {
  source: 'okx_crypto';
  fetchedAt: number;
  btcSpot: CryptoMarketTicker | null;
  btcFutures: CryptoMarketTicker | null;
  ethSpot: CryptoMarketTicker | null;
  ethFutures: CryptoMarketTicker | null;
  orderBooks: {
    'BTC-SPOT': GoldOrderBook;
    'BTC-FUT': GoldOrderBook;
    'ETH-SPOT': GoldOrderBook;
    'ETH-FUT': GoldOrderBook;
  };
  candles: {
    'BTC-SPOT': GoldIntradayPoint[];
    'BTC-FUT': GoldIntradayPoint[];
    'ETH-SPOT': GoldIntradayPoint[];
    'ETH-FUT': GoldIntradayPoint[];
  };
  partial: boolean;
}

export interface CryptoChartResponse {
  asset: CryptoAssetSymbol;
  mode: CryptoInstrumentMode;
  instId: string;
  timeframe: Timeframe;
  source: 'okx_crypto';
  fetchedAt: number;
  candles: Candle[];
  ticker: CryptoMarketTicker | null;
}

export type OrderFlowInstrumentKey =
  | 'BTC-FUT'
  | 'ETH-FUT'
  | 'XAUUSD'
  | 'BTC-SPOT'
  | 'ETH-SPOT';

export type OrderFlowFeedSource = 'okx_live_trades' | 'swissquote_fx_spot';

export interface OrderFlowTrade {
  id: string;
  price: number;
  size: number;
  side: 'buy' | 'sell';
  ts: number;
  notional: number;
  bid?: number;
  ask?: number;
  spread?: number;
  deltaPrice?: number;
  lpVenue?: string;
}

export interface OrderFlowBookLevel {
  price: number;
  size: number;
  total: number;
  notional: number;
  cumulativeSize: number;
  lpLabel?: string;
}

export interface OrderFlowOrderBook {
  bids: OrderFlowBookLevel[];
  asks: OrderFlowBookLevel[];
  bestBid: number;
  bestAsk: number;
  spread: number;
  bidTotal: number;
  askTotal: number;
  buyPressurePct: number;
  updatedAt: number;
  bookKind?: 'central_dom' | 'fx_lp_bbo';
  sizeUnit?: string;
}

export interface OrderFlowResponse {
  key: OrderFlowInstrumentKey;
  instId: string;
  label: string;
  unit: string;
  source: OrderFlowFeedSource;
  feedNote?: string;
  fetchedAt: number;
  lastPrice: number;
  trades: OrderFlowTrade[];
  bufferedTradeCount: number;
  orderBook: OrderFlowOrderBook | null;
  backfilling?: boolean;
  isDelta?: boolean;
}
