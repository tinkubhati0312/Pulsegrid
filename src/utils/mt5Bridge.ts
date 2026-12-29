import { randomUUID } from 'node:crypto';
import type {
  Mt5AccountSnapshot,
  Mt5CreateOrderInput,
  Mt5ExecutionMode,
  Mt5OrderAction,
  Mt5OrderCommand,
  Mt5PositionSnapshot,
  Mt5Settings,
  Mt5StatusResponse,
} from '../types/market.ts';

export const MT5_SYMBOL_RE = /^[A-Za-z0-9._-]{3,20}$/;
export const MT5_ABSOLUTE_MAX_LOTS = 5.0;
export const MT5_MIN_LOTS = 0.01;
export const MT5_HEARTBEAT_STALE_MS = 20_000;
export const MT5_SENT_TIMEOUT_MS = 60_000;
export const MT5_MAX_LEDGER_SIZE = 120;

const VALID_MODES = new Set<Mt5ExecutionMode>(['dry_run', 'ea_bridge', 'metaapi']);
const VALID_ACTIONS = new Set<Mt5OrderAction>([
  'BUY',
  'SELL',
  'CLOSE',
  'CLOSE_ALL',
  'PARTIAL_CLOSE',
  'MODIFY_SL',
]);

export const DEFAULT_MT5_SETTINGS: Mt5Settings = {
  executionMode: 'dry_run',
  autoPunch: false,
  syncExits: true,
  symbolMap: {
    XAUUSD: 'XAUUSD',
    MGC: 'XAUUSD',
    GC: 'XAUUSD',
  },
  maxLots: 0.1,
  defaultLots: 0.01,
  maxOrdersPerDay: 10,
  slippagePoints: 30,
  magicNumber: 20261229,
  maxSpreadUsd: 1.5,
  killSwitchActive: false,
};

export function cloneMt5Settings(settings: Mt5Settings): Mt5Settings {
  return {
    ...settings,
    symbolMap: { ...settings.symbolMap },
  };
}

export function sanitizeMt5Comment(raw: string | undefined): string {
  const cleaned = String(raw ?? 'LiquidityObs')
    .replace(/[^A-Za-z0-9 _.:/-]/g, '')
    .trim()
    .slice(0, 31);
  return cleaned || 'LiquidityObs';
}

export function sanitizeMt5Symbol(raw: string | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '');
}

export function resolveMt5BrokerSymbol(
  symbol: string,
  symbolMap: Record<string, string>,
): string {
  const clean = sanitizeMt5Symbol(symbol);
  const upper = clean.toUpperCase();
  const mapped = symbolMap[upper] ?? symbolMap[clean];
  if (mapped && MT5_SYMBOL_RE.test(mapped.trim())) {
    return mapped.trim();
  }
  return clean;
}

export function getMt5UtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function patchMt5Settings(
  current: Mt5Settings,
  patch: Partial<Mt5Settings>,
): Mt5Settings {
  const next = cloneMt5Settings(current);

  if (patch.executionMode !== undefined && VALID_MODES.has(patch.executionMode)) {
    next.executionMode = patch.executionMode;
  }
  if (typeof patch.autoPunch === 'boolean') {
    next.autoPunch = patch.autoPunch;
  }
  if (typeof patch.syncExits === 'boolean') {
    next.syncExits = patch.syncExits;
  }
  if (typeof patch.killSwitchActive === 'boolean') {
    next.killSwitchActive = patch.killSwitchActive;
    if (next.killSwitchActive) {
      next.autoPunch = false;
    }
  }
  if (typeof patch.maxLots === 'number' && Number.isFinite(patch.maxLots)) {
    next.maxLots = roundLots(Math.min(MT5_ABSOLUTE_MAX_LOTS, Math.max(MT5_MIN_LOTS, patch.maxLots)));
  }
  if (typeof patch.defaultLots === 'number' && Number.isFinite(patch.defaultLots)) {
    next.defaultLots = roundLots(Math.min(next.maxLots, Math.max(MT5_MIN_LOTS, patch.defaultLots)));
  }
  if (next.defaultLots > next.maxLots) {
    next.defaultLots = next.maxLots;
  }
  if (typeof patch.maxOrdersPerDay === 'number' && Number.isFinite(patch.maxOrdersPerDay)) {
    next.maxOrdersPerDay = Math.min(100, Math.max(1, Math.round(patch.maxOrdersPerDay)));
  }
  if (typeof patch.slippagePoints === 'number' && Number.isFinite(patch.slippagePoints)) {
    next.slippagePoints = Math.min(500, Math.max(0, Math.round(patch.slippagePoints)));
  }
  if (typeof patch.magicNumber === 'number' && Number.isFinite(patch.magicNumber)) {
    next.magicNumber = Math.min(2_147_483_000, Math.max(1, Math.round(patch.magicNumber)));
  }
  if (typeof patch.maxSpreadUsd === 'number' && Number.isFinite(patch.maxSpreadUsd)) {
    next.maxSpreadUsd = Number(Math.min(25, Math.max(0.1, patch.maxSpreadUsd)).toFixed(2));
  }
  if (patch.symbolMap && typeof patch.symbolMap === 'object') {
    const cleanMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch.symbolMap)) {
      const key = sanitizeMt5Symbol(k).toUpperCase();
      const val = sanitizeMt5Symbol(String(v ?? ''));
      if (MT5_SYMBOL_RE.test(key) && MT5_SYMBOL_RE.test(val)) {
        cleanMap[key] = val;
      }
    }
    if (Object.keys(cleanMap).length > 0) {
      next.symbolMap = cleanMap;
    }
  }

  return next;
}

