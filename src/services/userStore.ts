import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type {
  AlertEvent,
  AlertRule,
  AutoTradeRules,
  ChartOverlays,
  ClosedPaperTrade,
  InstrumentType,
  MarketCode,
  OISummaryItem,
  PaperPosition,
} from '../types/market';
import {
  DEFAULT_AUTO_RULES,
  computeUnrealizedPnL,
  resolveLivePositionPrice,
} from '../utils/autoTrader';

export interface UserProfileData {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  market: MarketCode;
  theme: 'dark' | 'light';
  soundEnabled: boolean;
  watchlist: string[];
  overlays: ChartOverlays;
  autoRules: AutoTradeRules;
}

export interface LocalMigrationPayload {
  market: MarketCode;
  theme: 'dark' | 'light';
  soundEnabled: boolean;
  watchlist: string[];
  overlays: ChartOverlays;
  autoRules: AutoTradeRules;
  alerts: AlertRule[];
  openPositions: PaperPosition[];
  closedTrades: ClosedPaperTrade[];
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned.length > 0) return cleaned;
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function clampNum(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function sanitizeAutoRules(rules: AutoTradeRules): AutoTradeRules {
  return {
    enabled: Boolean(rules.enabled),
    capital: clampNum(rules.capital, 100, 1_000_000_000, DEFAULT_AUTO_RULES.capital),
    riskPerTradePct: clampNum(rules.riskPerTradePct, 0.05, 25, DEFAULT_AUTO_RULES.riskPerTradePct),
    maxOpenPositions: Math.round(
      clampNum(rules.maxOpenPositions, 1, 20, DEFAULT_AUTO_RULES.maxOpenPositions),
    ),
    maxTradesPerDay: Math.round(
      clampNum(rules.maxTradesPerDay, 1, 50, DEFAULT_AUTO_RULES.maxTradesPerDay),
    ),
    onePerSector: Boolean(rules.onePerSector),
    maxDailyLossPct: clampNum(rules.maxDailyLossPct, 0.1, 50, DEFAULT_AUTO_RULES.maxDailyLossPct),
    minRFactor: clampNum(rules.minRFactor, 0, 50, DEFAULT_AUTO_RULES.minRFactor),
    minRelVolume: clampNum(rules.minRelVolume, 0, 50, DEFAULT_AUTO_RULES.minRelVolume),
    allowCounterTrend: Boolean(rules.allowCounterTrend),
    rsiLongMax: clampNum(rules.rsiLongMax, 30, 100, DEFAULT_AUTO_RULES.rsiLongMax),
    rsiShortMin: clampNum(rules.rsiShortMin, 0, 70, DEFAULT_AUTO_RULES.rsiShortMin),
    target1RR: clampNum(rules.target1RR, 0.2, 20, DEFAULT_AUTO_RULES.target1RR),
    target2RR: clampNum(rules.target2RR, 0.5, 30, DEFAULT_AUTO_RULES.target2RR),
    atrStopMultiplier: clampNum(
      rules.atrStopMultiplier,
      0.2,
      10,
      DEFAULT_AUTO_RULES.atrStopMultiplier,
    ),
    instrumentMode: rules.instrumentMode === 'OPT' ? 'OPT' : 'FUT',
  };
}

export function sanitizeWatchlist(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const sym = String(item || '').trim().toUpperCase().slice(0, 24);
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    out.push(sym);
    if (out.length >= 100) break;
  }
  return out;
}

export function sanitizeOverlays(overlays: ChartOverlays): ChartOverlays {
  return {
    vwap: Boolean(overlays.vwap),
    ema20: Boolean(overlays.ema20),
    ema50: Boolean(overlays.ema50),
    bollinger: Boolean(overlays.bollinger),
    volume: Boolean(overlays.volume),
    rsi: Boolean(overlays.rsi),
  };
}

