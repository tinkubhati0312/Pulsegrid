import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  AlertTriangle,
  CheckCircle2,
  MinusCircle,
  Lock,
  X,
} from 'lucide-react';
import {
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
} from '../utils/orderFlowAnalytics';
import type { VcpOrderFlowAnalysis, VcpStage } from '../utils/orderFlowVcp';
import {
  computeEntryPnlMetrics,
  type ClosedFootprintEntry,
  type LockedFootprintEntry,
} from '../utils/lockedFootprintEntry';

interface OrderFlowVcpPanelProps {
  vcp: VcpOrderFlowAnalysis;
  label: string;
  tickSize: number;
  unit: string;
  totalBarCount: number;
  timeframeLabel?: string;
  horizonLabel?: string;
  entryHorizonAllowed?: boolean;
  currentPrice?: number;
  lockedEntry?: LockedFootprintEntry | null;
  lastClosed?: ClosedFootprintEntry | null;
  onClearLocked?: () => void;
  onDismissClosed?: () => void;
}

function stageBadge(stage: VcpStage): { text: string; tone: string } {
  switch (stage) {
    case 'BREAKOUT_TRIGGERED':
      return {
        text: 'VCP BREAKOUT ACTIVE',
        tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/40',
      };
    case 'BREAKDOWN_TRIGGERED':
      return {
        text: 'VCP BREAKDOWN ACTIVE',
        tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/12 border-rose-500/40',
      };
    case 'BREAKOUT_READY':
      return {
        text: 'TIGHT COIL READY',
        tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/40',
      };
    case 'COILING':
      return {
        text: 'VCP COILING',
        tone: 'text-blue-700 dark:text-blue-300 bg-blue-500/12 border-blue-500/40',
      };
    case 'INSUFFICIENT_DATA':
      return {
        text: 'COLLECTING BARS',
        tone: 'text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-300 dark:border-slate-700',
      };
    default:
      return {
        text: 'NO CLEAN VCP',
        tone: 'text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-300 dark:border-slate-700',
      };
  }
}

