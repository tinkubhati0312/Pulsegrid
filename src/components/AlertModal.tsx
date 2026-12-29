import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AlertCondition, AlertRule, MarketCode, StockQuote } from '../types/market';
import {
  formatPrice,
  getConditionLabel,
  getMetricForCondition,
} from '../utils/indicators';

interface AlertModalProps {
  isOpen: boolean;
  onClose: () => void;
  stocks: StockQuote[];
  market: MarketCode;
  initialSymbol: string;
  initialPrice?: number;
  editingRule: AlertRule | null;
  onSave: (rule: Omit<AlertRule, 'id' | 'createdAt' | 'lastTriggeredAt'>, editId?: string) => void;
}

const CONDITIONS: { value: AlertCondition; label: string; step: string }[] = [
  { value: 'price_above', label: 'Price crosses above', step: '0.05' },
  { value: 'price_below', label: 'Price crosses below', step: '0.05' },
  { value: 'change_pct_above', label: 'Change % reaches above', step: '0.1' },
  { value: 'change_pct_below', label: 'Change % drops below', step: '0.1' },
  { value: 'rel_vol_above', label: 'Relative volume above (x)', step: '0.1' },
  { value: 'rsi_above', label: 'RSI (14) crosses above', step: '1' },
  { value: 'rsi_below', label: 'RSI (14) crosses below', step: '1' },
  { value: 'r_factor_above', label: 'R-Factor crosses above', step: '0.1' },
];

export function AlertModal({
  isOpen,
  onClose,
  stocks,
  market,
  initialSymbol,
  initialPrice,
  editingRule,
  onSave,
}: AlertModalProps) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [condition, setCondition] = useState<AlertCondition>('price_above');
  const [threshold, setThreshold] = useState('');
  const [note, setNote] = useState('');
  const [oneShot, setOneShot] = useState(false);
  const [cooldownSec, setCooldownSec] = useState('60');
  const [error, setError] = useState('');

  const stocksRef = useRef(stocks);
  stocksRef.current = stocks;

  useEffect(() => {
    if (!isOpen) return;
    if (editingRule) {
      setSymbol(editingRule.symbol);
      setCondition(editingRule.condition);
      setThreshold(String(editingRule.threshold));
      setNote(editingRule.note);
      setOneShot(editingRule.oneShot);
      setCooldownSec(String(editingRule.cooldownSec));
      setError('');
      return;
    }
    const list = stocksRef.current;
    const targetSymbol =
      list.find((s) => s.symbol === initialSymbol)?.symbol ??
      list[0]?.symbol ??
      '';
    const quote = list.find((s) => s.symbol === targetSymbol);
    setSymbol(targetSymbol);
    setCondition('price_above');
    setThreshold(
      initialPrice !== undefined
        ? String(initialPrice)
        : quote
          ? (quote.price * 1.005).toFixed(2)
          : '',
    );
    setNote('');
    setOneShot(false);
    setCooldownSec('60');
    setError('');
  }, [isOpen, initialSymbol, initialPrice, editingRule]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedStock = stocks.find((s) => s.symbol === symbol);
  const currentMetricVal = selectedStock
    ? getMetricForCondition(selectedStock, condition)
    : null;

  const handleConditionChange = (nextCond: AlertCondition) => {
    setCondition(nextCond);
    if (!selectedStock || editingRule) return;
    switch (nextCond) {
      case 'price_above':
        setThreshold((selectedStock.price * 1.005).toFixed(2));
        break;
      case 'price_below':
        setThreshold((selectedStock.price * 0.995).toFixed(2));
        break;
      case 'change_pct_above':
        setThreshold((selectedStock.changePct + 0.5).toFixed(2));
        break;
      case 'change_pct_below':
        setThreshold((selectedStock.changePct - 0.5).toFixed(2));
        break;
      case 'rel_vol_above':
        setThreshold(Math.max(1.5, selectedStock.relVolume + 0.3).toFixed(2));
        break;
      case 'rsi_above':
        setThreshold('70');
        break;
      case 'rsi_below':
        setThreshold('30');
        break;
      case 'r_factor_above':
        setThreshold(Math.max(2.5, selectedStock.rFactor + 0.4).toFixed(2));
        break;
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericThreshold = Number(threshold);
    if (!symbol.trim()) {
      setError('Select a stock symbol.');
      return;
    }
    if (threshold.trim() === '' || !Number.isFinite(numericThreshold)) {
      setError('Enter a valid numeric threshold.');
      return;
    }
    if (
      (condition === 'price_above' || condition === 'price_below') &&
      numericThreshold <= 0
    ) {
      setError('Price threshold must be greater than zero.');
      return;
    }
    if (
      (condition === 'rsi_above' || condition === 'rsi_below') &&
      (numericThreshold < 0 || numericThreshold > 100)
    ) {
      setError('RSI threshold must be between 0 and 100.');
      return;
    }
    const cd = Math.max(10, Math.min(3600, Math.round(Number(cooldownSec) || 60)));

    onSave(
      {
        symbol,
        market: selectedStock?.market ?? market,
        condition,
        threshold: Math.round(numericThreshold * 100) / 100,
        note: note.trim(),
        enabled: true,
        oneShot,
        cooldownSec: cd,
      },
      editingRule?.id,
    );
    onClose();
  };

  const currentStep =
    CONDITIONS.find((c) => c.value === condition)?.step ?? '0.1';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="alert-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#0F1725] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2
              id="alert-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {editingRule ? `Edit Alert for ${editingRule.symbol}` : 'Create Price & Momentum Alert'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Triggers live toast, optional sound chime, and browser notification.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alert dialog"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="alert-symbol"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Stock Symbol
            </label>
            <select
              id="alert-symbol"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {stocks.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — {s.name} ({formatPrice(s.price, s.market)})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="alert-condition"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Condition
            </label>
            <select
              id="alert-condition"
              value={condition}
              onChange={(e) => handleConditionChange(e.target.value as AlertCondition)}
              className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="alert-threshold"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Target Value
              </label>
              <input
                id="alert-threshold"
                type="number"
                step={currentStep}
                value={threshold}
                onChange={(e) => {
                  setThreshold(e.target.value);
                  setError('');
                }}
                placeholder="e.g. 1325.00"
                className="w-full px-3 py-2 text-sm font-mono-num rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="alert-cooldown"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Cooldown (sec)
              </label>
              <input
                id="alert-cooldown"
                type="number"
                min={10}
                max={3600}
                value={cooldownSec}
                onChange={(e) => setCooldownSec(e.target.value)}
                disabled={oneShot}
                className="w-full px-3 py-2 text-sm font-mono-num rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {selectedStock && currentMetricVal !== null && (
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              Current {getConditionLabel(condition).toLowerCase()}:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {condition.startsWith('price_')
                  ? formatPrice(currentMetricVal, selectedStock.market)
                  : condition.startsWith('change_pct_')
                    ? `${currentMetricVal >= 0 ? '+' : ''}${currentMetricVal.toFixed(2)}%`
                    : condition === 'rel_vol_above'
                      ? `${currentMetricVal.toFixed(2)}x`
                      : currentMetricVal.toFixed(1)}
              </strong>
            </p>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="alert-note"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Note (optional)
            </label>
            <input
              id="alert-note"
              type="text"
              maxLength={80}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Breakout above day high"
              className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A101B] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={oneShot}
              onChange={(e) => setOneShot(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
            />
            Trigger once and pause alert automatically
          </label>

          {error && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            >
              {editingRule ? 'Save Changes' : 'Create Alert'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
