import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BellPlus,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Monitor,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type {
  Candle,
  CryptoChartResponse,
  CryptoDeskResponse,
  MarketChartResponse,
  StockQuote,
  XauUsdChartResponse,
  XauUsdResponse,
} from '../types/market';
import {
  analyzeSmartMoney,
  formatSmcPrice,
  type SmcActionVerdict,
} from '../utils/smcAnalytics';
import { mapAppSymbolToTradingView } from '../utils/tradingView';
import {
  analyzeSmcEntryModels,
  type SmcCorrelationContext,
} from '../utils/smcEntryModels';
import { SmcEntryModelsPanel } from './SmcEntryModelsPanel';
import { SmcStructureChart } from './SmcStructureChart';
import { analyzeMonkLockedFib } from '../utils/monkLockedFib';
import { MonkLockedFibPanel, type MonkPanelControls } from './MonkLockedFibPanel';

type SmcTimeframe = '5m' | '15m' | '1H' | '1D';

interface AssetOption {
  id: string;
  label: string;
  tvSymbol: string;
  alertSymbol: string;
  group: 'metals' | 'crypto' | 'equity';
}

const CORE_ASSETS: AssetOption[] = [
  {
    id: 'XAUUSD',
    label: 'XAU/USD',
    tvSymbol: 'OANDA:XAUUSD',
    alertSymbol: 'XAUUSD',
    group: 'metals',
  },
  {
    id: 'BTC-FUT',
    label: 'BTC Perp',
    tvSymbol: 'OKX:BTCUSDT.P',
    alertSymbol: 'BTC-FUT',
    group: 'crypto',
  },
  {
    id: 'ETH-FUT',
    label: 'ETH Perp',
    tvSymbol: 'OKX:ETHUSDT.P',
    alertSymbol: 'ETH-FUT',
    group: 'crypto',
  },
  {
    id: 'BTC-SPOT',
    label: 'BTC Spot',
    tvSymbol: 'OKX:BTCUSDT',
    alertSymbol: 'BTC-SPOT',
    group: 'crypto',
  },
  {
    id: 'ETH-SPOT',
    label: 'ETH Spot',
    tvSymbol: 'OKX:ETHUSDT',
    alertSymbol: 'ETH-SPOT',
    group: 'crypto',
  },
];

const TIMEFRAMES: SmcTimeframe[] = ['5m', '15m', '1H', '1D'];

const SMC_GLOSSARY = [
  {
    term: 'BOS (Break of Structure)',
    meaning:
      'A candle closes beyond the previous swing high (uptrend) or swing low (downtrend). Confirms institutions are still pushing the current trend.',
  },
  {
    term: 'CHoCH (Change of Character)',
    meaning:
      'The first candle close that breaks the opposite structure level after a trend. Early warning that smart money is reversing direction.',
  },
  {
    term: 'Order Block (OB)',
    meaning:
      'The last opposite candle right before a strong displacement move that caused a BOS or CHoCH. Institutions often reload orders on the retest.',
  },
  {
    term: 'Fair Value Gap (FVG)',
    meaning:
      'A 3-candle price imbalance where candle 1 and candle 3 wicks do not overlap. Price behaves like a magnet returning to fill open imbalances.',
  },
  {
    term: 'BSL / SSL Liquidity Sweep',
    meaning:
      'A quick wick above equal highs (Buy-Side Liquidity) or below equal lows (Sell-Side Liquidity) that triggers retail stop-losses and closes back inside.',
  },
  {
    term: 'Breaker Block (BB)',
    meaning:
      'An Order Block that failed after sweeping a prior swing high or low and was closed through. Its polarity flips: a broken Bullish OB turns Bearish Breaker supply.',
  },
  {
    term: 'Mitigation Block (MB)',
    meaning:
      'A failure-swing Order Block broken without a prior liquidity sweep (Lower High or Higher Low failure). Trapped participants exit on the retest before trend continuation.',
  },
  {
    term: 'Balanced Price Range (BPR)',
    meaning:
      'The overlapping price band where a Bearish FVG and an opposing Bullish FVG intersect. Represents double institutional rebalancing and high-probability reaction.',
  },
  {
    term: 'Inverse FVG (IFVG)',
    meaning:
      'A Fair Value Gap cleanly closed through by a candle body. A violated Bullish FVG flips into Bearish IFVG resistance; a violated Bearish FVG flips into Bullish IFVG support.',
  },
  {
    term: 'STL/STH · ITL/ITH · LTL/LTH',
    meaning:
      'Three-tier ICT swing hierarchy: Short-Term pivots form first; an STH flanked by lower STHs promotes to ITH; an ITH flanked by lower ITHs becomes a macro LTH (and symmetrically for lows).',
  },
  {
    term: 'Premium / Discount & OTE',
    meaning:
      'Above 50% of the dealing range is Premium (favored for selling). Below 50% is Discount (favored for buying). OTE is the 61.8%–78.6% retracement sweet spot.',
  },
];