function formatClockTime(tsMs: number): string {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return '—';
  return new Date(tsMs).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function OrderFlowVcpPanel({
  vcp,
  label,
  tickSize,
  unit,
  totalBarCount,
  timeframeLabel = '5m',
  horizonLabel = 'Intraday',
  entryHorizonAllowed = true,
  currentPrice,
  lockedEntry = null,
  lastClosed = null,
  onClearLocked,
  onDismissClosed,
}: OrderFlowVcpPanelProps) {
  const [copied, setCopied] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // When a confirmed entry is locked on an Intraday/Swing timeframe, keep it displayed with its
  // original Entry / SL / TP1 / TP2 until SL or TP2 hits. Scalp timeframes (< 5m) are view-only.
  const effectiveLockedEntry = entryHorizonAllowed ? lockedEntry : null;
  const hasActivePlan = Boolean(
    entryHorizonAllowed &&
      (effectiveLockedEntry ||
        (vcp.isConfirmed && vcp.plan.isActivePrint && vcp.plan.direction !== 'WAIT')),
  );

  const displayedStage: VcpStage = effectiveLockedEntry ? effectiveLockedEntry.stage : vcp.stage;
  const badge = stageBadge(displayedStage);

  const displayedPlan = lockedEntry
    ? {
        direction: lockedEntry.direction,
        entry: lockedEntry.entry,
        stopLoss: lockedEntry.stopLoss,
        exitTp1: lockedEntry.exitTp1,
        exitTp2: lockedEntry.exitTp2,
        riskPerUnit: lockedEntry.riskPerUnit,
        rrTp1: lockedEntry.rrTp1,
        rrTp2: lockedEntry.rrTp2,
        pivotPrice: lockedEntry.pivotPrice,
        invalidationLabel: lockedEntry.invalidationLabel,
        triggerCondition: lockedEntry.triggerCondition,
      }
    : {
        direction: vcp.plan.direction,
        entry: vcp.plan.entry,
        stopLoss: vcp.plan.stopLoss,
        exitTp1: vcp.plan.exitTp1,
        exitTp2: vcp.plan.exitTp2,
        riskPerUnit: vcp.plan.riskPerUnit,
        rrTp1: vcp.plan.rrTp1,
        rrTp2: vcp.plan.rrTp2,
        pivotPrice: vcp.plan.pivotPrice,
        invalidationLabel: vcp.plan.invalidationLabel,
        triggerCondition: vcp.plan.triggerCondition,
      };

  const displayedHeadline = lockedEntry ? lockedEntry.headline : vcp.headline;
  const displayedExplanation = lockedEntry ? lockedEntry.explanation : vcp.explanation;
  const displayedScore = lockedEntry ? lockedEntry.score : vcp.score;
  const displayedTightnessRatio = lockedEntry
    ? (lockedEntry.tightnessRatio ?? null)
    : vcp.tightnessRatio;
  const displayedVolumeDryUpPct = lockedEntry
    ? (lockedEntry.volumeDryUpPct ?? null)
    : vcp.volumeDryUpPct;
  const displayedContractions =
    lockedEntry && lockedEntry.contractions.length > 0
      ? lockedEntry.contractions
      : vcp.contractions;
  const displayedChecks =
    lockedEntry && lockedEntry.checks.length > 0 ? lockedEntry.checks : vcp.checks;

  const liveTrackPrice =
    typeof currentPrice === 'number' && Number.isFinite(currentPrice) && currentPrice > 0
      ? currentPrice
      : lockedEntry?.lastSeenPrice ?? vcp.latestPrice;

  const pnl = lockedEntry ? computeEntryPnlMetrics(lockedEntry, liveTrackPrice) : null;

  const maxRangeAbs = Math.max(
    0.0001,
    ...displayedContractions.map((c) => c.rangeAbs),
  );
  const maxLegVol = Math.max(
    0.0001,
    ...displayedContractions.map((c) => c.avgBarVolume),
  );

  const lockStatusPill = lockedEntry
    ? lockedEntry.status === 'TP1_HIT'
      ? {
          text: 'TP1 HIT · HOLDING FOR TP2',
          tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/45',
        }
      : lockedEntry.status === 'PULLBACK'
        ? {
            text: 'LOCKED · PULLBACK / RETEST',
            tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/45',
          }
        : {
            text: 'LOCKED · ACTIVE',
            tone: 'text-blue-700 dark:text-blue-300 bg-blue-500/12 border-blue-500/40',
          }
    : null;

  const handleCopyLevels = async () => {
    if (!hasActivePlan) return;
    const text = [
      `${label} · VCP ${displayedPlan.direction} (${badge.text})`,
      `Entry: $${formatFlowPrice(displayedPlan.entry, tickSize)}`,
      `Stop Loss (SL): $${formatFlowPrice(displayedPlan.stopLoss, tickSize)}`,
      `Exit TP1: $${formatFlowPrice(displayedPlan.exitTp1, tickSize)} (1:${displayedPlan.rrTp1.toFixed(1)})`,
      `Exit TP2: $${formatFlowPrice(displayedPlan.exitTp2, tickSize)} (1:${displayedPlan.rrTp2.toFixed(1)})`,
      `Trigger: ${displayedPlan.triggerCondition}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted frames
    }
  };

  return (
    <section
      aria-label="VCP Pattern Analysis and Printed Order Flow Levels"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              VCP Pattern Analysis &amp; Trade Plan
            </h2>
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded border ${
                entryHorizonAllowed
                  ? badge.tone
                  : 'text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-300 dark:border-slate-700'
              }`}
            >
              {entryHorizonAllowed ? `${horizonLabel} · ${badge.text}` : `${timeframeLabel} · SCALP VIEW ONLY`}
            </span>
            {hasActivePlan && (
              <span
                className={`px-2 py-0.5 text-[10px] font-bold tracking-wide rounded border ${
                  displayedPlan.direction === 'BUY'
                    ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/40'
                    : 'text-rose-700 dark:text-rose-300 bg-rose-500/12 border-rose-500/40'
                }`}
              >
                CONFIRMED {displayedPlan.direction}
              </span>
            )}
            {entryHorizonAllowed && lockStatusPill && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded border ${lockStatusPill.tone}`}
              >
                <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                {lockStatusPill.text}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {entryHorizonAllowed ? (
              <>
                {displayedHeadline} ·{' '}
                {vcp.sourceKind === 'candles_5m'
                  ? `${vcp.analyzedBarCount} live ${timeframeLabel} candles + real-time flow`
                  : `${Math.max(totalBarCount, vcp.analyzedBarCount)} live footprint bar${Math.max(totalBarCount, vcp.analyzedBarCount) === 1 ? '' : 's'}`}{' '}
                · Quality {displayedScore}/100
              </>
            ) : (
              `Entries shown for Intraday (5m, 15m) & Swing (1H, 4H) trades only — switch Bar to inspect signals.`
            )}
          </p>
        </div>

        {entryHorizonAllowed && (
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {displayedTightnessRatio !== null && (
            <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300 px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111C]">
              Coil {Math.round(displayedTightnessRatio * 100)}%
            </span>
          )}
          {displayedVolumeDryUpPct !== null && (
            <span
              className={`text-[11px] font-mono-num px-2 py-1 rounded border ${
                displayedVolumeDryUpPct >= 10
                  ? 'text-emerald-700 dark:text-emerald-300 border-emerald-500/35 bg-emerald-500/8'
                  : 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111C]'
              }`}
            >
              Vol {displayedVolumeDryUpPct >= 0 ? `-${displayedVolumeDryUpPct}%` : `+${Math.abs(displayedVolumeDryUpPct)}%`}
            </span>
          )}
          {hasActivePlan && (
            <button
              type="button"
              onClick={() => void handleCopyLevels()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-300 transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Levels'}
            </button>
          )}
          {effectiveLockedEntry && onClearLocked && (
            <button
              type="button"
              onClick={onClearLocked}
              title="Unlock and clear this tracked setup"
              className="inline-flex items-center gap-1 px-2 py-1.5 min-h-[32px] text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-500 dark:text-slate-400 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            aria-expanded={detailsOpen}
            className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            <span>{detailsOpen ? 'Hide details' : 'Details'}</span>
            {detailsOpen ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
        )}
      </div>

      {/* Body — auto-expanded when confirmed/locked or recently closed; hidden on scalp view-only timeframes */}
      {entryHorizonAllowed && (hasActivePlan || detailsOpen || (!effectiveLockedEntry && Boolean(lastClosed))) && (
      <div className="p-4 space-y-4">
        {/* Recently closed notice when a previously locked entry hit SL or TP2 */}
        {!lockedEntry && lastClosed && (
          <div
            className={`rounded-md border px-3.5 py-2 flex items-center justify-between gap-3 text-xs ${
              lastClosed.outcome === 'TP2_HIT'
                ? 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-800 dark:text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/[0.08] text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-num">
              <span className="font-bold">
                {lastClosed.outcome === 'TP2_HIT' ? 'TARGET (TP2) HIT' : 'STOP LOSS (SL) HIT'}
              </span>
              <span className="opacity-85">
                · Previous {lastClosed.direction} ({lastClosed.timeframeLabel}) locked @ $
                {formatFlowPrice(lastClosed.entry, tickSize)} exited @ $
                {formatFlowPrice(lastClosed.exitPrice, tickSize)} at {formatClockTime(lastClosed.closedAt)}
              </span>
            </div>
            {onDismissClosed && (
              <button
                type="button"
                onClick={onDismissClosed}
                aria-label="Dismiss closed trade notice"
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Printed Entry / SL / Exit TP1 / Exit TP2 Strip (Locked until SL or TP2 hits) */}
        {hasActivePlan ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="rounded-md border border-blue-500/40 bg-blue-500/[0.06] p-3">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wide">
                  <span>Entry ({displayedPlan.direction})</span>
                  <span className="font-mono-num">ENT</span>
                </div>
                <div className="text-base sm:text-lg font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                  ${formatFlowPrice(displayedPlan.entry, tickSize)}
                </div>
                <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                  Pivot ${formatFlowPrice(displayedPlan.pivotPrice, tickSize)}
                </div>
              </div>

              <div className="rounded-md border border-rose-500/40 bg-rose-500/[0.06] p-3">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 uppercase tracking-wide">
                  <span>Stop Loss</span>
                  <span className="font-mono-num">SL</span>
                </div>
                <div className="text-base sm:text-lg font-bold font-mono-num text-rose-700 dark:text-rose-300 mt-0.5">
                  ${formatFlowPrice(displayedPlan.stopLoss, tickSize)}
                </div>
                <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                  Risk ${formatFlowPrice(displayedPlan.riskPerUnit, tickSize)}/unit
                </div>
              </div>

              <div
                className={`rounded-md border p-3 ${
                  lockedEntry?.tp1HitAt
                    ? 'border-emerald-500/65 bg-emerald-500/[0.12]'
                    : 'border-emerald-500/40 bg-emerald-500/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                  <span className="inline-flex items-center gap-1">
                    Exit Target 1
                    {lockedEntry?.tp1HitAt && <CheckCircle2 className="w-3 h-3 text-emerald-500" />}
                  </span>
                  <span className="font-mono-num">1:{displayedPlan.rrTp1.toFixed(1)}</span>
                </div>
                <div className="text-base sm:text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-300 mt-0.5">
                  ${formatFlowPrice(displayedPlan.exitTp1, tickSize)}
                </div>
                <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                  {lockedEntry?.tp1HitAt
                    ? `Hit at ${formatClockTime(lockedEntry.tp1HitAt)} · Hold TP2`
                    : 'TP1 · Book 50% / BE SL'}
                </div>
              </div>

              <div className="rounded-md border border-teal-500/40 bg-teal-500/[0.06] p-3">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-teal-700 dark:text-teal-300 uppercase tracking-wide">
                  <span>Exit Target 2</span>
                  <span className="font-mono-num">1:{displayedPlan.rrTp2.toFixed(1)}</span>
                </div>
                <div className="text-base sm:text-lg font-bold font-mono-num text-teal-700 dark:text-teal-300 mt-0.5">
                  ${formatFlowPrice(displayedPlan.exitTp2, tickSize)}
                </div>
                <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                  TP2 · Full Expansion
                </div>
              </div>
            </div>

            {lockedEntry && pnl && (
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-300">
                  <span>
                    Live <strong className="text-slate-900 dark:text-white">${formatFlowPrice(liveTrackPrice, tickSize)}</strong>
                  </span>
                  <span
                    className={
                      pnl.diff >= 0
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-amber-600 dark:text-amber-400 font-semibold'
                    }
                  >
                    {pnl.diff >= 0 ? '+' : '-'}${formatFlowPrice(Math.abs(pnl.diff), tickSize)} ({pnl.rMultiple >= 0 ? '+' : ''}
                    {pnl.rMultiple.toFixed(2)}R)
                  </span>
                  <span className="text-slate-400 dark:text-slate-500">
                    Locked {formatClockTime(lockedEntry.lockedAt)}
                  </span>
                </div>
                <span className="text-slate-500 dark:text-slate-400">
                  Held through pullbacks &amp; retests until SL or TP2 hits
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111C] px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-slate-100">No confirmed setup yet.</strong>{' '}
            {vcp.explanation}
          </div>
        )}

        {/* Contraction Sequence + Order Flow Confluence (on-demand Details toggle to keep Footprint chart above the fold) */}
        {detailsOpen && displayedContractions.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Contraction Waves T1 -> T2 -> T3 -> T4 */}
            <div className="lg:col-span-6 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Volatility Contraction Legs (Range &amp; Vol Dry-Up)</span>
                <span className="font-mono-num">{displayedContractions.length} Legs</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {displayedContractions.map((c) => {
                  const rangeBarPct = Math.max(8, Math.round((c.rangeAbs / maxRangeAbs) * 100));
                  const volBarPct = Math.max(8, Math.round((c.avgBarVolume / maxLegVol) * 100));
                  return (
                    <div
                      key={c.label}
                      className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold font-mono-num text-slate-900 dark:text-white">
                          {c.label}
                        </span>
                        <span className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                          {c.startLabel}–{c.endLabel}
                        </span>
                      </div>
                      <div className="space-y-1 text-[10px] font-mono-num">
                        <div className="flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Rng</span>
                          <span>{c.rangePct.toFixed(2)}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 rounded-full"
                            style={{ width: `${rangeBarPct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Vol</span>
                          <span>{formatFlowVolume(c.avgBarVolume)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-blue-500/80 rounded-full"
                            style={{ width: `${volBarPct}%` }}
                          />
                        </div>
                      </div>
                      <div
                        className={`text-[10px] font-mono-num font-semibold ${
                          c.netDelta >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        Δ {formatSignedVolume(c.netDelta)}{' '}
                        {(lockedEntry ? lockedEntry.sourceKind : vcp.sourceKind) === 'footprint' && unit === 'ticks' ? 't' : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Order Flow Confluence Checks */}
            <div className="lg:col-span-6 space-y-2">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                VCP × Order Flow Confirmation Checklist
              </div>
              <div className="rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/70 bg-slate-50/40 dark:bg-[#0B111C]">
                {displayedChecks.map((chk) => (
                  <div
                    key={chk.label}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200 shrink-0">
                      {chk.status === 'ALIGNED' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : chk.status === 'CONFLICT' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      ) : (
                        <MinusCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      )}
                      {chk.label}
                    </span>
                    <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 text-right truncate">
                      {chk.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Narrative Read + Trigger/Invalidation Footer (shown when Details expanded) */}
        {detailsOpen && hasActivePlan && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 text-[11.5px]">
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              {displayedExplanation}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-[11px] shrink-0">
              <span className="text-blue-700 dark:text-blue-300">
                Trigger: {displayedPlan.triggerCondition}
              </span>
              <span className="text-rose-700 dark:text-rose-300">
                Invalid: {displayedPlan.invalidationLabel}
              </span>
            </div>
          </div>
        )}
      </div>
      )}
    </section>
  );
}

