import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getHorizonForTimeframeLabel,
  getHorizonForTimeframeSec,
  getHorizonLabel,
  isEntryAllowedForTimeframeLabel,
  isEntryAllowedForTimeframeSec,
} from './tradeHorizon.ts';

test('classifies order flow timeframes into SCALP, INTRADAY, and SWING', () => {
  assert.equal(getHorizonForTimeframeSec(15), 'SCALP');
  assert.equal(getHorizonForTimeframeSec(30), 'SCALP');
  assert.equal(getHorizonForTimeframeSec(60), 'SCALP');
  assert.equal(getHorizonForTimeframeSec(180), 'SCALP');

  assert.equal(getHorizonForTimeframeSec(300), 'INTRADAY');
  assert.equal(getHorizonForTimeframeSec(900), 'INTRADAY');

  assert.equal(getHorizonForTimeframeSec(3600), 'SWING');
  assert.equal(getHorizonForTimeframeSec(14400), 'SWING');

  assert.equal(isEntryAllowedForTimeframeSec(15), false);
  assert.equal(isEntryAllowedForTimeframeSec(60), false);
  assert.equal(isEntryAllowedForTimeframeSec(180), false);
  assert.equal(isEntryAllowedForTimeframeSec(300), true);
  assert.equal(isEntryAllowedForTimeframeSec(900), true);
  assert.equal(isEntryAllowedForTimeframeSec(3600), true);
  assert.equal(isEntryAllowedForTimeframeSec(14400), true);
});

test('classifies string timeframe labels and returns readable horizon names', () => {
  assert.equal(getHorizonForTimeframeLabel('1m'), 'SCALP');
  assert.equal(getHorizonForTimeframeLabel('3m'), 'SCALP');
  assert.equal(getHorizonForTimeframeLabel('5m'), 'INTRADAY');
  assert.equal(getHorizonForTimeframeLabel('15m'), 'INTRADAY');
  assert.equal(getHorizonForTimeframeLabel('1H'), 'SWING');
  assert.equal(getHorizonForTimeframeLabel('4H'), 'SWING');
  assert.equal(getHorizonForTimeframeLabel('1D'), 'SWING');

  assert.equal(isEntryAllowedForTimeframeLabel('1m'), false);
  assert.equal(isEntryAllowedForTimeframeLabel('5m'), true);
  assert.equal(isEntryAllowedForTimeframeLabel('1H'), true);
  assert.equal(isEntryAllowedForTimeframeLabel('1D'), true);

  assert.equal(getHorizonLabel('INTRADAY'), 'Intraday');
  assert.equal(getHorizonLabel('SWING'), 'Swing');
  assert.equal(getHorizonLabel('SCALP'), 'Scalp (View Only)');
});
