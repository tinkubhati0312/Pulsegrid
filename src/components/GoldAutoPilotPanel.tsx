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
  GoldDeskResponse,
  GoldIntradayPoint,
  GoldNewsResponse,
  Mt5CreateOrderInput,
  Mt5StatusResponse,
  PaperPosition,
} from '../types/market';
import {
  buildGoldBrokerTicket,
  computeGoldDailyStats,
  evaluateGoldAutoPilot,
  exportGoldTradesCsv,
  isGoldFuturesPosition,
  type GoldAutoRules,
  type GoldContractCode,
  type GoldStrategyMode,
  type GoldTradePlan,
} from '../utils/goldAutoTrader';
import { canOpenGoldTrade, getActiveGoldExposure } from '../utils/goldGuard';
import { formatTimeShort } from '../utils/indicators';
import { GoldEntryLogicCard } from './GoldEntryLogicCard';

interface GoldAutoPilotPanelProps {
  desk: GoldDeskResponse | null;
  newsData: GoldNewsResponse | null;
  rules: GoldAutoRules;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  onUpdateRules: (patch: Partial<GoldAutoRules>) => void;
  onExecutePlan: (plan: GoldTradePlan) => void;
  onClosePosition: (positionId: string) => void;
  onResetGoldPaper: () => void;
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
  BIAS_REVERSAL: 'Macro Flip',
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
  side: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  target1: number;
  target2: number;
}

