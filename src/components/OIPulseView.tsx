import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import type { OIBuildupLabel, OISnapshotResponse } from '../types/market';
import { formatPrice, formatSignedPct, formatTimeShort } from '../utils/indicators';
import { formatOI } from '../utils/oiAnalytics';
import { MarketDepthPanel } from './MarketDepthPanel';

interface OIPulseViewProps {
  initialSymbol?: string;
  topPickSymbols: string[];
  allNseSymbols: string[];
  onViewChart?: (symbol: string) => void;
}

const INDEX_BUTTONS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'SENSEX'] as const;

function buildupColorClass(label: OIBuildupLabel): string {
  switch (label) {
    case 'Long Buildup':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'Short Covering':
      return 'text-teal-600 dark:text-teal-400';
    case 'Short Buildup':
      return 'text-rose-600 dark:text-rose-400';
    case 'Long Unwinding':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function formatExpiryLabel(iso: string): string {
  const parsed = Date.parse(`${iso}T00:00:00`);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function OIPulseView({
  initialSymbol = 'NIFTY',
  topPickSymbols,
  allNseSymbols,
  onViewChart,
}: OIPulseViewProps) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [expiry, setExpiry] = useState<string>('');
  const [chartMode, setChartMode] = useState<'chg' | 'total'>('chg');
  const [snapshot, setSnapshot] = useState<OISnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialSymbol && initialSymbol !== symbol) {
      setSymbol(initialSymbol);
      setExpiry('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSymbol]);

  const fetchOI = useCallback(
    async (targetSymbol: string, targetExpiry: string, force = false) => {
      if (force) setRefreshing(true);
      try {
        const params = new URLSearchParams({ symbol: targetSymbol });
        if (targetExpiry) params.set('expiry', targetExpiry);
        if (force) params.set('force', '1');
        const res = await fetch(`/api/market/oi?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `OI feed HTTP ${res.status}`);
        }
        setSnapshot(data as OISnapshotResponse);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load live OI data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    setLoading(true);
    void fetchOI(symbol, expiry, false);
    const id = window.setInterval(() => {
      void fetchOI(symbol, expiry, false);
    }, 20_000);
    return () => window.clearInterval(id);
  }, [symbol, expiry, fetchOI]);

  const handleSelectSymbol = (next: string) => {
    const clean = next.toUpperCase().trim();
    if (!clean) return;
    setSymbol(clean);
    setExpiry('');
  };

  const maxBarValue = useMemo(() => {
    if (!snapshot || snapshot.strikes.length === 0) return 1;
    let peak = 1;
    for (const row of snapshot.strikes) {
      const ce = chartMode === 'chg' ? Math.abs(row.callChgOI) : row.callOI;
      const pe = chartMode === 'chg' ? Math.abs(row.putChgOI) : row.putOI;
      if (ce > peak) peak = ce;
      if (pe > peak) peak = pe;
    }
    return peak;
  }, [snapshot, chartMode]);

  const pcrTone = useMemo(() => {
    if (!snapshot) return { label: '—', cls: 'text-slate-500' };
    if (snapshot.pcr >= 1.2) return { label: 'Bullish Support', cls: 'text-emerald-600 dark:text-emerald-400' };
    if (snapshot.pcr <= 0.8) return { label: 'Bearish Resistance', cls: 'text-rose-600 dark:text-rose-400' };
    return { label: 'Balanced / Range', cls: 'text-amber-600 dark:text-amber-400' };
  }, [snapshot]);

  const netBattle = useMemo(() => {
    if (!snapshot) return { pct: 50, unwinding: false };
    const callForce = Math.max(0, snapshot.totalCallChgOI);
    const putForce = Math.max(0, snapshot.totalPutChgOI);
    const total = callForce + putForce;
    if (total <= 0) return { pct: 50, unwinding: true };
    return { pct: Math.round((putForce / total) * 100), unwinding: false };
  }, [snapshot]);

  const isIndex = INDEX_BUTTONS.includes(symbol as (typeof INDEX_BUTTONS)[number]);

  return (
    <div className="space-y-4">
      {/* Control Strip */}
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {INDEX_BUTTONS.map((idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleSelectSymbol(idx)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                  symbol === idx
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                }`}
              >
                {idx}
              </button>
            ))}
            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:inline-block" aria-hidden="true" />
            {topPickSymbols.slice(0, 5).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => handleSelectSymbol(sym)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  symbol === sym
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                    : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-500'
                }`}
              >
                {sym}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Select NSE F&O stock for OI"
              value={isIndex ? '' : symbol}
              onChange={(e) => {
                if (e.target.value) handleSelectSymbol(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="">Any F&amp;O Stock...</option>
              {allNseSymbols.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>

            {snapshot && snapshot.expiryDates.length > 0 && (
              <select
                aria-label="Select expiry date"
                value={expiry || snapshot.currentExpiry}
                onChange={(e) => setExpiry(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {snapshot.expiryDates.map((d) => (
                  <option key={d} value={d}>
                    {formatExpiryLabel(d)}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => void fetchOI(symbol, expiry, true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>

            {!isIndex && onViewChart && (
              <button
                type="button"
                onClick={() => onViewChart(symbol)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 whitespace-nowrap"
              >
                Chart
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            Live NSE F&amp;O Option Chain &amp; Change in OI ·{' '}
            <strong className="text-slate-900 dark:text-slate-200">{symbol}</strong>
            {snapshot?.lotSize ? ` · Lot ${snapshot.lotSize}` : ''}
            {snapshot?.currentExpiry ? ` · Expiry ${formatExpiryLabel(snapshot.currentExpiry)}` : ''}
          </span>
          <span className="font-mono-num">
            {snapshot ? `Updated ${formatTimeShort(snapshot.fetchedAt)} · 20s poll` : 'Loading live derivatives feed...'}
          </span>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
          <strong>{symbol} F&amp;O OI unavailable:</strong> {error}. Not all NSE cash stocks have active F&amp;O contracts — try <strong>NIFTY</strong>, <strong>BANKNIFTY</strong>, <strong>FINNIFTY</strong>, <strong>SENSEX</strong>, or another F&amp;O stock.
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !snapshot && !error && (
        <div className="p-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-center text-xs text-slate-500 dark:text-slate-400">
          Loading live Change in OI &amp; option chain for {symbol}...
        </div>
      )}

      {snapshot && (
        <>
          {/* 4-Card KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Spot &amp; Futures Buildup
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                  {formatPrice(snapshot.spotPrice, 'NSE')}
                </span>
                <span
                  className={`inline-flex items-center text-xs font-semibold font-mono-num ${
                    snapshot.spotChangePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {snapshot.spotChangePct >= 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {formatSignedPct(snapshot.spotChangePct)}
                </span>
              </div>
              <div className={`text-xs font-semibold ${buildupColorClass(snapshot.futuresBuildup)}`}>
                {snapshot.futuresBuildup}{' '}
                <span className="font-mono-num font-normal text-slate-500 dark:text-slate-400">
                  (Fut OI {formatSignedPct(snapshot.futuresChgOIPct)})
                </span>
              </div>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Put-Call Ratio (PCR)
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                  {snapshot.pcr.toFixed(2)}
                </span>
                <span className={`text-xs font-semibold ${pcrTone.cls}`}>
                  {pcrTone.label}
                </span>
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                PE {formatOI(snapshot.totalPutOI)} vs CE {formatOI(snapshot.totalCallOI)}
                {snapshot.chgPcr !== null ? ` · Chg PCR ${snapshot.chgPcr.toFixed(2)}` : ''}
              </div>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Max Pain &amp; Key OI Walls
              </div>
              <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {snapshot.maxPain.toLocaleString('en-IN')}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono-num">
                <span className="text-emerald-600 dark:text-emerald-400">
                  Supp {snapshot.putWall.strike.toLocaleString('en-IN')}
                </span>
                <span className="text-rose-600 dark:text-rose-400">
                  Res {snapshot.callWall.strike.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <span>Intraday Chg in OI Battle</span>
                <span
                  className={`font-mono-num font-bold normal-case ${
                    snapshot.netChgOI >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatOI(snapshot.netChgOI, true)}
                </span>
              </div>
              <div
                className={`h-2 w-full rounded-sm overflow-hidden flex ${
                  netBattle.unwinding
                    ? 'bg-slate-200 dark:bg-slate-700/80'
                    : 'bg-rose-500/80'
                }`}
              >
                {!netBattle.unwinding && (
                  <div
                    className="bg-emerald-500 h-full transition-all duration-300"
                    style={{ width: `${netBattle.pct}%` }}
                  />
                )}
              </div>
              <div className="flex justify-between text-[11px] font-mono-num">
                <span className={snapshot.totalPutChgOI >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}>
                  PE {formatOI(snapshot.totalPutChgOI, true)}
                </span>
                {netBattle.unwinding && (
                  <span className="text-[10px] font-sans text-slate-400 dark:text-slate-500">
                    Expiry unwinding
                  </span>
                )}
                <span className={snapshot.totalCallChgOI >= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400 dark:text-slate-500'}>
                  CE {formatOI(snapshot.totalCallChgOI, true)}
                </span>
              </div>
            </div>
          </div>

          {/* Main Grid: Change in OI Bar Chart + Top Writers & Futures */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Strike-by-Strike Change in OI Bar Chart */}
            <section
              aria-label="Strike-by-strike Open Interest comparison"
              className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {chartMode === 'chg'
                      ? 'Strike-wise Change in OI (Intraday Writers)'
                      : 'Strike-wise Total Open Interest (Walls)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Calls (CE) resistance left · Puts (PE) support right · Top CE add{' '}
                    <span className="font-mono-num text-rose-600 dark:text-rose-400">
                      {snapshot.topCallAdder.strike.toLocaleString('en-IN')} ({formatOI(snapshot.topCallAdder.chgOI, true)})
                    </span>{' '}
                    · Top PE add{' '}
                    <span className="font-mono-num text-emerald-600 dark:text-emerald-400">
                      {snapshot.topPutAdder.strike.toLocaleString('en-IN')} ({formatOI(snapshot.topPutAdder.chgOI, true)})
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setChartMode('chg')}
                    className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                      chartMode === 'chg'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Change in OI
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('total')}
                    className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                      chartMode === 'total'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Total OI
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 space-y-1.5">
                <div className="grid grid-cols-[minmax(0,1fr)_76px_minmax(0,1fr)] items-center text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 pb-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-right pr-2">Call (CE) OI</span>
                  <span className="text-center">Strike</span>
                  <span className="text-left pl-2">Put (PE) OI</span>
                </div>

                {snapshot.strikes.map((row) => {
                  const isAtm = row.strike === snapshot.atmStrike;
                  const ceVal = chartMode === 'chg' ? row.callChgOI : row.callOI;
                  const peVal = chartMode === 'chg' ? row.putChgOI : row.putOI;
                  const cePct = Math.min(100, (Math.abs(ceVal) / maxBarValue) * 100);
                  const pePct = Math.min(100, (Math.abs(peVal) / maxBarValue) * 100);

                  return (
                    <div
                      key={row.strike}
                      className={`grid grid-cols-[minmax(0,1fr)_76px_minmax(0,1fr)] items-center gap-1 py-0.5 rounded ${
                        isAtm ? 'bg-blue-50/80 dark:bg-blue-500/10' : ''
                      }`}
                    >
                      {/* CE bar growing leftward */}
                      <div className="flex items-center justify-end gap-2 pr-1">
                        <span
                          className={`text-[10px] font-mono-num shrink-0 ${
                            ceVal < 0
                              ? 'text-slate-400 dark:text-slate-500'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatOI(ceVal, chartMode === 'chg')}
                        </span>
                        <div className="flex-1 max-w-[200px] h-3.5 bg-slate-100 dark:bg-slate-800/70 rounded-xs overflow-hidden flex justify-end">
                          <div
                            className={`h-full rounded-xs transition-all duration-300 ${
                              ceVal < 0
                                ? 'bg-rose-500/30 border-l border-dashed border-rose-400'
                                : 'bg-rose-500/85'
                            }`}
                            style={{ width: `${cePct}%` }}
                          />
                        </div>
                      </div>

                      {/* Center Strike */}
                      <div
                        className={`text-center text-[11px] font-mono-num font-semibold ${
                          isAtm
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {row.strike.toLocaleString('en-IN')}
                        {isAtm && <span className="block text-[9px] leading-none font-bold">ATM</span>}
                      </div>

                      {/* PE bar growing rightward */}
                      <div className="flex items-center justify-start gap-2 pl-1">
                        <div className="flex-1 max-w-[200px] h-3.5 bg-slate-100 dark:bg-slate-800/70 rounded-xs overflow-hidden flex justify-start">
                          <div
                            className={`h-full rounded-xs transition-all duration-300 ${
                              peVal < 0
                                ? 'bg-emerald-500/30 border-r border-dashed border-emerald-400'
                                : 'bg-emerald-500/85'
                            }`}
                            style={{ width: `${pePct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[10px] font-mono-num shrink-0 ${
                            peVal < 0
                              ? 'text-slate-400 dark:text-slate-500'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {formatOI(peVal, chartMode === 'chg')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Right Stack: Futures Contracts Buildup + 5-Level DOM + Option Chain */}
            <div className="xl:col-span-5 space-y-4">
              <MarketDepthPanel
                symbol={symbol}
                defaultSegment={isIndex ? 'FNO' : 'CASH'}
                contract={isIndex ? (snapshot.contracts.find((c) => c.oi > 0)?.contract ?? snapshot.contracts[0]?.contract) : undefined}
              />

              <section
                aria-label="Futures OI buildup by expiry"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Futures Open Interest (All Expiries)
                  </h3>
                  <span className={`text-xs font-semibold font-mono-num ${buildupColorClass(snapshot.futuresBuildup)}`}>
                    {formatOI(snapshot.futuresChgOI, true)} ({formatSignedPct(snapshot.futuresChgOIPct)})
                  </span>
                </div>

                <div className="overflow-x-auto grid-scroll">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                        <th className="py-2 px-3">Contract</th>
                        <th className="py-2 px-2 text-right">LTP</th>
                        <th className="py-2 px-2 text-right">OI</th>
                        <th className="py-2 px-2 text-right">Chg OI</th>
                        <th className="py-2 px-3">Buildup</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {snapshot.contracts.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 px-3 text-center text-slate-500 dark:text-slate-400">
                            No active futures contracts reported for this symbol.
                          </td>
                        </tr>
                      ) : (
                        snapshot.contracts.map((c) => (
                          <tr key={c.contract} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {c.expiry}
                              </div>
                              <div
                                className={`text-[10px] font-mono-num ${
                                  c.changePct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatSignedPct(c.changePct)}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {formatPrice(c.ltp, 'NSE')}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatOI(c.oi)}
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-mono-num whitespace-nowrap ${
                                c.chgOI >= 0
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              <div>{formatOI(c.chgOI, true)}</div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                {formatSignedPct(c.chgOIPct)}
                              </div>
                            </td>
                            <td className={`py-2.5 px-3 font-semibold whitespace-nowrap ${buildupColorClass(c.buildup)}`}>
                              {c.buildup}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Compact Option Chain Table */}
              <section
                aria-label="Option chain table"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    ATM Option Chain (±10 Strikes)
                  </h3>
                  <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    ATM {snapshot.atmStrike.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="overflow-x-auto max-h-[380px] overflow-y-auto grid-scroll">
                  <table className="w-full text-right border-collapse text-[11px] font-mono-num">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 z-10 border-b border-slate-200 dark:border-slate-800 text-[10px] font-sans font-medium text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 px-2">CE OI</th>
                        <th className="py-2 px-2">CE Chg</th>
                        <th className="py-2 px-2">CE LTP</th>
                        <th className="py-2 px-2 text-center">Strike</th>
                        <th className="py-2 px-2">PE LTP</th>
                        <th className="py-2 px-2">PE Chg</th>
                        <th className="py-2 px-2">PE OI</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {snapshot.strikes.map((row) => {
                        const isAtm = row.strike === snapshot.atmStrike;
                        return (
                          <tr
                            key={row.strike}
                            className={
                              isAtm
                                ? 'bg-blue-50/90 dark:bg-blue-500/15 font-semibold'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }
                          >
                            <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300">
                              {formatOI(row.callOI)}
                            </td>
                            <td
                              className={`py-1.5 px-2 ${
                                row.callChgOI >= 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {formatOI(row.callChgOI, true)}
                            </td>
                            <td className="py-1.5 px-2 text-slate-900 dark:text-slate-100">
                              {row.callLTP.toFixed(1)}
                            </td>
                            <td
                              className={`py-1.5 px-2 text-center font-bold ${
                                isAtm
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {row.strike.toLocaleString('en-IN')}
                            </td>
                            <td className="py-1.5 px-2 text-slate-900 dark:text-slate-100">
                              {row.putLTP.toFixed(1)}
                            </td>
                            <td
                              className={`py-1.5 px-2 ${
                                row.putChgOI >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {formatOI(row.putChgOI, true)}
                            </td>
                            <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300">
                              {formatOI(row.putOI)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
