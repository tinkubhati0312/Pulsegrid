import type { OrderFlowInstrumentKey, OrderFlowTrade } from '../types/market';
import type { OrderFlowTimeframeSec } from './orderFlowAnalytics';
import type {
  VcpConfluenceCheck,
  VcpContraction,
  VcpOrderFlowAnalysis,
  VcpSourceKind,
  VcpStage,
} from './orderFlowVcp';
import { isEntryAllowedForTimeframeSec } from './tradeHorizon';

export const LOCKED_FOOTPRINT_STORAGE_KEY = 'pulsegrid:locked-footprint-entries:v1';
const RELOCK_COOLDOWN_MS = 60_000;

export type LockedEntryStatus = 'ACTIVE' | 'PULLBACK' | 'TP1_HIT';
export type LockedEntryOutcome = 'TP2_HIT' | 'SL_HIT';

export interface LockedFootprintEntry {
  key: string; // `${instrumentKey}__${timeframeSec}`
  instrumentKey: OrderFlowInstrumentKey;
  timeframeSec: OrderFlowTimeframeSec;
  timeframeLabel: string;
  direction: 'BUY' | 'SELL';
  stage: VcpStage;
  entry: number;
  stopLoss: number;
  exitTp1: number;
  exitTp2: number;
  pivotPrice: number;
  riskPerUnit: number;
  rrTp1: number;
  rrTp2: number;
  score: number;
  tightnessRatio?: number | null;
  volumeDryUpPct?: number | null;
  sourceKind: VcpSourceKind;
  headline: string;
  explanation: string;
  triggerCondition: string;
  invalidationLabel: string;
  contractions: VcpContraction[];
  checks: VcpConfluenceCheck[];
  lockedAt: number; // Unix ms when confirmed entry was locked
  status: LockedEntryStatus;
  tp1HitAt: number | null;
  lastSeenPrice: number;
  maxFavorablePrice: number;
  maxAdversePrice: number;
  updatedAt: number;
}

export interface ClosedFootprintEntry {
  key: string;
  direction: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  exitTp1: number;
  exitTp2: number;
  pivotPrice: number;
  outcome: LockedEntryOutcome;
  exitPrice: number;
  lockedAt: number;
  closedAt: number;
  timeframeLabel: string;
  tp1WasHit: boolean;
}

export interface LockedEntryStore {
  active: Record<string, LockedFootprintEntry>;
  lastClosed: Record<string, ClosedFootprintEntry>;
}

export interface PriceExcursionSnapshot {
  currentPrice: number;
  postLockHigh: number;
  postLockLow: number;
}

export function makeLockedEntryKey(
  instrumentKey: OrderFlowInstrumentKey,
  timeframeSec: OrderFlowTimeframeSec,
): string {
  return `${instrumentKey}__${timeframeSec}`;
}

export function createEmptyLockedEntryStore(): LockedEntryStore {
  return { active: {}, lastClosed: {} };
}

function normalizeTsMs(ts: number): number {
  if (!Number.isFinite(ts)) return 0;
  return ts < 1e12 ? ts * 1000 : ts;
}

export function computePostLockPriceSnapshot(
  currentPrice: number,
  trades: readonly Pick<OrderFlowTrade, 'price' | 'ts'>[],
  lockedAtMs: number | null,
): PriceExcursionSnapshot | null {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return null;
  let high = currentPrice;
  let low = currentPrice;

  if (lockedAtMs !== null && Number.isFinite(lockedAtMs) && trades.length > 0) {
    for (const t of trades) {
      if (!Number.isFinite(t.price) || t.price <= 0) continue;
      if (normalizeTsMs(t.ts) < lockedAtMs) continue;
      if (t.price > high) high = t.price;
      if (t.price < low) low = t.price;
    }
  }

  return { currentPrice, postLockHigh: high, postLockLow: low };
}

function isPriceInsideBounds(
  direction: 'BUY' | 'SELL',
  price: number,
  stopLoss: number,
  exitTp2: number,
): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;
  if (direction === 'BUY') {
    return price > stopLoss && price < exitTp2;
  }
  return price < stopLoss && price > exitTp2;
}

