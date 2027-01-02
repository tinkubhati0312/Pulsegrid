import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellPlus,
  Brain,
  CheckCircle2,
  Clock,
  Crosshair,
} from 'lucide-react';
import { formatSmcPrice } from '../utils/smcAnalytics';
import type {
  SmcEntryModelLayer,
  SmcEntryModelsReport,
} from '../utils/smcEntryModels';
import {
  getHorizonForTimeframeLabel,
  getHorizonLabel,
} from '../utils/tradeHorizon';

interface SmcEntryModelsPanelProps {
  report: SmcEntryModelsReport;
  currentPrice: number;
  alertSymbol: string;
  timeframe: string;
  onOpenAlertModal: (symbol: string, defaultPrice?: number) => void;
}

type PanelTab = 'confirmed' | 'all' | 'pd' | 'rules';

const LAYER_LABELS: Record<SmcEntryModelLayer, string> = {
  CONTEXT: '1 · Liquidity & Time',
  TRIGGER: '2 · Structure Trigger',
  COMBO: '4 · A+ Combo',
};

function dirTextClass(dir: 'BUY' | 'SELL' | 'WAIT' | null): string {
  if (dir === 'BUY') return 'text-emerald-600 dark:text-emerald-400';
  if (dir === 'SELL') return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-400 dark:text-slate-500';
}

