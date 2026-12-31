import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Coins,
  Download,
  ExternalLink,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  ClosedPaperTrade,
  CryptoDeskResponse,
  PaperPosition,
} from '../types/market';
import {
  buildCryptoBrokerTicket,
  computeCryptoDailyStats,
  evaluateCryptoAutoPilot,
  exportCryptoTradesCsv,
  formatCryptoCoinQty,
  getCryptoAssetFromSymbol,
  getCryptoModeFromPosition,
  isCryptoPosition,
  type CryptoAssetFilter,
  type CryptoAutoRules,
  type CryptoDeskSymbol,
  type CryptoTradePlan,
} from '../utils/cryptoAutoTrader';
import { formatTimeShort } from '../utils/indicators';
import { XauUsdDomPanel } from './XauUsdDomPanel';

interface CryptoAutoPilotPanelProps {
  desk: CryptoDeskResponse | null;
  rules: CryptoAutoRules;
  isDark?: boolean;
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
  onUpdateRules: (patch: Partial<CryptoAutoRules>) => void;
  onExecutePlan: (plan: CryptoTradePlan) => void;
  onClosePosition: (positionId: string) => void;
  onResetCryptoPaper: () => void;
  onOpenCryptoDesk?: () => void;
  phoneView?: boolean;
}

const EXIT_REASON_LABELS: Record<ClosedPaperTrade['exitReason'], string> = {
  SL_HIT: 'SL Hit',
  T1_HIT: 'T1 Partial',
  T2_HIT: 'T2 Target',
  MANUAL: 'Manual Close',
  BIAS_REVERSAL: 'DOM Flip Exit',
};

