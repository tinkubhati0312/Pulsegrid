import type { Candle } from '../types/market';

export const DEFAULT_VISIBLE_BARS = 78;
export const MIN_VISIBLE_BARS = 16;
export const MAX_RIGHT_PADDING_BARS = 24;
export const MIN_Y_ZOOM = 0.35;
export const MAX_Y_ZOOM = 4.0;

export interface ChartViewport {
  /** Number of bars currently shown across the plot width (zoom X). */
  visibleCount: number;
  /**
   * Float index of the rightmost bar edge relative to `candles.length`.
   * 0 = latest candle flush with right edge.
   * Negative = panned left into history (e.g. -20 shifts view 20 bars earlier).
   * Positive = panned right into future whitespace (up to MAX_RIGHT_PADDING_BARS).
   */
  endOffset: number;
  /** Vertical zoom multiplier around the plot midpoint (>1 zooms in, <1 zooms out). */
  yZoom: number;
  /** Vertical price shift as a fraction of the auto-fitted price span (+ moves price window UP). */
  yPanRatio: number;
}

export function createDefaultViewport(totalCandles: number): ChartViewport {
  const visibleCount = clampVisibleCount(DEFAULT_VISIBLE_BARS, totalCandles);
  return {
    visibleCount,
    endOffset: 0,
    yZoom: 1,
    yPanRatio: 0,
  };
}

export function clampVisibleCount(count: number, totalCandles: number): number {
  const maxAllowed = Math.max(MIN_VISIBLE_BARS, Math.min(320, Math.max(totalCandles, DEFAULT_VISIBLE_BARS)));
  if (!Number.isFinite(count)) return Math.min(DEFAULT_VISIBLE_BARS, maxAllowed);
  return Math.max(MIN_VISIBLE_BARS, Math.min(maxAllowed, count));
}

export function clampEndOffset(endOffset: number, visibleCount: number, totalCandles: number): number {
  // Keep at least 6 candles visible when panning left into history
  const minKeep = Math.min(6, Math.max(1, totalCandles));
  const minOffset = Math.min(0, minKeep + visibleCount - totalCandles);
  if (!Number.isFinite(endOffset)) return 0;
  return Math.max(minOffset, Math.min(MAX_RIGHT_PADDING_BARS, endOffset));
}

export function clampYZoom(yZoom: number): number {
  if (!Number.isFinite(yZoom)) return 1;
  return Math.max(MIN_Y_ZOOM, Math.min(MAX_Y_ZOOM, yZoom));
}

export function clampYPanRatio(yPanRatio: number): number {
  if (!Number.isFinite(yPanRatio)) return 0;
  return Math.max(-3.5, Math.min(3.5, yPanRatio));
}

export function isViewportModified(vp: ChartViewport, totalCandles: number): boolean {
  const def = createDefaultViewport(totalCandles);
  return (
    Math.abs(vp.visibleCount - def.visibleCount) >= 0.5 ||
    Math.abs(vp.endOffset) >= 0.2 ||
    Math.abs(vp.yZoom - 1) >= 0.02 ||
    Math.abs(vp.yPanRatio) >= 0.01
  );
}

/**
 * Zooms horizontally by `factor` (< 1 zooms IN showing fewer bars, > 1 zooms OUT showing more bars),
 * keeping the bar at `anchorFraction` (0 = left edge, 1 = right edge) pinned visually in place.
 */
export function zoomViewportX(
  vp: ChartViewport,
  totalCandles: number,
  factor: number,
  anchorFraction = 0.85,
): ChartViewport {
  const clampedAnchor = Math.max(0, Math.min(1, anchorFraction));
  const oldRight = totalCandles + vp.endOffset;
  const anchorIndex = oldRight - (1 - clampedAnchor) * vp.visibleCount;

  const nextVisible = clampVisibleCount(vp.visibleCount * factor, totalCandles);
  const nextRight = anchorIndex + (1 - clampedAnchor) * nextVisible;
  const nextEndOffset = clampEndOffset(nextRight - totalCandles, nextVisible, totalCandles);

  return {
    ...vp,
    visibleCount: nextVisible,
    endOffset: nextEndOffset,
  };
}

/**
 * Zooms vertically by `factor` (> 1 zooms IN stretching candles vertically, < 1 zooms OUT compressing price).
 */