function GoldTradeLevelsChart({
  candles,
  overlay,
  livePrice,
}: {
  candles: GoldIntradayPoint[];
  overlay: OverlayLevels | null;
  livePrice: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 920;
  const height = 210;
  const padL = 58;
  const padR = 112;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const points = candles.filter((c) => Number.isFinite(c.price) && c.price > 0);
  if (points.length === 0) {
    return (
      <div className="h-[210px] flex items-center justify-center text-xs text-slate-400">
        Loading COMEX GC=F 5m curve for trade level overlay...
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

  // Prevent right-side badge collisions by nudging labels at least 14px apart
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
        className="w-full h-[210px] select-none"
        role="img"
        aria-label="COMEX Gold futures trade levels chart"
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
          <linearGradient id="goldApFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.01" />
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

        {areaPath && <path d={areaPath} fill="url(#goldApFill)" />}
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
              fontSize="10.5"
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
        <div className="pointer-events-none absolute top-1 left-16 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0A101B]/95 text-[11px] font-mono-num text-slate-900 dark:text-slate-100">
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

export function GoldAutoPilotPanel({
  desk,
  newsData,
  rules,
  openPositions,
  closedTrades,
  onUpdateRules,
  onExecutePlan,
  onClosePosition,
  onResetGoldPaper,
  onOpenGoldDesk,
  mt5Status = null,
  onPunchMt5,
  onOpenMt5Tab,
  phoneView = false,
}: GoldAutoPilotPanelProps) {
  const [showSettings, setShowSettings] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bookTab, setBookTab] = useState<'positions' | 'journal'>('positions');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [mt5Notice, setMt5Notice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [mt5BusyId, setMt5BusyId] = useState<string | null>(null);

  const goldEval = useMemo(
    () => evaluateGoldAutoPilot(desk, newsData, rules),
    [desk, newsData, rules],
  );
  const goldOpen = useMemo(
    () => openPositions.filter(isGoldFuturesPosition),
    [openPositions],
  );
  const goldClosed = useMemo(
    () => closedTrades.filter(isGoldFuturesPosition),
    [closedTrades],
  );
  const dailyStats = useMemo(
    () => computeGoldDailyStats(openPositions, closedTrades),
    [openPositions, closedTrades],
  );

  const maxDailyLossUsd = (rules.capital * rules.maxDailyLossPct) / 100;
  const lossHalted = maxDailyLossUsd > 0 && dailyStats.total <= -maxDailyLossUsd;
  const tradeCapHit = dailyStats.tradesTaken >= Math.max(1, Math.round(rules.maxTradesPerDay));
  const goldExposure = useMemo(
    () => getActiveGoldExposure(openPositions),
    [openPositions],
  );
  const hasAnyGoldOpen = goldExposure.count > 0;

  const biasColor =
    goldEval.bias === 'bullish'
      ? 'text-emerald-600 dark:text-emerald-400'
      : goldEval.bias === 'bearish'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

  const scorePct = Math.round(((goldEval.sentimentScore + 100) / 200) * 100);

  const handleCopy = async (plan: GoldTradePlan) => {
    try {
      await navigator.clipboard.writeText(buildGoldBrokerTicket(plan));
      setCopiedId(plan.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard denials
    }
  };

  const handleExportCsv = () => {
    if (goldClosed.length === 0) return;
    const csv = exportGoldTradesCsv(goldClosed);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `liquidity-observer-gold-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const confirmedGoldPlans = useMemo(
    () => goldEval.plans.filter((p) => p.qualified),
    [goldEval.plans],
  );

  const selectedPlan = useMemo(() => {
    if (selectedPlanId) {
      const found = confirmedGoldPlans.find((p) => p.id === selectedPlanId);
      if (found) return found;
    }
    return (goldEval.preferredPlan?.qualified ? goldEval.preferredPlan : null) ?? confirmedGoldPlans[0] ?? null;
  }, [selectedPlanId, confirmedGoldPlans, goldEval.preferredPlan]);

  const activeChartOverlay = useMemo<OverlayLevels | null>(() => {
    if (!selectedPlanId && goldOpen.length > 0) {
      const pos = goldOpen[0];
      return {
        label: `Open ${pos.contractLabel || 'MGC (10 oz)'} (${pos.side})`,
        side: pos.side,
        entry: pos.entryPrice,
        stopLoss: pos.stopLoss,
        target1: pos.target1,
        target2: pos.target2,
      };
    }
    if (!selectedPlan) return null;
    return {
      label: `${selectedPlan.title} (${selectedPlan.side} ${selectedPlan.contract})`,
      side: selectedPlan.side,
      entry: selectedPlan.entryPrice,
      stopLoss: selectedPlan.stopLoss,
      target1: selectedPlan.target1,
      target2: selectedPlan.target2,
    };
  }, [selectedPlanId, goldOpen, selectedPlan]);

  const levels = goldEval.levels;

  return (
    <div className="space-y-5">
      {/* Control Banner */}
      <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Gold Futures Auto-Pilot (COMEX GC=F)
            </h2>
            {levels && (
              <span className="font-mono-num text-sm font-bold text-amber-600 dark:text-amber-400">
                ${levels.price.toFixed(2)}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Automates pullback, day-low/high breakdown, and reclaim setups using live DXY, US10Y, 5-layer DOM, and high-impact USD event blackout rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Contract selector: Micro MGC vs Standard GC */}
          <div
            className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            role="group"
            aria-label="Gold futures contract size"
          >
            {(['MGC', 'GC'] as GoldContractCode[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onUpdateRules({ contract: code })}
                aria-pressed={rules.contract === code}
                className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                  rules.contract === code
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {code === 'MGC' ? 'MGC (10 oz)' : 'GC (100 oz)'}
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
                Gold Auto: ON
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                Gold Auto: OFF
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
            onClick={onResetGoldPaper}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-400 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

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

      {/* Guards & Alerts */}
      {goldEval.macroBlackout.active && goldEval.macroBlackout.event && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Macro Event Blackout Active:</strong>{' '}
            {goldEval.macroBlackout.event.title} ({goldEval.macroBlackout.minutesAway !== null && goldEval.macroBlackout.minutesAway >= 0 ? `in ${goldEval.macroBlackout.minutesAway}m` : 'just released'}). New automated Gold entries are paused to avoid spread spikes.
          </span>
        </div>
      )}

      {lossHalted && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Gold Daily Loss Limit Hit ({rules.maxDailyLossPct}%).</strong> New automated entries paused for today; open positions remain monitored for SL/T1/T2.
          </span>
        </div>
      )}

      {!lossHalted && tradeCapHit && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Daily Gold trade limit reached ({dailyStats.tradesTaken} / {rules.maxTradesPerDay}).</strong> New entries locked for today.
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

      {goldEval.domDivergence && (
        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/5 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Order Book Divergence:</strong> {goldEval.domDivergence}
          </span>
        </div>
      )}

      {/* Gold Rules Drawer */}
      {showSettings && (
        <section
          aria-label="Gold Futures Auto-Pilot settings"
          className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Gold Futures Risk &amp; Strategy Rules
            </h3>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rules.exitOnMacroFlip}
                onChange={(e) => onUpdateRules({ exitOnMacroFlip: e.target.checked })}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
              />
              Auto-exit if both DXY &amp; US10Y flip against trade
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Strategy Mode</span>
              <select
                value={rules.strategyMode}
                onChange={(e) =>
                  onUpdateRules({ strategyMode: e.target.value as GoldStrategyMode })
                }
                className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="auto">Auto (Best Trigger)</option>
                <option value="pullback">Pullback Only</option>
                <option value="breakdown">Breakdown Only</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Capital ($)</span>
              <input
                type="number"
                min={2000}
                step={1000}
                value={rules.capital}
                onChange={(e) =>
                  onUpdateRules({ capital: Math.max(2000, Number(e.target.value) || 25000) })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Risk / Trade %</span>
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
                max={10}
                step={1}
                value={rules.maxTradesPerDay}
                onChange={(e) =>
                  onUpdateRules({
                    maxTradesPerDay: Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 3))),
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
              <span className="block">Min Bias Score</span>
              <input
                type="number"
                min={10}
                max={60}
                step={2}
                value={rules.minSentimentScore}
                onChange={(e) =>
                  onUpdateRules({
                    minSentimentScore: Math.min(80, Math.max(5, Math.round(Number(e.target.value) || 18))),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Event Guard (m)</span>
              <input
                type="number"
                min={0}
                max={120}
                step={5}
                value={rules.eventBlackoutMin}
                onChange={(e) =>
                  onUpdateRules({
                    eventBlackoutMin: Math.min(180, Math.max(0, Math.round(Number(e.target.value) || 30))),
                  })
                }
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </section>
      )}

      {/* Row 1: Macro Bias & Structure | Gold Account Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section
          aria-label="Gold macro bias and intraday levels"
          className="lg:col-span-7 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Step 1 · Gold Macro Bias &amp; Intraday Structure
              </div>
              <div className={`mt-1 flex items-center gap-2 text-xl font-bold font-mono-num ${biasColor}`}>
                {goldEval.bias === 'bullish' && <ArrowUpRight className="w-5 h-5" aria-hidden="true" />}
                {goldEval.bias === 'bearish' && <ArrowDownRight className="w-5 h-5" aria-hidden="true" />}
                {goldEval.bias === 'neutral' && <AlertTriangle className="w-5 h-5" aria-hidden="true" />}
                <span className="uppercase">{goldEval.bias}</span>
                <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                  ({goldEval.sentimentScore > 0 ? `+${goldEval.sentimentScore}` : goldEval.sentimentScore} / 100)
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Trend Direction</div>
              <div className={`text-sm font-bold font-mono-num ${biasColor}`}>
                {goldEval.macroAlignedSide === 'BUY'
                  ? 'LONG BIAS (BUY)'
                  : goldEval.macroAlignedSide === 'SELL'
                    ? 'SHORT BIAS (SELL)'
                    : 'WAIT / NEUTRAL'}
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
                {goldEval.dxy ? `${goldEval.dxy.changePct >= 0 ? '+' : ''}${goldEval.dxy.changePct.toFixed(2)}%` : '—'} ·{' '}
                {goldEval.us10y ? `${goldEval.us10y.changePct >= 0 ? '+' : ''}${goldEval.us10y.changePct.toFixed(2)}%` : '—'}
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
                {levels ? `$${levels.dayLow.toFixed(1)}–$${levels.dayHigh.toFixed(1)}` : '—'}
              </div>
              <div className="text-[10px] text-slate-400">
                {levels ? `Prev: $${levels.prevClose.toFixed(2)}` : 'Loading...'}
              </div>
            </div>

            <div className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-slate-500 dark:text-slate-400">Spot DOM / Basis</div>
              <div className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {goldEval.domBuyPct.toFixed(1)}% Bid
              </div>
              <div className="text-[10px] text-slate-400 font-mono-num">
                {goldEval.futuresBasis !== null
                  ? `Basis ${goldEval.futuresBasis >= 0 ? '+' : '-'}$${Math.abs(goldEval.futuresBasis).toFixed(2)}`
                  : 'Live book'}
              </div>
            </div>
          </div>
        </section>

        <section
          aria-label="Gold paper account summary"
          className="lg:col-span-5 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Step 2 · Gold Account &amp; Event Guard
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Gold Capital</div>
              <div className="mt-0.5 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                ${rules.capital.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                Risk {rules.riskPerTradePct}% (${Math.round((rules.capital * rules.riskPerTradePct) / 100)})
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Today Gold P&amp;L</div>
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
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Gold Trades Today</div>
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
                {goldEval.nextHighImpact ? goldEval.nextHighImpact.event.title : 'Clear Calendar'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                {goldEval.nextHighImpact
                  ? goldEval.nextHighImpact.minutesAway > 120
                    ? `In ~${Math.round(goldEval.nextHighImpact.minutesAway / 60)}h`
                    : `${goldEval.nextHighImpact.minutesAway}m away`
                  : 'No USD blackout'}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Live COMEX GC=F Trade-Levels Chart */}
      <section
        aria-label="Live Gold Futures trade levels chart"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Live GC=F 5m Levels · {activeChartOverlay ? activeChartOverlay.label : 'No setup selected'}
            </h3>
            <p className="text-[11px] text-slate-400">
              Click any setup row below to preview its Entry, SL, T1, and T2 on the intraday curve.
            </p>
          </div>
          {confirmedGoldPlans.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {goldOpen.length > 0 && (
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
              {confirmedGoldPlans.map((p) => {
                const isSelected =
                  (selectedPlanId !== null && selectedPlanId === p.id) ||
                  (selectedPlanId === null && goldOpen.length === 0 && selectedPlan?.id === p.id);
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
                      : p.kind === 'BREAKDOWN'
                        ? p.side === 'SELL'
                          ? 'Breakdown'
                          : 'Breakout'
                        : 'Reclaim'}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <GoldTradeLevelsChart
          candles={desk?.goldCandles ?? []}
          overlay={activeChartOverlay}
          livePrice={levels?.price ?? 0}
        />
      </section>

      {/* Explained Entry Logic Card */}
      {selectedPlan && (
        <GoldEntryLogicCard
          title={selectedPlan.explanationTitle}
          summary={selectedPlan.explanationSummary}
          side={selectedPlan.side}
          qualified={selectedPlan.qualified}
          steps={selectedPlan.explanationSteps}
          exposure={goldExposure}
          activePosition={!selectedPlanId && goldOpen.length > 0 ? goldOpen[0] : null}
        />
      )}

      {/* Row 2: Automated Gold Plans */}
      <section
        aria-label="Automated Gold Futures trade plans"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Step 3 · Automated Gold Futures Setups ({rules.contract === 'MGC' ? 'Micro 10 oz' : 'Standard 100 oz'})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pullback, Breakdown/Breakout, and Reclaim plans with auto-sized lots, structural SL, T1 (50% + Cost SL), and T2.
            </p>
          </div>
          <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
            Active Mode: <strong className="uppercase text-slate-800 dark:text-slate-200">{rules.strategyMode}</strong>
          </span>
        </div>

        {confirmedGoldPlans.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {goldEval.plans.length === 0
              ? 'Connecting to live COMEX Gold Futures (`GC=F`) feed...'
              : 'No confirmed Gold Futures setup right now — setups appear automatically only when all rules confirm.'}
          </div>
        ) : phoneView ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {confirmedGoldPlans.map((plan) => {
              const entryGate = canOpenGoldTrade(openPositions, plan.side);
              const canEnter =
                entryGate.allowed && !lossHalted && !tradeCapHit && !goldEval.macroBlackout.active;
              const sideCls =
                plan.side === 'BUY'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400';

              return (
                <div
                  key={plan.id}
                  onClick={() => setSelectedPlanId(plan.id)}
                  className={`p-3.5 space-y-2.5 cursor-pointer ${
                    selectedPlan?.id === plan.id && !(selectedPlanId === null && goldOpen.length > 0)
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
                          {plan.side} FUT
                        </span>
                        {plan.qualified && (
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                            Triggered
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {plan.subtitle} · {plan.lots}L ({plan.quantity} oz) · Risk ${plan.riskAmount.toFixed(0)}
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
                            const oz = plan.quantity;
                            const lots = Math.max(0.01, Math.round((oz / 100) * 100) / 100);
                            const res = await onPunchMt5({
                              action: plan.side,
                              symbol: plan.contract || 'MGC',
                              lots,
                              entryPrice: plan.entryPrice,
                              stopLoss: plan.stopLoss,
                              target: plan.target2,
                              comment: `PG_GF_${plan.id}`.slice(0, 31),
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
                                text: `${modeLabel}: ${plan.side} ${plan.contract}→MT5 ${lots.toFixed(2)}L (SL $${plan.stopLoss.toFixed(2)}, TP $${plan.target2.toFixed(2)}).`,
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
                  <th className="py-2.5 px-3">Setup / Contract</th>
                  <th className="py-2.5 px-2.5">Side</th>
                  <th className="py-2.5 px-2.5 text-right">Entry Zone</th>
                  <th className="py-2.5 px-2.5 text-right">Stop Loss</th>
                  <th className="py-2.5 px-2.5 text-right">T1 / T2</th>
                  <th className="py-2.5 px-2.5 text-right">Lots · Risk</th>
                  <th className="py-2.5 px-3">Checks (5 Rules)</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {confirmedGoldPlans.map((plan) => {
                  const entryGate = canOpenGoldTrade(openPositions, plan.side);
                  const canEnter =
                    entryGate.allowed && !lossHalted && !tradeCapHit && !goldEval.macroBlackout.active;
                  const sideCls =
                    plan.side === 'BUY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400';

                  return (
                    <tr
                      key={plan.id}
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                        selectedPlan?.id === plan.id && !(selectedPlanId === null && goldOpen.length > 0)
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
                        {plan.side} FUT
                      </td>

                      <td className="py-3 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          ${plan.entryPrice.toFixed(2)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          ${plan.entryMin.toFixed(1)}–${plan.entryMax.toFixed(1)}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-rose-600 dark:text-rose-400">
                          ${plan.stopLoss.toFixed(2)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          -${plan.riskPerOz.toFixed(1)}/oz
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
                          {plan.lots}L ({plan.quantity} oz)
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
                            onClick={() => onExecutePlan(plan)}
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
                                  const oz = plan.quantity;
                                  const lots = Math.max(0.01, Math.round((oz / 100) * 100) / 100);
                                  const res = await onPunchMt5({
                                    action: plan.side,
                                    symbol: plan.contract || 'MGC',
                                    lots,
                                    entryPrice: plan.entryPrice,
                                    stopLoss: plan.stopLoss,
                                    target: plan.target2,
                                    comment: `PG_GF_${plan.id}`.slice(0, 31),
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
                                      text: `${modeLabel}: ${plan.side} ${plan.contract}→MT5 ${lots.toFixed(2)}L (SL $${plan.stopLoss.toFixed(2)}, TP $${plan.target2.toFixed(2)}).`,
                                    });
                                  } else {
                                    setMt5Notice({
                                      tone: 'err',
                                      text: res.error ?? 'MT5 order rejected.',
                                    });
                                  }
                                })();
                              }}
                              title="Punch this Gold Futures setup to MT5 bridge"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 disabled:opacity-45 whitespace-nowrap"
                            >
                              <Send className="w-3 h-3" aria-hidden="true" />
                              {mt5BusyId === plan.id ? '...' : 'MT5'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopy(plan)}
                            title="Copy Gold broker order ticket"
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

      {/* Row 3: Gold Positions & Journal */}
      <section
        aria-label="Gold Futures positions and journal"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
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
              Open Gold Positions ({goldOpen.length})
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
              Gold Trade Journal ({goldClosed.length})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Step 4 · Live COMEX GC=F SL / T1 (50% + Cost SL) / T2 &amp; Macro Flip Monitoring
            </span>
            {bookTab === 'journal' && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={goldClosed.length === 0}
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
            goldOpen.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No open Gold Futures positions. Click <strong>Paper SELL / BUY</strong> on a setup above or turn <strong>Gold Auto: ON</strong> to automate entries when a trigger fires.
              </div>
            ) : phoneView ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {goldOpen.map((pos) => (
                  <div key={pos.id} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {pos.contractLabel || 'MGC (10 oz)'}
                        </div>
                        <div className={`font-bold font-mono-num text-[11px] ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {pos.side} FUT · {pos.t1Hit ? 'SL @ Cost' : formatTimeShort(pos.openedAt)}
                        </div>
                      </div>
                      <div className={`text-right font-mono-num font-bold text-sm ${pos.unrealizedPnL > 0 ? 'text-emerald-600 dark:text-emerald-400' : pos.unrealizedPnL < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                        {pos.unrealizedPnL >= 0 ? '+' : ''}
                        {fmtUsd(pos.unrealizedPnL)}
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                      <div><div className="text-[10px] text-slate-400">Entry</div><div>${pos.entryPrice.toFixed(2)}</div></div>
                      <div><div className="text-[10px] text-slate-400">Live</div><div className="font-semibold text-amber-600 dark:text-amber-400">${pos.currentPrice.toFixed(2)}</div></div>
                      <div><div className="text-[10px] text-slate-400">SL</div><div className="text-rose-600 dark:text-rose-400">${pos.stopLoss.toFixed(2)}</div></div>
                      <div><div className="text-[10px] text-slate-400">T1/T2</div><div>${pos.target1.toFixed(2)}</div></div>
                    </div>
                    {pos.reason && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        <strong className="text-amber-600 dark:text-amber-400">Logic: </strong>
                        {pos.reason}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onClosePosition(pos.id)}
                      className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600"
                    >
                      Close Gold Position
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                    <th className="py-2.5 px-3">Contract</th>
                    <th className="py-2.5 px-2.5">Side</th>
                    <th className="py-2.5 px-2.5 text-right">Lots (oz)</th>
                    <th className="py-2.5 px-2.5 text-right">Entry</th>
                    <th className="py-2.5 px-2.5 text-right">Live GC=F</th>
                    <th className="py-2.5 px-2.5 text-right">SL</th>
                    <th className="py-2.5 px-2.5 text-right">T1 / T2</th>
                    <th className="py-2.5 px-2.5 text-right">Unrealized P&amp;L</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {goldOpen.map((pos) => {
                    const dispLots = Math.round((pos.quantity / Math.max(1, pos.lotSize ?? 10)) * 100) / 100;
                    return (
                    <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {pos.contractLabel || 'MGC (10 oz)'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {pos.t1Hit
                            ? `T1 ${pos.realizedPnL >= 0 ? '+' : ''}${fmtUsd(pos.realizedPnL)} booked · SL @ Cost`
                            : `Opened ${formatTimeShort(pos.openedAt)}`}
                          {pos.counterTrend ? ' · 0.5× Reclaim' : ''}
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
                        {pos.side} FUT
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        {dispLots}L <span className="text-slate-500 dark:text-slate-400">({pos.quantity} oz)</span>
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
          ) : goldClosed.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No closed Gold Futures trades yet. Completed SL, T1, T2, Macro Flip, and manual exits appear here automatically.
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {goldClosed.map((t) => (
                <div key={t.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {t.contractLabel || 'MGC (10 oz)'}
                    </div>
                    <div className={`font-mono-num font-bold ${t.pnl > 0 ? 'text-emerald-600 dark:text-emerald-400' : t.pnl < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                      {t.pnl >= 0 ? '+' : ''}
                      {fmtUsd(t.pnl)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    <span>{t.side} FUT · ${t.entryPrice.toFixed(2)} → ${t.exitPrice.toFixed(2)}</span>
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
                  <th className="py-2.5 px-2.5">Contract</th>
                  <th className="py-2.5 px-2.5">Side</th>
                  <th className="py-2.5 px-2.5 text-right">Lots (oz)</th>
                  <th className="py-2.5 px-2.5 text-right">Entry → Exit</th>
                  <th className="py-2.5 px-2.5 text-right">P&amp;L</th>
                  <th className="py-2.5 px-3">Exit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {goldClosed.map((t) => {
                  const dispLots = Math.round((t.quantity / Math.max(1, t.lotSize ?? 10)) * 100) / 100;
                  return (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono-num text-slate-500 dark:text-slate-400">
                      {formatTimeShort(t.closedAt)}
                    </td>
                    <td className="py-2.5 px-2.5 font-semibold text-slate-900 dark:text-slate-100">
                      {t.contractLabel || 'MGC (10 oz)'}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 font-bold font-mono-num whitespace-nowrap ${
                        t.side === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {t.side} FUT
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                      {dispLots}L <span className="text-slate-500 dark:text-slate-400">({t.quantity} oz)</span>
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
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
