import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Move, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { Candle } from '../types/market';
import { formatSmcPrice, type SmcAnalysisReport } from '../utils/smcAnalytics';
import type { MonkIctReport } from '../utils/monkLockedFib';
import {
  computeChartBounds,
  createDefaultViewport,
  isViewportModified,
  panViewport,
  zoomViewportX,
  zoomViewportY,
  type ChartViewport,
} from '../utils/smcChartViewport';

interface SmcStructureChartProps {
  candles: Candle[];
  report: SmcAnalysisReport;
  monkReport?: MonkIctReport | null;
  isDark: boolean;
}

interface LayerState {
  orderBlocks: boolean;
  advancedBlocks: boolean;
  fvgs: boolean;
  bprIfvg: boolean;
  structure: boolean;
  hierarchy: boolean;
  liquidity: boolean;
  range: boolean;
  lockedFib: boolean;
  killzones: boolean;
  monkExtras: boolean;
}

function formatCandleTime(unixSec: number, timeframe: string): string {
  if (!Number.isFinite(unixSec)) return '—';
  const d = new Date(unixSec * 1000);
  if (timeframe === '1D') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatAxisPrice(val: number, ref: number): string {
  if (!Number.isFinite(val)) return '—';
  const abs = Math.abs(ref);
  const d = abs >= 1000 ? 0 : abs >= 1 ? 2 : 4;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

export function SmcStructureChart({
  candles,
  report,
  monkReport = null,
  isDark,
}: SmcStructureChartProps) {
  const [layers, setLayers] = useState<LayerState>({
    orderBlocks: true,
    advancedBlocks: true,
    fvgs: true,
    bprIfvg: true,
    structure: true,
    hierarchy: true,
    liquidity: true,
    range: true,
    lockedFib: true,
    killzones: true,
    monkExtras: true,
  });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [freeMove, setFreeMove] = useState<boolean>(false);
  const [tallMode, setTallMode] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isCompactWidth, setIsCompactWidth] = useState<boolean>(false);
  const [viewport, setViewport] = useState<ChartViewport>(() =>
    createDefaultViewport(candles.length),
  );
  const clipId = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragModeRef = useRef<'none' | 'pan' | 'yscale' | 'pinch'>('none');
  const lastPinchDistRef = useRef<number | null>(null);
  const freeMoveRef = useRef(freeMove);
  freeMoveRef.current = freeMove;

  // Detect narrow mobile container width so SVG labels & candles remain crisp
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      setIsCompactWidth(el.clientWidth > 0 && el.clientWidth < 600);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset viewport cleanly when switching symbol or timeframe
  const resetKey = `${report.symbol}:${report.timeframe}`;
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setViewport(createDefaultViewport(candles.length));
      setHoverIdx(null);
    }
  }, [resetKey, candles.length]);

  const toggleLayer = (key: keyof LayerState) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resetViewport = () => {
    setViewport(createDefaultViewport(candles.length));
    setHoverIdx(null);
  };

  const view = useMemo(() => {
    const dr = report.dealingRange;
    const bounds = computeChartBounds(
      candles,
      viewport,
      report.currentPrice,
      layers.range ? { high: dr.high, low: dr.low } : null,
    );
    const slice = candles.slice(bounds.sliceStart, bounds.sliceEnd);
    const spanBars = Math.max(1, bounds.rightIndex - bounds.leftIndex);
    return {
      ...bounds,
      startIdx: bounds.sliceStart,
      slice,
      count: slice.length,
      spanBars,
    };
  }, [candles, viewport, report.currentPrice, report.dealingRange, layers.range]);

  const viewModified = isViewportModified(viewport, candles.length);

  // Responsive SVG coordinate system (desktop pixel-identical, mobile enlarged for clarity)
  const width = isCompactWidth ? 560 : 1040;
  const height = tallMode
    ? isCompactWidth
      ? 500
      : 580
    : isCompactWidth
      ? 360
      : 430;
  const padLeft = isCompactWidth ? 10 : 16;
  const padRight = isCompactWidth ? 58 : 84;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const stepX = plotW / view.spanBars;
  const bodyW = Math.max(2, Math.min(18, stepX * 0.64));

  const xForGlobal = (globalIdx: number) =>
    padLeft + (globalIdx + 0.5 - view.leftIndex) * stepX;
  const xForLocal = (localIdx: number) => xForGlobal(view.sliceStart + localIdx);
  const yForPrice = (price: number) =>
    padTop + ((view.yMax - price) / view.ySpan) * plotH;

  const clampY = (y: number) => Math.max(padTop, Math.min(padTop + plotH, y));

  // Non-passive wheel handler for smooth zoom when Free Move is active or Ctrl/Meta/Shift held
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const wantZoom = freeMoveRef.current || e.ctrlKey || e.metaKey || e.shiftKey;
      if (!wantZoom) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const plotFrac = Math.max(
        0,
        Math.min(1, (relX * width - padLeft) / Math.max(1, plotW)),
      );
      const zoomOut = e.deltaY > 0;
      if (e.shiftKey || relX * width >= width - padRight) {
        setViewport((prev) => zoomViewportY(prev, zoomOut ? 0.88 : 1.14));
      } else {
        setViewport((prev) =>
          zoomViewportX(prev, candles.length, zoomOut ? 1.16 : 0.86, plotFrac),
        );
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [candles.length, width, plotW, padLeft, padRight]);

  // Palette adapted cleanly to light/dark themes
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.16)';
  const axisText = isDark ? '#94A3B8' : '#64748B';
  const bullColor = isDark ? '#10B981' : '#059669';
  const bearColor = isDark ? '#F43F5E' : '#E11D48';
  const eqColor = isDark ? '#94A3B8' : '#64748B';
  const oteFill = isDark ? 'rgba(245,158,11,0.10)' : 'rgba(245,158,11,0.13)';
  const oteStroke = isDark ? 'rgba(251,191,36,0.45)' : 'rgba(217,119,6,0.45)';
  const premiumFill = isDark ? 'rgba(244,63,94,0.055)' : 'rgba(225,29,72,0.045)';
  const discountFill = isDark ? 'rgba(16,185,129,0.055)' : 'rgba(5,150,105,0.045)';
  const obBullFill = isDark ? 'rgba(16,185,129,0.16)' : 'rgba(5,150,105,0.13)';
  const obBearFill = isDark ? 'rgba(244,63,94,0.16)' : 'rgba(225,29,72,0.13)';
  const fvgBullFill = isDark ? 'rgba(56,189,248,0.14)' : 'rgba(2,132,199,0.11)';
  const fvgBearFill = isDark ? 'rgba(251,146,60,0.14)' : 'rgba(234,88,12,0.11)';
  const bslColor = isDark ? '#FBBF24' : '#D97706';
  const sslColor = isDark ? '#38BDF8' : '#0284C7';

  // Price axis ticks
  const ticks = useMemo(() => {
    const num = 6;
    return Array.from({ length: num }, (_, i) => {
      const price = view.yMin + (view.ySpan * i) / (num - 1);
      return { price, y: yForPrice(price) };
    });
  }, [view.yMin, view.ySpan]);

  // Time axis labels (spaced by pixel gap and kept clear of left/right edges)
  const timeTicks = useMemo(() => {
    if (view.count === 0) return [];
    const targetTicks = isCompactWidth ? 5 : 7;
    const minPxGap = isCompactWidth ? 68 : 84;
    const step = Math.max(1, Math.floor(view.count / targetTicks));
    const list: Array<{ idx: number; x: number; label: string }> = [];
    for (let i = 0; i < view.count; i += step) {
      const x = xForLocal(i);
      if (x < padLeft + 24 || x > width - padRight - 24) continue;
      if (list.length > 0 && x - list[list.length - 1].x < minPxGap) continue;
      list.push({
        idx: i,
        x,
        label: formatCandleTime(view.slice[i].time, report.timeframe),
      });
    }
    return list;
  }, [view.slice, view.count, view.leftIndex, view.sliceStart, stepX, isCompactWidth, padLeft, padRight, width, report.timeframe]);

  const hoveredCandle =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < view.count ? view.slice[hoverIdx] : null;

  const hoveredContext = useMemo(() => {
    if (!hoveredCandle) return null;
    const p = hoveredCandle.close;
    const zoneLabel =
      p >= report.dealingRange.equilibrium * 1.0005
        ? 'Premium'
        : p <= report.dealingRange.equilibrium * 0.9995
          ? 'Discount'
          : 'Equilibrium';
    const inOb = report.orderBlocks.find((o) => !o.mitigated && p >= o.low && p <= o.high);
    const inFvg = report.fvgs.find((g) => g.status !== 'FILLED' && p >= g.low && p <= g.high);
    const inBreaker = report.breakerBlocks.find((b) => p >= b.low && p <= b.high);
    const inMitigation = report.mitigationBlocks.find((m) => p >= m.low && p <= m.high);
    const inBpr = report.bprs.find((b) => p >= b.low && p <= b.high);
    const inIfvg = report.inverseFvgs.find((g) => p >= g.low && p <= g.high);
    return { zoneLabel, inOb, inFvg, inBreaker, inMitigation, inBpr, inIfvg };
  }, [hoveredCandle, report]);

  const activeObs = useMemo(
    () =>
      report.orderBlocks
        .filter((o) => !o.mitigated)
        .filter((o) => o.high >= view.yMin && o.low <= view.yMax)
        .slice(-6),
    [report.orderBlocks, view.yMin, view.yMax],
  );

  const activeBreakers = useMemo(
    () =>
      report.breakerBlocks
        .filter((b) => b.high >= view.yMin && b.low <= view.yMax)
        .slice(-4),
    [report.breakerBlocks, view.yMin, view.yMax],
  );

  const activeMitigations = useMemo(
    () =>
      report.mitigationBlocks
        .filter((m) => m.high >= view.yMin && m.low <= view.yMax)
        .slice(-4),
    [report.mitigationBlocks, view.yMin, view.yMax],
  );

  const activeFvgs = useMemo(
    () =>
      report.fvgs
        .filter((g) => g.status !== 'FILLED')
        .filter((g) => g.high >= view.yMin && g.low <= view.yMax)
        .slice(-6),
    [report.fvgs, view.yMin, view.yMax],
  );

  const activeBprs = useMemo(
    () =>
      report.bprs
        .filter((b) => b.high >= view.yMin && b.low <= view.yMax)
        .slice(0, 4),
    [report.bprs, view.yMin, view.yMax],
  );

  const activeIfvgs = useMemo(
    () =>
      report.inverseFvgs
        .filter((g) => g.high >= view.yMin && g.low <= view.yMax)
        .slice(-4),
    [report.inverseFvgs, view.yMin, view.yMax],
  );

  const visibleBreaks = useMemo(
    () =>
      report.structureBreaks.filter(
        (b) => b.breakIndex >= view.startIdx && b.price >= view.yMin && b.price <= view.yMax,
      ),
    [report.structureBreaks, view.startIdx, view.yMin, view.yMax],
  );

  const visiblePools = useMemo(
    () =>
      report.liquidityPools
        .filter((p) => !p.swept && p.price >= view.yMin && p.price <= view.yMax)
        .slice(0, 5),
    [report.liquidityPools, view.yMin, view.yMax],
  );

  const visibleSweeps = useMemo(
    () => report.sweeps.filter((s) => s.index >= view.startIdx),
    [report.sweeps, view.startIdx],
  );

  const visibleSwings = useMemo(
    () =>
      report.swings.filter(
        (s) => (s.label || s.tier) && s.index >= view.startIdx && s.price >= view.yMin && s.price <= view.yMax,
      ),
    [report.swings, view.startIdx, view.yMin, view.yMax],
  );

  const dr = report.dealingRange;
  const currentY = clampY(yForPrice(report.currentPrice));
  const eqY = clampY(yForPrice(dr.equilibrium));
  const highY = clampY(yForPrice(dr.high));
  const lowY = clampY(yForPrice(dr.low));
  const oteTopY = clampY(
    yForPrice(report.bias === 'BEARISH' ? dr.oteShortHigh : dr.oteLongHigh),
  );
  const oteBotY = clampY(
    yForPrice(report.bias === 'BEARISH' ? dr.oteShortLow : dr.oteLongLow),
  );

  const updateHoverFromClientX = (clientX: number, rect: DOMRect) => {
    if (view.count === 0) return;
    const scaleX = width / Math.max(1, rect.width);
    const svgX = (clientX - rect.left) * scaleX;
    if (svgX < padLeft || svgX > width - padRight) {
      setHoverIdx(null);
      return;
    }
    const globalIdx = Math.floor(view.leftIndex + (svgX - padLeft) / stepX);
    const localIdx = globalIdx - view.sliceStart;
    if (localIdx >= 0 && localIdx < view.count) setHoverIdx(localIdx);
    else setHoverIdx(null);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const isTouch = e.pointerType === 'touch';
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = width / Math.max(1, rect.width);
    const svgX = (e.clientX - rect.left) * scaleX;

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragModeRef.current = 'pinch';
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (svgX >= width - padRight && (!isTouch || freeMove)) {
      dragModeRef.current = 'yscale';
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (!isTouch || freeMove) {
      dragModeRef.current = 'pan';
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      updateHoverFromClientX(e.clientX, rect);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const prevPt = pointersRef.current.get(e.pointerId);
    if (prevPt) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (dragModeRef.current === 'pinch' && pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const prevDist = lastPinchDistRef.current;
      if (prevDist && dist > 8) {
        const midX = (pts[0].x + pts[1].x) / 2;
        const relX = (midX - rect.left) / Math.max(1, rect.width);
        const anchorFrac = Math.max(
          0,
          Math.min(1, (relX * width - padLeft) / Math.max(1, plotW)),
        );
        const factor = prevDist / dist;
        setViewport((prev) => zoomViewportX(prev, candles.length, factor, anchorFrac));
      }
      lastPinchDistRef.current = dist;
      return;
    }

    if (dragModeRef.current === 'yscale' && prevPt) {
      const dy = e.clientY - prevPt.y;
      if (dy !== 0) {
        setViewport((prev) => zoomViewportY(prev, dy > 0 ? 0.985 : 1.015));
      }
      return;
    }

    if (dragModeRef.current === 'pan' && prevPt) {
      const dx = e.clientX - prevPt.x;
      const dy = e.clientY - prevPt.y;
      const renderedPlotW = Math.max(1, rect.width * (plotW / width));
      const renderedPlotH = Math.max(1, rect.height * (plotH / height));
      const allowY = freeMove || e.shiftKey;
      setViewport((prev) =>
        panViewport(prev, candles.length, dx, dy, renderedPlotW, renderedPlotH, allowY),
      );
      return;
    }

    updateHoverFromClientX(e.clientX, rect);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (pointersRef.current.size < 2) lastPinchDistRef.current = null;
    if (pointersRef.current.size === 0) {
      dragModeRef.current = 'none';
      setIsDragging(false);
    } else if (pointersRef.current.size === 1) {
      dragModeRef.current = freeMove ? 'pan' : 'none';
    }
  };

  const layerButtons: Array<{ key: keyof LayerState; label: string; dotClass: string }> = [
    { key: 'orderBlocks', label: 'Order Blocks', dotClass: 'bg-emerald-500' },
    { key: 'advancedBlocks', label: 'Breaker / Mitig.', dotClass: 'bg-purple-500' },
    { key: 'fvgs', label: 'FVG', dotClass: 'bg-sky-500' },
    { key: 'bprIfvg', label: 'BPR / IFVG', dotClass: 'bg-teal-500' },
    { key: 'structure', label: 'BOS / CHoCH', dotClass: 'bg-violet-500' },
    { key: 'hierarchy', label: 'STL / ITL / LTL', dotClass: 'bg-amber-400' },
    { key: 'liquidity', label: 'Liquidity & Sweeps', dotClass: 'bg-amber-500' },
    { key: 'range', label: 'Premium / Discount', dotClass: 'bg-slate-400' },
    { key: 'lockedFib', label: 'Locked Fib', dotClass: 'bg-emerald-400' },
    { key: 'killzones', label: 'Killzones / TDO', dotClass: 'bg-orange-500' },
    { key: 'monkExtras', label: 'SFP / VI', dotClass: 'bg-cyan-400' },
  ];

  return (
    <section
      aria-label="Smart Money Structure Chart"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Chart Header + Layer Toggles */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Structure &amp; Liquidity Map
          </h2>
          <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
            {report.symbol} · {report.timeframe} · {view.count} candles
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Chart overlays">
          {layerButtons.map((btn) => {
            const on = layers[btn.key];
            return (
              <button
                key={btn.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleLayer(btn.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  on
                    ? 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${on ? btn.dotClass : 'bg-slate-300 dark:bg-slate-700'}`}
                  aria-hidden="true"
                />
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive OHLC Readout Bar */}
      <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/70 dark:bg-[#0B111C] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num min-h-[28px]">
        {hoveredCandle ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">
              {formatCandleTime(hoveredCandle.time, report.timeframe)}
            </span>
            <span>O {formatSmcPrice(hoveredCandle.open, report.currentPrice)}</span>
            <span>H {formatSmcPrice(hoveredCandle.high, report.currentPrice)}</span>
            <span>L {formatSmcPrice(hoveredCandle.low, report.currentPrice)}</span>
            <span
              className={
                hoveredCandle.close >= hoveredCandle.open
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }
            >
              C {formatSmcPrice(hoveredCandle.close, report.currentPrice)}
            </span>
            {hoveredContext && (
              <span className="text-amber-600 dark:text-amber-400">
                · {hoveredContext.zoneLabel}
                {hoveredContext.inBpr
                  ? ` · Inside ${hoveredContext.inBpr.bias === 'BULLISH' ? 'Bull' : 'Bear'} BPR`
                  : ''}
                {hoveredContext.inBreaker
                  ? ` · Inside ${hoveredContext.inBreaker.kind === 'BULLISH_BREAKER' ? 'Bull BB' : 'Bear BB'}`
                  : ''}
                {hoveredContext.inMitigation
                  ? ` · Inside ${hoveredContext.inMitigation.kind === 'BULLISH_MITIGATION' ? 'Bull MB' : 'Bear MB'}`
                  : ''}
                {hoveredContext.inIfvg
                  ? ` · Inside ${hoveredContext.inIfvg.kind === 'BULLISH_IFVG' ? 'Bull IFVG' : 'Bear IFVG'}`
                  : ''}
                {hoveredContext.inOb
                  ? ` · Inside ${hoveredContext.inOb.kind === 'BULLISH_OB' ? 'Bull OB' : 'Bear OB'}`
                  : ''}
                {hoveredContext.inFvg
                  ? ` · Inside ${hoveredContext.inFvg.kind === 'BULLISH_FVG' ? 'Bull FVG' : 'Bear FVG'}`
                  : ''}
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-500 dark:text-slate-400">
            <span>Hover chart to inspect OHLC &amp; active SMC zones</span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              EQ 50%: <strong className="text-slate-700 dark:text-slate-200">{formatSmcPrice(dr.equilibrium, report.currentPrice)}</strong>
            </span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">
              Range: {formatSmcPrice(dr.low, report.currentPrice)} – {formatSmcPrice(dr.high, report.currentPrice)}
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2.5 text-[10px] font-sans text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-emerald-500/25 border border-emerald-500/60" aria-hidden="true" />
            OB
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-purple-500/25 border border-purple-500/70" aria-hidden="true" />
            Breaker/MB
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-sky-500/20 border border-dashed border-sky-500/70" aria-hidden="true" />
            FVG
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2 rounded-[1px] bg-teal-500/25 border border-teal-500/80" aria-hidden="true" />
            BPR/IFVG
          </span>
        </div>
      </div>

      {/* Free Move & Zoom Toolbar */}
      <div className="px-3 sm:px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/40 dark:bg-[#0C1320] flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-between sm:justify-start">
          <button
            type="button"
            aria-pressed={freeMove}
            onClick={() => setFreeMove((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded border font-medium transition-colors whitespace-nowrap touch-manipulation ${
              freeMove
                ? 'border-amber-500/70 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400'
            }`}
          >
            <Move className="w-3 h-3" aria-hidden="true" />
            <span className="sm:hidden">{freeMove ? 'Free ON' : 'Free Move'}</span>
            <span className="hidden sm:inline">{freeMove ? 'Free Move ON' : 'Free Move'}</span>
          </button>

          <div
            className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-[#0B111C]"
            role="group"
            aria-label="Chart zoom controls"
          >
            <button
              type="button"
              onClick={() => setViewport((prev) => zoomViewportX(prev, candles.length, 1.25, 0.85))}
              aria-label="Zoom out chart"
              title="Zoom Out"
              className="px-1.5 sm:px-2 py-1 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors touch-manipulation"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="px-1.5 sm:px-2 py-1 border-x border-slate-200 dark:border-slate-700 font-mono-num text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {Math.round(viewport.visibleCount)} bars
            </span>
            <button
              type="button"
              onClick={() => setViewport((prev) => zoomViewportX(prev, candles.length, 0.8, 0.85))}
              aria-label="Zoom in chart"
              title="Zoom In"
              className="px-1.5 sm:px-2 py-1 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors touch-manipulation"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={resetViewport}
              disabled={!viewModified}
              aria-label="Reset chart zoom and position"
              className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400 transition-colors disabled:opacity-40 whitespace-nowrap touch-manipulation"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            <button
              type="button"
              aria-pressed={tallMode}
              onClick={() => setTallMode((v) => !v)}
              aria-label={tallMode ? 'Compact chart height' : 'Expand chart height'}
              className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap touch-manipulation ${
                tallMode
                  ? 'border-blue-500/60 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
              }`}
            >
              {tallMode ? (
                <Minimize2 className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{tallMode ? 'Compact' : 'Tall'}</span>
            </button>
          </div>
        </div>

        <span className="text-[10.5px] text-slate-500 dark:text-slate-400 hidden lg:inline">
          {freeMove
            ? 'Drag anywhere to pan X/Y · Scroll to zoom · Drag price axis for Y-zoom'
            : 'Drag to pan X · Pinch or click Free Move for full X/Y pan · Double-click to reset'}
        </span>
      </div>

      {/* Responsive SVG Canvas */}
      <div ref={containerRef} className="w-full overflow-hidden select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          style={{ touchAction: freeMove ? 'none' : 'pan-y pinch-zoom' }}
          className={`w-full h-auto block ${
            isDragging ? 'cursor-grabbing' : freeMove ? 'cursor-grab' : 'cursor-crosshair'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onPointerLeave={() => {
            if (dragModeRef.current === 'none') setHoverIdx(null);
          }}
          onDoubleClick={resetViewport}
          role="img"
          aria-label={`Smart Money Concept candlestick chart for ${report.symbol} showing structure breaks, order blocks, fair value gaps, and liquidity zones`}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={padLeft} y={padTop} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {/* Grid lines & Price Axis */}
          {ticks.map((t, i) => (
            <g key={i}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={t.y}
                y2={t.y}
                stroke={gridColor}
                strokeWidth={1}
              />
              <text
                x={width - padRight + 8}
                y={t.y + 3.5}
                fill={axisText}
                fontSize="10.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatAxisPrice(t.price, report.currentPrice)}
              </text>
            </g>
          ))}

          {/* Clipped Plot Contents (pan/zoom never bleed onto axes) */}
          <g clipPath={`url(#${clipId})`}>

          {/* Monk Killzones (NY / London / Asia) & True Day Open (NY Midnight Open) */}
          {monkReport && layers.killzones && (
            <g>
              {monkReport.killzones
                .filter((kz) => kz.endIndex >= view.startIdx)
                .map((kz) => {
                  const x1 = Math.max(padLeft, xForGlobal(kz.startIndex));
                  const x2 = Math.min(width - padRight, xForGlobal(kz.endIndex));
                  const yTop = clampY(yForPrice(kz.maxH));
                  const yBot = clampY(yForPrice(kz.minL));
                  if (x2 <= x1) return null;
                  return (
                    <g key={kz.id}>
                      <rect
                        x={x1}
                        y={yTop}
                        width={Math.max(4, x2 - x1)}
                        height={Math.max(2, yBot - yTop)}
                        fill={kz.color}
                        fillOpacity={isDark ? 0.06 : 0.05}
                      />
                      <line x1={x1} x2={x2} y1={yTop} y2={yTop} stroke={kz.color} strokeWidth={1.1} strokeOpacity={0.65} />
                      <line x1={x1} x2={x2} y1={yBot} y2={yBot} stroke={kz.color} strokeWidth={1.1} strokeOpacity={0.65} />
                      {x2 - x1 >= 34 && (
                        <text
                          x={(x1 + x2) / 2}
                          y={Math.max(padTop + 10, yTop - 3)}
                          textAnchor="middle"
                          fill={kz.color}
                          fontSize="8"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, monospace"
                          opacity={0.9}
                        >
                          {kz.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

              {monkReport.midnightOpen &&
                monkReport.midnightOpen.price >= view.yMin &&
                monkReport.midnightOpen.price <= view.yMax && (
                  <g>
                    <line
                      x1={Math.max(padLeft, xForGlobal(monkReport.midnightOpen.index))}
                      x2={width - padRight}
                      y1={yForPrice(monkReport.midnightOpen.price)}
                      y2={yForPrice(monkReport.midnightOpen.price)}
                      stroke={isDark ? '#94A3B8' : '#475569'}
                      strokeWidth={1.25}
                      strokeDasharray="6 3"
                      opacity={0.85}
                    />
                    <rect
                      x={Math.max(padLeft + 2, xForGlobal(monkReport.midnightOpen.index) + 2)}
                      y={yForPrice(monkReport.midnightOpen.price) - 12}
                      width={86}
                      height={11}
                      rx={2}
                      fill={isDark ? 'rgba(11,17,28,0.88)' : 'rgba(255,255,255,0.92)'}
                    />
                    <text
                      x={Math.max(padLeft + 5, xForGlobal(monkReport.midnightOpen.index) + 5)}
                      y={yForPrice(monkReport.midnightOpen.price) - 3.5}
                      fill={isDark ? '#CBD5E1' : '#334155'}
                      fontSize="7.6"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      NY Midnight Open
                    </text>
                  </g>
                )}

              {monkReport.anchorEnabled &&
                monkReport.anchorIndex >= view.startIdx &&
                monkReport.anchorIndex < view.startIdx + view.count && (
                  <g>
                    <line
                      x1={xForGlobal(monkReport.anchorIndex)}
                      x2={xForGlobal(monkReport.anchorIndex)}
                      y1={padTop}
                      y2={padTop + plotH}
                      stroke="#FF9800"
                      strokeWidth={1.4}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={xForGlobal(monkReport.anchorIndex) + 4}
                      y={padTop + 10}
                      fill="#FF9800"
                      fontSize="8"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      ANCHOR
                    </text>
                  </g>
                )}
            </g>
          )}

          {/* Premium / Discount Dealing Range & OTE Band */}
          {layers.range && dr.high > dr.low && (
            <g>
              <rect
                x={padLeft}
                y={highY}
                width={plotW}
                height={Math.max(0, eqY - highY)}
                fill={premiumFill}
              />
              <rect
                x={padLeft}
                y={eqY}
                width={plotW}
                height={Math.max(0, lowY - eqY)}
                fill={discountFill}
              />
              {Math.abs(oteBotY - oteTopY) > 1 && (
                <rect
                  x={padLeft}
                  y={Math.min(oteTopY, oteBotY)}
                  width={plotW}
                  height={Math.abs(oteBotY - oteTopY)}
                  fill={oteFill}
                  stroke={oteStroke}
                  strokeWidth={0.8}
                  strokeDasharray="3 3"
                />
              )}
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={eqY}
                y2={eqY}
                stroke={eqColor}
                strokeWidth={1}
                strokeDasharray="5 4"
              />
              <text
                x={padLeft + 6}
                y={Math.max(padTop + 12, highY + 13)}
                fill={bearColor}
                fontSize="9.5"
                fontWeight="600"
                opacity={0.75}
              >
                PREMIUM (SELL ZONE)
              </text>
              <rect
                x={padLeft + 3}
                y={eqY - 12}
                width={108}
                height={12}
                rx={2}
                fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
              />
              <text
                x={padLeft + 6}
                y={eqY - 3}
                fill={eqColor}
                fontSize="9"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                EQ 50% · {formatAxisPrice(dr.equilibrium, report.currentPrice)}
              </text>
              <text
                x={padLeft + 6}
                y={Math.min(padTop + plotH - 5, lowY - 5)}
                fill={bullColor}
                fontSize="9.5"
                fontWeight="600"
                opacity={0.75}
              >
                DISCOUNT (BUY ZONE)
              </text>
              {Math.abs(oteBotY - oteTopY) > 12 && (
                <text
                  x={padLeft + 6}
                  y={Math.min(oteTopY, oteBotY) + 11}
                  textAnchor="start"
                  fill={bslColor}
                  fontSize="9"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  OTE 0.618–0.786
                </text>
              )}
            </g>
          )}

          {/* Unmitigated Order Blocks */}
          {layers.orderBlocks &&
            activeObs.map((ob) => {
              const xStart = Math.max(padLeft, xForGlobal(ob.index) - bodyW * 0.6);
              const rectW = Math.max(18, width - padRight - xStart);
              const yTop = clampY(yForPrice(ob.high));
              const yBot = clampY(yForPrice(ob.low));
              const h = Math.max(5, yBot - yTop);
              const isBull = ob.kind === 'BULLISH_OB';
              const stroke = isBull ? bullColor : bearColor;
              const labelText = `${isBull ? 'Bull OB' : 'Bear OB'}${ob.touches > 0 ? ` (${ob.touches}x)` : ''}`;
              const labelY = yTop + (h > 14 ? 11 : -3);
              return (
                <g key={ob.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={isBull ? obBullFill : obBearFill}
                    stroke={stroke}
                    strokeWidth={0.9}
                    strokeOpacity={0.75}
                  />
                  <rect
                    x={xStart + 3}
                    y={labelY - 8.5}
                    width={Math.max(40, labelText.length * 5.6 + 6)}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.85)' : 'rgba(255,255,255,0.88)'}
                  />
                  <text
                    x={xStart + 6}
                    y={labelY}
                    fill={stroke}
                    fontSize="8.5"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {/* Fair Value Gaps */}
          {layers.fvgs &&
            activeFvgs.map((gap) => {
              const xStart = Math.max(padLeft, xForGlobal(gap.index));
              const rectW = Math.max(18, width - padRight - xStart);
              const yTop = clampY(yForPrice(gap.high));
              const yBot = clampY(yForPrice(gap.low));
              const h = Math.max(4, yBot - yTop);
              const isBull = gap.kind === 'BULLISH_FVG';
              const stroke = isBull
                ? isDark
                  ? '#38BDF8'
                  : '#0284C7'
                : isDark
                  ? '#FB923C'
                  : '#EA580C';
              return (
                <g key={gap.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={isBull ? fvgBullFill : fvgBearFill}
                    stroke={stroke}
                    strokeWidth={0.8}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={xStart + 5}
                    y={yTop + (h > 13 ? 10 : -2.5)}
                    textAnchor="start"
                    fill={stroke}
                    fontSize="8.2"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                    opacity={0.9}
                  >
                    FVG {gap.status === 'PARTIAL' ? '½' : ''}
                  </text>
                </g>
              );
            })}

          {/* Breaker Blocks & Mitigation Blocks */}
          {layers.advancedBlocks &&
            activeBreakers.map((bb) => {
              const xStart = Math.max(padLeft, xForGlobal(bb.flipIndex));
              const rectW = Math.max(22, width - padRight - xStart);
              const yTop = clampY(yForPrice(bb.high));
              const yBot = clampY(yForPrice(bb.low));
              const h = Math.max(5, yBot - yTop);
              const isBull = bb.kind === 'BULLISH_BREAKER';
              const stroke = isBull ? (isDark ? '#C084FC' : '#7E22CE') : isDark ? '#F472B6' : '#BE185D';
              const fill = isBull
                ? isDark
                  ? 'rgba(192,132,252,0.16)'
                  : 'rgba(126,34,206,0.11)'
                : isDark
                  ? 'rgba(244,114,182,0.16)'
                  : 'rgba(190,24,93,0.11)';
              const labelText = `${isBull ? 'Bull Breaker' : 'Bear Breaker'}${bb.status === 'TESTED' ? ' ✓' : ''}`;
              const labelY = yTop + (h > 14 ? 11 : -3);
              return (
                <g key={bb.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.1}
                    strokeDasharray="6 2"
                  />
                  <rect
                    x={xStart + 3}
                    y={labelY - 8.5}
                    width={Math.max(56, labelText.length * 5.6 + 6)}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
                  />
                  <text
                    x={xStart + 6}
                    y={labelY}
                    fill={stroke}
                    fontSize="8.3"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {layers.advancedBlocks &&
            activeMitigations.map((mb) => {
              const xStart = Math.max(padLeft, xForGlobal(mb.flipIndex));
              const rectW = Math.max(22, width - padRight - xStart);
              const yTop = clampY(yForPrice(mb.high));
              const yBot = clampY(yForPrice(mb.low));
              const h = Math.max(5, yBot - yTop);
              const isBull = mb.kind === 'BULLISH_MITIGATION';
              const stroke = isBull ? (isDark ? '#818CF8' : '#4338CA') : isDark ? '#A5B4FC' : '#3730A3';
              const fill = isDark ? 'rgba(129,140,248,0.14)' : 'rgba(67,56,202,0.10)';
              const labelText = isBull ? 'Bull Mitig.' : 'Bear Mitig.';
              const labelY = yTop + (h > 14 ? 11 : -3);
              return (
                <g key={mb.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={0.95}
                    strokeDasharray="3 2"
                  />
                  <rect
                    x={xStart + 3}
                    y={labelY - 8.5}
                    width={Math.max(54, labelText.length * 5.6 + 6)}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
                  />
                  <text
                    x={xStart + 6}
                    y={labelY}
                    fill={stroke}
                    fontSize="8.2"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {/* Balanced Price Ranges (BPR) & Inverse FVGs (IFVG) */}
          {layers.bprIfvg &&
            activeBprs.map((bpr) => {
              const xStart = Math.max(padLeft, xForGlobal(bpr.index));
              const rectW = Math.max(24, width - padRight - xStart);
              const yTop = clampY(yForPrice(bpr.high));
              const yBot = clampY(yForPrice(bpr.low));
              const h = Math.max(5, yBot - yTop);
              const stroke = bpr.bias === 'BULLISH' ? (isDark ? '#2DD4BF' : '#0F766E') : isDark ? '#F59E0B' : '#B45309';
              const fill = bpr.bias === 'BULLISH'
                ? isDark
                  ? 'rgba(45,212,191,0.18)'
                  : 'rgba(15,118,110,0.12)'
                : isDark
                  ? 'rgba(245,158,11,0.18)'
                  : 'rgba(180,83,9,0.12)';
              const labelText = `BPR (${bpr.bias === 'BULLISH' ? 'Bull' : 'Bear'})`;
              const labelY = yTop + (h > 13 ? 10 : -3);
              return (
                <g key={bpr.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.15}
                  />
                  <rect
                    x={width - padRight - 72}
                    y={labelY - 8.5}
                    width={68}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.9)' : 'rgba(255,255,255,0.92)'}
                  />
                  <text
                    x={width - padRight - 6}
                    y={labelY}
                    textAnchor="end"
                    fill={stroke}
                    fontSize="8.2"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

          {layers.bprIfvg &&
            activeIfvgs.map((gap) => {
              const xStart = Math.max(padLeft, xForGlobal(gap.flipIndex));
              const rectW = Math.max(20, width - padRight - xStart);
              const yTop = clampY(yForPrice(gap.high));
              const yBot = clampY(yForPrice(gap.low));
              const h = Math.max(4, yBot - yTop);
              const isBull = gap.kind === 'BULLISH_IFVG';
              const stroke = isBull ? (isDark ? '#22D3EE' : '#0891B2') : isDark ? '#FB7185' : '#E11D48';
              const fill = isBull
                ? isDark
                  ? 'rgba(34,211,238,0.12)'
                  : 'rgba(8,145,178,0.10)'
                : isDark
                  ? 'rgba(251,113,133,0.12)'
                  : 'rgba(225,29,72,0.10)';
              return (
                <g key={gap.id}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={rectW}
                    height={h}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={0.9}
                    strokeDasharray="2 2"
                  />
                  <rect
                    x={width - padRight - 64}
                    y={yTop + (h > 13 ? 10 : -2.5) - 8.5}
                    width={60}
                    height={11}
                    rx={2}
                    fill={isDark ? 'rgba(15,23,37,0.88)' : 'rgba(255,255,255,0.9)'}
                  />
                  <text
                    x={width - padRight - 6}
                    y={yTop + (h > 13 ? 10 : -2.5)}
                    textAnchor="end"
                    fill={stroke}
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {isBull ? 'Bull IFVG' : 'Bear IFVG'}
                  </text>
                </g>
              );
            })}

          {/* Liquidity Pools (BSL / SSL) */}
          {layers.liquidity &&
            visiblePools.map((pool) => {
              const firstIdx = Math.max(view.startIdx, pool.indices[0] ?? view.startIdx);
              const x1 = xForGlobal(firstIdx);
              const y = yForPrice(pool.price);
              const color = pool.side === 'BSL' ? bslColor : sslColor;
              return (
                <g key={pool.id}>
                  <line
                    x1={x1}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke={color}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                    opacity={0.85}
                  />
                  <text
                    x={width - padRight - 6}
                    y={pool.side === 'BSL' ? y - 3.5 : y + 10.5}
                    textAnchor="end"
                    fill={color}
                    fontSize="9"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {pool.side} {pool.touches >= 2 ? `(${pool.touches}x)` : ''}
                  </text>
                </g>
              );
            })}

          {/* Candles */}
          {view.slice.map((c, idx) => {
            const x = xForLocal(idx);
            const up = c.close >= c.open;
            const color = up ? bullColor : bearColor;
            const yHigh = yForPrice(c.high);
            const yLow = yForPrice(c.low);
            const yOpen = yForPrice(c.open);
            const yClose = yForPrice(c.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
            return (
              <g key={c.time + '-' + idx}>
                <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.1} />
                <rect
                  x={x - bodyW / 2}
                  y={bodyTop}
                  width={bodyW}
                  height={bodyH}
                  fill={color}
                  rx={0.5}
                />
              </g>
            );
          })}

          {/* Swing Pivot Labels (HH/HL/LH/LL) + Market Structure Hierarchy (STL/STH, ITL/ITH, LTL/LTH) */}
          {(layers.structure || layers.hierarchy) &&
            visibleSwings.map((s) => {
              const x = xForGlobal(s.index);
              const isHigh = s.type === 'HIGH';
              const color =
                s.label === 'HH' || s.label === 'HL' ? bullColor : bearColor;
              const tier = s.tier ?? (isHigh ? 'STH' : 'STL');
              const isLongTerm = tier === 'LTH' || tier === 'LTL';
              const isIntermediate = tier === 'ITH' || tier === 'ITL';
              const baseY = yForPrice(s.price);
              const textLabel =
                layers.hierarchy && layers.structure
                  ? s.label
                    ? `${tier}·${s.label}`
                    : tier
                  : layers.hierarchy
                    ? tier
                    : s.label ?? '';
              if (!textLabel) return null;

              const labelY = Math.max(
                padTop + 11,
                Math.min(padTop + plotH - 4, baseY + (isHigh ? (isLongTerm ? -13 : -9) : isLongTerm ? 17 : 13)),
              );
              const boxW = Math.max(24, textLabel.length * 5.3 + 8);
              const tierColor = isLongTerm
                ? isDark
                  ? '#FBBF24'
                  : '#D97706'
                : isIntermediate
                  ? isDark
                    ? '#38BDF8'
                    : '#0284C7'
                  : color;

              return (
                <g key={`${s.type}-${s.index}`}>
                  {(isLongTerm || isIntermediate) && layers.hierarchy && (
                    <rect
                      x={x - boxW / 2}
                      y={labelY - 8.5}
                      width={boxW}
                      height={11.5}
                      rx={2}
                      fill={isDark ? 'rgba(15,23,37,0.92)' : 'rgba(255,255,255,0.95)'}
                      stroke={tierColor}
                      strokeWidth={isLongTerm ? 1.2 : 0.8}
                    />
                  )}
                  <text
                    x={x}
                    y={labelY}
                    textAnchor="middle"
                    fill={layers.hierarchy ? tierColor : color}
                    fontSize={isLongTerm ? '8.5' : isIntermediate ? '8.2' : '7.8'}
                    fontWeight={isLongTerm || isIntermediate ? '800' : '700'}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {textLabel}
                  </text>
                </g>
              );
            })}

          {/* BOS / CHoCH Break Lines */}
          {layers.structure &&
            visibleBreaks.map((brk) => {
              const x1 = Math.max(padLeft, xForGlobal(brk.fromIndex));
              const x2 = xForGlobal(brk.breakIndex);
              const y = yForPrice(brk.price);
              const isBull = brk.direction === 'BULLISH';
              const stroke = brk.type === 'CHOCH' ? (isDark ? '#C084FC' : '#7C3AED') : isBull ? bullColor : bearColor;
              const midX = (x1 + x2) / 2;
              return (
                <g key={brk.id}>
                  <line
                    x1={x1}
                    x2={x2}
                    y1={y}
                    y2={y}
                    stroke={stroke}
                    strokeWidth={1.3}
                    strokeDasharray={brk.type === 'CHOCH' ? '6 3' : '4 2'}
                  />
                  <rect
                    x={midX - 24}
                    y={y - (isBull ? 13 : -2)}
                    width={48}
                    height={12}
                    rx={2}
                    fill={isDark ? '#0F1725' : '#FFFFFF'}
                    stroke={stroke}
                    strokeWidth={0.7}
                  />
                  <text
                    x={midX}
                    y={y - (isBull ? 4 : -11)}
                    textAnchor="middle"
                    fill={stroke}
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {brk.type}
                  </text>
                </g>
              );
            })}

          {/* Liquidity Sweep Markers */}
          {layers.liquidity &&
            visibleSweeps.map((swp) => {
              const x = xForGlobal(swp.index);
              const y = yForPrice(swp.wickExtreme) + (swp.side === 'BSL' ? -10 : 10);
              const color = swp.side === 'BSL' ? bslColor : sslColor;
              return (
                <g key={swp.id}>
                  <polygon
                    points={`${x},${y - 4.5} ${x + 4.5},${y} ${x},${y + 4.5} ${x - 4.5},${y}`}
                    fill={color}
                  />
                  <text
                    x={x}
                    y={y + (swp.side === 'BSL' ? -8 : 14)}
                    textAnchor="middle"
                    fill={color}
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    SWEEP
                  </text>
                </g>
              );
            })}

          {/* Monk Locked Fibonacci Overlay */}
          {monkReport && layers.lockedFib && monkReport.lockedFib.ready && (
            <g>
              {monkReport.lockedFib.diag && (() => {
                const d = monkReport.lockedFib.diag!;
                const x1 = Math.max(padLeft, xForGlobal(d.x1));
                const x2 = Math.min(width - padRight, xForGlobal(d.x2));
                const y1 = clampY(yForPrice(d.y1));
                const y2 = clampY(yForPrice(d.y2));
                return (
                  <line
                    x1={x1}
                    x2={x2}
                    y1={y1}
                    y2={y2}
                    stroke={isDark ? 'rgba(203,213,225,0.45)' : 'rgba(71,85,105,0.45)'}
                    strokeWidth={1}
                    strokeDasharray="4 3"
                  />
                );
              })()}
              {monkReport.lockedFib.vert && (() => {
                const v = monkReport.lockedFib.vert!;
                const vx = Math.max(padLeft, Math.min(width - padRight, xForGlobal(v.x)));
                return (
                  <line
                    x1={vx}
                    x2={vx}
                    y1={clampY(yForPrice(v.y1))}
                    y2={clampY(yForPrice(v.y2))}
                    stroke={isDark ? 'rgba(203,213,225,0.35)' : 'rgba(71,85,105,0.35)'}
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                );
              })()}
              {monkReport.lockedFib.levels
                .filter((lvl) => lvl.price >= view.yMin && lvl.price <= view.yMax)
                .map((lvl) => {
                  const y = yForPrice(lvl.price);
                  const rtIdx = monkReport.lockedFib.vert?.x ?? view.startIdx;
                  const x1 = Math.max(padLeft, xForGlobal(rtIdx));
                  const stroke =
                    lvl.kind === 'OTE'
                      ? isDark
                        ? '#00E676'
                        : '#059669'
                      : lvl.kind === 'EQ'
                        ? isDark
                          ? '#38BDF8'
                          : '#0284C7'
                        : lvl.kind === 'EDGE'
                          ? isDark
                            ? '#CBD5E1'
                            : '#475569'
                          : isDark
                            ? '#F59E0B'
                            : '#D97706';
                  return (
                    <g key={`mfib-${lvl.key}`}>
                      <line
                        x1={x1}
                        x2={width - padRight}
                        y1={y}
                        y2={y}
                        stroke={stroke}
                        strokeWidth={lvl.kind === 'OTE' || lvl.kind === 'EQ' ? 1.2 : 0.9}
                        strokeOpacity={0.85}
                      />
                      <rect
                        x={width - padRight - 96}
                        y={y - 9.5}
                        width={93}
                        height={11}
                        rx={2}
                        fill={isDark ? 'rgba(11,17,28,0.88)' : 'rgba(255,255,255,0.92)'}
                      />
                      <text
                        x={width - padRight - 5}
                        y={y - 1.5}
                        textAnchor="end"
                        fill={stroke}
                        fontSize="7.6"
                        fontWeight={lvl.kind === 'OTE' || lvl.kind === 'EQ' ? '700' : '600'}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {lvl.key === '0.5'
                          ? '0.50 EQ'
                          : lvl.key === '0.618'
                            ? '0.618 OTE'
                            : lvl.key === '0.786'
                              ? '0.786 OTE'
                              : lvl.key}{' '}
                        · {formatAxisPrice(lvl.price, report.currentPrice)}
                      </text>
                    </g>
                  );
                })}
            </g>
          )}

          {/* Monk Volume Imbalance (VI) & SFP / FAILED markers */}
          {monkReport && layers.monkExtras && (
            <g>
              {monkReport.volumeImbalances
                .filter((vi) => vi.index >= view.startIdx && vi.top >= view.yMin && vi.btm <= view.yMax)
                .map((vi) => {
                  const x1 = Math.max(padLeft, xForGlobal(vi.index - 1));
                  const x2 = Math.min(width - padRight, xForGlobal(vi.index) + stepX * 3);
                  const yTop = yForPrice(vi.top);
                  const yBot = yForPrice(vi.btm);
                  const viColor = isDark ? '#06B2D0' : '#0284C7';
                  return (
                    <g key={vi.id}>
                      <line x1={x1} x2={x2} y1={yTop} y2={yTop} stroke={viColor} strokeWidth={1.1} />
                      <line x1={x1} x2={x2} y1={yBot} y2={yBot} stroke={viColor} strokeWidth={1.1} />
                      <text
                        x={x2 + 2}
                        y={(yTop + yBot) / 2 + 2.5}
                        fill={viColor}
                        fontSize="7.5"
                        fontWeight="700"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        VI
                      </text>
                    </g>
                  );
                })}

              {monkReport.structureEvents
                .filter(
                  (ev) =>
                    (ev.kind === 'SFP' || ev.kind === 'FAILED') &&
                    ev.index >= view.startIdx &&
                    (ev.wickPrice ?? ev.price) >= view.yMin &&
                    (ev.wickPrice ?? ev.price) <= view.yMax,
                )
                .slice(-8)
                .map((ev) => {
                  const x = xForGlobal(ev.index);
                  const isBear = ev.direction === 'BEARISH';
                  const yBase = yForPrice(ev.wickPrice ?? ev.price);
                  const y = Math.max(padTop + 10, Math.min(padTop + plotH - 4, yBase + (isBear ? -14 : 18)));
                  const col = ev.kind === 'FAILED' ? (isDark ? '#FB7185' : '#E11D48') : isDark ? '#22D3EE' : '#0891B2';
                  return (
                    <text
                      key={ev.id}
                      x={x}
                      y={y}
                      textAnchor="middle"
                      fill={col}
                      fontSize="7.4"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {ev.label}
                    </text>
                  );
                })}
            </g>
          )}

          {/* Current Live Price Line (clipped) */}
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={yForPrice(report.currentPrice)}
            y2={yForPrice(report.currentPrice)}
            stroke={report.bias === 'BEARISH' ? bearColor : bullColor}
            strokeWidth={1.1}
            strokeDasharray="3 3"
          />
          </g>{/* End Clipped Plot Contents */}

          {/* Current Live Price Axis Tag */}
          <rect
            x={width - padRight + 2}
            y={currentY - 9}
            width={padRight - 6}
            height={18}
            rx={3}
            fill={report.bias === 'BEARISH' ? bearColor : bullColor}
          />
          <text
            x={width - padRight + (padRight - 2) / 2}
            y={currentY + 3.5}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={isCompactWidth ? '9.5' : '10'}
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            {formatAxisPrice(report.currentPrice, report.currentPrice)}
          </text>

          {/* Time Axis Labels */}
          {timeTicks.map((t) => (
            <text
              key={t.idx}
              x={t.x}
              y={height - 11}
              textAnchor="middle"
              fill={axisText}
              fontSize={isCompactWidth ? '9.5' : '10'}
              fontFamily="IBM Plex Mono, monospace"
            >
              {t.label}
            </text>
          ))}

          {/* Interactive Hover Crosshair */}
          {hoverIdx !== null && hoveredCandle && (
            <g pointerEvents="none" clipPath={`url(#${clipId})`}>
              <line
                x1={xForLocal(hoverIdx)}
                x2={xForLocal(hoverIdx)}
                y1={padTop}
                y2={padTop + plotH}
                stroke={isDark ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.28)'}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yForPrice(hoveredCandle.close)}
                y2={yForPrice(hoveredCandle.close)}
                stroke={isDark ? 'rgba(226,232,240,0.25)' : 'rgba(15,23,42,0.2)'}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            </g>
          )}
        </svg>
      </div>
    </section>
  );
}
