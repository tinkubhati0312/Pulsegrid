import { Anchor, ArrowLeftRight, BellPlus, Clock, Lock, ShieldCheck } from 'lucide-react';
import type { Candle } from '../types/market';
import { formatSmcPrice } from '../utils/smcAnalytics';
import type {
  MonkFibMode,
  MonkIctReport,
  MonkNegExt,
  MonkSessionClock,
  MonkTier,
} from '../utils/monkLockedFib';

export interface MonkPanelControls {
  fibMode: MonkFibMode;
  invertFib: boolean;
  negExt: MonkNegExt;
  guardMS: boolean;
  useAnchor: boolean;
  anchorTime: number | null;
  obTier: MonkTier;
  liqTier: MonkTier;
  fvgFlip: boolean;
  showBprInsteadOfFvg: boolean;
  sessionClock: MonkSessionClock;
}

interface MonkLockedFibPanelProps {
  report: MonkIctReport;
  candles: Candle[];
  controls: MonkPanelControls;
  alertSymbol: string;
  timeframe: string;
  onChangeControls: (patch: Partial<MonkPanelControls>) => void;
  onOpenAlertModal: (symbol: string, targetPrice?: number) => void;
}

function formatShortTime(unixSec: number | null, tf: string): string {
  if (unixSec === null || !Number.isFinite(unixSec)) return '—';
  const d = new Date(unixSec * 1000);
  if (tf === '1D') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function MonkLockedFibPanel({
  report,
  candles,
  controls,
  alertSymbol,
  timeframe,
  onChangeControls,
  onOpenAlertModal,
}: MonkLockedFibPanelProps) {
  const fib = report.lockedFib;
  const px = report.currentPrice || 1;

  const rawAnchorOptions = [
    { label: 'Full History', value: '' },
    ...(['30', '50', '80'] as const)
      .filter((n) => candles.length > Number(n) + 5)
      .map((n) => {
        const idx = candles.length - Number(n);
        return {
          label: `Last ${n} bars (${formatShortTime(candles[idx]?.time ?? null, timeframe)})`,
          value: String(candles[idx]?.time ?? ''),
        };
      }),
    ...report.swings
      .filter((s) => s.tier === 'IT' || s.tier === 'LT')
      .slice(-6)
      .reverse()
      .map((s) => ({
        label: `${s.label} @ ${formatSmcPrice(s.price, px)} (${formatShortTime(s.time, timeframe)})`,
        value: String(s.time),
      })),
  ];

  // Deduplicate by value so overlapping IT/LT swings or preset bar counts don't collide
  const seenAnchorValues = new Set<string>();
  const anchorOptions = rawAnchorOptions.filter((opt) => {
    if (seenAnchorValues.has(opt.value)) return false;
    seenAnchorValues.add(opt.value);
    return true;
  });

  // Sort fib levels highest price -> lowest price for intuitive ladder scan
  const sortedLevels = [...fib.levels].sort((a, b) => b.price - a.price);

  return (
    <section
      aria-label="Monk ICT Masterpiece Locked Fibonacci"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Header + Controls */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <Lock className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Monk ICT Masterpiece · Locked Fib
            </h2>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              {fib.ready
                ? `Locked ${formatSmcPrice(fib.lockL ?? 0, px)} – ${formatSmcPrice(fib.lockH ?? 0, px)}`
                : 'Awaiting external IT/LT swing pair'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num shrink-0">
            {fib.hitMajorLastBar && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 font-semibold">
                Key Fib Touch · {fib.hitMajorLabel}
              </span>
            )}
            {fib.movedFibLastBar && (
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 font-semibold">
                Anchors Updated
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <Clock className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
              {report.activeSessionName}
            </span>
          </div>
        </div>

        {/* Compact Settings Row */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <select
            aria-label="Monk Locked Fib Mode"
            value={controls.fibMode}
            onChange={(e) => onChangeControls({ fibMode: e.target.value as MonkFibMode })}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-800 dark:text-slate-100 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="SMART_EXTREME">Smart Absolute Extreme</option>
            <option value="LT_ONLY">LT (LTH–LTL)</option>
          </select>

          <select
            aria-label="Negative extension ratio"
            value={String(controls.negExt)}
            onChange={(e) =>
              onChangeControls({ negExt: Number(e.target.value) as MonkNegExt })
            }
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-800 dark:text-slate-100 font-mono-num focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="-1.616">Neg Ext -1.616</option>
            <option value="-1.618">Neg Ext -1.618</option>
          </select>

          <select
            aria-label="Order Block and Liquidity swing tier"
            value={controls.obTier}
            onChange={(e) => {
              const tier = e.target.value as MonkTier;
              onChangeControls({ obTier: tier, liqTier: tier });
            }}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-800 dark:text-slate-100 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="ST">OB/Liq: ST</option>
            <option value="IT">OB/Liq: IT</option>
            <option value="LT">OB/Liq: LT</option>
          </select>

          <select
            aria-label="Session clock timezone"
            value={controls.sessionClock}
            onChange={(e) =>
              onChangeControls({ sessionClock: e.target.value as MonkSessionClock })
            }
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-800 dark:text-slate-100 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="UTC-4">Clock: UTC-4</option>
            <option value="America/New_York">Clock: New York (DST)</option>
          </select>

          <button
            type="button"
            aria-pressed={controls.invertFib}
            onClick={() => onChangeControls({ invertFib: !controls.invertFib })}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap ${
              controls.invertFib
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
            Invert Fib
          </button>

          <button
            type="button"
            aria-pressed={controls.guardMS}
            onClick={() => onChangeControls({ guardMS: !controls.guardMS })}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap ${
              controls.guardMS
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
            }`}
          >
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            Guard MS
          </button>

          <button
            type="button"
            aria-pressed={controls.showBprInsteadOfFvg}
            onClick={() =>
              onChangeControls({ showBprInsteadOfFvg: !controls.showBprInsteadOfFvg })
            }
            className={`px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap ${
              controls.showBprInsteadOfFvg
                ? 'border-teal-500/60 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
            }`}
          >
            {controls.showBprInsteadOfFvg ? 'Mode: BPR Only' : 'Mode: FVG→IFVG'}
          </button>

          <div className="inline-flex items-center gap-1">
            <Anchor className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />
            <select
              aria-label="Anchor start point"
              value={controls.useAnchor && controls.anchorTime ? String(controls.anchorTime) : ''}
              onChange={(e) => {
                const raw = e.target.value;
                if (!raw) onChangeControls({ useAnchor: false, anchorTime: null });
                else onChangeControls({ useAnchor: true, anchorTime: Number(raw) });
              }}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-slate-800 dark:text-slate-100 font-medium max-w-[205px] focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {anchorOptions.map((opt) => (
                <option key={opt.value || 'full'} value={opt.value}>
                  {opt.value ? `Anchor: ${opt.label}` : 'Anchor: Full History'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800/80">
        {/* LEFT: Locked Fibonacci Ladder */}
        <div className="lg:col-span-7 overflow-x-auto">
          {!fib.ready ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Need at least one confirmed IT/LT High and Low swing pair after the anchor to lock Fibonacci levels. Try selecting <strong className="text-slate-700 dark:text-slate-200">Smart Absolute Extreme</strong> or <strong className="text-slate-700 dark:text-slate-200">Full History</strong>.
            </div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-[#0B111C] text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800/80">
                <tr>
                  <th className="py-2 px-3 sm:px-4 font-medium">Fib Level</th>
                  <th className="py-2 px-2.5 sm:px-3 font-medium">Price</th>
                  <th className="py-2 px-2.5 sm:px-3 font-medium text-right">Dist.</th>
                  <th className="py-2 px-3 font-medium hidden sm:table-cell">Role</th>
                  <th className="py-2 px-3 sm:px-4 font-medium text-right">Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {sortedLevels.map((lvl) => {
                  const distPct = ((lvl.price - px) / px) * 100;
                  const levelCls =
                    lvl.kind === 'OTE'
                      ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                      : lvl.kind === 'EQ'
                        ? 'text-sky-600 dark:text-sky-400 font-bold'
                        : lvl.kind === 'EDGE'
                          ? 'text-slate-900 dark:text-slate-100 font-semibold'
                          : 'text-amber-600 dark:text-amber-400 font-medium';
                  return (
                    <tr
                      key={lvl.key}
                      className={
                        lvl.touchedNow
                          ? 'bg-amber-500/10'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors'
                      }
                    >
                      <td className={`py-1.5 px-3 sm:px-4 font-mono-num whitespace-nowrap ${levelCls}`}>
                        {lvl.label}
                        {lvl.touchedNow && (
                          <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            TOUCHED
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 sm:px-3 font-mono-num font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatSmcPrice(lvl.price, px)}
                      </td>
                      <td
                        className={`py-1.5 px-2.5 sm:px-3 font-mono-num text-right whitespace-nowrap ${
                          distPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {distPct >= 0 ? '+' : ''}
                        {distPct.toFixed(2)}%
                      </td>
                      <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:table-cell">
                        {lvl.kind === 'OTE'
                          ? 'Optimal Entry'
                          : lvl.kind === 'EQ'
                            ? 'Equilibrium'
                            : lvl.kind === 'EXT'
                              ? 'Extension / Roll'
                              : lvl.kind === 'EDGE'
                                ? 'Locked Anchor'
                                : 'Retracement'}
                      </td>
                      <td className="py-1.5 px-3 sm:px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenAlertModal(alertSymbol, lvl.price)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          <BellPlus className="w-3 h-3" aria-hidden="true" />
                          Alert
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* RIGHT: ST / IT / LT Matrix, Sessions & Midnight Open, FVG->IFVG / VI */}
        <div className="lg:col-span-5 p-4 space-y-3.5 text-xs">
          {/* ST / IT / LT Tier Status */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>Structure Validation (SFP / Failed)</span>
              <span className="font-mono-num whitespace-nowrap">
                ATR10 {formatSmcPrice(report.atr10, px)} · sATR {formatSmcPrice(report.sweepAtr17, px)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {(['ST', 'IT', 'LT'] as const).map((tier) => {
                const t = report.tiers[tier];
                const dirCls =
                  t.direction === 'BULLISH'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : t.direction === 'BEARISH'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400';
                return (
                  <div
                    key={tier}
                    className="px-2 py-2 rounded border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C] min-w-0"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                        {tier}
                      </span>
                      <span className={`font-mono-num text-[9.5px] sm:text-[10px] font-bold ${dirCls}`}>
                        {t.direction}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] sm:text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                      {t.lastEvent ? t.lastEvent.label : 'No break'}
                    </div>
                    <div className="mt-0.5 text-[9.5px] sm:text-[10px] font-mono-num text-slate-400 dark:text-slate-500 whitespace-nowrap">
                      SFP {t.sfpCount} · F {t.failedCount}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* NY Midnight Open & Killzones */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                True Day Open (NY Midnight · {controls.sessionClock})
              </span>
              {report.midnightOpen ? (
                <span className="font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                  {formatSmcPrice(report.midnightOpen.price, px)}{' '}
                  <span
                    className={`text-[10.5px] font-bold ${
                      report.midnightBias === 'ABOVE'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : report.midnightBias === 'BELOW'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500'
                    }`}
                  >
                    ({report.midnightBias})
                  </span>
                </span>
              ) : (
                <span className="font-mono-num text-slate-400 text-[11px]">
                  {timeframe === '1D' ? 'Intraday only' : 'No 00:00 bar in window'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
              {report.killzones.slice(-4).map((kz) => (
                <div
                  key={kz.id}
                  className="px-2.5 py-1.5 rounded border border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-[#0B111C] flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 truncate text-slate-700 dark:text-slate-200 font-medium">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: kz.color }}
                      aria-hidden="true"
                    />
                    {kz.shortLabel}
                  </span>
                  <span className="font-mono-num text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {formatSmcPrice(kz.minL, px)}–{formatSmcPrice(kz.maxH, px)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* FVG -> IFVG / OB / VI Summary */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-4 gap-2 text-center font-mono-num">
            <div className="py-1.5 px-1 rounded bg-slate-50/70 dark:bg-[#0B111C] border border-slate-100 dark:border-slate-800/80">
              <div className="text-[10px] text-slate-400">OB / Brk</div>
              <div className="font-bold text-slate-900 dark:text-white">
                {report.orderBlocks.length}
              </div>
            </div>
            <div className="py-1.5 px-1 rounded bg-slate-50/70 dark:bg-[#0B111C] border border-slate-100 dark:border-slate-800/80">
              <div className="text-[10px] text-slate-400">IFVG Flip</div>
              <div className="font-bold text-cyan-600 dark:text-cyan-400">
                {report.fvgs.filter((g) => g.isInverted).length}
              </div>
            </div>
            <div className="py-1.5 px-1 rounded bg-slate-50/70 dark:bg-[#0B111C] border border-slate-100 dark:border-slate-800/80">
              <div className="text-[10px] text-slate-400">VI</div>
              <div className="font-bold text-sky-600 dark:text-sky-400">
                {report.volumeImbalances.length}
              </div>
            </div>
            <div className="py-1.5 px-1 rounded bg-slate-50/70 dark:bg-[#0B111C] border border-slate-100 dark:border-slate-800/80">
              <div className="text-[10px] text-slate-400">Liq Pools</div>
              <div className="font-bold text-amber-600 dark:text-amber-400">
                {report.liquidityZones.length}
              </div>
            </div>
          </div>

          {(report.sweepUpRecent || report.sweepDownRecent) && (
            <div className="text-[11px] font-medium px-2.5 py-1.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300">
              Recent liquidity sweep / SFP reclaim:{' '}
              {report.sweepUpRecent ? 'Bullish (Sell-Side swept)' : ''}
              {report.sweepUpRecent && report.sweepDownRecent ? ' · ' : ''}
              {report.sweepDownRecent ? 'Bearish (Buy-Side swept)' : ''}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
