import type { LockedEntryStore, LockedFootprintEntry } from './lockedFootprintEntry';
import type { OrderFlowInstrumentKey } from '../types/market';

export type CommandGroup = 'Desks' | 'Order Flow' | 'Charts' | 'Actions';

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  group: CommandGroup;
  keywords: string[];
  action:
    | { type: 'nav'; nav: string }
    | { type: 'orderflow'; inst: OrderFlowInstrumentKey }
    | { type: 'chart'; tvSymbol: string }
    | { type: 'action'; key: 'new_alert' | 'toggle_theme' | 'toggle_phone' | 'refresh' };
}

export function buildBaseCommands(): CommandItem[] {
  return [
    // Desks
    { id: 'nav-screener', label: 'Screener', hint: 'Markets', group: 'Desks', keywords: ['stocks', 'equities', 'scanner', 'home'], action: { type: 'nav', nav: 'screener' } },
    { id: 'nav-sectors', label: 'Sectors Heatmap', hint: 'Markets', group: 'Desks', keywords: ['sector', 'rotation', 'heatmap'], action: { type: 'nav', nav: 'sectors' } },
    { id: 'nav-gold', label: 'Gold Desk', hint: 'XAU/USD & GC=F', group: 'Desks', keywords: ['xau', 'xauusd', 'gold', 'comex'], action: { type: 'nav', nav: 'gold' } },
    { id: 'nav-crypto', label: 'Crypto Desk', hint: 'BTC & ETH', group: 'Desks', keywords: ['btc', 'eth', 'bitcoin', 'ethereum', 'perp'], action: { type: 'nav', nav: 'crypto' } },
    { id: 'nav-smc', label: 'SMC Analysis', hint: 'Smart Money', group: 'Desks', keywords: ['smart money', 'breaker', 'bpr', 'ifvg', 'ob', 'bos', 'choch'], action: { type: 'nav', nav: 'smc' } },
    { id: 'nav-orderflow', label: 'Order Flow & Footprint', hint: 'Live 8-bar', group: 'Desks', keywords: ['footprint', 'bubble', 'delta', 'cvd', 'vcp', 'dom'], action: { type: 'nav', nav: 'orderflow' } },
    { id: 'nav-charts', label: 'TradingView Charts', hint: 'Multi-TF', group: 'Desks', keywords: ['chart', 'tv', 'candles'], action: { type: 'nav', nav: 'charts' } },
    { id: 'nav-autopilot', label: 'Auto-Pilot', hint: 'Execution', group: 'Desks', keywords: ['auto', 'bot', 'paper', 'mt5', 'trade'], action: { type: 'nav', nav: 'autopilot' } },
    { id: 'nav-pnl', label: 'P&L & Account', hint: 'Execution', group: 'Desks', keywords: ['profit', 'loss', 'equity', 'history', 'journal'], action: { type: 'nav', nav: 'pnl' } },
    { id: 'nav-alerts', label: 'Price Alerts', hint: 'Execution', group: 'Desks', keywords: ['alert', 'notification'], action: { type: 'nav', nav: 'alerts' } },
    { id: 'nav-watchlist', label: 'Watchlist', hint: 'Saved symbols', group: 'Desks', keywords: ['watch', 'star', 'saved'], action: { type: 'nav', nav: 'watchlist' } },

    // Direct Order Flow Instruments
    { id: 'of-btc-fut', label: 'Footprint · BTC Perp', hint: 'OKX SWAP', group: 'Order Flow', keywords: ['btc', 'bitcoin', 'perp', 'footprint', 'bubble'], action: { type: 'orderflow', inst: 'BTC-FUT' } },
    { id: 'of-xau', label: 'Footprint · XAU/USD Spot', hint: 'Swissquote FX', group: 'Order Flow', keywords: ['xau', 'xauusd', 'gold', 'spot', 'footprint'], action: { type: 'orderflow', inst: 'XAUUSD' } },
    { id: 'of-eth-fut', label: 'Footprint · ETH Perp', hint: 'OKX SWAP', group: 'Order Flow', keywords: ['eth', 'ethereum', 'perp', 'footprint'], action: { type: 'orderflow', inst: 'ETH-FUT' } },
    { id: 'of-btc-spot', label: 'Footprint · BTC Spot', hint: 'OKX Spot', group: 'Order Flow', keywords: ['btc', 'spot', 'footprint'], action: { type: 'orderflow', inst: 'BTC-SPOT' } },
    { id: 'of-eth-spot', label: 'Footprint · ETH Spot', hint: 'OKX Spot', group: 'Order Flow', keywords: ['eth', 'spot', 'footprint'], action: { type: 'orderflow', inst: 'ETH-SPOT' } },

    // Quick Chart Opens
    { id: 'ch-xau', label: 'Chart · XAU/USD Spot', hint: 'OANDA:XAUUSD', group: 'Charts', keywords: ['gold', 'xau', 'chart'], action: { type: 'chart', tvSymbol: 'OANDA:XAUUSD' } },
    { id: 'ch-btc', label: 'Chart · BTC Perpetual', hint: 'OKX:BTCUSDT.P', group: 'Charts', keywords: ['btc', 'bitcoin', 'chart'], action: { type: 'chart', tvSymbol: 'OKX:BTCUSDT.P' } },
    { id: 'ch-eth', label: 'Chart · ETH Perpetual', hint: 'OKX:ETHUSDT.P', group: 'Charts', keywords: ['eth', 'ethereum', 'chart'], action: { type: 'chart', tvSymbol: 'OKX:ETHUSDT.P' } },

    // Actions
    { id: 'act-alert', label: 'Create New Alert', hint: 'Modal', group: 'Actions', keywords: ['new alert', 'price alert', 'add'], action: { type: 'action', key: 'new_alert' } },
    { id: 'act-theme', label: 'Toggle Light / Dark Theme', hint: 'Appearance', group: 'Actions', keywords: ['theme', 'dark', 'light', 'mode'], action: { type: 'action', key: 'toggle_theme' } },
    { id: 'act-phone', label: 'Toggle Phone View', hint: 'Mobile preview', group: 'Actions', keywords: ['phone', 'mobile', 'chrome', 'view'], action: { type: 'action', key: 'toggle_phone' } },
    { id: 'act-refresh', label: 'Refresh Live Feeds', hint: 'Force sync', group: 'Actions', keywords: ['refresh', 'reload', 'sync'], action: { type: 'action', key: 'refresh' } },
  ];
}

