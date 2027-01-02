import type { Candle } from '../types/market';

export type MonkFibMode = 'SMART_EXTREME' | 'LT_ONLY';
export type MonkNegExt = -1.616 | -1.618;
export type MonkTier = 'ST' | 'IT' | 'LT';
export type MonkSessionClock = 'UTC-4' | 'America/New_York';
export type MonkSessionId = 'NY_OPEN' | 'LONDON_OPEN' | 'LONDON_CLOSE' | 'ASIA';

export interface MonkLockedFibOptions {
  useAnchor?: boolean;
  /** Unix seconds timestamp. Swings and sweeps start at or after this bar. */
  anchorTime?: number | null;
  fibMode?: MonkFibMode;
  invertFib?: boolean;
  negExt?: MonkNegExt;
  guardMS?: boolean;
  obTier?: MonkTier;
  liqTier?: MonkTier;
  useBodyForOB?: boolean;
  liqMargin?: number; // Pine default 4 (divisor = 10 / margin)
  visLiq?: number;
  fvgFlip?: boolean;
  showBprInsteadOfFvg?: boolean;
  visFvgs?: number;
  visObsBull?: number;
  visObsBear?: number;
  visVis?: number;
  sessionClock?: MonkSessionClock;
  /** Timeframe duration in seconds (for intraday checks). */
  timeframeSec?: number;
}

export interface MonkSwingEvent {
  tier: MonkTier;
  type: 'HIGH' | 'LOW';
  index: number;
  time: number;
  price: number;
  label: string; // e.g. STH, STL, ITH, ITL, LTH, LTL
}

export interface MonkStructureEvent {
  id: string;
  tier: MonkTier;
  kind: 'BOS' | 'CHOCH' | 'SFP' | 'FAILED';
  direction: 'BULLISH' | 'BEARISH';
  fromIndex: number;
  index: number;
  time: number;
  price: number;
  wickPrice?: number;
  label: string; // e.g. ST-BoS, IT-CHoCH, STH-SFP, LT-FAILED
}

export interface MonkOrderBlock {
  id: string;
  side: 'BULL' | 'BEAR';
  originTime: number;
  originIndex: number;
  createdIndex: number;
  top: number;
  btm: number;
  breaker: boolean;
  breakerTime?: number;
  tag: '+OB' | '-OB' | '+Breaker' | '-Breaker';
}

export interface MonkFvgZone {
  id: string;
  side: 1 | -1; // current polarity: 1 bullish, -1 bearish
  originSide: 1 | -1;
  startIndex: number;
  bornIndex: number;
  changedIndex: number;
  endedIndex: number | null;
  top: number;
  btm: number;
  isInverted: boolean;
  isBpr: boolean;
  touched: boolean;
  tag: string; // +FVG, -FVG, +IFVG, -IFVG, +BPR, -BPR
}

export interface MonkLiquidityZone {
  id: string;
  side: 'BSL' | 'SSL';
  top: number;
  btm: number;
  price: number;
  startIndex: number;
  updatedIndex: number;
  endedIndex: number | null;
  touched: boolean;
  swept: boolean;
}

export interface MonkVolumeImbalance {
  id: string;
  side: 'BULL' | 'BEAR';
  index: number;
  top: number;
  btm: number;
  mid: number;
}

export interface MonkDisplacement {
  index: number;
  time: number;
  side: 'UP' | 'DN';
  price: number;
}

export interface MonkKillzoneBox {
  id: string;
  session: MonkSessionId;
  label: string; // e.g. "Monday - NY Open"
  shortLabel: string;
  startIndex: number;
  endIndex: number;
  maxH: number;
  minL: number;
  active: boolean;
  color: string;
}

export interface MonkMidnightOpen {
  index: number;
  time: number;
  price: number;
}

export interface MonkFibLevel {
  ratio: number;
  key: string;
  label: string;
  price: number;
  kind: 'EDGE' | 'EQ' | 'OTE' | 'MID' | 'EXT';
  touchedNow: boolean;
}

export interface MonkLockedFibState {
  ready: boolean;
  mode: MonkFibMode;
  invertFib: boolean;
  negExt: MonkNegExt;
  guardMS: boolean;
  lockH: number | null;
  lockL: number | null;
  lockHX: number | null;
  lockLX: number | null;
  lockedAt: number | null;
  lockedAtTime: number | null;
  highLast: boolean;
  upperExt: number | null;
  lowerExt: number | null;
  farHigh: number | null;
  farLow: number | null;
  hitMajorLastBar: boolean;
  movedFibLastBar: boolean;
  hitMajorLabel: string | null;
  positionPct: number | null; // 0 = fibZero, 100 = fibOne
  levels: MonkFibLevel[];
  diag: { x1: number; y1: number; x2: number; y2: number } | null;
  vert: { x: number; y1: number; y2: number } | null;
}

export interface MonkTierSummary {
  tier: MonkTier;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  lastHigh: MonkSwingEvent | null;
  lastLow: MonkSwingEvent | null;
  lastEvent: MonkStructureEvent | null;
  sfpCount: number;
  failedCount: number;
}

export interface MonkIctReport {
  anchorEnabled: boolean;
  anchorIndex: number;
  anchorTime: number | null;
  currentPrice: number;
  lockedFib: MonkLockedFibState;
  tiers: Record<MonkTier, MonkTierSummary>;
  swings: MonkSwingEvent[];
  structureEvents: MonkStructureEvent[];
  orderBlocks: MonkOrderBlock[];
  fvgs: MonkFvgZone[];
  bprs: MonkFvgZone[];
  liquidityZones: MonkLiquidityZone[];
  volumeImbalances: MonkVolumeImbalance[];
  displacements: MonkDisplacement[];
  killzones: MonkKillzoneBox[];
  activeSessionName: string;
  midnightOpen: MonkMidnightOpen | null;
  midnightBias: 'ABOVE' | 'BELOW' | 'AT' | 'N/A';
  sweepUpRecent: boolean;
  sweepDownRecent: boolean;
  atr10: number;
  sweepAtr17: number;
}

const ZONE_LIFE = 120;
const ZONE_DEPTH = 8;
const PERC_BODY = 0.36;
const MAX_ZZ = 50;

const SESSION_DEFS: Array<{
  id: MonkSessionId;
  title: string;
  shortLabel: string;
  startMin: number;
  endMin: number; // exclusive; may wrap midnight if startMin > endMin
  color: string;
}> = [
  { id: 'NY_OPEN', title: 'NY Open', shortLabel: 'NY Open', startMin: 7 * 60, endMin: 10 * 60, color: '#ff5d00' },
  { id: 'LONDON_OPEN', title: 'London Open', shortLabel: 'London', startMin: 2 * 60, endMin: 5 * 60, color: '#00bcd4' },
  { id: 'LONDON_CLOSE', title: 'London Close', shortLabel: 'LDN Close', startMin: 10 * 60, endMin: 12 * 60, color: '#2157f3' },
  { id: 'ASIA', title: 'Asian', shortLabel: 'Asia', startMin: 20 * 60, endMin: 24 * 60, color: '#e91e63' },
];

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function computeRmaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (values.length < period || period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]) / period;
    out[i] = prev;
  }
  return out;
}

