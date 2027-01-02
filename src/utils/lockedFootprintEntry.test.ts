import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearLockedEntryForKey,
  computeEntryPnlMetrics,
  createEmptyLockedEntryStore,
  makeLockedEntryKey,
  reconcileLockedFootprintEntry,
} from './lockedFootprintEntry';
import type { VcpOrderFlowAnalysis } from './orderFlowVcp';

function makeVcp(overrides: Partial<VcpOrderFlowAnalysis> = {}): VcpOrderFlowAnalysis {
  return {
    stage: 'NO_PATTERN',
    direction: 'WAIT',
    isConfirmed: false,
    sourceKind: 'footprint',
    analyzedBarCount: 8,
    score: 40,
    contractions: [],
    contractionCount: 0,
    tightnessRatio: null,
    volumeDryUpPct: null,
    pivotHigh: 100,
    pivotLow: 95,
    rangeMid: 97.5,
    latestPrice: 101,
    avgBarRange: 2,
    headline: 'No setup',
    explanation: 'Waiting',
    actionSummary: 'Wait',
    plan: {
      direction: 'WAIT',
      entry: 101,
      stopLoss: 96,
      exitTp1: 109,
      exitTp2: 114,
      riskPerUnit: 5,
      rrTp1: 1.6,
      rrTp2: 2.6,
      pivotPrice: 100,
      invalidationLabel: 'Close below 96',
      triggerCondition: 'Break above 100',
      isActivePrint: false,
    },
    checks: [],
    ...overrides,
  };
}

function makeConfirmedBuyVcp(): VcpOrderFlowAnalysis {
  return makeVcp({
    stage: 'BREAKOUT_TRIGGERED',
    direction: 'BUY',
    isConfirmed: true,
    score: 84,
    headline: 'Confirmed Bullish VCP Breakout',
    explanation: 'Expanded out of tight coil',
    plan: {
      direction: 'BUY',
      entry: 101,
      stopLoss: 96,
      exitTp1: 109,
      exitTp2: 114,
      riskPerUnit: 5,
      rrTp1: 1.6,
      rrTp2: 2.6,
      pivotPrice: 100,
      invalidationLabel: 'Close below 96',
      triggerCondition: 'Live breakout above 100',
      isActivePrint: true,
    },
  });
}

function makeConfirmedSellVcp(): VcpOrderFlowAnalysis {
  return makeVcp({
    stage: 'BREAKDOWN_TRIGGERED',
    direction: 'SELL',
    isConfirmed: true,
    score: 82,
    headline: 'Confirmed Bearish VCP Breakdown',
    explanation: 'Broke down from tight coil',
    plan: {
      direction: 'SELL',
      entry: 99,
      stopLoss: 104,
      exitTp1: 91,
      exitTp2: 86,
      riskPerUnit: 5,
      rrTp1: 1.6,
      rrTp2: 2.6,
      pivotPrice: 100,
      invalidationLabel: 'Close above 104',
      triggerCondition: 'Live breakdown below 100',
      isActivePrint: true,
    },
  });
}