export function filterCommands(items: readonly CommandItem[], query: string): CommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: CommandItem; score: number }> = [];

  for (const item of items) {
    const labelLower = item.label.toLowerCase();
    const hintLower = (item.hint ?? '').toLowerCase();
    const groupLower = item.group.toLowerCase();
    const hay = `${labelLower} ${hintLower} ${groupLower} ${item.keywords.join(' ')}`;

    let allMatch = true;
    let score = 0;

    for (const tok of tokens) {
      if (labelLower.startsWith(tok)) score += 10;
      else if (labelLower.includes(tok)) score += 6;
      else if (hintLower.includes(tok)) score += 4;
      else if (item.keywords.some((k) => k.toLowerCase().includes(tok))) score += 3;
      else if (hay.includes(tok)) score += 1;
      else {
        allMatch = false;
        break;
      }
    }

    if (allMatch) scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
  return scored.map((s) => s.item);
}

export function formatInstrumentLabel(key: OrderFlowInstrumentKey): string {
  switch (key) {
    case 'BTC-FUT':
      return 'BTC Perp';
    case 'ETH-FUT':
      return 'ETH Perp';
    case 'XAUUSD':
      return 'XAU/USD Spot';
    case 'BTC-SPOT':
      return 'BTC Spot';
    case 'ETH-SPOT':
      return 'ETH Spot';
    default:
      return key;
  }
}

export function getActiveLockedEntries(store: LockedEntryStore): LockedFootprintEntry[] {
  return Object.values(store.active ?? {})
    .filter((entry): entry is LockedFootprintEntry => Boolean(entry && entry.key && entry.entry > 0))
    .sort((a, b) => b.lockedAt - a.lockedAt);
}
