import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  OctagonAlert,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  Mt5CreateOrderInput,
  Mt5ExecutionMode,
  Mt5OrderStatus,
  Mt5Settings,
  Mt5StatusResponse,
} from '../types/market';
import { formatTimeShort } from '../utils/indicators';
import {
  calculateMt5RiskLots,
  computeMt5LedgerStats,
  estimateMt5XauMargin,
  exportMt5OrdersCsv,
} from '../utils/mt5Risk';

interface Mt5BridgePanelProps {
  status: Mt5StatusResponse | null;
  loading: boolean;
  error: string | null;
  liveXauPrice?: number;
  liveXauSpread?: number;
  onRefresh: () => void;
  onUpdateSettings: (patch: Partial<Mt5Settings>) => Promise<void>;
  onPunchOrder: (input: Mt5CreateOrderInput) => Promise<{ ok: boolean; error?: string }>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onClearDryRun?: () => Promise<number>;
  onKillSwitch: (active: boolean, closeAll: boolean) => Promise<void>;
  phoneView?: boolean;
}

const STATUS_STYLE: Record<Mt5OrderStatus, string> = {
  DRY_RUN: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
  QUEUED: 'text-blue-700 dark:text-blue-300 bg-blue-500/10 border-blue-500/30',
  SENT: 'text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border-indigo-500/30',
  FILLED: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  REJECTED: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
  CANCELLED: 'text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/30',
};

const MODE_LABELS: Array<{ id: Mt5ExecutionMode; label: string; desc: string }> = [
  { id: 'dry_run', label: 'Dry-Run', desc: 'Simulates risk checks & logs orders without broker execution.' },
  { id: 'ea_bridge', label: 'MT5 EA Bridge', desc: 'Direct HTTPS polling from LiquidityObserver_MT5_Bridge.mq5 inside your MT5 terminal.' },
  { id: 'metaapi', label: 'MetaApi Cloud', desc: 'Optional server-side forwarding using METAAPI_* secrets.' },
];

