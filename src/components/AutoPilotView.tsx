import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  LineChart,
  Monitor,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Square,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  AutoTradeCandidate,
  AutoTradeRules,
  ClosedPaperTrade,
  CryptoDeskResponse,
  GoldDeskResponse,
  GoldNewsResponse,
  GoldVenueCode,
  MarketBiasReport,
  MarketCode,
  Mt5CreateOrderInput,
  Mt5Settings,
  Mt5StatusResponse,
  OISummaryItem,
  PaperPosition,
  XauUsdResponse,
} from '../types/market';
import {
  isCryptoPosition,
  type CryptoAutoRules,
  type CryptoTradePlan,
} from '../utils/cryptoAutoTrader';
import {
  isGoldFuturesPosition,
  type GoldAutoRules,
  type GoldTradePlan,
} from '../utils/goldAutoTrader';
import {
  isXauUsdPosition,
  type XauUsdAutoRules,
  type XauUsdTradePlan,
} from '../utils/xauusdAutoTrader';
import { CryptoAutoPilotPanel } from './CryptoAutoPilotPanel';
import { GoldAutoPilotPanel } from './GoldAutoPilotPanel';
import { Mt5BridgePanel } from './Mt5BridgePanel';
import { XauUsdAutoPilotPanel } from './XauUsdAutoPilotPanel';
import {
  buildBrokerTicketText,
  computeDailyPnL,
  computeDailyTradesTaken,
  exportTradesToCSV,
  getTodayKey,
  isDailyLossLimitHit,
  isDailyTradeLimitHit,
  pickTopTradeSetups,
} from '../utils/autoTrader';
import { formatPrice, formatSignedPct, formatTimeShort } from '../utils/indicators';

interface AutoPilotViewProps {
  market: MarketCode;
  biasReport: MarketBiasReport;
  candidates: AutoTradeCandidate[];
  rules: AutoTradeRules;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  onUpdateRules: (patch: Partial<AutoTradeRules>) => void;
  onExecutePaper: (candidate: AutoTradeCandidate) => void;
  onClosePosition: (positionId: string) => void;
  onResetPaper: () => void;
  onViewChart: (symbol: string) => void;
  oiSummaryBySymbol?: Map<string, OISummaryItem>;
  onOpenOI?: (symbol: string) => void;
  onOpenPnL?: () => void;
  initialDesk?: 'equities' | 'gold' | 'xauusd' | 'crypto' | 'mt5';
  goldDesk?: GoldDeskResponse | null;
  goldNews?: GoldNewsResponse | null;
  goldRules?: GoldAutoRules;
  onUpdateGoldRules?: (patch: Partial<GoldAutoRules>) => void;
  onExecuteGoldPlan?: (plan: GoldTradePlan) => void;
  onResetGoldPaper?: () => void;
  onOpenGoldDesk?: () => void;
  xauData?: XauUsdResponse | null;
  xauRules?: XauUsdAutoRules;
  xauVenue?: GoldVenueCode;
  isDark?: boolean;
  onXauVenueChange?: (venue: GoldVenueCode) => void;
  onUpdateXauRules?: (patch: Partial<XauUsdAutoRules>) => void;
  onExecuteXauPlan?: (plan: XauUsdTradePlan) => void;
  onResetXauPaper?: () => void;
  onResetAllEntries?: () => void;
  cryptoData?: CryptoDeskResponse | null;
  cryptoRules?: CryptoAutoRules;
  onUpdateCryptoRules?: (patch: Partial<CryptoAutoRules>) => void;
  onExecuteCryptoPlan?: (plan: CryptoTradePlan) => void;
  onResetCryptoPaper?: () => void;
  onOpenCryptoDesk?: () => void;
  mt5Status?: Mt5StatusResponse | null;
  mt5Loading?: boolean;
  mt5Error?: string | null;
  onRefreshMt5?: () => void;
  onUpdateMt5Settings?: (patch: Partial<Mt5Settings>) => Promise<void>;
  onPunchMt5?: (input: Mt5CreateOrderInput) => Promise<{ ok: boolean; error?: string }>;
  onCancelMt5Order?: (orderId: string) => Promise<void>;
  onClearMt5DryRun?: () => Promise<number>;
  onKillSwitchMt5?: (active: boolean, closeAll: boolean) => Promise<void>;
  phoneView?: boolean;
  onTogglePhoneView?: () => void;
}

const EXIT_REASON_LABELS: Record<ClosedPaperTrade['exitReason'], string> = {
  SL_HIT: 'SL Hit',
  T1_HIT: 'T1 Partial',
  T2_HIT: 'T2 Target',
  MANUAL: 'Manual Close',
  BIAS_REVERSAL: 'Bias Reversal',
};

