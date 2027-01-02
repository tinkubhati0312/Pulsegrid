import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickChart,
  Layers,
  LayoutGrid,
  Lock,
  Monitor,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AlertModal } from './components/AlertModal';
import { AlertsPanel } from './components/AlertsPanel';
import { AuthButton } from './components/AuthButton';
import { AutoPilotView } from './components/AutoPilotView';
import { CryptoDeskView } from './components/CryptoDeskView';
import { GoldDeskView } from './components/GoldDeskView';
import { IntradayBoostBar } from './components/IntradayBoostBar';
import { LoginGateCard } from './components/LoginGateCard';
import { TradingViewChartPanel } from './components/TradingViewChartPanel';
import { MarketPulseStrip } from './components/MarketPulseStrip';
import { PnLAccountView } from './components/PnLAccountView';
import { OrderFlowView } from './components/OrderFlowView';
import { ScreenerTable } from './components/ScreenerTable';
import { SectorHeatmap } from './components/SectorHeatmap';
import { SmartMoneyView } from './components/SmartMoneyView';
import { ToastStack } from './components/ToastStack';
import { ActiveSetupsBar } from './components/ActiveSetupsBar';
import { CommandPalette } from './components/CommandPalette';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import type { OrderFlowInstrumentKey } from './types/market';
import type { OrderFlowTimeframeSec } from './utils/orderFlowAnalytics';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import {
  clearAlertHistoryBatch,
  closePositionAndLogTrade,
  createAlertRuleDoc,
  createClosedTradesBatch,
  createPositionDoc,
  deleteAlertRuleDoc,
  deletePaperDataForMarket,
  ensureUserProfile,
  markPositionT1HitDoc,
  migrateLocalDataToAccount,
  saveAlertEventsBatch,
  saveUserAutoRules,
  saveUserPrefs,
  saveUserWatchlist,
  subscribeUserAccount,
  updateAlertRuleDoc,
} from './services/userStore';
import type {
  AlertEvent,
  AlertRule,
  AutoPilotState,
  AutoTradeCandidate,
  AutoTradeRules,
  Candle,
  ChartOverlays,
  ClosedPaperTrade,
  CryptoDeskResponse,
  FeedStatus,
  FilterCriteria,
  GoldDeskResponse,
  GoldNewsResponse,
  GoldVenueCode,
  MarketCode,
  MarketIndex,
  MarketQuotesResponse,
  Mt5CreateOrderInput,
  Mt5Settings,
  Mt5StatusResponse,
  NavSection,
  OISummaryItem,
  ScannerPreset,
  SortField,
  StockQuote,
  Timeframe,
  XauUsdChartResponse,
  XauUsdResponse,
} from './types/market';
import { buildXauUsdStockQuote } from './utils/xauusdChart';
import {
  mapAppSymbolToTradingView,
  type TradingViewInterval,
} from './utils/tradingView';
import {
  DEFAULT_GOLD_AUTO_RULES,
  computeGoldDailyStats,
  createGoldPositionFromPlan,
  evaluateGoldAutoPilot,
  isGoldFuturesPosition,
  processGoldPaperTick,
  type GoldAutoRules,
  type GoldTradePlan,
} from './utils/goldAutoTrader';
import {
  DEFAULT_XAU_AUTO_RULES,
  computeXauUsdDailyStats,
  createXauUsdPositionFromPlan,
  evaluateXauUsdAutoPilot,
  isXauUsdPosition,
  processXauUsdPaperTick,
  type XauUsdAutoRules,
  type XauUsdTradePlan,
} from './utils/xauusdAutoTrader';
import { computeTradeifyStatus } from './utils/tradeifyRules';
import {
  canOpenGoldTrade,
  compactReasonNote,
  isAnyGoldPosition,
} from './utils/goldGuard';
import {
  DEFAULT_CRYPTO_AUTO_RULES,
  computeCryptoDailyStats,
  createCryptoPositionFromPlan,
  evaluateCryptoAutoPilot,
  isCryptoPosition,
  processCryptoPaperTick,
  type CryptoAutoRules,
  type CryptoDeskSymbol,
  type CryptoTradePlan,
} from './utils/cryptoAutoTrader';
import {
  DEFAULT_AUTO_RULES,
  computeDailyTradesTaken,
  computeMarketBias,
  computeUnrealizedPnL,
  createPaperPositionFromCandidate,
  evaluateAutoTradeCandidates,
  getTodayKey,
  isDailyLossLimitHit,
  isDailyTradeLimitHit,
  pickTopTradeSetups,
  processPaperPositionsTick,
  resolveLivePositionPrice,
} from './utils/autoTrader';
import { formatCompactPnL } from './utils/pnlAnalytics';
import {
  aggregateSectorStats,
  evaluateAlertRule,
  filterAndSortStocks,
  formatPrice,
  formatSignedPct,
  formatTimeShort,
  getConditionLabel,
  getPresetDescription,
  matchesPreset,
  round2,
} from './utils/indicators';
import {
  createInitialIndices,
  createInitialStocks,
} from './utils/marketEngine';
import {
  playAlertChime,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
} from './utils/sound';

const STORAGE_KEY = 'liquidity_observer_state_v1';
const LEGACY_STORAGE_KEY = 'pulsegrid_state_v1';
const GOLD_RULES_KEY = 'liquidity_observer_gold_rules_v1';
const LEGACY_GOLD_RULES_KEY = 'pulsegrid_gold_rules_v1';
const XAU_RULES_KEY = 'liquidity_observer_xau_rules_v1';
const LEGACY_XAU_RULES_KEY = 'pulsegrid_xau_rules_v1';
const CRYPTO_RULES_KEY = 'liquidity_observer_crypto_rules_v1';
const VIEW_MODE_KEY = 'liquidity_observer_view_mode_v1';
const TRADEIFY_MIGRATION_KEY = 'pulsegrid:tradeify-25k-5pct:v2';

function shouldRunTradeifyReset(): boolean {
  try {
    return window.localStorage.getItem(TRADEIFY_MIGRATION_KEY) !== '1';
  } catch {
    return false;
  }
}

type AppViewMode = 'auto' | 'phone' | 'desktop';

function loadViewMode(): AppViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    if (raw === 'phone' || raw === 'desktop' || raw === 'auto') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

function readStorageWithLegacyFallback(primaryKey: string, legacyKey: string): string | null {
  try {
    return window.localStorage.getItem(primaryKey) ?? window.localStorage.getItem(legacyKey);
  } catch {
    return null;
  }
}

function loadGoldRules(): GoldAutoRules {
  try {
    const raw = readStorageWithLegacyFallback(GOLD_RULES_KEY, LEGACY_GOLD_RULES_KEY);
    if (!raw) return DEFAULT_GOLD_AUTO_RULES;
    return { ...DEFAULT_GOLD_AUTO_RULES, ...(JSON.parse(raw) as Partial<GoldAutoRules>) };
  } catch {
    return DEFAULT_GOLD_AUTO_RULES;
  }
}

function loadXauRules(): XauUsdAutoRules {
  try {
    const raw = readStorageWithLegacyFallback(XAU_RULES_KEY, LEGACY_XAU_RULES_KEY);
    if (!raw) return DEFAULT_XAU_AUTO_RULES;
    return { ...DEFAULT_XAU_AUTO_RULES, ...(JSON.parse(raw) as Partial<XauUsdAutoRules>) };
  } catch {
    return DEFAULT_XAU_AUTO_RULES;
  }
}

function loadCryptoRules(): CryptoAutoRules {
  try {
    const raw = window.localStorage.getItem(CRYPTO_RULES_KEY);
    if (!raw) return DEFAULT_CRYPTO_AUTO_RULES;
    return { ...DEFAULT_CRYPTO_AUTO_RULES, ...(JSON.parse(raw) as Partial<CryptoAutoRules>) };
  } catch {
    return DEFAULT_CRYPTO_AUTO_RULES;
  }
}