export function roundLots(lots: number): number {
  return Math.round(lots * 100) / 100;
}

export interface Mt5ValidationResult {
  ok: boolean;
  error?: string;
  normalized?: {
    action: Mt5OrderAction;
    symbol: string;
    brokerSymbol: string;
    lots: number;
    entryPrice: number;
    stopLoss: number;
    target: number;
    closeFraction?: number;
    ticket?: number;
    positionRef?: string;
    comment: string;
    idempotencyKey: string;
    source: 'manual' | 'autopilot' | 'kill_switch';
  };
}

export function validateMt5OrderInput(
  input: Mt5CreateOrderInput,
  settings: Mt5Settings,
  opts: { ordersToday: number },
): Mt5ValidationResult {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Invalid order payload.' };
  }
  const action = String(input.action ?? '').toUpperCase() as Mt5OrderAction;
  if (!VALID_ACTIONS.has(action)) {
    return { ok: false, error: `Unsupported MT5 action: ${String(input.action)}.` };
  }

  const isEntry = action === 'BUY' || action === 'SELL';
  const isEmergencyClose = action === 'CLOSE_ALL' && input.source === 'kill_switch';

  if (settings.killSwitchActive && isEntry) {
    return {
      ok: false,
      error: 'MT5 Kill Switch is active. Disarm the kill switch before opening new trades.',
    };
  }

  const rawSymbol = action === 'CLOSE_ALL' ? input.symbol || 'ALL' : input.symbol;
  const symbol = sanitizeMt5Symbol(rawSymbol).toUpperCase();
  if (!MT5_SYMBOL_RE.test(symbol)) {
    return { ok: false, error: 'Invalid MT5 symbol format.' };
  }
  const brokerSymbol =
    action === 'CLOSE_ALL' ? 'ALL' : resolveMt5BrokerSymbol(symbol, settings.symbolMap);

  if (!MT5_SYMBOL_RE.test(brokerSymbol)) {
    return { ok: false, error: 'Invalid mapped broker symbol format.' };
  }

  if (isEntry && opts.ordersToday >= settings.maxOrdersPerDay) {
    return {
      ok: false,
      error: `Daily MT5 order cap reached (${opts.ordersToday}/${settings.maxOrdersPerDay}).`,
    };
  }

  let lots = 0;
  if (isEntry) {
    const requestedLots =
      typeof input.lots === 'number' && Number.isFinite(input.lots)
        ? roundLots(input.lots)
        : settings.defaultLots;
    if (requestedLots < MT5_MIN_LOTS) {
      return { ok: false, error: `Minimum MT5 lot size is ${MT5_MIN_LOTS.toFixed(2)}.` };
    }
    if (requestedLots > settings.maxLots) {
      return {
        ok: false,
        error: `Order size ${requestedLots.toFixed(2)} exceeds configured MT5 max lots (${settings.maxLots.toFixed(2)}).`,
      };
    }
    if (requestedLots > MT5_ABSOLUTE_MAX_LOTS) {
      return {
        ok: false,
        error: `Order size exceeds hard safety cap of ${MT5_ABSOLUTE_MAX_LOTS.toFixed(2)} lots.`,
      };
    }
    lots = requestedLots;
  }

  const entryPrice =
    typeof input.entryPrice === 'number' && Number.isFinite(input.entryPrice) && input.entryPrice > 0
      ? Number(input.entryPrice.toFixed(2))
      : 0;
  const stopLoss =
    typeof input.stopLoss === 'number' && Number.isFinite(input.stopLoss) && input.stopLoss > 0
      ? Number(input.stopLoss.toFixed(2))
      : 0;
  const target =
    typeof input.target === 'number' && Number.isFinite(input.target) && input.target > 0
      ? Number(input.target.toFixed(2))
      : 0;

  if (isEntry) {
    if (
      typeof input.spreadUsd === 'number' &&
      Number.isFinite(input.spreadUsd) &&
      input.spreadUsd > settings.maxSpreadUsd
    ) {
      return {
        ok: false,
        error: `Live spread ($${input.spreadUsd.toFixed(2)}) exceeds MT5 max spread guard ($${settings.maxSpreadUsd.toFixed(2)}).`,
      };
    }
    if (action === 'BUY') {
      if (entryPrice > 0 && stopLoss > 0 && stopLoss >= entryPrice) {
        return { ok: false, error: 'BUY Stop Loss must be below entry price.' };
      }
      if (entryPrice > 0 && target > 0 && target <= entryPrice) {
        return { ok: false, error: 'BUY Target must be above entry price.' };
      }
    }
    if (action === 'SELL') {
      if (entryPrice > 0 && stopLoss > 0 && stopLoss <= entryPrice) {
        return { ok: false, error: 'SELL Stop Loss must be above entry price.' };
      }
      if (entryPrice > 0 && target > 0 && target >= entryPrice) {
        return { ok: false, error: 'SELL Target must be below entry price.' };
      }
    }
  }

  if (action === 'MODIFY_SL' && stopLoss <= 0) {
    return { ok: false, error: 'MODIFY_SL requires a positive stopLoss price.' };
  }

  let closeFraction: number | undefined;
  if (action === 'PARTIAL_CLOSE') {
    const frac = typeof input.closeFraction === 'number' ? input.closeFraction : 0.5;
    if (!Number.isFinite(frac) || frac <= 0 || frac >= 1) {
      return { ok: false, error: 'PARTIAL_CLOSE closeFraction must be between 0 and 1.' };
    }
    closeFraction = Number(frac.toFixed(2));
  }

  const ticket =
    typeof input.ticket === 'number' && Number.isInteger(input.ticket) && input.ticket > 0
      ? input.ticket
      : undefined;

  const positionRef = input.positionRef
    ? String(input.positionRef).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64)
    : undefined;

  const idempotencyKey = input.idempotencyKey
    ? String(input.idempotencyKey).replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 96)
    : randomUUID();

  const source: 'manual' | 'autopilot' | 'kill_switch' = isEmergencyClose
    ? 'kill_switch'
    : input.source === 'autopilot'
      ? 'autopilot'
      : 'manual';

  return {
    ok: true,
    normalized: {
      action,
      symbol,
      brokerSymbol,
      lots,
      entryPrice,
      stopLoss,
      target,
      closeFraction,
      ticket,
      positionRef,
      comment: sanitizeMt5Comment(input.comment ?? (isEmergencyClose ? 'LO_KILL_SWITCH' : 'LiquidityObs')),
      idempotencyKey,
      source,
    },
  };
}