export function zoomViewportY(vp: ChartViewport, factor: number): ChartViewport {
  return {
    ...vp,
    yZoom: clampYZoom(vp.yZoom * factor),
  };
}

/**
 * Pans freely in both X (bars) and Y (price fraction of base span).
 * Positive `dxPx` (dragging finger/mouse right) shifts view EARLIER (negative endOffset).
 * Positive `dyPx` (dragging finger/mouse down) shifts price window UP (positive yPanRatio).
 */
export function panViewport(
  vp: ChartViewport,
  totalCandles: number,
  dxPx: number,
  dyPx: number,
  plotWidthPx: number,
  plotHeightPx: number,
  allowY = true,
): ChartViewport {
  const safeW = Math.max(1, plotWidthPx);
  const safeH = Math.max(1, plotHeightPx);
  const barDelta = (dxPx / safeW) * vp.visibleCount;
  const nextEndOffset = clampEndOffset(vp.endOffset - barDelta, vp.visibleCount, totalCandles);

  let nextYPan = vp.yPanRatio;
  if (allowY) {
    // When zoomed in vertically, 1 full plotHeight drag moves (1 / yZoom) base spans
    const spanDelta = (dyPx / safeH) / Math.max(0.25, vp.yZoom);
    nextYPan = clampYPanRatio(vp.yPanRatio + spanDelta);
  }

  return {
    ...vp,
    endOffset: nextEndOffset,
    yPanRatio: nextYPan,
  };
}

export interface ComputedChartBounds {
  /** Fractional global start index (left edge of plot). May be < 0 if panned far left. */
  leftIndex: number;
  /** Fractional global end index (right edge of plot). May exceed candles.length if padded right. */
  rightIndex: number;
  /** Integer inclusive start index inside `candles` array for slicing visible bars. */
  sliceStart: number;
  /** Integer exclusive end index inside `candles` array for slicing visible bars. */
  sliceEnd: number;
  yMin: number;
  yMax: number;
  ySpan: number;
}

export function computeChartBounds(
  candles: Candle[],
  vp: ChartViewport,
  fallbackPrice: number,
  rangeOverlay?: { high: number; low: number } | null,
): ComputedChartBounds {
  const total = candles.length;
  const visibleCount = clampVisibleCount(vp.visibleCount, total);
  const endOffset = clampEndOffset(vp.endOffset, visibleCount, total);

  const rightIndex = total + endOffset;
  const leftIndex = rightIndex - visibleCount;

  const sliceStart = Math.max(0, Math.floor(leftIndex) - 1);
  const sliceEnd = Math.min(total, Math.ceil(rightIndex) + 1);

  let minP = Infinity;
  let maxP = -Infinity;
  for (let i = sliceStart; i < sliceEnd; i++) {
    const c = candles[i];
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }

  if (
    rangeOverlay &&
    Number.isFinite(rangeOverlay.high) &&
    Number.isFinite(rangeOverlay.low) &&
    rangeOverlay.high > rangeOverlay.low &&
    Number.isFinite(minP) &&
    Number.isFinite(maxP)
  ) {
    const candleSpan = Math.max(0.0001, maxP - minP);
    if (rangeOverlay.high <= maxP + candleSpan * 0.45) maxP = Math.max(maxP, rangeOverlay.high);
    if (rangeOverlay.low >= minP - candleSpan * 0.45) minP = Math.min(minP, rangeOverlay.low);
  }

  if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
    const base = fallbackPrice || candles[total - 1]?.close || 100;
    minP = base * 0.99;
    maxP = base * 1.01;
  }

  const pad = (maxP - minP) * 0.1;
  const baseMin = minP - pad;
  const baseMax = maxP + pad;
  const baseSpan = Math.max(0.0001, baseMax - baseMin);
  const baseMid = (baseMin + baseMax) / 2;

  const yZoom = clampYZoom(vp.yZoom);
  const yPanRatio = clampYPanRatio(vp.yPanRatio);

  const halfSpan = (baseSpan / 2) / yZoom;
  const shiftedMid = baseMid + yPanRatio * baseSpan;

  const yMin = shiftedMid - halfSpan;
  const yMax = shiftedMid + halfSpan;
  const ySpan = Math.max(0.0001, yMax - yMin);

  return {
    leftIndex,
    rightIndex,
    sliceStart,
    sliceEnd,
    yMin,
    yMax,
    ySpan,
  };
}
