import { useState } from 'react';
import { Check, Copy, AlertTriangle, CheckCircle2, MinusCircle } from 'lucide-react';
import {
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
} from '../utils/orderFlowAnalytics';
import type { VcpOrderFlowAnalysis, VcpStage } from '../utils/orderFlowVcp';

interface OrderFlowVcpPanelProps {
  vcp: VcpOrderFlowAnalysis;
  label: string;
  tickSize: number;
  unit: string;
  totalBarCount: number;
  timeframeLabel?: string;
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

export function OrderFlowVcpPanel({
  vcp,
  label,
  tickSize,
  unit,
  totalBarCount,
  timeframeLabel = '5m',
}: OrderFlowVcpPanelProps) {
  const [copied, setCopied] = useState(false);
  const badge = stageBadge(vcp.stage);
  const { plan } = vcp;
  const maxRangeAbs = Math.max(
    0.0001,
    ...vcp.contractions.map((c) => c.rangeAbs),
  );
  const maxLegVol = Math.max(
    0.0001,
    ...vcp.contractions.map((c) => c.avgBarVolume),
  );

  const handleCopyLevels = async () => {
    if (!plan.isActivePrint) return;
    const text = [
      `${label} · VCP ${plan.direction} (${badge.text})`,
      `Entry: $${formatFlowPrice(plan.entry, tickSize)}`,
      `Stop Loss (SL): $${formatFlowPrice(plan.stopLoss, tickSize)}`,
      `Exit TP1: $${formatFlowPrice(plan.exitTp1, tickSize)} (1:${plan.rrTp1.toFixed(1)})`,
      `Exit TP2: $${formatFlowPrice(plan.exitTp2, tickSize)} (1:${plan.rrTp2.toFixed(1)})`,
      `Trigger: ${plan.triggerCondition}`,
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
              className={`px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded border ${badge.tone}`}
            >
              {badge.text}
            </span>
            {vcp.isConfirmed && plan.isActivePrint && (
              <span
                className={`px-2 py-0.5 text-[10px] font-bold tracking-wide rounded border ${
                  plan.direction === 'BUY'
                    ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/40'
                    : 'text-rose-700 dark:text-rose-300 bg-rose-500/12 border-rose-500/40'
                }`}
              >
                CONFIRMED {plan.direction}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {vcp.headline} ·{' '}
            {vcp.sourceKind === 'candles_5m'
              ? `${vcp.analyzedBarCount} live ${timeframeLabel} candles + real-time flow`
              : `${Math.max(totalBarCount, vcp.analyzedBarCount)} live footprint bar${Math.max(totalBarCount, vcp.analyzedBarCount) === 1 ? '' : 's'}`}{' '}
            · Quality {vcp.score}/100
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {vcp.tightnessRatio !== null && (
            <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300 px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111C]">
              Coil {Math.round(vcp.tightnessRatio * 100)}%
            </span>
          )}
          {vcp.volumeDryUpPct !== null && (
            <span
              className={`text-[11px] font-mono-num px-2 py-1 rounded border ${
                vcp.volumeDryUpPct >= 10
                  ? 'text-emerald-700 dark:text-emerald-300 border-emerald-500/35 bg-emerald-500/8'
                  : 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111C]'
              }`}
            >
              Vol {vcp.volumeDryUpPct >= 0 ? `-${vcp.volumeDryUpPct}%` : `+${Math.abs(vcp.volumeDryUpPct)}%`}
            </span>
          )}
          {vcp.isConfirmed && plan.isActivePrint && (
            <button
              type="button"
              onClick={() => void handleCopyLevels()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-300 transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Levels'}
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="p-4 space-y-4">
        {/* Printed Entry / SL / Exit TP1 / Exit TP2 Strip (CONFIRMED setups only) */}
        {vcp.isConfirmed && plan.isActivePrint ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-md border border-blue-500/40 bg-blue-500/[0.06] p-3">
              <div className="flex items-center justify-between text-[10.5px] font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wide">
                <span>Entry ({plan.direction})</span>
                <span className="font-mono-num">ENT</span>
              </div>
              <div className="text-base sm:text-lg font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                ${formatFlowPrice(plan.entry, tickSize)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                Pivot ${formatFlowPrice(plan.pivotPrice, tickSize)}
              </div>
            </div>

            <div className="rounded-md border border-rose-500/40 bg-rose-500/[0.06] p-3">
              <div className="flex items-center justify-between text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 uppercase tracking-wide">
                <span>Stop Loss</span>
                <span className="font-mono-num">SL</span>
              </div>
              <div className="text-base sm:text-lg font-bold font-mono-num text-rose-700 dark:text-rose-300 mt-0.5">
                ${formatFlowPrice(plan.stopLoss, tickSize)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                Risk ${formatFlowPrice(plan.riskPerUnit, tickSize)}/unit
              </div>
            </div>

            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/[0.06] p-3">
              <div className="flex items-center justify-between text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                <span>Exit Target 1</span>
                <span className="font-mono-num">1:{plan.rrTp1.toFixed(1)}</span>
              </div>
              <div className="text-base sm:text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-300 mt-0.5">
                ${formatFlowPrice(plan.exitTp1, tickSize)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                TP1 · Book 50% / BE SL
              </div>
            </div>

            <div className="rounded-md border border-teal-500/40 bg-teal-500/[0.06] p-3">
              <div className="flex items-center justify-between text-[10.5px] font-semibold text-teal-700 dark:text-teal-300 uppercase tracking-wide">
                <span>Exit Target 2</span>
                <span className="font-mono-num">1:{plan.rrTp2.toFixed(1)}</span>
              </div>
              <div className="text-base sm:text-lg font-bold font-mono-num text-teal-700 dark:text-teal-300 mt-0.5">
                ${formatFlowPrice(plan.exitTp2, tickSize)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-600 dark:text-slate-400 mt-0.5">
                TP2 · Full Expansion
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111C] px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-slate-100">No confirmed setup yet.</strong>{' '}
            {vcp.explanation}
          </div>
        )}

        {/* Contraction Sequence + Order Flow Confluence */}
        {vcp.contractions.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Contraction Waves T1 -> T2 -> T3 -> T4 */}
            <div className="lg:col-span-6 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Volatility Contraction Legs (Range &amp; Vol Dry-Up)</span>
                <span className="font-mono-num">{vcp.contractionCount} Legs</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {vcp.contractions.map((c) => {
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
                        {vcp.sourceKind === 'footprint' && unit === 'ticks' ? 't' : ''}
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
                {vcp.checks.map((chk) => (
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

        {/* Narrative Read + Trigger/Invalidation Footer (CONFIRMED setups only) */}
        {vcp.isConfirmed && plan.isActivePrint && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 text-[11.5px]">
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              {vcp.explanation}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-[11px] shrink-0">
              <span className="text-blue-700 dark:text-blue-300">
                Trigger: {plan.triggerCondition}
              </span>
              <span className="text-rose-700 dark:text-rose-300">
                Invalid: {plan.invalidationLabel}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
