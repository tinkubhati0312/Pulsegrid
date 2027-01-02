import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  ClosedPaperTrade,
  GoldIntradayPoint,
  GoldNewsResponse,
  GoldVenueCode,
  Mt5CreateOrderInput,
  Mt5StatusResponse,
  PaperPosition,
  XauUsdResponse,
} from '../types/market';
import { formatTimeShort } from '../utils/indicators';
import {
  buildXauUsdBrokerTicket,
  computeXauUsdDailyStats,
  evaluateXauUsdAutoPilot,
  exportXauUsdTradesCsv,
  isXauUsdPosition,
  type XauLotCode,
  type XauStrategyMode,
  type XauUsdAutoRules,
  type XauUsdTradePlan,
} from '../utils/xauusdAutoTrader';
import { canOpenGoldTrade, getActiveGoldExposure } from '../utils/goldGuard';
import {
  TRADEIFY_METALS_LEVERAGE,
  computeTradeifyStatus,
  type TradeifyStage,
} from '../utils/tradeifyRules';
import { GoldEntryLogicCard } from './GoldEntryLogicCard';
import { TradeifyStatusBar } from './TradeifyStatusBar';
import { XauUsdDomPanel } from './XauUsdDomPanel';

interface XauUsdAutoPilotPanelProps {
  data: XauUsdResponse | null;
  newsData: GoldNewsResponse | null;
  rules: XauUsdAutoRules;
  venue: GoldVenueCode;
  isDark?: boolean;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  onVenueChange: (venue: GoldVenueCode) => void;
  onUpdateRules: (patch: Partial<XauUsdAutoRules>) => void;
  onExecutePlan: (plan: XauUsdTradePlan) => void;
  onClosePosition: (positionId: string) => void;
  onResetXauPaper: () => void;
  onResetAllEntries?: () => void;
  onOpenGoldDesk?: () => void;
  mt5Status?: Mt5StatusResponse | null;
  onPunchMt5?: (input: Mt5CreateOrderInput) => Promise<{ ok: boolean; error?: string }>;
  onOpenMt5Tab?: () => void;
  phoneView?: boolean;
}

const EXIT_REASON_LABELS: Record<ClosedPaperTrade['exitReason'], string> = {
  SL_HIT: 'SL Hit',
  T1_HIT: 'T1 Partial',
  T2_HIT: 'T2 Target',
  MANUAL: 'Manual Close',
  BIAS_REVERSAL: 'Flip Exit',
};