interface SmartMoneyViewProps {
  stocks: StockQuote[];
  xauData: XauUsdResponse | null;
  cryptoData: CryptoDeskResponse | null;
  isDark: boolean;
  phoneView?: boolean;
  onTogglePhoneView?: () => void;
  onOpenAlertModal: (symbol: string, targetPrice?: number) => void;
  onOpenChart: (tvSymbol: string) => void;
}

function formatEventClock(unixSec: number, tf: SmcTimeframe): string {
  if (!Number.isFinite(unixSec)) return '—';
  const d = new Date(unixSec * 1000);
  if (tf === '1D') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function verdictTone(verdict: SmcActionVerdict): {
  text: string;
  bg: string;
  border: string;
} {
  if (verdict === 'LOOK_FOR_BUY') {
    return {
      text: 'text-emerald-700 dark:text-emerald-300',
      bg: 'bg-emerald-500/10',
      border: 'border-emerald-500/40',
    };
  }
  if (verdict === 'WAIT_FOR_DISCOUNT_BUY') {
    return {
      text: 'text-emerald-700 dark:text-emerald-400',
      bg: 'bg-emerald-500/5',
      border: 'border-emerald-500/30',
    };
  }
  if (verdict === 'LOOK_FOR_SELL') {
    return {
      text: 'text-rose-700 dark:text-rose-300',
      bg: 'bg-rose-500/10',
      border: 'border-rose-500/40',
    };
  }
  if (verdict === 'WAIT_FOR_PREMIUM_SELL') {
    return {
      text: 'text-rose-700 dark:text-rose-400',
      bg: 'bg-rose-500/5',
      border: 'border-rose-500/30',
    };
  }
  return {
    text: 'text-amber-700 dark:text-amber-300',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/35',
  };
}

export function SmartMoneyView({
  stocks,
  xauData,
  cryptoData,
  isDark,
  phoneView = false,
  onTogglePhoneView,
  onOpenAlertModal,
  onOpenChart,
}: SmartMoneyViewProps) {
  const [selectedAssetId, setSelectedAssetId] = useState<string>('XAUUSD');
  const [timeframe, setTimeframe] = useState<SmcTimeframe>('15m');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [showGuide, setShowGuide] = useState<boolean>(false);
  const [monkControls, setMonkControls] = useState<MonkPanelControls>({
    fibMode: 'SMART_EXTREME',
    invertFib: false,
    negExt: -1.616,
    guardMS: true,
    useAnchor: false,
    anchorTime: null,
    obTier: 'ST',
    liqTier: 'ST',
    fvgFlip: true,
    showBprInsteadOfFvg: false,
    sessionClock: 'UTC-4',
  });

  const selectedCore = CORE_ASSETS.find((a) => a.id === selectedAssetId) ?? null;
  const equitySymbol = selectedCore ? null : selectedAssetId;

  const equityQuote = useMemo(
    () => (equitySymbol ? stocks.find((s) => s.symbol === equitySymbol) ?? null : null),
    [equitySymbol, stocks],
  );

  const displayLabel = selectedCore ? selectedCore.label : selectedAssetId;
  const tvSymbol = selectedCore
    ? selectedCore.tvSymbol
    : mapAppSymbolToTradingView(selectedAssetId, 'US');
  const alertSymbol = selectedCore ? selectedCore.alertSymbol : selectedAssetId;

  // Match live DOM bid pressure for Gold / Crypto if loaded
  const domBuyPct = useMemo<number | null>(() => {
    if (selectedAssetId === 'XAUUSD') {
      return xauData?.orderBook?.buyPressurePct ?? null;
    }
    if (
      selectedAssetId === 'BTC-FUT' ||
      selectedAssetId === 'BTC-SPOT' ||
      selectedAssetId === 'ETH-FUT' ||
      selectedAssetId === 'ETH-SPOT'
    ) {
      return cryptoData?.orderBooks?.[selectedAssetId]?.buyPressurePct ?? null;
    }
    return null;
  }, [selectedAssetId, xauData, cryptoData]);

  const fetchCandles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let url = '';
      if (selectedAssetId === 'XAUUSD') {
        url = `/api/market/xauusd/chart?tf=${encodeURIComponent(timeframe)}`;
      } else if (
        selectedAssetId === 'BTC-FUT' ||
        selectedAssetId === 'BTC-SPOT' ||
        selectedAssetId === 'ETH-FUT' ||
        selectedAssetId === 'ETH-SPOT'
      ) {
        const asset = selectedAssetId.startsWith('BTC') ? 'BTC' : 'ETH';
        const mode = selectedAssetId.endsWith('FUT') ? 'FUT' : 'SPOT';
        url = `/api/market/crypto/chart?asset=${asset}&mode=${mode}&tf=${encodeURIComponent(timeframe)}`;
      } else {
        url = `/api/market/chart?market=US&symbol=${encodeURIComponent(selectedAssetId)}&timeframe=${encodeURIComponent(timeframe)}`;
      }

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Feed returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as
        | XauUsdChartResponse
        | CryptoChartResponse
        | MarketChartResponse;

      const list = Array.isArray(data?.candles) ? data.candles : [];
      if (list.length === 0) {
        throw new Error('No live OHLCV candles returned for this symbol and timeframe.');
      }
      setCandles(list);
      setLastUpdated(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live candles');
      setCandles([]);
    } finally {
      setLoading(false);
    }
  }, [selectedAssetId, timeframe]);

  useEffect(() => {
    void fetchCandles();
  }, [fetchCandles]);

  const report = useMemo(
    () =>
      analyzeSmartMoney(candles, {
        symbol: displayLabel,
        timeframe,
        swingLookback: timeframe === '1D' ? 2 : 3,
        domBuyPct,
      }),
    [candles, displayLabel, timeframe, domBuyPct],
  );

  const smtCorrelation = useMemo<SmcCorrelationContext | null>(() => {
    if (selectedAssetId === 'XAUUSD' && xauData) {
      const dxy = xauData.relatedAssets.find(
        (a) =>
          a.symbol.toUpperCase().includes('DX') ||
          a.shortLabel.toUpperCase().includes('DXY') ||
          a.label.toUpperCase().includes('DOLLAR'),
      );
      const spotPct = xauData.spot?.changePct;
      if (dxy && typeof spotPct === 'number' && Number.isFinite(dxy.changePct)) {
        return {
          pairLabel: 'DXY',
          relation: 'inverse',
          primaryChangePct: spotPct,
          correlatedChangePct: dxy.changePct,
          correlatedPrice: dxy.price,
        };
      }
      return null;
    }
    if (selectedAssetId === 'BTC-FUT' && cryptoData?.btcFutures && cryptoData?.ethFutures) {
      return {
        pairLabel: 'ETH Perp',
        relation: 'positive',
        primaryChangePct: cryptoData.btcFutures.changePct,
        correlatedChangePct: cryptoData.ethFutures.changePct,
        correlatedPrice: cryptoData.ethFutures.price,
      };
    }
    if (selectedAssetId === 'ETH-FUT' && cryptoData?.ethFutures && cryptoData?.btcFutures) {
      return {
        pairLabel: 'BTC Perp',
        relation: 'positive',
        primaryChangePct: cryptoData.ethFutures.changePct,
        correlatedChangePct: cryptoData.btcFutures.changePct,
        correlatedPrice: cryptoData.btcFutures.price,
      };
    }
    if (selectedAssetId === 'BTC-SPOT' && cryptoData?.btcSpot && cryptoData?.ethSpot) {
      return {
        pairLabel: 'ETH Spot',
        relation: 'positive',
        primaryChangePct: cryptoData.btcSpot.changePct,
        correlatedChangePct: cryptoData.ethSpot.changePct,
        correlatedPrice: cryptoData.ethSpot.price,
      };
    }
    if (selectedAssetId === 'ETH-SPOT' && cryptoData?.ethSpot && cryptoData?.btcSpot) {
      return {
        pairLabel: 'BTC Spot',
        relation: 'positive',
        primaryChangePct: cryptoData.ethSpot.changePct,
        correlatedChangePct: cryptoData.btcSpot.changePct,
        correlatedPrice: cryptoData.btcSpot.price,
      };
    }
    return null;
  }, [selectedAssetId, xauData, cryptoData]);

  const entryModelsReport = useMemo(
    () =>
      analyzeSmcEntryModels(candles, report, timeframe, Date.now(), {
        correlation: smtCorrelation,
        domBuyPct,
      }),
    [candles, report, timeframe, smtCorrelation, domBuyPct],
  );

  const monkTimeframeSec =
    timeframe === '5m' ? 300 : timeframe === '15m' ? 900 : timeframe === '1H' ? 3600 : 86400;

  const monkReport = useMemo(
    () =>
      analyzeMonkLockedFib(candles, {
        ...monkControls,
        timeframeSec: monkTimeframeSec,
      }),
    [candles, monkControls, monkTimeframeSec],
  );

  // Build Active Zones Ledger rows (BPR + Breaker + Mitigation + IFVG + OBs + Open FVGs + Unswept Pools)
  const zoneRows = useMemo(() => {
    const px = report.currentPrice || 1;
    const rows: Array<{
      id: string;
      type: string;
      side: 'BULLISH' | 'BEARISH' | 'LIQUIDITY';
      rangeText: string;
      mid: number;
      distancePct: number;
      status: string;
    }> = [];

    for (const bpr of report.bprs.slice(0, 4)) {
      const dist = ((bpr.mid - px) / px) * 100;
      rows.push({
        id: bpr.id,
        type: bpr.bias === 'BULLISH' ? 'Bullish BPR' : 'Bearish BPR',
        side: bpr.bias,
        rangeText: `${formatSmcPrice(bpr.low, px)} – ${formatSmcPrice(bpr.high, px)}`,
        mid: bpr.mid,
        distancePct: dist,
        status: bpr.status === 'ACTIVE' ? 'Unbalanced Double FVG' : 'Tested BPR',
      });
    }
    for (const bb of report.breakerBlocks.slice(-4).reverse()) {
      const dist = ((bb.mid - px) / px) * 100;
      rows.push({
        id: bb.id,
        type: bb.kind === 'BULLISH_BREAKER' ? 'Bullish Breaker' : 'Bearish Breaker',
        side: bb.kind === 'BULLISH_BREAKER' ? 'BULLISH' : 'BEARISH',
        rangeText: `${formatSmcPrice(bb.low, px)} – ${formatSmcPrice(bb.high, px)}`,
        mid: bb.mid,
        distancePct: dist,
        status: bb.status === 'ACTIVE' ? 'Active Flip' : 'Retested',
      });
    }
    for (const mb of report.mitigationBlocks.slice(-4).reverse()) {
      const dist = ((mb.mid - px) / px) * 100;
      rows.push({
        id: mb.id,
        type: mb.kind === 'BULLISH_MITIGATION' ? 'Bullish Mitigation' : 'Bearish Mitigation',
        side: mb.kind === 'BULLISH_MITIGATION' ? 'BULLISH' : 'BEARISH',
        rangeText: `${formatSmcPrice(mb.low, px)} – ${formatSmcPrice(mb.high, px)}`,
        mid: mb.mid,
        distancePct: dist,
        status: mb.status === 'ACTIVE' ? 'Failure Swing Flip' : 'Retested',
      });
    }
    for (const ifvg of report.inverseFvgs.slice(-4).reverse()) {
      const dist = ((ifvg.mid - px) / px) * 100;
      rows.push({
        id: ifvg.id,
        type: ifvg.kind === 'BULLISH_IFVG' ? 'Bullish IFVG' : 'Bearish IFVG',
        side: ifvg.kind === 'BULLISH_IFVG' ? 'BULLISH' : 'BEARISH',
        rangeText: `${formatSmcPrice(ifvg.low, px)} – ${formatSmcPrice(ifvg.high, px)}`,
        mid: ifvg.mid,
        distancePct: dist,
        status: ifvg.status === 'ACTIVE' ? 'Inverted Gap' : 'Tested IFVG',
      });
    }
    for (const ob of report.orderBlocks.filter((o) => !o.mitigated).slice(-4).reverse()) {
      const dist = ((ob.mid - px) / px) * 100;
      rows.push({
        id: ob.id,
        type: ob.kind === 'BULLISH_OB' ? 'Bullish OB' : 'Bearish OB',
        side: ob.kind === 'BULLISH_OB' ? 'BULLISH' : 'BEARISH',
        rangeText: `${formatSmcPrice(ob.low, px)} – ${formatSmcPrice(ob.high, px)}`,
        mid: ob.mid,
        distancePct: dist,
        status: ob.touches === 0 ? 'Fresh' : `Tested ${ob.touches}x`,
      });
    }
    for (const g of report.fvgs.filter((x) => x.status !== 'FILLED').slice(-4).reverse()) {
      const dist = ((g.mid - px) / px) * 100;
      rows.push({
        id: g.id,
        type: g.kind === 'BULLISH_FVG' ? 'Bullish FVG' : 'Bearish FVG',
        side: g.kind === 'BULLISH_FVG' ? 'BULLISH' : 'BEARISH',
        rangeText: `${formatSmcPrice(g.low, px)} – ${formatSmcPrice(g.high, px)}`,
        mid: g.mid,
        distancePct: dist,
        status: g.status === 'OPEN' ? 'Open' : 'Partial Fill',
      });
    }
    for (const p of report.liquidityPools.filter((x) => !x.swept).slice(0, 4)) {
      const dist = ((p.price - px) / px) * 100;
      rows.push({
        id: p.id,
        type: p.side === 'BSL' ? 'Buy-Side Liq (BSL)' : 'Sell-Side Liq (SSL)',
        side: 'LIQUIDITY',
        rangeText: formatSmcPrice(p.price, px),
        mid: p.price,
        distancePct: dist,
        status: p.touches >= 2 ? `Equal ${p.side === 'BSL' ? 'Highs' : 'Lows'} (${p.touches}x)` : 'Swing Level',
      });
    }

    rows.sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct));
    return rows;
  }, [report]);

  const vTone = verdictTone(report.tradePlan.verdict);
  const biasTextClass =
    report.bias === 'BULLISH'
      ? 'text-emerald-600 dark:text-emerald-400'
      : report.bias === 'BEARISH'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

  return (
    <div className="space-y-4">
      {/* Header Controls Bar */}
      <div className="space-y-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              Smart Money Concept (SMC) Desk
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live institutional structure analysis · Order Blocks, Fair Value Gaps, Liquidity Sweeps &amp; actionable execution plan
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchCandles()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => onOpenChart(tvSymbol)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/15 transition-colors whitespace-nowrap"
            >
              TradingView
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Core Asset Switcher */}
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-0.5">
              {CORE_ASSETS.map((asset) => {
                const active = selectedAssetId === asset.id;
                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => setSelectedAssetId(asset.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {asset.label}
                  </button>
                );
              })}
            </div>

            {/* US Equities Selector */}
            <select
              aria-label="Select US equity for Smart Money analysis"
              value={equitySymbol ?? ''}
              onChange={(e) => {
                if (e.target.value) setSelectedAssetId(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">US Stocks…</option>
              {stocks.slice(0, 40).map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — ${s.price.toFixed(2)}
                </option>
              ))}
            </select>
          </div>

          {/* Timeframe Switcher */}
          <div className="inline-flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {timeframe === '1H' || timeframe === '1D' ? 'Swing' : 'Intraday'}
            </span>
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-0.5">
              {TIMEFRAMES.map((tf) => {
                const active = timeframe === tf;
                return (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`px-2.5 py-1 text-xs font-mono-num font-medium rounded transition-colors ${
                      active
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tf}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && candles.length === 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-10 text-center space-y-2">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-500" />
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Analyzing live {displayLabel} ({timeframe}) structure…
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Scanning real OHLCV candles for BOS/CHoCH, Order Blocks, FVGs, and liquidity pools
          </p>
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-950/25 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-rose-800 dark:text-rose-200">
              Could not load live candle feed for {displayLabel}
            </div>
            <div className="text-xs text-rose-700/80 dark:text-rose-300/80 mt-0.5">{error}</div>
          </div>
          <button
            type="button"
            onClick={() => void fetchCandles()}
            className="px-3 py-1.5 rounded-md bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition-colors shrink-0"
          >
            Retry Feed
          </button>
        </div>
      )}

      {/* Main Report */}
      {candles.length > 0 && (
        <>
          {/* Executive Verdict Strip */}
          <section
            aria-label="Smart Money Verdict"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800/80"
          >
            <div className="p-4">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Market Bias
              </div>
              <div className={`text-base font-bold mt-1 ${biasTextClass}`}>
                {report.bias === 'BULLISH'
                  ? 'Bullish Structure'
                  : report.bias === 'BEARISH'
                    ? 'Bearish Structure'
                    : 'Consolidation / Range'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {report.structureHeadline}
              </div>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Price Zone</span>
                <span className="font-mono-num">{report.dealingRange.positionPct.toFixed(1)}%</span>
              </div>
              <div
                className={`text-base font-bold mt-1 ${
                  report.dealingRange.zone === 'DISCOUNT'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : report.dealingRange.zone === 'PREMIUM'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {report.dealingRange.zone === 'DISCOUNT'
                  ? 'Discount (Buy Area)'
                  : report.dealingRange.zone === 'PREMIUM'
                    ? 'Premium (Sell Area)'
                    : 'Equilibrium (50%)'}
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden relative">
                <div
                  className="absolute inset-y-0 left-0 w-1/2 bg-emerald-500/35"
                  aria-hidden="true"
                />
                <div
                  className="absolute inset-y-0 right-0 w-1/2 bg-rose-500/35"
                  aria-hidden="true"
                />
                <div
                  className="absolute top-0 bottom-0 w-1.5 -ml-[3px] rounded-full bg-slate-900 dark:bg-white"
                  style={{ left: `${report.dealingRange.positionPct}%` }}
                  aria-hidden="true"
                />
              </div>
            </div>

            <div className={`p-4 xl:col-span-2 ${vTone.bg}`}>
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Recommended Action</span>
                <span className="font-mono-num">
                  {displayLabel} · {formatSmcPrice(report.currentPrice, report.currentPrice)}
                  {equityQuote ? ` (${equityQuote.changePct >= 0 ? '+' : ''}${equityQuote.changePct.toFixed(2)}%)` : ''}
                </span>
              </div>
              <div className={`text-base font-bold mt-1 ${vTone.text}`}>
                {report.tradePlan.actionLabel}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                Key POI: <span className="font-mono-num">{report.tradePlan.poiLabel}</span>
              </div>
            </div>

            <div className="p-4 flex items-center justify-between sm:block">
              <div>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Confluence &amp; R:R
                </div>
                <div className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-1">
                  {report.confidencePct}%{' '}
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    · 1:{report.tradePlan.riskRewardTp2.toFixed(1)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                  {lastUpdated
                    ? `Updated ${new Date(lastUpdated).toLocaleTimeString('en-US', { hour12: false })}`
                    : `${report.candleCount} live candles`}
                </div>
              </div>
            </div>
          </section>

          {/* Market Structure Hierarchy (STL/STH · ITL/ITH · LTL/LTH) & Advanced Zones Summary */}
          <section
            aria-label="Advanced Market Structure Hierarchy"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                ICT Market Structure Hierarchy (STL/STH · ITL/ITH · LTL/LTH)
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                <span>
                  Intermediate:{' '}
                  <strong
                    className={
                      report.structureHierarchy.intermediateBias === 'BULLISH'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : report.structureHierarchy.intermediateBias === 'BEARISH'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {report.structureHierarchy.intermediateBias}
                  </strong>
                </span>
                <span>
                  Macro (LTL/LTH):{' '}
                  <strong
                    className={
                      report.structureHierarchy.macroBias === 'BULLISH'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : report.structureHierarchy.macroBias === 'BEARISH'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {report.structureHierarchy.macroBias}
                  </strong>
                </span>
                <span>
                  Zones: {report.breakerBlocks.length} BB · {report.mitigationBlocks.length} MB · {report.bprs.length} BPR · {report.inverseFvgs.length} IFVG
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
              {[
                {
                  code: 'STH',
                  title: 'Short-Term High',
                  pt: report.structureHierarchy.latestSth,
                  count: report.structureHierarchy.counts.sth,
                  cls: 'text-rose-600 dark:text-rose-400',
                },
                {
                  code: 'STL',
                  title: 'Short-Term Low',
                  pt: report.structureHierarchy.latestStl,
                  count: report.structureHierarchy.counts.stl,
                  cls: 'text-emerald-600 dark:text-emerald-400',
                },
                {
                  code: 'ITH',
                  title: 'Interm.-Term High',
                  pt: report.structureHierarchy.latestIth,
                  count: report.structureHierarchy.counts.ith,
                  cls: 'text-sky-600 dark:text-sky-400',
                },
                {
                  code: 'ITL',
                  title: 'Interm.-Term Low',
                  pt: report.structureHierarchy.latestItl,
                  count: report.structureHierarchy.counts.itl,
                  cls: 'text-sky-600 dark:text-sky-400',
                },
                {
                  code: 'LTH',
                  title: 'Long-Term High',
                  pt: report.structureHierarchy.latestLth,
                  count: report.structureHierarchy.counts.lth,
                  cls: 'text-amber-600 dark:text-amber-400',
                },
                {
                  code: 'LTL',
                  title: 'Long-Term Low',
                  pt: report.structureHierarchy.latestLtl,
                  count: report.structureHierarchy.counts.ltl,
                  cls: 'text-amber-600 dark:text-amber-400',
                },
              ].map((tier) => (
                <div
                  key={tier.code}
                  className="px-2.5 py-2 rounded-md border border-slate-100 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/50"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`font-mono-num text-[11px] font-bold ${tier.cls}`}>
                      {tier.code}
                    </span>
                    <span className="font-mono-num text-[10px] text-slate-400">
                      {tier.count}x
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {tier.pt ? formatSmcPrice(tier.pt.price, report.currentPrice) : '—'}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {tier.title}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Interactive Structure & Liquidity Chart */}
          <SmcStructureChart
            candles={candles}
            report={report}
            monkReport={monkReport}
            isDark={isDark}
          />

          {/* Monk ICT Masterpiece | Locked Fib Engine & Levels */}
          <MonkLockedFibPanel
            report={monkReport}
            candles={candles}
            controls={monkControls}
            alertSymbol={alertSymbol}
            timeframe={timeframe}
            onChangeControls={(patch) =>
              setMonkControls((prev) => ({ ...prev, ...patch }))
            }
            onOpenAlertModal={onOpenAlertModal}
          />

          {/* SMC Liquidity & Time-Price Entry Models (CRT, Turtle Soup, AMD/PO3, Silver Bullet) */}
          <SmcEntryModelsPanel
            report={entryModelsReport}
            currentPrice={report.currentPrice}
            alertSymbol={alertSymbol}
            timeframe={timeframe}
            onOpenAlertModal={onOpenAlertModal}
          />

          {/* Two-Column Institutional Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT: What Is Happening Right Now */}
            <section className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  What Is Happening Right Now
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Plain-language institutional read of current {displayLabel} order flow on {timeframe}
                </p>
              </div>

              <div className="p-4 space-y-4">
                <div className="space-y-1.5">
                  <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {report.narrativeHeadline}
                  </h3>
                  <p className="text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {report.narrativeSummary}
                  </p>
                </div>

                <ul className="space-y-2 text-[12.5px] text-slate-700 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800/70 pt-3">
                  {report.narrativeBullets.map((bullet, idx) => (
                    <li key={idx} className="flex items-start gap-2 leading-relaxed">
                      <span
                        className="mt-1.5 w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>

                {/* Recent SMC Events Timeline */}
                <div className="border-t border-slate-200/80 dark:border-slate-800/80 pt-3.5">
                  <div className="flex items-center justify-between mb-2.5">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Recent Smart Money Events
                    </h4>
                    <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                      Latest {report.recentEvents.length}
                    </span>
                  </div>
                  {report.recentEvents.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No major BOS, CHoCH, or sweep detected inside the current window yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {report.recentEvents.slice(0, 8).map((ev) => (
                        <div
                          key={ev.id}
                          className="py-2 flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono-num text-[10.5px] font-bold ${
                                  ev.direction === 'BULLISH'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {ev.kind}
                              </span>
                              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {ev.title}
                              </span>
                            </div>
                            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {ev.detail}
                            </p>
                          </div>
                          <div className="text-right font-mono-num shrink-0">
                            <div className="text-slate-900 dark:text-slate-100 font-medium">
                              {formatSmcPrice(ev.price, report.currentPrice)}
                            </div>
                            <div className="text-[10.5px] text-slate-400 dark:text-slate-500">
                              {formatEventClock(ev.time, timeframe)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* RIGHT: What You Should Do Now */}
            <section className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    What You Should Do Now
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Actionable execution blueprint &amp; confirmation checklist
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onTogglePhoneView && (
                    <button
                      type="button"
                      onClick={onTogglePhoneView}
                      aria-pressed={phoneView}
                      title="Switch Entry layout between Chrome Phone View and Desktop View"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors touch-manipulation ${
                        phoneView
                          ? 'border-blue-500/60 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {phoneView ? (
                        <Monitor className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Smartphone className="w-3 h-3" aria-hidden="true" />
                      )}
                      {phoneView ? 'Desktop' : 'Phone'}
                    </button>
                  )}
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${vTone.border} ${vTone.bg} ${vTone.text} whitespace-nowrap`}>
                    {report.bias}
                  </span>
                </div>
              </div>

              <div className="p-4 space-y-4">
                {report.tradePlan.verdict === 'LOOK_FOR_BUY' || report.tradePlan.verdict === 'LOOK_FOR_SELL' ? (
                  <>
                    {/* Key Price Levels Grid (Confirmed Setup Only) */}
                    <div className="grid grid-cols-2 gap-px bg-slate-200 dark:bg-slate-800 rounded-md overflow-hidden border border-slate-200 dark:border-slate-800">
                      <div className="bg-slate-50 dark:bg-[#0B111C] p-3">
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          Confirmed Entry Zone ({report.tradePlan.verdict === 'LOOK_FOR_BUY' ? 'BUY' : 'SELL'})
                        </div>
                        <div className="font-mono-num text-[13px] font-semibold text-slate-900 dark:text-white mt-0.5">
                          {formatSmcPrice(report.tradePlan.entryLow, report.currentPrice)} –{' '}
                          {formatSmcPrice(report.tradePlan.entryHigh, report.currentPrice)}
                        </div>
                      </div>
                      <div className="bg-slate-50 dark:bg-[#0B111C] p-3">
                        <div className="text-[10.5px] text-rose-600 dark:text-rose-400 font-medium">
                          Invalidation (Stop Loss)
                        </div>
                        <div className="font-mono-num text-[13px] font-semibold text-rose-700 dark:text-rose-300 mt-0.5">
                          {formatSmcPrice(report.tradePlan.stopLoss, report.currentPrice)}
                        </div>
                      </div>
                      <div className="bg-slate-50 dark:bg-[#0B111C] p-3">
                        <div className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-medium">
                          Target 1 (Cut 50%, SL to Cost)
                        </div>
                        <div className="font-mono-num text-[13px] font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {formatSmcPrice(report.tradePlan.tp1, report.currentPrice)}{' '}
                          <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">
                            (1:{report.tradePlan.riskRewardTp1.toFixed(1)})
                          </span>
                        </div>
                      </div>
                      <div className="bg-slate-50 dark:bg-[#0B111C] p-3">
                        <div className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-medium">
                          Target 2 (Full Liquidity)
                        </div>
                        <div className="font-mono-num text-[13px] font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {formatSmcPrice(report.tradePlan.tp2, report.currentPrice)}{' '}
                          <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">
                            (1:{report.tradePlan.riskRewardTp2.toFixed(1)})
                          </span>
                        </div>
                      </div>
                    </div>

                    <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong className="text-slate-900 dark:text-slate-100">Invalidation Rule:</strong>{' '}
                      {report.tradePlan.invalidationText}
                    </p>
                  </>
                ) : (
                  <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111C] px-3.5 py-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <strong className="text-slate-900 dark:text-slate-100">No confirmed setup yet.</strong>{' '}
                    Entry, Stop Loss, and Target levels will appear automatically once all SMC confirmations align.
                  </div>
                )}

                {/* Confirmation Checklist */}
                <div className="border-t border-slate-200/80 dark:border-slate-800/80 pt-3.5 space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Entry Confirmation Checklist
                  </h4>
                  <div className="space-y-2">
                    {report.tradePlan.checklist.map((step, i) => (
                      <div key={i} className="flex items-start gap-2.5 text-xs">
                        {step.status === 'MET' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        ) : step.status === 'WARNING' ? (
                          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {step.label}
                            </span>
                            <span
                              className={`font-mono-num text-[10px] font-bold shrink-0 ${
                                step.status === 'MET'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : step.status === 'WARNING'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {step.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {step.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Primary Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAlertModal(
                        alertSymbol,
                        report.tradePlan.verdict === 'LOOK_FOR_BUY' || report.tradePlan.verdict === 'LOOK_FOR_SELL'
                          ? report.tradePlan.entryMid
                          : report.currentPrice,
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors"
                  >
                    <BellPlus className="w-3.5 h-3.5" />
                    {report.tradePlan.verdict === 'LOOK_FOR_BUY' || report.tradePlan.verdict === 'LOOK_FOR_SELL'
                      ? `Set Alert at Entry (${formatSmcPrice(report.tradePlan.entryMid, report.currentPrice)})`
                      : 'Set Price Alert'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenChart(tvSymbol)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Chart
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Active Zones Ledger Table */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Active Institutional Zones &amp; Liquidity Ledger
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Sorted by closest distance from current price ({formatSmcPrice(report.currentPrice, report.currentPrice)})
                </p>
              </div>
              <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                {zoneRows.length} active levels
              </span>
            </div>

            {zoneRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No unmitigated Order Blocks, Breaker/Mitigation Blocks, BPR/IFVG, or resting Liquidity Pools detected on this window.
              </div>
            ) : phoneView ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {zoneRows.map((row) => (
                  <div key={row.id} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-semibold ${
                          row.side === 'BULLISH'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.side === 'BEARISH'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {row.type}
                      </span>
                      <span
                        className={`font-mono-num font-semibold ${
                          row.distancePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {row.distancePct >= 0 ? '+' : ''}
                        {row.distancePct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num font-medium text-slate-900 dark:text-slate-100">
                        {row.rangeText}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenAlertModal(alertSymbol, row.mid)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/60"
                      >
                        <BellPlus className="w-3.5 h-3.5" />
                        Alert
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {row.status}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-[#0B111C] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Zone Type</th>
                      <th className="py-2.5 px-4 font-medium">Price Level / Range</th>
                      <th className="py-2.5 px-4 font-medium text-right">Distance</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {zoneRows.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-medium whitespace-nowrap">
                          <span
                            className={
                              row.side === 'BULLISH'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : row.side === 'BEARISH'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                            }
                          >
                            {row.type}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono-num text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.rangeText}
                        </td>
                        <td
                          className={`py-2.5 px-4 font-mono-num text-right whitespace-nowrap ${
                            row.distancePct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {row.distancePct >= 0 ? '+' : ''}
                          {row.distancePct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {row.status}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenAlertModal(alertSymbol, row.mid)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/60 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                          >
                            <BellPlus className="w-3 h-3" />
                            Alert
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Collapsible SMC Concept Guide */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              aria-expanded={showGuide}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <BookOpen className="w-4 h-4 text-amber-500" />
                Smart Money Concepts Quick Reference Guide
              </span>
              {showGuide ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {showGuide && (
              <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800/70 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {SMC_GLOSSARY.map((item) => (
                  <div key={item.term} className="space-y-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.term}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {item.meaning}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
