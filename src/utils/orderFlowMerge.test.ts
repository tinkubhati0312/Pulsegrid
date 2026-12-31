import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeOrderFlowTrades, shouldFetchFullSnapshot } from './orderFlowMerge';
import type { OrderFlowTrade } from '../types/market';

function mkTrade(id: string, ts: number, price = 100): OrderFlowTrade {
  return { id, ts, price, size: 1, side: 'buy', notional: price };
}

describe('orderFlowMerge', () => {
  it('merges delta trades without duplicates and preserves chronological order', () => {
    const existing = [mkTrade('1', 1000), mkTrade('2', 2000)];
    const incoming = [mkTrade('2', 2000), mkTrade('3', 3000), mkTrade('0', 500)];
    const res = mergeOrderFlowTrades(existing, incoming);

    assert.equal(res.addedCount, 2);
    assert.deepEqual(
      res.trades.map((t) => t.id),
      ['0', '1', '2', '3'],
    );
    assert.equal(res.oldestTs, 500);
    assert.equal(res.newestTs, 3000);
  });

  it('caps total trades at maxTrades by keeping newest entries', () => {
    const many = Array.from({ length: 150 }, (_, i) => mkTrade(String(i + 1), (i + 1) * 100));
    const res = mergeOrderFlowTrades([], many, 100);
    assert.equal(res.trades.length, 100);
    assert.equal(res.trades[0].id, '51');
    assert.equal(res.trades[99].id, '150');
  });

  it('requests full snapshot on cold load, backfill completion, or large historical gap', () => {
    assert.equal(
      shouldFetchFullSnapshot({
        clientTradeCount: 0,
        serverBufferedCount: 5000,
        wasBackfilling: false,
        isBackfilling: false,
        lastNewestTs: 0,
      }),
      true,
    );

    assert.equal(
      shouldFetchFullSnapshot({
        clientTradeCount: 1500,
        serverBufferedCount: 10000,
        wasBackfilling: true,
        isBackfilling: false,
        lastNewestTs: 1000,
      }),
      true,
    );

    assert.equal(
      shouldFetchFullSnapshot({
        clientTradeCount: 1500,
        serverBufferedCount: 6000,
        wasBackfilling: false,
        isBackfilling: true,
        lastNewestTs: 1000,
      }),
      true,
    );

    // Normal incremental delta poll
    assert.equal(
      shouldFetchFullSnapshot({
        clientTradeCount: 9900,
        serverBufferedCount: 10000,
        wasBackfilling: false,
        isBackfilling: false,
        lastNewestTs: 1000,
      }),
      false,
    );
  });
});