export function Mt5BridgePanel({
  status,
  loading,
  error,
  liveXauPrice = 0,
  liveXauSpread = 0,
  onRefresh,
  onUpdateSettings,
  onPunchOrder,
  onCancelOrder,
  onClearDryRun,
  onKillSwitch,
  phoneView = false,
}: Mt5BridgePanelProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [confirmKillCloseAll, setConfirmKillCloseAll] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<'ALL' | 'FILLED' | 'QUEUED' | 'DRY_RUN' | 'REJECTED'>('ALL');
  const [clearingDryRun, setClearingDryRun] = useState(false);

  // Local controlled draft for non-secret settings
  const settings = status?.settings;
  const [xauBrokerSym, setXauBrokerSym] = useState(settings?.symbolMap.XAUUSD ?? 'XAUUSD');
  const [defaultLots, setDefaultLots] = useState(String(settings?.defaultLots ?? 0.01));
  const [maxLots, setMaxLots] = useState(String(settings?.maxLots ?? 0.1));
  const [maxOrdersPerDay, setMaxOrdersPerDay] = useState(String(settings?.maxOrdersPerDay ?? 10));
  const [slippagePoints, setSlippagePoints] = useState(String(settings?.slippagePoints ?? 30));
  const [magicNumber, setMagicNumber] = useState(String(settings?.magicNumber ?? 20261229));
  const [maxSpreadUsd, setMaxSpreadUsd] = useState(String(settings?.maxSpreadUsd ?? 1.5));

  // Manual test ticket & risk-lot calculator state
  const [testSide, setTestSide] = useState<'BUY' | 'SELL'>('BUY');
  const [testLots, setTestLots] = useState(String(settings?.defaultLots ?? 0.01));
  const [testSlOffset, setTestSlOffset] = useState('8');
  const [testTpOffset, setTestTpOffset] = useState('16');
  const [calcRiskPct, setCalcRiskPct] = useState('1');
  const [calcCustomEquity, setCalcCustomEquity] = useState('10000');
  const [punching, setPunching] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setXauBrokerSym(settings.symbolMap.XAUUSD ?? 'XAUUSD');
    setDefaultLots(String(settings.defaultLots));
    setMaxLots(String(settings.maxLots));
    setMaxOrdersPerDay(String(settings.maxOrdersPerDay));
    setSlippagePoints(String(settings.slippagePoints));
    setMagicNumber(String(settings.magicNumber));
    setMaxSpreadUsd(String(settings.maxSpreadUsd));
  }, [
    settings?.symbolMap.XAUUSD,
    settings?.defaultLots,
    settings?.maxLots,
    settings?.maxOrdersPerDay,
    settings?.slippagePoints,
    settings?.magicNumber,
    settings?.maxSpreadUsd,
  ]);

  const appOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url';

  const ledgerStats = useMemo(
    () => computeMt5LedgerStats(status?.orders ?? []),
    [status?.orders],
  );
  const filteredOrders = useMemo(() => {
    const list = status?.orders ?? [];
    if (ledgerFilter === 'ALL') return list;
    if (ledgerFilter === 'QUEUED') return list.filter((o) => o.status === 'QUEUED' || o.status === 'SENT');
    return list.filter((o) => o.status === ledgerFilter);
  }, [status?.orders, ledgerFilter]);

  const effectiveEquity =
    status?.account && status.account.equity > 0
      ? status.account.equity
      : Math.max(100, Number(calcCustomEquity) || 10000);
  const effectiveLeverage =
    status?.account && status.account.leverage > 0 ? status.account.leverage : 100;
  const lotCalc = useMemo(
    () =>
      calculateMt5RiskLots({
        equity: effectiveEquity,
        riskPct: Math.max(0.1, Number(calcRiskPct) || 1),
        slDistanceUsd: Math.max(0.5, Number(testSlOffset) || 8),
        maxLots: Math.max(0.01, Number(maxLots) || settings?.maxLots || 0.1),
      }),
    [effectiveEquity, calcRiskPct, testSlOffset, maxLots, settings?.maxLots],
  );
  const estMarginUsd = useMemo(
    () =>
      estimateMt5XauMargin({
        lots: Math.max(0.01, Number(testLots) || 0.01),
        price: liveXauPrice > 0 ? liveXauPrice : 3000,
        leverage: effectiveLeverage,
      }),
    [testLots, liveXauPrice, effectiveLeverage],
  );
  const estTicketRiskUsd = Number(
    (Math.max(0.01, Number(testLots) || 0.01) * 100 * Math.max(0.5, Number(testSlOffset) || 8)).toFixed(2),
  );

  const handleExportCsv = () => {
    const list = status?.orders ?? [];
    if (list.length === 0) return;
    const csv = exportMt5OrdersCsv(list);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `liquidity-observer-mt5-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearDryRun = async () => {
    if (!onClearDryRun) return;
    setClearingDryRun(true);
    setActionFeedback(null);
    try {
      const removed = await onClearDryRun();
      setActionFeedback({
        tone: 'ok',
        text:
          removed > 0
            ? `Cleared ${removed} Dry-Run / Cancelled row${removed === 1 ? '' : 's'}. Real broker fills preserved.`
            : 'No Dry-Run or Cancelled entries to clear.',
      });
    } catch {
      setActionFeedback({ tone: 'err', text: 'Unable to clear Dry-Run ledger entries.' });
    } finally {
      setClearingDryRun(false);
    }
  };

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(appOrigin);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    setActionFeedback(null);
    try {
      const cleanSym = xauBrokerSym.trim() || 'XAUUSD';
      await onUpdateSettings({
        symbolMap: {
          ...(settings?.symbolMap ?? {}),
          XAUUSD: cleanSym,
          MGC: cleanSym,
          GC: cleanSym,
        },
        defaultLots: Math.max(0.01, Number(defaultLots) || 0.01),
        maxLots: Math.max(0.01, Number(maxLots) || 0.1),
        maxOrdersPerDay: Math.max(1, Math.round(Number(maxOrdersPerDay) || 10)),
        slippagePoints: Math.max(0, Math.round(Number(slippagePoints) || 30)),
        magicNumber: Math.max(1, Math.round(Number(magicNumber) || 20261229)),
        maxSpreadUsd: Math.max(0.1, Number(maxSpreadUsd) || 1.5),
      });
      setActionFeedback({ tone: 'ok', text: 'MT5 broker mapping & risk guards updated.' });
    } catch (err) {
      setActionFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save MT5 settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPunch = async () => {
    setPunching(true);
    setActionFeedback(null);
    const refPrice = liveXauPrice > 0 ? liveXauPrice : 3000;
    const slDist = Math.max(1, Number(testSlOffset) || 8);
    const tpDist = Math.max(1, Number(testTpOffset) || 16);
    const stopLoss =
      testSide === 'BUY'
        ? Number((refPrice - slDist).toFixed(2))
        : Number((refPrice + slDist).toFixed(2));
    const target =
      testSide === 'BUY'
        ? Number((refPrice + tpDist).toFixed(2))
        : Number((refPrice - tpDist).toFixed(2));

    const res = await onPunchOrder({
      action: testSide,
      symbol: 'XAUUSD',
      lots: Math.max(0.01, Number(testLots) || 0.01),
      entryPrice: Number(refPrice.toFixed(2)),
      stopLoss,
      target,
      spreadUsd: liveXauSpread > 0 ? liveXauSpread : undefined,
      comment: 'PG_MANUAL_TEST',
      source: 'manual',
    });
    setPunching(false);
    if (res.ok) {
      setActionFeedback({
        tone: 'ok',
        text:
          settings?.executionMode === 'dry_run'
            ? `Dry-Run ${testSide} XAUUSD recorded in ledger.`
            : `${testSide} XAUUSD sent to MT5 execution queue.`,
      });
    } else {
      setActionFeedback({ tone: 'err', text: res.error ?? 'Order rejected.' });
    }
  };

  const mode = settings?.executionMode ?? 'dry_run';
  const killActive = Boolean(settings?.killSwitchActive);
  const autoPunch = Boolean(settings?.autoPunch);
  const connected = Boolean(status?.connected);

  const badgeText = killActive
    ? 'KILL SWITCH ACTIVE'
    : mode === 'dry_run'
      ? 'DRY-RUN SANDBOX'
      : connected
        ? mode === 'ea_bridge'
          ? `EA LIVE · ${status?.heartbeatAgeSec ?? 0}s ago`
          : 'METAAPI ARMED'
        : mode === 'ea_bridge'
          ? status?.eaSecretConfigured
            ? 'WAITING FOR MT5 EA'
            : 'EA SECRET NOT SET'
          : 'METAAPI NOT SET';

  const badgeClass = killActive
    ? 'border-rose-500/50 bg-rose-500/15 text-rose-600 dark:text-rose-400'
    : mode === 'dry_run'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
      : connected
        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';

  const account = status?.account ?? null;

  return (
    <div className="space-y-5">
      {/* Top MT5 Control Banner */}
      <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                MetaTrader 5 (MT5) Execution Bridge
              </h2>
              <span className={`px-2 py-0.5 text-[10.5px] font-bold font-mono-num rounded border ${badgeClass}`}>
                {badgeText}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Password-less auto-trade punching for any MT5 broker via our direct Expert Advisor or optional MetaApi Cloud. Server secrets never enter the browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto xl:shrink-0">
            <button
              type="button"
              onClick={() => void onUpdateSettings({ autoPunch: !autoPunch })}
              disabled={killActive || !status}
              aria-pressed={autoPunch}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap disabled:opacity-45 ${
                autoPunch
                  ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500'
              }`}
            >
              {autoPunch ? (
                <>
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  Auto-Punch: ON
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  Auto-Punch: OFF
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-400 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>

            {killActive ? (
              <button
                type="button"
                onClick={() => void onKillSwitch(false, false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-amber-600 border border-amber-600 text-white hover:bg-amber-700 whitespace-nowrap"
              >
                Disarm Kill Switch
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmKillCloseAll((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-rose-600 border border-rose-600 text-white hover:bg-rose-700 whitespace-nowrap"
              >
                <OctagonAlert className="w-3.5 h-3.5" aria-hidden="true" />
                Kill Switch
              </button>
            )}
          </div>
        </div>

        {/* Inline Kill Switch Confirmation (avoids window.confirm) */}
        {confirmKillCloseAll && !killActive && (
          <div className="p-3 rounded-md border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-rose-800 dark:text-rose-200">
              <strong>Activate MT5 Kill Switch?</strong> This immediately stops Auto-Punch and cancels all queued orders.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmKillCloseAll(false);
                  void onKillSwitch(true, false);
                }}
                className="px-3 py-1.5 rounded font-semibold bg-rose-600 text-white hover:bg-rose-700 whitespace-nowrap"
              >
                Halt &amp; Cancel Queue
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmKillCloseAll(false);
                  void onKillSwitch(true, true);
                }}
                className="px-3 py-1.5 rounded font-semibold border border-rose-600 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white whitespace-nowrap"
              >
                Halt + Close All MT5
              </button>
              <button
                type="button"
                onClick={() => setConfirmKillCloseAll(false)}
                className="px-2.5 py-1.5 rounded text-slate-600 dark:text-slate-300 hover:underline"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Execution Mode Switcher */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {MODE_LABELS.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void onUpdateSettings({ executionMode: item.id })}
                className={`p-3 text-left rounded-md border transition-colors ${
                  active
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.label}
                  </span>
                  {active && (
                    <span className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
                      Active
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>

        {/* Secret Readiness + EA Download Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              {status?.eaSecretConfigured ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
              )}
              Server <code className="font-mono-num text-[11px]">MT5_BRIDGE_SECRET</code>:{' '}
              <strong>{status?.eaSecretConfigured ? 'Set' : 'Not set'}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              {status?.metaApiConfigured ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              )}
              Optional <code className="font-mono-num text-[11px]">METAAPI_*</code>:{' '}
              <strong>{status?.metaApiConfigured ? 'Set' : 'Not set'}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyOrigin()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap"
            >
              {copiedUrl ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {copiedUrl ? 'URL Copied' : 'Copy WebRequest URL'}
            </button>

            <a
              href="/api/mt5/ea/download"
              download="LiquidityObserver_MT5_Bridge.mq5"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 dark:bg-blue-600 text-white font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download MT5 EA (.mq5)
            </a>
          </div>
        </div>

        {(error || actionFeedback) && (
          <div
            className={`px-3 py-2 rounded-md border text-xs flex items-center gap-2 ${
              error || actionFeedback?.tone === 'err'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {error || actionFeedback?.tone === 'err' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{error ?? actionFeedback?.text}</span>
          </div>
        )}
      </div>

      {/* Live MT5 Account Telemetry */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">MT5 Balance</div>
          <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {account ? `${account.currency} ${account.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
            {account ? `${account.broker || 'MT5'} · ${account.server}` : 'Awaiting EA heartbeat'}
          </div>
        </div>
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Equity</div>
          <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {account ? `${account.currency} ${account.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
            {account ? (account.tradeAllowed ? 'Algo Trading ON' : 'Algo Trading OFF') : 'No terminal link yet'}
          </div>
        </div>
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Free Margin</div>
          <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {account ? `${account.currency} ${account.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono-num">
            {account ? `Level ${account.marginLevel.toFixed(0)}% · 1:${account.leverage}` : 'Margin telemetry'}
          </div>
        </div>
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">MT5 Orders Today</div>
          <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {status?.ordersToday ?? 0} / {settings?.maxOrdersPerDay ?? 10}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono-num">
            {status?.queuedCount ?? 0} queued for EA
          </div>
        </div>
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] col-span-2 lg:col-span-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Live XAU/USD Ref</div>
          <div className="mt-1 text-base font-bold font-mono-num text-amber-600 dark:text-amber-400">
            {liveXauPrice > 0 ? `$${liveXauPrice.toFixed(2)}` : '—'}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono-num">
            Spread {liveXauSpread > 0 ? `$${liveXauSpread.toFixed(2)}` : '—'} (cap ${(settings?.maxSpreadUsd ?? 1.5).toFixed(2)})
          </div>
        </div>
      </div>

      {/* Config + Quick Test Ticket */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Broker Symbol Mapping &amp; Risk Guards
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Match your MT5 Market Watch gold symbol (e.g. XAUUSD, XAUUSDm, XAUUSD.raw, GOLD).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings?.syncExits ?? true)}
                onChange={(e) => void onUpdateSettings({ syncExits: e.target.checked })}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              Sync T1/Cost/Exits
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400 col-span-2 sm:col-span-2">
              <span className="block">MT5 Gold Symbol</span>
              <input
                type="text"
                value={xauBrokerSym}
                onChange={(e) => setXauBrokerSym(e.target.value)}
                placeholder="XAUUSDm"
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Default Lots</span>
              <input
                type="number"
                min={0.01}
                max={5}
                step={0.01}
                value={defaultLots}
                onChange={(e) => setDefaultLots(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max Lots Cap</span>
              <input
                type="number"
                min={0.01}
                max={5}
                step={0.01}
                value={maxLots}
                onChange={(e) => setMaxLots(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max Orders / Day</span>
              <input
                type="number"
                min={1}
                max={100}
                step={1}
                value={maxOrdersPerDay}
                onChange={(e) => setMaxOrdersPerDay(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Max Spread ($)</span>
              <input
                type="number"
                min={0.1}
                max={25}
                step={0.1}
                value={maxSpreadUsd}
                onChange={(e) => setMaxSpreadUsd(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Slippage (pts)</span>
              <input
                type="number"
                min={0}
                max={500}
                step={5}
                value={slippagePoints}
                onChange={(e) => setSlippagePoints(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Magic Number</span>
              <input
                type="number"
                min={1}
                step={1}
                value={magicNumber}
                onChange={(e) => setMagicNumber(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => void handleSaveConfig()}
              disabled={saving || !status}
              className="px-4 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save MT5 Risk Rules'}
            </button>
          </div>
        </section>

        {/* Manual Test Order Ticket */}
        <section className="lg:col-span-5 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] flex flex-col justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Quick Punch Ticket ({xauBrokerSym || 'XAUUSD'})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {mode === 'dry_run'
                ? 'Dry-Run is active: test risk validation safely with zero broker risk.'
                : 'Live mode active: commands are sent directly to your MT5 bridge queue.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTestSide('BUY')}
              className={`${phoneView ? 'min-h-[44px]' : 'py-1.5'} text-xs font-bold rounded-md border transition-colors ${
                testSide === 'BUY'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              BUY
            </button>
            <button
              type="button"
              onClick={() => setTestSide('SELL')}
              className={`${phoneView ? 'min-h-[44px]' : 'py-1.5'} text-xs font-bold rounded-md border transition-colors ${
                testSide === 'SELL'
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              SELL
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">Lots</span>
              <input
                type="number"
                min={0.01}
                max={5}
                step={0.01}
                value={testLots}
                onChange={(e) => setTestLots(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">SL Offset ($)</span>
              <input
                type="number"
                min={1}
                step={0.5}
                value={testSlOffset}
                onChange={(e) => setTestSlOffset(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="block">TP Offset ($)</span>
              <input
                type="number"
                min={1}
                step={0.5}
                value={testTpOffset}
                onChange={(e) => setTestTpOffset(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          {/* Risk-% → MT5 Lot Auto-Sizer */}
          <div className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                <Calculator className="w-3.5 h-3.5 text-blue-500" aria-hidden="true" />
                Risk-% Auto-Lot ({account ? 'Live MT5 Equity' : 'Sample Equity'})
              </span>
              <button
                type="button"
                onClick={() => setTestLots(lotCalc.lots.toFixed(2))}
                className="px-2 py-0.5 rounded font-semibold text-blue-600 dark:text-blue-400 border border-blue-500/40 hover:bg-blue-500/10 whitespace-nowrap"
              >
                Use {lotCalc.lots.toFixed(2)} lots
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {!account && (
                <label className="space-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                  <span className="block">Equity ($)</span>
                  <input
                    type="number"
                    min={100}
                    step={500}
                    value={calcCustomEquity}
                    onChange={(e) => setCalcCustomEquity(e.target.value)}
                    className="w-full px-2 py-1 text-[11px] font-mono-num rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
              )}
              <label className={`space-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 ${account ? 'col-span-2' : ''}`}>
                <span className="block">Risk / Trade (%)</span>
                <input
                  type="number"
                  min={0.1}
                  max={5}
                  step={0.25}
                  value={calcRiskPct}
                  onChange={(e) => setCalcRiskPct(e.target.value)}
                  className="w-full px-2 py-1 text-[11px] font-mono-num rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400">
              <span>
                Est. Risk <strong className="text-rose-600 dark:text-rose-400">${estTicketRiskUsd.toFixed(2)}</strong>
                {lotCalc.cappedByMaxLots ? ' · cap hit' : ''}
              </span>
              <span>
                Est. Margin <strong className="text-slate-700 dark:text-slate-200">${estMarginUsd.toFixed(2)}</strong> (1:{effectiveLeverage})
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleTestPunch()}
            disabled={punching || killActive || !status}
            className={`w-full ${phoneView ? 'min-h-[44px]' : 'py-2'} inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-amber-600 text-white hover:opacity-90 disabled:opacity-45`}
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {punching
              ? 'Sending...'
              : mode === 'dry_run'
                ? `Simulate ${testSide} XAUUSD`
                : `Punch ${testSide} to MT5`}
          </button>
        </section>
      </div>

      {/* Live MT5 Terminal Open Positions */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            MT5 Open Positions ({status?.positions.length ?? 0})
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Synced live from MT5 EA heartbeat
          </span>
        </div>
        <div className={phoneView ? '' : 'overflow-x-auto grid-scroll'}>
          {!status || status.positions.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No open MT5 positions reported yet.
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {status.positions.map((pos) => (
                <div key={pos.ticket} className="p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {pos.symbol} <span className="font-mono-num text-slate-400">#{pos.ticket}</span>
                      </div>
                      <div className={`font-bold font-mono-num text-[11px] ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {pos.side} · {pos.lots.toFixed(2)} Lots
                      </div>
                    </div>
                    <div className={`font-mono-num font-bold text-sm ${pos.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {pos.profit >= 0 ? '+' : ''}{pos.profit.toFixed(2)}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 p-2 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] font-mono-num">
                    <div><div className="text-[10px] text-slate-400">Open → Now</div><div>{pos.openPrice.toFixed(2)} → {pos.currentPrice.toFixed(2)}</div></div>
                    <div><div className="text-[10px] text-slate-400">SL</div><div>{pos.stopLoss > 0 ? pos.stopLoss.toFixed(2) : '—'}</div></div>
                    <div><div className="text-[10px] text-slate-400">TP</div><div>{pos.takeProfit > 0 ? pos.takeProfit.toFixed(2) : '—'}</div></div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void onPunchOrder({
                          action: 'PARTIAL_CLOSE',
                          symbol: pos.symbol,
                          ticket: pos.ticket,
                          closeFraction: 0.5,
                          comment: 'PG_PARTIAL_50',
                          source: 'manual',
                        })
                      }
                      className="min-h-[44px] px-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:border-amber-500"
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onPunchOrder({
                          action: 'MODIFY_SL',
                          symbol: pos.symbol,
                          ticket: pos.ticket,
                          stopLoss: pos.openPrice,
                          target: pos.takeProfit > 0 ? pos.takeProfit : undefined,
                          comment: 'PG_SL_COST',
                          source: 'manual',
                        })
                      }
                      className="min-h-[44px] px-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:border-blue-500"
                    >
                      SL→Cost
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onPunchOrder({
                          action: 'CLOSE',
                          symbol: pos.symbol,
                          ticket: pos.ticket,
                          comment: 'PG_MANUAL_CLOSE',
                          source: 'manual',
                        })
                      }
                      className="min-h-[44px] px-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:border-rose-500"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <table className="w-full min-w-[720px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                  <th className="py-2 px-3">Ticket</th>
                  <th className="py-2 px-2.5">Symbol</th>
                  <th className="py-2 px-2.5">Side</th>
                  <th className="py-2 px-2.5 text-right">Lots</th>
                  <th className="py-2 px-2.5 text-right">Open → Now</th>
                  <th className="py-2 px-2.5 text-right">SL / TP</th>
                  <th className="py-2 px-2.5 text-right">Profit</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {status.positions.map((pos) => (
                  <tr key={pos.ticket} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-mono-num text-slate-500 dark:text-slate-400">#{pos.ticket}</td>
                    <td className="py-2 px-2.5 font-semibold text-slate-900 dark:text-slate-100">{pos.symbol}</td>
                    <td className={`py-2 px-2.5 font-bold font-mono-num ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {pos.side}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono-num">{pos.lots.toFixed(2)}</td>
                    <td className="py-2 px-2.5 text-right font-mono-num">{pos.openPrice.toFixed(2)} → {pos.currentPrice.toFixed(2)}</td>
                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-500 dark:text-slate-400">
                      {pos.stopLoss > 0 ? pos.stopLoss.toFixed(2) : '—'} / {pos.takeProfit > 0 ? pos.takeProfit.toFixed(2) : '—'}
                    </td>
                    <td className={`py-2 px-2.5 text-right font-mono-num font-bold ${pos.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {pos.profit >= 0 ? '+' : ''}{pos.profit.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void onPunchOrder({
                              action: 'PARTIAL_CLOSE',
                              symbol: pos.symbol,
                              ticket: pos.ticket,
                              closeFraction: 0.5,
                              comment: 'PG_PARTIAL_50',
                              source: 'manual',
                            })
                          }
                          className="px-2 py-1 text-[10.5px] font-semibold rounded border border-slate-300 dark:border-slate-700 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400"
                        >
                          50%
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onPunchOrder({
                              action: 'MODIFY_SL',
                              symbol: pos.symbol,
                              ticket: pos.ticket,
                              stopLoss: pos.openPrice,
                              target: pos.takeProfit > 0 ? pos.takeProfit : undefined,
                              comment: 'PG_SL_COST',
                              source: 'manual',
                            })
                          }
                          className="px-2 py-1 text-[10.5px] font-semibold rounded border border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          SL→Cost
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onPunchOrder({
                              action: 'CLOSE',
                              symbol: pos.symbol,
                              ticket: pos.ticket,
                              comment: 'PG_MANUAL_CLOSE',
                              source: 'manual',
                            })
                          }
                          className="px-2.5 py-1 text-[10.5px] font-semibold rounded border border-slate-300 dark:border-slate-700 hover:border-rose-500 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          Close
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Execution Ledger */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Execution Ledger ({ledgerStats.total})
            </h3>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
              Filled <strong className="text-emerald-600 dark:text-emerald-400">{ledgerStats.filled}</strong> · Dry-Run <strong>{ledgerStats.dryRun}</strong> · Rejected <strong className="text-rose-600 dark:text-rose-400">{ledgerStats.rejected}</strong>
              {ledgerStats.filled + ledgerStats.rejected > 0 ? ` · ${ledgerStats.fillRatePct}% fill rate` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
              {(['ALL', 'FILLED', 'QUEUED', 'DRY_RUN', 'REJECTED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLedgerFilter(f)}
                  className={`px-2 py-0.5 rounded font-medium whitespace-nowrap ${
                    ledgerFilter === f
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {f === 'DRY_RUN' ? 'Dry-Run' : f.charAt(0) + f.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!status || status.orders.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              CSV
            </button>
            {onClearDryRun && (
              <button
                type="button"
                onClick={() => void handleClearDryRun()}
                disabled={clearingDryRun || ledgerStats.dryRun + ledgerStats.cancelled === 0}
                title="Clears only Dry-Run and Cancelled entries (keeps real broker fills)"
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 disabled:opacity-40 whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                Clear Dry-Run
              </button>
            )}
          </div>
        </div>
        <div className={phoneView ? '' : 'overflow-x-auto grid-scroll'}>
          {filteredOrders.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {status && status.orders.length > 0
                ? 'No commands match this status filter.'
                : <>No MT5 commands logged yet. Use the Quick Punch Ticket above or click <strong>MT5</strong> on a XAUUSD or Gold Futures setup.</>}
            </div>
          ) : phoneView ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredOrders.map((ord) => (
                <div key={ord.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`font-bold font-mono-num ${ord.action === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : ord.action === 'SELL' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'}`}>
                        {ord.action} {ord.brokerSymbol}
                      </span>
                      <span className="font-mono-num text-slate-500 dark:text-slate-400">
                        {ord.lots > 0 ? `${ord.lots.toFixed(2)}L` : ''}
                      </span>
                    </div>
                    <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${STATUS_STYLE[ord.status]}`}>
                      {ord.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    <span>
                      Fill {ord.fillPrice ? ord.fillPrice.toFixed(2) : ord.entryPrice > 0 ? ord.entryPrice.toFixed(2) : 'MKT'} · SL {ord.stopLoss > 0 ? ord.stopLoss.toFixed(2) : '—'}
                    </span>
                    <span>{formatTimeShort(ord.createdAt)}</span>
                  </div>
                  {(ord.error || ord.comment) && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {ord.brokerTicket ? `#${ord.brokerTicket}` : ord.error ? ord.error : ord.comment}
                    </div>
                  )}
                  {ord.status === 'QUEUED' && (
                    <button
                      type="button"
                      onClick={() => void onCancelOrder(ord.id)}
                      className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      Cancel Queued Order
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <table className="w-full min-w-[880px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-2.5">Action</th>
                  <th className="py-2.5 px-2.5">Symbol</th>
                  <th className="py-2.5 px-2.5 text-right">Lots</th>
                  <th className="py-2.5 px-2.5 text-right">Entry / Fill</th>
                  <th className="py-2.5 px-2.5 text-right">SL / TP</th>
                  <th className="py-2.5 px-2.5">Source</th>
                  <th className="py-2.5 px-2.5">Status</th>
                  <th className="py-2.5 px-3">Ticket / Note</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatTimeShort(ord.createdAt)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 font-bold font-mono-num whitespace-nowrap ${
                        ord.action === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ord.action === 'SELL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {ord.action}
                    </td>
                    <td className="py-2.5 px-2.5 font-semibold font-mono-num text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {ord.brokerSymbol}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num">
                      {ord.lots > 0 ? ord.lots.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                      {ord.fillPrice ? ord.fillPrice.toFixed(2) : ord.entryPrice > 0 ? ord.entryPrice.toFixed(2) : 'MKT'}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {ord.stopLoss > 0 ? ord.stopLoss.toFixed(2) : '—'} / {ord.target > 0 ? ord.target.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-500 dark:text-slate-400 capitalize whitespace-nowrap">
                      {ord.source.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${STATUS_STYLE[ord.status]}`}>
                        {ord.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-slate-500 dark:text-slate-400 max-w-[200px] truncate" title={ord.error ?? ord.comment}>
                      {ord.brokerTicket ? `#${ord.brokerTicket}` : ord.error ? ord.error : ord.comment}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {ord.status === 'QUEUED' ? (
                        <button
                          type="button"
                          onClick={() => void onCancelOrder(ord.id)}
                          className="px-2 py-0.5 text-[10.5px] font-semibold rounded border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                        >
                          Cancel
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* 4-Step Setup Checklist */}
      <section className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0f172a] space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
          4-Step Direct MT5 Connection Guide (No Python Required)
        </h3>
        <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-600 dark:text-slate-300">
          <li className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
            <div className="font-semibold text-slate-900 dark:text-slate-100">1. Add Bridge Secret</div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              In AI Studio Secrets, add <code className="font-mono-num">MT5_BRIDGE_SECRET</code> (any random 20+ character token) and restart.
            </p>
          </li>
          <li className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
            <div className="font-semibold text-slate-900 dark:text-slate-100">2. Compile the EA</div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Download <code className="font-mono-num">LiquidityObserver_MT5_Bridge.mq5</code>, place in MT5 <code className="font-mono-num">MQL5/Experts/</code>, and press F7 in MetaEditor.
            </p>
          </li>
          <li className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
            <div className="font-semibold text-slate-900 dark:text-slate-100">3. Allow WebRequest</div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              In MT5 go to <strong>Tools → Options → Expert Advisors</strong>, check Allow WebRequest, and paste the copied URL above.
            </p>
          </li>
          <li className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725]">
            <div className="font-semibold text-slate-900 dark:text-slate-100">4. Attach &amp; Go Live</div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Drag the EA onto any chart, enter <code className="font-mono-num">InpBridgeToken</code>, enable Algo Trading, then switch mode to <strong>MT5 EA Bridge</strong>.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