function LiquidityObserverMark() {
  return (
    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0" aria-hidden="true">
      <rect width="28" height="28" rx="6" className="fill-[#0B111B] dark:fill-[#131D2F]" />
      <rect
        x="0.75"
        y="0.75"
        width="26.5"
        height="26.5"
        rx="5.25"
        fill="none"
        className="stroke-slate-700/70 dark:stroke-slate-700"
        strokeWidth="1.2"
      />
      <path
        d="M7 19.5V12.5M11.5 19.5V8M16 19.5V10.5M20.5 19.5V6"
        stroke="#F59E0B"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path d="M5.5 22.5h17" stroke="#3B82F6" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

type PrimarySectionId = 'markets' | 'smc' | 'charts' | 'execution';

interface PrimarySectionGroup {
  id: PrimarySectionId;
  label: string;
  defaultTab: NavSection;
  items: { id: NavSection; label: string }[];
}

const PRIMARY_SECTIONS: PrimarySectionGroup[] = [
  {
    id: 'markets',
    label: 'Markets',
    defaultTab: 'screener',
    items: [
      { id: 'screener', label: 'Screener' },
      { id: 'sectors', label: 'Sectors' },
      { id: 'gold', label: 'Gold Desk' },
      { id: 'crypto', label: 'Crypto Desk' },
    ],
  },
  {
    id: 'smc',
    label: 'Smart Money',
    defaultTab: 'smc',
    items: [
      { id: 'smc', label: 'SMC Analysis' },
      { id: 'orderflow', label: 'Order Flow & Footprint' },
    ],
  },
  {
    id: 'charts',
    label: 'Charts',
    defaultTab: 'charts',
    items: [{ id: 'charts', label: 'TradingView' }],
  },
  {
    id: 'execution',
    label: 'Execution',
    defaultTab: 'autopilot',
    items: [
      { id: 'autopilot', label: 'Auto-Pilot' },
      { id: 'pnl', label: 'P&L' },
      { id: 'alerts', label: 'Alerts' },
      { id: 'watchlist', label: 'Watchlist' },
    ],
  },
];

function getPrimarySectionForNav(nav: NavSection): PrimarySectionGroup {
  return (
    PRIMARY_SECTIONS.find((sec) => sec.items.some((i) => i.id === nav)) ??
    PRIMARY_SECTIONS[0]
  );
}

const PRESET_TABS: { id: ScannerPreset; label: string }[] = [
  { id: 'top5', label: 'Top Picks' },
  { id: 'all', label: 'All' },
  { id: 'momentum', label: 'Momentum' },
  { id: 'volume_breakout', label: 'Vol Breakout' },
  { id: 'r_factor', label: 'R-Factor' },
  { id: 'vwap_cross', label: 'VWAP Cross' },
  { id: 'rsi_extreme', label: 'RSI Extreme' },
  { id: 'bearish', label: 'Bearish' },
];

const DEFAULT_FILTER: FilterCriteria = {
  preset: 'top5',
  search: '',
  sector: 'All',
  minChangePct: '',
  minRelVolume: '',
  sortField: 'rFactor',
  sortDirection: 'desc',
};

const DEFAULT_OVERLAYS: ChartOverlays = {
  vwap: true,
  ema20: true,
  ema50: false,
  bollinger: false,
  volume: true,
  rsi: false,
};

interface PersistedState {
  market?: MarketCode;
  theme?: 'dark' | 'light';
  soundEnabled?: boolean;
  watchlist?: string[];
  alerts?: AlertRule[];
  alertHistory?: AlertEvent[];
  overlays?: ChartOverlays;
  autoPilot?: AutoPilotState;
}

function loadPersisted(): PersistedState {
  try {
    const raw = readStorageWithLegacyFallback(STORAGE_KEY, LEGACY_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedState;
  } catch {
    return {};
  }
}

function buildStarterAlerts(stocks: StockQuote[]): AlertRule[] {
  const aapl = stocks.find((s) => s.symbol === 'AAPL');
  const nvda = stocks.find((s) => s.symbol === 'NVDA');
  const starter: AlertRule[] = [];
  if (aapl) {
    starter.push({
      id: 'starter-aapl-high',
      symbol: aapl.symbol,
      market: aapl.market,
      condition: 'price_above',
      threshold: Math.round(aapl.price * 1.004 * 100) / 100,
      note: 'Intraday breakout watch',
      enabled: true,
      oneShot: false,
      cooldownSec: 90,
      createdAt: Date.now() - 120_000,
      lastTriggeredAt: null,
    });
  }
  if (nvda) {
    starter.push({
      id: 'starter-nvda-vol',
      symbol: nvda.symbol,
      market: nvda.market,
      condition: 'price_above',
      threshold: Math.round(nvda.price * 1.005 * 100) / 100,
      note: 'Momentum surge check',
      enabled: true,
      oneShot: false,
      cooldownSec: 90,
      createdAt: Date.now() - 100_000,
      lastTriggeredAt: null,
    });
  }
  return starter;
}

export default function App() {
  const initialStocksRef = useRef<StockQuote[] | null>(null);
  if (!initialStocksRef.current) {
    initialStocksRef.current = createInitialStocks();
  }
  const persistedRef = useRef<PersistedState | null>(null);
  if (!persistedRef.current) {
    persistedRef.current = loadPersisted();
  }

  const persisted = persistedRef.current;

  const [market, setMarket] = useState<MarketCode>('US');
  const [navSection, setNavSection] = useState<NavSection>('screener');
  const [commandOpen, setCommandOpen] = useState(false);
  const [orderFlowJump, setOrderFlowJump] = useState<{
    inst: OrderFlowInstrumentKey;
    tfSec?: OrderFlowTimeframeSec;
    nonce: number;
  }>({ inst: 'BTC-FUT', nonce: 0 });
  const [theme, setTheme] = useState<'dark' | 'light'>(persisted.theme ?? 'dark');
  const [viewMode, setViewMode] = useState<AppViewMode>(() => loadViewMode());
  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [isLive, setIsLive] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    persisted.soundEnabled ?? true,
  );
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [overlays, setOverlays] = useState<ChartOverlays>(
    persisted.overlays ?? DEFAULT_OVERLAYS,
  );
  const [filters, setFilters] = useState<FilterCriteria>(DEFAULT_FILTER);

  const [stocks, setStocks] = useState<StockQuote[]>(initialStocksRef.current);
  const [indices, setIndices] = useState<MarketIndex[]>(() =>
    createInitialIndices(),
  );
  const [feedStatus, setFeedStatus] = useState<FeedStatus>('loading');
  const [feedError, setFeedError] = useState<string | null>(null);
  const [lastExchangeTimeMs, setLastExchangeTimeMs] = useState<number | null>(
    null,
  );
  const [lastFetchedAtMs, setLastFetchedAtMs] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [tvSymbol, setTvSymbol] = useState<string>('OANDA:XAUUSD');
  const [tvInterval, setTvInterval] = useState<TradingViewInterval>('5');
  const [xauChartCandlesMap, setXauChartCandlesMap] = useState<Record<string, Candle[]>>({});

  const [selectedSymbol, setSelectedSymbol] = useState<string>('NVDA');
  const [watchlistArr, setWatchlistArr] = useState<string[]>(() => {
    const validUs = new Set(initialStocksRef.current?.map((s) => s.symbol) ?? []);
    const raw = (persisted.watchlist ?? []).filter((s) => validUs.has(s));
    return raw.length > 0 ? raw : ['NVDA', 'AAPL', 'MSFT', 'TSLA'];
  });
  const [alerts, setAlerts] = useState<AlertRule[]>(
    persisted.alerts ?? buildStarterAlerts(initialStocksRef.current),
  );
  const [alertHistory, setAlertHistory] = useState<AlertEvent[]>(
    persisted.alertHistory ?? [],
  );
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [toasts, setToasts] = useState<AlertEvent[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalSymbol, setModalSymbol] = useState('NVDA');
  const [modalPresetPrice, setModalPresetPrice] = useState<number | undefined>(
    undefined,
  );
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null);

  const [desktopPermission, setDesktopPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  });

  const [autoPilot, setAutoPilot] = useState<AutoPilotState>(() => {
    const saved = persisted.autoPilot;
    const today = getTodayKey();
    const runReset = shouldRunTradeifyReset();
    if (!saved || runReset) {
      return {
        rules: { ...DEFAULT_AUTO_RULES, enabled: false },
        openPositions: [],
        closedTrades: [],
        dayKey: today,
      };
    }
    return {
      rules: { ...DEFAULT_AUTO_RULES, ...saved.rules },
      openPositions: Array.isArray(saved.openPositions) ? saved.openPositions : [],
      closedTrades: Array.isArray(saved.closedTrades) ? saved.closedTrades.slice(0, 120) : [],
      dayKey: today,
    };
  });

  const oiSummaryRef = useRef<Map<string, OISummaryItem>>(new Map());

  // Gold Futures, XAUUSD Spot & Crypto BTC/ETH Auto-Pilot state & live refs
  const [autoPilotInitialDesk, setAutoPilotInitialDesk] = useState<'equities' | 'gold' | 'xauusd' | 'crypto' | 'mt5'>('xauusd');
  const [goldRules, setGoldRules] = useState<GoldAutoRules>(() =>
    shouldRunTradeifyReset() ? { ...DEFAULT_GOLD_AUTO_RULES, enabled: false } : loadGoldRules(),
  );
  const goldRulesRef = useRef(goldRules);
  goldRulesRef.current = goldRules;
  const [goldDeskData, setGoldDeskData] = useState<GoldDeskResponse | null>(null);
  const goldDeskRef = useRef<GoldDeskResponse | null>(null);
  goldDeskRef.current = goldDeskData;
  const [goldNewsData, setGoldNewsData] = useState<GoldNewsResponse | null>(null);
  const goldNewsRef = useRef<GoldNewsResponse | null>(null);
  goldNewsRef.current = goldNewsData;

  const [xauRules, setXauRules] = useState<XauUsdAutoRules>(() =>
    shouldRunTradeifyReset() ? { ...DEFAULT_XAU_AUTO_RULES, enabled: false } : loadXauRules(),
  );
  const xauRulesRef = useRef(xauRules);
  xauRulesRef.current = xauRules;
  const [xauVenue, setXauVenue] = useState<GoldVenueCode>('okx_xau');
  const xauVenueRef = useRef<GoldVenueCode>(xauVenue);
  xauVenueRef.current = xauVenue;
  const [xauData, setXauData] = useState<XauUsdResponse | null>(null);
  const xauRef = useRef<XauUsdResponse | null>(null);
  xauRef.current = xauData;

  const [cryptoRules, setCryptoRules] = useState<CryptoAutoRules>(() =>
    shouldRunTradeifyReset() ? { ...DEFAULT_CRYPTO_AUTO_RULES, enabled: false } : loadCryptoRules(),
  );
  const cryptoRulesRef = useRef(cryptoRules);
  cryptoRulesRef.current = cryptoRules;
  const [cryptoData, setCryptoData] = useState<CryptoDeskResponse | null>(null);
  const cryptoRef = useRef<CryptoDeskResponse | null>(null);
  cryptoRef.current = cryptoData;

  // MetaTrader 5 (MT5) Bridge state (authoritative settings/queue live on server)
  const [mt5Status, setMt5Status] = useState<Mt5StatusResponse | null>(null);
  const mt5StatusRef = useRef<Mt5StatusResponse | null>(null);
  mt5StatusRef.current = mt5Status;
  const [mt5Loading, setMt5Loading] = useState(false);
  const [mt5Error, setMt5Error] = useState<string | null>(null);

  // Firebase Auth & Per-User Cloud Sync State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [syncState, setSyncState] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [authError, setAuthError] = useState<string | null>(null);
  const [importingLocal, setImportingLocal] = useState(false);
  const [importBannerDismissed, setImportBannerDismissed] = useState(false);
  const [cloudHasExistingData, setCloudHasExistingData] = useState(true);
  const autoRulesTimerRef = useRef<number | null>(null);
  const cloudLoadedRef = useRef({ alerts: false, positions: false, trades: false });
  const cloudCountsRef = useRef({ alerts: 0, positions: 0, trades: 0 });
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const watchlistRef = useRef(watchlistArr);
  watchlistRef.current = watchlistArr;
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const alertHistoryRef = useRef(alertHistory);
  alertHistoryRef.current = alertHistory;
  const marketRef = useRef(market);
  marketRef.current = market;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Snapshot guest local data counts for optional one-time import after sign-in
  const guestSnapshotRef = useRef<PersistedState>(loadPersisted());
  const localImportableCount = useMemo(() => {
    const snap = guestSnapshotRef.current;
    const customAlerts = (snap.alerts ?? []).filter((a) => !a.id.startsWith('starter-')).length;
    const openPos = snap.autoPilot?.openPositions?.length ?? 0;
    const closed = snap.autoPilot?.closedTrades?.length ?? 0;
    return customAlerts + openPos + closed;
  }, [user]);

  const applyGuestLocalState = useCallback(() => {
    const guest = loadPersisted();
    guestSnapshotRef.current = guest;
    setMarket('US');
    setTheme(guest.theme ?? 'dark');
    setSoundEnabled(guest.soundEnabled ?? true);
    setOverlays(guest.overlays ?? DEFAULT_OVERLAYS);
    const validUs = new Set(initialStocksRef.current?.map((s) => s.symbol) ?? []);
    const guestWatch = (guest.watchlist ?? []).filter((s) => validUs.has(s));
    setWatchlistArr(guestWatch.length > 0 ? guestWatch : ['NVDA', 'AAPL', 'MSFT', 'TSLA']);
    setAlerts(guest.alerts ?? buildStarterAlerts(initialStocksRef.current ?? []));
    setAlertHistory(guest.alertHistory ?? []);
    const saved = guest.autoPilot;
    const today = getTodayKey();
    setAutoPilot(
      saved
        ? {
            rules: { ...DEFAULT_AUTO_RULES, ...saved.rules },
            openPositions: Array.isArray(saved.openPositions) ? saved.openPositions : [],
            closedTrades: Array.isArray(saved.closedTrades)
              ? saved.closedTrades.slice(0, 120)
              : [],
            dayKey: today,
          }
        : {
            rules: DEFAULT_AUTO_RULES,
            openPositions: [],
            closedTrades: [],
            dayKey: today,
          },
    );
  }, []);

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  // Global keyboard shortcut: Cmd/Ctrl + K opens Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track narrow phone Chrome viewport (<640px)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsNarrowScreen(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const isPhoneView = viewMode === 'phone' || (viewMode === 'auto' && isNarrowScreen);

  // Persist user data cleanly to localStorage only while signed out (prevents cross-user leakage)
  useEffect(() => {
    if (!authReady || user) return;
    try {
      const payload: PersistedState = {
        market,
        theme,
        soundEnabled,
        watchlist: watchlistArr,
        alerts,
        alertHistory: alertHistory.slice(0, 60),
        overlays,
        autoPilot: {
          ...autoPilot,
          closedTrades: autoPilot.closedTrades.slice(0, 120),
        },
      };
      guestSnapshotRef.current = payload;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [authReady, user, market, theme, soundEnabled, watchlistArr, alerts, alertHistory, overlays, autoPilot]);

  // Listen to Firebase Auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError(null);
      if (!nextUser) {
        setSyncState('local');
        setCloudHasExistingData(true);
        setImportBannerDismissed(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to signed-in user's isolated Firestore account data
  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    let unsubAccount: (() => void) | null = null;
    setSyncState('syncing');
    cloudLoadedRef.current = { alerts: false, positions: false, trades: false };
    cloudCountsRef.current = { alerts: 0, positions: 0, trades: 0 };

    const updateEmptyFlag = () => {
      const loaded = cloudLoadedRef.current;
      if (loaded.alerts && loaded.positions && loaded.trades) {
        const total =
          cloudCountsRef.current.alerts +
          cloudCountsRef.current.positions +
          cloudCountsRef.current.trades;
        setCloudHasExistingData(total > 0);
      }
    };

    const boot = async () => {
      try {
        await ensureUserProfile(user, {
          market: marketRef.current,
          theme: themeRef.current,
          soundEnabled: soundRef.current,
          watchlist: watchlistRef.current,
          overlays: overlaysRef.current,
          autoRules: autoPilotRef.current.rules,
        });
        if (!active) return;

        unsubAccount = subscribeUserAccount(user.uid, {
          onProfile: (profile) => {
            if (!active) return;
            setMarket('US');
            setTheme(profile.theme);
            setSoundEnabled(profile.soundEnabled);
            const validUs = new Set(initialStocksRef.current?.map((s) => s.symbol) ?? []);
            const filteredWatch = profile.watchlist.filter((s) => validUs.has(s));
            setWatchlistArr(filteredWatch.length > 0 ? filteredWatch : ['NVDA', 'AAPL', 'MSFT', 'TSLA']);
            setOverlays(profile.overlays);
            setAutoPilot((prev) => ({
              ...prev,
              rules: profile.autoRules,
            }));
            setSyncState('synced');
          },
          onAlerts: (cloudAlerts) => {
            if (!active) return;
            cloudLoadedRef.current.alerts = true;
            cloudCountsRef.current.alerts = cloudAlerts.length;
            setAlerts(cloudAlerts);
            updateEmptyFlag();
          },
          onAlertHistory: (cloudHistory) => {
            if (!active) return;
            setAlertHistory(cloudHistory);
          },
          onPositions: (cloudPositions) => {
            if (!active) return;
            cloudLoadedRef.current.positions = true;
            cloudCountsRef.current.positions = cloudPositions.length;
            setAutoPilot((prev) => ({
              ...prev,
              openPositions: cloudPositions,
            }));
            updateEmptyFlag();
          },
          onTrades: (cloudTrades) => {
            if (!active) return;
            cloudLoadedRef.current.trades = true;
            cloudCountsRef.current.trades = cloudTrades.length;
            setAutoPilot((prev) => ({
              ...prev,
              closedTrades: cloudTrades,
            }));
            updateEmptyFlag();
          },
          getLivePrice: (m, sym) => {
            if (sym === 'XAUUSD') {
              return xauRef.current?.spot?.price;
            }
            if (sym === 'GC=F' || sym === 'MGC' || sym === 'GC') {
              return goldDeskRef.current?.gold?.price;
            }
            const q = prevStocksRef.current.get(sym);
            return q && q.market === m ? q.price : undefined;
          },
          getOiSummary: (sym) => oiSummaryRef.current.get(sym),
          onError: () => {
            if (!active) return;
            setSyncState('error');
            setAuthError('Unable to sync cloud data. Please check permissions or try again.');
          },
        });
      } catch {
        if (!active) return;
        setSyncState('error');
        setAuthError('Failed to connect to your cloud account. Please retry sign-in.');
      }
    };

    void boot();

    return () => {
      active = false;
      if (unsubAccount) unsubAccount();
      if (autoRulesTimerRef.current) {
        window.clearTimeout(autoRulesTimerRef.current);
        autoRulesTimerRef.current = null;
      }
    };
  }, [authReady, user]);

  // Refs to read fresh values inside the live market tick interval
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  const autoPilotRef = useRef(autoPilot);
  autoPilotRef.current = autoPilot;
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const navRef = useRef(navSection);
  navRef.current = navSection;
  const prevStocksRef = useRef<Map<string, StockQuote>>(
    new Map(initialStocksRef.current.map((s) => [s.symbol, s])),
  );

  const dispatchNotificationEvents = useCallback((events: AlertEvent[]) => {
    if (events.length === 0) return;

    setAlertHistory((prev) => [...events, ...prev].slice(0, 60));
    setToasts((prev) => [...events, ...prev].slice(0, 4));

    const currentUid = userRef.current?.uid;
    if (currentUid) {
      void saveAlertEventsBatch(currentUid, events).catch(() => setSyncState('error'));
    }

    if (navRef.current !== 'alerts') {
      setUnreadAlerts((n) => n + events.length);
    }

    if (soundRef.current) {
      playAlertChime();
    }

    for (const ev of events) {
      sendBrowserNotification(`Liquidity Observer · ${ev.symbol}`, ev.message);
      window.setTimeout(() => {
        setToasts((curr) => curr.filter((t) => t.id !== ev.id));
      }, 6500);
    }
  }, []);

  // Fetch real live market quotes & indices for active exchange from backend proxy
  const fetchLiveQuotes = useCallback(
    async (targetMarket: MarketCode, force = false) => {
      if (force) setIsRefreshing(true);
      try {
        const res = await fetch(
          `/api/market/quotes?market=${encodeURIComponent(targetMarket)}${force ? '&force=1' : ''}`,
        );
        if (!res.ok) {
          throw new Error(`Feed returned HTTP ${res.status}`);
        }
        const data = (await res.json()) as MarketQuotesResponse;
        if (!Array.isArray(data.stocks) || data.stocks.length === 0) {
          throw new Error('Empty market quote response');
        }

        const nowMs = Date.now();
        const prevMap = prevStocksRef.current;
        const triggeredEvents: AlertEvent[] = [];
        const triggeredRuleIds = new Set<string>();
        const oneShotIds = new Set<string>();

        const activeRules = alertsRef.current;
        for (const stock of data.stocks) {
          const prevStock = prevMap.get(stock.symbol);
          for (const rule of activeRules) {
            const evalRes = evaluateAlertRule(rule, stock, prevStock, nowMs);
            if (evalRes?.triggered) {
              triggeredRuleIds.add(rule.id);
              if (rule.oneShot) oneShotIds.add(rule.id);
              triggeredEvents.push({
                id: `${rule.id}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
                ruleId: rule.id,
                symbol: stock.symbol,
                market: stock.market,
                condition: rule.condition,
                threshold: rule.threshold,
                observedValue: evalRes.observedValue,
                priceAtTrigger: stock.price,
                message: evalRes.message,
                timestamp: nowMs,
              });
            }
          }
          prevMap.set(stock.symbol, stock);
        }

        setStocks((prevStocks) => {
          const incomingByKey = new Map(
            data.stocks.map((s) => [`${s.market}:${s.symbol}`, s]),
          );
          return prevStocks.map(
            (s) => incomingByKey.get(`${s.market}:${s.symbol}`) ?? s,
          );
        });

        setIndices((prevIndices) => {
          const incomingIdx = new Map(data.indices.map((i) => [i.id, i]));
          return prevIndices.map((i) => incomingIdx.get(i.id) ?? i);
        });

        setFeedStatus(data.partial ? 'partial' : 'live');
        setFeedError(null);
        setLastFetchedAtMs(data.fetchedAt);
        if (data.exchangeTime) {
          setLastExchangeTimeMs(data.exchangeTime * 1000);
        }

        if (triggeredRuleIds.size > 0) {
          const currentUid = userRef.current?.uid;
          setAlerts((prevRules) =>
            prevRules.map((r) =>
              triggeredRuleIds.has(r.id)
                ? {
                    ...r,
                    lastTriggeredAt: nowMs,
                    enabled: oneShotIds.has(r.id) ? false : r.enabled,
                  }
                : r,
            ),
          );
          if (currentUid) {
            for (const ruleId of triggeredRuleIds) {
              const existingRule = activeRules.find((r) => r.id === ruleId);
              if (!existingRule) continue;
              void updateAlertRuleDoc(currentUid, ruleId, {
                lastTriggeredAt: nowMs,
                enabled: oneShotIds.has(ruleId) ? false : existingRule.enabled,
              }).catch(() => setSyncState('error'));
            }
          }
          dispatchNotificationEvents(triggeredEvents);
        }

        // Automated Paper-Trading Tick (updates live MTM P&L, SL/T1/T2 exits & auto-entries)
        const ap = autoPilotRef.current;
        const today = getTodayKey(nowMs);
        const tickResult = processPaperPositionsTick(
          ap.openPositions,
          data.stocks,
          nowMs,
          oiSummaryRef.current,
        );
        let nextOpen = tickResult.openPositions;
        const nextClosed =
          tickResult.closedTrades.length > 0
            ? [...tickResult.closedTrades, ...ap.closedTrades].slice(0, 120)
            : ap.closedTrades;

        const autoEvents: AlertEvent[] = tickResult.events.map((ev) => ({
          id: `ap-exit-${ev.symbol}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
          ruleId: 'autopilot',
          symbol: ev.symbol,
          market: ev.market,
          condition: 'price_above',
          threshold: 0,
          observedValue: 0,
          priceAtTrigger: 0,
          message: ev.message,
          timestamp: nowMs,
        }));

        if (
          Boolean(userRef.current) &&
          ap.rules.enabled &&
          !isDailyLossLimitHit(nextClosed, nextOpen, ap.rules, targetMarket, today) &&
          !isDailyTradeLimitHit(nextOpen, nextClosed, ap.rules, targetMarket, today)
        ) {
          const marketOpenPositions = nextOpen.filter((p) => p.market === targetMarket);
          const remainingSlots = Math.max(0, ap.rules.maxOpenPositions - marketOpenPositions.length);
          const dailyCap = Math.max(1, Math.round(ap.rules.maxTradesPerDay || 5));
          const tradesTakenToday = computeDailyTradesTaken(
            nextOpen,
            nextClosed,
            targetMarket,
            today,
          );
          const remainingDailyTrades = Math.max(0, dailyCap - tradesTakenToday);
          const allowedEntries = Math.min(remainingSlots, remainingDailyTrades);

          if (allowedEntries > 0) {
            const liveBias = computeMarketBias(data.indices, data.stocks, targetMarket);
            const liveSectors = aggregateSectorStats(data.stocks);
            const candidates = evaluateAutoTradeCandidates(
              data.stocks,
              liveBias,
              liveSectors,
              ap.rules,
              oiSummaryRef.current,
            );
            const openSymbols = new Set(marketOpenPositions.map((p) => p.symbol));
            const recentClosedCutoff = nowMs - 5 * 60_000;
            const recentlyClosedSymbols = new Set(
              nextClosed
                .filter((t) => t.market === targetMarket && t.closedAt >= recentClosedCutoff)
                .map((t) => t.symbol),
            );
            const eligible = candidates.filter(
              (c) =>
                c.qualified &&
                !openSymbols.has(c.symbol) &&
                !recentlyClosedSymbols.has(c.symbol),
            );
            const toEnter = pickTopTradeSetups(
              eligible,
              allowedEntries,
              ap.rules.onePerSector,
            );

            if (toEnter.length > 0) {
              const newPositions = toEnter.map((c) =>
                createPaperPositionFromCandidate(c, liveBias.bias, nowMs),
              );
              nextOpen = [...newPositions, ...nextOpen];
              for (const pos of newPositions) {
                const label = pos.contractLabel || pos.symbol;
                const lotsCount = pos.lots ?? 1;
                autoEvents.push({
                  id: `ap-entry-${pos.symbol}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
                  ruleId: 'autopilot',
                  symbol: pos.symbol,
                  market: pos.market,
                  condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
                  threshold: pos.entryPrice,
                  observedValue: pos.entryPrice,
                  priceAtTrigger: pos.entryPrice,
                  message: `Auto Entry ${pos.side} ${label} · ${lotsCount} lot (${pos.quantity}) @ ${formatPrice(pos.entryPrice, pos.market)} (SL ${formatPrice(pos.stopLoss, pos.market)})`,
                  timestamp: nowMs,
                });
              }
            }
          }
        }

        // Quota-safe cloud persistence: ONLY write on discrete position open / T1 / SL / T2 transitions
        const currentUid = userRef.current?.uid;
        if (currentUid) {
          const prevOpenById = new Map(ap.openPositions.map((p) => [p.id, p]));
          const nextOpenById = new Map(nextOpen.map((p) => [p.id, p]));
          const handledTradeIds = new Set<string>();

          // 1. Newly opened auto-entry positions
          for (const pos of nextOpen) {
            if (!prevOpenById.has(pos.id)) {
              void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
            }
          }

          // 2. Partial T1 hits (update SL to Cost & qty)
          for (const pos of nextOpen) {
            const prevPos = prevOpenById.get(pos.id);
            if (prevPos && !prevPos.t1Hit && pos.t1Hit) {
              void markPositionT1HitDoc(currentUid, pos).catch(() => setSyncState('error'));
            }
          }

          // 3. Full closes (SL / T2) atomically delete position + append closed trade
          for (const prevPos of ap.openPositions) {
            if (!nextOpenById.has(prevPos.id)) {
              const matchedTrade = tickResult.closedTrades.find(
                (t) =>
                  t.symbol === prevPos.symbol &&
                  t.openedAt === prevPos.openedAt &&
                  (t.exitReason === 'SL_HIT' || t.exitReason === 'T2_HIT'),
              );
              if (matchedTrade) {
                handledTradeIds.add(matchedTrade.id);
                void closePositionAndLogTrade(currentUid, prevPos.id, matchedTrade).catch(() =>
                  setSyncState('error'),
                );
              }
            }
          }

          // 4. Standalone partial T1 trade journal entries
          const partialTrades = tickResult.closedTrades.filter(
            (t) => !handledTradeIds.has(t.id),
          );
          if (partialTrades.length > 0) {
            void createClosedTradesBatch(currentUid, partialTrades).catch(() =>
              setSyncState('error'),
            );
          }
        }

        if (
          tickResult.closedTrades.length > 0 ||
          nextOpen !== ap.openPositions ||
          ap.openPositions.length > 0
        ) {
          setAutoPilot((prev) => ({
            ...prev,
            dayKey: today,
            openPositions: nextOpen,
            closedTrades: nextClosed,
          }));
        }

        if (autoEvents.length > 0) {
          dispatchNotificationEvents(autoEvents);
        }
      } catch (err) {
        setFeedStatus('error');
        setFeedError(
          err instanceof Error
            ? err.message
            : 'Unable to reach live market feed.',
        );
      } finally {
        if (force) setIsRefreshing(false);
      }
    },
    [dispatchNotificationEvents],
  );

  // Initial fetch on mount / market change + live 15s polling
  useEffect(() => {
    setFeedStatus((prev) => (prev === 'error' ? 'loading' : prev));
    void fetchLiveQuotes(market);
  }, [market, fetchLiveQuotes]);

  useEffect(() => {
    if (!isLive) return;
    const intervalId = window.setInterval(() => {
      void fetchLiveQuotes(market);
    }, 15_000);
    return () => window.clearInterval(intervalId);
  }, [isLive, market, fetchLiveQuotes]);

  // Persist Gold & XAUUSD Auto-Pilot settings locally
  useEffect(() => {
    try {
      window.localStorage.setItem(GOLD_RULES_KEY, JSON.stringify(goldRules));
    } catch {
      // Ignore quota errors
    }
  }, [goldRules]);

  useEffect(() => {
    try {
      window.localStorage.setItem(XAU_RULES_KEY, JSON.stringify(xauRules));
    } catch {
      // Ignore quota errors
    }
  }, [xauRules]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CRYPTO_RULES_KEY, JSON.stringify(cryptoRules));
    } catch {
      // Ignore quota errors
    }
  }, [cryptoRules]);

  // Mark one-time Tradeify 25K 2-Step Lite local reset migration complete after initial render
  useEffect(() => {
    try {
      if (window.localStorage.getItem(TRADEIFY_MIGRATION_KEY) !== '1') {
        window.localStorage.setItem(TRADEIFY_MIGRATION_KEY, '1');
      }
    } catch {
      // Ignore quota errors
    }
  }, []);

  // Live COMEX Gold Futures polling & automated entry/exit engine (signed-in accounts)
  const runGoldTick = useCallback(async () => {
    try {
      const res = await fetch('/api/market/gold?venue=binance');
      if (!res.ok) return;
      const desk = (await res.json()) as GoldDeskResponse;
      goldDeskRef.current = desk;
      setGoldDeskData(desk);

      const livePrice = desk.gold?.price ?? 0;
      if (livePrice <= 0) return;

      const currentUid = userRef.current?.uid;
      if (!currentUid) return;

      const nowMs = Date.now();
      const today = getTodayKey(nowMs);
      const ap = autoPilotRef.current;
      const gRules = goldRulesRef.current;
      const evaluation = evaluateGoldAutoPilot(desk, goldNewsRef.current, gRules, nowMs);

      // 1. Update open Gold positions & evaluate SL / T1 / T2 / Macro Flip exits
      const tickRes = processGoldPaperTick(
        ap.openPositions,
        livePrice,
        evaluation.macroFlipAgainst,
        gRules,
        nowMs,
      );
      let nextOpen = tickRes.openPositions;
      const nextClosed =
        tickRes.closedTrades.length > 0
          ? [...tickRes.closedTrades, ...ap.closedTrades].slice(0, 120)
          : ap.closedTrades;

      const goldEvents: AlertEvent[] = tickRes.events.map((ev) => ({
        id: `gold-exit-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
        ruleId: 'autopilot',
        symbol: ev.symbol,
        market: 'US',
        condition: 'price_above',
        threshold: livePrice,
        observedValue: livePrice,
        priceAtTrigger: livePrice,
        message: ev.message,
        timestamp: nowMs,
      }));

      // 2. Auto-entry when Gold Auto: ON, no open gold trade, within daily limits & event clear
      const stats = computeGoldDailyStats(nextOpen, nextClosed, today);
      const maxLossUsd = (gRules.capital * gRules.maxDailyLossPct) / 100;
      const lossHalted = maxLossUsd > 0 && stats.total <= -maxLossUsd;
      const capHit = stats.tradesTaken >= Math.max(1, Math.round(gRules.maxTradesPerDay));
      const recentGoldClose = nextClosed.find(
        (t) => isAnyGoldPosition(t) && t.closedAt >= nowMs - 5 * 60_000,
      );
      const goldGate = evaluation.preferredPlan
        ? canOpenGoldTrade(nextOpen, evaluation.preferredPlan.side)
        : { allowed: false, blockedReason: null };

      if (
        gRules.enabled &&
        stats.openCount === 0 &&
        goldGate.allowed &&
        !lossHalted &&
        !capHit &&
        !recentGoldClose &&
        !evaluation.macroBlackout.active &&
        evaluation.preferredPlan?.qualified
      ) {
        const plan = evaluation.preferredPlan;
        const pos = createGoldPositionFromPlan(plan, evaluation.bias, nowMs);
        nextOpen = [pos, ...nextOpen];
        goldEvents.push({
          id: `gold-entry-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
          ruleId: 'autopilot',
          symbol: pos.symbol,
          market: 'US',
          condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
          threshold: pos.entryPrice,
          observedValue: pos.entryPrice,
          priceAtTrigger: pos.entryPrice,
          message: compactReasonNote(
            `Gold Auto ${pos.side} ${plan.contractLabel} @ $${pos.entryPrice.toFixed(2)} — ${plan.reason}`,
            280,
          ),
          timestamp: nowMs,
        });
      }

      // 3. Quota-safe discrete Firestore persistence
      const prevOpenById = new Map(ap.openPositions.map((p) => [p.id, p]));
      const nextOpenById = new Map(nextOpen.map((p) => [p.id, p]));
      const handledTradeIds = new Set<string>();

      for (const pos of nextOpen) {
        if (isGoldFuturesPosition(pos) && !prevOpenById.has(pos.id)) {
          void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
        } else if (isGoldFuturesPosition(pos)) {
          const prevPos = prevOpenById.get(pos.id);
          if (prevPos && !prevPos.t1Hit && pos.t1Hit) {
            void markPositionT1HitDoc(currentUid, pos).catch(() => setSyncState('error'));
          }
        }
      }

      for (const prevPos of ap.openPositions) {
        if (isGoldFuturesPosition(prevPos) && !nextOpenById.has(prevPos.id)) {
          const matchedTrade = tickRes.closedTrades.find(
            (t) =>
              t.openedAt === prevPos.openedAt &&
              (t.exitReason === 'SL_HIT' ||
                t.exitReason === 'T2_HIT' ||
                t.exitReason === 'BIAS_REVERSAL'),
          );
          if (matchedTrade) {
            handledTradeIds.add(matchedTrade.id);
            void closePositionAndLogTrade(currentUid, prevPos.id, matchedTrade).catch(() =>
              setSyncState('error'),
            );
          }
        }
      }

      const partialTrades = tickRes.closedTrades.filter((t) => !handledTradeIds.has(t.id));
      if (partialTrades.length > 0) {
        void createClosedTradesBatch(currentUid, partialTrades).catch(() =>
          setSyncState('error'),
        );
      }

      if (
        tickRes.closedTrades.length > 0 ||
        nextOpen !== ap.openPositions ||
        ap.openPositions.some(isGoldFuturesPosition)
      ) {
        setAutoPilot((prev) => ({
          ...prev,
          dayKey: today,
          openPositions: nextOpen,
          closedTrades: nextClosed,
        }));
      }

      if (goldEvents.length > 0) {
        dispatchNotificationEvents(goldEvents);
      }
    } catch {
      // Transient gold feed error — keep cached data
    }
  }, [dispatchNotificationEvents]);

  useEffect(() => {
    if (!authReady) return;
    if (!user && navSection !== 'autopilot') return;
    let active = true;
    const loadNews = async () => {
      try {
        const res = await fetch('/api/market/gold-news');
        if (!res.ok) return;
        const json = (await res.json()) as GoldNewsResponse;
        if (active) {
          goldNewsRef.current = json;
          setGoldNewsData(json);
        }
      } catch {
        // Ignore transient news hiccup
      }
    };
    void runGoldTick();
    void loadNews();
    if (!isLive) return () => { active = false; };
    const deskId = window.setInterval(() => {
      void runGoldTick();
    }, 15_000);
    const newsId = window.setInterval(() => {
      void loadNews();
    }, 180_000);
    return () => {
      active = false;
      window.clearInterval(deskId);
      window.clearInterval(newsId);
    };
  }, [authReady, user, isLive, navSection, runGoldTick]);

  // Live Spot XAU/USD + 10-layer DOM polling & automated entry/exit engine
  const runXauTick = useCallback(
    async (venueOverride?: GoldVenueCode) => {
      try {
        const targetVenue = venueOverride ?? xauVenueRef.current;
        const res = await fetch(
          `/api/market/xauusd?venue=${encodeURIComponent(targetVenue)}`,
        );
        if (!res.ok) return;
        const payload = (await res.json()) as XauUsdResponse;
        xauRef.current = payload;
        setXauData(payload);

        const xauEvalQuote = buildXauUsdStockQuote(
          payload.spot ?? null,
          xauCandlesRef.current,
        );
        if (xauEvalQuote.price > 0) {
          const prevXauQuote = prevXauStockRef.current ?? undefined;
          const alertNowMs = Date.now();
          const xauAlertRules = alertsRef.current.filter(
            (r) => r.enabled && r.symbol === 'XAUUSD',
          );
          const firedXauEvents: AlertEvent[] = [];
          const firedRuleIds = new Set<string>();
          const oneShotXauIds = new Set<string>();

          for (const rule of xauAlertRules) {
            const evalRes = evaluateAlertRule(rule, xauEvalQuote, prevXauQuote, alertNowMs);
            if (evalRes?.triggered) {
              firedRuleIds.add(rule.id);
              if (rule.oneShot) oneShotXauIds.add(rule.id);
              firedXauEvents.push({
                id: `${rule.id}-${alertNowMs}-${Math.random().toString(36).slice(2, 6)}`,
                ruleId: rule.id,
                symbol: 'XAUUSD',
                market: 'US',
                condition: rule.condition,
                threshold: rule.threshold,
                observedValue: evalRes.observedValue,
                priceAtTrigger: xauEvalQuote.price,
                message: evalRes.message,
                timestamp: alertNowMs,
              });
            }
          }
          prevXauStockRef.current = xauEvalQuote;

          if (firedRuleIds.size > 0) {
            const uidForAlerts = userRef.current?.uid;
            setAlerts((prevRules) =>
              prevRules.map((r) =>
                firedRuleIds.has(r.id)
                  ? {
                      ...r,
                      lastTriggeredAt: alertNowMs,
                      enabled: oneShotXauIds.has(r.id) ? false : r.enabled,
                    }
                  : r,
              ),
            );
            if (uidForAlerts) {
              for (const ruleId of firedRuleIds) {
                const existingRule = xauAlertRules.find((r) => r.id === ruleId);
                if (!existingRule) continue;
                void updateAlertRuleDoc(uidForAlerts, ruleId, {
                  lastTriggeredAt: alertNowMs,
                  enabled: oneShotXauIds.has(ruleId) ? false : existingRule.enabled,
                }).catch(() => setSyncState('error'));
              }
            }
            dispatchNotificationEvents(firedXauEvents);
          }
        }

        const livePrice = payload.spot?.price ?? 0;
        if (livePrice <= 0) return;

        const currentUid = userRef.current?.uid;
        if (!currentUid) return;

        const nowMs = Date.now();
        const today = getTodayKey(nowMs);
        const ap = autoPilotRef.current;
        const rules = xauRulesRef.current;
        const evaluation = evaluateXauUsdAutoPilot(
          payload,
          goldNewsRef.current,
          rules,
          nowMs,
        );

        // 1. Update open XAUUSD positions & evaluate SL / T1 / T2 / Flip exits
        const tickRes = processXauUsdPaperTick(
          ap.openPositions,
          livePrice,
          evaluation.macroFlipAgainst,
          evaluation.domFlipAgainst,
          rules,
          nowMs,
        );
        let nextOpen = tickRes.openPositions;
        const nextClosed =
          tickRes.closedTrades.length > 0
            ? [...tickRes.closedTrades, ...ap.closedTrades].slice(0, 120)
            : ap.closedTrades;

        const xauEvents: AlertEvent[] = tickRes.events.map((ev) => ({
          id: `xau-exit-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
          ruleId: 'autopilot',
          symbol: ev.symbol,
          market: 'US',
          condition: 'price_above',
          threshold: livePrice,
          observedValue: livePrice,
          priceAtTrigger: livePrice,
          message: ev.message,
          timestamp: nowMs,
        }));

        // 2. Auto-entry when XAU Auto: ON, flat, within Tradeify 25K limits & event clear
        const stats = computeXauUsdDailyStats(nextOpen, nextClosed, today);
        const xauOpenForTradeify = nextOpen.filter(isXauUsdPosition);
        const xauClosedForTradeify = nextClosed.filter(isXauUsdPosition);
        const tradeifyStatus = computeTradeifyStatus({
          stage: rules.tradeifyStage ?? 'phase1',
          startingBalance: rules.capital,
          openPositions: xauOpenForTradeify,
          closedTrades: xauClosedForTradeify,
          nowMs,
        });
        const maxLossUsd = (rules.capital * rules.maxDailyLossPct) / 100;
        const softDailyHalted =
          rules.softDailyLossGuard === true && maxLossUsd > 0 && stats.total <= -maxLossUsd;
        const lossHalted = tradeifyStatus.ddSafetyHalted || softDailyHalted;
        const capHit =
          stats.tradesTaken >= Math.max(1, Math.round(rules.maxTradesPerDay)) ||
          tradeifyStatus.consistencyDayCapHit;
        const weekendBlocked =
          rules.enforceWeekendFlat !== false && tradeifyStatus.weekendCutoff.blockNewEntries;
        const cooldownMs = Math.max(5, rules.cooldownMinutes ?? 30) * 60_000;
        const recentXauClose = nextClosed.find(
          (t) => isAnyGoldPosition(t) && t.closedAt >= nowMs - cooldownMs,
        );
        const xauGate = evaluation.preferredPlan
          ? canOpenGoldTrade(nextOpen, evaluation.preferredPlan.side)
          : { allowed: false, blockedReason: null };

        if (
          rules.enabled &&
          stats.openCount === 0 &&
          xauGate.allowed &&
          !lossHalted &&
          !capHit &&
          !weekendBlocked &&
          !recentXauClose &&
          !evaluation.macroBlackout.active &&
          evaluation.preferredPlan?.qualified
        ) {
          const plan = evaluation.preferredPlan;
          const pos = createXauUsdPositionFromPlan(plan, evaluation.bias, nowMs);
          nextOpen = [pos, ...nextOpen];
          xauEvents.push({
            id: `xau-entry-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
            ruleId: 'autopilot',
            symbol: pos.symbol,
            market: 'US',
            condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
            threshold: pos.entryPrice,
            observedValue: pos.entryPrice,
            priceAtTrigger: pos.entryPrice,
            message: compactReasonNote(
              `XAUUSD Auto ${pos.side} ${plan.lotCode}L (${plan.quantity} oz) @ $${pos.entryPrice.toFixed(2)} — ${plan.reason}`,
              280,
            ),
            timestamp: nowMs,
          });
        }

        // 3. MT5 Bridge Auto-Punch Mirroring (runs only when explicitly armed)
        const mt5Snap = mt5StatusRef.current;
        const canMt5Mirror = Boolean(
          mt5Snap?.settings.autoPunch && !mt5Snap.settings.killSwitchActive,
        );
        const mt5Headers = async () => {
          const activeUser = userRef.current;
          if (!activeUser) return null;
          const idToken = await activeUser.getIdToken();
          return {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          };
        };
        const fireMt5Mirror = (cmd: Mt5CreateOrderInput) => {
          void (async () => {
            try {
              const headers = await mt5Headers();
              if (!headers) return;
              const resp = await fetch('/api/mt5/orders', {
                method: 'POST',
                headers,
                body: JSON.stringify(cmd),
              });
              const body = (await resp.json().catch(() => null)) as {
                status?: Mt5StatusResponse;
              } | null;
              if (body?.status) {
                mt5StatusRef.current = body.status;
                setMt5Status(body.status);
              }
            } catch {
              // Keep paper engine running cleanly if MT5 bridge is transiently unreachable
            }
          })();
        };

        // 4. Quota-safe discrete Firestore persistence
        const prevOpenById = new Map(ap.openPositions.map((p) => [p.id, p]));
        const nextOpenById = new Map(nextOpen.map((p) => [p.id, p]));
        const handledTradeIds = new Set<string>();

        for (const pos of nextOpen) {
          if (isXauUsdPosition(pos) && !prevOpenById.has(pos.id)) {
            void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
            const mt5HasOpposing = ap.openPositions.some(
              (p) => isAnyGoldPosition(p) && p.side !== pos.side,
            );
            if (canMt5Mirror && !mt5HasOpposing) {
              const lots = Math.max(0.01, Math.round((pos.quantity / 100) * 100) / 100);
              fireMt5Mirror({
                action: pos.side,
                symbol: 'XAUUSD',
                lots,
                entryPrice: pos.entryPrice,
                stopLoss: pos.stopLoss,
                target: pos.target2,
                spreadUsd: payload.spot?.spread,
                positionRef: pos.id,
                comment: `LO_AP_${pos.side}`,
                idempotencyKey: `xau-entry-${pos.id}`,
                source: 'autopilot',
              });
            }
          } else if (isXauUsdPosition(pos)) {
            const prevPos = prevOpenById.get(pos.id);
            if (prevPos && !prevPos.t1Hit && pos.t1Hit) {
              void markPositionT1HitDoc(currentUid, pos).catch(() => setSyncState('error'));
              if (canMt5Mirror && mt5Snap?.settings.syncExits) {
                fireMt5Mirror({
                  action: 'PARTIAL_CLOSE',
                  symbol: 'XAUUSD',
                  closeFraction: 0.5,
                  positionRef: pos.id,
                  comment: 'LO_AP_T1',
                  idempotencyKey: `xau-t1-${pos.id}`,
                  source: 'autopilot',
                });
                fireMt5Mirror({
                  action: 'MODIFY_SL',
                  symbol: 'XAUUSD',
                  stopLoss: pos.stopLoss,
                  target: pos.target2,
                  positionRef: pos.id,
                  comment: 'LO_AP_COST',
                  idempotencyKey: `xau-cost-${pos.id}`,
                  source: 'autopilot',
                });
              }
            }
          }
        }

        for (const prevPos of ap.openPositions) {
          if (isXauUsdPosition(prevPos) && !nextOpenById.has(prevPos.id)) {
            const matchedTrade = tickRes.closedTrades.find(
              (t) =>
                t.openedAt === prevPos.openedAt &&
                (t.exitReason === 'SL_HIT' ||
                  t.exitReason === 'T2_HIT' ||
                  t.exitReason === 'BIAS_REVERSAL'),
            );
            if (matchedTrade) {
              handledTradeIds.add(matchedTrade.id);
              void closePositionAndLogTrade(currentUid, prevPos.id, matchedTrade).catch(() =>
                setSyncState('error'),
              );
              if (canMt5Mirror && mt5Snap?.settings.syncExits) {
                fireMt5Mirror({
                  action: 'CLOSE',
                  symbol: 'XAUUSD',
                  positionRef: prevPos.id,
                  comment: `LO_${matchedTrade.exitReason}`,
                  idempotencyKey: `xau-exit-${matchedTrade.id}`,
                  source: 'autopilot',
                });
              }
            }
          }
        }

        const partialTrades = tickRes.closedTrades.filter((t) => !handledTradeIds.has(t.id));
        if (partialTrades.length > 0) {
          void createClosedTradesBatch(currentUid, partialTrades).catch(() =>
            setSyncState('error'),
          );
        }

        if (
          tickRes.closedTrades.length > 0 ||
          nextOpen !== ap.openPositions ||
          ap.openPositions.some(isXauUsdPosition)
        ) {
          setAutoPilot((prev) => ({
            ...prev,
            dayKey: today,
            openPositions: nextOpen,
            closedTrades: nextClosed,
          }));
        }

        if (xauEvents.length > 0) {
          dispatchNotificationEvents(xauEvents);
        }
      } catch {
        // Transient XAUUSD feed error — keep cached data
      }
    },
    [dispatchNotificationEvents],
  );

  useEffect(() => {
    if (!authReady) return;
    const isXauActive = navSection === 'autopilot' || navSection === 'gold';
    void runXauTick(xauVenue);
    if (!isLive) return;
    const pollMs = isXauActive ? 5_000 : 18_000;
    const id = window.setInterval(() => {
      void runXauTick();
    }, pollMs);
    return () => window.clearInterval(id);
  }, [authReady, isLive, navSection, xauVenue, runXauTick]);

  // Live BTC & ETH Spot + Perpetual Futures polling & automated entry/exit engine
  const runCryptoTick = useCallback(
    async (force = false) => {
      try {
        const res = await fetch(`/api/market/crypto${force ? '?force=1' : ''}`);
        if (!res.ok) return;
        const payload = (await res.json()) as CryptoDeskResponse;
        cryptoRef.current = payload;
        setCryptoData(payload);

        const pricesBySymbol: Partial<Record<CryptoDeskSymbol, number>> = {
          'BTC-SPOT': payload.btcSpot?.price,
          'BTC-FUT': payload.btcFutures?.price,
          'ETH-SPOT': payload.ethSpot?.price,
          'ETH-FUT': payload.ethFutures?.price,
        };

        const currentUid = userRef.current?.uid;
        if (!currentUid) return;

        const nowMs = Date.now();
        const today = getTodayKey(nowMs);
        const ap = autoPilotRef.current;
        const cRules = cryptoRulesRef.current;
        const evaluation = evaluateCryptoAutoPilot(payload, cRules);

        // 1. Update open Crypto positions & evaluate SL / T1 (50% cut + SL at Cost) / T2 exits
        const tickRes = processCryptoPaperTick(
          ap.openPositions,
          pricesBySymbol,
          evaluation.domFlipAgainst,
          cRules,
          nowMs,
        );
        let nextOpen = tickRes.openPositions;
        const nextClosed =
          tickRes.closedTrades.length > 0
            ? [...tickRes.closedTrades, ...ap.closedTrades].slice(0, 120)
            : ap.closedTrades;

        const cryptoEvents: AlertEvent[] = tickRes.events.map((ev) => ({
          id: `crypto-exit-${ev.symbol}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
          ruleId: 'autopilot',
          symbol: ev.symbol,
          market: 'US',
          condition: 'price_above',
          threshold: pricesBySymbol[ev.symbol as CryptoDeskSymbol] ?? 0,
          observedValue: pricesBySymbol[ev.symbol as CryptoDeskSymbol] ?? 0,
          priceAtTrigger: pricesBySymbol[ev.symbol as CryptoDeskSymbol] ?? 0,
          message: ev.message,
          timestamp: nowMs,
        }));

        // 2. Auto-entry when Crypto Auto: ON, slots available, and within daily caps
        const stats = computeCryptoDailyStats(nextOpen, nextClosed, today);
        const maxLossUsd = (cRules.capital * cRules.maxDailyLossPct) / 100;
        const lossHalted = maxLossUsd > 0 && stats.total <= -maxLossUsd;
        const capHit = stats.tradesTaken >= Math.max(1, Math.round(cRules.maxTradesPerDay));
        const maxSlots = Math.max(1, Math.round(cRules.maxOpenPositions));

        if (cRules.enabled && !lossHalted && !capHit && stats.openCount < maxSlots) {
          let openCount = stats.openCount;
          let tradesCount = stats.tradesTaken;
          const openSyms = new Set(nextOpen.filter(isCryptoPosition).map((p) => p.symbol));

          for (const plan of evaluation.qualifiedPlans) {
            if (openCount >= maxSlots || tradesCount >= Math.max(1, Math.round(cRules.maxTradesPerDay))) {
              break;
            }
            if (openSyms.has(plan.symbol)) continue;
            const recentlyClosedSame = nextClosed.find(
              (t) => t.symbol === plan.symbol && t.closedAt >= nowMs - 5 * 60_000,
            );
            if (recentlyClosedSame) continue;

            const bias = plan.asset === 'ETH' ? evaluation.ethBias : evaluation.btcBias;
            const pos = createCryptoPositionFromPlan(plan, bias, nowMs);
            nextOpen = [pos, ...nextOpen];
            openSyms.add(plan.symbol);
            openCount += 1;
            tradesCount += 1;
            cryptoEvents.push({
              id: `crypto-entry-${plan.symbol}-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
              ruleId: 'autopilot',
              symbol: pos.symbol,
              market: 'US',
              condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
              threshold: pos.entryPrice,
              observedValue: pos.entryPrice,
              priceAtTrigger: pos.entryPrice,
              message: `Crypto Auto ${pos.side} ${plan.contractLabel} @ $${pos.entryPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })} (SL $${pos.stopLoss.toFixed(2)})`,
              timestamp: nowMs,
            });
          }
        }

        // 3. Discrete Firestore persistence
        const prevOpenById = new Map(ap.openPositions.map((p) => [p.id, p]));
        const nextOpenById = new Map(nextOpen.map((p) => [p.id, p]));
        const handledTradeIds = new Set<string>();

        for (const pos of nextOpen) {
          if (isCryptoPosition(pos) && !prevOpenById.has(pos.id)) {
            void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
          } else if (isCryptoPosition(pos)) {
            const prevPos = prevOpenById.get(pos.id);
            if (prevPos && !prevPos.t1Hit && pos.t1Hit) {
              void markPositionT1HitDoc(currentUid, pos).catch(() => setSyncState('error'));
            }
          }
        }

        for (const prevPos of ap.openPositions) {
          if (isCryptoPosition(prevPos) && !nextOpenById.has(prevPos.id)) {
            const matchedTrade = tickRes.closedTrades.find(
              (t) =>
                t.symbol === prevPos.symbol &&
                t.openedAt === prevPos.openedAt &&
                (t.exitReason === 'SL_HIT' ||
                  t.exitReason === 'T2_HIT' ||
                  t.exitReason === 'BIAS_REVERSAL'),
            );
            if (matchedTrade) {
              handledTradeIds.add(matchedTrade.id);
              void closePositionAndLogTrade(currentUid, prevPos.id, matchedTrade).catch(() =>
                setSyncState('error'),
              );
            }
          }
        }

        const partialTrades = tickRes.closedTrades.filter((t) => !handledTradeIds.has(t.id));
        if (partialTrades.length > 0) {
          void createClosedTradesBatch(currentUid, partialTrades).catch(() =>
            setSyncState('error'),
          );
        }

        if (
          tickRes.closedTrades.length > 0 ||
          nextOpen !== ap.openPositions ||
          ap.openPositions.some(isCryptoPosition)
        ) {
          setAutoPilot((prev) => ({
            ...prev,
            dayKey: today,
            openPositions: nextOpen,
            closedTrades: nextClosed,
          }));
        }

        if (cryptoEvents.length > 0) {
          dispatchNotificationEvents(cryptoEvents);
        }
      } catch {
        // Transient crypto feed error — keep cached data
      }
    },
    [dispatchNotificationEvents],
  );

  useEffect(() => {
    if (!authReady) return;
    const isCryptoActive = navSection === 'crypto' || navSection === 'autopilot';
    void runCryptoTick(false);
    if (!isLive) return;
    const pollMs = isCryptoActive ? 6_000 : 18_000;
    const id = window.setInterval(() => {
      void runCryptoTick(false);
    }, pollMs);
    return () => window.clearInterval(id);
  }, [authReady, isLive, navSection, runCryptoTick]);

  // MT5 Bridge polling & Firebase-authenticated command helpers
  const refreshMt5Status = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) {
      setMt5Status(null);
      return;
    }
    setMt5Loading(true);
    try {
      const idToken = await activeUser.getIdToken();
      const resp = await fetch('/api/mt5/status', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        setMt5Error(body.error ?? `MT5 status HTTP ${resp.status}`);
        return;
      }
      const payload = (await resp.json()) as Mt5StatusResponse;
      mt5StatusRef.current = payload;
      setMt5Status(payload);
      setMt5Error(null);
    } catch {
      setMt5Error('Unable to reach MT5 bridge service.');
    } finally {
      setMt5Loading(false);
    }
  }, []);

  const handleUpdateMt5Settings = useCallback(async (patch: Partial<Mt5Settings>) => {
    const activeUser = userRef.current;
    if (!activeUser) throw new Error('Sign in required.');
    const idToken = await activeUser.getIdToken();
    const resp = await fetch('/api/mt5/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(patch),
    });
    const data = (await resp.json().catch(() => ({}))) as Mt5StatusResponse & { error?: string };
    if (!resp.ok) {
      const msg = data.error ?? `Unable to update MT5 settings (${resp.status}).`;
      setMt5Error(msg);
      throw new Error(msg);
    }
    mt5StatusRef.current = data;
    setMt5Status(data);
    setMt5Error(null);
  }, []);

  const handlePunchMt5Order = useCallback(
    async (input: Mt5CreateOrderInput): Promise<{ ok: boolean; error?: string }> => {
      const activeUser = userRef.current;
      if (!activeUser) return { ok: false, error: 'Sign in required.' };
      try {
        const idToken = await activeUser.getIdToken();
        const resp = await fetch('/api/mt5/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(input),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          error?: string;
          status?: Mt5StatusResponse;
        };
        if (data.status) {
          mt5StatusRef.current = data.status;
          setMt5Status(data.status);
        }
        if (!resp.ok) {
          return { ok: false, error: data.error ?? `Order rejected (${resp.status}).` };
        }
        setMt5Error(null);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error reaching MT5 bridge.' };
      }
    },
    [],
  );

  const handleCancelMt5Order = useCallback(async (orderId: string) => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    try {
      const idToken = await activeUser.getIdToken();
      const resp = await fetch(`/api/mt5/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = (await resp.json().catch(() => ({}))) as { status?: Mt5StatusResponse };
      if (data.status) {
        mt5StatusRef.current = data.status;
        setMt5Status(data.status);
      }
    } catch {
      setMt5Error('Unable to cancel MT5 order.');
    }
  }, []);

  const handleClearMt5DryRun = useCallback(async (): Promise<number> => {
    const activeUser = userRef.current;
    if (!activeUser) return 0;
    const idToken = await activeUser.getIdToken();
    const resp = await fetch('/api/mt5/orders/clear-dry-run', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = (await resp.json().catch(() => ({}))) as {
      removed?: number;
      status?: Mt5StatusResponse;
    };
    if (data.status) {
      mt5StatusRef.current = data.status;
      setMt5Status(data.status);
    }
    return data.removed ?? 0;
  }, []);

  const handleKillSwitchMt5 = useCallback(async (active: boolean, closeAll: boolean) => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    try {
      const idToken = await activeUser.getIdToken();
      const resp = await fetch('/api/mt5/kill-switch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ active, closeAll }),
      });
      const data = (await resp.json().catch(() => ({}))) as { status?: Mt5StatusResponse };
      if (data.status) {
        mt5StatusRef.current = data.status;
        setMt5Status(data.status);
      }
      setMt5Error(null);
    } catch {
      setMt5Error('Unable to trigger MT5 Kill Switch.');
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setMt5Status(null);
      return;
    }
    void refreshMt5Status();
    const pollMs = navSection === 'autopilot' ? 4_000 : 15_000;
    const id = window.setInterval(() => {
      void refreshMt5Status();
    }, pollMs);
    return () => window.clearInterval(id);
  }, [authReady, user, navSection, refreshMt5Status]);

  // Fetch background XAU/USD candles exclusively for Auto-Pilot ATR/EMA calculations
  useEffect(() => {
    if (navSection !== 'autopilot') return;
    let cancelled = false;

    const loadXauChart = async () => {
      try {
        const res = await fetch(`/api/market/xauusd/chart?tf=${encodeURIComponent(timeframe)}`);
        if (!res.ok) return;
        const payload = (await res.json()) as XauUsdChartResponse;
        if (!cancelled && Array.isArray(payload.candles) && payload.candles.length > 0) {
          setXauChartCandlesMap((prev) => ({
            ...prev,
            [timeframe]: payload.candles,
          }));
        }
      } catch {
        // Keep cached XAU/USD candles if network hiccups
      }
    };

    void loadXauChart();
    if (!isLive) return () => { cancelled = true; };
    const id = window.setInterval(() => {
      void loadXauChart();
    }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [navSection, timeframe, isLive]);

  const watchlistSet = useMemo(() => new Set(watchlistArr), [watchlistArr]);

  const marketStocks = useMemo(
    () => stocks.filter((s) => s.market === market),
    [stocks, market],
  );

  const marketIndices = useMemo(
    () => indices.filter((i) => i.market === market),
    [indices, market],
  );

  const xauSpotStock = useMemo(
    () => buildXauUsdStockQuote(xauData?.spot ?? null, xauChartCandlesMap[timeframe] ?? []),
    [xauData?.spot, xauChartCandlesMap, timeframe],
  );
  const xauCandlesRef = useRef<Candle[]>([]);
  xauCandlesRef.current = xauChartCandlesMap[timeframe] ?? [];
  const prevXauStockRef = useRef<StockQuote | null>(null);

  const stockMap = useMemo(() => {
    const map = new Map(stocks.map((s) => [s.symbol, s]));
    if (xauSpotStock.price > 0) {
      map.set('XAUUSD', xauSpotStock);
    }
    return map;
  }, [stocks, xauSpotStock]);

  const sectors = useMemo(
    () => ['All', ...Array.from(new Set(marketStocks.map((s) => s.sector))).sort()],
    [marketStocks],
  );

  const sectorStats = useMemo(
    () => aggregateSectorStats(marketStocks),
    [marketStocks],
  );

  const biasReport = useMemo(
    () => computeMarketBias(marketIndices, marketStocks, market),
    [marketIndices, marketStocks, market],
  );

  const autoCandidates = useMemo(
    () =>
      evaluateAutoTradeCandidates(
        marketStocks,
        biasReport,
        sectorStats,
        autoPilot.rules,
        oiSummaryRef.current,
      ),
    [marketStocks, biasReport, sectorStats, autoPilot.rules],
  );

  const openPositionsCount = useMemo(
    () =>
      autoPilot.openPositions.filter(
        (p) =>
          p.market === market ||
          isGoldFuturesPosition(p) ||
          isXauUsdPosition(p) ||
          isCryptoPosition(p),
      ).length,
    [autoPilot.openPositions, market],
  );

  const accountActivitySummary = useMemo(() => {
    const realized = autoPilot.closedTrades
      .filter((t) => t.market === market)
      .reduce((sum, t) => sum + (Number.isFinite(t.pnl) ? t.pnl : 0), 0);
    const unrealized = autoPilot.openPositions
      .filter((p) => p.market === market)
      .reduce((sum, p) => sum + (Number.isFinite(p.unrealizedPnL) ? p.unrealizedPnL : 0), 0);
    const hasActivity =
      autoPilot.closedTrades.some((t) => t.market === market) ||
      autoPilot.openPositions.some((p) => p.market === market);
    return { total: realized + unrealized, hasActivity };
  }, [autoPilot.closedTrades, autoPilot.openPositions, market]);

  const top5DailyLimit = Math.max(1, Math.round(autoPilot.rules.maxTradesPerDay || 5));

  const top5FocusStocks = useMemo(() => {
    const picked = pickTopTradeSetups(
      autoCandidates,
      top5DailyLimit,
      autoPilot.rules.onePerSector,
    );
    const bySymbol = new Map(marketStocks.map((s) => [s.symbol, s]));
    const resolved: StockQuote[] = [];
    const seen = new Set<string>();
    for (const c of picked) {
      const q = bySymbol.get(c.symbol);
      if (q && !seen.has(q.symbol)) {
        resolved.push(q);
        seen.add(q.symbol);
      }
    }
    // If fewer qualified setups exist (e.g. neutral market), top up with strongest R-Factor leaders
    if (resolved.length < top5DailyLimit) {
      const fallback = [...marketStocks].sort((a, b) => b.rFactor - a.rFactor);
      for (const q of fallback) {
        if (resolved.length >= top5DailyLimit) break;
        if (!seen.has(q.symbol)) {
          resolved.push(q);
          seen.add(q.symbol);
        }
      }
    }
    return resolved;
  }, [autoCandidates, marketStocks, top5DailyLimit, autoPilot.rules.onePerSector]);

  const top5SymbolsKey = useMemo(
    () => top5FocusStocks.map((s) => s.symbol).join(','),
    [top5FocusStocks],
  );

  const presetCounts = useMemo(() => {
    const base =
      navSection === 'watchlist'
        ? marketStocks.filter((s) => watchlistSet.has(s.symbol))
        : marketStocks;
    const counts: Record<ScannerPreset, number> = {
      top5:
        navSection === 'watchlist'
          ? Math.min(top5DailyLimit, base.length)
          : top5FocusStocks.length,
      all: base.length,
      momentum: 0,
      volume_breakout: 0,
      r_factor: 0,
      vwap_cross: 0,
      rsi_extreme: 0,
      bearish: 0,
    };
    for (const stock of base) {
      if (matchesPreset(stock, 'momentum')) counts.momentum += 1;
      if (matchesPreset(stock, 'volume_breakout')) counts.volume_breakout += 1;
      if (matchesPreset(stock, 'r_factor')) counts.r_factor += 1;
      if (matchesPreset(stock, 'vwap_cross')) counts.vwap_cross += 1;
      if (matchesPreset(stock, 'rsi_extreme')) counts.rsi_extreme += 1;
      if (matchesPreset(stock, 'bearish')) counts.bearish += 1;
    }
    return counts;
  }, [marketStocks, navSection, watchlistSet, top5DailyLimit, top5FocusStocks.length]);

  const filteredStocks = useMemo(() => {
    if (filters.preset === 'top5' && navSection !== 'watchlist') {
      const query = filters.search.trim().toLowerCase();
      const hasExtraFilter =
        query.length > 0 ||
        filters.sector !== 'All' ||
        filters.minChangePct.trim() !== '' ||
        filters.minRelVolume.trim() !== '';
      if (!hasExtraFilter) {
        return top5FocusStocks;
      }
    }
    return filterAndSortStocks(
      marketStocks,
      filters,
      watchlistSet,
      navSection === 'watchlist',
    );
  }, [marketStocks, filters, watchlistSet, navSection, top5FocusStocks]);

  const selectedStock = useMemo(() => {
    const found = marketStocks.find((s) => s.symbol === selectedSymbol);
    return found ?? marketStocks[0];
  }, [marketStocks, selectedSymbol]);

  const activeChartStock = tvSymbol === 'OANDA:XAUUSD' ? xauSpotStock : selectedStock;

  const alertCountBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const rule of alerts) {
      if (!rule.enabled) continue;
      map.set(rule.symbol, (map.get(rule.symbol) ?? 0) + 1);
    }
    return map;
  }, [alerts]);

  const handleToggleTheme = () => {
    const next: 'dark' | 'light' = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    const currentUid = userRef.current?.uid;
    if (currentUid) {
      void saveUserPrefs(currentUid, { theme: next }).catch(() => setSyncState('error'));
    }
  };

  const handleTogglePhoneView = () => {
    setViewMode(isPhoneView ? 'desktop' : 'phone');
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    const currentUid = userRef.current?.uid;
    if (currentUid) {
      void saveUserPrefs(currentUid, { soundEnabled: next }).catch(() =>
        setSyncState('error'),
      );
    }
  };

  const handleToggleOverlay = (key: keyof ChartOverlays) => {
    setOverlays((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const currentUid = userRef.current?.uid;
      if (currentUid) {
        void saveUserPrefs(currentUid, { overlays: next }).catch(() =>
          setSyncState('error'),
        );
      }
      return next;
    });
  };

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Add "${window.location.hostname}" under Firebase Authentication → Authorized domains to sign in on this link.`,
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups for this site.');
      } else {
        setAuthError('Google sign-in failed. Please try again.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      applyGuestLocalState();
    } catch {
      setAuthError('Could not sign out. Please try again.');
    }
  };

  const handleImportLocalData = async () => {
    const currentUid = userRef.current?.uid;
    if (!currentUid) return;
    setImportingLocal(true);
    try {
      const guest = guestSnapshotRef.current;
      const customAlerts = (guest.alerts ?? []).filter((a) => !a.id.startsWith('starter-'));
      const res = await migrateLocalDataToAccount(currentUid, {
        market: guest.market ?? market,
        theme: guest.theme ?? theme,
        soundEnabled: guest.soundEnabled ?? soundEnabled,
        watchlist: guest.watchlist ?? watchlistArr,
        overlays: guest.overlays ?? overlays,
        autoRules: { ...DEFAULT_AUTO_RULES, ...(guest.autoPilot?.rules ?? {}) },
        alerts: customAlerts,
        openPositions: guest.autoPilot?.openPositions ?? [],
        closedTrades: guest.autoPilot?.closedTrades ?? [],
      });
      setImportBannerDismissed(true);
      setCloudHasExistingData(true);
      dispatchNotificationEvents([
        {
          id: `local-import-${Date.now()}`,
          ruleId: 'account',
          symbol: 'CLOUD',
          market,
          condition: 'price_above',
          threshold: 0,
          observedValue: 0,
          priceAtTrigger: 0,
          message: `Imported ${res.importedAlerts} alert(s), ${res.importedPositions} open position(s), and ${res.importedTrades} trade(s) to your account.`,
          timestamp: Date.now(),
          isTest: true,
        },
      ]);
    } catch {
      setAuthError('Import failed. Please try again.');
    } finally {
      setImportingLocal(false);
    }
  };

  const handleNavChange = (next: NavSection) => {
    setNavSection(next);
    if (next === 'alerts') setUnreadAlerts(0);
  };

  const handleToggleWatchlist = (symbol: string) => {
    setWatchlistArr((prev) => {
      const next = prev.includes(symbol)
        ? prev.filter((s) => s !== symbol)
        : [...prev, symbol];
      const currentUid = userRef.current?.uid;
      if (currentUid) {
        void saveUserWatchlist(currentUid, next).catch(() => setSyncState('error'));
      }
      return next;
    });
  };

  const handleSortChange = (field: SortField) => {
    setFilters((prev) =>
      prev.sortField === field
        ? { ...prev, sortDirection: prev.sortDirection === 'desc' ? 'asc' : 'desc' }
        : { ...prev, sortField: field, sortDirection: field === 'symbol' ? 'asc' : 'desc' },
    );
  };

  const handleOpenAlertModal = (symbol: string, presetPrice?: number) => {
    setEditingRule(null);
    setModalSymbol(symbol);
    setModalPresetPrice(presetPrice);
    setModalOpen(true);
  };

  const handleSaveAlert = (
    draft: Omit<AlertRule, 'id' | 'createdAt' | 'lastTriggeredAt'>,
    editId?: string,
  ) => {
    const currentUid = userRef.current?.uid;
    if (editId) {
      setAlerts((prev) =>
        prev.map((r) => (r.id === editId ? { ...r, ...draft } : r)),
      );
      if (currentUid) {
        void updateAlertRuleDoc(currentUid, editId, draft).catch(() =>
          setSyncState('error'),
        );
      }
      return;
    }
    const newRule: AlertRule = {
      ...draft,
      id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      lastTriggeredAt: null,
    };
    setAlerts((prev) => [newRule, ...prev]);
    if (currentUid) {
      void createAlertRuleDoc(currentUid, newRule).catch(() => setSyncState('error'));
    }
  };

  const handleTestRule = (rule: AlertRule) => {
    const quote = stockMap.get(rule.symbol);
    const price = quote?.price ?? rule.threshold;
    const nowMs = Date.now();
    const targetStr = rule.condition.startsWith('price_')
      ? formatPrice(rule.threshold, rule.market)
      : rule.condition.startsWith('change_pct_')
        ? `${rule.threshold >= 0 ? '+' : ''}${rule.threshold.toFixed(2)}%`
        : rule.condition === 'rel_vol_above'
          ? `${rule.threshold.toFixed(2)}x`
          : rule.threshold.toFixed(1);

    const event: AlertEvent = {
      id: `test-${rule.id}-${nowMs}`,
      ruleId: rule.id,
      symbol: rule.symbol,
      market: rule.market,
      condition: rule.condition,
      threshold: rule.threshold,
      observedValue: price,
      priceAtTrigger: price,
      message: `${rule.symbol}: ${getConditionLabel(rule.condition)} ${targetStr}`,
      timestamp: nowMs,
      isTest: true,
    };
    dispatchNotificationEvents([event]);
  };

  const handleViewChartForSymbol = (symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    const quote = stockMap.get(symbol) ?? stockMap.get(clean);
    if (quote) {
      if (quote.market !== market) setMarket(quote.market);
      setSelectedSymbol(quote.symbol);
      setTvSymbol(mapAppSymbolToTradingView(quote.symbol, quote.market));
    } else {
      setTvSymbol(mapAppSymbolToTradingView(clean));
    }
    setNavSection('charts');
  };

  const handleRequestDesktopPermission = async () => {
    const res = await requestBrowserNotificationPermission();
    setDesktopPermission(res);
  };

  const handleUpdateAutoRules = (patch: Partial<AutoTradeRules>) => {
    const nextRules = { ...autoPilotRef.current.rules, ...patch };
    setAutoPilot((prev) => ({
      ...prev,
      rules: { ...prev.rules, ...patch },
    }));
    const currentUid = userRef.current?.uid;
    if (currentUid) {
      if (autoRulesTimerRef.current) window.clearTimeout(autoRulesTimerRef.current);
      autoRulesTimerRef.current = window.setTimeout(() => {
        void saveUserAutoRules(currentUid, nextRules).catch(() =>
          setSyncState('error'),
        );
      }, 700);
    }
  };

  const handleExecutePaper = (candidate: AutoTradeCandidate) => {
    if (!userRef.current) {
      setNavSection('autopilot');
      return;
    }
    const nowMs = Date.now();
    const today = getTodayKey(nowMs);
    const current = autoPilotRef.current;
    const dailyCap = Math.max(1, Math.round(current.rules.maxTradesPerDay || 5));
    const taken = computeDailyTradesTaken(
      current.openPositions,
      current.closedTrades,
      candidate.market,
      today,
    );
    if (taken >= dailyCap) {
      dispatchNotificationEvents([
        {
          id: `day-cap-${nowMs}`,
          ruleId: 'autopilot',
          symbol: candidate.symbol,
          market: candidate.market,
          condition: 'price_above',
          threshold: candidate.entryPrice,
          observedValue: candidate.entryPrice,
          priceAtTrigger: candidate.entryPrice,
          message: `Daily trade limit reached (${taken}/${dailyCap}). New entry blocked to prevent overtrading.`,
          timestamp: nowMs,
        },
      ]);
      return;
    }

    const marketOpen = current.openPositions.filter((p) => p.market === candidate.market);
    if (
      marketOpen.length >= current.rules.maxOpenPositions ||
      marketOpen.some((p) => p.symbol === candidate.symbol) ||
      isDailyTradeLimitHit(
        current.openPositions,
        current.closedTrades,
        current.rules,
        candidate.market,
        today,
      )
    ) {
      return;
    }

    const pos = createPaperPositionFromCandidate(candidate, biasReport.bias, nowMs);
    setAutoPilot((prev) => {
      const openForMkt = prev.openPositions.filter((p) => p.market === candidate.market);
      if (
        openForMkt.length >= prev.rules.maxOpenPositions ||
        openForMkt.some((p) => p.symbol === candidate.symbol)
      ) {
        return prev;
      }
      return {
        ...prev,
        openPositions: [pos, ...prev.openPositions],
      };
    });
    const currentUid = userRef.current?.uid;
    if (currentUid) {
      void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
    }
    dispatchNotificationEvents([
      {
        id: `manual-entry-${pos.symbol}-${nowMs}`,
        ruleId: 'autopilot',
        symbol: pos.symbol,
        market: pos.market,
        condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
        threshold: pos.entryPrice,
        observedValue: pos.entryPrice,
        priceAtTrigger: pos.entryPrice,
        message: `Paper ${pos.side} ${pos.contractLabel || pos.symbol} · ${pos.lots ?? 1} lot (${pos.quantity}) @ ${formatPrice(pos.entryPrice, pos.market)} (SL ${formatPrice(pos.stopLoss, pos.market)})`,
        timestamp: nowMs,
      },
    ]);
  };

  const handleClosePosition = (positionId: string) => {
    const nowMs = Date.now();
    const pos = autoPilot.openPositions.find((p) => p.id === positionId);
    if (!pos) return;
    const live = stockMap.get(pos.symbol);
    const oi = oiSummaryRef.current.get(pos.symbol);
    const exitPrice = isXauUsdPosition(pos)
      ? round2(xauRef.current?.spot?.price ?? pos.currentPrice)
      : isGoldFuturesPosition(pos)
        ? round2(goldDeskRef.current?.gold?.price ?? pos.currentPrice)
        : isCryptoPosition(pos)
          ? round2(
              (pos.symbol === 'BTC-SPOT'
                ? cryptoRef.current?.btcSpot?.price
                : pos.symbol === 'BTC-FUT'
                  ? cryptoRef.current?.btcFutures?.price
                  : pos.symbol === 'ETH-SPOT'
                    ? cryptoRef.current?.ethSpot?.price
                    : cryptoRef.current?.ethFutures?.price) ?? pos.currentPrice,
            )
          : live
            ? resolveLivePositionPrice(pos, live.price, oi)
            : round2(pos.currentPrice);
    const pnl = computeUnrealizedPnL(pos, exitPrice);
    const isBuy = pos.side === 'BUY';
    const pnlPct = round2(
      ((isBuy ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) /
        Math.max(pos.entryPrice, 0.01)) *
        100,
    );
    const closed: ClosedPaperTrade = {
      id: `close-${pos.id}-manual-${nowMs}`,
      symbol: pos.symbol,
      market: pos.market,
      sector: pos.sector,
      side: pos.side,
      quantity: pos.quantity,
      entryPrice: pos.entryPrice,
      exitPrice,
      pnl,
      pnlPct,
      exitReason: 'MANUAL',
      biasAtEntry: pos.biasAtEntry,
      openedAt: pos.openedAt,
      closedAt: nowMs,
      note: isAnyGoldPosition(pos) && pos.reason
        ? compactReasonNote(
            `${pos.t1Hit ? 'Manual close (post-T1)' : 'Manual close'} · ${pos.reason}`,
            232,
          )
        : pos.t1Hit
          ? 'Closed manually (after T1 partial)'
          : 'Closed manually',
      instrumentType: pos.instrumentType ?? 'FUT',
      contractLabel: pos.contractLabel ?? `${pos.symbol} FUT`,
      lotSize: pos.lotSize ?? 1,
      lots: pos.lots ?? 1,
      expiry: pos.expiry ?? '',
      strike: pos.strike ?? 0,
    };
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: prev.openPositions.filter((p) => p.id !== positionId),
      closedTrades: [closed, ...prev.closedTrades].slice(0, 120),
    }));
    const currentUid = userRef.current?.uid;
    if (currentUid) {
      void closePositionAndLogTrade(currentUid, positionId, closed).catch(() =>
        setSyncState('error'),
      );
    }
    dispatchNotificationEvents([
      {
        id: `manual-exit-${pos.symbol}-${nowMs}`,
        ruleId: 'autopilot',
        symbol: pos.symbol,
        market: pos.market,
        condition: 'price_above',
        threshold: exitPrice,
        observedValue: exitPrice,
        priceAtTrigger: exitPrice,
        message: `Closed ${pos.side} ${pos.contractLabel || pos.symbol} @ ${formatPrice(exitPrice, pos.market)} (${pnl >= 0 ? '+' : ''}${formatPrice(pnl, pos.market)})`,
        timestamp: nowMs,
      },
    ]);
  };

  const handleResetPaper = () => {
    const posIds = autoPilot.openPositions
      .filter(
        (p) =>
          p.market === market &&
          !isGoldFuturesPosition(p) &&
          !isXauUsdPosition(p) &&
          !isCryptoPosition(p),
      )
      .map((p) => p.id);
    const tradeIds = autoPilot.closedTrades
      .filter(
        (t) =>
          t.market === market &&
          !isGoldFuturesPosition(t) &&
          !isXauUsdPosition(t) &&
          !isCryptoPosition(t),
      )
      .map((t) => t.id);
    const nextRules = { ...autoPilot.rules, enabled: false };

    setAutoPilot((prev) => ({
      ...prev,
      rules: nextRules,
      openPositions: prev.openPositions.filter(
        (p) =>
          !(
            p.market === market &&
            !isGoldFuturesPosition(p) &&
            !isXauUsdPosition(p) &&
            !isCryptoPosition(p)
          ),
      ),
      closedTrades: prev.closedTrades.filter(
        (t) =>
          !(
            t.market === market &&
            !isGoldFuturesPosition(t) &&
            !isXauUsdPosition(t) &&
            !isCryptoPosition(t)
          ),
      ),
      dayKey: getTodayKey(),
    }));

    const currentUid = userRef.current?.uid;
    if (currentUid) {
      void saveUserAutoRules(currentUid, nextRules).catch(() => setSyncState('error'));
      void deletePaperDataForMarket(currentUid, posIds, tradeIds).catch(() =>
        setSyncState('error'),
      );
    }
  };

  const handleUpdateGoldRules = (patch: Partial<GoldAutoRules>) => {
    setGoldRules((prev) => ({ ...prev, ...patch }));
  };

  const handleExecuteGoldPlan = (plan: GoldTradePlan) => {
    const currentUid = userRef.current?.uid;
    if (!currentUid) {
      setNavSection('autopilot');
      return;
    }
    const nowMs = Date.now();
    const today = getTodayKey(nowMs);
    const current = autoPilotRef.current;
    const stats = computeGoldDailyStats(current.openPositions, current.closedTrades, today);
    const gate = canOpenGoldTrade(current.openPositions, plan.side);
    if (!gate.allowed || stats.openCount > 0 || stats.tradesTaken >= Math.max(1, Math.round(goldRules.maxTradesPerDay))) {
      if (gate.blockedReason) {
        dispatchNotificationEvents([
          {
            id: `gold-blocked-${nowMs}`,
            ruleId: 'autopilot',
            symbol: 'GC=F',
            market: 'US',
            condition: 'price_above',
            threshold: plan.entryPrice,
            observedValue: plan.entryPrice,
            priceAtTrigger: plan.entryPrice,
            message: compactReasonNote(gate.blockedReason, 280),
            timestamp: nowMs,
          },
        ]);
      }
      return;
    }
    const bias = goldDeskRef.current?.sentiment.label ?? 'neutral';
    const pos = createGoldPositionFromPlan(plan, bias, nowMs);
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: [pos, ...prev.openPositions],
    }));
    void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
    dispatchNotificationEvents([
      {
        id: `gold-manual-${nowMs}`,
        ruleId: 'autopilot',
        symbol: pos.symbol,
        market: 'US',
        condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
        threshold: pos.entryPrice,
        observedValue: pos.entryPrice,
        priceAtTrigger: pos.entryPrice,
        message: compactReasonNote(
          `Gold Paper ${pos.side} ${plan.contractLabel} @ $${pos.entryPrice.toFixed(2)} — ${plan.reason}`,
          280,
        ),
        timestamp: nowMs,
      },
    ]);
  };

  const handleResetGoldPaper = () => {
    const posIds = autoPilot.openPositions
      .filter(isGoldFuturesPosition)
      .map((p) => p.id);
    const tradeIds = autoPilot.closedTrades
      .filter(isGoldFuturesPosition)
      .map((t) => t.id);
    setGoldRules((prev) => ({ ...prev, enabled: false }));
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: prev.openPositions.filter((p) => !isGoldFuturesPosition(p)),
      closedTrades: prev.closedTrades.filter((t) => !isGoldFuturesPosition(t)),
    }));
    const currentUid = userRef.current?.uid;
    if (currentUid && (posIds.length > 0 || tradeIds.length > 0)) {
      void deletePaperDataForMarket(currentUid, posIds, tradeIds).catch(() =>
        setSyncState('error'),
      );
    }
  };

  const handleUpdateXauRules = (patch: Partial<XauUsdAutoRules>) => {
    setXauRules((prev) => ({ ...prev, ...patch }));
  };

  const handleExecuteXauPlan = (plan: XauUsdTradePlan) => {
    const currentUid = userRef.current?.uid;
    if (!currentUid) {
      setNavSection('autopilot');
      return;
    }
    const nowMs = Date.now();
    const today = getTodayKey(nowMs);
    const current = autoPilotRef.current;
    const stats = computeXauUsdDailyStats(current.openPositions, current.closedTrades, today);
    const tradeifyStatus = computeTradeifyStatus({
      stage: xauRules.tradeifyStage ?? 'phase1',
      startingBalance: xauRules.capital,
      openPositions: current.openPositions.filter(isXauUsdPosition),
      closedTrades: current.closedTrades.filter(isXauUsdPosition),
      nowMs,
    });
    const maxLossUsd = (xauRules.capital * xauRules.maxDailyLossPct) / 100;
    const softDailyHalted =
      xauRules.softDailyLossGuard === true && maxLossUsd > 0 && stats.total <= -maxLossUsd;
    const weekendBlocked =
      xauRules.enforceWeekendFlat !== false && tradeifyStatus.weekendCutoff.blockNewEntries;
    const gate = canOpenGoldTrade(current.openPositions, plan.side);
    const tradeifyBlockedReason = tradeifyStatus.ddSafetyHalted
      ? `Tradeify 4% static floor guard active (equity $${tradeifyStatus.equity.toFixed(2)} <= safety halt $${tradeifyStatus.safetyFloor.toFixed(2)}).`
      : softDailyHalted
        ? `Soft daily loss stop reached (-${xauRules.maxDailyLossPct}%).`
        : tradeifyStatus.consistencyDayCapHit
          ? `Tradeify 50% consistency day cap reached ($${tradeifyStatus.spec.consistencyDayCapUsd}).`
          : weekendBlocked
            ? (tradeifyStatus.weekendCutoff.reason ?? 'Weekend holding is prohibited by Tradeify.')
            : null;
    if (
      !gate.allowed ||
      Boolean(tradeifyBlockedReason) ||
      stats.openCount > 0 ||
      stats.tradesTaken >= Math.max(1, Math.round(xauRules.maxTradesPerDay))
    ) {
      const reason = tradeifyBlockedReason ?? gate.blockedReason;
      if (reason) {
        dispatchNotificationEvents([
          {
            id: `xau-blocked-${nowMs}`,
            ruleId: 'autopilot',
            symbol: 'XAUUSD',
            market: 'US',
            condition: 'price_above',
            threshold: plan.entryPrice,
            observedValue: plan.entryPrice,
            priceAtTrigger: plan.entryPrice,
            message: compactReasonNote(reason, 280),
            timestamp: nowMs,
          },
        ]);
      }
      return;
    }
    const bias = xauRef.current?.sentiment.label ?? 'neutral';
    const pos = createXauUsdPositionFromPlan(plan, bias, nowMs);
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: [pos, ...prev.openPositions],
    }));
    void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
    dispatchNotificationEvents([
      {
        id: `xau-manual-${nowMs}`,
        ruleId: 'autopilot',
        symbol: pos.symbol,
        market: 'US',
        condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
        threshold: pos.entryPrice,
        observedValue: pos.entryPrice,
        priceAtTrigger: pos.entryPrice,
        message: compactReasonNote(
          `XAUUSD Paper ${pos.side} ${plan.lotCode}L (${plan.quantity} oz) @ $${pos.entryPrice.toFixed(2)} — ${plan.reason}`,
          280,
        ),
        timestamp: nowMs,
      },
    ]);
  };

  const handleResetXauPaper = () => {
    const posIds = autoPilot.openPositions
      .filter(isXauUsdPosition)
      .map((p) => p.id);
    const tradeIds = autoPilot.closedTrades
      .filter(isXauUsdPosition)
      .map((t) => t.id);
    setXauRules((prev) => ({ ...prev, enabled: false }));
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: prev.openPositions.filter((p) => !isXauUsdPosition(p)),
      closedTrades: prev.closedTrades.filter((t) => !isXauUsdPosition(t)),
    }));
    const currentUid = userRef.current?.uid;
    if (currentUid && (posIds.length > 0 || tradeIds.length > 0)) {
      void deletePaperDataForMarket(currentUid, posIds, tradeIds).catch(() =>
        setSyncState('error'),
      );
    }
  };

  const handleResetAllAutoPilotEntries = () => {
    const allPosIds = autoPilot.openPositions.map((p) => p.id);
    const allTradeIds = autoPilot.closedTrades.map((t) => t.id);
    setAutoPilot((prev) => ({
      ...prev,
      rules: { ...prev.rules, enabled: false },
      openPositions: [],
      closedTrades: [],
    }));
    setGoldRules((prev) => ({ ...prev, enabled: false }));
    setCryptoRules((prev) => ({ ...prev, enabled: false }));
    setXauRules({ ...DEFAULT_XAU_AUTO_RULES, enabled: false });
    const currentUid = userRef.current?.uid;
    if (currentUid && (allPosIds.length > 0 || allTradeIds.length > 0)) {
      void deletePaperDataForMarket(currentUid, allPosIds, allTradeIds).catch(() =>
        setSyncState('error'),
      );
    }
  };

  const handleUpdateCryptoRules = (patch: Partial<CryptoAutoRules>) => {
    setCryptoRules((prev) => ({ ...prev, ...patch }));
  };

  const handleExecuteCryptoPlan = (plan: CryptoTradePlan) => {
    const currentUid = userRef.current?.uid;
    if (!currentUid) {
      setNavSection('autopilot');
      return;
    }
    const nowMs = Date.now();
    const today = getTodayKey(nowMs);
    const current = autoPilotRef.current;
    const stats = computeCryptoDailyStats(current.openPositions, current.closedTrades, today);
    const maxSlots = Math.max(1, Math.round(cryptoRules.maxOpenPositions));
    const maxDay = Math.max(1, Math.round(cryptoRules.maxTradesPerDay));
    if (
      stats.openCount >= maxSlots ||
      stats.tradesTaken >= maxDay ||
      current.openPositions.some((p) => p.symbol === plan.symbol)
    ) {
      return;
    }
    const pos = createCryptoPositionFromPlan(
      plan,
      plan.side === 'BUY' ? 'bullish' : 'bearish',
      nowMs,
    );
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: [pos, ...prev.openPositions],
    }));
    void createPositionDoc(currentUid, pos).catch(() => setSyncState('error'));
    dispatchNotificationEvents([
      {
        id: `crypto-manual-${nowMs}`,
        ruleId: 'autopilot',
        symbol: pos.symbol,
        market: 'US',
        condition: pos.side === 'BUY' ? 'price_above' : 'price_below',
        threshold: pos.entryPrice,
        observedValue: pos.entryPrice,
        priceAtTrigger: pos.entryPrice,
        message: `Crypto Paper ${pos.side} ${plan.contractLabel} @ $${pos.entryPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })} (SL $${pos.stopLoss.toFixed(2)})`,
        timestamp: nowMs,
      },
    ]);
  };

  const handleResetCryptoPaper = () => {
    const posIds = autoPilot.openPositions
      .filter(isCryptoPosition)
      .map((p) => p.id);
    const tradeIds = autoPilot.closedTrades
      .filter(isCryptoPosition)
      .map((t) => t.id);
    setCryptoRules((prev) => ({ ...prev, enabled: false }));
    setAutoPilot((prev) => ({
      ...prev,
      openPositions: prev.openPositions.filter((p) => !isCryptoPosition(p)),
      closedTrades: prev.closedTrades.filter((t) => !isCryptoPosition(t)),
    }));
    const currentUid = userRef.current?.uid;
    if (currentUid && (posIds.length > 0 || tradeIds.length > 0)) {
      void deletePaperDataForMarket(currentUid, posIds, tradeIds).catch(() =>
        setSyncState('error'),
      );
    }
  };

  const isDark = theme === 'dark';

  return (
    <div className="min-h-dvh-chrome flex flex-col bg-[#F3F5F9] text-slate-900 dark:bg-[#060A11] dark:text-slate-100 overflow-x-hidden">
      {/* Top Bar Contract: 3 clean single-row zones */}
      <header className="sticky top-0 z-40 h-14 px-3 sm:px-4 lg:px-6 border-b border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B111B]/95 backdrop-blur flex items-center justify-between gap-2 sm:gap-4 xl:gap-6">
        {/* Zone 1: Institutional Liquidity Observer Emblem & Wordmark */}
        <button
          type="button"
          onClick={() => handleNavChange('screener')}
          className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 group"
        >
          <LiquidityObserverMark />
          <span className="text-[15px] font-bold tracking-[-0.02em] text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
            Liquidity Observer
          </span>
        </button>

        {/* Zone 2: 4 clean top-level section links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-6 xl:gap-7 text-[13.5px] font-medium"
        >
          {PRIMARY_SECTIONS.map((section) => {
            const activeGroup = getPrimarySectionForNav(navSection);
            const active = activeGroup.id === section.id;
            const autoActive =
              Boolean(user) &&
              (autoPilot.rules.enabled ||
                goldRules.enabled ||
                xauRules.enabled ||
                cryptoRules.enabled ||
                openPositionsCount > 0);
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => {
                  if (!active) handleNavChange(section.defaultTab);
                }}
                className={`relative py-1 inline-flex items-baseline gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span>{section.label}</span>
                {section.id === 'execution' && autoActive && (
                  <span
                    className={`font-mono-num text-[11px] font-semibold ${
                      autoPilot.rules.enabled ||
                      goldRules.enabled ||
                      xauRules.enabled ||
                      cryptoRules.enabled
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {openPositionsCount > 0 ? openPositionsCount : 'ON'}
                  </span>
                )}
                {section.id === 'execution' && unreadAlerts > 0 && (
                  <span className="font-mono-num text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    ({unreadAlerts})
                  </span>
                )}
                {active && (
                  <span
                    className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-amber-500 dark:bg-amber-400"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Install, Google Account & primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <AuthButton
            user={user}
            authReady={authReady}
            signingIn={signingIn}
            syncState={syncState}
            authError={authError}
            canImportLocal={!cloudHasExistingData}
            localItemCount={localImportableCount}
            importingLocal={importingLocal}
            onSignIn={() => void handleGoogleSignIn()}
            onSignOut={() => void handleSignOut()}
            onImportLocal={() => void handleImportLocalData()}
          />
          <button
            type="button"
            onClick={() => handleOpenAlertModal(activeChartStock.symbol)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Alert
          </button>
        </div>
      </header>

      {/* Mobile compact section navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden sticky top-14 z-30 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111B] px-3 overflow-x-auto grid-scroll flex items-center gap-1"
      >
        {PRIMARY_SECTIONS.map((section) => {
          const active = getPrimarySectionForNav(navSection).id === section.id;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => {
                if (!active) handleNavChange(section.defaultTab);
              }}
              className={`px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active
                  ? 'border-amber-500 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-500 dark:text-slate-400'
              }`}
            >
              {section.label}
              {section.id === 'execution' && unreadAlerts > 0 ? ` (${unreadAlerts})` : ''}
            </button>
          );
        })}
      </nav>

      {/* Section-wise Sub-Navigation & Utility Toolbar */}
      <div className="px-4 lg:px-6 py-2 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-[#0A101B] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Active Section Sub-Tabs (Markets & Execution) */}
          {(() => {
            const group = getPrimarySectionForNav(navSection);
            if (group.items.length > 1) {
              return (
                <div
                  className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0F1725] p-0.5 overflow-x-auto grid-scroll"
                  role="tablist"
                  aria-label={`${group.label} sub-sections`}
                >
                  {group.items.map((item) => {
                    const active = navSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => handleNavChange(item.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <span>{item.label}</span>
                        {authReady && !user && (item.id === 'autopilot' || item.id === 'pnl') && (
                          <Lock className="w-3 h-3 text-slate-400/80 shrink-0" aria-label="Login required" />
                        )}
                        {user &&
                          item.id === 'autopilot' &&
                          (autoPilot.rules.enabled ||
                            goldRules.enabled ||
                            xauRules.enabled ||
                            cryptoRules.enabled ||
                            openPositionsCount > 0) && (
                            <span
                              className={`font-mono-num text-[10.5px] font-semibold ${
                                autoPilot.rules.enabled ||
                                goldRules.enabled ||
                                xauRules.enabled ||
                                cryptoRules.enabled
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              {openPositionsCount > 0 ? openPositionsCount : 'ON'}
                            </span>
                          )}
                        {user && item.id === 'pnl' && accountActivitySummary.hasActivity && (
                          <span
                            className={`font-mono-num text-[10.5px] font-semibold ${
                              accountActivitySummary.total > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : accountActivitySummary.total < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-400'
                            }`}
                          >
                            {formatCompactPnL(accountActivitySummary.total, market)}
                          </span>
                        )}
                        {item.id === 'alerts' && unreadAlerts > 0 && (
                          <span className="font-mono-num text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                            {unreadAlerts}
                          </span>
                        )}
                        {item.id === 'watchlist' && watchlistArr.length > 0 && (
                          <span className="font-mono-num text-[10.5px] text-slate-400 dark:text-slate-500">
                            {watchlistArr.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            }
            return (
              <div
                className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-200/75 dark:bg-slate-800/80 text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap shrink-0"
                aria-label="Active section"
              >
                {group.label} · {group.items[0].label}
              </div>
            );
          })()}

          {/* Clean unboxed institutional live quotes with subtle separators */}
          <div className="hidden sm:flex items-center gap-3 pl-2 ml-1 border-l border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setTvSymbol('OANDA:XAUUSD');
                setNavSection('charts');
              }}
              title="Open live XAU/USD TradingView chart"
              className={`inline-flex items-center gap-1.5 text-xs transition-colors whitespace-nowrap shrink-0 hover:underline decoration-amber-500/60 underline-offset-4 ${
                navSection === 'charts' && tvSymbol === 'OANDA:XAUUSD'
                  ? 'text-amber-600 dark:text-amber-300'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className="font-semibold text-amber-600 dark:text-amber-400">XAU/USD</span>
              <span className="font-mono-num font-semibold">
                {xauData?.spot ? `$${xauData.spot.price.toFixed(2)}` : 'Spot'}
              </span>
              {xauData?.spot && (
                <span
                  className={`font-mono-num text-[11px] font-medium ${
                    xauData.spot.changePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatSignedPct(xauData.spot.changePct)}
                </span>
              )}
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setNavSection('crypto')}
              title="Open live BTC & ETH Spot + Perpetual Futures Desk & 10-layer DOM"
              className={`inline-flex items-center gap-1.5 text-xs transition-colors whitespace-nowrap shrink-0 hover:underline decoration-blue-500/60 underline-offset-4 ${
                navSection === 'crypto'
                  ? 'text-blue-600 dark:text-blue-300'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className="font-semibold text-blue-600 dark:text-blue-400">BTC/USD</span>
              <span className="font-mono-num font-semibold">
                {cryptoData?.btcFutures
                  ? `$${cryptoData.btcFutures.price.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                  : 'Perp'}
              </span>
              {cryptoData?.btcFutures && (
                <span
                  className={`font-mono-num text-[11px] font-medium ${
                    cryptoData.btcFutures.changePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatSignedPct(cryptoData.btcFutures.changePct)}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between md:justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            title="Open quick command palette (Cmd/Ctrl + K)"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:border-slate-400 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Jump</span>
            <span className="font-mono-num text-[10.5px] opacity-75">⌘K</span>
          </button>
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => setIsLive((v) => !v)}
              aria-pressed={isLive}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-md border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 transition-colors whitespace-nowrap shrink-0"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  feedStatus === 'error'
                    ? 'bg-rose-500'
                    : isLive && (feedStatus === 'live' || feedStatus === 'partial')
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              {isLive ? (
                <>
                  <Pause className="w-3 h-3" aria-hidden="true" />
                  Live Feed
                </>
              ) : (
                <>
                  <Play className="w-3 h-3" aria-hidden="true" />
                  Paused
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void fetchLiveQuotes(market, true)}
              disabled={isRefreshing}
              aria-label="Refresh live market quotes"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
            <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
              {feedStatus === 'loading' && 'Connecting to live exchange feed...'}
              {feedStatus === 'live' &&
                `Live · ${lastExchangeTimeMs ? formatTimeShort(lastExchangeTimeMs) : lastFetchedAtMs ? formatTimeShort(lastFetchedAtMs) : '15s poll'}`}
              {feedStatus === 'partial' &&
                `Partial feed · ${lastFetchedAtMs ? formatTimeShort(lastFetchedAtMs) : '15s poll'}`}
              {feedStatus === 'error' && (feedError ?? 'Live feed unavailable')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleTogglePhoneView}
              aria-pressed={isPhoneView}
              aria-label={isPhoneView ? 'Switch to Desktop View' : 'Switch to Phone View'}
              title="Toggle Chrome Phone View mode (430px ergonomic mobile layout)"
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                isPhoneView
                  ? 'border-blue-500/70 bg-blue-500/12 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300/80 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isPhoneView ? (
                <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isPhoneView ? 'Desktop' : 'Phone'}
                <span className="hidden sm:inline"> View</span>
              </span>
            </button>
            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={soundEnabled ? 'Mute alert sound' : 'Unmute alert sound'}
              aria-pressed={soundEnabled}
              className="p-1.5 rounded-md border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}
              className="p-1.5 rounded-md border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Confirmed-Only Cross-Desk Locked Setup Strip (renders 0px when empty) */}
      <ActiveSetupsBar
        onOpenSetup={(inst, tfSec) => {
          setOrderFlowJump({ inst, tfSec, nonce: Date.now() });
          handleNavChange('orderflow');
        }}
      />

      {/* One-time banner to migrate guest local trades into a fresh Google account */}
      {user && !cloudHasExistingData && localImportableCount > 0 && !importBannerDismissed && (
        <div className="px-4 lg:px-6 py-2 border-b border-blue-200 dark:border-blue-900/60 bg-blue-50/90 dark:bg-blue-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-blue-900 dark:text-blue-200">
            Found <strong>{localImportableCount}</strong> saved alert(s)/trade(s) on this browser. Import them into{' '}
            <strong>{user.email}</strong>?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleImportLocalData()}
              disabled={importingLocal}
              className="px-2.5 py-1 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700 transition-colors disabled:opacity-60"
            >
              {importingLocal ? 'Importing...' : 'Import to Account'}
            </button>
            <button
              type="button"
              onClick={() => setImportBannerDismissed(true)}
              className="px-2 py-1 text-blue-700 dark:text-blue-300 hover:underline"
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <main
        className={`flex-1 w-full mx-auto transition-all ${
          isPhoneView
            ? isNarrowScreen
              ? 'px-3 py-3 pb-24 space-y-4 phone-view-frame'
              : 'max-w-[430px] px-3 py-3 pb-24 space-y-4 phone-view-frame border-x border-slate-200/90 dark:border-slate-800/90 bg-[#F3F5F9] dark:bg-[#060A11] shadow-2xl'
            : 'max-w-[1600px] px-4 lg:px-6 py-5 space-y-5'
        }`}
      >
        {isPhoneView && (
          <div className="px-3 py-1.5 rounded-md border border-blue-500/30 bg-blue-500/10 flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-blue-700 dark:text-blue-300">
              <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Chrome Phone View · Touch-Optimized
            </span>
            <button
              type="button"
              onClick={() => setViewMode('desktop')}
              className="font-semibold text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap"
            >
              Exit Phone View
            </button>
          </div>
        )}

        {/* Market Indices & Breadth Strip on Screener / Sectors / Watchlist */}
        {(navSection === 'screener' ||
          navSection === 'sectors' ||
          navSection === 'watchlist') && (
          <MarketPulseStrip indices={marketIndices} stocks={marketStocks} />
        )}

        {/* AUTO-PILOT INTRADAY AUTOMATION & PAPER TRADING VIEW (LOGIN REQUIRED) */}
        {navSection === 'autopilot' &&
          (!authReady ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Checking account session...
            </div>
          ) : !user ? (
            <LoginGateCard
              feature="autopilot"
              signingIn={signingIn}
              authError={authError}
              onSignIn={() => void handleGoogleSignIn()}
              onBackToScreener={() => setNavSection('screener')}
            />
          ) : (
            <AutoPilotView
              key={autoPilotInitialDesk}
              market={market}
              biasReport={biasReport}
              candidates={autoCandidates}
              rules={autoPilot.rules}
              openPositions={autoPilot.openPositions}
              closedTrades={autoPilot.closedTrades}
              onUpdateRules={handleUpdateAutoRules}
              onExecutePaper={handleExecutePaper}
              onClosePosition={handleClosePosition}
              onResetPaper={handleResetPaper}
              onViewChart={handleViewChartForSymbol}
              onOpenPnL={() => setNavSection('pnl')}
              initialDesk={autoPilotInitialDesk}
              goldDesk={goldDeskData}
              goldNews={goldNewsData}
              goldRules={goldRules}
              onUpdateGoldRules={handleUpdateGoldRules}
              onExecuteGoldPlan={handleExecuteGoldPlan}
              onResetGoldPaper={handleResetGoldPaper}
              onOpenGoldDesk={() => setNavSection('gold')}
              xauData={xauData}
              xauRules={xauRules}
              xauVenue={xauVenue}
              isDark={isDark}
              phoneView={isPhoneView}
              onTogglePhoneView={handleTogglePhoneView}
              onXauVenueChange={(nextVenue) => setXauVenue(nextVenue)}
              onUpdateXauRules={handleUpdateXauRules}
              onExecuteXauPlan={handleExecuteXauPlan}
              onResetXauPaper={handleResetXauPaper}
              onResetAllEntries={handleResetAllAutoPilotEntries}
              cryptoData={cryptoData}
              cryptoRules={cryptoRules}
              onUpdateCryptoRules={handleUpdateCryptoRules}
              onExecuteCryptoPlan={handleExecuteCryptoPlan}
              onResetCryptoPaper={handleResetCryptoPaper}
              onOpenCryptoDesk={() => setNavSection('crypto')}
              mt5Status={mt5Status}
              mt5Loading={mt5Loading}
              mt5Error={mt5Error}
              onRefreshMt5={() => void refreshMt5Status()}
              onUpdateMt5Settings={handleUpdateMt5Settings}
              onPunchMt5={handlePunchMt5Order}
              onCancelMt5Order={handleCancelMt5Order}
              onClearMt5DryRun={handleClearMt5DryRun}
              onKillSwitchMt5={handleKillSwitchMt5}
            />
          ))}

        {/* TRADING ACCOUNT P&L & PERFORMANCE VIEW (LOGIN REQUIRED) */}
        {navSection === 'pnl' &&
          (!authReady ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Checking account session...
            </div>
          ) : !user ? (
            <LoginGateCard
              feature="pnl"
              signingIn={signingIn}
              authError={authError}
              onSignIn={() => void handleGoogleSignIn()}
              onBackToScreener={() => setNavSection('screener')}
            />
          ) : (
            <PnLAccountView
              market={market}
              startingCapital={autoPilot.rules.capital}
              openPositions={autoPilot.openPositions}
              closedTrades={autoPilot.closedTrades}
              isDark={isDark}
              onClosePosition={handleClosePosition}
              onViewChart={handleViewChartForSymbol}
              onOpenAutoPilot={() => setNavSection('autopilot')}
            />
          ))}

        {/* FOREX GOLD FUTURES, XAU/USD SPOT CHART, 10-LAYER DOM & NEWS VIEW */}
        {navSection === 'gold' && (
          <GoldDeskView
            isDark={isDark}
            onOpenGoldAutoPilot={() => {
              setAutoPilotInitialDesk('gold');
              setNavSection('autopilot');
            }}
            onOpenXauAutoPilot={() => {
              setAutoPilotInitialDesk('xauusd');
              setNavSection('autopilot');
            }}
            onOpenXauChart={() => {
              setTvSymbol('OANDA:XAUUSD');
              setNavSection('charts');
            }}
            onOpenAlertModal={(sym, price) => handleOpenAlertModal(sym, price)}
          />
        )}

        {/* BTC & ETH SPOT + PERPETUAL FUTURES DESK VIEW */}
        {navSection === 'crypto' && (
          <CryptoDeskView
            data={cryptoData}
            isDark={isDark}
            alerts={alerts}
            watchlist={watchlistSet}
            onToggleWatchlist={handleToggleWatchlist}
            onOpenAlertModal={(sym, price) => handleOpenAlertModal(sym, price)}
            onOpenCryptoAutoPilot={() => {
              setAutoPilotInitialDesk('crypto');
              setNavSection('autopilot');
            }}
            onOpenChart={(symbol) => {
              setTvSymbol(symbol);
              setNavSection('charts');
            }}
            onRefreshDesk={() => void runCryptoTick(true)}
          />
        )}

        {/* SMART MONEY CONCEPT (SMC) INSTITUTIONAL ANALYSIS DESK */}
        {navSection === 'smc' && (
          <SmartMoneyView
            stocks={marketStocks}
            xauData={xauData}
            cryptoData={cryptoData}
            isDark={isDark}
            phoneView={isPhoneView}
            onTogglePhoneView={handleTogglePhoneView}
            onOpenAlertModal={(sym, price) => handleOpenAlertModal(sym, price)}
            onOpenChart={(symbol) => {
              setTvSymbol(symbol);
              setNavSection('charts');
            }}
          />
        )}

        {/* LIVE ORDER FLOW & FOOTPRINT CLUSTER DESK */}
        {navSection === 'orderflow' && (
          <OrderFlowView
            isDark={isDark}
            initialInstrument={orderFlowJump.inst}
            initialTimeframeSec={orderFlowJump.tfSec}
            jumpNonce={orderFlowJump.nonce}
            onOpenChart={(symbol) => {
              setTvSymbol(symbol);
              setNavSection('charts');
            }}
          />
        )}

        {/* SCREENER & WATCHLIST VIEW */}
        {(navSection === 'screener' || navSection === 'watchlist') && (
          <div className="space-y-4">
            {/* TradeFinder / StockMojo style Intraday Boost split panel */}
            {navSection === 'screener' && (
              <IntradayBoostBar
                stocks={marketStocks}
                selectedSymbol={selectedStock.symbol}
                onSelectSymbol={setSelectedSymbol}
              />
            )}

            {/* Scanner Presets + Filters Toolbar */}
            <div className="space-y-2.5">
              {/* Row 1: Preset Tabs */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                <div
                  className="flex items-center gap-1.5 overflow-x-auto grid-scroll pb-1 xl:pb-0"
                  role="tablist"
                  aria-label="Scanner presets"
                >
                  {PRESET_TABS.map((tab) => {
                    const active = filters.preset === tab.id;
                    const count = presetCounts[tab.id];
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() =>
                          setFilters((prev) => ({ ...prev, preset: tab.id }))
                        }
                        className={`inline-flex items-baseline gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                            : 'bg-white dark:bg-[#0F1725] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`font-mono-num text-[11px] ${
                            active
                              ? 'text-blue-200 dark:text-blue-100'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <span className="hidden xl:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  Click any symbol to open TradingView Chart · Star to save to Watchlist
                </span>
              </div>

              {/* Row 2: Filter Controls + Qualifying Summary */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={filters.search}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, search: e.target.value }))
                      }
                      placeholder="Search symbol or sector..."
                      aria-label="Search stocks by symbol, name, or sector"
                      className="w-48 pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <select
                    aria-label="Filter by sector"
                    value={filters.sector}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, sector: e.target.value }))
                    }
                    className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {sectors.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec === 'All' ? 'All Sectors' : sec}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    step="0.5"
                    value={filters.minChangePct}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        minChangePct: e.target.value,
                      }))
                    }
                    placeholder="Min Chg %"
                    aria-label="Minimum change percentage"
                    className="w-[104px] px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  <input
                    type="number"
                    step="0.2"
                    min="0"
                    value={filters.minRelVolume}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        minRelVolume: e.target.value,
                      }))
                    }
                    placeholder="Min R-Vol"
                    aria-label="Minimum relative volume"
                    className="w-[104px] px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_FILTER)}
                    aria-label="Reset screener filters"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reset
                  </button>
                </div>

                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {navSection === 'watchlist' ? 'Watchlist' : 'Screener'} ·{' '}
                  <strong className="font-mono-num text-slate-900 dark:text-slate-200">
                    {filteredStocks.length}
                  </strong>{' '}
                  of {marketStocks.length}{' '}
                  {filters.preset === 'top5' && navSection !== 'watchlist' ? (
                    <>
                      · {biasReport.allowedSide === 'NONE' ? 'Neutral bias — R-Factor leaders' : `${biasReport.bias.toUpperCase()} bias (${biasReport.allowedSide})`}
                      {autoPilot.rules.onePerSector ? ' · 1/sector' : ''} ·{' '}
                      <button
                        type="button"
                        onClick={() => handleNavChange('autopilot')}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        Trade plan ({top5DailyLimit}/day cap)
                      </button>
                    </>
                  ) : (
                    <>qualifying · {getPresetDescription(filters.preset)}</>
                  )}
                </span>
              </div>
            </div>

            {/* Full-Width Screener / Watchlist Table (Charts live exclusively on the Charts tab) */}
            <ScreenerTable
              stocks={filteredStocks}
              selectedSymbol={selectedStock.symbol}
              onSelectSymbol={setSelectedSymbol}
              onViewChart={handleViewChartForSymbol}
              watchlist={watchlistSet}
              onToggleWatchlist={handleToggleWatchlist}
              onOpenAlertModal={(sym) => handleOpenAlertModal(sym)}
              alertCountBySymbol={alertCountBySymbol}
              sortField={filters.sortField}
              sortDirection={filters.sortDirection}
              onSortChange={handleSortChange}
              onResetFilters={() => {
                setFilters(DEFAULT_FILTER);
                if (navSection === 'watchlist' && watchlistArr.length === 0) {
                  setNavSection('screener');
                }
              }}
              emptyTitle={
                navSection === 'watchlist' && watchlistArr.length === 0
                  ? 'Your watchlist is empty'
                  : 'No stocks match your current filters'
              }
              emptyDescription={
                navSection === 'watchlist' && watchlistArr.length === 0
                  ? 'Star any stock in the Screener to track it here and open it in TradingView Charts.'
                  : 'Adjust your search query, scanner preset, or threshold filters to see matching symbols.'
              }
            />
          </div>
        )}

        {/* DEDICATED TRADINGVIEW CHARTS TAB (SEARCH ANY SYMBOL) */}
        {navSection === 'charts' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_292px] gap-4 items-start">
            <div className="space-y-4 min-w-0">
              <TradingViewChartPanel
                symbol={tvSymbol}
                onSelectSymbol={setTvSymbol}
                interval={tvInterval}
                onIntervalChange={setTvInterval}
                isDark={isDark}
                onOpenAlertModal={() => {
                  const baseSym = tvSymbol.includes(':') ? tvSymbol.split(':')[1] : tvSymbol;
                  handleOpenAlertModal(
                    tvSymbol === 'OANDA:XAUUSD'
                      ? 'XAUUSD'
                      : tvSymbol === 'OKX:BTCUSDT'
                        ? 'BTC-SPOT'
                        : tvSymbol === 'OKX:BTCUSDT.P'
                          ? 'BTC-FUT'
                          : tvSymbol === 'OKX:ETHUSDT'
                            ? 'ETH-SPOT'
                            : tvSymbol === 'OKX:ETHUSDT.P'
                              ? 'ETH-FUT'
                              : stockMap.has(baseSym)
                                ? baseSym
                                : selectedStock.symbol,
                  );
                }}
              />
            </div>

            <aside
              aria-label="TradingView quick selector"
              className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden"
            >
              {/* Pinned Global Metals & Crypto Quick Jump */}
              <div className="p-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0A101B] space-y-1.5">
                <div className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Global FX &amp; Crypto
                </div>
                <button
                  type="button"
                  onClick={() => setTvSymbol('OANDA:XAUUSD')}
                  className={`w-full px-3 py-2 rounded-md border flex items-center justify-between text-left transition-colors ${
                    tvSymbol === 'OANDA:XAUUSD'
                      ? 'border-amber-500/70 bg-amber-500/12'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] hover:border-amber-500/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-amber-600 dark:text-amber-400">
                      OANDA:XAUUSD
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Spot Gold / USD
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {xauSpotStock.price > 0 ? `$${xauSpotStock.price.toFixed(2)}` : 'Live'}
                    </div>
                    <div
                      className={`text-[11px] ${
                        xauSpotStock.changePct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {xauSpotStock.price > 0 ? formatSignedPct(xauSpotStock.changePct) : '—'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTvSymbol('OKX:BTCUSDT.P')}
                  className={`w-full px-3 py-2 rounded-md border flex items-center justify-between text-left transition-colors ${
                    tvSymbol === 'OKX:BTCUSDT.P'
                      ? 'border-blue-500/70 bg-blue-500/12'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] hover:border-blue-500/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-blue-600 dark:text-blue-400">
                      OKX:BTCUSDT.P
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Bitcoin Perp Swap
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {cryptoData?.btcFutures
                        ? `$${cryptoData.btcFutures.price.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                        : 'Live'}
                    </div>
                    <div
                      className={`text-[11px] ${
                        (cryptoData?.btcFutures?.changePct ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {cryptoData?.btcFutures ? formatSignedPct(cryptoData.btcFutures.changePct) : '—'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTvSymbol('OKX:ETHUSDT.P')}
                  className={`w-full px-3 py-2 rounded-md border flex items-center justify-between text-left transition-colors ${
                    tvSymbol === 'OKX:ETHUSDT.P'
                      ? 'border-blue-500/70 bg-blue-500/12'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] hover:border-blue-500/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-blue-600 dark:text-blue-400">
                      OKX:ETHUSDT.P
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Ethereum Perp Swap
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {cryptoData?.ethFutures
                        ? `$${cryptoData.ethFutures.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : 'Live'}
                    </div>
                    <div
                      className={`text-[11px] ${
                        (cryptoData?.ethFutures?.changePct ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {cryptoData?.ethFutures ? formatSignedPct(cryptoData.ethFutures.changePct) : '—'}
                    </div>
                  </div>
                </button>
              </div>

              <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {market} Equities ({marketStocks.length})
                </h3>
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  LTP / Chg
                </span>
              </div>
              <div className="max-h-[470px] overflow-y-auto grid-scroll divide-y divide-slate-100 dark:divide-slate-800/70">
                {marketStocks.map((s) => {
                  const mapped = mapAppSymbolToTradingView(s.symbol, s.market);
                  const active = tvSymbol === mapped;
                  const up = s.changePct >= 0;
                  return (
                    <button
                      key={s.symbol}
                      type="button"
                      onClick={() => {
                        setSelectedSymbol(s.symbol);
                        setTvSymbol(mapped);
                      }}
                      className={`w-full px-4 py-2.5 flex items-center justify-between text-left transition-colors ${
                        active
                          ? 'bg-blue-50/80 dark:bg-blue-500/15'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {s.symbol}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[125px]">
                          {s.sector}
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                          {formatPrice(s.price, s.market)}
                        </div>
                        <div
                          className={`text-[11px] ${
                            up
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatSignedPct(s.changePct)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>
        )}

        {/* SECTORS VIEW */}
        {navSection === 'sectors' && (
          <SectorHeatmap
            stats={sectorStats}
            onSelectSector={(sector) => {
              setFilters((prev) => ({ ...prev, sector, preset: 'all' }));
              setNavSection('screener');
            }}
          />
        )}

        {/* ALERTS VIEW */}
        {navSection === 'alerts' && (
          <AlertsPanel
            rules={alerts}
            history={alertHistory}
            stockMap={stockMap}
            soundEnabled={soundEnabled}
            onToggleSound={handleToggleSound}
            desktopPermission={desktopPermission}
            onRequestDesktopPermission={handleRequestDesktopPermission}
            onCreateAlert={() => handleOpenAlertModal(activeChartStock.symbol)}
            onEditRule={(rule) => {
              setEditingRule(rule);
              setModalSymbol(rule.symbol);
              setModalPresetPrice(undefined);
              setModalOpen(true);
            }}
            onToggleRule={(id) => {
              const target = alerts.find((r) => r.id === id);
              const nextEnabled = target ? !target.enabled : true;
              setAlerts((prev) =>
                prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
              );
              const currentUid = userRef.current?.uid;
              if (currentUid) {
                void updateAlertRuleDoc(currentUid, id, { enabled: nextEnabled }).catch(() =>
                  setSyncState('error'),
                );
              }
            }}
            onDeleteRule={(id) => {
              setAlerts((prev) => prev.filter((r) => r.id !== id));
              const currentUid = userRef.current?.uid;
              if (currentUid) {
                void deleteAlertRuleDoc(currentUid, id).catch(() => setSyncState('error'));
              }
            }}
            onTestRule={handleTestRule}
            onClearHistory={() => {
              const ids = alertHistory.map((e) => e.id);
              setAlertHistory([]);
              const currentUid = userRef.current?.uid;
              if (currentUid && ids.length > 0) {
                void clearAlertHistoryBatch(currentUid, ids).catch(() =>
                  setSyncState('error'),
                );
              }
            }}
            onViewChart={handleViewChartForSymbol}
          />
        )}
      </main>

      {/* Chrome Phone Bottom Navigation Bar (thumb-ergonomic, safe-area aware) */}
      {isPhoneView && (
        <nav
          aria-label="Chrome Phone bottom navigation"
          className={`fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B111B]/95 backdrop-blur chrome-safe-bottom ${
            isNarrowScreen ? 'w-full' : 'max-w-[430px] mx-auto w-full border-x'
          }`}
        >
          <div className="grid grid-cols-5 gap-0.5 px-1 pt-1">
            {[
              { id: 'screener' as NavSection, label: 'Markets', icon: LayoutGrid, activeGroup: 'markets' as PrimarySectionId },
              { id: 'smc' as NavSection, label: 'SMC', icon: Layers, activeMatch: 'smc' as NavSection },
              { id: 'orderflow' as NavSection, label: 'Flow', icon: CandlestickChart, activeMatch: 'orderflow' as NavSection },
              { id: 'charts' as NavSection, label: 'Charts', icon: Search, activeMatch: 'charts' as NavSection },
              { id: 'autopilot' as NavSection, label: 'Entry', icon: Zap, activeGroup: 'execution' as PrimarySectionId },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = item.activeGroup
                ? getPrimarySectionForNav(navSection).id === item.activeGroup
                : navSection === item.activeMatch;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavChange(item.id)}
                  className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-md text-[10.5px] font-semibold transition-colors touch-manipulation ${
                    isActive
                      ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Quiet minimal footer */}
      <footer
        className={`mt-8 border-t border-slate-200/80 dark:border-slate-800/80 px-4 lg:px-6 py-4 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 ${
          isPhoneView ? 'pb-24' : ''
        }`}
      >
        <span>Liquidity Observer · Institutional Equities, XAU/USD &amp; Execution Terminal</span>
        <span>Live quotes &amp; order book feeds refresh continuously.</span>
      </footer>

      {/* Alert Creation / Edit Modal */}
      <AlertModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingRule(null);
        }}
        stocks={xauSpotStock.price > 0 ? [xauSpotStock, ...marketStocks] : marketStocks}
        market={market}
        initialSymbol={modalSymbol}
        initialPrice={modalPresetPrice}
        editingRule={editingRule}
        onSave={handleSaveAlert}
      />

      {/* Live Toast Notification Stack */}
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        onViewChart={handleViewChartForSymbol}
      />

      {/* Keyboard-First Quick Command Palette (Cmd/Ctrl + K) */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={(nav) => handleNavChange(nav as NavSection)}
        onOpenOrderFlowInstrument={(inst) => {
          setOrderFlowJump({ inst, nonce: Date.now() });
          handleNavChange('orderflow');
        }}
        onOpenChart={(symbol) => {
          setTvSymbol(symbol);
          setNavSection('charts');
        }}
        onAction={(key) => {
          if (key === 'new_alert') handleOpenAlertModal(activeChartStock.symbol);
          else if (key === 'toggle_theme') handleToggleTheme();
          else if (key === 'toggle_phone') handleTogglePhoneView();
          else if (key === 'refresh') void fetchLiveQuotes(market, true);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
