import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MT5_SETTINGS,
  Mt5QueueStore,
  buildMt5ExpertAdvisorMq5,
  resolveMt5BrokerSymbol,
  sanitizeOriginForMql5,
  validateMt5OrderInput,
} from './mt5Bridge.ts';

test('resolveMt5BrokerSymbol maps canonical symbols and preserves valid broker suffixes', () => {
  const map = { XAUUSD: 'XAUUSDm', MGC: 'GOLD.raw' };
  assert.equal(resolveMt5BrokerSymbol('xauusd', map), 'XAUUSDm');
  assert.equal(resolveMt5BrokerSymbol('MGC', map), 'GOLD.raw');
  assert.equal(resolveMt5BrokerSymbol('EURUSD', map), 'EURUSD');
});

test('validateMt5OrderInput enforces lot cap, symbol regex, spread guard, and SL/TP geometry', () => {
  const settings = { ...DEFAULT_MT5_SETTINGS, maxLots: 0.25, maxSpreadUsd: 1.2, maxOrdersPerDay: 2 };

  // Valid BUY
  const okBuy = validateMt5OrderInput(
    {
      action: 'BUY',
      symbol: 'XAUUSD',
      lots: 0.1,
      entryPrice: 3000,
      stopLoss: 2992,
      target: 3016,
      spreadUsd: 0.35,
    },
    settings,
    { ordersToday: 0 },
  );
  assert.equal(okBuy.ok, true);
  assert.equal(okBuy.normalized?.brokerSymbol, 'XAUUSD');

  // Bad symbol
  const badSym = validateMt5OrderInput(
    { action: 'BUY', symbol: 'XAU;DROP', lots: 0.01 },
    settings,
    { ordersToday: 0 },
  );
  assert.equal(badSym.ok, false);

  // Exceeds max lots
  const tooBig = validateMt5OrderInput(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.5 },
    settings,
    { ordersToday: 0 },
  );
  assert.equal(tooBig.ok, false);

  // Exceeds spread guard
  const wideSpread = validateMt5OrderInput(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.05, spreadUsd: 1.8 },
    settings,
    { ordersToday: 0 },
  );
  assert.equal(wideSpread.ok, false);

  // Bad BUY SL/TP geometry
  const badBuySl = validateMt5OrderInput(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.05, entryPrice: 3000, stopLoss: 3005, target: 3010 },
    settings,
    { ordersToday: 0 },
  );
  assert.equal(badBuySl.ok, false);

  // Bad SELL SL/TP geometry
  const badSellTp = validateMt5OrderInput(
    { action: 'SELL', symbol: 'XAUUSD', lots: 0.05, entryPrice: 3000, stopLoss: 3008, target: 3002 },
    settings,
    { ordersToday: 0 },
  );
  assert.equal(badSellTp.ok, false);

  // Daily order cap hit
  const capHit = validateMt5OrderInput(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.05 },
    settings,
    { ordersToday: 2 },
  );
  assert.equal(capHit.ok, false);

  // Kill switch blocks entries but permits emergency CLOSE_ALL
  const killed = { ...settings, killSwitchActive: true };
  assert.equal(
    validateMt5OrderInput({ action: 'BUY', symbol: 'XAUUSD', lots: 0.01 }, killed, { ordersToday: 0 }).ok,
    false,
  );
  assert.equal(
    validateMt5OrderInput(
      { action: 'CLOSE_ALL', symbol: 'ALL', source: 'kill_switch' },
      killed,
      { ordersToday: 2 },
    ).ok,
    true,
  );
});