/**
 * Strictly validate and sanitize a base origin URL before embedding it inside
 * generated MQL5 source code to prevent string/code injection.
 */
export function sanitizeOriginForMql5(rawUrl: string | undefined): string {
  const fallback = 'https://your-app-url.example.com';
  if (!rawUrl) return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }
    const candidate = parsed.origin;
    if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(candidate)) {
      return fallback;
    }
    return candidate;
  } catch {
    return fallback;
  }
}

export interface Mt5EnqueueOutcome {
  order: Mt5OrderCommand;
  duplicate: boolean;
  error?: string;
}

export interface Mt5HeartbeatPayload {
  account?: Partial<Mt5AccountSnapshot>;
  positions?: Array<Partial<Mt5PositionSnapshot>>;
}

export interface Mt5AckPayload {
  id: string;
  status: 'FILLED' | 'REJECTED';
  fillPrice?: number;
  brokerTicket?: number;
  retcode?: number;
  error?: string;
}

export class Mt5QueueStore {
  private settings: Mt5Settings = cloneMt5Settings(DEFAULT_MT5_SETTINGS);
  private orders: Mt5OrderCommand[] = [];
  private byIdempotency = new Map<string, string>();
  private account: Mt5AccountSnapshot | null = null;
  private positions: Mt5PositionSnapshot[] = [];
  private lastHeartbeatAt: number | null = null;

  getSettings(): Mt5Settings {
    return cloneMt5Settings(this.settings);
  }

  updateSettings(patch: Partial<Mt5Settings>): Mt5Settings {
    const wasKilled = this.settings.killSwitchActive;
    this.settings = patchMt5Settings(this.settings, patch);
    if (!wasKilled && this.settings.killSwitchActive) {
      this.cancelQueuedOrders('Cancelled by Kill Switch');
    }
    return this.getSettings();
  }

  getOrdersToday(nowMs: number = Date.now()): number {
    const dayKey = getMt5UtcDayKey(nowMs);
    return this.orders.filter(
      (o) =>
        (o.action === 'BUY' || o.action === 'SELL') &&
        o.status !== 'CANCELLED' &&
        getMt5UtcDayKey(o.createdAt) === dayKey,
    ).length;
  }

