import type { OrderFlowTimeframeSec } from './orderFlowAnalytics';

export type TradeHorizon = 'SCALP' | 'INTRADAY' | 'SWING';

/**
 * Classifies an Order Flow bar duration (seconds) into its trading horizon.
 * Entries are allowed strictly for INTRADAY (5m, 15m) and SWING (1H, 4H) — never SCALP (15s–3m).
 */
export function getHorizonForTimeframeSec(sec: OrderFlowTimeframeSec | number): TradeHorizon {
  if (sec >= 3600) return 'SWING';
  if (sec >= 300) return 'INTRADAY';
  return 'SCALP';
}

export function isEntryAllowedForTimeframeSec(sec: OrderFlowTimeframeSec | number): boolean {
  return getHorizonForTimeframeSec(sec) !== 'SCALP';
}

/**
 * Classifies a timeframe label ('1m', '3m', '5m', '15m', '1H', '4H', '1D') into its trading horizon.
 */
export function getHorizonForTimeframeLabel(tf: string): TradeHorizon {
  const norm = tf.trim().toUpperCase();
  if (norm === '1H' || norm === '4H' || norm === '1D' || norm === '1W' || norm === '60M') {
    return 'SWING';
  }
  if (norm === '5M' || norm === '15M' || norm === '30M') {
    return 'INTRADAY';
  }
  return 'SCALP';
}

export function isEntryAllowedForTimeframeLabel(tf: string): boolean {
  return getHorizonForTimeframeLabel(tf) !== 'SCALP';
}

export function getHorizonLabel(horizon: TradeHorizon): string {
  if (horizon === 'SWING') return 'Swing';
  if (horizon === 'INTRADAY') return 'Intraday';
  return 'Scalp (View Only)';
}
