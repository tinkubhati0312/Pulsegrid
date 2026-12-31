import type { PaperPosition, TradeSide } from '../types/market.ts';

const GOLD_FUTURES_SYMBOLS = new Set(['GC=F', 'MGC', 'GC']);

/**
 * Matches any open or closed Gold position across BOTH Spot FX (XAUUSD)
 * and COMEX Gold Futures (GC=F / MGC / GC).
 */
export function isAnyGoldPosition(
  pos: Pick<PaperPosition, 'symbol' | 'sector'>,
): boolean {
  return (
    pos.symbol === 'XAUUSD' ||
    pos.sector === 'Spot Gold FX' ||
    pos.sector === 'Gold Futures' ||
    GOLD_FUTURES_SYMBOLS.has(pos.symbol)
  );
}

export interface GoldExposureSummary {
  count: number;
  hasBuy: boolean;
  hasSell: boolean;
  activeSide: TradeSide | null;
  symbols: string[];
  hasConflict: boolean;
  summaryLabel: string;
}

/**
 * Inspects all open positions to detect active Gold exposure across
 * both XAUUSD Spot and COMEX Gold Futures (GC=F).
 */
export function getActiveGoldExposure(
  openPositions: Pick<PaperPosition, 'symbol' | 'sector' | 'side'>[],
): GoldExposureSummary {
  const goldOpen = openPositions.filter(isAnyGoldPosition);
  const hasBuy = goldOpen.some((p) => p.side === 'BUY');
  const hasSell = goldOpen.some((p) => p.side === 'SELL');
  const symbols = Array.from(new Set(goldOpen.map((p) => p.symbol)));
  const activeSide: TradeSide | null =
    hasBuy && !hasSell ? 'BUY' : hasSell && !hasBuy ? 'SELL' : goldOpen[0]?.side ?? null;
  const hasConflict = hasBuy && hasSell;

  let summaryLabel = 'Flat (No Gold position open)';
  if (hasConflict) {
    summaryLabel = `Conflict detected: both BUY and SELL open (${symbols.join(', ')})`;
  } else if (goldOpen.length > 0 && activeSide) {
    summaryLabel = `Open ${activeSide} on ${symbols.join(', ')} (${goldOpen.length} position${goldOpen.length > 1 ? 's' : ''})`;
  }

  return {
    count: goldOpen.length,
    hasBuy,
    hasSell,
    activeSide,
    symbols,
    hasConflict,
    summaryLabel,
  };
}

export interface GoldEntryGateResult {
  allowed: boolean;
  blockedReason: string | null;
  exposure: GoldExposureSummary;
}

/**
 * Strict one-direction, one-active-trade mutual-exclusion guard across ALL Gold desks.
 * Never allows simultaneous BUY and SELL on Gold, and prevents stacking duplicate entries
 * across XAUUSD Spot and COMEX GC=F.
 */
export function canOpenGoldTrade(
  openPositions: Pick<PaperPosition, 'symbol' | 'sector' | 'side'>[],
  proposedSide: TradeSide,
): GoldEntryGateResult {
  const exposure = getActiveGoldExposure(openPositions);
  if (exposure.count === 0) {
    return { allowed: true, blockedReason: null, exposure };
  }

  const opposingSide: TradeSide = proposedSide === 'BUY' ? 'SELL' : 'BUY';
  if (
    (proposedSide === 'BUY' && exposure.hasSell) ||
    (proposedSide === 'SELL' && exposure.hasBuy)
  ) {
    return {
      allowed: false,
      blockedReason: `Blocked ${proposedSide}: Gold already has an open ${opposingSide} (${exposure.symbols.join(', ')}). BUY and SELL cannot run at the same time.`,
      exposure,
    };
  }

  return {
    allowed: false,
    blockedReason: `Blocked ${proposedSide}: Gold already has an open ${exposure.activeSide} (${exposure.symbols.join(', ')}). Close it first before taking a new entry.`,
    exposure,
  };
}

/**
 * Safely compacts a plain-language explanation string to satisfy Firestore's
 * 240-character rule limit on position.reason and trade.note.
 */
export function compactReasonNote(text: string, maxLen = 232): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export interface ExplanationStep {
  factor: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}