function buildAlertRuleDoc(uid: string, rule: AlertRule, id: string) {
  return {
    id,
    ownerId: uid,
    symbol: rule.symbol.slice(0, 24),
    market: rule.market,
    condition: rule.condition,
    threshold: Number.isFinite(rule.threshold) ? rule.threshold : 0,
    note: (rule.note || '').slice(0, 200),
    enabled: Boolean(rule.enabled),
    oneShot: Boolean(rule.oneShot),
    cooldownSec: clampNum(rule.cooldownSec, 0, 86400, 90),
    createdAtMs: Number.isFinite(rule.createdAt) ? Math.max(0, rule.createdAt) : Date.now(),
    lastTriggeredAtMs:
      rule.lastTriggeredAt !== null && Number.isFinite(rule.lastTriggeredAt)
        ? rule.lastTriggeredAt
        : null,
  };
}

function buildAlertEventDoc(uid: string, ev: AlertEvent, id: string) {
  return {
    id,
    ownerId: uid,
    ruleId: (ev.ruleId || 'alert').slice(0, 128),
    symbol: (ev.symbol || 'UNKNOWN').slice(0, 24),
    market: ev.market,
    condition: ev.condition,
    threshold: Number.isFinite(ev.threshold) ? ev.threshold : 0,
    observedValue: Number.isFinite(ev.observedValue) ? ev.observedValue : 0,
    priceAtTrigger: Number.isFinite(ev.priceAtTrigger) ? ev.priceAtTrigger : 0,
    message: (ev.message || '').slice(0, 300),
    timestampMs: Number.isFinite(ev.timestamp) ? Math.max(0, ev.timestamp) : Date.now(),
    isTest: Boolean(ev.isTest),
  };
}

function normalizeInstrumentType(val: unknown): InstrumentType {
  if (val === 'OPT_CE' || val === 'OPT_PE' || val === 'FUT') return val;
  return 'FUT';
}

function buildPositionDoc(uid: string, pos: PaperPosition, id: string) {
  const quantity = Math.max(
    0.0001,
    Math.round((Number.isFinite(pos.quantity) ? pos.quantity : 1) * 10_000) / 10_000,
  );
  const lotSize = Math.max(1, Number.isFinite(pos.lotSize) ? Math.round(pos.lotSize!) : 1);
  const lots = Math.max(1, Number.isFinite(pos.lots) ? Math.round(pos.lots!) : Math.max(1, Math.round(quantity / lotSize)));
  const entryPrice = Math.max(0.01, Number.isFinite(pos.entryPrice) ? pos.entryPrice : 1);
  const initialQty = Math.max(
    0.0001,
    Math.round((Number.isFinite(pos.initialQuantity) ? pos.initialQuantity : quantity) * 10_000) / 10_000,
  );
  return {
    id,
    ownerId: uid,
    symbol: pos.symbol.slice(0, 24),
    market: pos.market,
    sector: (pos.sector || 'General').slice(0, 60),
    side: pos.side,
    quantity,
    initialQuantity: initialQty,
    entryPrice,
    stopLoss: Math.max(0.01, Number.isFinite(pos.stopLoss) ? pos.stopLoss : 0.01),
    target1: Math.max(0.01, Number.isFinite(pos.target1) ? pos.target1 : 0.01),
    target2: Math.max(0.01, Number.isFinite(pos.target2) ? pos.target2 : 0.01),
    t1Hit: Boolean(pos.t1Hit),
    rFactorAtEntry: Number.isFinite(pos.rFactorAtEntry) ? pos.rFactorAtEntry : 0,
    relVolumeAtEntry: Number.isFinite(pos.relVolumeAtEntry) ? pos.relVolumeAtEntry : 0,
    biasAtEntry: pos.biasAtEntry,
    counterTrend: Boolean(pos.counterTrend),
    openedAtMs: Number.isFinite(pos.openedAt) ? Math.max(0, pos.openedAt) : Date.now(),
    realizedPnL: Number.isFinite(pos.realizedPnL) ? pos.realizedPnL : 0,
    reason: (pos.reason || '').slice(0, 240),
    instrumentType: normalizeInstrumentType(pos.instrumentType),
    contractLabel: (pos.contractLabel || `${pos.symbol} FUT`).slice(0, 48),
    lotSize,
    lots,
    expiry: (pos.expiry || '').slice(0, 32),
    strike: Math.max(0, Number.isFinite(pos.strike) ? pos.strike! : 0),
    marginRequired: Math.max(
      0,
      Number.isFinite(pos.marginRequired) ? pos.marginRequired! : entryPrice * quantity * 0.2,
    ),
    entryBasis: Number.isFinite(pos.entryBasis) ? pos.entryBasis! : 0,
  };
}

