import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOISnapshot,
  calculateMaxPain,
  classifyOIBuildup,
  formatOI,
} from './oiAnalytics';

test('classifyOIBuildup maps all 4 institutional F&O buildup states cleanly', () => {
  assert.equal(classifyOIBuildup(1.5, 5.2), 'Long Buildup');
  assert.equal(classifyOIBuildup(-2.1, 4.0), 'Short Buildup');
  assert.equal(classifyOIBuildup(1.2, -3.5), 'Short Covering');
  assert.equal(classifyOIBuildup(-1.8, -6.1), 'Long Unwinding');
  assert.equal(classifyOIBuildup(0.8, 0.05), 'Neutral');
});

test('formatOI formats Indian K / L / Cr contract counts with optional sign', () => {
  assert.equal(formatOI(850), '850');
  assert.equal(formatOI(12500), '12.5K');
  assert.equal(formatOI(245000, true), '+2.45L');
  assert.equal(formatOI(-13500000, true), '-1.35Cr');
});

test('calculateMaxPain picks the strike minimizing total buyer payout', () => {
  const strikes = [
    {
      strike: 24900, callOI: 100, callPrevOI: 90, callChgOI: 10, callLTP: 300, callChgPct: 0, callVolume: 0,
      putOI: 1000, putPrevOI: 900, putChgOI: 100, putLTP: 20, putChgPct: 0, putVolume: 0,
    },
    {
      strike: 25000, callOI: 500, callPrevOI: 400, callChgOI: 100, callLTP: 150, callChgPct: 0, callVolume: 0,
      putOI: 500, putPrevOI: 400, putChgOI: 100, putLTP: 140, putChgPct: 0, putVolume: 0,
    },
    {
      strike: 25100, callOI: 1200, callPrevOI: 1000, callChgOI: 200, callLTP: 30, callChgPct: 0, callVolume: 0,
      putOI: 100, putPrevOI: 100, putChgOI: 0, putLTP: 290, putChgPct: 0, putVolume: 0,
    },
  ];
  assert.equal(calculateMaxPain(strikes), 25000);
});

test('buildOISnapshot parses Groww paise strikes, walls, PCR, and combined futures OI', () => {
  const snapshot = buildOISnapshot('NIFTY', {
    livePrice: { value: 25020, dayChange: -180, dayChangePerc: -0.71 },
    optionChain: {
      expiryDetailsDto: {
        expiryDates: ['2026-12-29', '2027-01-05'],
        currentExpiry: '2026-12-29',
        expiryLotSize: 65,
      },
      optionChains: [
        {
          strikePrice: 2490000,
          callOption: { openInterest: 100, prevOpenInterest: 80, ltp: 180, dayChangePerc: -10, volume: 1000 },
          putOption: { openInterest: 900, prevOpenInterest: 700, ltp: 45, dayChangePerc: 25, volume: 5000 },
        },
        {
          strikePrice: 2500000,
          callOption: { openInterest: 600, prevOpenInterest: 400, ltp: 95, dayChangePerc: -15, volume: 3000 },
          putOption: { openInterest: 500, prevOpenInterest: 450, ltp: 80, dayChangePerc: 18, volume: 2800 },
        },
        {
          strikePrice: 2510000,
          callOption: { openInterest: 1100, prevOpenInterest: 650, ltp: 30, dayChangePerc: -30, volume: 4200 },
          putOption: { openInterest: 200, prevOpenInterest: 260, ltp: 165, dayChangePerc: 22, volume: 1200 },
        },
      ],
    },
    futures: [
      {
        contract: 'NIFTY26DECFUT',
        expiry: "29 Dec '26",
        livePrice: { ltp: 25030, dayChange: -170, dayChangePerc: -0.68, openInterest: 90000, prevOpenInterest: 95000, volume: 100000 },
      },
      {
        contract: 'NIFTY27JANFUT',
        expiry: "25 Jan '27",
        livePrice: { ltp: 25190, dayChange: -160, dayChangePerc: -0.63, openInterest: 150000, prevOpenInterest: 125000, volume: 120000 },
      },
    ],
  }, 123456, 10);

  assert.equal(snapshot.symbol, 'NIFTY');
  assert.equal(snapshot.atmStrike, 25000);
  assert.equal(snapshot.totalCallOI, 1800);
  assert.equal(snapshot.totalPutOI, 1600);
  assert.equal(snapshot.totalCallChgOI, 670);
  assert.equal(snapshot.totalPutChgOI, 190);
  assert.equal(snapshot.netChgOI, -480); // Bearish call-writing dominance
  assert.equal(snapshot.pcr, 0.89);
  assert.equal(snapshot.chgPcr, 0.28);
  assert.equal(snapshot.callWall.strike, 25100);
  assert.equal(snapshot.putWall.strike, 24900);
  assert.equal(snapshot.topCallAdder.strike, 25100);
  assert.equal(snapshot.topPutAdder.strike, 24900);
  // Combined futures OI: 240,000 vs 220,000 (+9.09%) while price is -0.71% -> Short Buildup!
  assert.equal(snapshot.futuresTotalOI, 240000);
  assert.equal(snapshot.futuresPrevOI, 220000);
  assert.equal(snapshot.futuresChgOI, 20000);
  assert.equal(snapshot.futuresBuildup, 'Short Buildup');
  assert.equal(snapshot.contracts.length, 2);
});