test('Mt5QueueStore supports dry-run mode, idempotency, EA poll/ACK lifecycle, cancel, and kill switch', () => {
  const store = new Mt5QueueStore();
  const baseMs = Date.UTC(2026, 11, 29, 12, 0, 0);

  // Default mode is dry_run
  const dry = store.enqueue(
    {
      action: 'BUY',
      symbol: 'XAUUSD',
      lots: 0.02,
      entryPrice: 3010,
      stopLoss: 3000,
      target: 3030,
      idempotencyKey: 'dry-1',
    },
    'user-1',
    baseMs,
  );
  assert.equal(dry.order?.status, 'DRY_RUN');
  assert.equal(dry.duplicate, false);

  // Duplicate idempotency key returns original command without duplicating
  const dup = store.enqueue(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.02, idempotencyKey: 'dry-1' },
    'user-1',
    baseMs + 1000,
  );
  assert.equal(dup.duplicate, true);
  assert.equal(dup.order?.id, dry.order?.id);

  // Switch to EA bridge & verify poll -> ACK lifecycle
  store.updateSettings({
    executionMode: 'ea_bridge',
    symbolMap: { XAUUSD: 'XAUUSDm' },
    maxLots: 0.5,
  });

  const live1 = store.enqueue(
    {
      action: 'SELL',
      symbol: 'XAUUSD',
      lots: 0.05,
      entryPrice: 3012,
      stopLoss: 3020,
      target: 2996,
      idempotencyKey: 'ea-1',
    },
    'user-1',
    baseMs + 2000,
  );
  assert.equal(live1.order?.status, 'QUEUED');
  assert.equal(live1.order?.brokerSymbol, 'XAUUSDm');

  const live2 = store.enqueue(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.01, idempotencyKey: 'ea-2' },
    'user-1',
    baseMs + 3000,
  );
  assert.equal(live2.order?.status, 'QUEUED');

  // Cancel second queued order before EA polls
  const cancelled = store.cancelOrder(live2.order!.id, 'User changed mind', baseMs + 3500);
  assert.equal(cancelled?.status, 'CANCELLED');

  // EA heartbeat + claim
  store.recordHeartbeat(
    {
      account: {
        broker: 'TestBroker',
        server: 'Test-Demo',
        currency: 'USD',
        balance: 10000,
        equity: 10025.5,
        margin: 150,
        freeMargin: 9875.5,
        leverage: 500,
        tradeAllowed: true,
        terminalConnected: true,
      },
      positions: [
        {
          ticket: 991122,
          symbol: 'XAUUSDm',
          side: 'SELL',
          lots: 0.05,
          openPrice: 3012.2,
          currentPrice: 3011.1,
          stopLoss: 3020,
          takeProfit: 2996,
          profit: 5.5,
          magic: 20261229,
        },
      ],
    },
    baseMs + 4000,
  );

  const claimed = store.claimPendingOrders(baseMs + 4000);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].id, live1.order!.id);
  assert.equal(claimed[0].status, 'SENT');

  const acked = store.acknowledgeOrder(
    { id: live1.order!.id, status: 'FILLED', fillPrice: 3011.9, brokerTicket: 991122, retcode: 10009 },
    baseMs + 4500,
  );
  assert.equal(acked?.status, 'FILLED');
  assert.equal(acked?.brokerTicket, 991122);

  // Trigger kill switch with closeAllPositions
  const live3 = store.enqueue(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.01, idempotencyKey: 'ea-3' },
    'user-1',
    baseMs + 5000,
  );
  assert.equal(live3.order?.status, 'QUEUED');

  const ks = store.triggerKillSwitch(true, true, 'user-1', baseMs + 6000);
  assert.equal(ks.settings.killSwitchActive, true);
  assert.equal(ks.cancelledCount, 1);
  assert.equal(ks.closeAllOrder?.action, 'CLOSE_ALL');

  const status = store.getStatus(
    { eaSecretConfigured: true, metaApiConfigured: false },
    baseMs + 7000,
  );
  assert.equal(status.connected, true);
  assert.equal(status.account?.equity, 10025.5);
  assert.equal(status.positions.length, 1);
  assert.equal(status.settings.autoPunch, false);
});

test('sanitizeOriginForMql5 and buildMt5ExpertAdvisorMq5 prevent MQL5 string injection', () => {
  assert.equal(
    sanitizeOriginForMql5('https://example.run.app/foo?x=1'),
    'https://example.run.app',
  );
  assert.equal(
    sanitizeOriginForMql5('https://evil.com";Alert("x");//'),
    'https://your-app-url.example.com',
  );
  assert.equal(
    sanitizeOriginForMql5('javascript:alert(1)'),
    'https://your-app-url.example.com',
  );

  const mq5 = buildMt5ExpertAdvisorMq5('https://ais-dev.example.run.app/path', 123456, 25);
  assert.ok(mq5.includes('#include <Trade\\Trade.mqh>'));
  assert.ok(mq5.includes('input string InpServerUrl     = "https://ais-dev.example.run.app";'));
  assert.ok(mq5.includes('/api/mt5/bridge/poll'));
  assert.ok(mq5.includes('/api/mt5/bridge/ack'));
  assert.ok(mq5.includes('input int    InpMagicNumber   = 123456;'));
});

test('Mt5QueueStore expires stale SENT orders and clears only DRY_RUN/CANCELLED entries', () => {
  const store = new Mt5QueueStore();
  const t0 = Date.UTC(2026, 11, 29, 14, 0, 0);

  // Dry-run entry
  store.enqueue({ action: 'BUY', symbol: 'XAUUSD', lots: 0.01, idempotencyKey: 'd1' }, 'u', t0);

  // Switch to EA bridge & claim an order that never ACKs
  store.updateSettings({ executionMode: 'ea_bridge' });
  const live = store.enqueue(
    { action: 'BUY', symbol: 'XAUUSD', lots: 0.02, idempotencyKey: 'l1' },
    'u',
    t0 + 1000,
  );
  const cancelled = store.enqueue(
    { action: 'SELL', symbol: 'XAUUSD', lots: 0.01, idempotencyKey: 'c1' },
    'u',
    t0 + 1500,
  );
  store.cancelOrder(cancelled.order!.id, 'manual cancel', t0 + 1600);

  const claimed = store.claimPendingOrders(t0 + 2000);
  assert.equal(claimed.length, 1);

  // After 61 seconds without ACK, status expires to REJECTED
  const statusAfter = store.getStatus(
    { eaSecretConfigured: true, metaApiConfigured: false },
    t0 + 63_000,
  );
  const expired = statusAfter.orders.find((o) => o.id === live.order!.id);
  assert.equal(expired?.status, 'REJECTED');
  assert.match(expired?.error ?? '', /timed out/i);

  // Clearing non-audit entries removes DRY_RUN + CANCELLED but keeps REJECTED audit row
  const removed = store.clearNonAuditOrders();
  assert.equal(removed, 2);
  const finalStatus = store.getStatus(
    { eaSecretConfigured: true, metaApiConfigured: false },
    t0 + 64_000,
  );
  assert.equal(finalStatus.orders.length, 1);
  assert.equal(finalStatus.orders[0].id, live.order!.id);
});