export interface ReconcileLockedEntryInput {
  store: LockedEntryStore;
  instrumentKey: OrderFlowInstrumentKey;
  timeframeSec: OrderFlowTimeframeSec;
  timeframeLabel: string;
  liveVcp: VcpOrderFlowAnalysis;
  currentPrice: number;
  trades?: readonly Pick<OrderFlowTrade, 'price' | 'ts'>[];
  nowMs?: number;
}

export interface ReconcileLockedEntryResult {
  store: LockedEntryStore;
  changed: boolean;
  activeEntry: LockedFootprintEntry | null;
  lastClosed: ClosedFootprintEntry | null;
}

/**
 * Keeps a confirmed Footprint VCP entry locked and visible across live pullbacks/retests
 * until either Stop Loss (SL) or full Target (TP2) is touched. TP1 marks progress while
 * continuing to hold the setup visible for TP2 or SL.
 */
export function reconcileLockedFootprintEntry(
  input: ReconcileLockedEntryInput,
): ReconcileLockedEntryResult {
  const {
    store,
    instrumentKey,
    timeframeSec,
    timeframeLabel,
    liveVcp,
    currentPrice,
    trades = [],
    nowMs = Date.now(),
  } = input;

  const key = makeLockedEntryKey(instrumentKey, timeframeSec);
  const existing = store.active[key] ?? null;
  const existingClosed = store.lastClosed[key] ?? null;

  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    return {
      store,
      changed: false,
      activeEntry: existing,
      lastClosed: existingClosed,
    };
  }

  // Case 1: An entry is already locked -> evaluate strictly against SL / TP1 / TP2
  if (existing) {
    const snap = computePostLockPriceSnapshot(currentPrice, trades, existing.lockedAt);
    if (!snap) {
      return {
        store,
        changed: false,
        activeEntry: existing,
        lastClosed: existingClosed,
      };
    }

    const isBuy = existing.direction === 'BUY';
    const slHit = isBuy
      ? snap.postLockLow <= existing.stopLoss
      : snap.postLockHigh >= existing.stopLoss;
    const tp2Hit = isBuy
      ? snap.postLockHigh >= existing.exitTp2
      : snap.postLockLow <= existing.exitTp2;
    const tp1Hit = isBuy
      ? snap.postLockHigh >= existing.exitTp1
      : snap.postLockLow <= existing.exitTp1;

    // Conservative priority: if both somehow touched in the same burst, check SL first unless TP1 was already hit
    if (slHit) {
      const closed: ClosedFootprintEntry = {
        key,
        direction: existing.direction,
        entry: existing.entry,
        stopLoss: existing.stopLoss,
        exitTp1: existing.exitTp1,
        exitTp2: existing.exitTp2,
        pivotPrice: existing.pivotPrice,
        outcome: 'SL_HIT',
        exitPrice: existing.stopLoss,
        lockedAt: existing.lockedAt,
        closedAt: nowMs,
        timeframeLabel: existing.timeframeLabel,
        tp1WasHit: existing.tp1HitAt !== null,
      };
      const nextActive = { ...store.active };
      delete nextActive[key];
      const nextStore: LockedEntryStore = {
        active: nextActive,
        lastClosed: { ...store.lastClosed, [key]: closed },
      };
      return { store: nextStore, changed: true, activeEntry: null, lastClosed: closed };
    }

    if (tp2Hit) {
      const closed: ClosedFootprintEntry = {
        key,
        direction: existing.direction,
        entry: existing.entry,
        stopLoss: existing.stopLoss,
        exitTp1: existing.exitTp1,
        exitTp2: existing.exitTp2,
        pivotPrice: existing.pivotPrice,
        outcome: 'TP2_HIT',
        exitPrice: existing.exitTp2,
        lockedAt: existing.lockedAt,
        closedAt: nowMs,
        timeframeLabel: existing.timeframeLabel,
        tp1WasHit: true,
      };
      const nextActive = { ...store.active };
      delete nextActive[key];
      const nextStore: LockedEntryStore = {
        active: nextActive,
        lastClosed: { ...store.lastClosed, [key]: closed },
      };
      return { store: nextStore, changed: true, activeEntry: null, lastClosed: closed };
    }

    // Still live! Update status (TP1_HIT, PULLBACK, or ACTIVE) without ever dropping the entry.
    const nextTp1HitAt = existing.tp1HitAt ?? (tp1Hit ? nowMs : null);
    const isPullback =
      nextTp1HitAt === null &&
      (isBuy ? currentPrice < existing.entry : currentPrice > existing.entry);

    const nextStatus: LockedEntryStatus =
      nextTp1HitAt !== null ? 'TP1_HIT' : isPullback ? 'PULLBACK' : 'ACTIVE';

    const nextMaxFav = isBuy
      ? Math.max(existing.maxFavorablePrice, snap.postLockHigh)
      : Math.min(existing.maxFavorablePrice, snap.postLockLow);
    const nextMaxAdv = isBuy
      ? Math.min(existing.maxAdversePrice, snap.postLockLow)
      : Math.max(existing.maxAdversePrice, snap.postLockHigh);

    const hasMaterialChange =
      nextStatus !== existing.status ||
      nextTp1HitAt !== existing.tp1HitAt ||
      Math.abs(currentPrice - existing.lastSeenPrice) > 1e-9 ||
      Math.abs(nextMaxFav - existing.maxFavorablePrice) > 1e-9 ||
      Math.abs(nextMaxAdv - existing.maxAdversePrice) > 1e-9;

    if (!hasMaterialChange) {
      return {
        store,
        changed: false,
        activeEntry: existing,
        lastClosed: existingClosed,
      };
    }

    const updated: LockedFootprintEntry = {
      ...existing,
      status: nextStatus,
      tp1HitAt: nextTp1HitAt,
      lastSeenPrice: currentPrice,
      maxFavorablePrice: nextMaxFav,
      maxAdversePrice: nextMaxAdv,
      updatedAt: nowMs,
    };

    const nextStore: LockedEntryStore = {
      active: { ...store.active, [key]: updated },
      lastClosed: store.lastClosed,
    };
    return { store: nextStore, changed: true, activeEntry: updated, lastClosed: existingClosed };
  }

  // Case 2: No active locked entry -> lock a brand-new confirmed VCP setup
  const { plan } = liveVcp;
  if (
    isEntryAllowedForTimeframeSec(timeframeSec) &&
    liveVcp.isConfirmed &&
    plan.isActivePrint &&
    (plan.direction === 'BUY' || plan.direction === 'SELL') &&
    Number.isFinite(plan.entry) &&
    Number.isFinite(plan.stopLoss) &&
    Number.isFinite(plan.exitTp1) &&
    Number.isFinite(plan.exitTp2) &&
    isPriceInsideBounds(plan.direction, currentPrice, plan.stopLoss, plan.exitTp2)
  ) {
    // Prevent instant ghost re-locking on the exact same pivot right after SL/TP2 closed
    const recentlyClosedSamePivot =
      existingClosed !== null &&
      existingClosed.direction === plan.direction &&
      Math.abs(existingClosed.pivotPrice - plan.pivotPrice) < 1e-6 &&
      nowMs - existingClosed.closedAt < RELOCK_COOLDOWN_MS;

    if (recentlyClosedSamePivot) {
      return {
        store,
        changed: false,
        activeEntry: null,
        lastClosed: existingClosed,
      };
    }

    const isBuy = plan.direction === 'BUY';
    const created: LockedFootprintEntry = {
      key,
      instrumentKey,
      timeframeSec,
      timeframeLabel,
      direction: plan.direction,
      stage: liveVcp.stage,
      entry: plan.entry,
      stopLoss: plan.stopLoss,
      exitTp1: plan.exitTp1,
      exitTp2: plan.exitTp2,
      pivotPrice: plan.pivotPrice,
      riskPerUnit: plan.riskPerUnit,
      rrTp1: plan.rrTp1,
      rrTp2: plan.rrTp2,
      score: liveVcp.score,
      tightnessRatio: liveVcp.tightnessRatio,
      volumeDryUpPct: liveVcp.volumeDryUpPct,
      sourceKind: liveVcp.sourceKind,
      headline: liveVcp.headline,
      explanation: liveVcp.explanation,
      triggerCondition: plan.triggerCondition,
      invalidationLabel: plan.invalidationLabel,
      contractions: liveVcp.contractions,
      checks: liveVcp.checks,
      lockedAt: nowMs,
      status: isBuy
        ? currentPrice < plan.entry
          ? 'PULLBACK'
          : 'ACTIVE'
        : currentPrice > plan.entry
          ? 'PULLBACK'
          : 'ACTIVE',
      tp1HitAt: null,
      lastSeenPrice: currentPrice,
      maxFavorablePrice: currentPrice,
      maxAdversePrice: currentPrice,
      updatedAt: nowMs,
    };

    const nextLastClosed = { ...store.lastClosed };
    delete nextLastClosed[key];

    const nextStore: LockedEntryStore = {
      active: { ...store.active, [key]: created },
      lastClosed: nextLastClosed,
    };
    return { store: nextStore, changed: true, activeEntry: created, lastClosed: null };
  }

  return {
    store,
    changed: false,
    activeEntry: null,
    lastClosed: existingClosed,
  };
}