function buildTradeDoc(uid: string, trade: ClosedPaperTrade, id: string) {
  const quantity = Math.max(
    0.0001,
    Math.round((Number.isFinite(trade.quantity) ? trade.quantity : 1) * 10_000) / 10_000,
  );
  const lotSize = Math.max(1, Number.isFinite(trade.lotSize) ? Math.round(trade.lotSize!) : 1);
  const lots = Math.max(1, Number.isFinite(trade.lots) ? Math.round(trade.lots!) : Math.max(1, Math.round(quantity / lotSize)));
  return {
    id,
    ownerId: uid,
    symbol: trade.symbol.slice(0, 24),
    market: trade.market,
    sector: (trade.sector || 'General').slice(0, 60),
    side: trade.side,
    quantity,
    entryPrice: Math.max(0.01, Number.isFinite(trade.entryPrice) ? trade.entryPrice : 1),
    exitPrice: Math.max(0.01, Number.isFinite(trade.exitPrice) ? trade.exitPrice : 1),
    pnl: Number.isFinite(trade.pnl) ? trade.pnl : 0,
    pnlPct: Number.isFinite(trade.pnlPct) ? trade.pnlPct : 0,
    exitReason: trade.exitReason,
    biasAtEntry: trade.biasAtEntry,
    openedAtMs: Number.isFinite(trade.openedAt) ? Math.max(0, trade.openedAt) : Date.now(),
    closedAtMs: Number.isFinite(trade.closedAt) ? Math.max(0, trade.closedAt) : Date.now(),
    note: (trade.note || '').slice(0, 240),
    instrumentType: normalizeInstrumentType(trade.instrumentType),
    contractLabel: (trade.contractLabel || `${trade.symbol} FUT`).slice(0, 48),
    lotSize,
    lots,
    expiry: (trade.expiry || '').slice(0, 32),
    strike: Math.max(0, Number.isFinite(trade.strike) ? trade.strike! : 0),
  };
}

/**
 * Ensures /users/{uid} exists on sign-in and refreshes profile metadata when changed.
 * Returns whether the document was freshly created (first-time login).
 */
