import {
  Bell,
  BellOff,
  Edit3,
  Pause,
  Play,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { AlertEvent, AlertRule, StockQuote } from '../types/market';
import {
  formatPrice,
  formatTimeShort,
  getConditionLabel,
} from '../utils/indicators';

interface AlertsPanelProps {
  rules: AlertRule[];
  history: AlertEvent[];
  stockMap: Map<string, StockQuote>;
  soundEnabled: boolean;
  onToggleSound: () => void;
  desktopPermission: NotificationPermission | 'unsupported';
  onRequestDesktopPermission: () => void;
  onCreateAlert: () => void;
  onEditRule: (rule: AlertRule) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  onTestRule: (rule: AlertRule) => void;
  onClearHistory: () => void;
  onViewChart: (symbol: string) => void;
}

export function AlertsPanel({
  rules,
  history,
  stockMap,
  soundEnabled,
  onToggleSound,
  desktopPermission,
  onRequestDesktopPermission,
  onCreateAlert,
  onEditRule,
  onToggleRule,
  onDeleteRule,
  onTestRule,
  onClearHistory,
  onViewChart,
}: AlertsPanelProps) {
  return (
    <div className="space-y-6">
      {/* Header & Notification Preferences */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Alerts & Notifications
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage price, volume spike, RSI, and R-Factor triggers with live sound and desktop notifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundEnabled}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              soundEnabled
                ? 'border-blue-500/50 bg-blue-500/10 text-blue-700 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Sound {soundEnabled ? 'On' : 'Off'}
          </button>

          {desktopPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={onRequestDesktopPermission}
              disabled={desktopPermission === 'granted'}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                desktopPermission === 'granted'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 cursor-default'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500/50'
              }`}
            >
              {desktopPermission === 'granted' ? (
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {desktopPermission === 'granted'
                ? 'Desktop Alerts Enabled'
                : desktopPermission === 'denied'
                  ? 'Desktop Alerts Blocked'
                  : 'Enable Desktop Alerts'}
            </button>
          )}

          <button
            type="button"
            onClick={onCreateAlert}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Alert
          </button>
        </div>
      </div>

      {/* Active Rules Table */}
      <section className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Active Alert Rules ({rules.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            {rules.filter((r) => r.enabled).length} monitoring
          </span>
        </div>

        {rules.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No alert rules configured yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Create your first price, volume spike, RSI, or R-Factor alert to receive instant notifications.
            </p>
            <button
              type="button"
              onClick={onCreateAlert}
              className="mt-4 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            >
              Create First Alert
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0A101B] text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5">Symbol</th>
                  <th className="px-4 py-2.5">Condition</th>
                  <th className="px-4 py-2.5 text-right">Target</th>
                  <th className="px-4 py-2.5 text-right">Current LTP</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {rules.map((rule) => {
                  const quote = stockMap.get(rule.symbol);
                  const targetDisplay = rule.condition.startsWith('price_')
                    ? formatPrice(rule.threshold, rule.market)
                    : rule.condition.startsWith('change_pct_')
                      ? `${rule.threshold >= 0 ? '+' : ''}${rule.threshold.toFixed(2)}%`
                      : rule.condition === 'rel_vol_above'
                        ? `${rule.threshold.toFixed(2)}x`
                        : rule.threshold.toFixed(1);

                  return (
                    <tr
                      key={rule.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onViewChart(rule.symbol)}
                          className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          {rule.symbol}
                        </button>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {rule.market}
                          {rule.note ? ` · ${rule.note}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {getConditionLabel(rule.condition)}
                        {rule.oneShot && (
                          <span className="ml-2 text-[11px] text-slate-400">
                            (one-shot)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-medium text-amber-600 dark:text-amber-400">
                        {targetDisplay}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {quote ? formatPrice(quote.price, quote.market) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            rule.enabled
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {rule.enabled ? 'Active' : 'Paused'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onTestRule(rule)}
                            aria-label={`Test alert for ${rule.symbol}`}
                            title="Send test notification"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors"
                          >
                            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                            Test
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleRule(rule.id)}
                            aria-label={
                              rule.enabled
                                ? `Pause alert for ${rule.symbol}`
                                : `Resume alert for ${rule.symbol}`
                            }
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            {rule.enabled ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditRule(rule)}
                            aria-label={`Edit alert for ${rule.symbol}`}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRule(rule.id)}
                            aria-label={`Delete alert for ${rule.symbol}`}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Triggered History Log */}
      <section className="bg-white dark:bg-[#0F1725] border border-slate-200/90 dark:border-slate-800/90 rounded-lg overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Triggered Notification Log ({history.length})
          </h3>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
            >
              Clear Log
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No notifications triggered yet. Use <strong className="text-slate-700 dark:text-slate-300">Test</strong> on any active alert rule or wait for live ticks to cross your threshold.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {history.map((event) => (
              <li
                key={event.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    <span>{event.message}</span>
                    {event.isTest && (
                      <span className="ml-2 text-[11px] font-normal text-amber-600 dark:text-amber-400">
                        · test trigger
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    {formatTimeShort(event.timestamp)} · {event.market} · LTP at trigger{' '}
                    {formatPrice(event.priceAtTrigger, event.market)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onViewChart(event.symbol)}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium whitespace-nowrap"
                >
                  Open Chart
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
