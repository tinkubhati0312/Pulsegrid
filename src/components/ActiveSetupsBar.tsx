import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  LOCKED_ENTRY_EVENT,
  computeEntryPnlMetrics,
  loadLockedEntryStore,
  type LockedFootprintEntry,
} from '../utils/lockedFootprintEntry';
import {
  formatInstrumentLabel,
  getActiveLockedEntries,
} from '../utils/commandIndex';
import { isEntryAllowedForTimeframeSec } from '../utils/tradeHorizon';
import type { OrderFlowInstrumentKey } from '../types/market';

interface ActiveSetupsBarProps {
  onOpenSetup: (instrumentKey: OrderFlowInstrumentKey, timeframeSec: LockedFootprintEntry['timeframeSec']) => void;
}

function fmtCompactPrice(price: number, instrumentKey: OrderFlowInstrumentKey): string {
  if (!Number.isFinite(price)) return '—';
  const decimals = instrumentKey === 'XAUUSD' ? 2 : price >= 1000 ? 0 : 2;
  return price.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * First-principles cross-desk strip: renders ONLY when at least one confirmed Footprint VCP
 * entry is actively locked (ACTIVE, PULLBACK, or TP1_HIT), so traders never lose sight of a
 * live risk-defined setup when switching to Markets, Charts, Gold, or SMC.
 */
export function ActiveSetupsBar({ onOpenSetup }: ActiveSetupsBarProps) {
  const [entries, setEntries] = useState<LockedFootprintEntry[]>(() =>
    getActiveLockedEntries(loadLockedEntryStore()).filter((e) =>
      isEntryAllowedForTimeframeSec(e.timeframeSec),
    ),
  );

  useEffect(() => {
    const sync = () =>
      setEntries(
        getActiveLockedEntries(loadLockedEntryStore()).filter((e) =>
          isEntryAllowedForTimeframeSec(e.timeframeSec),
        ),
      );
    window.addEventListener(LOCKED_ENTRY_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(LOCKED_ENTRY_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (entries.length === 0) return null;

  return (
    <div
      aria-label="Active confirmed locked setups"
      className="px-4 lg:px-6 py-1.5 border-b border-amber-500/25 bg-amber-500/[0.06] dark:bg-amber-500/[0.05] flex items-center gap-4 overflow-x-auto grid-scroll text-xs"
    >
      <span className="font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
        Active Locked
      </span>
      <div className="flex items-center gap-5 min-w-0">
        {entries.map((entry) => {
          const pnl = computeEntryPnlMetrics(entry, entry.lastSeenPrice);
          const statusLabel =
            entry.status === 'TP1_HIT'
              ? 'TP1 hit · holding TP2'
              : entry.status === 'PULLBACK'
                ? 'Pullback / retest'
                : 'Active';
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => onOpenSetup(entry.instrumentKey, entry.timeframeSec)}
              className="group inline-flex items-center gap-2 whitespace-nowrap shrink-0 text-left font-mono-num text-[11.5px] hover:underline decoration-amber-500/70 underline-offset-4"
            >
              <span
                className={`font-bold ${
                  entry.direction === 'BUY'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {entry.direction}
              </span>
              <span className="font-sans font-semibold text-slate-900 dark:text-white">
                {formatInstrumentLabel(entry.instrumentKey)}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {entry.timeframeLabel} · E ${fmtCompactPrice(entry.entry, entry.instrumentKey)} · SL $
                {fmtCompactPrice(entry.stopLoss, entry.instrumentKey)} · TP2 $
                {fmtCompactPrice(entry.exitTp2, entry.instrumentKey)}
              </span>
              <span
                className={
                  pnl.rMultiple >= 0
                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                    : 'font-semibold text-amber-700 dark:text-amber-400'
                }
              >
                {pnl.rMultiple >= 0 ? '+' : ''}
                {pnl.rMultiple.toFixed(2)}R
              </span>
              <span className="font-sans text-slate-500 dark:text-slate-400">· {statusLabel}</span>
              <ArrowUpRight className="w-3 h-3 text-slate-400 group-hover:text-amber-500 transition-colors shrink-0" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