export async function ensureUserProfile(
  user: User,
  defaults: {
    market: MarketCode;
    theme: 'dark' | 'light';
    soundEnabled: boolean;
    watchlist: string[];
    overlays: ChartOverlays;
    autoRules: AutoTradeRules;
  },
): Promise<{ isNewUser: boolean }> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    const msg = error instanceof Error ? error.message : String(error);
    if (code === 'unavailable' || msg.includes('the client is offline')) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        snap = await getDoc(ref);
      } catch (retryError) {
        handleFirestoreError(retryError, OperationType.GET, userPath);
      }
    } else {
      handleFirestoreError(error, OperationType.GET, userPath);
    }
  }

  const displayName = (user.displayName || 'Trader').slice(0, 100);
  const email = (user.email || '').slice(0, 200);
  const photoURL = (user.photoURL || '').slice(0, 500);

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        uid,
        displayName,
        email,
        photoURL,
        market: defaults.market,
        theme: defaults.theme,
        soundEnabled: Boolean(defaults.soundEnabled),
        watchlist: sanitizeWatchlist(defaults.watchlist),
        overlays: sanitizeOverlays(defaults.overlays),
        autoRules: sanitizeAutoRules(defaults.autoRules),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { isNewUser: true };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  }

  const existing = snap.data();
  if (
    existing.displayName !== displayName ||
    existing.email !== email ||
    existing.photoURL !== photoURL
  ) {
    try {
      await updateDoc(ref, {
        displayName,
        email,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }
  return { isNewUser: false };
}

export function subscribeUserAccount(
  uid: string,
  callbacks: {
    onProfile: (profile: UserProfileData) => void;
    onAlerts: (alerts: AlertRule[]) => void;
    onAlertHistory: (events: AlertEvent[]) => void;
    onPositions: (positions: PaperPosition[]) => void;
    onTrades: (trades: ClosedPaperTrade[]) => void;
    getLivePrice: (market: MarketCode, symbol: string) => number | undefined;
    getOiSummary?: (symbol: string) => OISummaryItem | undefined;
    onError: (err: unknown) => void;
  },
): Unsubscribe {
  const userRef = doc(db, 'users', uid);
  const unsubProfile = onSnapshot(
    userRef,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      callbacks.onProfile({
        uid: d.uid,
        displayName: d.displayName ?? 'Trader',
        email: d.email ?? '',
        photoURL: d.photoURL ?? '',
        market: d.market === 'US' ? 'US' : 'NSE',
        theme: d.theme === 'light' ? 'light' : 'dark',
        soundEnabled: Boolean(d.soundEnabled),
        watchlist: Array.isArray(d.watchlist) ? d.watchlist : [],
        overlays: sanitizeOverlays(d.overlays ?? {}),
        autoRules: sanitizeAutoRules({ ...DEFAULT_AUTO_RULES, ...(d.autoRules ?? {}) }),
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    },
  );

  const alertsPath = `users/${uid}/alerts`;
  const unsubAlerts = onSnapshot(
    query(
      collection(db, alertsPath),
      where('ownerId', '==', uid),
      orderBy('createdAtMs', 'desc'),
      limit(100),
    ),
    (snap) => {
      const next: AlertRule[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: x.id ?? d.id,
          symbol: x.symbol,
          market: x.market === 'US' ? 'US' : 'NSE',
          condition: x.condition,
          threshold: Number(x.threshold ?? 0),
          note: String(x.note ?? ''),
          enabled: Boolean(x.enabled),
          oneShot: Boolean(x.oneShot),
          cooldownSec: Number(x.cooldownSec ?? 90),
          createdAt: Number(x.createdAtMs ?? Date.now()),
          lastTriggeredAt:
            x.lastTriggeredAtMs === null || x.lastTriggeredAtMs === undefined
              ? null
              : Number(x.lastTriggeredAtMs),
        };
      });
      callbacks.onAlerts(next);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, alertsPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    },
  );

  const historyPath = `users/${uid}/alertHistory`;
  const unsubHistory = onSnapshot(
    query(
      collection(db, historyPath),
      where('ownerId', '==', uid),
      orderBy('timestampMs', 'desc'),
      limit(60),
    ),
    (snap) => {
      const next: AlertEvent[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: x.id ?? d.id,
          ruleId: String(x.ruleId ?? ''),
          symbol: String(x.symbol ?? ''),
          market: x.market === 'US' ? 'US' : 'NSE',
          condition: x.condition,
          threshold: Number(x.threshold ?? 0),
          observedValue: Number(x.observedValue ?? 0),
          priceAtTrigger: Number(x.priceAtTrigger ?? 0),
          message: String(x.message ?? ''),
          timestamp: Number(x.timestampMs ?? Date.now()),
          isTest: Boolean(x.isTest),
        };
      });
      callbacks.onAlertHistory(next);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, historyPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    },
  );

  const positionsPath = `users/${uid}/positions`;
  const unsubPositions = onSnapshot(
    query(
      collection(db, positionsPath),
      where('ownerId', '==', uid),
      orderBy('openedAtMs', 'desc'),
      limit(50),
    ),
    (snap) => {
      const next: PaperPosition[] = snap.docs.map((d) => {
        const x = d.data();
        const market: MarketCode = x.market === 'US' ? 'US' : 'NSE';
        const symbol = String(x.symbol ?? '');
        const entryPrice = Number(x.entryPrice ?? 0);
        const side = x.side === 'SELL' ? 'SELL' : 'BUY';
        const quantity = Number(x.quantity ?? 1);
        const initialQuantity = Number(x.initialQuantity ?? quantity);
        const t1Hit = Boolean(x.t1Hit);
        const lotSize = Math.max(1, Number(x.lotSize ?? 1));
        const lots = Math.max(1, Number(x.lots ?? Math.max(1, Math.round(quantity / lotSize))));
        const instrumentType = normalizeInstrumentType(x.instrumentType);
        const contractLabel =
          symbol === 'XAUUSD' && t1Hit && quantity < initialQuantity
            ? `XAUUSD ${(quantity / 100).toFixed(2)} Lot (${quantity} oz)`
            : (symbol === 'BTC-SPOT' || symbol === 'BTC-FUT' || symbol === 'ETH-SPOT' || symbol === 'ETH-FUT') &&
                t1Hit &&
                quantity < initialQuantity
              ? `${symbol.replace('-', ' ')} (${quantity.toFixed(4)} ${symbol.startsWith('BTC') ? 'BTC' : 'ETH'})`
              : String(x.contractLabel ?? `${symbol} FUT`);
        const expiry = String(x.expiry ?? '');
        const strike = Number(x.strike ?? 0);
        const rawMargin = Number(x.marginRequired ?? entryPrice * initialQuantity * 0.2);
        const marginRequired =
          t1Hit && initialQuantity > 0 && quantity < initialQuantity
            ? Math.round(rawMargin * (quantity / initialQuantity) * 100) / 100
            : rawMargin;
        const entryBasis = Number(x.entryBasis ?? 0);
        const basePos: PaperPosition = {
          id: x.id ?? d.id,
          symbol,
          market,
          sector: String(x.sector ?? 'General'),
          side,
          quantity,
          initialQuantity,
          entryPrice,
          currentPrice: entryPrice,
          stopLoss: Number(x.stopLoss ?? entryPrice),
          target1: Number(x.target1 ?? entryPrice),
          target2: Number(x.target2 ?? entryPrice),
          t1Hit,
          rFactorAtEntry: Number(x.rFactorAtEntry ?? 0),
          relVolumeAtEntry: Number(x.relVolumeAtEntry ?? 0),
          biasAtEntry: x.biasAtEntry ?? 'neutral',
          counterTrend: Boolean(x.counterTrend),
          openedAt: Number(x.openedAtMs ?? Date.now()),
          unrealizedPnL: 0,
          realizedPnL: Number(x.realizedPnL ?? 0),
          reason: String(x.reason ?? ''),
          instrumentType,
          contractLabel,
          lotSize,
          lots,
          expiry,
          strike,
          marginRequired,
          entryBasis,
        };
        const liveSpot = callbacks.getLivePrice(market, symbol);
        const livePrice =
          liveSpot !== undefined
            ? resolveLivePositionPrice(basePos, liveSpot, callbacks.getOiSummary?.(symbol))
            : entryPrice;
        basePos.currentPrice = livePrice;
        basePos.unrealizedPnL = computeUnrealizedPnL(basePos, livePrice);
        return basePos;
      });
      callbacks.onPositions(next);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, positionsPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    },
  );

  const tradesPath = `users/${uid}/trades`;
  const unsubTrades = onSnapshot(
    query(
      collection(db, tradesPath),
      where('ownerId', '==', uid),
      orderBy('closedAtMs', 'desc'),
      limit(120),
    ),
    (snap) => {
      const next: ClosedPaperTrade[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: x.id ?? d.id,
          symbol: String(x.symbol ?? ''),
          market: x.market === 'US' ? 'US' : 'NSE',
          sector: String(x.sector ?? 'General'),
          side: x.side === 'SELL' ? 'SELL' : 'BUY',
          quantity: Number(x.quantity ?? 1),
          entryPrice: Number(x.entryPrice ?? 0),
          exitPrice: Number(x.exitPrice ?? 0),
          pnl: Number(x.pnl ?? 0),
          pnlPct: Number(x.pnlPct ?? 0),
          exitReason: x.exitReason ?? 'MANUAL',
          biasAtEntry: x.biasAtEntry ?? 'neutral',
          openedAt: Number(x.openedAtMs ?? Date.now()),
          closedAt: Number(x.closedAtMs ?? Date.now()),
          note: String(x.note ?? ''),
          instrumentType: normalizeInstrumentType(x.instrumentType),
          contractLabel: String(x.contractLabel ?? `${String(x.symbol ?? '')} FUT`),
          lotSize: Math.max(1, Number(x.lotSize ?? 1)),
          lots: Math.max(1, Number(x.lots ?? 1)),
          expiry: String(x.expiry ?? ''),
          strike: Number(x.strike ?? 0),
        };
      });
      callbacks.onTrades(next);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, tradesPath);
      } catch (wrapped) {
        callbacks.onError(wrapped);
      }
    },
  );

  return () => {
    unsubProfile();
    unsubAlerts();
    unsubHistory();
    unsubPositions();
    unsubTrades();
  };
}