function computeAtrSeries(candles: Candle[], period: number): number[] {
  if (candles.length === 0) return [];
  const tr = candles.map((c, i) => {
    if (i === 0) return Math.max(0, c.high - c.low);
    const prevClose = candles[i - 1].close;
    return Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose),
    );
  });
  return computeRmaSeries(tr, period);
}

function computeSmaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

const nyFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getClockParts(
  unixSec: number,
  clock: MonkSessionClock,
): { dateKey: number; weekday: string; hour: number; minute: number; second: number } {
  const ms = unixSec * 1000;
  if (clock === 'UTC-4') {
    const shifted = new Date(ms - 4 * 3600 * 1000);
    const y = shifted.getUTCFullYear();
    const m = shifted.getUTCMonth() + 1;
    const d = shifted.getUTCDate();
    return {
      dateKey: y * 10000 + m * 100 + d,
      weekday: WEEKDAYS[shifted.getUTCDay()],
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      second: shifted.getUTCSeconds(),
    };
  }
  let fmt = nyFormatterCache.get(clock);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    nyFormatterCache.set(clock, fmt);
  }
  const parts = fmt.formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year || 0);
  const month = Number(map.month || 0);
  const day = Number(map.day || 0);
  const hourRaw = Number(map.hour || 0);
  return {
    dateKey: year * 10000 + month * 100 + day,
    weekday: map.weekday || 'Day',
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(map.minute || 0),
    second: Number(map.second || 0),
  };
}

function inSession(minuteOfDay: number, startMin: number, endMin: number): boolean {
  if (startMin < endMin) return minuteOfDay >= startMin && minuteOfDay < endMin;
  return minuteOfDay >= startMin || minuteOfDay < endMin;
}

function queryPivot(lastPrice: number, midPrice: number, prevPrice: number, isHigh: boolean): boolean {
  if (!Number.isFinite(lastPrice) || !Number.isFinite(midPrice) || !Number.isFinite(prevPrice)) {
    return false;
  }
  return isHigh
    ? prevPrice < midPrice && midPrice >= lastPrice
    : prevPrice > midPrice && midPrice <= lastPrice;
}

interface IctMsState {
  lastPrice: number;
  midPrice: number;
  prevPrice: number;
  lastIndex: number;
  midIndex: number;
  prevIndex: number;
  isCrossed: boolean;
  isConfirmed: boolean;
  sweptOnce: boolean;
  knownAt: number;
  breakEvent: MonkStructureEvent | null;
}

function makeIctMs(): IctMsState {
  return {
    lastPrice: NaN,
    midPrice: NaN,
    prevPrice: NaN,
    lastIndex: NaN,
    midIndex: NaN,
    prevIndex: NaN,
    isCrossed: false,
    isConfirmed: false,
    sweptOnce: false,
    knownAt: NaN,
    breakEvent: null,
  };
}

function updateIctMs(ms: IctMsState, price: number, idx: number, barIdx: number): void {
  ms.isCrossed = false;
  ms.isConfirmed = false;
  ms.sweptOnce = false;
  ms.knownAt = barIdx;
  ms.breakEvent = null;
  ms.prevPrice = ms.midPrice;
  ms.midPrice = ms.lastPrice;
  ms.lastPrice = price;
  ms.prevIndex = ms.midIndex;
  ms.midIndex = ms.lastIndex;
  ms.lastIndex = idx;
}

interface TrendState {
  direction: -1 | 0 | 1;
  breakBar: number;
  shift: boolean;
}

interface InternalOb {
  top: number;
  btm: number;
  originTime: number;
  originIndex: number;
  breaker: boolean;
  breakLoc?: number;
  changed: number;
  created: number;
}

interface InternalGap {
  top: number;
  btm: number;
  pos: 1 | -1;
  originSide: 1 | -1;
  startBar: number;
  changed: number;
  born: number;
  ended: number | null;
  isInverted: boolean;
  touched: boolean;
}

interface InternalLiq {
  top: number;
  btm: number;
  price: number;
  startBar: number;
  updated: number;
  born: number;
  touched: boolean;
  ended: number | null;
}

