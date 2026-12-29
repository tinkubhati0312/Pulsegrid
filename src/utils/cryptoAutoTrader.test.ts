import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CryptoDeskResponse, GoldIntradayPoint, GoldOrderBook } from '../types/market.ts';
import {
  DEFAULT_CRYPTO_AUTO_RULES,
  buildCryptoBrokerTicket,
  computeCryptoDailyStats,
  createCryptoPositionFromPlan,
  evaluateCryptoAutoPilot,
  exportCryptoTradesCsv,
  isCryptoPosition,
  processCryptoPaperTick,
} from './cryptoAutoTrader.ts';

function makeCryptoBook(
  pairLabel: string,
  mid: number,
  buyPressurePct: number,
): GoldOrderBook {
  const bidQty = Math.max(0.5, (buyPressurePct / 100) * 20);
  const askQty = Math.max(0.5, ((100 - buyPressurePct) / 100) * 20);
  const bids = Array.from({ length: 10 }, (_, idx) => ({
    level: idx + 1,
    price: Number((mid - 1 - idx * 2).toFixed(2)),
    qty: Number((bidQty / 10).toFixed(4)),
    totalQty: Number((((idx + 1) * bidQty) / 10).toFixed(4)),
    orderCount: 12 - idx,
  }));
  const asks = Array.from({ length: 10 }, (_, idx) => ({
    level: idx + 1,
    price: Number((mid + 1 + idx * 2).toFixed(2)),
    qty: Number((askQty / 10).toFixed(4)),
    totalQty: Number((((idx + 1) * askQty) / 10).toFixed(4)),
    orderCount: 10 + idx,
  }));
  return {
    venue: 'okx',
    venueName: 'OKX',
    pairLabel,
    fetchedAt: 1_760_000_000_000,
    midPrice: mid,
    spread: 2,
    spreadPct: Number(((2 / mid) * 100).toFixed(4)),
    top5BidQty: Number((bidQty / 2).toFixed(4)),
    top5AskQty: Number((askQty / 2).toFixed(4)),
    totalBidQty: Number(bidQty.toFixed(4)),
    totalAskQty: Number(askQty.toFixed(4)),
    depthLevels: 10,
    buyPressurePct,
    imbalanceLabel: buyPressurePct >= 55 ? 'Buyers Edge' : 'Balanced',
    bids,
    asks,
  };
}

function makeTrendPoints(start: number, step: number, count = 25): GoldIntradayPoint[] {
  return Array.from({ length: count }, (_, idx) => ({
    time: 1_760_000_000 + idx * 300,
    price: Number((start + idx * step).toFixed(2)),
  }));
}

function makeBullishCryptoDesk(): CryptoDeskResponse {
  const btcPrice = 96_000;
  const ethPrice = 3_400;
  return {
    source: 'okx_crypto',
    fetchedAt: 1_760_000_000_000,
    btcSpot: {
      asset: 'BTC',
      mode: 'SPOT',
      instId: 'BTC-USDT',
      label: 'BTC/USDT Spot',
      price: btcPrice,
      bid: btcPrice - 1,
      ask: btcPrice + 1,
      spread: 2,
      spreadBps: 0.21,
      open24h: 93_800,
      high24h: 96_400,
      low24h: 93_200,
      change: 2_200,
      changePct: 2.35,
      volume24h: 12_500,
      volume24hUsd: 1_200_000_000,
      updatedAt: 1_760_000_000_000,
    },
    btcFutures: {
      asset: 'BTC',
      mode: 'FUT',
      instId: 'BTC-USDT-SWAP',
      label: 'BTC/USDT Perp Futures',
      price: btcPrice + 45,
      bid: btcPrice + 44,
      ask: btcPrice + 46,
      spread: 2,
      spreadBps: 0.21,
      open24h: 93_820,
      high24h: 96_460,
      low24h: 93_210,
      change: 2_225,
      changePct: 2.37,
      volume24h: 48_000,
      volume24hUsd: 4_600_000_000,
      fundingRatePct: 0.011,
      openInterestUsd: 3_250_000_000,
      basisUsd: 45,
      basisPct: 0.05,
      updatedAt: 1_760_000_000_000,
    },
    ethSpot: {
      asset: 'ETH',
      mode: 'SPOT',
      instId: 'ETH-USDT',
      label: 'ETH/USDT Spot',
      price: ethPrice,
      bid: ethPrice - 0.5,
      ask: ethPrice + 0.5,
      spread: 1,
      spreadBps: 0.29,
      open24h: 3_320,
      high24h: 3_430,
      low24h: 3_300,
      change: 80,
      changePct: 2.41,
      volume24h: 95_000,
      volume24hUsd: 320_000_000,
      updatedAt: 1_760_000_000_000,
    },
    ethFutures: {
      asset: 'ETH',
      mode: 'FUT',
      instId: 'ETH-USDT-SWAP',
      label: 'ETH/USDT Perp Futures',
      price: ethPrice + 2.5,
      bid: ethPrice + 2,
      ask: ethPrice + 3,
      spread: 1,
      spreadBps: 0.29,
      open24h: 3_322,
      high24h: 3_434,
      low24h: 3_301,
      change: 80.5,
      changePct: 2.42,
      volume24h: 220_000,
      volume24hUsd: 750_000_000,
      fundingRatePct: 0.012,
      openInterestUsd: 1_450_000_000,
      basisUsd: 2.5,
      basisPct: 0.07,
      updatedAt: 1_760_000_000_000,
    },
    orderBooks: {
      'BTC-SPOT': makeCryptoBook('BTC/USDT', btcPrice, 64),
      'BTC-FUT': makeCryptoBook('BTC-USDT-SWAP', btcPrice + 45, 66),
      'ETH-SPOT': makeCryptoBook('ETH/USDT', ethPrice, 63),
      'ETH-FUT': makeCryptoBook('ETH-USDT-SWAP', ethPrice + 2.5, 65),
    },
    candles: {
      'BTC-SPOT': makeTrendPoints(94_500, 62),
      'BTC-FUT': makeTrendPoints(94_520, 63),
      'ETH-SPOT': makeTrendPoints(3_340, 2.5),
      'ETH-FUT': makeTrendPoints(3_342, 2.5),
    },
    partial: false,
  };
}