export function SmcEntryModelsPanel({
  report,
  currentPrice,
  alertSymbol,
  timeframe,
  onOpenAlertModal,
}: SmcEntryModelsPanelProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>('confirmed');
  const { models, confirmedModels, pdArrays, silverBulletSession, brain } = report;

  const brainBorderClass =
    brain.direction === 'BUY'
      ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
      : brain.direction === 'SELL'
        ? 'border-rose-500/35 bg-rose-500/[0.04]'
        : 'border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111C]/70';

  return (
    <section
      aria-label="SMC Brain institutional entry models"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Header: Institutional SMC Brain Title + NY Silver Bullet Clock + Tab Switcher */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-start gap-2">
            <Brain className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white leading-tight">
                Institutional SMC Brain · 14-Method Confluence
              </h2>
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                {timeframe} {getHorizonLabel(getHorizonForTimeframeLabel(timeframe))} · {confirmedModels.length} confirmed / {models.length} models
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Accumulation &amp; big-money stop-hunt engine — Context · CISD/MSS/BOS · PD Arrays · Unicorn/SMT
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-mono-num text-slate-600 dark:text-slate-300">
            <Clock
              className={`w-3.5 h-3.5 ${
                silverBulletSession.active
                  ? 'text-emerald-500'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
              aria-hidden="true"
            />
            {silverBulletSession.active ? (
              <strong className="text-emerald-600 dark:text-emerald-400">
                {silverBulletSession.windowName} LIVE
              </strong>
            ) : (
              <span>SB {silverBulletSession.nyClockLabel}</span>
            )}
          </span>

          <div
            role="tablist"
            aria-label="SMC Brain views"
            className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                ['confirmed', `Confirmed (${confirmedModels.length})`],
                ['all', `All (${models.length})`],
                ['pd', `PD Arrays (${pdArrays.length})`],
                ['rules', 'Rules'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => setActiveTab(key)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Brain Accumulation & Big-Money Stop-Hunt Verdict Strip */}
      <div className={`px-4 py-3 border-b ${brainBorderClass} grid grid-cols-1 lg:grid-cols-12 gap-3 items-center`}>
        <div className="lg:col-span-6 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {brain.direction === 'BUY' && (
              <ArrowUpRight className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
            )}
            {brain.direction === 'SELL' && (
              <ArrowDownRight className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            )}
            {brain.direction === 'WAIT' && (
              <Crosshair className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            )}
            <span className={`text-xs font-bold uppercase tracking-wide ${dirTextClass(brain.direction)}`}>
              {brain.phaseLabel}
            </span>
            <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
              {brain.alignedLayers}/4 layers · {brain.score}/100
            </span>
          </div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
            {brain.headline}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {brain.playbook}
          </p>
        </div>

        {/* 4-Layer Alignment Readout */}
        <div className="lg:col-span-3 grid grid-cols-2 gap-1.5 text-[10.5px]">
          {(
            [
              ['Context', brain.layerStatus.context],
              ['Trigger', brain.layerStatus.trigger],
              ['PD Array', brain.layerStatus.pdArray],
              ['Combo', brain.layerStatus.combo],
            ] as const
          ).map(([lbl, st]) => (
            <div
              key={lbl}
              className="px-2.5 py-1.5 rounded border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 flex items-center justify-between gap-2"
            >
              <span className="text-slate-500 dark:text-slate-400">{lbl}</span>
              <span className={`font-mono-num font-bold ${dirTextClass(st)}`}>{st}</span>
            </div>
          ))}
        </div>

        {/* Big-Money Stop-Hunt Liquidity Targets */}
        <div className="lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 text-[11px]">
          <div className="px-2.5 py-1.5 rounded border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">BSL Stops ↑</span>
            <span className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
              {brain.bslTarget
                ? `${formatSmcPrice(brain.bslTarget.price, currentPrice)} (+${brain.bslTarget.distancePct.toFixed(2)}%)`
                : '—'}
            </span>
          </div>
          <div className="px-2.5 py-1.5 rounded border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">SSL Stops ↓</span>
            <span className="font-mono-num font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0">
              {brain.sslTarget
                ? `${formatSmcPrice(brain.sslTarget.price, currentPrice)} (${brain.sslTarget.distancePct.toFixed(2)}%)`
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Body Content by Active Tab */}
      <div className="p-4">
        {activeTab === 'confirmed' && (
          confirmedModels.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111C] px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-slate-900 dark:text-slate-100">No confirmed setup yet.</strong>{' '}
                Only verified entries across CRT, Turtle Soup, AMD/PO3, Silver Bullet, CISD, CHoCH/MSS, BOS, Unicorn, SMT, and HTF→LTF appear here.
              </span>
              <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                {silverBulletSession.nextWindowLabel}
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {confirmedModels.map((m) => {
                const isBuy = m.direction === 'BUY';
                return (
                  <article
                    key={m.key}
                    className={`rounded-lg border p-3.5 space-y-3 ${
                      isBuy
                        ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
                        : 'border-rose-500/35 bg-rose-500/[0.04]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-mono-num text-[11px] font-bold ${
                              isBuy
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {m.direction}
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            {m.title}
                          </h3>
                          {m.cisdConfirmed && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono-num font-semibold text-blue-600 dark:text-blue-400">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              CISD
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                          {LAYER_LABELS[m.layer]} · {m.contextLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAlertModal(alertSymbol, m.entryMid ?? currentPrice)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 shrink-0"
                      >
                        <BellPlus className="w-3 h-3" aria-hidden="true" />
                        Alert
                      </button>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                      {m.summary}
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 rounded-md overflow-hidden border border-slate-200 dark:border-slate-800 text-[11px]">
                      <div className="bg-white dark:bg-[#0B111C] px-2.5 py-2">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Entry</div>
                        <div className="font-mono-num font-semibold text-slate-900 dark:text-white mt-0.5">
                          {m.entryMid !== null ? formatSmcPrice(m.entryMid, currentPrice) : '—'}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#0B111C] px-2.5 py-2">
                        <div className="text-[10px] text-rose-600 dark:text-rose-400">Stop Loss</div>
                        <div className="font-mono-num font-semibold text-rose-700 dark:text-rose-300 mt-0.5">
                          {m.stopLoss !== null ? formatSmcPrice(m.stopLoss, currentPrice) : '—'}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#0B111C] px-2.5 py-2">
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          TP1 {m.rrTp1 ? `(${m.rrTp1}R)` : ''}
                        </div>
                        <div className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {m.tp1 !== null ? formatSmcPrice(m.tp1, currentPrice) : '—'}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#0B111C] px-2.5 py-2">
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          TP2 {m.rrTp2 ? `(${m.rrTp2}R)` : ''}
                        </div>
                        <div className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {m.tp2 !== null ? formatSmcPrice(m.tp2, currentPrice) : '—'}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}

        {activeTab === 'all' && (
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  <th className="py-2 pr-3">Layer</th>
                  <th className="py-2 px-2">Method</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">Context / Reading</th>
                  <th className="py-2 pl-2 text-right">Entry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {models.map((m) => (
                  <tr key={m.key}>
                    <td className="py-2 pr-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {LAYER_LABELS[m.layer]}
                    </td>
                    <td className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {m.shortLabel}
                    </td>
                    <td className={`py-2 px-2 font-mono-num font-bold whitespace-nowrap ${dirTextClass(m.direction)}`}>
                      {m.status === 'CONFIRMED' ? `${m.direction}${m.cisdConfirmed ? ' · CISD' : ''}` : 'WAIT'}
                    </td>
                    <td className="py-2 px-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {m.contextLabel}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono-num font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {m.status === 'CONFIRMED' && m.entryMid !== null
                        ? formatSmcPrice(m.entryMid, currentPrice)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'pd' && (
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  <th className="py-2 pr-3">PD Array Zone</th>
                  <th className="py-2 px-2 text-right">Active</th>
                  <th className="py-2 px-2">Bias</th>
                  <th className="py-2 px-2">Nearest Zone</th>
                  <th className="py-2 px-2 text-right">Distance</th>
                  <th className="py-2 pl-2">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {pdArrays.map((p) => (
                  <tr key={p.key}>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {p.label}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num text-slate-700 dark:text-slate-300">
                      {p.activeCount}
                    </td>
                    <td
                      className={`py-2 px-2 font-mono-num text-[11px] font-bold whitespace-nowrap ${
                        p.nearestDirection === 'BULLISH'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : p.nearestDirection === 'BEARISH'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {p.nearestDirection}
                    </td>
                    <td className="py-2 px-2 font-mono-num text-[11px] text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {p.nearestZoneLabel}
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {p.distancePct !== null
                        ? `${p.distancePct > 0 ? '+' : ''}${p.distancePct.toFixed(2)}%`
                        : '—'}
                    </td>
                    <td className="py-2 pl-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {p.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'rules' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-[11px]">
            {models.map((m) => (
              <div
                key={`rule-${m.key}`}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{m.title}</span>
                  <span className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
                    {m.layer}
                  </span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-400 leading-snug">
                  {m.ruleSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
