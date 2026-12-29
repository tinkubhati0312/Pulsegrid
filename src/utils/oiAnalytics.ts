import type {
  OIBuildupLabel,
  OIFutureContract,
  OISnapshotResponse,
  OIStrikeRow,
} from '../types/market';
import { round2 } from './indicators.ts';

export interface RawGrowwOptionLeg {
  strikePrice?: number;
  ltp?: number;
  dayChangePerc?: number;
  openInterest?: number;
  prevOpenInterest?: number;
  volume?: number;
}

export interface RawGrowwOptionChainRow {
  strikePrice?: number;
  callOption?: RawGrowwOptionLeg | null;
  putOption?: RawGrowwOptionLeg | null;
}

export interface RawGrowwFuture {
  contract?: string;
  expiry?: string;
  livePrice?: {
    ltp?: number;
    dayChange?: number;
    dayChangePerc?: number;
    openInterest?: number;
    prevOpenInterest?: number;
    volume?: number;
  } | null;
}

export interface RawGrowwDerivativesPayload {
  optionChain?: {
    optionChains?: RawGrowwOptionChainRow[];
    expiryDetailsDto?: {
      expiryDates?: string[];
      currentExpiry?: string;
      expiryLotSize?: number;
    };
  };
  futures?: RawGrowwFuture[];
  livePrice?: {
    value?: number;
    ltp?: number;
    dayChange?: number;
    dayChangePerc?: number;
  } | null;
}

/**
 * Classifies F&O positioning from simultaneous price move and OI change.
 */
export function classifyOIBuildup(
  priceChangePct: number,
  oiChangePct: number,
): OIBuildupLabel {
  if (!Number.isFinite(priceChangePct) || !Number.isFinite(oiChangePct)) {
    return 'Neutral';
  }
  if (Math.abs(oiChangePct) < 0.15) return 'Neutral';
  if (priceChangePct >= 0.05 && oiChangePct > 0) return 'Long Buildup';
  if (priceChangePct <= -0.05 && oiChangePct > 0) return 'Short Buildup';
  if (priceChangePct >= 0.05 && oiChangePct < 0) return 'Short Covering';
  if (priceChangePct <= -0.05 && oiChangePct < 0) return 'Long Unwinding';
  return 'Neutral';
}

/**
 * Formats large OI contract counts cleanly using Indian notation (K / L / Cr).
 */
export function formatOI(value: number, signed = false): string {
  const abs = Math.abs(value);
  const prefix = signed ? (value > 0 ? '+' : value < 0 ? '-' : '') : value < 0 ? '-' : '';
  if (abs >= 1e7) return `${prefix}${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${prefix}${(abs / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${prefix}${(abs / 1e3).toFixed(1)}K`;
  return `${prefix}${Math.round(abs)}`;
}

/**
 * Computes the Max Pain strike (where combined intrinsic expiry payout to Call + Put
 * buyers is minimized).
 */
export function calculateMaxPain(strikes: OIStrikeRow[]): number {
  const active = strikes.filter((s) => s.callOI > 0 || s.putOI > 0);
  if (active.length === 0) return strikes[0]?.strike ?? 0;

  let bestStrike = active[0].strike;
  let minPayout = Number.POSITIVE_INFINITY;

  for (const candidate of active) {
    const expiryPrice = candidate.strike;
    let totalPayout = 0;
    for (const row of active) {
      if (expiryPrice > row.strike && row.callOI > 0) {
        totalPayout += (expiryPrice - row.strike) * row.callOI;
      }
      if (expiryPrice < row.strike && row.putOI > 0) {
        totalPayout += (row.strike - expiryPrice) * row.putOI;
      }
    }
    if (totalPayout < minPayout) {
      minPayout = totalPayout;
      bestStrike = expiryPrice;
    }
  }

  return bestStrike;
}

/**
 * Parses a raw Groww option chain + futures payload into a clean OI snapshot with
 * PCR, Change-in-OI battle, Max Pain, key OI walls, and combined futures buildup.
 */