describe('cryptoAutoTrader BTC & ETH Spot + Futures engine', () => {
  it('evaluates qualified BTC/ETH Spot (long-only) and Futures plans with leverage margin math', () => {
    const desk = makeBullishCryptoDesk();
    const evalRes = evaluateCryptoAutoPilot(desk, {
      ...DEFAULT_CRYPTO_AUTO_RULES,
      enabled: true,
      futuresLeverage: 5,
    });

    assert.equal(evalRes.plans.length, 4);
    assert.equal(evalRes.btcBias, 'bullish');
    assert.equal(evalRes.ethBias, 'bullish');

    const btcSpot = evalRes.plans.find((p) => p.symbol === 'BTC-SPOT');
    const btcFut = evalRes.plans.find((p) => p.symbol === 'BTC-FUT');
    assert.ok(btcSpot && btcFut);
    assert.equal(btcSpot.side, 'BUY');
    assert.equal(btcSpot.leverage, 1);
    assert.equal(btcFut.leverage, 5);
    assert.equal(btcSpot.qualified, true);
    assert.equal(btcFut.qualified, true);
    assert.ok(btcFut.marginRequired < btcFut.notionalUsd);
    assert.ok(buildCryptoBrokerTicket(btcFut).includes('Perpetual Futures'));
  });

  it('keeps Spot long-only when market turns bearish while Futures flips SELL', () => {
    const desk = makeBullishCryptoDesk();
    if (desk.btcSpot && desk.btcFutures) {
      desk.btcSpot.changePct = -3.1;
      desk.btcFutures.changePct = -3.2;
      desk.orderBooks['BTC-SPOT'] = makeCryptoBook('BTC/USDT', 91_000, 32);
      desk.orderBooks['BTC-FUT'] = makeCryptoBook('BTC-USDT-SWAP', 90_950, 30);
      desk.candles['BTC-SPOT'] = makeTrendPoints(94_500, -140);
      desk.candles['BTC-FUT'] = makeTrendPoints(94_520, -145);
    }

    const evalRes = evaluateCryptoAutoPilot(desk, DEFAULT_CRYPTO_AUTO_RULES);
    const btcSpot = evalRes.plans.find((p) => p.symbol === 'BTC-SPOT');
    const btcFut = evalRes.plans.find((p) => p.symbol === 'BTC-FUT');
    assert.ok(btcSpot && btcFut);
    assert.equal(btcSpot.side, 'BUY');
    assert.equal(btcSpot.qualified, false);
    assert.equal(btcFut.side, 'SELL');
    assert.equal(btcFut.qualified, true);
  });

  it('cuts 50% at TP1 and keeps remaining 50% stopLoss strictly at Cost (entryPrice)', () => {
    const pos = createCryptoPositionFromPlan(
      {
        id: 'plan-btc-fut',
        symbol: 'BTC-FUT',
        asset: 'BTC',
        mode: 'FUT',
        instId: 'BTC-USDT-SWAP',
        title: 'BTC Perp BUY',
        subtitle: 'OKX',
        side: 'BUY',
        contractLabel: 'BTC/USDT Perp (0.0500 BTC)',
        quantity: 0.05,
        leverage: 5,
        notionalUsd: 4_800,
        marginRequired: 960,
        riskAmount: 50,
        entryPrice: 96_000,
        stopLoss: 95_000,
        target1: 97_500,
        target2: 98_500,
        riskPerCoin: 1_000,
        rrT1: 1.5,
        rrT2: 2.5,
        confidence: 82,
        domBuyPressurePct: 65,
        qualified: true,
        checks: [],
        reason: 'Qualified',
      },
      'bullish',
      1_760_000_000_000,
    );

    assert.equal(isCryptoPosition(pos), true);

    // Hit T1 at $97,550 -> closes 0.025 BTC (+$37.50) and sets stopLoss strictly to entryPrice ($96,000)
    const t1Tick = processCryptoPaperTick(
      [pos],
      { 'BTC-FUT': 97_550 },
      null,
      DEFAULT_CRYPTO_AUTO_RULES,
      1_760_000_120_000,
    );

    assert.equal(t1Tick.closedTrades.length, 1);
    assert.equal(t1Tick.closedTrades[0].exitReason, 'T1_HIT');
    assert.equal(t1Tick.closedTrades[0].quantity, 0.025);
    assert.equal(t1Tick.closedTrades[0].pnl, 37.5);
    assert.ok(t1Tick.closedTrades[0].note.includes('SL at Cost'));

    assert.equal(t1Tick.openPositions.length, 1);
    const rem = t1Tick.openPositions[0];
    assert.equal(rem.t1Hit, true);
    assert.equal(rem.quantity, 0.025);
    assert.equal(rem.stopLoss, 96_000); // Strictly at Cost!
    assert.equal(rem.realizedPnL, 37.5);
    assert.equal(rem.marginRequired, 480);

    // Price reverses to entry cost $96,000 -> closes remaining 0.025 BTC at $0.00, keeping +$37.50 realized!
    const costStopTick = processCryptoPaperTick(
      t1Tick.openPositions,
      { 'BTC-FUT': 95_980 },
      null,
      DEFAULT_CRYPTO_AUTO_RULES,
      1_760_000_240_000,
    );

    assert.equal(costStopTick.openPositions.length, 0);
    assert.equal(costStopTick.closedTrades.length, 1);
    assert.equal(costStopTick.closedTrades[0].exitReason, 'SL_HIT');
    assert.equal(costStopTick.closedTrades[0].exitPrice, 96_000);
    assert.equal(costStopTick.closedTrades[0].pnl, 0);
    assert.equal(costStopTick.closedTrades[0].note, 'Cost SL hit after T1');

    const allClosed = [...t1Tick.closedTrades, ...costStopTick.closedTrades];
    const fixtureDay = new Date(1_760_000_120_000).toLocaleDateString('en-CA');
    const stats = computeCryptoDailyStats(costStopTick.openPositions, allClosed, fixtureDay);
    assert.equal(stats.realized, 37.5);
    assert.equal(stats.tradesTaken, 1);
    assert.ok(exportCryptoTradesCsv(allClosed).includes('BTC-FUT'));
  });

  it('splits 50% at T1 + 50% at T2 when price spikes directly past T2 on ETH Spot', () => {
    const pos = createCryptoPositionFromPlan(
      {
        id: 'plan-eth-spot',
        symbol: 'ETH-SPOT',
        asset: 'ETH',
        mode: 'SPOT',
        instId: 'ETH-USDT',
        title: 'ETH Spot BUY',
        subtitle: 'OKX',
        side: 'BUY',
        contractLabel: 'ETH/USDT Spot (0.8000 ETH)',
        quantity: 0.8,
        leverage: 1,
        notionalUsd: 2_720,
        marginRequired: 2_720,
        riskAmount: 32,
        entryPrice: 3_400,
        stopLoss: 3_360,
        target1: 3_460,
        target2: 3_500,
        riskPerCoin: 40,
        rrT1: 1.5,
        rrT2: 2.5,
        confidence: 78,
        domBuyPressurePct: 62,
        qualified: true,
        checks: [],
        reason: 'Qualified',
      },
      'bullish',
      1_760_000_000_000,
    );

    const spikeTick = processCryptoPaperTick(
      [pos],
      { 'ETH-SPOT': 3_515 },
      null,
      DEFAULT_CRYPTO_AUTO_RULES,
      1_760_000_300_000,
    );

    assert.equal(spikeTick.openPositions.length, 0);
    assert.equal(spikeTick.closedTrades.length, 2);
    assert.equal(spikeTick.closedTrades[0].exitReason, 'T1_HIT');
    assert.equal(spikeTick.closedTrades[0].quantity, 0.4);
    assert.equal(spikeTick.closedTrades[0].pnl, 24);
    assert.equal(spikeTick.closedTrades[1].exitReason, 'T2_HIT');
    assert.equal(spikeTick.closedTrades[1].quantity, 0.4);
    assert.equal(spikeTick.closedTrades[1].pnl, 40);
  });
});