function fmtUsd(val: number): string {
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface OverlayLevels {
  label: string;
  entry: number;
  stopLoss: number;
  target1: number;
  target2: number;
}

function XauTradeLevelsChart({
  candles,
  overlay,
  livePrice,
}: {
  candles: GoldIntradayPoint[];
  overlay: OverlayLevels | null;
  livePrice: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 680;
  const height = 278;
  const padL = 54;
  const padR = 108;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const points = candles.filter((c) => Number.isFinite(c.price) && c.price > 0);
  if (points.length === 0) {
    return (
      <div className="h-[278px] flex items-center justify-center text-xs text-slate-400">
        Loading live XAU/USD 5m intraday candles...
      </div>
    );
  }

  const levelValues = overlay
    ? [overlay.entry, overlay.stopLoss, overlay.target1, overlay.target2]
    : [];
  const allVals = [...points.map((p) => p.price), livePrice, ...levelValues].filter(
    (v) => Number.isFinite(v) && v > 0,
  );
  let minY = Math.min(...allVals);
  let maxY = Math.max(...allVals);
  if (maxY - minY < 1) {
    minY -= 3;
    maxY += 3;
  } else {
    const pad = (maxY - minY) * 0.12;
    minY -= pad;
    maxY += pad;
  }

  const toX = (i: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const toY = (v: number) =>
    padT + plotH - ((v - minY) / Math.max(1e-6, maxY - minY)) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(2)} ${toY(p.price).toFixed(2)}`)
    .join(' ');
  const areaPath =
    points.length > 1
      ? `${linePath} L ${toX(points.length - 1).toFixed(2)} ${(padT + plotH).toFixed(2)} L ${toX(0).toFixed(2)} ${(padT + plotH).toFixed(2)} Z`
      : '';

  const yTicks = [maxY, (maxY + minY) / 2, minY];
  const last = points[points.length - 1];
  const active = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;

  const levelSpecs = overlay
    ? [
        { key: 'SL', value: overlay.stopLoss, color: '#f43f5e', dash: '5 4' },
        { key: 'Entry', value: overlay.entry, color: '#f59e0b', dash: '2 3' },
        { key: 'T1', value: overlay.target1, color: '#10b981', dash: '5 4' },
        { key: 'T2', value: overlay.target2, color: '#0ea5e9', dash: '5 4' },
      ]
    : [];

  const sortedBadges = [...levelSpecs]
    .map((spec) => ({ ...spec, rawY: toY(spec.value), labelY: toY(spec.value) }))
    .sort((a, b) => a.rawY - b.rawY);
  for (let i = 1; i < sortedBadges.length; i += 1) {
    if (sortedBadges[i].labelY - sortedBadges[i - 1].labelY < 14) {
      sortedBadges[i].labelY = sortedBadges[i - 1].labelY + 14;
    }
  }
  for (let i = sortedBadges.length - 2; i >= 0; i -= 1) {
    const maxLabelY = padT + plotH + 4;
    if (sortedBadges[i + 1].labelY > maxLabelY) {
      sortedBadges[i + 1].labelY = maxLabelY;
    }
    if (sortedBadges[i + 1].labelY - sortedBadges[i].labelY < 14) {
      sortedBadges[i].labelY = sortedBadges[i + 1].labelY - 14;
    }
  }

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[278px] select-none"
        role="img"
        aria-label="Live XAUUSD spot 5-minute trade levels chart"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
          const clamped = Math.max(padL, Math.min(padL + plotW, relX));
          const idx = Math.round(((clamped - padL) / plotW) * (points.length - 1));
          setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="xauApFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((val, i) => {
          const y = toY(val);
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={padL + plotW}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 font-mono-num"
                fontSize="10"
              >
                {val.toFixed(0)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#xauApFill)" />}
        <path
          d={linePath}
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {sortedBadges.map((spec) => (
          <g key={spec.key} pointerEvents="none">
            <line
              x1={padL}
              x2={padL + plotW}
              y1={spec.rawY}
              y2={spec.rawY}
              stroke={spec.color}
              strokeWidth="1.25"
              strokeDasharray={spec.dash}
              opacity="0.9"
            />
            <text
              x={padL + plotW + 8}
              y={spec.labelY + 3.5}
              fill={spec.color}
              fontSize="10"
              fontWeight="600"
              className="font-mono-num"
            >
              {spec.key} ${spec.value.toFixed(1)}
            </text>
          </g>
        ))}

        {active && (
          <g pointerEvents="none">
            <line
              x1={toX(hoverIdx!)}
              x2={toX(hoverIdx!)}
              y1={padT}
              y2={padT + plotH}
              stroke="#64748b"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <circle
              cx={toX(hoverIdx!)}
              cy={toY(active.price)}
              r={4}
              fill="#f59e0b"
              stroke="#0f172a"
              strokeWidth="1.5"
            />
          </g>
        )}

        <text
          x={padL}
          y={height - 6}
          className="fill-slate-400 font-mono-num"
          fontSize="10"
          textAnchor="start"
        >
          {new Date(points[0].time * 1000).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </text>
        <text
          x={padL + plotW}
          y={height - 6}
          className="fill-slate-400 font-mono-num"
          fontSize="10"
          textAnchor="end"
        >
          {new Date(last.time * 1000).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </text>
      </svg>

      {active && (
        <div className="pointer-events-none absolute top-1 left-14 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0A101B]/95 text-[11px] font-mono-num text-slate-900 dark:text-slate-100">
          ${active.price.toFixed(2)}{' '}
          <span className="text-slate-400">
            ·{' '}
            {new Date(active.time * 1000).toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
      )}
    </div>
  );
}

export function XauUsdAutoPilotPanel({
  data,
  newsData,
  rules,
  venue,
  isDark = true,
  openPositions,
  closedTrades,
  onVenueChange,
  onUpdateRules,
  onExecutePlan,
  onClosePosition,
  onResetXauPaper,
  onResetAllEntries,
  onOpenGoldDesk,
  mt5Status = null,
  onPunchMt5,
  onOpenMt5Tab,
  phoneView = false,
}: XauUsdAutoPilotPanelProps) {
  const [showSettings, setShowSettings] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bookTab, setBookTab] = useState<'positions' | 'journal'>('positions');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [mt5Notice, setMt5Notice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [mt5BusyId, setMt5BusyId] = useState<string | null>(null);

  const xauEval = useMemo(
    () => evaluateXauUsdAutoPilot(data, newsData, rules),
    [data, newsData, rules],
  );
  const xauOpen = useMemo(
    () => openPositions.filter(isXauUsdPosition),
    [openPositions],
  );
  const xauClosed = useMemo(
    () => closedTrades.filter(isXauUsdPosition),
    [closedTrades],
  );
  const dailyStats = useMemo(
    () => computeXauUsdDailyStats(openPositions, closedTrades),
    [openPositions, closedTrades],
  );

  const spot = data?.spot ?? null;
  const tradeifyStatus = useMemo(
    () =>
      computeTradeifyStatus({
        stage: rules.tradeifyStage ?? 'phase1',
        startingBalance: rules.capital,
        openPositions: xauOpen,
        closedTrades: xauClosed,
      }),
    [rules.tradeifyStage, rules.capital, xauOpen, xauClosed],
  );
  const softDailyGuard = rules.softDailyLossGuard === true;
  const maxDailyLossUsd = (rules.capital * rules.maxDailyLossPct) / 100;
  const lossHalted =
    tradeifyStatus.ddSafetyHalted ||
    (softDailyGuard && maxDailyLossUsd > 0 && dailyStats.total <= -maxDailyLossUsd);
  const tradeCapHit =
    tradeifyStatus.consistencyDayCapHit ||
    dailyStats.tradesTaken >= Math.max(1, Math.round(rules.maxTradesPerDay));
  const weekendBlocked = rules.enforceWeekendFlat !== false && tradeifyStatus.weekendCutoff.blockNewEntries;
  const goldExposure = useMemo(
    () => getActiveGoldExposure(openPositions),
    [openPositions],
  );
  const hasAnyGoldOpen = goldExposure.count > 0;

  const biasColor =
    xauEval.bias === 'bullish'
      ? 'text-emerald-600 dark:text-emerald-400'
      : xauEval.bias === 'bearish'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

  const scorePct = Math.round(((xauEval.sentimentScore + 100) / 200) * 100);

  const handleCopy = async (plan: XauUsdTradePlan) => {
    try {
      await navigator.clipboard.writeText(buildXauUsdBrokerTicket(plan));
      setCopiedId(plan.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard denials
    }
  };

  const handleExportCsv = () => {
    if (xauClosed.length === 0) return;
    const csv = exportXauUsdTradesCsv(xauClosed);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `liquidity-observer-xauusd-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const confirmedXauPlans = useMemo(
    () => xauEval.plans.filter((p) => p.qualified),
    [xauEval.plans],
  );

  const selectedPlan = useMemo(() => {
    if (selectedPlanId) {
      const found = confirmedXauPlans.find((p) => p.id === selectedPlanId);
      if (found) return found;
    }
    return (xauEval.preferredPlan?.qualified ? xauEval.preferredPlan : null) ?? confirmedXauPlans[0] ?? null;
  }, [selectedPlanId, confirmedXauPlans, xauEval.preferredPlan]);

  const activeChartOverlay = useMemo<OverlayLevels | null>(() => {
    if (!selectedPlanId && xauOpen.length > 0) {
      const pos = xauOpen[0];
      return {
        label: `Open ${pos.contractLabel || 'XAUUSD'} (${pos.side})`,
        entry: pos.entryPrice,
        stopLoss: pos.stopLoss,
        target1: pos.target1,
        target2: pos.target2,
      };
    }
    if (!selectedPlan) return null;
    return {
      label: `${selectedPlan.title} (${selectedPlan.side})`,
      entry: selectedPlan.entryPrice,
      stopLoss: selectedPlan.stopLoss,
      target1: selectedPlan.target1,
      target2: selectedPlan.target2,
    };
  }, [selectedPlanId, xauOpen, selectedPlan]);

  const levels = xauEval.levels;

  return (
    <div className="space-y-5">
      {/* Control Banner */}
      <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Activity className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Tradeify 25K CFD · XAUUSD Auto-Pilot
            </h2>
            {spot && (
              <div className="inline-flex items-baseline gap-2 font-mono-num">
                <span className="text-sm font-bold text-amber-600 dark:text-amber-400">
                  ${spot.price.toFixed(2)}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {spot.bid.toFixed(2)} / {spot.ask.toFixed(2)} (Sprd ${spot.spread.toFixed(2)})
                </span>
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tradeify FX 2-Step Lite ($25K · Static 4% DD · 1:15 Metals) — strict confirmed-only XAU/USD entries; all other engines paused.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* FX Lot Size Switcher */}
          <div
            className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            role="group"
            aria-label="XAUUSD lot size"
          >
            {(['0.01', '0.10', '1.00'] as XauLotCode[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onUpdateRules({ lotCode: code })}
                aria-pressed={rules.lotCode === code}
                className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                  rules.lotCode === code
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {code}L
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onUpdateRules({ enabled: !rules.enabled })}
            aria-pressed={rules.enabled}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              rules.enabled
                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
            }`}
          >
            {rules.enabled ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                XAU Auto: ON
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                XAU Auto: OFF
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

          {onOpenMt5Tab && (
            <button
              type="button"
              onClick={onOpenMt5Tab}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                mt5Status?.settings.killSwitchActive
                  ? 'border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  : mt5Status?.settings.autoPunch
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-500'
              }`}
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {mt5Status?.settings.killSwitchActive
                ? 'MT5 Halted'
                : mt5Status?.settings.autoPunch
                  ? 'MT5 Auto: ON'
                  : 'MT5 Bridge'}
            </button>
          )}

          {onOpenGoldDesk && (
            <button
              type="button"
              onClick={onOpenGoldDesk}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Gold Desk
            </button>
          )}

          <button
            type="button"
            onClick={() => (onResetAllEntries ? onResetAllEntries() : onResetXauPaper())}
            title="Clear all open positions & history and reset to Tradeify $25K"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-400 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Clear All &amp; Reset
          </button>
        </div>
      </div>

      {/* Official Tradeify FX CFD 25K 2-Step Lite Rules & Live Compliance Meter */}
      <TradeifyStatusBar
        status={tradeifyStatus}
        onChangeStage={(stage: TradeifyStage) => onUpdateRules({ tradeifyStage: stage })}
        softDailyLossGuard={softDailyGuard}
        maxDailyLossPct={rules.maxDailyLossPct}
        maxSpreadUsd={rules.maxSpreadUsd ?? 0.6}
        cooldownMinutes={rules.cooldownMinutes ?? 30}
      />

      {mt5Notice && (
        <div
          className={`px-3 py-2 rounded-md border text-xs flex items-center justify-between gap-2 ${
            mt5Notice.tone === 'err'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{mt5Notice.text}</span>
          <button
            type="button"
            onClick={() => setMt5Notice(null)}
            className="text-[11px] font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Guard Banners */}
      {xauEval.macroBlackout.active && xauEval.macroBlackout.event && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Macro Event Blackout Active:</strong>{' '}
            {xauEval.macroBlackout.event.title} (
            {xauEval.macroBlackout.minutesAway !== null && xauEval.macroBlackout.minutesAway >= 0
              ? `in ${xauEval.macroBlackout.minutesAway}m`
              : 'just released'}
            ). New automated XAUUSD entries are paused to avoid spread widening.
          </span>
        </div>
      )}

      {lossHalted && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {tradeifyStatus.ddSafetyHalted ? (
              <>
                <strong>Tradeify Static 4% DD Guard Active.</strong> Live equity ${tradeifyStatus.equity.toFixed(2)} reached safety halt ${tradeifyStatus.safetyFloor.toFixed(2)} (hard floor ${tradeifyStatus.staticFloor.toFixed(2)}).
              </>
            ) : (
              <>
                <strong>Soft Daily Loss Guard Hit ({rules.maxDailyLossPct}% / ${maxDailyLossUsd.toFixed(0)}).</strong> Official Tradeify 2-Step Lite daily limit is None — this optional guard protects your $1,000 static floor.
              </>
            )}
          </span>
        </div>
      )}

      {!lossHalted && tradeCapHit && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Daily XAUUSD trade limit reached ({dailyStats.tradesTaken} / {rules.maxTradesPerDay}).</strong> New entries locked for today.
          </span>
        </div>
      )}

      {hasAnyGoldOpen && (
        <div
          role="status"
          className="p-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>One-Direction Gold Lock Active:</strong> {goldExposure.summaryLabel}. Simultaneous opposing BUY &amp; SELL or duplicate entries across XAUUSD Spot and GC=F Futures are blocked until closed.
          </span>
        </div>
      )}

      {xauEval.domDivergence && (
        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/5 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Order Book Divergence:</strong> {xauEval.domDivergence}
          </span>
        </div>
      )}

      {/* Rules Drawer */}
      {showSettings && (
        <section
          aria-label="XAUUSD Auto-Pilot settings"
          className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Tradeify FX 25K 2-Step Lite · Risk &amp; Anti-Noise Rules
            </h3>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.strictConfluenceOnly !== false}
                  onChange={(e) => onUpdateRules({ strictConfluenceOnly: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-amber-500 focus:ring-amber-500"
                />
                Strict 5/5 confluence (Macro+DXY+DOM+Spread)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.enforceWeekendFlat !== false}
                  onChange={(e) => onUpdateRules({ enforceWeekendFlat: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-amber-500 focus:ring-amber-500"
                />
                Friday auto-flat (no weekend hold)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={softDailyGuard}
                  onChange={(e) => onUpdateRules({ softDailyLossGuard: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Optional soft daily stop (Rule: No limit)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.exitOnMacroFlip}
                  onChange={(e) => onUpdateRules({ exitOnMacroFlip: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Exit on DXY + US10Y flip
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Strategy</span>
              <select
                value={rules.strategyMode === 'dom_scalp' ? 'auto' : rules.strategyMode}
                onChange={(e) =>
                  onUpdateRules({ strategyMode: e.target.value as XauStrategyMode })
                }
                className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="auto">Auto (Intraday &amp; Swing)</option>
                <option value="pullback">Pullback Only</option>
                <option value="breakout">Breakout Only</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Capital ($)</span>
              <input
                type="number"
                min={500}
                step={500}
                value={rules.capital}
                onChange={(e) =>
                  onUpdateRules({ capital: Math.max(500, Number(e.target.value) || 10000) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Leverage</span>
              <select
                value={rules.leverage}
                onChange={(e) =>
                  onUpdateRules({ leverage: Number(e.target.value) || TRADEIFY_METALS_LEVERAGE })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value={15}>1:15 (Tradeify Metals)</option>
                <option value={20}>1:20</option>
                <option value={30}>1:30 (Indices)</option>
                <option value={50}>1:50</option>
                <option value={100}>1:100 (Forex)</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Risk %</span>
              <input
                type="number"
                min={0.25}
                max={3}
                step={0.25}
                value={rules.riskPerTradePct}
                onChange={(e) =>
                  onUpdateRules({
                    riskPerTradePct: Math.min(5, Math.max(0.1, Number(e.target.value) || 1)),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max / Day</span>
              <input
                type="number"
                min={1}
                max={12}
                step={1}
                value={rules.maxTradesPerDay}
                onChange={(e) =>
                  onUpdateRules({
                    maxTradesPerDay: Math.min(12, Math.max(1, Math.round(Number(e.target.value) || 4))),
                  })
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
                  onUpdateRules({
                    maxDailyLossPct: Math.min(15, Math.max(0.5, Number(e.target.value) || 2)),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">DOM Surge %</span>
              <input
                type="number"
                min={54}
                max={80}
                step={2}
                value={rules.domTriggerPct}
                onChange={(e) =>
                  onUpdateRules({
                    domTriggerPct: Math.min(85, Math.max(52, Math.round(Number(e.target.value) || 60))),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Event Guard (m)</span>
              <input
                type="number"
                min={rules.tradeifyStage === 'funded' ? 5 : 0}
                max={120}
                step={5}
                value={rules.eventBlackoutMin}
                onChange={(e) =>
                  onUpdateRules({
                    eventBlackoutMin: Math.min(
                      180,
                      Math.max(
                        rules.tradeifyStage === 'funded' ? 5 : 0,
                        Math.round(Number(e.target.value) || 0),
                      ),
                    ),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Min Macro Score</span>
              <input
                type="number"
                min={15}
                max={75}
                step={5}
                value={rules.minSentimentScore}
                onChange={(e) =>
                  onUpdateRules({
                    minSentimentScore: Math.min(80, Math.max(10, Math.round(Number(e.target.value) || 25))),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max Spread ($)</span>
              <input
                type="number"
                min={0.2}
                max={3}
                step={0.1}
                value={rules.maxSpreadUsd ?? 0.6}
                onChange={(e) =>
                  onUpdateRules({
                    maxSpreadUsd: Math.min(5, Math.max(0.1, Number(e.target.value) || 0.6)),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Cooldown (min)</span>
              <input
                type="number"
                min={5}
                max={240}
                step={5}
                value={rules.cooldownMinutes ?? 30}
                onChange={(e) =>
                  onUpdateRules({
                    cooldownMinutes: Math.min(240, Math.max(5, Math.round(Number(e.target.value) || 30))),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Program Stage</span>
              <select
                value={rules.tradeifyStage ?? 'phase1'}
                onChange={(e) => onUpdateRules({ tradeifyStage: e.target.value as TradeifyStage })}
                className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="phase1">Phase 1 (5% / $1.25K)</option>
                <option value="phase2">Phase 2 (5% / $1.25K)</option>
                <option value="funded">Funded (Daily Payout)</option>
              </select>
            </label>
          </div>
        </section>
      )}

      {/* Row 1: Spot Bias & Spreads | Account Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section
          aria-label="XAUUSD macro bias and spread tiers"
          className="lg:col-span-7 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Step 1 · XAUUSD Spot Bias &amp; Institutional Spreads
              </div>
              <div className={`mt-1 flex items-center gap-2 text-xl font-bold font-mono-num ${biasColor}`}>
                {xauEval.bias === 'bullish' && <ArrowUpRight className="w-5 h-5" aria-hidden="true" />}
                {xauEval.bias === 'bearish' && <ArrowDownRight className="w-5 h-5" aria-hidden="true" />}
                {xauEval.bias === 'neutral' && <AlertTriangle className="w-5 h-5" aria-hidden="true" />}
                <span className="uppercase">{xauEval.bias}</span>
                <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                  ({xauEval.sentimentScore > 0 ? `+${xauEval.sentimentScore}` : xauEval.sentimentScore} / 100)
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Spot vs GC=F Basis</div>
              <div className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {xauEval.basisVsFutures !== null
                  ? `${xauEval.basisVsFutures >= 0 ? '+' : '-'}$${Math.abs(xauEval.basisVsFutures).toFixed(2)}`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="relative h-2 w-full rounded-sm bg-gradient-to-r from-rose-500/80 via-slate-300 dark:via-slate-700 to-emerald-500/80">
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-4 rounded-sm bg-slate-900 dark:bg-white border border-white dark:border-slate-900 transition-all duration-300"
                style={{ left: `${scorePct}%` }}
                aria-hidden="true"
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono-num text-slate-400 dark:text-slate-500">
              <span>-100 Bearish</span>
              <span>0 Neutral</span>
              <span>+100 Bullish</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-[11px]">
            <div className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-slate-500 dark:text-slate-400">DXY / US10Y</div>
              <div className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {xauEval.dxy ? `${xauEval.dxy.changePct >= 0 ? '+' : ''}${xauEval.dxy.changePct.toFixed(2)}%` : '—'} ·{' '}
                {xauEval.us10y ? `${xauEval.us10y.changePct >= 0 ? '+' : ''}${xauEval.us10y.changePct.toFixed(2)}%` : '—'}
              </div>
              <div className="text-[10px] text-slate-400">Inverse macro pair</div>
            </div>

            <div className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-slate-500 dark:text-slate-400">5m Shelf Zone</div>
              <div className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {levels ? `$${levels.shelfLow.toFixed(1)}–$${levels.shelfHigh.toFixed(1)}` : '—'}
              </div>
              <div className="text-[10px] text-slate-400">
                {levels ? `Avg 5m: $${levels.avg5mMove.toFixed(2)}` : 'Loading...'}
              </div>
            </div>

            <div className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-slate-500 dark:text-slate-400">Day Range</div>
              <div className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {spot ? `$${spot.dayLow.toFixed(1)}–$${spot.dayHigh.toFixed(1)}` : '—'}
              </div>
              <div className="text-[10px] text-slate-400">
                {spot && spot.volume24hOz > 0
                  ? `24h Vol: ${spot.volume24hOz.toLocaleString('en-US')} oz`
                  : 'Spot 24h'}
              </div>
            </div>

            <div className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-slate-500 dark:text-slate-400">Best Tier (SQ)</div>
              <div className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {spot?.profiles[0]
                  ? `${spot.profiles[0].profile.toUpperCase()} $${spot.profiles[0].spread.toFixed(2)}`
                  : spot
                    ? `$${spot.spread.toFixed(2)}`
                    : '—'}
              </div>
              <div className="text-[10px] text-slate-400 font-mono-num">
                {spot?.profiles.length
                  ? spot.profiles
                      .slice(1, 3)
                      .map((p) => `${p.profile[0].toUpperCase()}: $${p.spread.toFixed(2)}`)
                      .join(' · ')
                  : 'Live BBO'}
              </div>
            </div>
          </div>
        </section>

        <section
          aria-label="XAUUSD paper account summary"
          className="lg:col-span-5 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Step 2 · Spot FX Account &amp; Risk Guard
            </span>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              1:{rules.leverage} · {rules.lotCode} lot
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">FX Capital</div>
              <div className="mt-0.5 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                ${rules.capital.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Risk {rules.riskPerTradePct}% (${Math.round((rules.capital * rules.riskPerTradePct) / 100)})
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Today XAU P&amp;L</div>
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
                {fmtUsd(dailyStats.total)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Real {dailyStats.realized >= 0 ? '+' : ''}{dailyStats.realized.toFixed(0)} · Open {dailyStats.unrealized >= 0 ? '+' : ''}{dailyStats.unrealized.toFixed(0)}
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">XAU Trades Today</div>
              <div className="mt-0.5 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {dailyStats.tradesTaken} / {rules.maxTradesPerDay}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                {dailyStats.openCount} open · {dailyStats.winRate}% win
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Next High-Impact</div>
              <div className="mt-0.5 text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {xauEval.nextHighImpact ? xauEval.nextHighImpact.event.title : 'Clear Calendar'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                {xauEval.nextHighImpact
                  ? xauEval.nextHighImpact.minutesAway > 120
                    ? `In ~${Math.round(xauEval.nextHighImpact.minutesAway / 60)}h`
                    : `${xauEval.nextHighImpact.minutesAway}m away`
                  : 'No USD blackout'}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Row 2: Live XAU/USD 5m Chart (7/12) | Live 10-Layer DOM Ladder (5/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <section
          aria-label="Live XAUUSD trade levels chart"
          className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-4 flex flex-col justify-between"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Live XAU/USD 5m Levels · {activeChartOverlay ? activeChartOverlay.label : 'Preview'}
              </h3>
              <p className="text-[11px] text-slate-400">
                Select any setup below to overlay Entry, SL, T1, and T2 on live spot flow.
              </p>
            </div>
            {confirmedXauPlans.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {xauOpen.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPlanId(null)}
                    className={`px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap ${
                      selectedPlanId === null
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500'
                    }`}
                  >
                    Open Trade
                  </button>
                )}
                {confirmedXauPlans.map((p) => {
                  const isSelected =
                    (selectedPlanId !== null && selectedPlanId === p.id) ||
                    (selectedPlanId === null && xauOpen.length === 0 && selectedPlan?.id === p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlanId(p.id)}
                      className={`px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap ${
                        isSelected
                          ? 'bg-slate-900 border-slate-900 text-white dark:bg-amber-600 dark:border-amber-600'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500'
                      }`}
                    >
                      {p.kind === 'PULLBACK'
                        ? 'Pullback'
                        : p.kind === 'BREAKOUT'
                          ? p.side === 'SELL'
                            ? 'Breakdown'
                            : 'Breakout'
                          : 'DOM Scalp'}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <XauTradeLevelsChart
            candles={data?.candles ?? []}
            overlay={activeChartOverlay}
            livePrice={spot?.price ?? 0}
          />
          {spot && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono-num text-slate-400">
              <span>
                Open {spot.open24h.toFixed(2)} · H ${spot.dayHigh.toFixed(2)} · L ${spot.dayLow.toFixed(2)}
              </span>
              <span>
                Source: {spot.source === 'swissquote' ? 'Swissquote FX BBO' : 'OKX XAU Perp'}
              </span>
            </div>
          )}
        </section>

        <div className="xl:col-span-5">
          <XauUsdDomPanel
            orderBook={data?.orderBook ?? null}
            venue={venue}
            onVenueChange={onVenueChange}
            isDark={isDark}
            compact
            loading={!data}
          />
        </div>
      </div>

      {/* Explained Entry Logic Card */}
      {selectedPlan && (
        <GoldEntryLogicCard
          title={selectedPlan.explanationTitle}
          summary={selectedPlan.explanationSummary}
          side={selectedPlan.side}
          qualified={selectedPlan.qualified}
          steps={selectedPlan.explanationSteps}
          exposure={goldExposure}
          activePosition={!selectedPlanId && xauOpen.length > 0 ? xauOpen[0] : null}
        />
      )}

      {/* Row 3: Automated XAUUSD Trade Setups */}
      <section
        aria-label="Automated XAUUSD trade setups"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Step 3 · Automated XAUUSD Setups ({rules.lotCode} Standard Lot)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pullback, Day High/Low Breakout, and 10-Layer DOM Imbalance Scalp with wall-anchored SL, T1 (50% + Cost SL), and T2.
            </p>
          </div>
          <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
            Active Mode:{' '}
            <strong className="uppercase text-slate-800 dark:text-slate-200">
              {rules.strategyMode.replace('_', ' ')}
            </strong>
          </span>
        </div>

        {confirmedXauPlans.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {xauEval.plans.length === 0
              ? 'Connecting to live Swissquote XAU/USD & OKX 10-layer DOM feed...'
              : 'No confirmed XAU/USD setup right now — setups appear automatically only when all rules and live DOM align.'}
          </div>
        ) : phoneView ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {confirmedXauPlans.map((plan) => {
              const entryGate = canOpenGoldTrade(openPositions, plan.side);
              const canEnter =
                entryGate.allowed &&
                !lossHalted &&
                !tradeCapHit &&
                !weekendBlocked &&
                !xauEval.macroBlackout.active;
              const sideCls =
                plan.side === 'BUY'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400';

              return (
                <div
                  key={plan.id}
                  onClick={() => setSelectedPlanId(plan.id)}
                  className={`p-3.5 space-y-2.5 cursor-pointer ${
                    selectedPlan?.id === plan.id && !(selectedPlanId === null && xauOpen.length > 0)
                      ? 'bg-amber-50/70 dark:bg-amber-500/10'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {plan.title}
                        </span>
                        <span className={`text-xs font-bold font-mono-num ${sideCls}`}>
                          {plan.side} XAU
                        </span>
                        {plan.qualified && (
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                            Triggered
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {plan.subtitle} · {(plan.quantity / 100).toFixed(2)}L ({plan.quantity} oz) · Risk ${plan.riskAmount.toFixed(0)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                    <div>
                      <div className="text-[10px] text-slate-400">Entry</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">${plan.entryPrice.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">SL</div>
                      <div className="font-semibold text-rose-600 dark:text-rose-400">${plan.stopLoss.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">T1 ({plan.rrT1}R)</div>
                      <div className="font-semibold text-emerald-600 dark:text-emerald-400">${plan.target1.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">T2 ({plan.rrT2}R)</div>
                      <div className="font-semibold text-slate-700 dark:text-slate-200">${plan.target2.toFixed(2)}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px]">
                    {plan.checks.map((chk) => (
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

                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {plan.reason}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onExecutePlan(plan);
                      }}
                      disabled={!canEnter}
                      className={`flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                        !canEnter
                          ? 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                          : plan.side === 'BUY'
                            ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                            : 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                      }`}
                    >
                      {hasAnyGoldOpen
                        ? goldExposure.activeSide && goldExposure.activeSide !== plan.side
                          ? `Locked (${goldExposure.activeSide})`
                          : 'Open'
                        : `Paper ${plan.side}`}
                    </button>
                    {onPunchMt5 && (
                      <button
                        type="button"
                        disabled={
                          mt5BusyId === plan.id ||
                          Boolean(mt5Status?.settings.killSwitchActive) ||
                          (hasAnyGoldOpen && goldExposure.activeSide !== plan.side)
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          void (async () => {
                            setMt5BusyId(plan.id);
                            setMt5Notice(null);
                            const lots = Math.max(0.01, Math.round((plan.quantity / 100) * 100) / 100);
                            const res = await onPunchMt5({
                              action: plan.side,
                              symbol: 'XAUUSD',
                              lots,
                              entryPrice: plan.entryPrice,
                              stopLoss: plan.stopLoss,
                              target: plan.target2,
                              spreadUsd: spot?.spread,
                              comment: `PG_${plan.id}`.slice(0, 31),
                              source: 'manual',
                            });
                            setMt5BusyId(null);
                            if (res.ok) {
                              const modeLabel =
                                mt5Status?.settings.executionMode === 'dry_run'
                                  ? 'Dry-Run'
                                  : 'MT5 Queue';
                              setMt5Notice({
                                tone: 'ok',
                                text: `${modeLabel}: ${plan.side} XAUUSD ${lots.toFixed(2)}L (SL $${plan.stopLoss.toFixed(2)}, TP $${plan.target2.toFixed(2)}).`,
                              });
                            } else {
                              setMt5Notice({
                                tone: 'err',
                                text: res.error ?? 'MT5 order rejected.',
                              });
                            }
                          })();
                        }}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-md border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 disabled:opacity-45 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        {mt5BusyId === plan.id ? '...' : 'MT5'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleCopy(plan);
                      }}
                      aria-label={`Copy broker ticket for ${plan.title}`}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      {copiedId === plan.id ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <ClipboardCopy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full min-w-[960px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                  <th className="py-2.5 px-3">Setup / Volume</th>
                  <th className="py-2.5 px-2.5">Side</th>
                  <th className="py-2.5 px-2.5 text-right">Entry Zone</th>
                  <th className="py-2.5 px-2.5 text-right">Stop Loss</th>
                  <th className="py-2.5 px-2.5 text-right">T1 / T2</th>
                  <th className="py-2.5 px-2.5 text-right">Size · Risk</th>
                  <th className="py-2.5 px-3">Checks (5 Rules)</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {confirmedXauPlans.map((plan) => {
                  const entryGate = canOpenGoldTrade(openPositions, plan.side);
                  const canEnter =
                    entryGate.allowed &&
                    !lossHalted &&
                    !tradeCapHit &&
                    !weekendBlocked &&
                    !xauEval.macroBlackout.active;
                  const sideCls =
                    plan.side === 'BUY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400';

                  return (
                    <tr
                      key={plan.id}
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                        selectedPlan?.id === plan.id && !(selectedPlanId === null && xauOpen.length > 0)
                          ? 'bg-amber-50/60 dark:bg-amber-500/10'
                          : plan.qualified
                            ? 'bg-amber-50/30 dark:bg-amber-500/5'
                            : ''
                      }`}
                    >
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {plan.title}
                          </span>
                          {plan.qualified && (
                            <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                              Triggered
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {plan.subtitle} · {plan.contractLabel}
                        </div>
                      </td>

                      <td className={`py-3 px-2.5 font-bold font-mono-num whitespace-nowrap ${sideCls}`}>
                        {plan.side} XAU
                      </td>

                      <td className="py-3 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          ${plan.entryPrice.toFixed(2)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          ${plan.entryMin.toFixed(2)}–${plan.entryMax.toFixed(2)}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-rose-600 dark:text-rose-400">
                          ${plan.stopLoss.toFixed(2)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          -${plan.riskPerOz.toFixed(2)}/oz
                        </div>
                      </td>

                      <td className="py-3 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          ${plan.target1.toFixed(2)}{' '}
                          <span className="text-[10px] font-normal text-slate-400">
                            ({plan.rrT1}R)
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          ${plan.target2.toFixed(2)}{' '}
                          <span className="text-[10px] text-slate-400">({plan.rrT2}R)</span>
                        </div>
                      </td>

                      <td className="py-3 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {(plan.quantity / 100).toFixed(2)}L ({plan.quantity} oz)
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          Risk ${plan.riskAmount.toFixed(0)} · Mgn ${plan.marginRequired.toLocaleString('en-US')}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {plan.checks.map((chk) => (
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
                        <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          {plan.reason}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onExecutePlan(plan);
                            }}
                            disabled={!canEnter}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors whitespace-nowrap ${
                              !canEnter
                                ? 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                                : plan.side === 'BUY'
                                  ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                  : 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                            }`}
                          >
                            {hasAnyGoldOpen
                              ? goldExposure.activeSide && goldExposure.activeSide !== plan.side
                                ? `Locked (${goldExposure.activeSide})`
                                : 'Open'
                              : `Paper ${plan.side}`}
                          </button>
                          {onPunchMt5 && (
                            <button
                              type="button"
                              disabled={
                                mt5BusyId === plan.id ||
                                Boolean(mt5Status?.settings.killSwitchActive) ||
                                (hasAnyGoldOpen && goldExposure.activeSide !== plan.side)
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                void (async () => {
                                  setMt5BusyId(plan.id);
                                  setMt5Notice(null);
                                  const lots = Math.max(0.01, Math.round((plan.quantity / 100) * 100) / 100);
                                  const res = await onPunchMt5({
                                    action: plan.side,
                                    symbol: 'XAUUSD',
                                    lots,
                                    entryPrice: plan.entryPrice,
                                    stopLoss: plan.stopLoss,
                                    target: plan.target2,
                                    spreadUsd: spot?.spread,
                                    comment: `PG_${plan.id}`.slice(0, 31),
                                    source: 'manual',
                                  });
                                  setMt5BusyId(null);
                                  if (res.ok) {
                                    const modeLabel =
                                      mt5Status?.settings.executionMode === 'dry_run'
                                        ? 'Dry-Run'
                                        : 'MT5 Queue';
                                    setMt5Notice({
                                      tone: 'ok',
                                      text: `${modeLabel}: ${plan.side} XAUUSD ${lots.toFixed(2)}L (SL $${plan.stopLoss.toFixed(2)}, TP $${plan.target2.toFixed(2)}).`,
                                    });
                                  } else {
                                    setMt5Notice({
                                      tone: 'err',
                                      text: res.error ?? 'MT5 order rejected.',
                                    });
                                  }
                                })();
                              }}
                              title="Punch this setup to MetaTrader 5 bridge"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 disabled:opacity-45 whitespace-nowrap"
                            >
                              <Send className="w-3 h-3" aria-hidden="true" />
                              {mt5BusyId === plan.id ? '...' : 'MT5'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopy(plan);
                            }}
                            title="Copy XAUUSD broker ticket"
                            aria-label={`Copy broker ticket for ${plan.title}`}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                          >
                            {copiedId === plan.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <ClipboardCopy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Row 4: Open XAUUSD Positions & Trade Journal */}
      <section
        aria-label="XAUUSD positions and trade journal"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setBookTab('positions')}
              className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors whitespace-nowrap ${
                bookTab === 'positions'
                  ? 'border-amber-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Open XAUUSD Positions ({xauOpen.length})
            </button>
            <button
              type="button"
              onClick={() => setBookTab('journal')}
              className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors whitespace-nowrap ${
                bookTab === 'journal'
                  ? 'border-amber-500 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              XAUUSD Journal ({xauClosed.length})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Step 4 · Live XAU/USD SL / T1 (50% + Cost SL) / T2 &amp; Flip Monitoring
            </span>
            {bookTab === 'journal' && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={xauClosed.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Download className="w-3 h-3" aria-hidden="true" />
                Export CSV
              </button>
            )}
          </div>
        </div>

        <div className={phoneView ? '' : 'overflow-x-auto grid-scroll'}>
          {bookTab === 'positions' ? (
            xauOpen.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No open XAUUSD positions. Click <strong>Paper BUY / SELL</strong> on a setup above or turn <strong>XAU Auto: ON</strong> to automate entries.
              </div>
            ) : phoneView ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {xauOpen.map((pos) => (
                  <div key={pos.id} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {pos.contractLabel || `XAUUSD ${(pos.quantity / 100).toFixed(2)} Lot`}
                        </div>
                        <div className={`font-bold font-mono-num text-[11px] ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {pos.side} XAU · {pos.t1Hit ? 'SL @ Cost' : formatTimeShort(pos.openedAt)}
                        </div>
                      </div>
                      <div className={`text-right font-mono-num font-bold text-sm ${pos.unrealizedPnL > 0 ? 'text-emerald-600 dark:text-emerald-400' : pos.unrealizedPnL < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                        {pos.unrealizedPnL >= 0 ? '+' : ''}
                        {fmtUsd(pos.unrealizedPnL)}
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                      <div><div className="text-[10px] text-slate-400">Entry</div><div>${pos.entryPrice.toFixed(2)}</div></div>
                      <div><div className="text-[10px] text-slate-400">Spot</div><div className="font-semibold text-amber-600 dark:text-amber-400">${pos.currentPrice.toFixed(2)}</div></div>
                      <div><div className="text-[10px] text-slate-400">SL</div><div className="text-rose-600 dark:text-rose-400">${pos.stopLoss.toFixed(2)}</div></div>
                      <div><div className="text-[10px] text-slate-400">T1/T2</div><div>${pos.target1.toFixed(2)}</div></div>
                    </div>
                    {pos.reason && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        <strong className="text-amber-600 dark:text-amber-400">Logic: </strong>
                        {pos.reason}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      {onPunchMt5 && (
                        <button
                          type="button"
                          onClick={() => {
                            void (async () => {
                              const res = await onPunchMt5({
                                action: 'CLOSE',
                                symbol: 'XAUUSD',
                                positionRef: pos.id,
                                comment: 'PG_CLOSE_POS',
                                source: 'manual',
                              });
                              setMt5Notice(
                                res.ok
                                  ? { tone: 'ok', text: 'MT5 CLOSE command sent.' }
                                  : { tone: 'err', text: res.error ?? 'MT5 close rejected.' },
                              );
                            })();
                          }}
                          className="flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
                        >
                          Close MT5
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onClosePosition(pos.id)}
                        className="flex-1 min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600"
                      >
                        Close Paper
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                    <th className="py-2.5 px-3">Volume</th>
                    <th className="py-2.5 px-2.5">Side</th>
                    <th className="py-2.5 px-2.5 text-right">Entry</th>
                    <th className="py-2.5 px-2.5 text-right">Live Spot</th>
                    <th className="py-2.5 px-2.5 text-right">SL</th>
                    <th className="py-2.5 px-2.5 text-right">T1 / T2</th>
                    <th className="py-2.5 px-2.5 text-right">Unrealized P&amp;L</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {xauOpen.map((pos) => (
                    <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {pos.contractLabel || `XAUUSD ${(pos.quantity / 100).toFixed(2)} Lot`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {pos.t1Hit
                            ? `T1 ${pos.realizedPnL >= 0 ? '+' : ''}${fmtUsd(pos.realizedPnL)} booked · SL @ Cost`
                            : `Opened ${formatTimeShort(pos.openedAt)}`}
                          {pos.counterTrend ? ' · DOM Scalp' : ''}
                        </div>
                        {pos.reason && (
                          <div className="mt-1 text-[10.5px] leading-snug text-slate-600 dark:text-slate-300 max-w-[340px]">
                            <span className="font-semibold text-amber-600 dark:text-amber-400">Logic: </span>
                            {pos.reason}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-2.5 font-bold font-mono-num whitespace-nowrap ${
                          pos.side === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pos.side} XAU
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        ${pos.entryPrice.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num font-semibold text-amber-600 dark:text-amber-400">
                        ${pos.currentPrice.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-rose-600 dark:text-rose-400">
                        ${pos.stopLoss.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-600 dark:text-slate-300">
                        ${pos.target1.toFixed(2)} / ${pos.target2.toFixed(2)}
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
                          {fmtUsd(pos.unrealizedPnL)}
                        </div>
                        {pos.t1Hit && pos.realizedPnL !== 0 && (
                          <div className="text-[10px] font-medium text-emerald-600/80 dark:text-emerald-400/80">
                            T1 {pos.realizedPnL >= 0 ? '+' : ''}{fmtUsd(pos.realizedPnL)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onPunchMt5 && (
                            <button
                              type="button"
                              onClick={() => {
                                void (async () => {
                                  const res = await onPunchMt5({
                                    action: 'CLOSE',
                                    symbol: 'XAUUSD',
                                    positionRef: pos.id,
                                    comment: 'PG_CLOSE_POS',
                                    source: 'manual',
                                  });
                                  setMt5Notice(
                                    res.ok
                                      ? { tone: 'ok', text: 'MT5 CLOSE command sent.' }
                                      : { tone: 'err', text: res.error ?? 'MT5 close rejected.' },
                                  );
                                })();
                              }}
                              className="px-2 py-1 text-[11px] font-semibold rounded border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors"
                            >
                              Close MT5
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onClosePosition(pos.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                          >
                            Close
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : xauClosed.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No closed XAUUSD trades yet. Completed SL, T1, T2, Flip, and manual exits appear here automatically.
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {xauClosed.map((t) => (
                <div key={t.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {t.contractLabel || `XAUUSD ${(t.quantity / 100).toFixed(2)} Lot`}
                    </div>
                    <div className={`font-mono-num font-bold ${t.pnl > 0 ? 'text-emerald-600 dark:text-emerald-400' : t.pnl < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                      {t.pnl >= 0 ? '+' : ''}
                      {fmtUsd(t.pnl)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    <span>{t.side} XAU · ${t.entryPrice.toFixed(2)} → ${t.exitPrice.toFixed(2)}</span>
                    <span>{EXIT_REASON_LABELS[t.exitReason]} · {formatTimeShort(t.closedAt)}</span>
                  </div>
                  {t.note && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {t.note}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <table className="w-full min-w-[780px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                  <th className="py-2.5 px-3">Closed</th>
                  <th className="py-2.5 px-2.5">Volume</th>
                  <th className="py-2.5 px-2.5">Side</th>
                  <th className="py-2.5 px-2.5 text-right">Ounces</th>
                  <th className="py-2.5 px-2.5 text-right">Entry → Exit</th>
                  <th className="py-2.5 px-2.5 text-right">P&amp;L</th>
                  <th className="py-2.5 px-3">Exit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {xauClosed.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono-num text-slate-500 dark:text-slate-400">
                      {formatTimeShort(t.closedAt)}
                    </td>
                    <td className="py-2.5 px-2.5 font-semibold text-slate-900 dark:text-slate-100">
                      {t.contractLabel || `XAUUSD ${(t.quantity / 100).toFixed(2)} Lot`}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 font-bold font-mono-num whitespace-nowrap ${
                        t.side === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {t.side} XAU
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num">
                      {t.quantity} oz
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                      ${t.entryPrice.toFixed(2)} → ${t.exitPrice.toFixed(2)}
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
                      {fmtUsd(t.pnl)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-[280px]">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {EXIT_REASON_LABELS[t.exitReason]}
                      </div>
                      {t.note && (
                        <div className="mt-0.5 text-[10.5px] leading-snug text-slate-500 dark:text-slate-400">
                          {t.note}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
