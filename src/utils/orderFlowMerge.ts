import type { OrderFlowTrade } from '../types/market';

export interface MergeTradesResult {
  trades: OrderFlowTrade[];
  addedCount: number;
  oldestTs: number;
  newestTs: number;
}

function compareTrades(a: OrderFlowTrade, b: OrderFlowTrade): number {
  if (a.ts !== b.ts) return a.ts - b.ts;
  const na = Number(a.id);
  const nb = Number(b.id);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
    return na - nb;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Merges incoming full-snapshot or delta OrderFlow trades into the existing client buffer,
 * deduplicating strictly by trade id, maintaining chronological order, and capping size.
 */
export function mergeOrderFlowTrades(
  existing: readonly OrderFlowTrade[],
  incoming: readonly OrderFlowTrade[],
  maxTrades = 20_000,
): MergeTradesResult {
  const safeMax = Math.max(100, Math.floor(maxTrades));
  const byId = new Map<string, OrderFlowTrade>();

  for (const t of existing) {
    if (!t || !t.id) continue;
    byId.set(t.id, t);
  }

  let addedCount = 0;
  for (const t of incoming) {
    if (!t || !t.id) continue;
    if (!byId.has(t.id)) addedCount += 1;
    byId.set(t.id, t);
  }

  const merged = Array.from(byId.values()).sort(compareTrades);
  const trimmed =
    merged.length > safeMax ? merged.slice(merged.length - safeMax) : merged;

  return {
    trades: trimmed,
    addedCount,
    oldestTs: trimmed[0]?.ts ?? 0,
    newestTs: trimmed[trimmed.length - 1]?.ts ?? 0,
  };
}

/**
 * Returns true when the client should request a full snapshot instead of a delta poll
 * (e.g., first load, instrument switch, or server backfilled older history trades).
 */
export function shouldFetchFullSnapshot(params: {
  clientTradeCount: number;
  serverBufferedCount: number;
  wasBackfilling: boolean;
  isBackfilling: boolean;
  lastNewestTs: number;
}): boolean {
  const {
    clientTradeCount,
    serverBufferedCount,
    wasBackfilling,
    isBackfilling,
    lastNewestTs,
  } = params;

  if (clientTradeCount === 0 || lastNewestTs <= 0) return true;
  if (wasBackfilling && !isBackfilling) return true;
  if (
    serverBufferedCount > 0 &&
    clientTradeCount < Math.floor(serverBufferedCount * 0.85) &&
    serverBufferedCount - clientTradeCount >= 300
  ) {
    return true;
  }
  return false;
}