export async function saveUserPrefs(
  uid: string,
  patch: Partial<{
    market: MarketCode;
    theme: 'dark' | 'light';
    soundEnabled: boolean;
    overlays: ChartOverlays;
  }>,
): Promise<void> {
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.market !== undefined) payload.market = patch.market;
  if (patch.theme !== undefined) payload.theme = patch.theme;
  if (patch.soundEnabled !== undefined) payload.soundEnabled = Boolean(patch.soundEnabled);
  if (patch.overlays !== undefined) payload.overlays = sanitizeOverlays(patch.overlays);

  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserWatchlist(uid: string, watchlist: string[]): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      watchlist: sanitizeWatchlist(watchlist),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserAutoRules(uid: string, rules: AutoTradeRules): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      autoRules: sanitizeAutoRules(rules),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createAlertRuleDoc(uid: string, rule: AlertRule): Promise<void> {
  const id = sanitizeFirestoreId(rule.id, 'alert');
  const path = `users/${uid}/alerts/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'alerts', id), {
      ...buildAlertRuleDoc(uid, rule, id),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAlertRuleDoc(
  uid: string,
  ruleId: string,
  patch: Partial<
    Pick<
      AlertRule,
      'symbol' | 'market' | 'condition' | 'threshold' | 'note' | 'enabled' | 'oneShot' | 'cooldownSec' | 'lastTriggeredAt'
    >
  >,
): Promise<void> {
  const id = sanitizeFirestoreId(ruleId, 'alert');
  const path = `users/${uid}/alerts/${id}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.symbol !== undefined) payload.symbol = patch.symbol.slice(0, 24);
  if (patch.market !== undefined) payload.market = patch.market;
  if (patch.condition !== undefined) payload.condition = patch.condition;
  if (patch.threshold !== undefined) payload.threshold = Number(patch.threshold);
  if (patch.note !== undefined) payload.note = (patch.note || '').slice(0, 200);
  if (patch.enabled !== undefined) payload.enabled = Boolean(patch.enabled);
  if (patch.oneShot !== undefined) payload.oneShot = Boolean(patch.oneShot);
  if (patch.cooldownSec !== undefined) payload.cooldownSec = clampNum(patch.cooldownSec, 0, 86400, 90);
  if (patch.lastTriggeredAt !== undefined) payload.lastTriggeredAtMs = patch.lastTriggeredAt;

  try {
    await updateDoc(doc(db, 'users', uid, 'alerts', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAlertRuleDoc(uid: string, ruleId: string): Promise<void> {
  const id = sanitizeFirestoreId(ruleId, 'alert');
  const path = `users/${uid}/alerts/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alerts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAlertEventsBatch(uid: string, events: AlertEvent[]): Promise<void> {
  if (events.length === 0) return;
  const path = `users/${uid}/alertHistory`;
  try {
    const batch = writeBatch(db);
    for (const ev of events.slice(0, 10)) {
      const id = sanitizeFirestoreId(ev.id, 'evt');
      batch.set(doc(db, 'users', uid, 'alertHistory', id), {
        ...buildAlertEventDoc(uid, ev, id),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearAlertHistoryBatch(uid: string, eventIds: string[]): Promise<void> {
  if (eventIds.length === 0) return;
  const path = `users/${uid}/alertHistory`;
  try {
    const chunks: string[][] = [];
    for (let i = 0; i < eventIds.length; i += 400) {
      chunks.push(eventIds.slice(i, i + 400));
    }
    for (const chunk of chunks) {
      const batch = writeBatch(db);
      for (const rawId of chunk) {
        const id = sanitizeFirestoreId(rawId, 'evt');
        batch.delete(doc(db, 'users', uid, 'alertHistory', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createPositionDoc(uid: string, pos: PaperPosition): Promise<void> {
  const id = sanitizeFirestoreId(pos.id, 'pos');
  const path = `users/${uid}/positions/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'positions', id), {
      ...buildPositionDoc(uid, pos, id),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markPositionT1HitDoc(uid: string, pos: PaperPosition): Promise<void> {
  const id = sanitizeFirestoreId(pos.id, 'pos');
  const path = `users/${uid}/positions/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'positions', id), {
      quantity: Math.max(0.0001, Math.round(pos.quantity * 10_000) / 10_000),
      lots: Math.max(1, pos.lots ?? 1),
      stopLoss: Math.max(0.01, pos.stopLoss),
      t1Hit: true,
      realizedPnL: Number.isFinite(pos.realizedPnL) ? pos.realizedPnL : 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function closePositionAndLogTrade(
  uid: string,
  positionId: string,
  trade: ClosedPaperTrade,
): Promise<void> {
  const posId = sanitizeFirestoreId(positionId, 'pos');
  const tradeId = sanitizeFirestoreId(trade.id, 'trade');
  const path = `users/${uid}/positions/${posId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'positions', posId));
    batch.set(doc(db, 'users', uid, 'trades', tradeId), {
      ...buildTradeDoc(uid, trade, tradeId),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createClosedTradesBatch(
  uid: string,
  trades: ClosedPaperTrade[],
): Promise<void> {
  if (trades.length === 0) return;
  const path = `users/${uid}/trades`;
  try {
    const batch = writeBatch(db);
    for (const trade of trades.slice(0, 50)) {
      const id = sanitizeFirestoreId(trade.id, 'trade');
      batch.set(doc(db, 'users', uid, 'trades', id), {
        ...buildTradeDoc(uid, trade, id),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePaperDataForMarket(
  uid: string,
  positionIds: string[],
  tradeIds: string[],
): Promise<void> {
  const path = `users/${uid}/positions`;
  try {
    const ops: { kind: 'pos' | 'trade'; id: string }[] = [
      ...positionIds.map((id) => ({ kind: 'pos' as const, id: sanitizeFirestoreId(id, 'pos') })),
      ...tradeIds.map((id) => ({ kind: 'trade' as const, id: sanitizeFirestoreId(id, 'trade') })),
    ];
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        const col = op.kind === 'pos' ? 'positions' : 'trades';
        batch.delete(doc(db, 'users', uid, col, op.id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function migrateLocalDataToAccount(
  uid: string,
  local: LocalMigrationPayload,
): Promise<{ importedAlerts: number; importedPositions: number; importedTrades: number }> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      market: local.market,
      theme: local.theme,
      soundEnabled: Boolean(local.soundEnabled),
      watchlist: sanitizeWatchlist(local.watchlist),
      overlays: sanitizeOverlays(local.overlays),
      autoRules: sanitizeAutoRules(local.autoRules),
      updatedAt: serverTimestamp(),
    });

    const writes: Array<() => { ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
    const alerts = local.alerts.slice(0, 60);
    for (const rule of alerts) {
      const id = sanitizeFirestoreId(rule.id, 'alert');
      writes.push(() => ({
        ref: doc(db, 'users', uid, 'alerts', id),
        data: {
          ...buildAlertRuleDoc(uid, rule, id),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      }));
    }

    const positions = local.openPositions.slice(0, 25);
    for (const pos of positions) {
      const id = sanitizeFirestoreId(pos.id, 'pos');
      writes.push(() => ({
        ref: doc(db, 'users', uid, 'positions', id),
        data: {
          ...buildPositionDoc(uid, pos, id),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      }));
    }

    const trades = local.closedTrades.slice(0, 100);
    for (const trade of trades) {
      const id = sanitizeFirestoreId(trade.id, 'trade');
      writes.push(() => ({
        ref: doc(db, 'users', uid, 'trades', id),
        data: {
          ...buildTradeDoc(uid, trade, id),
          createdAt: serverTimestamp(),
        },
      }));
    }

    for (let i = 0; i < writes.length; i += 350) {
      const batch = writeBatch(db);
      for (const mk of writes.slice(i, i + 350)) {
        const w = mk();
        batch.set(w.ref, w.data);
      }
      await batch.commit();
    }

    return {
      importedAlerts: alerts.length,
      importedPositions: positions.length,
      importedTrades: trades.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
