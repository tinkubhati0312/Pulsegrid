import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import {
  buildBaseCommands,
  filterCommands,
  type CommandGroup,
  type CommandItem,
} from '../utils/commandIndex';
import type { OrderFlowInstrumentKey } from '../types/market';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (nav: string) => void;
  onOpenOrderFlowInstrument: (inst: OrderFlowInstrumentKey) => void;
  onOpenChart: (tvSymbol: string) => void;
  onAction: (key: 'new_alert' | 'toggle_theme' | 'toggle_phone' | 'refresh') => void;
}

const GROUP_ORDER: CommandGroup[] = ['Desks', 'Order Flow', 'Charts', 'Actions'];

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenOrderFlowInstrument,
  onOpenChart,
  onAction,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allCommands = useMemo(() => buildBaseCommands(), []);
  const filtered = useMemo(() => filterCommands(allCommands, query), [allCommands, query]);

  // Group filtered commands deterministically
  const grouped = useMemo(() => {
    const map = new Map<CommandGroup, CommandItem[]>();
    for (const g of GROUP_ORDER) map.set(g, []);
    for (const item of filtered) {
      map.get(item.group)?.push(item);
    }
    return GROUP_ORDER.map((group) => ({ group, items: map.get(group) ?? [] })).filter(
      (section) => section.items.length > 0,
    );
  }, [filtered]);

  const flatItems = useMemo(() => grouped.flatMap((g) => g.items), [grouped]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runCommand = (item: CommandItem | undefined) => {
    if (!item) return;
    if (item.action.type === 'nav') {
      onNavigate(item.action.nav);
    } else if (item.action.type === 'orderflow') {
      onOpenOrderFlowInstrument(item.action.inst);
    } else if (item.action.type === 'chart') {
      onOpenChart(item.action.tvSymbol);
    } else if (item.action.type === 'action') {
      onAction(item.action.key);
    }
    onClose();
  };

  if (!open) return null;

  let runningIdx = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0F1725] shadow-2xl overflow-hidden toast-enter">
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => (flatItems.length === 0 ? 0 : (i + 1) % flatItems.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) =>
                  flatItems.length === 0 ? 0 : (i - 1 + flatItems.length) % flatItems.length,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runCommand(flatItems[activeIndex]);
              }
            }}
            placeholder="Jump to desk, symbol, Footprint, chart, or action…"
            className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto grid-scroll py-2">
          {flatItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No matches for “{query}”. Try BTC, XAU, Footprint, SMC, or Theme.
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-1 last:mb-0">
                <div className="px-4 pt-2 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {section.group}
                </div>
                {section.items.map((item) => {
                  runningIdx += 1;
                  const idx = runningIdx;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => runCommand(item)}
                      className={`w-full px-4 py-2 flex items-center justify-between gap-3 text-left text-[13px] transition-colors ${
                        isActive
                          ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <span className="truncate font-medium">{item.label}</span>
                      <span className="inline-flex items-center gap-2 shrink-0 text-[11.5px] font-mono-num text-slate-400 dark:text-slate-500">
                        {item.hint}
                        {isActive && <ArrowRight className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Quiet Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111C] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