function fmtUsd(val: number): string {
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function CryptoAutoPilotPanel({
  desk,
  rules,
  isDark = true,
  openPositions,
  closedTrades,
  onUpdateRules,
  onExecutePlan,
  onClosePosition,
  onResetCryptoPaper,
  onOpenCryptoDesk,
  phoneView = false,
}: CryptoAutoPilotPanelProps) {
  const [showSettings, setShowSettings] = useState(false);
  const [bookTab, setBookTab] = useState<'positions' | 'journal'>('positions');
  const [domSymbol, setDomSymbol] = useState<CryptoDeskSymbol>('BTC-FUT');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const evaluation = useMemo(
    () => evaluateCryptoAutoPilot(desk, rules),
    [desk, rules],
  );
  const cryptoOpen = useMemo(
    () => openPositions.filter(isCryptoPosition),
    [openPositions],
  );
  const cryptoClosed = useMemo(
    () => closedTrades.filter(isCryptoPosition),
    [closedTrades],
  );
  const dailyStats = useMemo(
    () => computeCryptoDailyStats(openPositions, closedTrades),
    [openPositions, closedTrades],
  );

  const maxDailyLossUsd = (rules.capital * rules.maxDailyLossPct) / 100;
  const lossHalted = maxDailyLossUsd > 0 && dailyStats.total <= -maxDailyLossUsd;
  const tradeCapHit = dailyStats.tradesTaken >= Math.max(1, Math.round(rules.maxTradesPerDay));
  const maxSlotsHit = cryptoOpen.length >= Math.max(1, Math.round(rules.maxOpenPositions));
  const openSymbols = useMemo(() => new Set(cryptoOpen.map((p) => p.symbol)), [cryptoOpen]);

  const totalMarginUsed = useMemo(
    () =>
      cryptoOpen.reduce(
        (s, p) => s + (p.marginRequired ?? p.entryPrice * p.quantity),
        0,
      ),
    [cryptoOpen],
  );

  const handleCopy = async (plan: CryptoTradePlan) => {
    try {
      await navigator.clipboard.writeText(buildCryptoBrokerTicket(plan));
      setCopiedId(plan.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard denials
    }
  };

  const handleExportCsv = () => {
    if (cryptoClosed.length === 0) return;
    const csv = exportCryptoTradesCsv(cryptoClosed);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `liquidity-observer-crypto-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const biasTextClass = (bias: 'bullish' | 'bearish' | 'neutral') =>
    bias === 'bullish'
      ? 'text-emerald-600 dark:text-emerald-400'
      : bias === 'bearish'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

  return (
    <div className="space-y-5">
      {/* Control Banner */}
      <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Coins className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              BTC &amp; ETH Spot + Perpetual Futures Auto-Pilot
            </h2>
            {desk?.btcFutures && desk?.ethFutures && (
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                BTC Perp{' '}
                <strong className="text-amber-600 dark:text-amber-400">
                  {fmtUsd(desk.btcFutures.price)}
                </strong>
                {' · '}ETH Perp{' '}
                <strong className="text-blue-600 dark:text-blue-400">
                  {fmtUsd(desk.ethFutures.price)}
                </strong>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Automated Spot (long-only) &amp; Perpetual Futures ({rules.futuresLeverage}×) execution using 5m momentum + 10-layer DOM pressure. Books 50% at T1 &amp; keeps remaining SL strictly at Cost.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Asset Sleeve Filter */}
          <div
            role="group"
            aria-label="Crypto asset focus"
            className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
          >
            {(['ALL', 'BTC', 'ETH'] as CryptoAssetFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onUpdateRules({ assetFilter: f })}
                aria-pressed={rules.assetFilter === f}
                className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                  rules.assetFilter === f
                    ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {f === 'ALL' ? 'BTC + ETH' : f}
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
                Crypto Auto: ON
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                Crypto Auto: OFF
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

          {onOpenCryptoDesk && (
            <button
              type="button"
              onClick={onOpenCryptoDesk}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Crypto Desk
            </button>
          )}

          <button
            type="button"
            onClick={onResetCryptoPaper}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-400 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      {/* Guards */}
      {lossHalted && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Crypto Daily Loss Limit Hit ({rules.maxDailyLossPct}%).</strong> New automated entries paused; open positions remain monitored.
          </span>
        </div>
      )}

      {!lossHalted && tradeCapHit && (
        <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Daily Crypto trade limit reached ({dailyStats.tradesTaken} / {rules.maxTradesPerDay}).</strong> New entries locked for today.
          </span>
        </div>
      )}

      {/* Rules Drawer */}
      {showSettings && (
        <section
          aria-label="Crypto Auto-Pilot settings"
          className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              BTC &amp; ETH Spot + Futures Risk &amp; Leverage Rules
            </h3>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.spotEnabled}
                  onChange={(e) => onUpdateRules({ spotEnabled: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Spot Sleeve (BUY Only)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.futuresEnabled}
                  onChange={(e) => onUpdateRules({ futuresEnabled: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Perp Futures (BUY / SELL)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.exitOnDomFlip}
                  onChange={(e) => onUpdateRules({ exitOnDomFlip: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                Exit on 10L DOM Flip
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Capital ($)</span>
              <input
                type="number"
                min={500}
                step={500}
                value={rules.capital}
                onChange={(e) =>
                  onUpdateRules({ capital: Math.max(500, Number(e.target.value) || 25_000) })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Risk / Trade (%)</span>
              <input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                value={rules.riskPerTradePct}
                onChange={(e) =>
                  onUpdateRules({
                    riskPerTradePct: Math.max(0.1, Math.min(10, Number(e.target.value) || 1)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Futures Lev (×)</span>
              <input
                type="number"
                min={1}
                max={10}
                step={1}
                value={rules.futuresLeverage}
                onChange={(e) =>
                  onUpdateRules({
                    futuresLeverage: Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 5))),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Max Open</span>
              <input
                type="number"
                min={1}
                max={4}
                step={1}
                value={rules.maxOpenPositions}
                onChange={(e) =>
                  onUpdateRules({
                    maxOpenPositions: Math.max(1, Math.min(4, Math.round(Number(e.target.value) || 2))),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Max / Day</span>
              <input
                type="number"
                min={1}
                max={20}
                step={1}
                value={rules.maxTradesPerDay}
                onChange={(e) =>
                  onUpdateRules({
                    maxTradesPerDay: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 6))),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Daily Loss (%)</span>
              <input
                type="number"
                min={0.5}
                max={15}
                step={0.5}
                value={rules.maxDailyLossPct}
                onChange={(e) =>
                  onUpdateRules({
                    maxDailyLossPct: Math.max(0.5, Math.min(15, Number(e.target.value) || 3)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">Min Conf (%)</span>
              <input
                type="number"
                min={40}
                max={95}
                step={5}
                value={rules.minConfidence}
                onChange={(e) =>
                  onUpdateRules({
                    minConfidence: Math.max(40, Math.min(95, Number(e.target.value) || 60)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400 block">DOM Trigger (%)</span>
              <input
                type="number"
                min={51}
                max={80}
                step={1}
                value={rules.domTriggerPct}
                onChange={(e) =>
                  onUpdateRules({
                    domTriggerPct: Math.max(51, Math.min(80, Number(e.target.value) || 55)),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num"
              />
            </label>
          </div>
        </section>
      )}

      {/* 4-Card KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            BTC Bias · 10L DOM
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className={`text-lg font-bold uppercase ${biasTextClass(evaluation.btcBias)}`}>
              {evaluation.btcBias}
            </span>
            <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
              {evaluation.btcScore >= 0 ? '+' : ''}
              {evaluation.btcScore}
            </span>
          </div>
          <div className="mt-1 text-[11px] font-mono-num text-slate-400">
            Perp DOM {evaluation.domBySymbol['BTC-FUT'].buyPressurePct.toFixed(1)}% Bid
          </div>
        </div>

        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            ETH Bias · 10L DOM
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className={`text-lg font-bold uppercase ${biasTextClass(evaluation.ethBias)}`}>
              {evaluation.ethBias}
            </span>
            <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
              {evaluation.ethScore >= 0 ? '+' : ''}
              {evaluation.ethScore}
            </span>
          </div>
          <div className="mt-1 text-[11px] font-mono-num text-slate-400">
            Perp DOM {evaluation.domBySymbol['ETH-FUT'].buyPressurePct.toFixed(1)}% Bid
          </div>
        </div>

        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            Today&apos;s Crypto P&amp;L
          </div>
          <div
            className={`mt-1 text-lg font-bold font-mono-num ${
              dailyStats.total > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : dailyStats.total < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {dailyStats.total >= 0 ? '+' : ''}
            {fmtUsd(dailyStats.total)}
          </div>
          <div className="mt-1 text-[11px] font-mono-num text-slate-400">
            Realized {fmtUsd(dailyStats.realized)} · Open {fmtUsd(dailyStats.unrealized)}
          </div>
        </div>

        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            Trades &amp; Margin
          </div>
          <div className="mt-1 text-lg font-bold font-mono-num text-slate-900 dark:text-white">
            {dailyStats.tradesTaken} / {rules.maxTradesPerDay} today
          </div>
          <div className="mt-1 text-[11px] font-mono-num text-slate-400">
            {cryptoOpen.length}/{rules.maxOpenPositions} open · {fmtUsd(totalMarginUsed)} used
          </div>
        </div>
      </div>

      {/* Live 4 Instrument Setup Cards + Shared 10L DOM Switcher */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.9fr)] gap-4 items-start">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {evaluation.plans.length === 0 ? (
            <div className="md:col-span-2 p-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-center text-xs text-slate-400">
              Connecting to live OKX BTC &amp; ETH Spot + Perpetual Futures feeds...
            </div>
          ) : evaluation.plans.filter((p) => p.qualified).length === 0 ? (
            <div className="md:col-span-2 p-8 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1725] text-center text-xs text-slate-500 dark:text-slate-400">
              No confirmed Crypto setup right now — setups appear automatically only once breakout/reclaim and live DOM confirm.
            </div>
          ) : (
            evaluation.plans.filter((p) => p.qualified).map((plan) => {
              const alreadyOpen = openSymbols.has(plan.symbol);
              const blocked = alreadyOpen || lossHalted || tradeCapHit || maxSlotsHit;
              const isBuy = plan.side === 'BUY';
              return (
                <article
                  key={plan.id}
                  className={`rounded-lg border p-4 bg-white dark:bg-[#0F1725] flex flex-col gap-3 ${
                    plan.qualified
                      ? 'border-emerald-500/50 dark:border-emerald-500/40'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-0.5 text-xs font-bold ${
                            isBuy
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isBuy ? (
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {plan.side}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {plan.title}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {plan.subtitle}
                      </p>
                    </div>
                    <div className="text-right font-mono-num shrink-0">
                      <div
                        className={`text-xs font-bold ${
                          plan.qualified
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {plan.qualified ? 'READY' : 'WATCH'} · {plan.confidence}%
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatCryptoCoinQty(plan.quantity, plan.asset)}
                      </div>
                    </div>
                  </div>

                  {/* Entry / SL / T1 / T2 */}
                  <div className="grid grid-cols-4 gap-2 rounded-md border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0A101B] p-2.5 text-[11px] font-mono-num">
                    <div>
                      <div className="text-[10px] font-sans text-slate-400">Entry</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {fmtUsd(plan.entryPrice)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-slate-400">Stop Loss</div>
                      <div className="font-semibold text-rose-600 dark:text-rose-400">
                        {fmtUsd(plan.stopLoss)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-slate-400">T1 (50%·Cost)</div>
                      <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {fmtUsd(plan.target1)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-slate-400">T2 (2.5R)</div>
                      <div className="font-semibold text-blue-600 dark:text-blue-400">
                        {fmtUsd(plan.target2)}
                      </div>
                    </div>
                  </div>

                  {/* Sizing & Margin Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    <span>
                      Notional <strong className="text-slate-800 dark:text-slate-200">{fmtUsd(plan.notionalUsd)}</strong>
                    </span>
                    <span>
                      Margin <strong className="text-slate-800 dark:text-slate-200">{fmtUsd(plan.marginRequired)}</strong>
                    </span>
                    <span>
                      Risk <strong className="text-rose-600 dark:text-rose-400">${plan.riskAmount.toFixed(0)}</strong>
                    </span>
                  </div>

                  {/* Gate Checklist */}
                  <div className="space-y-1 text-[11px]">
                    {plan.checks.map((chk) => (
                      <div key={chk.label} className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          {chk.passed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          )}
                          {chk.label}
                        </span>
                        <span className="font-mono-num text-[10.5px] text-slate-400 truncate">
                          {chk.detail}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Actions */}
                  <div className="mt-auto pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => onExecutePlan(plan)}
                      className={`flex-1 ${phoneView ? 'min-h-[44px] py-2' : 'py-1.5'} inline-flex items-center justify-center gap-1.5 px-3 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white transition-colors`}
                    >
                      {alreadyOpen
                        ? 'Position Open'
                        : maxSlotsHit
                          ? `Max ${rules.maxOpenPositions} Open`
                          : 'Paper Execute'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDomSymbol(plan.symbol)}
                      className={`px-3 ${phoneView ? 'min-h-[44px]' : 'py-1.5'} rounded-md border text-xs font-medium transition-colors ${
                        domSymbol === plan.symbol
                          ? 'border-amber-500/70 text-amber-600 dark:text-amber-400 bg-amber-500/10'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      DOM
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(plan)}
                      title="Copy broker order ticket"
                      className={`${phoneView ? 'min-h-[44px] min-w-[44px] inline-flex items-center justify-center' : 'p-1.5'} rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors`}
                    >
                      {copiedId === plan.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                      ) : (
                        <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Side 10-Layer DOM Inspector */}
        <div className="space-y-2.5">
          <div
            role="group"
            aria-label="Inspect Crypto 10-Layer DOM"
            className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]"
          >
            {(['BTC-SPOT', 'BTC-FUT', 'ETH-SPOT', 'ETH-FUT'] as CryptoDeskSymbol[]).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setDomSymbol(sym)}
                aria-pressed={domSymbol === sym}
                className={`flex-1 px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  domSymbol === sym
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {sym.replace('-', ' ')}
              </button>
            ))}
          </div>
          <XauUsdDomPanel
            orderBook={desk?.orderBooks[domSymbol] ?? null}
            venue="okx"
            isDark={isDark}
            loading={!desk}
            instrumentLabel={domSymbol}
            unitLabel={domSymbol.startsWith('ETH') ? 'ETH' : 'BTC'}
          />
        </div>
      </div>

      {/* Crypto Positions & Journal Book */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
        <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setBookTab('positions')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
                bookTab === 'positions'
                  ? 'border-blue-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Open Crypto Positions ({cryptoOpen.length})
            </button>
            <button
              type="button"
              onClick={() => setBookTab('journal')}
              className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
                bookTab === 'journal'
                  ? 'border-blue-600 text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Closed Crypto Journal ({cryptoClosed.length})
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={cryptoClosed.length === 0}
            className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-slate-400 disabled:opacity-40"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            Export CSV
          </button>
        </div>

        {bookTab === 'positions' ? (
          cryptoOpen.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No open BTC/ETH Spot or Futures positions. Turn on Crypto Auto or click Paper Execute on any card above.
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {cryptoOpen.map((pos) => {
                const asset = getCryptoAssetFromSymbol(pos.symbol);
                const mode = getCryptoModeFromPosition(pos);
                return (
                  <div key={pos.id} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {pos.contractLabel || pos.symbol}
                        </div>
                        <div className={`font-bold font-mono-num text-[11px] ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {pos.side} · {mode === 'SPOT' ? 'Spot 1×' : `Perp ${Math.max(1, pos.rFactorAtEntry)}×`} · {formatCryptoCoinQty(pos.quantity, asset)}
                        </div>
                      </div>
                      <div className={`text-right font-mono-num font-bold text-sm ${pos.unrealizedPnL >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {pos.unrealizedPnL >= 0 ? '+' : ''}
                        {fmtUsd(pos.unrealizedPnL)}
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-[#0A101B] border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                      <div><div className="text-[10px] text-slate-400">Entry</div><div>{fmtUsd(pos.entryPrice)}</div></div>
                      <div><div className="text-[10px] text-slate-400">Live</div><div className="font-semibold">{fmtUsd(pos.currentPrice)}</div></div>
                      <div><div className="text-[10px] text-slate-400">SL</div><div className="text-rose-600 dark:text-rose-400">{fmtUsd(pos.stopLoss)}</div></div>
                      <div><div className="text-[10px] text-slate-400">T1</div><div className="text-emerald-600 dark:text-emerald-400">{fmtUsd(pos.target1)}</div></div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onClosePosition(pos.id)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-rose-600 hover:border-rose-600 hover:text-white transition-colors"
                    >
                      Close Crypto Position
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto grid-scroll">
              <table className="w-full text-xs">
                <thead className="bg-slate-50/80 dark:bg-[#0A101B]/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-semibold">Instrument</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Side</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Qty</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Entry</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Live</th>
                    <th className="py-2.5 px-3 text-right font-semibold">SL</th>
                    <th className="py-2.5 px-3 text-right font-semibold">T1 / T2</th>
                    <th className="py-2.5 px-3 text-right font-semibold">MTM P&amp;L</th>
                    <th className="py-2.5 px-4 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {cryptoOpen.map((pos) => {
                    const asset = getCryptoAssetFromSymbol(pos.symbol);
                    const mode = getCryptoModeFromPosition(pos);
                    return (
                      <tr key={pos.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {pos.contractLabel || pos.symbol}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {mode === 'SPOT' ? 'Spot 1×' : `Perp ${Math.max(1, pos.rFactorAtEntry)}×`} ·{' '}
                            {formatTimeShort(pos.openedAt)}
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                            pos.side === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {pos.side}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatCryptoCoinQty(pos.quantity, asset)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {fmtUsd(pos.entryPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {fmtUsd(pos.currentPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                          <span className="text-rose-600 dark:text-rose-400">{fmtUsd(pos.stopLoss)}</span>
                          {pos.t1Hit && (
                            <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              SL @ Cost
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <span className={pos.t1Hit ? 'text-emerald-500 font-semibold' : ''}>
                            {fmtUsd(pos.target1)}
                            {pos.t1Hit ? ' (50%)' : ''}
                          </span>
                          {' / '}
                          <span>{fmtUsd(pos.target2)}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num font-semibold whitespace-nowrap">
                          <div
                            className={
                              pos.unrealizedPnL >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {pos.unrealizedPnL >= 0 ? '+' : ''}
                            {fmtUsd(pos.unrealizedPnL)}
                          </div>
                          {pos.t1Hit && pos.realizedPnL !== 0 && (
                            <div className="text-[10px] font-medium text-emerald-600/80 dark:text-emerald-400/80">
                              T1 +{fmtUsd(pos.realizedPnL)} booked · SL @ Cost
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onClosePosition(pos.id)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold hover:bg-rose-600 hover:border-rose-600 hover:text-white transition-colors"
                          >
                            Close
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : cryptoClosed.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No closed BTC/ETH trades recorded yet.
          </div>
        ) : phoneView ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {cryptoClosed.map((t) => (
              <div key={t.id} className="p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {t.symbol} · {t.side}
                  </div>
                  <div className={`font-mono-num font-bold ${t.pnl > 0 ? 'text-emerald-600 dark:text-emerald-400' : t.pnl < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                    {t.pnl > 0 ? '+' : ''}
                    {fmtUsd(t.pnl)}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  <span>{fmtUsd(t.entryPrice)} → {fmtUsd(t.exitPrice)}</span>
                  <span>{EXIT_REASON_LABELS[t.exitReason] ?? t.exitReason} · {formatTimeShort(t.closedAt)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full text-xs">
              <thead className="bg-slate-50/80 dark:bg-[#0A101B]/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 text-left font-semibold">Closed</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Instrument</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Side</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Qty</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Entry → Exit</th>
                  <th className="py-2.5 px-3 text-right font-semibold">P&amp;L</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Exit Reason</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {cryptoClosed.map((t) => {
                  const asset = getCryptoAssetFromSymbol(t.symbol);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatTimeShort(t.closedAt)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {t.symbol}{' '}
                        <span className="text-[10px] font-normal text-slate-400">
                          {t.sector}
                        </span>
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                          t.side === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {t.side}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatCryptoCoinQty(t.quantity, asset)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {fmtUsd(t.entryPrice)} → {fmtUsd(t.exitPrice)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num font-semibold whitespace-nowrap ${
                          t.pnl > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.pnl < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {t.pnl > 0 ? '+' : ''}
                        {fmtUsd(t.pnl)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {EXIT_REASON_LABELS[t.exitReason] ?? t.exitReason}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">
                        {t.note || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
