import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBaseCommands,
  filterCommands,
  formatInstrumentLabel,
  getActiveLockedEntries,
} from './commandIndex';
import type { LockedEntryStore } from './lockedFootprintEntry';

describe('commandIndex', () => {
  it('returns all base commands when query is empty', () => {
    const all = buildBaseCommands();
    assert.ok(all.length >= 15);
    assert.equal(filterCommands(all, '').length, all.length);
  });

  it('matches multi-token fuzzy queries and ranks direct label matches first', () => {
    const all = buildBaseCommands();
    const xauFootprint = filterCommands(all, 'xau footprint');
    assert.ok(xauFootprint.length >= 1);
    assert.equal(xauFootprint[0].id, 'of-xau');

    const theme = filterCommands(all, 'dark');
    assert.ok(theme.some((c) => c.id === 'act-theme'));

    const none = filterCommands(all, 'zzzz_no_match_999');
    assert.equal(none.length, 0);
  });

  it('formats instrument labels cleanly and lists locked entries newest-first', () => {
    assert.equal(formatInstrumentLabel('XAUUSD'), 'XAU/USD Spot');
    assert.equal(formatInstrumentLabel('BTC-FUT'), 'BTC Perp');

    const store: LockedEntryStore = {
      active: {
        'BTC-FUT__60': {
          key: 'BTC-FUT__60',
          instrumentKey: 'BTC-FUT',
          timeframeSec: 60,
          timeframeLabel: '1m',
          direction: 'BUY',
          stage: 'BREAKOUT_TRIGGERED',
          entry: 51000,
          stopLoss: 50900,
          exitTp1: 51160,
          exitTp2: 51260,
          pivotPrice: 50990,
          riskPerUnit: 100,
          rrTp1: 1.6,
          rrTp2: 2.6,
          score: 84,
          sourceKind: 'footprint',
          headline: '',
          explanation: '',
          triggerCondition: '',
          invalidationLabel: '',
          contractions: [],
          checks: [],
          lockedAt: 1000,
          status: 'ACTIVE',
          tp1HitAt: null,
          lastSeenPrice: 51020,
          maxFavorablePrice: 51020,
          maxAdversePrice: 51000,
          updatedAt: 1000,
        },
        'XAUUSD__15': {
          key: 'XAUUSD__15',
          instrumentKey: 'XAUUSD',
          timeframeSec: 15,
          timeframeLabel: '15s',
          direction: 'SELL',
          stage: 'BREAKDOWN_TRIGGERED',
          entry: 3560,
          stopLoss: 3564,
          exitTp1: 3553,
          exitTp2: 3549,
          pivotPrice: 3561,
          riskPerUnit: 4,
          rrTp1: 1.7,
          rrTp2: 2.7,
          score: 82,
          sourceKind: 'footprint',
          headline: '',
          explanation: '',
          triggerCondition: '',
          invalidationLabel: '',
          contractions: [],
          checks: [],
          lockedAt: 2000,
          status: 'PULLBACK',
          tp1HitAt: null,
          lastSeenPrice: 3561,
          maxFavorablePrice: 3560,
          maxAdversePrice: 3561,
          updatedAt: 2000,
        },
      },
      lastClosed: {},
    };

    const list = getActiveLockedEntries(store);
    assert.equal(list.length, 2);
    assert.equal(list[0].key, 'XAUUSD__15');
    assert.equal(list[1].key, 'BTC-FUT__60');
  });
});
