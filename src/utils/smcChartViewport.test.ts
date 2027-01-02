import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../types/market';
import {
  MAX_RIGHT_PADDING_BARS,
  MIN_VISIBLE_BARS,
  computeChartBounds,
  createDefaultViewport,
  isViewportModified,
  panViewport,
  zoomViewportX,
  zoomViewportY,
} from './smcChartViewport';

function makeCandles(count = 150): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    time: 1767225600 + i * 900,
    open: 100 + i * 0.5,
    high: 102 + i * 0.5,
    low: 98 + i * 0.5,
    close: 101 + i * 0.5,
    volume: 500,
  }));
}

describe('smcChartViewport', () => {
  it('creates default unmodified viewport matching 78 visible bars', () => {
    const vp = createDefaultViewport(150);
    assert.equal(vp.visibleCount, 78);
    assert.equal(vp.endOffset, 0);
    assert.equal(vp.yZoom, 1);
    assert.equal(vp.yPanRatio, 0);
    assert.equal(isViewportModified(vp, 150), false);
  });

  it('zooms X in and out while clamping to bounds and preserving anchor', () => {
    const total = 150;
    const vp = createDefaultViewport(total);
    const zoomedIn = zoomViewportX(vp, total, 0.5, 1);
    assert.equal(zoomedIn.visibleCount, 39);
    assert.equal(zoomedIn.endOffset, 0);
    assert.equal(isViewportModified(zoomedIn, total), true);

    const minZoom = zoomViewportX(vp, total, 0.05, 0.5);
    assert.equal(minZoom.visibleCount, MIN_VISIBLE_BARS);

    const maxZoom = zoomViewportX(vp, total, 10, 0.5);
    assert.equal(maxZoom.visibleCount, total);
  });

  it('pans freely in X (history + future whitespace) and Y (price)', () => {
    const total = 150;
    const vp = createDefaultViewport(total);

    // Drag right -> move earlier in history (negative endOffset)
    const pannedLeft = panViewport(vp, total, 200, 0, 800, 400, true);
    assert.ok(pannedLeft.endOffset < 0, 'dragging right reveals earlier candles');

    // Drag far left -> capped at future right padding
    const pannedRight = panViewport(vp, total, -2000, 0, 800, 400, true);
    assert.equal(pannedRight.endOffset, MAX_RIGHT_PADDING_BARS);

    // Drag down -> moves price window UP
    const pannedUp = panViewport(vp, total, 0, 100, 800, 400, true);
    assert.ok(pannedUp.yPanRatio > 0.2);

    // Drag up with allowY=false -> keeps Y unchanged
    const lockedY = panViewport(vp, total, 100, 100, 800, 400, false);
    assert.equal(lockedY.yPanRatio, 0);
  });

  it('computes shifted price bounds when Y-zoomed and Y-panned', () => {
    const candles = makeCandles(150);
    const baseVp = createDefaultViewport(candles.length);
    const base = computeChartBounds(candles, baseVp, 175);

    const zoomedY = zoomViewportY(baseVp, 2);
    const zBounds = computeChartBounds(candles, zoomedY, 175);
    assert.ok(Math.abs(zBounds.ySpan - base.ySpan / 2) < 1e-4, '2x Y zoom halves visible price span');

    const pannedY = { ...baseVp, yPanRatio: 0.5 };
    const pBounds = computeChartBounds(candles, pannedY, 175);
    const shift = (pBounds.yMin + pBounds.yMax) / 2 - (base.yMin + base.yMax) / 2;
    assert.ok(Math.abs(shift - base.ySpan * 0.5) < 1e-4, 'yPanRatio shifts midpoint cleanly');
  });
});