  enqueue(
    input: Mt5CreateOrderInput,
    requestedBy: string,
    nowMs: number = Date.now(),
  ): Mt5EnqueueOutcome | { error: string; duplicate: false; order?: undefined } {
    if (input.idempotencyKey) {
      const existingId = this.byIdempotency.get(input.idempotencyKey);
      if (existingId) {
        const existing = this.orders.find((o) => o.id === existingId);
        if (existing) {
          return { order: { ...existing }, duplicate: true };
        }
      }
    }

    const validation = validateMt5OrderInput(input, this.settings, {
      ordersToday: this.getOrdersToday(nowMs),
    });
    if (!validation.ok || !validation.normalized) {
      return { error: validation.error ?? 'Order rejected by MT5 risk rules.', duplicate: false };
    }

    const norm = validation.normalized;
    const isDryRun = this.settings.executionMode === 'dry_run';
    const order: Mt5OrderCommand = {
      id: `mt5-${nowMs}-${randomUUID().slice(0, 8)}`,
      idempotencyKey: norm.idempotencyKey,
      action: norm.action,
      symbol: norm.symbol,
      brokerSymbol: norm.brokerSymbol,
      lots: norm.lots,
      entryPrice: norm.entryPrice,
      stopLoss: norm.stopLoss,
      target: norm.target,
      slippagePoints: this.settings.slippagePoints,
      magicNumber: this.settings.magicNumber,
      positionRef: norm.positionRef,
      ticket: norm.ticket,
      closeFraction: norm.closeFraction,
      comment: norm.comment,
      source: norm.source,
      mode: this.settings.executionMode,
      status: isDryRun ? 'DRY_RUN' : 'QUEUED',
      createdAt: nowMs,
      updatedAt: nowMs,
      fillPrice: isDryRun && norm.entryPrice > 0 ? norm.entryPrice : undefined,
      requestedBy,
    };

    this.orders.unshift(order);
    this.byIdempotency.set(order.idempotencyKey, order.id);
    if (this.orders.length > MT5_MAX_LEDGER_SIZE) {
      const dropped = this.orders.splice(MT5_MAX_LEDGER_SIZE);
      for (const d of dropped) {
        this.byIdempotency.delete(d.idempotencyKey);
      }
    }
    return { order: { ...order }, duplicate: false };
  }