export function buildOISnapshot(
  symbol: string,
  payload: RawGrowwDerivativesPayload,
  nowMs = Date.now(),
  strikeWindow = 10,
): OISnapshotResponse {
  const spotPrice = round2(
    Number(payload.livePrice?.value ?? payload.livePrice?.ltp ?? 0),
  );
  const spotChange = round2(Number(payload.livePrice?.dayChange ?? 0));
  const spotChangePct = round2(Number(payload.livePrice?.dayChangePerc ?? 0));

  const expiryDto = payload.optionChain?.expiryDetailsDto;
  const expiryDates = Array.isArray(expiryDto?.expiryDates) ? expiryDto.expiryDates : [];
  const currentExpiry = String(expiryDto?.currentExpiry ?? expiryDates[0] ?? '');
  const lotSize = Number(expiryDto?.expiryLotSize ?? 0);

  // Normalize option chain rows (Groww strikePrice is in paise, i.e., strike * 100)
  const rawRows = Array.isArray(payload.optionChain?.optionChains)
    ? payload.optionChain.optionChains
    : [];

  const allStrikes: OIStrikeRow[] = rawRows
    .map((row): OIStrikeRow | null => {
      const rawStrike = Number(row.strikePrice ?? row.callOption?.strikePrice ?? row.putOption?.strikePrice ?? 0);
      if (!(rawStrike > 0)) return null;
      const strike = round2(rawStrike / 100);
      const ce = row.callOption ?? {};
      const pe = row.putOption ?? {};
      const callOI = Math.max(0, Math.round(Number(ce.openInterest ?? 0)));
      const callPrevOI = Math.max(0, Math.round(Number(ce.prevOpenInterest ?? 0)));
      const putOI = Math.max(0, Math.round(Number(pe.openInterest ?? 0)));
      const putPrevOI = Math.max(0, Math.round(Number(pe.prevOpenInterest ?? 0)));

      return {
        strike,
        callOI,
        callPrevOI,
        callChgOI: callOI - callPrevOI,
        callLTP: round2(Number(ce.ltp ?? 0)),
        callChgPct: round2(Number(ce.dayChangePerc ?? 0)),
        callVolume: Math.max(0, Math.round(Number(ce.volume ?? 0))),
        putOI,
        putPrevOI,
        putChgOI: putOI - putPrevOI,
        putLTP: round2(Number(pe.ltp ?? 0)),
        putChgPct: round2(Number(pe.dayChangePerc ?? 0)),
        putVolume: Math.max(0, Math.round(Number(pe.volume ?? 0))),
      };
    })
    .filter((row): row is OIStrikeRow => row !== null)
    .sort((a, b) => a.strike - b.strike);

  let totalCallOI = 0;
  let totalPutOI = 0;
  let totalCallChgOI = 0;
  let totalPutChgOI = 0;
  let callWall = { strike: 0, oi: 0 };
  let putWall = { strike: 0, oi: 0 };
  let topCallAdder = { strike: 0, chgOI: Number.NEGATIVE_INFINITY };
  let topPutAdder = { strike: 0, chgOI: Number.NEGATIVE_INFINITY };

  for (const s of allStrikes) {
    totalCallOI += s.callOI;
    totalPutOI += s.putOI;
    totalCallChgOI += s.callChgOI;
    totalPutChgOI += s.putChgOI;
    if (s.callOI > callWall.oi) callWall = { strike: s.strike, oi: s.callOI };
    if (s.putOI > putWall.oi) putWall = { strike: s.strike, oi: s.putOI };
    if (s.callChgOI > topCallAdder.chgOI) {
      topCallAdder = { strike: s.strike, chgOI: s.callChgOI };
    }
    if (s.putChgOI > topPutAdder.chgOI) {
      topPutAdder = { strike: s.strike, chgOI: s.putChgOI };
    }
  }

  if (!Number.isFinite(topCallAdder.chgOI)) topCallAdder = { strike: 0, chgOI: 0 };
  if (!Number.isFinite(topPutAdder.chgOI)) topPutAdder = { strike: 0, chgOI: 0 };

  const pcr = totalCallOI > 0 ? round2(totalPutOI / totalCallOI) : 0;
  const chgPcr =
    totalCallChgOI > 0 && totalPutChgOI >= 0
      ? round2(totalPutChgOI / totalCallChgOI)
      : null;
  const maxPain = calculateMaxPain(allStrikes);

  // Find ATM strike index nearest to spotPrice
  let atmIndex = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < allStrikes.length; i += 1) {
    const diff = Math.abs(allStrikes[i].strike - spotPrice);
    if (diff < bestDiff) {
      bestDiff = diff;
      atmIndex = i;
    }
  }
  const atmStrike = allStrikes[atmIndex]?.strike ?? spotPrice;
  const startIdx = Math.max(0, atmIndex - strikeWindow);
  const endIdx = Math.min(allStrikes.length, atmIndex + strikeWindow + 1);
  const strikes = allStrikes.slice(startIdx, endIdx);

  // Futures contracts (sorted near -> next -> far by expiry label parsing)
  const rawFutures = Array.isArray(payload.futures) ? payload.futures : [];
  const contracts: OIFutureContract[] = rawFutures
    .map((f): OIFutureContract | null => {
      const lp = f.livePrice;
      if (!lp) return null;
      const oi = Math.max(0, Math.round(Number(lp.openInterest ?? 0)));
      const prevOI = Math.max(0, Math.round(Number(lp.prevOpenInterest ?? 0)));
      const chgOI = oi - prevOI;
      const chgOIPct = prevOI > 0 ? round2((chgOI / prevOI) * 100) : 0;
      const changePct = round2(Number(lp.dayChangePerc ?? 0));
      return {
        contract: String(f.contract ?? ''),
        expiry: String(f.expiry ?? '').trim(),
        ltp: round2(Number(lp.ltp ?? 0)),
        change: round2(Number(lp.dayChange ?? 0)),
        changePct,
        oi,
        prevOI,
        chgOI,
        chgOIPct,
        volume: Math.max(0, Math.round(Number(lp.volume ?? 0))),
        buildup: classifyOIBuildup(changePct, chgOIPct),
      };
    })
    .filter((c): c is OIFutureContract => c !== null && c.contract.length > 0)
    .sort((a, b) => Date.parse(a.expiry.replace(/'/g, '20')) - Date.parse(b.expiry.replace(/'/g, '20')));

  const futuresTotalOI = contracts.reduce((sum, c) => sum + c.oi, 0);
  const futuresPrevOI = contracts.reduce((sum, c) => sum + c.prevOI, 0);
  const futuresChgOI = futuresTotalOI - futuresPrevOI;
  const futuresChgOIPct =
    futuresPrevOI > 0 ? round2((futuresChgOI / futuresPrevOI) * 100) : 0;
  const refPricePct = spotPrice > 0 ? spotChangePct : (contracts[0]?.changePct ?? 0);
  const futuresBuildup = classifyOIBuildup(refPricePct, futuresChgOIPct);

  return {
    symbol: symbol.toUpperCase(),
    source: 'groww_nse_fno',
    fetchedAt: nowMs,
    spotPrice,
    spotChange,
    spotChangePct,
    currentExpiry,
    expiryDates,
    lotSize,
    atmStrike,
    totalCallOI,
    totalPutOI,
    totalCallChgOI,
    totalPutChgOI,
    netChgOI: totalPutChgOI - totalCallChgOI,
    pcr,
    chgPcr,
    maxPain,
    callWall,
    putWall,
    topCallAdder,
    topPutAdder,
    futuresTotalOI,
    futuresPrevOI,
    futuresChgOI,
    futuresChgOIPct,
    futuresBuildup,
    contracts,
    strikes,
  };
}