export function inferTimeframeSec(candles: Candle[], fallback = 900): number {
  if (candles.length < 2) return fallback;
  const diffs: number[] = [];
  for (let i = Math.max(1, candles.length - 12); i < candles.length; i++) {
    const d = candles[i].time - candles[i - 1].time;
    if (d > 0) diffs.push(d);
  }
  if (diffs.length === 0) return fallback;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

export function analyzeMonkLockedFib(
  candles: Candle[],
  options: MonkLockedFibOptions = {},
): MonkIctReport {
  const {
    useAnchor = false,
    anchorTime = null,
    fibMode = 'SMART_EXTREME',
    invertFib = false,
    negExt = -1.616,
    guardMS = true,
    obTier = 'ST',
    liqTier = 'ST',
    useBodyForOB = true,
    liqMargin = 4,
    visLiq = 2,
    fvgFlip = true,
    showBprInsteadOfFvg = false,
    visFvgs = 5,
    visObsBull = 2,
    visObsBear = 2,
    visVis = 2,
    sessionClock = 'UTC-4',
    timeframeSec,
  } = options;

  const emptyLocked: MonkLockedFibState = {
    ready: false,
    mode: fibMode,
    invertFib,
    negExt,
    guardMS,
    lockH: null,
    lockL: null,
    lockHX: null,
    lockLX: null,
    lockedAt: null,
    lockedAtTime: null,
    highLast: false,
    upperExt: null,
    lowerExt: null,
    farHigh: null,
    farLow: null,
    hitMajorLastBar: false,
    movedFibLastBar: false,
    hitMajorLabel: null,
    positionPct: null,
    levels: [],
    diag: null,
    vert: null,
  };

  const makeEmptyTier = (tier: MonkTier): MonkTierSummary => ({
    tier,
    direction: 'NEUTRAL',
    lastHigh: null,
    lastLow: null,
    lastEvent: null,
    sfpCount: 0,
    failedCount: 0,
  });

  if (candles.length < 5) {
    return {
      anchorEnabled: useAnchor,
      anchorIndex: 0,
      anchorTime: candles[0]?.time ?? null,
      currentPrice: candles[candles.length - 1]?.close ?? 0,
      lockedFib: emptyLocked,
      tiers: {
        ST: makeEmptyTier('ST'),
        IT: makeEmptyTier('IT'),
        LT: makeEmptyTier('LT'),
      },
      swings: [],
      structureEvents: [],
      orderBlocks: [],
      fvgs: [],
      bprs: [],
      liquidityZones: [],
      volumeImbalances: [],
      displacements: [],
      killzones: [],
      activeSessionName: 'Outside',
      midnightOpen: null,
      midnightBias: 'N/A',
      sweepUpRecent: false,
      sweepDownRecent: false,
      atr10: 0,
      sweepAtr17: 0,
    };
  }

  const tfSec = timeframeSec ?? inferTimeframeSec(candles);
  const isIntraday = tfSec < 86400;
  const liqDivisor = 10 / Math.max(2, Math.min(7, liqMargin));

  // Warm-up series computed on full chart history (matches Pine comment)
  const atr10Series = computeAtrSeries(candles, 10);
  const atr17Series = computeAtrSeries(candles, 17);
  const bodySeries = candles.map((c) => Math.abs(c.close - c.open));
  const meanBodySeries = computeSmaSeries(bodySeries, 10);

  // Anchor index
  let anchorIndex = 0;
  if (useAnchor && anchorTime !== null && Number.isFinite(anchorTime)) {
    const found = candles.findIndex((c) => c.time >= anchorTime);
    anchorIndex = found >= 0 ? found : candles.length - 1;
  }

  // Tier states
  const stLow = makeIctMs();
  const stHigh = makeIctMs();
  const stMS: TrendState = { direction: 0, breakBar: NaN, shift: false };

  const itLow = makeIctMs();
  const itHigh = makeIctMs();
  const itMS: TrendState = { direction: 0, breakBar: NaN, shift: false };

  const ltLow = makeIctMs();
  const ltHigh = makeIctMs();
  const ltMS: TrendState = { direction: 0, breakBar: NaN, shift: false };

  let topSwing: { y: number; x: number; crossed: boolean } = { y: NaN, x: NaN, crossed: false };
  let btmSwing: { y: number; x: number; crossed: boolean } = { y: NaN, x: NaN, crossed: false };

  // Dynamic Liquidity ZigZag
  const zzD = new Array<number>(MAX_ZZ).fill(0);
  const zzX = new Array<number>(MAX_ZZ).fill(0);
  const zzY = new Array<number>(MAX_ZZ).fill(NaN);
  const liqB: InternalLiq[] = [];
  const liqS: InternalLiq[] = [];

  const inOutZZ = (d: number, x2: number, y2: number) => {
    zzD.unshift(d);
    zzX.unshift(x2);
    zzY.unshift(y2);
    zzD.pop();
    zzX.pop();
    zzY.pop();
  };

  const processDynamicLiquidity = (isHigh: boolean, swingIdx: number, swingPrice: number, n: number, atr: number) => {
    const dir = zzD[0];
    const firstPrice = zzY[0];
    if (isHigh) {
      if (dir < 1) inOutZZ(1, swingIdx, swingPrice);
      else if (dir === 1 && swingPrice > firstPrice) {
        zzX[0] = swingIdx;
        zzY[0] = swingPrice;
      }
    } else {
      if (dir > -1) inOutZZ(-1, swingIdx, swingPrice);
      else if (dir === -1 && swingPrice < firstPrice) {
        zzX[0] = swingIdx;
        zzY[0] = swingPrice;
      }
    }

    if (Number.isFinite(atr) && atr > 0) {
      let count = 0;
      let stP = 0;
      let stB = 0;
      let minP = -1e30;
      let maxP = 1e30;
      const step = atr / liqDivisor;
      for (let i = 0; i < MAX_ZZ; i++) {
        if (zzD[i] === (isHigh ? 1 : -1)) {
          const p = zzY[i];
          if (!Number.isFinite(p)) continue;
          if (isHigh ? p > swingPrice + step : p < swingPrice - step) {
            break;
          } else if (p > swingPrice - step && p < swingPrice + step) {
            count += 1;
            stB = zzX[i];
            stP = p;
            if (p > minP) minP = p;
            if (p < maxP) maxP = p;
          }
        }
      }
      if (count > 2) {
        const pool = isHigh ? liqB : liqS;
        const avg = (minP + maxP) / 2;
        const upper = avg + step;
        const lower = avg - step;
        const reuse = pool.length > 0 && stB === pool[0].startBar;
        if (reuse) {
          const item = pool[0];
          if (item.ended === null && (item.top !== upper || item.btm !== lower)) {
            item.top = upper;
            item.btm = lower;
            item.updated = n;
          }
        } else {
          pool.unshift({
            top: upper,
            btm: lower,
            price: stP,
            startBar: stB,
            updated: n,
            born: n,
            touched: false,
            ended: null,
          });
          if (pool.length > 50) pool.pop();
        }
      }
    }
  };

  // Output collections
  const swings: MonkSwingEvent[] = [];
  const structureEvents: MonkStructureEvent[] = [];
  const bullishObs: InternalOb[] = [];
  const bearishObs: InternalOb[] = [];
  const fvgUp: InternalGap[] = [];
  const fvgDn: InternalGap[] = [];
  const bprUp: InternalGap[] = [];
  const bprDn: InternalGap[] = [];
  const vis: MonkVolumeImbalance[] = [];
  const displacements: MonkDisplacement[] = [];
  const killzones: MonkKillzoneBox[] = [];

  const activeKillzones: Record<MonkSessionId, MonkKillzoneBox | null> = {
    NY_OPEN: null,
    LONDON_OPEN: null,
    LONDON_CLOSE: null,
    ASIA: null,
  };

  let prevNyDate = -1;
  let midnightOpen: MonkMidnightOpen | null = null;
  let activeSessionName = 'Outside';

  // Locked Fibonacci persistent state
  let lockH = NaN;
  let lockL = NaN;
  let lockHX = NaN;
  let lockLX = NaN;
  let lockedAt = NaN;
  let testedHigh = NaN;
  let testedLow = NaN;
  let upperTest = NaN;
  let lowerTest = NaN;
  let hitMajorLastBar = false;
  let movedFibLastBar = false;
  let hitMajorLabel: string | null = null;

  let lastSweepUpBar = -9999;
  let lastSweepDownBar = -9999;
  let prevImbUp = false;
  let prevImbDn = false;

  const isAnchoredAt = (i: number) => i >= anchorIndex;

  const registerGap = (
    gaps: InternalGap[],
    side: 1 | -1,
    ceiling: number,
    floorPrice: number,
    consecutive: boolean,
    n: number,
  ) => {
    let merge = false;
    if (consecutive && gaps.length > 0) {
      const prev = gaps[0];
      if (prev.ended === null && !prev.isInverted && prev.changed === n - 1) {
        if (side === 1) prev.top = ceiling;
        else prev.btm = floorPrice;
        prev.changed = n;
        merge = true;
      }
    }
    if (!merge) {
      gaps.unshift({
        top: ceiling,
        btm: floorPrice,
        pos: side,
        originSide: side,
        startBar: Math.max(0, n - 2),
        changed: n,
        born: n,
        ended: null,
        isInverted: false,
        touched: false,
      });
      if (gaps.length > 25) gaps.pop();
    }
  };

  const registerBpr = (book: InternalGap[], fresh: InternalGap, prior: InternalGap, n: number) => {
    const ceiling = Math.min(fresh.top, prior.top);
    const floorPrice = Math.max(fresh.btm, prior.btm);
    if (ceiling > floorPrice && n - prior.changed <= ZONE_LIFE) {
      let revised = false;
      if (book.length > 0) {
        const prev = book[0];
        if (prev.startBar === fresh.startBar && prev.ended === null) {
          prev.top = ceiling;
          prev.btm = floorPrice;
          prev.changed = n;
          revised = true;
        }
      }
      if (!revised) {
        book.unshift({
          top: ceiling,
          btm: floorPrice,
          pos: fresh.pos,
          originSide: fresh.pos,
          startBar: fresh.startBar,
          changed: n,
          born: n,
          ended: null,
          isInverted: false,
          touched: false,
        });
        if (book.length > 25) book.pop();
      }
    }
  };

  const updateGaps = (book: InternalGap[], isBpr: boolean, n: number, c: Candle) => {
    for (const z of book) {
      if (z.ended === null && n > z.changed) {
        const up = z.pos === 1;
        if (up ? c.low < z.top : c.high > z.btm) {
          z.touched = true;
        }
        const breached = up
          ? isBpr
            ? c.low < z.btm
            : c.close < z.btm
          : isBpr
            ? c.high > z.top
            : c.close > z.top;
        if (breached) {
          if (!isBpr && fvgFlip && !z.isInverted) {
            z.isInverted = true;
            z.pos = z.pos === 1 ? -1 : 1;
            z.changed = n;
          } else {
            z.ended = n;
          }
        }
      }
    }
  };

  for (let n = 0; n < candles.length; n++) {
    const c = candles[n];
    const prevC = n > 0 ? candles[n - 1] : null;
    const prev2C = n > 1 ? candles[n - 2] : null;
    const atr = atr10Series[n];
    const sweepATR = atr17Series[n];
    const mx = Math.max(c.open, c.close);
    const mn = Math.min(c.open, c.close);
    const body = bodySeries[n];
    const meanBody = meanBodySeries[n];
    const obMaxAt = (idx: number) => (useBodyForOB ? Math.max(candles[idx].open, candles[idx].close) : candles[idx].high);
    const obMinAt = (idx: number) => (useBodyForOB ? Math.min(candles[idx].open, candles[idx].close) : candles[idx].low);

    // Guard MS checks use the current locked range
    const lockSpan = lockH - lockL;
    const upperExt = Number.isFinite(lockSpan)
      ? lockH + lockSpan * ((lockHX > lockLX) !== invertFib ? -negExt : 0.618)
      : NaN;
    const lowerExt = Number.isFinite(lockSpan)
      ? lockL - lockSpan * ((lockHX > lockLX) !== invertFib ? 0.618 : -negExt)
      : NaN;
    const allowHigh =
      !guardMS ||
      !Number.isFinite(lockH) ||
      (c.low <= lockH && c.high >= lockH) ||
      (Number.isFinite(upperExt) && c.low <= upperExt && c.high >= upperExt);
    const allowLow =
      !guardMS ||
      !Number.isFinite(lockL) ||
      (c.low <= lockL && c.high >= lockL) ||
      (Number.isFinite(lowerExt) && c.low <= lowerExt && c.high >= lowerExt);

    const trackSwing = (
      ms: IctMsState,
      isHigh: boolean,
      trend: TrendState,
      tier: MonkTier,
    ): boolean => {
      const level = ms.lastPrice;
      let wick = false;
      const dir: 1 | -1 = isHigh ? 1 : -1;
      if (Number.isFinite(level)) {
        const broke = isHigh ? c.close > level : c.close < level;
        const rejected =
          prevC !== null &&
          (isHigh
            ? c.high > level && c.close < level && prevC.close <= level
            : c.low < level && c.close > level && prevC.close >= level);

        if (!ms.isCrossed && !ms.sweptOnce && n > ms.knownAt && rejected) {
          ms.sweptOnce = true;
          wick = true;
          structureEvents.push({
            id: `${tier}-SFP-${isHigh ? 'H' : 'L'}-${n}`,
            tier,
            kind: 'SFP',
            direction: isHigh ? 'BEARISH' : 'BULLISH',
            fromIndex: ms.lastIndex,
            index: n,
            time: c.time,
            price: level,
            wickPrice: isHigh ? c.high : c.low,
            label: `${tier}${isHigh ? 'H-SFP' : 'L-SFP'}`,
          });
        }

        if (broke && !ms.isCrossed && (isHigh ? allowHigh : allowLow)) {
          ms.isCrossed = true;
          trend.shift = trend.direction === -dir;
          trend.breakBar = n;
          trend.direction = dir;
          const kind = trend.shift ? 'CHOCH' : 'BOS';
          const ev: MonkStructureEvent = {
            id: `${tier}-${kind}-${isHigh ? 'H' : 'L'}-${n}`,
            tier,
            kind,
            direction: isHigh ? 'BULLISH' : 'BEARISH',
            fromIndex: ms.lastIndex,
            index: n,
            time: c.time,
            price: level,
            label: `${tier}-${trend.shift ? 'CHoCH' : 'BoS'}`,
          };
          ms.breakEvent = ev;
          structureEvents.push(ev);
        }

        if (ms.isCrossed && !ms.isConfirmed && Number.isFinite(sweepATR) && sweepATR > 0) {
          const failed = isHigh ? c.close < level - sweepATR : c.close > level + sweepATR;
          if (Math.abs(c.close - level) > sweepATR) {
            ms.isConfirmed = true;
            if (failed && ms.breakEvent) {
              ms.breakEvent.kind = 'FAILED';
              ms.breakEvent.label = `${tier}-FAILED`;
            }
          }
        }
      }
      return wick;
    };

    let sfpUp = false;
    let sfpDown = false;

    if (isAnchoredAt(n)) {
      const anchored2 = n >= 2 && isAnchoredAt(n - 2);
      const stLowCond =
        anchored2 && prevC !== null && prev2C !== null && queryPivot(c.low, prevC.low, prev2C.low, false);
      const stHighCond =
        anchored2 && prevC !== null && prev2C !== null && queryPivot(c.high, prevC.high, prev2C.high, true);

      if (stLowCond && prevC) {
        updateIctMs(stLow, prevC.low, n - 1, n);
        swings.push({
          tier: 'ST',
          type: 'LOW',
          index: n - 1,
          time: prevC.time,
          price: prevC.low,
          label: 'STL',
        });
        if (obTier === 'ST') btmSwing = { y: stLow.lastPrice, x: stLow.lastIndex, crossed: false };
        if (liqTier === 'ST') processDynamicLiquidity(false, stLow.lastIndex, stLow.lastPrice, n, atr);
      }

      if (stHighCond && prevC) {
        updateIctMs(stHigh, prevC.high, n - 1, n);
        swings.push({
          tier: 'ST',
          type: 'HIGH',
          index: n - 1,
          time: prevC.time,
          price: prevC.high,
          label: 'STH',
        });
        if (obTier === 'ST') topSwing = { y: stHigh.lastPrice, x: stHigh.lastIndex, crossed: false };
        if (liqTier === 'ST') processDynamicLiquidity(true, stHigh.lastIndex, stHigh.lastPrice, n, atr);
      }

      if (trackSwing(stLow, false, stMS, 'ST')) sfpUp = true;
      if (trackSwing(stHigh, true, stMS, 'ST')) sfpDown = true;

      // IT Low promotion
      if (
        queryPivot(stLow.lastPrice, stLow.midPrice, stLow.prevPrice, false) &&
        (!Number.isFinite(itLow.lastIndex) || itLow.lastIndex !== stLow.midIndex)
      ) {
        updateIctMs(itLow, stLow.midPrice, stLow.midIndex, n);
        const existing = swings.find((s) => s.type === 'LOW' && s.index === itLow.lastIndex);
        if (existing) {
          existing.tier = 'IT';
          existing.label = 'ITL';
        }
        if (obTier === 'IT') btmSwing = { y: itLow.lastPrice, x: itLow.lastIndex, crossed: false };
        if (liqTier === 'IT') processDynamicLiquidity(false, itLow.lastIndex, itLow.lastPrice, n, atr);
      }

      // IT High promotion
      if (
        queryPivot(stHigh.lastPrice, stHigh.midPrice, stHigh.prevPrice, true) &&
        (!Number.isFinite(itHigh.lastIndex) || itHigh.lastIndex !== stHigh.midIndex)
      ) {
        updateIctMs(itHigh, stHigh.midPrice, stHigh.midIndex, n);
        const existing = swings.find((s) => s.type === 'HIGH' && s.index === itHigh.lastIndex);
        if (existing) {
          existing.tier = 'IT';
          existing.label = 'ITH';
        }
        if (obTier === 'IT') topSwing = { y: itHigh.lastPrice, x: itHigh.lastIndex, crossed: false };
        if (liqTier === 'IT') processDynamicLiquidity(true, itHigh.lastIndex, itHigh.lastPrice, n, atr);
      }

      if (trackSwing(itLow, false, itMS, 'IT')) sfpUp = true;
      if (trackSwing(itHigh, true, itMS, 'IT')) sfpDown = true;

      // LT Low promotion
      if (
        queryPivot(itLow.lastPrice, itLow.midPrice, itLow.prevPrice, false) &&
        (!Number.isFinite(ltLow.lastIndex) || ltLow.lastIndex !== itLow.midIndex)
      ) {
        updateIctMs(ltLow, itLow.midPrice, itLow.midIndex, n);
        const existing = swings.find((s) => s.type === 'LOW' && s.index === ltLow.lastIndex);
        if (existing) {
          existing.tier = 'LT';
          existing.label = 'LTL';
        }
        if (obTier === 'LT') btmSwing = { y: ltLow.lastPrice, x: ltLow.lastIndex, crossed: false };
        if (liqTier === 'LT') processDynamicLiquidity(false, ltLow.lastIndex, ltLow.lastPrice, n, atr);
      }

      // LT High promotion
      if (
        queryPivot(itHigh.lastPrice, itHigh.midPrice, itHigh.prevPrice, true) &&
        (!Number.isFinite(ltHigh.lastIndex) || ltHigh.lastIndex !== itHigh.midIndex)
      ) {
        updateIctMs(ltHigh, itHigh.midPrice, itHigh.midIndex, n);
        const existing = swings.find((s) => s.type === 'HIGH' && s.index === ltHigh.lastIndex);
        if (existing) {
          existing.tier = 'LT';
          existing.label = 'LTH';
        }
        if (obTier === 'LT') topSwing = { y: ltHigh.lastPrice, x: ltHigh.lastIndex, crossed: false };
        if (liqTier === 'LT') processDynamicLiquidity(true, ltHigh.lastIndex, ltHigh.lastPrice, n, atr);
      }

      if (trackSwing(ltLow, false, ltMS, 'LT')) sfpUp = true;
      if (trackSwing(ltHigh, true, ltMS, 'LT')) sfpDown = true;
    }

    // Visit liquidity pools (requires outer sweep + midpoint reclaim)
    const visitPool = (pool: InternalLiq[], isHigh: boolean): boolean => {
      let swept = false;
      for (let j = 0; j < pool.length; j++) {
        const q = pool[j];
        if (q.ended === null && n > q.updated) {
          const center = (q.top + q.btm) / 2;
          if (isHigh ? c.high >= q.btm : c.low <= q.top) q.touched = true;
          if (isHigh ? c.high > q.top : c.low < q.btm) {
            q.ended = n;
            const reclaimed =
              prevC !== null &&
              (isHigh
                ? c.close < center && prevC.close <= q.top
                : c.close > center && prevC.close >= q.btm);
            if (j < ZONE_DEPTH && n - q.updated <= ZONE_LIFE && reclaimed) {
              swept = true;
            }
          }
        }
      }
      return swept;
    };

    const poolDown = visitPool(liqB, true);
    const poolUp = visitPool(liqS, false);
    if (sfpUp || poolUp) lastSweepUpBar = n;
    if (sfpDown || poolDown) lastSweepDownBar = n;

    // Killzones & NY Midnight Open
    const parts = getClockParts(c.time, sessionClock);
    const minuteOfDay = parts.hour * 60 + parts.minute;
    let sessLabelNow = 'Outside';
    for (const def of SESSION_DEFS) {
      const inSess = isIntraday && inSession(minuteOfDay, def.startMin, def.endMin);
      if (inSess && sessLabelNow === 'Outside') {
        sessLabelNow = def.shortLabel;
      }
      const existing = activeKillzones[def.id];
      if (inSess && isAnchoredAt(n)) {
        if (!existing) {
          const kz: MonkKillzoneBox = {
            id: `${def.id}-${n}`,
            session: def.id,
            label: `${parts.weekday} - ${def.title}`,
            shortLabel: def.shortLabel,
            startIndex: n,
            endIndex: n,
            maxH: c.high,
            minL: c.low,
            active: true,
            color: def.color,
          };
          activeKillzones[def.id] = kz;
          killzones.push(kz);
        } else {
          existing.maxH = Math.max(existing.maxH, c.high);
          existing.minL = Math.min(existing.minL, c.low);
          existing.endIndex = n;
        }
      } else if (existing) {
        existing.active = false;
        activeKillzones[def.id] = null;
      }
    }
    activeSessionName = sessLabelNow;

    if (n === 0 || parts.dateKey !== prevNyDate) {
      prevNyDate = parts.dateKey;
      if (isIntraday && parts.hour === 0 && parts.minute === 0 && parts.second === 0) {
        midnightOpen = { index: n, time: c.time, price: c.open };
      } else if (isIntraday && parts.hour === 0 && tfSec >= 300) {
        // Fallback when 5m/15m/1H bar starts at 00:00
        midnightOpen = { index: n, time: c.time, price: c.open };
      }
    }

    // Displacement & Imbalances (FVG -> IFVG Flip, BPR, VI)
    const lBody = Number.isFinite(body) && body > 0 && c.high - mx < body * PERC_BODY && mn - c.low < body * PERC_BODY;
    const lBodyUp = Number.isFinite(meanBody) && body > meanBody && lBody && c.close > c.open;
    const lBodyDn = Number.isFinite(meanBody) && body > meanBody && lBody && c.close < c.open;

    if (isAnchoredAt(n) && lBodyUp) {
      displacements.push({ index: n, time: c.time, side: 'UP', price: c.low });
    }
    if (isAnchoredAt(n) && lBodyDn) {
      displacements.push({ index: n, time: c.time, side: 'DN', price: c.high });
    }

    const prevBody = n >= 1 ? bodySeries[n - 1] : 0;
    const prevMeanBody = n >= 1 ? meanBodySeries[n - 1] : NaN;
    const prevMx = prevC ? Math.max(prevC.open, prevC.close) : 0;
    const prevMn = prevC ? Math.min(prevC.open, prevC.close) : 0;
    const prevLBody = prevC !== null && prevBody > 0 && prevC.high - prevMx < prevBody * PERC_BODY && prevMn - prevC.low < prevBody * PERC_BODY;
    const prevLBodyUp = prevC !== null && Number.isFinite(prevMeanBody) && prevBody > prevMeanBody && prevLBody && prevC.close > prevC.open;
    const prevLBodyDn = prevC !== null && Number.isFinite(prevMeanBody) && prevBody > prevMeanBody && prevLBody && prevC.close < prevC.open;

    const imbUp = n >= 2 && isAnchoredAt(n - 2) && prevLBodyUp && prev2C !== null && c.low > prev2C.high;
    const imbDn = n >= 2 && isAnchoredAt(n - 2) && prevLBodyDn && prev2C !== null && c.high < prev2C.low;

    if (imbUp && prev2C) {
      registerGap(fvgUp, 1, c.low, prev2C.high, prevImbUp, n);
      if (fvgDn.length > 0) registerBpr(bprUp, fvgUp[0], fvgDn[0], n);
    }
    if (imbDn && prev2C) {
      registerGap(fvgDn, -1, prev2C.low, c.high, prevImbDn, n);
      if (fvgUp.length > 0) registerBpr(bprDn, fvgDn[0], fvgUp[0], n);
    }
    prevImbUp = imbUp;
    prevImbDn = imbDn;

    updateGaps(fvgUp, false, n, c);
    updateGaps(fvgDn, false, n, c);
    updateGaps(bprUp, true, n, c);
    updateGaps(bprDn, true, n, c);

    // Volume Imbalance (VI)
    if (n >= 1 && isAnchoredAt(n - 1) && prevC) {
      const vImbBl =
        c.open > prevC.close &&
        prevC.high > c.low &&
        c.close > prevC.close &&
        c.open > prevC.open &&
        prevC.high < mn;
      const vImbBr =
        c.open < prevC.close &&
        prevC.low < c.high &&
        c.close < prevC.close &&
        c.open < prevC.open &&
        prevC.low > mx;
      if (vImbBl) {
        vis.unshift({
          id: `VI-B-${n}`,
          side: 'BULL',
          index: n,
          top: mn,
          btm: prevMx,
          mid: (mn + prevMx) / 2,
        });
      }
      if (vImbBr) {
        vis.unshift({
          id: `VI-S-${n}`,
          side: 'BEAR',
          index: n,
          top: prevMn,
          btm: mx,
          mid: (prevMn + mx) / 2,
        });
      }
      if (vis.length > Math.max(2, visVis)) vis.pop();
    }

    // Dynamic Order Blocks & Breakers
    if (isAnchoredAt(n) && Number.isFinite(topSwing.y)) {
      if (c.close > topSwing.y && !topSwing.crossed && n >= 1) {
        topSwing.crossed = true;
        let minima = obMinAt(n - 1);
        let maxima = obMaxAt(n - 1);
        let originIdx = n - 1;
        const span = Math.min(Math.max(1, n - topSwing.x - 1), 500);
        for (let i = 1; i <= span; i++) {
          const idx = n - i;
          if (idx < 0) break;
          const lo = obMinAt(idx);
          if (lo <= minima) {
            minima = lo;
            maxima = obMaxAt(idx);
            originIdx = idx;
          }
        }
        bullishObs.unshift({
          top: maxima,
          btm: minima,
          originTime: candles[originIdx].time,
          originIndex: originIdx,
          breaker: false,
          changed: n,
          created: n,
        });
        if (bullishObs.length > 40) bullishObs.pop();
      }
      for (let i = bullishObs.length - 1; i >= 0; i--) {
        const el = bullishObs[i];
        if (!el.breaker) {
          if (mn < el.btm) {
            el.breaker = true;
            el.breakLoc = c.time;
            el.changed = n;
          }
        } else if (c.close > el.top) {
          bullishObs.splice(i, 1);
        }
      }
    }

    if (isAnchoredAt(n) && Number.isFinite(btmSwing.y)) {
      if (c.close < btmSwing.y && !btmSwing.crossed && n >= 1) {
        btmSwing.crossed = true;
        let minima = obMinAt(n - 1);
        let maxima = obMaxAt(n - 1);
        let originIdx = n - 1;
        const span = Math.min(Math.max(1, n - btmSwing.x - 1), 500);
        for (let i = 1; i <= span; i++) {
          const idx = n - i;
          if (idx < 0) break;
          const hi = obMaxAt(idx);
          if (hi >= maxima) {
            maxima = hi;
            minima = obMinAt(idx);
            originIdx = idx;
          }
        }
        bearishObs.unshift({
          top: maxima,
          btm: minima,
          originTime: candles[originIdx].time,
          originIndex: originIdx,
          breaker: false,
          changed: n,
          created: n,
        });
        if (bearishObs.length > 40) bearishObs.pop();
      }
      for (let i = bearishObs.length - 1; i >= 0; i--) {
        const el = bearishObs[i];
        if (!el.breaker) {
          if (mx > el.top) {
            el.breaker = true;
            el.breakLoc = c.time;
            el.changed = n;
          }
        } else if (c.close < el.btm) {
          bearishObs.splice(i, 1);
        }
      }
    }

    // Locked Fibonacci state machine (exact Pine v6 logic)
    const hadRange = Number.isFinite(lockedAt);
    const highLastNow = lockHX > lockLX;
    const oldZero = highLastNow !== invertFib ? lockH : lockL;
    const oldOne = highLastNow !== invertFib ? lockL : lockH;
    const farPos = oldZero + (oldOne - oldZero) * 1.618;
    const farNeg = oldZero + (oldOne - oldZero) * negExt;
    const hits = (px: number) => Number.isFinite(px) && c.low <= px && c.high >= px;

    let hitMajorThisBar = false;
    let movedThisBar = false;
    let hitLabelThisBar: string | null = null;
    if (hadRange) {
      if (hits(oldZero)) {
        hitMajorThisBar = true;
        hitLabelThisBar = '0.000';
      } else if (hits(oldOne)) {
        hitMajorThisBar = true;
        hitLabelThisBar = '1.000';
      } else if (hits(farPos)) {
        hitMajorThisBar = true;
        hitLabelThisBar = '1.618';
      } else if (hits(farNeg)) {
        hitMajorThisBar = true;
        hitLabelThisBar = negExt.toFixed(3);
      }
    }

    const smartMode = fibMode === 'SMART_EXTREME';
    let candidateH = ltHigh.lastPrice;
    let candidateL = ltLow.lastPrice;
    let candidateHX = ltHigh.lastIndex;
    let candidateLX = ltLow.lastIndex;

    if (smartMode) {
      if (Number.isFinite(itHigh.lastPrice) && (!Number.isFinite(candidateH) || itHigh.lastPrice > candidateH)) {
        candidateH = itHigh.lastPrice;
        candidateHX = itHigh.lastIndex;
      }
      if (Number.isFinite(itLow.lastPrice) && (!Number.isFinite(candidateL) || itLow.lastPrice < candidateL)) {
        candidateL = itLow.lastPrice;
        candidateLX = itLow.lastIndex;
      }
    }

    if (isAnchoredAt(n)) {
      if (!hadRange) {
        if (
          Number.isFinite(candidateHX) &&
          Number.isFinite(candidateLX) &&
          candidateHX !== candidateLX &&
          candidateH > candidateL
        ) {
          lockH = candidateH;
          lockL = candidateL;
          lockHX = candidateHX;
          lockLX = candidateLX;
          lockedAt = n;
        }
      } else {
        const farHigh = Math.max(farPos, farNeg);
        const farLow = Math.min(farPos, farNeg);
        if ((hits(lockH) || hits(farHigh) || Number.isFinite(upperTest)) && (!Number.isFinite(testedHigh) || c.high > testedHigh)) {
          upperTest = n;
          testedHigh = c.high;
        }
        if ((hits(lockL) || hits(farLow) || Number.isFinite(lowerTest)) && (!Number.isFinite(testedLow) || c.low < testedLow)) {
          lowerTest = n;
          testedLow = c.low;
        }

        const okH = Number.isFinite(upperTest) && candidateHX === upperTest && candidateH === testedHigh && candidateH > lockH;
        const okL = Number.isFinite(lowerTest) && candidateLX === lowerTest && candidateL === testedLow && candidateL < lockL;

        if (okH && (!okL || candidateHX > candidateLX)) {
          if (candidateH >= farHigh && candidateLX > lockHX && candidateLX < candidateHX && candidateL > lockL && candidateL < candidateH) {
            lockL = candidateL;
            lockLX = candidateLX;
          }
          lockH = candidateH;
          lockHX = candidateHX;
          movedThisBar = true;
        } else if (okL && (!okH || candidateLX > candidateHX)) {
          if (candidateL <= farLow && candidateHX > lockLX && candidateHX < candidateLX && candidateH < lockH && candidateH > candidateL) {
            lockH = candidateH;
            lockHX = candidateHX;
          }
          lockL = candidateL;
          lockLX = candidateLX;
          movedThisBar = true;
        }

        if (movedThisBar) {
          lockedAt = n;
          upperTest = NaN;
          lowerTest = NaN;
          testedHigh = NaN;
          testedLow = NaN;
        }
      }
    }

    if (n === candles.length - 1) {
      hitMajorLastBar = hitMajorThisBar;
      movedFibLastBar = movedThisBar;
      hitMajorLabel = hitLabelThisBar;
    }
  }

  // Finalize Locked Fib output
  const lastCandle = candles[candles.length - 1];
  const fibReady = Number.isFinite(lockedAt) && Number.isFinite(lockH) && Number.isFinite(lockL) && lockH > lockL;
  let lockedFib: MonkLockedFibState = emptyLocked;

  if (fibReady) {
    const x1 = Math.min(lockHX, lockLX);
    const x2 = Math.max(lockHX, lockLX);
    const y1 = lockHX > lockLX ? lockL : lockH;
    const y2 = lockHX > lockLX ? lockH : lockL;
    const displayY1 = invertFib ? y2 : y1;
    const displayY2 = invertFib ? y1 : y2;
    const rt = Math.max(x1, x2);
    const fibZero = rt === x1 ? displayY1 : displayY2;
    const fibOne = rt === x1 ? displayY2 : displayY1;
    const df = fibOne - fibZero;
    const highLast = lockHX > lockLX;
    const lockSpan = lockH - lockL;
    const upperExt = lockH + lockSpan * (highLast !== invertFib ? -negExt : 0.618);
    const lowerExt = lockL - lockSpan * (highLast !== invertFib ? 0.618 : -negExt);
    const farPos = fibZero + df * 1.618;
    const farNeg = fibZero + df * negExt;

    const specs: Array<{ ratio: number; key: string; label: string; kind: MonkFibLevel['kind'] }> = [
      { ratio: 0.0, key: '0', label: '0.000', kind: 'EDGE' },
      { ratio: 0.236, key: '0.236', label: '0.236', kind: 'MID' },
      { ratio: 0.382, key: '0.382', label: '0.382', kind: 'MID' },
      { ratio: 0.5, key: '0.5', label: '0.500 (EQ)', kind: 'EQ' },
      { ratio: 0.618, key: '0.618', label: '0.618 (OTE)', kind: 'OTE' },
      { ratio: 0.786, key: '0.786', label: '0.786 (OTE)', kind: 'OTE' },
      { ratio: 1.0, key: '1', label: '1.000', kind: 'EDGE' },
      { ratio: 1.618, key: '1.618', label: '1.618', kind: 'EXT' },
      { ratio: negExt, key: 'negExt', label: negExt.toFixed(3), kind: 'EXT' },
    ];

    const levels: MonkFibLevel[] = specs.map((s) => {
      const price = s.ratio === 1.0 ? fibOne : fibZero + df * s.ratio;
      return {
        ratio: s.ratio,
        key: s.key,
        label: s.label,
        price,
        kind: s.kind,
        touchedNow: lastCandle.low <= price && lastCandle.high >= price,
      };
    });

    const posPct = df !== 0 ? ((lastCandle.close - fibZero) / df) * 100 : null;

    lockedFib = {
      ready: true,
      mode: fibMode,
      invertFib,
      negExt,
      guardMS,
      lockH,
      lockL,
      lockHX,
      lockLX,
      lockedAt,
      lockedAtTime: candles[lockedAt]?.time ?? null,
      highLast,
      upperExt,
      lowerExt,
      farHigh: Math.max(farPos, farNeg),
      farLow: Math.min(farPos, farNeg),
      hitMajorLastBar,
      movedFibLastBar,
      hitMajorLabel,
      positionPct: posPct !== null && Number.isFinite(posPct) ? Math.round(posPct * 10) / 10 : null,
      levels,
      diag: { x1, y1: displayY1, x2, y2: displayY2 },
      vert: { x: rt, y1: fibZero + df * negExt, y2: fibZero + df * 1.618 },
    };
  }

  // Build Tier Summaries
  const buildTierSummary = (tier: MonkTier, msTrend: TrendState): MonkTierSummary => {
    const tierSwings = swings.filter((s) => s.tier === tier);
    const tierEvents = structureEvents.filter((e) => e.tier === tier);
    return {
      tier,
      direction: msTrend.direction === 1 ? 'BULLISH' : msTrend.direction === -1 ? 'BEARISH' : 'NEUTRAL',
      lastHigh: tierSwings.filter((s) => s.type === 'HIGH').slice(-1)[0] ?? null,
      lastLow: tierSwings.filter((s) => s.type === 'LOW').slice(-1)[0] ?? null,
      lastEvent: tierEvents.slice(-1)[0] ?? null,
      sfpCount: tierEvents.filter((e) => e.kind === 'SFP').length,
      failedCount: tierEvents.filter((e) => e.kind === 'FAILED').length,
    };
  };

  // Visible OBs
  const orderBlocks: MonkOrderBlock[] = [
    ...bullishObs.slice(0, visObsBull).map((o): MonkOrderBlock => ({
      id: `MOB-B-${o.created}`,
      side: 'BULL',
      originTime: o.originTime,
      originIndex: o.originIndex,
      createdIndex: o.created,
      top: o.top,
      btm: o.btm,
      breaker: o.breaker,
      breakerTime: o.breakLoc,
      tag: o.breaker ? '-Breaker' : '+OB',
    })),
    ...bearishObs.slice(0, visObsBear).map((o): MonkOrderBlock => ({
      id: `MOB-S-${o.created}`,
      side: 'BEAR',
      originTime: o.originTime,
      originIndex: o.originIndex,
      createdIndex: o.created,
      top: o.top,
      btm: o.btm,
      breaker: o.breaker,
      breakerTime: o.breakLoc,
      tag: o.breaker ? '+Breaker' : '-OB',
    })),
  ];

  // Visible FVGs / IFVGs and BPRs
  const formatGap = (z: InternalGap, isBpr: boolean, idPrefix: string): MonkFvgZone => ({
    id: `${idPrefix}-${z.born}`,
    side: z.pos,
    originSide: z.originSide,
    startIndex: z.startBar,
    bornIndex: z.born,
    changedIndex: z.changed,
    endedIndex: z.ended,
    top: z.top,
    btm: z.btm,
    isInverted: z.isInverted,
    isBpr,
    touched: z.touched,
    tag: `${z.pos === 1 ? '+' : '-'}${isBpr ? 'BPR' : z.isInverted ? 'IFVG' : 'FVG'}`,
  });

  const fvgs: MonkFvgZone[] = showBprInsteadOfFvg
    ? []
    : [
        ...fvgUp.slice(0, visFvgs).map((z) => formatGap(z, false, 'MFVG-U')),
        ...fvgDn.slice(0, visFvgs).map((z) => formatGap(z, false, 'MFVG-D')),
      ];

  const bprs: MonkFvgZone[] = [
    ...bprUp.slice(0, visFvgs).map((z) => formatGap(z, true, 'MBPR-U')),
    ...bprDn.slice(0, visFvgs).map((z) => formatGap(z, true, 'MBPR-D')),
  ];

  // Visible Liquidity Zones
  const liquidityZones: MonkLiquidityZone[] = [
    ...liqB.slice(0, visLiq).map((q): MonkLiquidityZone => ({
      id: `MLIQ-B-${q.born}`,
      side: 'BSL',
      top: q.top,
      btm: q.btm,
      price: q.price,
      startIndex: q.startBar,
      updatedIndex: q.updated,
      endedIndex: q.ended,
      touched: q.touched,
      swept: q.ended !== null,
    })),
    ...liqS.slice(0, visLiq).map((q): MonkLiquidityZone => ({
      id: `MLIQ-S-${q.born}`,
      side: 'SSL',
      top: q.top,
      btm: q.btm,
      price: q.price,
      startIndex: q.startBar,
      updatedIndex: q.updated,
      endedIndex: q.ended,
      touched: q.touched,
      swept: q.ended !== null,
    })),
  ];

  const midnightBias: MonkIctReport['midnightBias'] = midnightOpen
    ? lastCandle.close > midnightOpen.price
      ? 'ABOVE'
      : lastCandle.close < midnightOpen.price
        ? 'BELOW'
        : 'AT'
    : 'N/A';

  return {
    anchorEnabled: useAnchor,
    anchorIndex,
    anchorTime: candles[anchorIndex]?.time ?? null,
    currentPrice: lastCandle.close,
    lockedFib,
    tiers: {
      ST: buildTierSummary('ST', stMS),
      IT: buildTierSummary('IT', itMS),
      LT: buildTierSummary('LT', ltMS),
    },
    swings,
    structureEvents,
    orderBlocks,
    fvgs,
    bprs,
    liquidityZones,
    volumeImbalances: vis,
    displacements: displacements.slice(-24),
    killzones: killzones.slice(-8),
    activeSessionName,
    midnightOpen,
    midnightBias,
    sweepUpRecent: candles.length - 1 - lastSweepUpBar <= 8,
    sweepDownRecent: candles.length - 1 - lastSweepDownBar <= 8,
    atr10: Number.isFinite(atr10Series[atr10Series.length - 1]) ? atr10Series[atr10Series.length - 1] : 0,
    sweepAtr17: Number.isFinite(atr17Series[atr17Series.length - 1]) ? atr17Series[atr17Series.length - 1] : 0,
  };
}