  markOrderResult(
    orderId: string,
    patch: {
      status: Mt5OrderCommand['status'];
      fillPrice?: number;
      brokerTicket?: number;
      retcode?: number;
      error?: string;
    },
    nowMs: number = Date.now(),
  ): Mt5OrderCommand | null {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) return null;
    order.status = patch.status;
    order.updatedAt = nowMs;
    if (patch.status === 'FILLED') {
      order.filledAt = nowMs;
    }
    if (typeof patch.fillPrice === 'number' && Number.isFinite(patch.fillPrice) && patch.fillPrice > 0) {
      order.fillPrice = Number(patch.fillPrice.toFixed(2));
    }
    if (typeof patch.brokerTicket === 'number' && Number.isFinite(patch.brokerTicket) && patch.brokerTicket > 0) {
      order.brokerTicket = Math.round(patch.brokerTicket);
    }
    if (typeof patch.retcode === 'number' && Number.isFinite(patch.retcode)) {
      order.retcode = Math.round(patch.retcode);
    }
    if (patch.error) {
      order.error = String(patch.error).slice(0, 180);
    }
    return { ...order };
  }

  cancelOrder(orderId: string, reason = 'Cancelled by user', nowMs: number = Date.now()): Mt5OrderCommand | null {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order || order.status !== 'QUEUED') return null;
    order.status = 'CANCELLED';
    order.updatedAt = nowMs;
    order.error = reason;
    return { ...order };
  }

  cancelQueuedOrders(reason: string, nowMs: number = Date.now()): number {
    let cancelled = 0;
    for (const order of this.orders) {
      if (order.status === 'QUEUED') {
        order.status = 'CANCELLED';
        order.updatedAt = nowMs;
        order.error = reason;
        cancelled += 1;
      }
    }
    return cancelled;
  }

  expireStaleSentOrders(nowMs: number = Date.now()): number {
    let expired = 0;
    for (const order of this.orders) {
      if (
        order.status === 'SENT' &&
        order.mode === 'ea_bridge' &&
        order.sentAt !== undefined &&
        nowMs - order.sentAt > MT5_SENT_TIMEOUT_MS
      ) {
        order.status = 'REJECTED';
        order.updatedAt = nowMs;
        order.error = 'EA acknowledgement timed out — verify order in MT5 terminal.';
        expired += 1;
      }
    }
    return expired;
  }

  /**
   * Clears only simulated DRY_RUN and CANCELLED entries while preserving real
   * broker audit records (FILLED, REJECTED, QUEUED, SENT).
   */
  clearNonAuditOrders(): number {
    const kept: Mt5OrderCommand[] = [];
    let removed = 0;
    for (const order of this.orders) {
      if (order.status === 'DRY_RUN' || order.status === 'CANCELLED') {
        this.byIdempotency.delete(order.idempotencyKey);
        removed += 1;
      } else {
        kept.push(order);
      }
    }
    this.orders = kept;
    return removed;
  }

  triggerKillSwitch(
    active: boolean,
    closeAllPositions: boolean,
    requestedBy: string,
    nowMs: number = Date.now(),
  ): { cancelledCount: number; closeAllOrder: Mt5OrderCommand | null; settings: Mt5Settings } {
    this.settings.killSwitchActive = active;
    if (active) {
      this.settings.autoPunch = false;
    }
    const cancelledCount = active ? this.cancelQueuedOrders('Cancelled by Kill Switch', nowMs) : 0;
    let closeAllOrder: Mt5OrderCommand | null = null;
    if (active && closeAllPositions) {
      const res = this.enqueue(
        {
          action: 'CLOSE_ALL',
          symbol: 'ALL',
          comment: 'PG_KILL_SWITCH',
          source: 'kill_switch',
          idempotencyKey: `kill-${nowMs}-${randomUUID().slice(0, 6)}`,
        },
        requestedBy,
        nowMs,
      );
      if (res.order) {
        closeAllOrder = res.order;
      }
    }
    return {
      cancelledCount,
      closeAllOrder,
      settings: this.getSettings(),
    };
  }

  recordHeartbeat(payload: Mt5HeartbeatPayload, nowMs: number = Date.now()): void {
    this.lastHeartbeatAt = nowMs;
    if (payload.account && typeof payload.account === 'object') {
      const a = payload.account;
      this.account = {
        broker: String(a.broker ?? '').slice(0, 80),
        server: String(a.server ?? '').slice(0, 80),
        currency: String(a.currency ?? 'USD').slice(0, 12),
        balance: num(a.balance),
        equity: num(a.equity),
        margin: num(a.margin),
        freeMargin: num(a.freeMargin),
        marginLevel: num(a.marginLevel),
        leverage: Math.max(0, Math.round(num(a.leverage))),
        tradeAllowed: Boolean(a.tradeAllowed),
        terminalConnected: Boolean(a.terminalConnected),
        updatedAt: nowMs,
      };
    }
    if (Array.isArray(payload.positions)) {
      this.positions = payload.positions
        .slice(0, 50)
        .filter((p) => p && typeof p.ticket === 'number' && p.ticket > 0)
        .map((p) => ({
          ticket: Math.round(num(p.ticket)),
          symbol: String(p.symbol ?? '').slice(0, 24),
          side: p.side === 'SELL' ? 'SELL' : 'BUY',
          lots: roundLots(Math.max(0, num(p.lots))),
          openPrice: num(p.openPrice),
          currentPrice: num(p.currentPrice),
          stopLoss: num(p.stopLoss),
          takeProfit: num(p.takeProfit),
          profit: num(p.profit),
          swap: num(p.swap),
          magic: Math.round(num(p.magic)),
          comment: String(p.comment ?? '').slice(0, 48),
          openTime: Math.round(num(p.openTime)),
        }));
    }
  }

  claimPendingOrders(nowMs: number = Date.now(), limit = 10): Mt5OrderCommand[] {
    const claimed: Mt5OrderCommand[] = [];
    // FIFO delivery order
    for (let i = this.orders.length - 1; i >= 0 && claimed.length < limit; i -= 1) {
      const order = this.orders[i];
      if (order.status === 'QUEUED' && order.mode === 'ea_bridge') {
        order.status = 'SENT';
        order.sentAt = nowMs;
        order.updatedAt = nowMs;
        claimed.push({ ...order });
      }
    }
    return claimed;
  }

  acknowledgeOrder(payload: Mt5AckPayload, nowMs: number = Date.now()): Mt5OrderCommand | null {
    if (!payload || typeof payload.id !== 'string') return null;
    const status = payload.status === 'FILLED' ? 'FILLED' : 'REJECTED';
    return this.markOrderResult(
      payload.id,
      {
        status,
        fillPrice: payload.fillPrice,
        brokerTicket: payload.brokerTicket,
        retcode: payload.retcode,
        error: payload.error,
      },
      nowMs,
    );
  }

  getStatus(
    flags: { eaSecretConfigured: boolean; metaApiConfigured: boolean },
    nowMs: number = Date.now(),
  ): Mt5StatusResponse {
    this.expireStaleSentOrders(nowMs);
    const heartbeatAgeSec =
      this.lastHeartbeatAt !== null ? Math.max(0, Math.round((nowMs - this.lastHeartbeatAt) / 1000)) : null;
    const eaConnected =
      this.lastHeartbeatAt !== null && nowMs - this.lastHeartbeatAt <= MT5_HEARTBEAT_STALE_MS;
    const connected =
      this.settings.executionMode === 'ea_bridge'
        ? eaConnected
        : this.settings.executionMode === 'metaapi'
          ? flags.metaApiConfigured
          : false;

    return {
      eaSecretConfigured: flags.eaSecretConfigured,
      metaApiConfigured: flags.metaApiConfigured,
      connected,
      lastHeartbeatAt: this.lastHeartbeatAt,
      heartbeatAgeSec,
      settings: this.getSettings(),
      ordersToday: this.getOrdersToday(nowMs),
      queuedCount: this.orders.filter((o) => o.status === 'QUEUED').length,
      account: this.account ? { ...this.account } : null,
      positions: this.positions.map((p) => ({ ...p })),
      orders: this.orders.map((o) => ({ ...o })),
      serverTime: nowMs,
    };
  }
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Generates a self-contained, zero-dependency MetaTrader 5 Expert Advisor (.mq5)
 * that polls Liquidity Observer via HTTPS WebRequest and executes queued orders locally.
 */