export function AutoPilotView({
  market,
  biasReport,
  candidates,
  rules,
  openPositions,
  closedTrades,
  onUpdateRules,
  onExecutePaper,
  onClosePosition,
  onResetPaper,
  onViewChart,
  oiSummaryBySymbol,
  onOpenOI,
  onOpenPnL,
  initialDesk = 'xauusd',
  goldDesk = null,
  goldNews = null,
  goldRules,
  onUpdateGoldRules,
  onExecuteGoldPlan,
  onResetGoldPaper,
  onOpenGoldDesk,
  xauData = null,
  xauRules,
  xauVenue = 'okx_xau',
  isDark = true,
  onXauVenueChange,
  onUpdateXauRules,
  onExecuteXauPlan,
  onResetXauPaper,
  onResetAllEntries,
  cryptoData = null,
  cryptoRules,
  onUpdateCryptoRules,
  onExecuteCryptoPlan,
  onResetCryptoPaper,
  onOpenCryptoDesk,
  mt5Status = null,
  mt5Loading = false,
  mt5Error = null,
  onRefreshMt5,
  onUpdateMt5Settings,
  onPunchMt5,
  onCancelMt5Order,
  onClearMt5DryRun,
  onKillSwitchMt5,
  phoneView = false,
  onTogglePhoneView,
}: AutoPilotViewProps) {
  const [deskTab, setDeskTab] = useState<'equities' | 'gold' | 'xauusd' | 'crypto' | 'mt5'>(initialDesk);
  const [setupFilter, setSetupFilter] = useState<'top5' | 'qualified'>('top5');
  const [showSettings, setShowSettings] = useState(false);
  const [copiedSymbol, setCopiedSymbol] = useState<string | null>(null);
  const [bookTab, setBookTab] = useState<'positions' | 'journal'>('positions');

  const dayKey = getTodayKey();
  const equityOpenPositions = useMemo(
    () =>
      openPositions.filter(
        (p) => !isGoldFuturesPosition(p) && !isXauUsdPosition(p) && !isCryptoPosition(p),
      ),
    [openPositions],
  );
  const equityClosedTrades = useMemo(
    () =>
      closedTrades.filter(
        (t) => !isGoldFuturesPosition(t) && !isXauUsdPosition(t) && !isCryptoPosition(t),
      ),
    [closedTrades],
  );
  const goldOpenCount = useMemo(
    () => openPositions.filter(isGoldFuturesPosition).length,
    [openPositions],
  );
  const xauOpenCount = useMemo(
    () => openPositions.filter(isXauUsdPosition).length,
    [openPositions],
  );
  const cryptoOpenCount = useMemo(
    () => openPositions.filter(isCryptoPosition).length,
    [openPositions],
  );
  const marketOpen = useMemo(
    () => equityOpenPositions.filter((p) => p.market === market),
    [equityOpenPositions, market],
  );
  const marketClosed = useMemo(
    () => equityClosedTrades.filter((t) => t.market === market),
    [equityClosedTrades, market],
  );
  const dailyStats = useMemo(
    () => computeDailyPnL(equityClosedTrades, equityOpenPositions, market, dayKey),
    [equityClosedTrades, equityOpenPositions, market, dayKey],
  );
  const tradesTakenToday = useMemo(
    () => computeDailyTradesTaken(equityOpenPositions, equityClosedTrades, market, dayKey),
    [equityOpenPositions, equityClosedTrades, market, dayKey],
  );
  const dailyTradeCap = Math.max(1, Math.round(rules.maxTradesPerDay || 5));
  const tradeCapHit = useMemo(
    () => isDailyTradeLimitHit(equityOpenPositions, equityClosedTrades, rules, market, dayKey),
    [equityOpenPositions, equityClosedTrades, rules, market, dayKey],
  );
  const lossHalted = useMemo(
    () => isDailyLossLimitHit(equityClosedTrades, equityOpenPositions, rules, market, dayKey),
    [equityClosedTrades, equityOpenPositions, rules, market, dayKey],
  );

  const qualifiedCount = useMemo(
    () => candidates.filter((c) => c.qualified).length,
    [candidates],
  );
  const top5Candidates = useMemo(
    () => pickTopTradeSetups(candidates, dailyTradeCap, rules.onePerSector),
    [candidates, dailyTradeCap, rules.onePerSector],
  );
  const displayedCandidates = useMemo(() => {
    if (setupFilter === 'top5') return top5Candidates.filter((c) => c.qualified);
    return candidates.filter((c) => c.qualified);
  }, [candidates, setupFilter, top5Candidates]);

  const openSymbolSet = useMemo(
    () => new Set(marketOpen.map((p) => p.symbol)),
    [marketOpen],
  );

  const biasColorClass =
    biasReport.bias === 'bullish'
      ? 'text-emerald-600 dark:text-emerald-400'
      : biasReport.bias === 'bearish'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

  const biasBarPct = Math.round(((biasReport.score + 100) / 200) * 100);

  const handleCopyTicket = async (candidate: AutoTradeCandidate) => {
    try {
      await navigator.clipboard.writeText(buildBrokerTicketText(candidate));
      setCopiedSymbol(candidate.symbol);
      window.setTimeout(() => setCopiedSymbol(null), 1800);
    } catch {
      // Clipboard blocked in headless/restricted context — ignore quietly
    }
  };

  const handleDownloadCsv = () => {
    const csv = exportTradesToCSV(marketClosed);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `liquidity-observer-paper-trades-${market.toLowerCase()}-${dayKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currencyLabel = '$';

  const showGoldSwitcher = Boolean(goldRules && onUpdateGoldRules && onExecuteGoldPlan && onResetGoldPaper);
  const showXauSwitcher = Boolean(
    xauRules && onUpdateXauRules && onExecuteXauPlan && onResetXauPaper && onXauVenueChange,
  );
  const showCryptoSwitcher = Boolean(
    cryptoRules && onUpdateCryptoRules && onExecuteCryptoPlan && onResetCryptoPaper,
  );

  return (
    <div className="space-y-5">
      {/* Top Engine Switcher: Equities F&O vs Gold Futures vs XAUUSD Spot vs BTC/ETH */}
      {(showGoldSwitcher || showXauSwitcher || showCryptoSwitcher || onTogglePhoneView) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Auto-Pilot asset desk"
            className={`${
              phoneView ? 'w-full flex overflow-x-auto grid-scroll' : 'inline-flex flex-wrap'
            } items-center p-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={deskTab === 'equities'}
              onClick={() => setDeskTab('equities')}
              className={`px-3.5 ${phoneView ? 'min-h-[40px]' : 'py-1.5'} rounded font-semibold transition-colors whitespace-nowrap shrink-0 ${
                deskTab === 'equities'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              US Equities ({market})
            </button>
            {showGoldSwitcher && (
              <button
                type="button"
                role="tab"
                aria-selected={deskTab === 'gold'}
                onClick={() => setDeskTab('gold')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  deskTab === 'gold'
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>Gold Futures (GC/MGC)</span>
                {(goldRules?.enabled || goldOpenCount > 0) && (
                  <span
                    className={`font-mono-num text-[10px] font-bold ${
                      goldRules?.enabled
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {goldOpenCount > 0 ? goldOpenCount : 'ON'}
                  </span>
                )}
              </button>
            )}
            {showXauSwitcher && (
              <button
                type="button"
                role="tab"
                aria-selected={deskTab === 'xauusd'}
                onClick={() => setDeskTab('xauusd')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  deskTab === 'xauusd'
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>XAUUSD Spot</span>
                {(xauRules?.enabled || xauOpenCount > 0) && (
                  <span
                    className={`font-mono-num text-[10px] font-bold ${
                      xauRules?.enabled
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {xauOpenCount > 0 ? xauOpenCount : 'ON'}
                  </span>
                )}
              </button>
            )}
            {showCryptoSwitcher && (
              <button
                type="button"
                role="tab"
                aria-selected={deskTab === 'crypto'}
                onClick={() => setDeskTab('crypto')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  deskTab === 'crypto'
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>BTC / ETH</span>
                {(cryptoRules?.enabled || cryptoOpenCount > 0) && (
                  <span
                    className={`font-mono-num text-[10px] font-bold ${
                      cryptoRules?.enabled
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {cryptoOpenCount > 0 ? cryptoOpenCount : 'ON'}
                  </span>
                )}
              </button>
            )}
            {onUpdateMt5Settings && onPunchMt5 && onCancelMt5Order && onKillSwitchMt5 && onRefreshMt5 && (
              <button
                type="button"
                role="tab"
                aria-selected={deskTab === 'mt5'}
                onClick={() => setDeskTab('mt5')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  deskTab === 'mt5'
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>MT5 Bridge</span>
                {mt5Status?.settings.killSwitchActive ? (
                  <span className="font-mono-num text-[10px] font-bold text-rose-600 dark:text-rose-400">
                    HALT
                  </span>
                ) : mt5Status?.settings.autoPunch ? (
                  <span className="font-mono-num text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    ON
                  </span>
                ) : (mt5Status?.queuedCount ?? 0) > 0 ? (
                  <span className="font-mono-num text-[10px] font-bold text-blue-600 dark:text-blue-400">
                    {mt5Status?.queuedCount}
                  </span>
                ) : null}
              </button>
            )}
          </div>
          <div className={`flex flex-wrap items-center gap-2 ${phoneView ? 'w-full justify-between' : ''}`}>
            {deskTab === 'gold' && goldDesk?.gold && (
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                COMEX GC=F Live · <strong className="text-amber-600 dark:text-amber-400">${goldDesk.gold.price.toFixed(2)}</strong>
              </span>
            )}
            {deskTab === 'xauusd' && xauData?.spot && (
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                XAU/USD Spot · <strong className="text-amber-600 dark:text-amber-400">${xauData.spot.price.toFixed(2)}</strong>
                <span className="ml-2 text-slate-400">Spread ${xauData.spot.spread.toFixed(2)}</span>
              </span>
            )}
            {deskTab === 'crypto' && cryptoData?.btcFutures && (
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                BTC Perp <strong className="text-amber-600 dark:text-amber-400">${cryptoData.btcFutures.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                {cryptoData.ethFutures && (
                  <span className="ml-2 text-slate-400">
                    ETH ${cryptoData.ethFutures.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                )}
              </span>
            )}
            {deskTab === 'mt5' && mt5Status && (
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                Mode <strong className="text-slate-800 dark:text-slate-200 uppercase">{mt5Status.settings.executionMode.replace('_', ' ')}</strong>
                <span className="ml-2 text-slate-400">
                  {mt5Status.ordersToday}/{mt5Status.settings.maxOrdersPerDay} today
                </span>
              </span>
            )}
            {onTogglePhoneView && (
              <button
                type="button"
                onClick={onTogglePhoneView}
                aria-pressed={phoneView}
                title="Switch Entry desk between Chrome Phone View and Desktop View"
                className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  phoneView
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                }`}
              >
                {phoneView ? (
                  <>
                    <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                    Desktop View
                  </>
                ) : (
                  <>
                    <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                    Phone View
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {(deskTab === 'equities' || deskTab === 'gold' || deskTab === 'crypto') && (
        <div className="px-3.5 py-2.5 rounded-md border border-amber-500/35 bg-amber-50/70 dark:bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
          <span>
            Tradeify 25K 2-Step Lite mode is active on <strong>XAUUSD Spot</strong>. Non-CFD desks are paused so only rule-compliant entries run.
          </span>
          {showXauSwitcher && (
            <button
              type="button"
              onClick={() => setDeskTab('xauusd')}
              className="px-2.5 py-1 rounded border border-amber-500/50 bg-white dark:bg-slate-900 font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 whitespace-nowrap"
            >
              Open Tradeify 25K (XAUUSD)
            </button>
          )}
        </div>
      )}

      {showGoldSwitcher && deskTab === 'gold' && goldRules && onUpdateGoldRules && onExecuteGoldPlan && onResetGoldPaper ? (
        <GoldAutoPilotPanel
          desk={goldDesk}
          newsData={goldNews}
          rules={goldRules}
          openPositions={openPositions}
          closedTrades={closedTrades}
          onUpdateRules={onUpdateGoldRules}
          onExecutePlan={onExecuteGoldPlan}
          onClosePosition={onClosePosition}
          onResetGoldPaper={onResetGoldPaper}
          onOpenGoldDesk={onOpenGoldDesk}
          mt5Status={mt5Status}
          onPunchMt5={onPunchMt5}
          onOpenMt5Tab={() => setDeskTab('mt5')}
          phoneView={phoneView}
        />
      ) : showXauSwitcher && deskTab === 'xauusd' && xauRules && onUpdateXauRules && onExecuteXauPlan && onResetXauPaper && onXauVenueChange ? (
        <XauUsdAutoPilotPanel
          data={xauData}
          newsData={goldNews}
          rules={xauRules}
          venue={xauVenue}
          isDark={isDark}
          openPositions={openPositions}
          closedTrades={closedTrades}
          onVenueChange={onXauVenueChange}
          onUpdateRules={onUpdateXauRules}
          onExecutePlan={onExecuteXauPlan}
          onClosePosition={onClosePosition}
          onResetXauPaper={onResetXauPaper}
          onResetAllEntries={onResetAllEntries}
          onOpenGoldDesk={onOpenGoldDesk}
          mt5Status={mt5Status}
          onPunchMt5={onPunchMt5}
          onOpenMt5Tab={() => setDeskTab('mt5')}
          phoneView={phoneView}
        />
      ) : showCryptoSwitcher && deskTab === 'crypto' && cryptoRules && onUpdateCryptoRules && onExecuteCryptoPlan && onResetCryptoPaper ? (
        <CryptoAutoPilotPanel
          desk={cryptoData}
          rules={cryptoRules}
          isDark={isDark}
          openPositions={openPositions}
          closedTrades={closedTrades}
          onUpdateRules={onUpdateCryptoRules}
          onExecutePlan={onExecuteCryptoPlan}
          onClosePosition={onClosePosition}
          onResetCryptoPaper={onResetCryptoPaper}
          onOpenCryptoDesk={onOpenCryptoDesk}
          phoneView={phoneView}
        />
      ) : deskTab === 'mt5' && onUpdateMt5Settings && onPunchMt5 && onCancelMt5Order && onKillSwitchMt5 && onRefreshMt5 ? (
        <Mt5BridgePanel
          status={mt5Status}
          loading={mt5Loading}
          error={mt5Error}
          liveXauPrice={xauData?.spot?.price ?? 0}
          liveXauSpread={xauData?.spot?.spread ?? 0}
          onRefresh={onRefreshMt5}
          onUpdateSettings={onUpdateMt5Settings}
          onPunchOrder={onPunchMt5}
          onCancelOrder={onCancelMt5Order}
          onClearDryRun={onClearMt5DryRun}
          onKillSwitch={onKillSwitchMt5}
          phoneView={phoneView}
        />
      ) : (
      <>
      {/* Top Automation Control Banner */}
      <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Auto-Pilot F&amp;O Engine
            </h2>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Futures &amp; Options paper trading only · No cash equity trades
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Trades strictly in {rules.instrumentMode === 'OPT' ? 'ATM Options (BUY CE for bullish, BUY PE for bearish)' : 'Near-month Futures'} using live lot sizes, basis-adjusted SL/T1/T2, and realistic margin estimates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* F&O Instrument Switcher (Futures vs Options only — no cash mode) */}
          <div
            className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            role="group"
            aria-label="F&O instrument mode"
          >
            <button
              type="button"
              onClick={() => onUpdateRules({ instrumentMode: 'FUT' })}
              aria-pressed={rules.instrumentMode !== 'OPT'}
              className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                rules.instrumentMode !== 'OPT'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Futures
            </button>
            <button
              type="button"
              onClick={() => onUpdateRules({ instrumentMode: 'OPT' })}
              aria-pressed={rules.instrumentMode === 'OPT'}
              className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                rules.instrumentMode === 'OPT'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Options (CE/PE)
            </button>
          </div>

          <button
            type="button"
            onClick={() => onUpdateRules({ enabled: !rules.enabled })}
            aria-pressed={rules.enabled}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              rules.enabled
                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500'
            }`}
          >
            {rules.enabled ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                Auto-Trade: ON
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                Auto-Trade: OFF
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            aria-expanded={showSettings}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showSettings
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            Rules
          </button>

          {onOpenPnL && (
            <button
              type="button"
              onClick={onOpenPnL}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              P&amp;L
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={marketClosed.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-400 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            CSV
          </button>

          <button
            type="button"
            onClick={onResetPaper}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-400 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      {/* Daily Loss Circuit Breaker Warning */}
      {lossHalted && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Daily loss limit reached ({rules.maxDailyLossPct}%).</strong> Auto-Pilot has paused new automatic entries for today to protect capital. Existing open positions are still monitored for SL/Target exits.
          </span>
        </div>
      )}

      {/* Daily Trade Cap Banner */}
      {!lossHalted && tradeCapHit && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Daily trade limit reached ({tradesTakenToday} / {dailyTradeCap}).</strong> New entries are locked for today to prevent overtrading. Existing open positions are still monitored for SL/Target exits.
          </span>
        </div>
      )}

      {/* Configurable Strategy Rules Drawer */}
      {showSettings && (
        <section
          aria-label="Auto-trade rule settings"
          className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Automation Rules &amp; Risk Parameters
            </h3>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.onePerSector}
                  onChange={(e) => onUpdateRules({ onePerSector: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Max 1 stock per sector in Top {dailyTradeCap}
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.allowCounterTrend}
                  onChange={(e) => onUpdateRules({ allowCounterTrend: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Allow counter-trend relative strength (0.5× risk)
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-3">
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Capital ({currencyLabel})</span>
              <input
                type="number"
                min={10000}
                step={10000}
                value={rules.capital}
                onChange={(e) =>
                  onUpdateRules({ capital: Math.max(1000, Number(e.target.value) || 100000) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Risk / Trade %</span>
              <input
                type="number"
                min={0.2}
                max={3}
                step={0.1}
                value={rules.riskPerTradePct}
                onChange={(e) =>
                  onUpdateRules({ riskPerTradePct: Math.min(5, Math.max(0.1, Number(e.target.value) || 1)) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max Open Pos</span>
              <input
                type="number"
                min={1}
                max={8}
                step={1}
                value={rules.maxOpenPositions}
                onChange={(e) =>
                  onUpdateRules({ maxOpenPositions: Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 3))) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max / Day</span>
              <input
                type="number"
                min={1}
                max={20}
                step={1}
                value={dailyTradeCap}
                onChange={(e) =>
                  onUpdateRules({ maxTradesPerDay: Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 5))) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Daily Loss %</span>
              <input
                type="number"
                min={0.5}
                max={10}
                step={0.5}
                value={rules.maxDailyLossPct}
                onChange={(e) =>
                  onUpdateRules({ maxDailyLossPct: Math.min(15, Math.max(0.5, Number(e.target.value) || 2)) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Min R-Factor</span>
              <input
                type="number"
                min={1.0}
                max={6.0}
                step={0.1}
                value={rules.minRFactor}
                onChange={(e) =>
                  onUpdateRules({ minRFactor: Math.max(0.5, Number(e.target.value) || 2.0) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Min R-Vol (x)</span>
              <input
                type="number"
                min={0.5}
                max={5.0}
                step={0.05}
                value={rules.minRelVolume}
                onChange={(e) =>
                  onUpdateRules({ minRelVolume: Math.max(0.2, Number(e.target.value) || 1.25) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Buy RSI Max</span>
              <input
                type="number"
                min={55}
                max={85}
                step={1}
                value={rules.rsiLongMax}
                onChange={(e) =>
                  onUpdateRules({ rsiLongMax: Math.min(90, Math.max(50, Number(e.target.value) || 68)) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Sell RSI Min</span>
              <input
                type="number"
                min={15}
                max={45}
                step={1}
                value={rules.rsiShortMin}
                onChange={(e) =>
                  onUpdateRules({ rsiShortMin: Math.min(50, Math.max(10, Number(e.target.value) || 28)) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </section>
      )}

      {/* Row 1: Step 1 Bias Engine + Step 2 Account & Risk Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Market Bias Card */}
        <section
          aria-label="Live market bias engine"
          className="lg:col-span-7 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Step 1 · Market Bias Engine (S&amp;P / NASDAQ)
              </div>
              <div className={`mt-1 flex items-center gap-2 text-xl font-bold font-mono-num ${biasColorClass}`}>
                {biasReport.bias === 'bullish' && <ArrowUpRight className="w-5 h-5" aria-hidden="true" />}
                {biasReport.bias === 'bearish' && <ArrowDownRight className="w-5 h-5" aria-hidden="true" />}
                {biasReport.bias === 'neutral' && <AlertTriangle className="w-5 h-5" aria-hidden="true" />}
                <span className="uppercase">{biasReport.bias}</span>
                <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                  ({biasReport.score > 0 ? `+${biasReport.score}` : biasReport.score} / 100)
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Allowed Direction</div>
              <div className={`text-sm font-bold font-mono-num ${biasColorClass}`}>
                {biasReport.allowedSide === 'BUY'
                  ? 'BUY ONLY (LONGS)'
                  : biasReport.allowedSide === 'SELL'
                    ? 'SELL ONLY (SHORTS)'
                    : 'WAIT / NO TRADE'}
              </div>
            </div>
          </div>

          {/* Score Meter */}
          <div className="space-y-1">
            <div className="relative h-2 w-full rounded-sm bg-gradient-to-r from-rose-500/80 via-slate-300 dark:via-slate-700 to-emerald-500/80">
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-4 rounded-sm bg-slate-900 dark:bg-white border border-white dark:border-slate-900 transition-all duration-300"
                style={{ left: `${biasBarPct}%` }}
                aria-hidden="true"
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono-num text-slate-400 dark:text-slate-500">
              <span>-100 Bearish</span>
              <span>0 Neutral</span>
              <span>+100 Bullish</span>
            </div>
          </div>

          {/* Factor Breakdown */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            {biasReport.factors.map((f) => {
              const cls =
                f.direction === 'bullish'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : f.direction === 'bearish'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400';
              return (
                <div
                  key={f.label}
                  className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/50"
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {f.label}
                  </div>
                  <div className="mt-0.5 text-xs font-semibold font-mono-num text-slate-900 dark:text-slate-100 truncate">
                    {f.value}
                  </div>
                  <div className={`text-[11px] font-mono-num font-semibold ${cls}`}>
                    {f.points >= 0 ? `+${f.points}` : f.points} pts
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Paper Account & Risk Summary */}
        <section
          aria-label="Paper trading account summary"
          className="lg:col-span-5 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col justify-between gap-3"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Step 2 · Paper Account &amp; Risk Guard
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Paper Capital</div>
              <div className="mt-0.5 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {formatPrice(rules.capital, market)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Risk {rules.riskPerTradePct}% ({formatPrice((rules.capital * rules.riskPerTradePct) / 100, market)})
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Today P&amp;L</div>
              <div
                className={`mt-0.5 text-base font-bold font-mono-num ${
                  dailyStats.total > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : dailyStats.total < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {dailyStats.total >= 0 ? '+' : ''}
                {formatPrice(dailyStats.total, market)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Real {dailyStats.realized >= 0 ? '+' : ''}{dailyStats.realized.toFixed(0)} · Open {dailyStats.unrealized >= 0 ? '+' : ''}{dailyStats.unrealized.toFixed(0)}
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Trades Today</div>
              <div
                className={`mt-0.5 text-base font-bold font-mono-num ${
                  tradeCapHit
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {tradesTakenToday} / {dailyTradeCap}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                {tradeCapHit
                  ? 'Daily cap reached'
                  : `${dailyTradeCap - tradesTakenToday} left · ${marketOpen.length}/${rules.maxOpenPositions} open`}
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Win Rate / Shortlist</div>
              <div className="mt-0.5 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {dailyStats.winRate}% · {top5Candidates.length} picks
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                {qualifiedCount} qualified of {candidates.length}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {biasReport.summary}
          </p>
        </section>
      </div>

      {/* Row 2: Step 3 Automated Entry Scanner & Checklist */}
      <section
        aria-label="Automated trade entry candidates"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Step 3 · Today&apos;s Top {dailyTradeCap} Focus Setups &amp; Position Sizing
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {setupFilter === 'top5'
                ? `Showing ${top5Candidates.length} best picks${rules.onePerSector ? ' (max 1 per sector)' : ''} from ${qualifiedCount} qualified setups — hard capped at ${dailyTradeCap} trades/day.`
                : `${qualifiedCount} qualified setups passing all 5 mandatory rules (Bias, R-Factor, R-Vol, VWAP, RSI Guard).`}
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setSetupFilter('top5')}
              className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                setupFilter === 'top5'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Top {dailyTradeCap} Focus ({top5Candidates.length})
            </button>
            <button
              type="button"
              onClick={() => setSetupFilter('qualified')}
              className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                setupFilter === 'qualified'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              All Confirmed ({qualifiedCount})
            </button>
          </div>
        </div>

        <div className={phoneView ? '' : 'overflow-x-auto grid-scroll'}>
          {displayedCandidates.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No confirmed equity setups right now — setups appear automatically only when all 5 mandatory rules confirm.
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {displayedCandidates.map((c) => {
                const isOpen = openSymbolSet.has(c.symbol);
                const slotFull = marketOpen.length >= rules.maxOpenPositions;
                const fnoReady = true;
                const inst = c.instrumentType ?? 'FUT';
                const isOption = inst === 'OPT_CE' || inst === 'OPT_PE';
                const orderSide = isOption ? 'BUY' : c.side;
                const instTag =
                  inst === 'OPT_CE' ? 'CE' : inst === 'OPT_PE' ? 'PE' : 'FUT';
                const canEnter =
                  c.qualified &&
                  fnoReady &&
                  !isOpen &&
                  !slotFull &&
                  !lossHalted &&
                  !tradeCapHit;
                const sideCls =
                  orderSide === 'BUY'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400';

                return (
                  <div
                    key={c.symbol}
                    className={`p-3.5 space-y-2.5 ${c.qualified ? '' : 'opacity-80'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {c.contractLabel || c.symbol}
                          </span>
                          <span className={`text-xs font-bold font-mono-num ${sideCls}`}>
                            {orderSide} {instTag}
                          </span>
                          {c.counterTrend && (
                            <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              0.5× CT
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                          Spot {formatPrice(c.price, market)} ({formatSignedPct(c.changePct)}) · RF {c.rFactor.toFixed(2)} · {c.relVolume.toFixed(2)}x
                        </div>
                      </div>
                      <span className="text-xs font-bold font-mono-num text-blue-600 dark:text-blue-400 shrink-0">
                        {c.confidence}%
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                      <div>
                        <div className="text-[10px] text-slate-400">Entry</div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{formatPrice(c.entryPrice, market)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">SL</div>
                        <div className="font-semibold text-rose-600 dark:text-rose-400">{formatPrice(c.stopLoss, market)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">T1</div>
                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">{formatPrice(c.target1, market)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">T2</div>
                        <div className="font-semibold text-slate-700 dark:text-slate-200">{formatPrice(c.target2, market)}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px]">
                      {c.checks.map((chk) => (
                        <span
                          key={chk.label}
                          className={`inline-flex items-center gap-0.5 ${
                            chk.passed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500/90 dark:text-rose-400/90'
                          }`}
                        >
                          {chk.passed ? (
                            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          {chk.label}
                        </span>
                      ))}
                    </div>

                    {!c.qualified && c.reason && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {c.reason}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onExecutePaper(c)}
                        disabled={!canEnter}
                        className={`flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border transition-colors ${
                          isOpen
                            ? 'border-slate-200 dark:border-slate-700 text-slate-400 cursor-default'
                            : canEnter
                              ? orderSide === 'BUY'
                                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                : 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                              : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                        }`}
                      >
                        {isOpen
                          ? 'Open'
                          : tradeCapHit && c.qualified
                            ? 'Day Cap'
                            : c.qualified
                              ? isOption
                                ? `Buy ${instTag}`
                                : `Fut ${orderSide}`
                              : 'Blocked'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyTicket(c)}
                        aria-label={`Copy order ticket for ${c.symbol}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      >
                        {copiedSymbol === c.symbol ? (
                          <Check className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <ClipboardCopy className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewChart(c.symbol)}
                        aria-label={`Open live chart for ${c.symbol}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      >
                        <LineChart className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="w-full min-w-[980px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                  <th className="py-2.5 px-3">Contract / Sector</th>
                  <th className="py-2.5 px-2.5">Order</th>
                  <th className="py-2.5 px-2.5 text-right">Entry</th>
                  <th className="py-2.5 px-2.5 text-right">Stop Loss</th>
                  <th className="py-2.5 px-2.5 text-right">T1 / T2</th>
                  <th className="py-2.5 px-2.5 text-right">Lots · Margin</th>
                  <th className="py-2.5 px-2.5 text-right">Conf</th>
                  <th className="py-2.5 px-3">Checklist (6 Rules)</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {displayedCandidates.map((c) => {
                  const isOpen = openSymbolSet.has(c.symbol);
                  const slotFull = marketOpen.length >= rules.maxOpenPositions;
                  const fnoReady = true;
                  const inst = c.instrumentType ?? 'FUT';
                  const isOption = inst === 'OPT_CE' || inst === 'OPT_PE';
                  const orderSide = isOption ? 'BUY' : c.side;
                  const instTag =
                    inst === 'OPT_CE' ? 'CE' : inst === 'OPT_PE' ? 'PE' : 'FUT';
                  const oiLoaded = Boolean(oiSummaryBySymbol?.has(c.symbol));
                  const canEnter =
                    c.qualified &&
                    fnoReady &&
                    !isOpen &&
                    !slotFull &&
                    !lossHalted &&
                    !tradeCapHit;
                  const sideCls =
                    orderSide === 'BUY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400';

                  return (
                    <tr
                      key={c.symbol}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                        c.qualified ? '' : 'opacity-75'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-baseline gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {c.contractLabel || c.symbol}
                          </span>
                          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            {c.sector}
                            {fnoReady && (c.lotSize ?? 1) > 1 ? ` · Lot ${c.lotSize}` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          Spot {formatPrice(c.price, market)} ({formatSignedPct(c.changePct)}) · RF {c.rFactor.toFixed(2)} · {c.relVolume.toFixed(2)}x · RSI {c.rsi.toFixed(0)}
                        </div>
                        {(() => {
                          const oi = oiSummaryBySymbol?.get(c.symbol);
                          if (!oi || !oi.available) return null;
                          const oiCls =
                            oi.buildup === 'Long Buildup'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : oi.buildup === 'Short Buildup'
                                ? 'text-rose-600 dark:text-rose-400'
                                : oi.buildup === 'Short Covering'
                                  ? 'text-teal-600 dark:text-teal-400'
                                  : oi.buildup === 'Long Unwinding'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400';
                          return (
                            <div className={`text-[10px] font-mono-num font-medium ${oiCls}`}>
                              {oi.buildup} · Fut OI {formatSignedPct(oi.futuresChgOIPct)} · PCR {oi.pcr.toFixed(2)}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <span className={`font-bold font-mono-num ${sideCls}`}>
                          {orderSide} {instTag}
                        </span>
                        {c.counterTrend && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400">
                            0.5× CT
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatPrice(c.entryPrice, market)}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatPrice(c.stopLoss, market)}
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="text-emerald-600 dark:text-emerald-400">
                          {formatPrice(c.target1, market)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatPrice(c.target2, market)}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {fnoReady ? (
                            <>
                              {c.lots ?? 1} lot{(c.lots ?? 1) === 1 ? '' : 's'}{' '}
                              <span className="font-normal text-slate-500 dark:text-slate-400">
                                ({c.quantity})
                              </span>
                            </>
                          ) : oiLoaded ? (
                            <span className="text-slate-400">Non-F&amp;O</span>
                          ) : (
                            <span className="text-slate-400">Loading...</span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {fnoReady
                            ? `${isOption ? 'Prem' : 'Mgn'} ${formatPrice(c.marginRequired ?? c.capitalRequired, market)} · Risk ${formatPrice(c.riskAmount, market)}`
                            : 'F&O contract required'}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num font-semibold text-blue-600 dark:text-blue-400">
                        {c.confidence}%
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {c.checks.map((chk) => (
                            <span
                              key={chk.label}
                              title={`${chk.label}: ${chk.detail}`}
                              className={`inline-flex items-center gap-0.5 text-[10px] whitespace-nowrap ${
                                chk.passed
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-500/90 dark:text-rose-400/90'
                              }`}
                            >
                              {chk.passed ? (
                                <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              ) : (
                                <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                              )}
                              {chk.label}
                            </span>
                          ))}
                        </div>
                        {!c.qualified && (
                          <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            {c.reason}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onExecutePaper(c)}
                            disabled={!canEnter}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors whitespace-nowrap ${
                              isOpen
                                ? 'border-slate-200 dark:border-slate-700 text-slate-400 cursor-default'
                                : canEnter
                                  ? orderSide === 'BUY'
                                    ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                    : 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            {isOpen
                              ? 'Open'
                              : !fnoReady && c.qualified
                                ? oiLoaded
                                  ? 'Non-F&O'
                                  : 'Loading'
                                : tradeCapHit && c.qualified
                                  ? 'Day Cap'
                                  : c.qualified
                                    ? isOption
                                      ? `Buy ${instTag}`
                                      : `Fut ${orderSide}`
                                    : 'Blocked'}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleCopyTicket(c)}
                            title="Copy order ticket for broker"
                            aria-label={`Copy order ticket for ${c.symbol}`}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                          >
                            {copiedSymbol === c.symbol ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <ClipboardCopy className="w-3.5 h-3.5" />
                            )}
                          </button>


                          <button
                            type="button"
                            onClick={() => onViewChart(c.symbol)}
                            title="Open live chart"
                            aria-label={`Open live chart for ${c.symbol}`}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                          >
                            <LineChart className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Row 3: Step 4 Open Paper Positions & Trade Journal */}
      <section
        aria-label="Paper positions and trade journal"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setBookTab('positions')}
              className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors whitespace-nowrap ${
                bookTab === 'positions'
                  ? 'border-blue-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Open Positions ({marketOpen.length})
            </button>
            <button
              type="button"
              onClick={() => setBookTab('journal')}
              className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors whitespace-nowrap ${
                bookTab === 'journal'
                  ? 'border-blue-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Trade Journal ({marketClosed.length})
            </button>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Step 4 · Live SL / T1 (50% + Cost SL) / T2 Monitoring
          </span>
        </div>

        <div className={phoneView ? '' : 'overflow-x-auto grid-scroll'}>
          {bookTab === 'positions' ? (
            marketOpen.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No open F&amp;O positions. Click <strong>Fut BUY/SELL</strong> or <strong>Buy CE/PE</strong> on a qualified F&amp;O setup above, or toggle <strong>Auto-Trade: ON</strong>.
              </div>
            ) : phoneView ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {marketOpen.map((pos) => {
                  const inst = pos.instrumentType ?? 'FUT';
                  const tag = inst === 'OPT_CE' ? 'CE' : inst === 'OPT_PE' ? 'PE' : 'FUT';
                  return (
                    <div key={pos.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {pos.contractLabel || `${pos.symbol} FUT`}
                          </div>
                          <div className={`font-bold font-mono-num text-[11px] ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {pos.side} {tag} · {formatTimeShort(pos.openedAt)}
                          </div>
                        </div>
                        <div className={`text-right font-mono-num font-bold text-sm ${pos.unrealizedPnL > 0 ? 'text-emerald-600 dark:text-emerald-400' : pos.unrealizedPnL < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                          {pos.unrealizedPnL >= 0 ? '+' : ''}
                          {formatPrice(pos.unrealizedPnL, market)}
                        </div>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                        <div><div className="text-[10px] text-slate-400">Entry</div><div>{formatPrice(pos.entryPrice, market)}</div></div>
                        <div><div className="text-[10px] text-slate-400">LTP</div><div className="font-semibold">{formatPrice(pos.currentPrice, market)}</div></div>
                        <div><div className="text-[10px] text-slate-400">SL</div><div className="text-rose-600 dark:text-rose-400">{formatPrice(pos.stopLoss, market)}</div></div>
                        <div><div className="text-[10px] text-slate-400">T1/T2</div><div>{formatPrice(pos.target1, market)}</div></div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onClosePosition(pos.id)}
                        className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600"
                      >
                        Close Position
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                    <th className="py-2.5 px-3">Contract</th>
                    <th className="py-2.5 px-2.5">Order</th>
                    <th className="py-2.5 px-2.5 text-right">Lots (Qty)</th>
                    <th className="py-2.5 px-2.5 text-right">Entry</th>
                    <th className="py-2.5 px-2.5 text-right">LTP</th>
                    <th className="py-2.5 px-2.5 text-right">SL</th>
                    <th className="py-2.5 px-2.5 text-right">T1 / T2</th>
                    <th className="py-2.5 px-2.5 text-right">Unrealized P&amp;L</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {marketOpen.map((pos) => {
                    const inst = pos.instrumentType ?? 'FUT';
                    const tag = inst === 'OPT_CE' ? 'CE' : inst === 'OPT_PE' ? 'PE' : 'FUT';
                    const lotSz = Math.max(1, pos.lotSize ?? 1);
                    const lots = lotSz > 1 ? Math.round((pos.quantity / lotSz) * 100) / 100 : (pos.lots ?? Math.max(1, Math.round(pos.quantity)));
                    return (
                    <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {pos.contractLabel || `${pos.symbol} FUT`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {pos.t1Hit
                            ? `T1 ${pos.realizedPnL >= 0 ? '+' : ''}${formatPrice(pos.realizedPnL, market)} booked · SL @ Cost`
                            : `Opened ${formatTimeShort(pos.openedAt)}`}
                          {pos.marginRequired ? ` · Mgn ${formatPrice(pos.marginRequired, market)}` : ''}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-2.5 font-bold font-mono-num whitespace-nowrap ${
                          pos.side === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pos.side} {tag}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {lots}L <span className="text-slate-500 dark:text-slate-400">({pos.quantity})</span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatPrice(pos.entryPrice, market)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                        {formatPrice(pos.currentPrice, market)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-rose-600 dark:text-rose-400">
                        {formatPrice(pos.stopLoss, market)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-600 dark:text-slate-300">
                        {formatPrice(pos.target1, market)} / {formatPrice(pos.target2, market)}
                      </td>
                      <td
                        className={`py-2.5 px-2.5 text-right font-mono-num font-bold ${
                          pos.unrealizedPnL > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : pos.unrealizedPnL < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <div>
                          {pos.unrealizedPnL >= 0 ? '+' : ''}
                          {formatPrice(pos.unrealizedPnL, market)}
                        </div>
                        {pos.t1Hit && pos.realizedPnL !== 0 && (
                          <div className="text-[10px] font-medium text-emerald-600/80 dark:text-emerald-400/80">
                            T1 {pos.realizedPnL >= 0 ? '+' : ''}{formatPrice(pos.realizedPnL, market)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onClosePosition(pos.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                        >
                          Close
                        </button>
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            )
          ) : marketClosed.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No closed F&amp;O paper trades yet. Completed SL, T1, T2, and manual exits appear here automatically.
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {marketClosed.map((t) => (
                <div key={t.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {t.contractLabel || `${t.symbol} FUT`}
                    </div>
                    <div className={`font-mono-num font-bold ${t.pnl > 0 ? 'text-emerald-600 dark:text-emerald-400' : t.pnl < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                      {t.pnl >= 0 ? '+' : ''}
                      {formatPrice(t.pnl, market)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    <span>{t.side} · {formatPrice(t.entryPrice, market)} → {formatPrice(t.exitPrice, market)}</span>
                    <span>{EXIT_REASON_LABELS[t.exitReason]} · {formatTimeShort(t.closedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <table className="w-full min-w-[780px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                  <th className="py-2.5 px-3">Closed</th>
                  <th className="py-2.5 px-2.5">Contract</th>
                  <th className="py-2.5 px-2.5">Order</th>
                  <th className="py-2.5 px-2.5 text-right">Lots (Qty)</th>
                  <th className="py-2.5 px-2.5 text-right">Entry → Exit</th>
                  <th className="py-2.5 px-2.5 text-right">P&amp;L</th>
                  <th className="py-2.5 px-3">Exit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {marketClosed.map((t) => {
                  const inst = t.instrumentType ?? 'FUT';
                  const tag = inst === 'OPT_CE' ? 'CE' : inst === 'OPT_PE' ? 'PE' : 'FUT';
                  const lotSz = Math.max(1, t.lotSize ?? 1);
                  const lots = lotSz > 1 ? Math.round((t.quantity / lotSz) * 100) / 100 : (t.lots ?? Math.max(1, Math.round(t.quantity)));
                  return (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono-num text-slate-500 dark:text-slate-400">
                      {formatTimeShort(t.closedAt)}
                    </td>
                    <td className="py-2.5 px-2.5 font-semibold text-slate-900 dark:text-slate-100">
                      {t.contractLabel || `${t.symbol} FUT`}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 font-bold font-mono-num whitespace-nowrap ${
                        t.side === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {t.side} {tag}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {lots}L <span className="text-slate-500 dark:text-slate-400">({t.quantity})</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatPrice(t.entryPrice, market)} → {formatPrice(t.exitPrice, market)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono-num font-bold whitespace-nowrap ${
                        t.pnl > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : t.pnl < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t.pnl >= 0 ? '+' : ''}
                      {formatPrice(t.pnl, market)} ({formatSignedPct(t.pnlPct)})
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {EXIT_REASON_LABELS[t.exitReason]}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
      </>
      )}
    </div>
  );
}