describe('lockedFootprintEntry', () => {
  it('locks a confirmed BUY entry and keeps it visible during pullback/retest even when liveVcp unconfirms', () => {
    const store0 = createEmptyLockedEntryStore();
    const t0 = 1_700_000_000_000;

    // 1. Confirmation arrives at price 101.2 on 5m (Intraday)
    const r1 = reconcileLockedFootprintEntry({
      store: store0,
      instrumentKey: 'BTC-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeConfirmedBuyVcp(),
      currentPrice: 101.2,
      nowMs: t0,
    });
    assert.equal(r1.changed, true);
    assert.ok(r1.activeEntry);
    assert.equal(r1.activeEntry.direction, 'BUY');
    assert.equal(r1.activeEntry.status, 'ACTIVE');
    assert.equal(r1.activeEntry.entry, 101);
    assert.equal(r1.activeEntry.stopLoss, 96);

    // 2. Pullback below entry (98.5 > SL 96) and liveVcp turns NO_PATTERN
    const r2 = reconcileLockedFootprintEntry({
      store: r1.store,
      instrumentKey: 'BTC-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeVcp(),
      currentPrice: 98.5,
      nowMs: t0 + 15_000,
    });
    assert.ok(r2.activeEntry, 'Entry MUST stay visible during pullback/retest');
    assert.equal(r2.activeEntry.status, 'PULLBACK');
    assert.equal(r2.activeEntry.entry, 101);
    assert.equal(r2.activeEntry.stopLoss, 96);
    assert.equal(r2.activeEntry.exitTp2, 114);

    // PnL metrics reflect negative pullback R-multiple accurately
    const pnl = computeEntryPnlMetrics(r2.activeEntry, 98.5);
    assert.equal(pnl.diff, -2.5);
    assert.equal(pnl.rMultiple, -0.5);
  });

  it('marks TP1_HIT and holds until TP2 hits or SL hits', () => {
    const t0 = 1_700_000_000_000;
    const locked = reconcileLockedFootprintEntry({
      store: createEmptyLockedEntryStore(),
      instrumentKey: 'XAUUSD',
      timeframeSec: 900,
      timeframeLabel: '15m',
      liveVcp: makeConfirmedBuyVcp(),
      currentPrice: 101,
      nowMs: t0,
    });

    // Hit TP1 (109)
    const afterTp1 = reconcileLockedFootprintEntry({
      store: locked.store,
      instrumentKey: 'XAUUSD',
      timeframeSec: 900,
      timeframeLabel: '15m',
      liveVcp: makeVcp(),
      currentPrice: 109.5,
      nowMs: t0 + 10_000,
    });
    assert.ok(afterTp1.activeEntry);
    assert.equal(afterTp1.activeEntry.status, 'TP1_HIT');
    assert.ok(afterTp1.activeEntry.tp1HitAt);

    // Pull back after TP1 — still TP1_HIT until SL or TP2
    const retestAfterTp1 = reconcileLockedFootprintEntry({
      store: afterTp1.store,
      instrumentKey: 'XAUUSD',
      timeframeSec: 900,
      timeframeLabel: '15m',
      liveVcp: makeVcp(),
      currentPrice: 104,
      nowMs: t0 + 20_000,
    });
    assert.ok(retestAfterTp1.activeEntry);
    assert.equal(retestAfterTp1.activeEntry.status, 'TP1_HIT');

    // Hit TP2 (114) -> resolves and moves to lastClosed
    const afterTp2 = reconcileLockedFootprintEntry({
      store: retestAfterTp1.store,
      instrumentKey: 'XAUUSD',
      timeframeSec: 900,
      timeframeLabel: '15m',
      liveVcp: makeVcp(),
      currentPrice: 114.2,
      nowMs: t0 + 30_000,
    });
    assert.equal(afterTp2.activeEntry, null);
    assert.ok(afterTp2.lastClosed);
    assert.equal(afterTp2.lastClosed.outcome, 'TP2_HIT');
    assert.equal(afterTp2.lastClosed.tp1WasHit, true);
  });

  it('closes locked BUY only when SL hits using post-lock trades only (ignoring pre-lock wicks)', () => {
    const t0 = 1_700_000_000_000;
    const locked = reconcileLockedFootprintEntry({
      store: createEmptyLockedEntryStore(),
      instrumentKey: 'BTC-FUT',
      timeframeSec: 3600,
      timeframeLabel: '1H',
      liveVcp: makeConfirmedBuyVcp(),
      currentPrice: 101,
      nowMs: t0,
    });

    // Historical trade BEFORE lockedAt touched 90 (below SL 96) — must NOT trigger SL!
    const ignoredPreLock = reconcileLockedFootprintEntry({
      store: locked.store,
      instrumentKey: 'BTC-FUT',
      timeframeSec: 3600,
      timeframeLabel: '1H',
      liveVcp: makeVcp(),
      currentPrice: 100,
      trades: [{ price: 90, ts: t0 - 5_000 }],
      nowMs: t0 + 5_000,
    });
    assert.ok(ignoredPreLock.activeEntry);
    assert.equal(ignoredPreLock.activeEntry.status, 'PULLBACK');

    // Real trade AFTER lockedAt touches SL 95.8 -> resolves SL_HIT
    const hitSl = reconcileLockedFootprintEntry({
      store: ignoredPreLock.store,
      instrumentKey: 'BTC-FUT',
      timeframeSec: 3600,
      timeframeLabel: '1H',
      liveVcp: makeVcp(),
      currentPrice: 97,
      trades: [{ price: 95.8, ts: t0 + 6_000 }],
      nowMs: t0 + 8_000,
    });
    assert.equal(hitSl.activeEntry, null);
    assert.ok(hitSl.lastClosed);
    assert.equal(hitSl.lastClosed.outcome, 'SL_HIT');
    assert.equal(hitSl.lastClosed.exitPrice, 96);
  });

  it('handles SELL pullback/SL/TP2 symmetry and blocks immediate ghost relock on same pivot', () => {
    const t0 = 1_700_000_000_000;
    const locked = reconcileLockedFootprintEntry({
      store: createEmptyLockedEntryStore(),
      instrumentKey: 'ETH-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeConfirmedSellVcp(),
      currentPrice: 98.5,
      nowMs: t0,
    });
    assert.ok(locked.activeEntry);
    assert.equal(locked.activeEntry.status, 'ACTIVE');

    // Pullback above entry (101.5 < SL 104) stays locked as PULLBACK
    const pullback = reconcileLockedFootprintEntry({
      store: locked.store,
      instrumentKey: 'ETH-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeVcp(),
      currentPrice: 101.5,
      nowMs: t0 + 10_000,
    });
    assert.ok(pullback.activeEntry);
    assert.equal(pullback.activeEntry.status, 'PULLBACK');

    // Hit SL (104.2) -> SL_HIT
    const stopped = reconcileLockedFootprintEntry({
      store: pullback.store,
      instrumentKey: 'ETH-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeVcp(),
      currentPrice: 104.2,
      nowMs: t0 + 20_000,
    });
    assert.equal(stopped.activeEntry, null);
    assert.equal(stopped.lastClosed?.outcome, 'SL_HIT');

    // Within 60s cooldown, exact same pivot MUST NOT instantly ghost-relock
    const blockedRelock = reconcileLockedFootprintEntry({
      store: stopped.store,
      instrumentKey: 'ETH-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeConfirmedSellVcp(),
      currentPrice: 98.8,
      nowMs: t0 + 30_000,
    });
    assert.equal(blockedRelock.activeEntry, null);

    // After 60s cooldown, a new confirmation locks normally
    const relocked = reconcileLockedFootprintEntry({
      store: blockedRelock.store,
      instrumentKey: 'ETH-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeConfirmedSellVcp(),
      currentPrice: 98.8,
      nowMs: t0 + 90_000,
    });
    assert.ok(relocked.activeEntry);

    // Manual clear removes cleanly
    const key = makeLockedEntryKey('ETH-FUT', 300);
    const cleared = clearLockedEntryForKey(relocked.store, key);
    assert.equal(cleared.active[key], undefined);
  });

  it('keeps separate locked entries per instrument and Intraday/Swing timeframe and ignores scalp timeframes', () => {
    const t0 = 1_700_000_000_000;
    const scalpBlocked = reconcileLockedFootprintEntry({
      store: createEmptyLockedEntryStore(),
      instrumentKey: 'BTC-FUT',
      timeframeSec: 60,
      timeframeLabel: '1m',
      liveVcp: makeConfirmedBuyVcp(),
      currentPrice: 101,
      nowMs: t0,
    });
    assert.equal(scalpBlocked.activeEntry, null);
    assert.equal(scalpBlocked.changed, false);

    const r1 = reconcileLockedFootprintEntry({
      store: scalpBlocked.store,
      instrumentKey: 'BTC-FUT',
      timeframeSec: 300,
      timeframeLabel: '5m',
      liveVcp: makeConfirmedBuyVcp(),
      currentPrice: 101,
      nowMs: t0,
    });
    const r2 = reconcileLockedFootprintEntry({
      store: r1.store,
      instrumentKey: 'XAUUSD',
      timeframeSec: 3600,
      timeframeLabel: '1H',
      liveVcp: makeConfirmedSellVcp(),
      currentPrice: 98.5,
      nowMs: t0,
    });
    assert.ok(r2.store.active['BTC-FUT__300']);
    assert.ok(r2.store.active['XAUUSD__3600']);
    assert.equal(r2.store.active['BTC-FUT__300'].direction, 'BUY');
    assert.equal(r2.store.active['XAUUSD__3600'].direction, 'SELL');
  });
});