export function buildMt5ExpertAdvisorMq5(
  rawBaseUrl: string | undefined,
  defaultMagic = 20261229,
  defaultSlippage = 30,
): string {
  const safeBaseUrl = sanitizeOriginForMql5(rawBaseUrl);
  const safeMagic = Math.min(2_147_483_000, Math.max(1, Math.round(defaultMagic)));
  const safeSlippage = Math.min(500, Math.max(0, Math.round(defaultSlippage)));

  return `//+------------------------------------------------------------------+
//|                              LiquidityObserver_MT5_Bridge.mq5    |
//|   Direct HTTPS Bridge EA for Liquidity Observer Auto-Pilot       |
//|   Paste your MT5_BRIDGE_SECRET in EA Inputs. Never share it.     |
//+------------------------------------------------------------------+
#property copyright "Liquidity Observer"
#property version   "1.00"
#property strict

#include <Trade\\Trade.mqh>

input string InpServerUrl     = "${safeBaseUrl}"; // Liquidity Observer App Origin
input string InpBridgeToken   = "";                // Must match server MT5_BRIDGE_SECRET
input int    InpPollSeconds   = 2;                 // Poll interval (seconds, 1-15)
input int    InpMagicNumber   = ${safeMagic};      // Default EA magic number
input int    InpMaxSlippage   = ${safeSlippage};   // Max deviation in points
input bool   InpOnlyOurMagic  = false;             // If true, only close/modify trades with InpMagicNumber
input bool   InpDebugLog      = true;              // Print order acknowledgements in Experts tab

CTrade g_trade;

int OnInit()
{
   if(StringLen(InpBridgeToken) < 8)
   {
      Alert("Liquidity Observer MT5 Bridge: Enter InpBridgeToken matching MT5_BRIDGE_SECRET in EA Inputs.");
      Print("Liquidity Observer MT5 Bridge: Missing or short InpBridgeToken.");
      return(INIT_PARAMETERS_INCORRECT);
   }
   int interval = MathMax(1, MathMin(15, InpPollSeconds));
   g_trade.SetExpertMagicNumber(InpMagicNumber);
   g_trade.SetDeviationInPoints(InpMaxSlippage);
   EventSetTimer(interval);
   Print("Liquidity Observer MT5 Bridge initialized. Polling ", InpServerUrl, " every ", interval, "s.");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   PollAndExecute();
}

string JsonEscape(string s)
{
   StringReplace(s, "\\\\", "\\\\\\\\");
   StringReplace(s, "\\"", "\\\\\\"");
   StringReplace(s, "\\r", " ");
   StringReplace(s, "\\n", " ");
   return s;
}

string JsonGetString(string json, string key)
{
   string pattern = "\\"" + key + "\\":";
   int idx = StringFind(json, pattern);
   if(idx < 0) return "";
   int p = idx + StringLen(pattern);
   int len = StringLen(json);
   while(p < len && (StringGetCharacter(json, p) == ' ' || StringGetCharacter(json, p) == '\\t')) p++;
   if(p >= len || StringGetCharacter(json, p) != '"') return "";
   p++;
   string out = "";
   while(p < len)
   {
      ushort ch = StringGetCharacter(json, p);
      if(ch == '\\\\' && p + 1 < len)
      {
         out += ShortToString(StringGetCharacter(json, p + 1));
         p += 2;
         continue;
      }
      if(ch == '"') break;
      out += ShortToString(ch);
      p++;
   }
   return out;
}

double JsonGetNumber(string json, string key)
{
   string pattern = "\\"" + key + "\\":";
   int idx = StringFind(json, pattern);
   if(idx < 0) return 0.0;
   int p = idx + StringLen(pattern);
   int len = StringLen(json);
   while(p < len && (StringGetCharacter(json, p) == ' ' || StringGetCharacter(json, p) == '\\t')) p++;
   int start = p;
   while(p < len)
   {
      ushort ch = StringGetCharacter(json, p);
      if((ch >= '0' && ch <= '9') || ch == '.' || ch == '-' || ch == '+') p++;
      else break;
   }
   if(p <= start) return 0.0;
   return StringToDouble(StringSubstr(json, start, p - start));
}

string BuildHeartbeatJson()
{
   string broker = JsonEscape(AccountInfoString(ACCOUNT_COMPANY));
   string server = JsonEscape(AccountInfoString(ACCOUNT_SERVER));
   string curr   = JsonEscape(AccountInfoString(ACCOUNT_CURRENCY));
   double bal    = AccountInfoDouble(ACCOUNT_BALANCE);
   double eq     = AccountInfoDouble(ACCOUNT_EQUITY);
   double mgn    = AccountInfoDouble(ACCOUNT_MARGIN);
   double fmgn   = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   double mlev   = AccountInfoDouble(ACCOUNT_MARGIN_LEVEL);
   long   lev    = AccountInfoInteger(ACCOUNT_LEVERAGE);
   bool   allowed = (bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && (bool)MQLInfoInteger(MQL_TRADE_ALLOWED);
   bool   conn    = (bool)TerminalInfoInteger(TERMINAL_CONNECTED);

   string posArr = "[";
   int total = PositionsTotal();
   bool first = true;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      long ptype = PositionGetInteger(POSITION_TYPE);
      string side = (ptype == POSITION_TYPE_SELL) ? "SELL" : "BUY";
      if(!first) posArr += ",";
      first = false;
      posArr += StringFormat(
         "{\\"ticket\\":%I64u,\\"symbol\\":\\"%s\\",\\"side\\":\\"%s\\",\\"lots\\":%.2f,\\"openPrice\\":%.2f,\\"currentPrice\\":%.2f,\\"stopLoss\\":%.2f,\\"takeProfit\\":%.2f,\\"profit\\":%.2f,\\"swap\\":%.2f,\\"magic\\":%I64d,\\"comment\\":\\"%s\\",\\"openTime\\":%I64d}",
         ticket,
         JsonEscape(PositionGetString(POSITION_SYMBOL)),
         side,
         PositionGetDouble(POSITION_VOLUME),
         PositionGetDouble(POSITION_PRICE_OPEN),
         PositionGetDouble(POSITION_PRICE_CURRENT),
         PositionGetDouble(POSITION_SL),
         PositionGetDouble(POSITION_TP),
         PositionGetDouble(POSITION_PROFIT),
         PositionGetDouble(POSITION_SWAP),
         PositionGetInteger(POSITION_MAGIC),
         JsonEscape(PositionGetString(POSITION_COMMENT)),
         PositionGetInteger(POSITION_TIME) * 1000
      );
   }
   posArr += "]";

   return StringFormat(
      "{\\"account\\":{\\"broker\\":\\"%s\\",\\"server\\":\\"%s\\",\\"currency\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"margin\\":%.2f,\\"freeMargin\\":%.2f,\\"marginLevel\\":%.2f,\\"leverage\\":%I64d,\\"tradeAllowed\\":%s,\\"terminalConnected\\":%s},\\"positions\\":%s}",
      broker, server, curr, bal, eq, mgn, fmgn, mlev, lev,
      allowed ? "true" : "false",
      conn ? "true" : "false",
      posArr
   );
}

bool HttpPostJson(string url, string body, string &response)
{
   char post[];
   char result[];
   string headers = "Content-Type: application/json\\r\\nX-MT5-Token: " + InpBridgeToken + "\\r\\n";
   string respHeaders = "";
   int copied = StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
   if(copied > 0) ArrayResize(post, copied - 1);

   ResetLastError();
   int status = WebRequest("POST", url, headers, 5000, post, result, respHeaders);
   if(status == -1)
   {
      int err = GetLastError();
      if(InpDebugLog) Print("Liquidity Observer WebRequest failed (", url, ") err=", err, " — add URL in Tools > Options > Expert Advisors.");
      return false;
   }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(status < 200 || status >= 300)
   {
      if(InpDebugLog) Print("Liquidity Observer HTTP ", status, " from ", url, ": ", response);
      return false;
   }
   return true;
}

void SendAck(string id, bool filled, double fillPrice, ulong ticket, long retcode, string errMsg)
{
   string url = InpServerUrl + "/api/mt5/bridge/ack";
   string body = StringFormat(
      "{\\"id\\":\\"%s\\",\\"status\\":\\"%s\\",\\"fillPrice\\":%.2f,\\"brokerTicket\\":%I64u,\\"retcode\\":%I64d,\\"error\\":\\"%s\\"}",
      JsonEscape(id),
      filled ? "FILLED" : "REJECTED",
      fillPrice,
      ticket,
      retcode,
      JsonEscape(errMsg)
   );
   string resp = "";
   HttpPostJson(url, body, resp);
}

double NormalizeLots(string symbol, double lots)
{
   double minLot = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double maxLot = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double step   = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   if(step <= 0) step = 0.01;
   double clipped = MathMax(minLot, MathMin(maxLot, lots));
   double steps = MathFloor((clipped + 1e-9) / step);
   return NormalizeDouble(steps * step, 2);
}

void ExecuteCommand(string obj)
{
   string id      = JsonGetString(obj, "id");
   string action  = JsonGetString(obj, "action");
   string sym     = JsonGetString(obj, "brokerSymbol");
   double lots    = JsonGetNumber(obj, "lots");
   double sl      = JsonGetNumber(obj, "stopLoss");
   double tp      = JsonGetNumber(obj, "target");
   double frac    = JsonGetNumber(obj, "closeFraction");
   long   magic   = (long)JsonGetNumber(obj, "magicNumber");
   long   slip    = (long)JsonGetNumber(obj, "slippagePoints");
   ulong  ticket  = (ulong)JsonGetNumber(obj, "ticket");
   string comment = JsonGetString(obj, "comment");
   if(StringLen(id) == 0) return;

   g_trade.SetExpertMagicNumber(magic > 0 ? magic : InpMagicNumber);
   g_trade.SetDeviationInPoints(slip > 0 ? slip : InpMaxSlippage);

   if(action == "CLOSE_ALL")
   {
      int closed = 0;
      for(int i = PositionsTotal() - 1; i >= 0; i--)
      {
         ulong t = PositionGetTicket(i);
         if(t == 0 || !PositionSelectByTicket(t)) continue;
         if(InpOnlyOurMagic && PositionGetInteger(POSITION_MAGIC) != InpMagicNumber) continue;
         if(g_trade.PositionClose(t)) closed++;
      }
      SendAck(id, true, 0.0, 0, g_trade.ResultRetcode(), "Closed " + IntegerToString(closed) + " position(s)");
      return;
   }

   if(StringLen(sym) == 0 || !SymbolSelect(sym, true))
   {
      SendAck(id, false, 0.0, 0, 0, "Symbol not found in Market Watch: " + sym);
      return;
   }
   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   if(sl > 0) sl = NormalizeDouble(sl, digits);
   if(tp > 0) tp = NormalizeDouble(tp, digits);

   if(action == "BUY" || action == "SELL")
   {
      double vol = NormalizeLots(sym, lots);
      bool ok = false;
      if(action == "BUY") ok = g_trade.Buy(vol, sym, 0.0, sl, tp, comment);
      else ok = g_trade.Sell(vol, sym, 0.0, sl, tp, comment);

      if(ok)
      {
         if(InpDebugLog) Print("Liquidity Observer ", action, " FILLED ", sym, " ", vol, " @ ", g_trade.ResultPrice());
         SendAck(id, true, g_trade.ResultPrice(), g_trade.ResultOrder(), g_trade.ResultRetcode(), "");
      }
      else
      {
         SendAck(id, false, 0.0, 0, g_trade.ResultRetcode(), g_trade.ResultRetcodeDescription());
      }
      return;
   }

   if(action == "CLOSE" || action == "PARTIAL_CLOSE" || action == "MODIFY_SL")
   {
      int matched = 0;
      int succeeded = 0;
      double lastPrice = 0.0;
      ulong lastTicket = 0;
      long lastRet = 0;
      string lastErr = "";

      for(int i = PositionsTotal() - 1; i >= 0; i--)
      {
         ulong t = PositionGetTicket(i);
         if(t == 0 || !PositionSelectByTicket(t)) continue;
         if(ticket > 0 && t != ticket) continue;
         if(ticket == 0 && PositionGetString(POSITION_SYMBOL) != sym) continue;
         if(InpOnlyOurMagic && PositionGetInteger(POSITION_MAGIC) != InpMagicNumber) continue;

         matched++;
         lastTicket = t;
         if(action == "CLOSE")
         {
            if(g_trade.PositionClose(t)) { succeeded++; lastPrice = g_trade.ResultPrice(); }
            else { lastErr = g_trade.ResultRetcodeDescription(); }
         }
         else if(action == "PARTIAL_CLOSE")
         {
            double curVol = PositionGetDouble(POSITION_VOLUME);
            double closeVol = NormalizeLots(sym, curVol * (frac > 0 && frac < 1 ? frac : 0.5));
            if(g_trade.PositionClosePartial(t, closeVol)) { succeeded++; lastPrice = g_trade.ResultPrice(); }
            else { lastErr = g_trade.ResultRetcodeDescription(); }
         }
         else if(action == "MODIFY_SL")
         {
            double keepTp = tp > 0 ? tp : PositionGetDouble(POSITION_TP);
            if(g_trade.PositionModify(t, sl, keepTp)) { succeeded++; lastPrice = sl; }
            else { lastErr = g_trade.ResultRetcodeDescription(); }
         }
         lastRet = g_trade.ResultRetcode();
      }
      if(matched == 0) SendAck(id, false, 0.0, 0, 0, "No matching open position on " + sym);
      else SendAck(id, succeeded > 0, lastPrice, lastTicket, lastRet, succeeded > 0 ? "" : lastErr);
      return;
   }

   SendAck(id, false, 0.0, 0, 0, "Unsupported action: " + action);
}

void PollAndExecute()
{
   string url = InpServerUrl + "/api/mt5/bridge/poll";
   string resp = "";
   if(!HttpPostJson(url, BuildHeartbeatJson(), resp)) return;

   int arrIdx = StringFind(resp, "\\"orders\\":[");
   if(arrIdx < 0) return;
   int p = arrIdx + 10;
   int len = StringLen(resp);
   while(p < len)
   {
      int objStart = StringFind(resp, "{", p);
      if(objStart < 0) break;
      int depth = 0;
      bool inStr = false;
      int objEnd = -1;
      for(int k = objStart; k < len; k++)
      {
         ushort ch = StringGetCharacter(resp, k);
         if(ch == '"' && (k == 0 || StringGetCharacter(resp, k - 1) != '\\\\')) inStr = !inStr;
         if(!inStr)
         {
            if(ch == '{') depth++;
            else if(ch == '}')
            {
               depth--;
               if(depth == 0) { objEnd = k; break; }
            }
         }
      }
      if(objEnd < 0) break;
      string obj = StringSubstr(resp, objStart, objEnd - objStart + 1);
      ExecuteCommand(obj);
      p = objEnd + 1;
      int nextBrace = StringFind(resp, "{", p);
      int arrClose = StringFind(resp, "]", p);
      if(arrClose >= 0 && (nextBrace < 0 || arrClose < nextBrace)) break;
   }
}
//+------------------------------------------------------------------+
`;
}