export function clearLockedEntryForKey(
  store: LockedEntryStore,
  key: string,
): LockedEntryStore {
  if (!store.active[key] && !store.lastClosed[key]) return store;
  const nextActive = { ...store.active };
  const nextLastClosed = { ...store.lastClosed };
  delete nextActive[key];
  delete nextLastClosed[key];
  return { active: nextActive, lastClosed: nextLastClosed };
}

export function dismissClosedBannerForKey(
  store: LockedEntryStore,
  key: string,
): LockedEntryStore {
  if (!store.lastClosed[key]) return store;
  const nextLastClosed = { ...store.lastClosed };
  delete nextLastClosed[key];
  return { active: store.active, lastClosed: nextLastClosed };
}

export function loadLockedEntryStore(): LockedEntryStore {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyLockedEntryStore();
  }
  try {
    const raw = window.localStorage.getItem(LOCKED_FOOTPRINT_STORAGE_KEY);
    if (!raw) return createEmptyLockedEntryStore();
    const parsed = JSON.parse(raw) as Partial<LockedEntryStore>;
    const rawActive =
      parsed && typeof parsed.active === 'object' && parsed.active ? parsed.active : {};
    const filteredActive: Record<string, LockedFootprintEntry> = {};
    for (const [k, v] of Object.entries(rawActive)) {
      if (v && isEntryAllowedForTimeframeSec(v.timeframeSec)) {
        filteredActive[k] = v;
      }
    }
    return {
      active: filteredActive,
      lastClosed:
        parsed && typeof parsed.lastClosed === 'object' && parsed.lastClosed
          ? parsed.lastClosed
          : {},
    };
  } catch {
    return createEmptyLockedEntryStore();
  }
}

export const LOCKED_ENTRY_EVENT = 'lo:locked-entry-change';

export function saveLockedEntryStore(store: LockedEntryStore): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCKED_FOOTPRINT_STORAGE_KEY, JSON.stringify(store));
    const dispatch = () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(LOCKED_ENTRY_EVENT));
      }
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(dispatch);
    else window.setTimeout(dispatch, 0);
  } catch {
    // Ignore storage quota or restricted iframe errors
  }
}

export function computeEntryPnlMetrics(
  entry: LockedFootprintEntry,
  currentPrice: number,
): { diff: number; rMultiple: number } {
  const safePrice = Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : entry.lastSeenPrice;
  const diff = entry.direction === 'BUY' ? safePrice - entry.entry : entry.entry - safePrice;
  const rMultiple = entry.riskPerUnit > 0 ? diff / entry.riskPerUnit : 0;
  return { diff, rMultiple };
}
