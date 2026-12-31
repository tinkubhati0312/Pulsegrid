import { useMemo, useState } from 'react';
import {
  formatFlowPrice,
  formatFlowVolume,
  formatSignedVolume,
  type FootprintBar,
  type FootprintLevel,
  type OrderFlowReport,
} from '../utils/orderFlowAnalytics';

export type FootprintDisplayMode = 'bid_ask' | 'delta' | 'volume';

interface FootprintChartProps {
  report: OrderFlowReport;
  label: string;
  unit: string;
  lastPrice: number;
  isDark: boolean;
}

interface HoveredCellInfo {
  bar: FootprintBar;
  level: FootprintLevel | null;
}

export function FootprintChart({
  report,
  label,
  unit,
  lastPrice,
  isDark,
}: FootprintChartProps) {
  const [mode, setMode] = useState<FootprintDisplayMode>('bid_ask');
  const [hovered, setHovered] = useState<HoveredCellInfo | null>(null);

  // Build quick lookup map per bar for O(1) cell rendering
  const barLevelMaps = useMemo(
    () =>
      report.bars.map((bar) => {
        const map = new Map<number, FootprintLevel>();
        for (const lvl of bar.levels) map.set(lvl.price, lvl);
        return map;
      }),
    [report.bars],
  );

  const profileMap = useMemo(() => {
    const m = new Map<number, { bidVol: number; askVol: number; totalVol: number; isPoc: boolean; inValueArea: boolean }>();
    let maxVol = 0;
    for (const r of report.priceProfile) {
      if (r.totalVol > maxVol) maxVol = r.totalVol;
      m.set(r.price, r);
    }
    return { map: m, maxVol: Math.max(0.0001, maxVol) };
  }, [report.priceProfile]);

  const liveBarCount = useMemo(
    () => report.bars.filter((b) => !b.isContextCandle).length,
    [report.bars],
  );
  const contextBarCount = report.bars.length - liveBarCount;

  const activeBucketPrice = useMemo(() => {
    if (report.priceLadder.length === 0 || !Number.isFinite(lastPrice)) return null;
    return report.priceLadder.reduce((best, p) =>
      Math.abs(p - lastPrice) < Math.abs(best - lastPrice) ? p : best,
    );
  }, [report.priceLadder, lastPrice]);

  const cellStyle = (level: FootprintLevel, maxCellVol: number): React.CSSProperties => {
    const denom = Math.max(0.0001, maxCellVol);
    if (mode === 'volume') {
      const intensity = Math.min(0.65, 0.08 + (level.totalVol / (denom * 1.4)) * 0.55);
      return {
        backgroundColor: isDark
          ? `rgba(56, 189, 248, ${intensity.toFixed(2)})`
          : `rgba(14, 165, 233, ${(intensity * 0.55).toFixed(2)})`,
      };
    }

    const total = Math.max(0.0001, level.totalVol);
    const deltaStrength = Math.abs(level.delta) / total;
    const volWeight = Math.min(1, level.totalVol / denom);
    const alpha = Math.min(0.58, 0.07 + volWeight * deltaStrength * 0.48);

    if (level.delta > 0) {
      return {
        backgroundColor: isDark
          ? `rgba(16, 185, 129, ${alpha.toFixed(2)})`
          : `rgba(16, 185, 129, ${(alpha * 0.65).toFixed(2)})`,
      };
    }
    if (level.delta < 0) {
      return {
        backgroundColor: isDark
          ? `rgba(244, 63, 94, ${alpha.toFixed(2)})`
          : `rgba(244, 63, 94, ${(alpha * 0.6).toFixed(2)})`,
      };
    }
    return {};
  };

  if (report.bars.length === 0 || report.priceLadder.length === 0) {
    return (
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] p-8 text-center">
        <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Building live Footprint clusters for {label}…
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Waiting for executed exchange trades to aggregate into Bid × Ask price buckets.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Footprint Cluster Chart"
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1725] overflow-hidden"
    >
      {/* Chart Header */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Footprint Cluster Chart
          </h2>
          <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
            {label} · {report.bars.length} bars
            {contextBarCount > 0 ? ` (${liveBarCount} live · ${contextBarCount} OHLC)` : ''} · tick {report.tickSize} · {report.summary.tradeCount.toLocaleString()}{' '}
            {unit === 'ticks' ? 'spot ticks' : `real trades (${unit})`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-[2px] border border-amber-500 bg-amber-500/15" aria-hidden="true" />
              POC
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-emerald-500/35" aria-hidden="true" />
              Buy Imb (≥3×)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-rose-500/35" aria-hidden="true" />
              Sell Imb (≥3×)
            </span>
          </div>

          <div
            className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0B111C] p-0.5"
            role="group"
            aria-label="Footprint cell display mode"
          >
            {(
              [
                { id: 'bid_ask', label: 'Bid × Ask' },
                { id: 'delta', label: 'Delta' },
                { id: 'volume', label: 'Volume' },
              ] as Array<{ id: FootprintDisplayMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={mode === opt.id}
                onClick={() => setMode(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  mode === opt.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Hover Inspection Strip */}
      <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/70 dark:bg-[#0B111C] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num min-h-[28px]">
        {hovered && hovered.level ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">
              {hovered.bar.label}
            </span>
            <span className="font-semibold text-slate-900 dark:text-white">
              @{formatFlowPrice(hovered.level.price, report.tickSize)}
            </span>
            <span className="text-rose-600 dark:text-rose-400">
              Bid(Sell) {formatFlowVolume(hovered.level.bidVol)}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              Ask(Buy) {formatFlowVolume(hovered.level.askVol)}
            </span>
            <span
              className={
                hovered.level.delta >= 0
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }
            >
              Δ {formatSignedVolume(hovered.level.delta)}
            </span>
            <span>Trades {hovered.level.tradeCount}</span>
            {hovered.level.isPoc && (
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                · Bar POC
              </span>
            )}
            {hovered.level.imbalance !== 'NONE' && (
              <span
                className={
                  hovered.level.imbalance === 'BUY'
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-rose-600 dark:text-rose-400 font-semibold'
                }
              >
                · {hovered.level.imbalance} IMB ({hovered.level.imbalanceRatio}×)
              </span>
            )}
          </div>
        ) : hovered && hovered.bar.isContextCandle ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">
              {hovered.bar.label} (Real OHLCV history)
            </span>
            <span>O {formatFlowPrice(hovered.bar.open, report.tickSize)}</span>
            <span className="text-emerald-600 dark:text-emerald-400">
              H {formatFlowPrice(hovered.bar.high, report.tickSize)}
            </span>
            <span className="text-rose-600 dark:text-rose-400">
              L {formatFlowPrice(hovered.bar.low, report.tickSize)}
            </span>
            <span className="font-semibold text-slate-900 dark:text-white">
              C {formatFlowPrice(hovered.bar.close, report.tickSize)}
            </span>
            {hovered.bar.volume > 0 && (
              <span>Vol {formatFlowVolume(hovered.bar.volume)}</span>
            )}
          </div>
        ) : (
          <div className="text-slate-500 dark:text-slate-400">
            Hover any cluster cell for exact Bid × Ask breakdown · Left number = market sells hitting Bid · Right number = market buys lifting Ask
          </div>
        )}
        <div className="text-slate-500 dark:text-slate-400 hidden md:block">
          Session POC{' '}
          <strong className="text-amber-600 dark:text-amber-400">
            {formatFlowPrice(report.summary.pocPrice, report.tickSize)}
          </strong>{' '}
          · VA {formatFlowPrice(report.summary.val, report.tickSize)}–{formatFlowPrice(report.summary.vah, report.tickSize)}
        </div>
      </div>

      {/* Scrollable Aligned Footprint Matrix */}
      <div className="overflow-auto max-h-[680px] grid-scroll">
        <table className="w-full border-collapse text-[11px] font-mono-num min-w-[820px]">
          <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-[#0B111C] border-b border-slate-200 dark:border-slate-800 shadow-[0_1px_0_rgba(148,163,184,0.2)]">
            <tr>
              <th className="sticky top-0 left-0 z-30 bg-slate-50 dark:bg-[#0B111C] py-2 px-2.5 text-left font-sans text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800 w-[96px] min-w-[96px]">
                Price / Profile
              </th>
              {report.bars.map((bar) => {
                const up = bar.close >= bar.open;
                return (
                  <th
                    key={bar.bucketTs}
                    title={
                      bar.isContextCandle
                        ? `Historical OHLCV bar (${bar.label}) · O ${formatFlowPrice(bar.open, report.tickSize)} H ${formatFlowPrice(bar.high, report.tickSize)} L ${formatFlowPrice(bar.low, report.tickSize)} C ${formatFlowPrice(bar.close, report.tickSize)}`
                        : `Live Bid × Ask footprint bar (${bar.label})`
                    }
                    className={`py-1.5 px-1.5 text-center font-medium border-r border-slate-200/70 dark:border-slate-800/70 min-w-[98px] ${
                      bar.isContextCandle
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          bar.isContextCandle
                            ? up
                              ? 'border border-emerald-500/80 bg-transparent'
                              : 'border border-rose-500/80 bg-transparent'
                            : up
                              ? 'bg-emerald-500'
                              : 'bg-rose-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{bar.label}</span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {report.priceLadder.map((price) => {
              const prof = profileMap.map.get(price);
              const profWidthPct = prof
                ? Math.min(100, (prof.totalVol / profileMap.maxVol) * 100)
                : 0;
              const isLiveRow = activeBucketPrice === price;
              const isSessionPoc = Boolean(prof?.isPoc);

              return (
                <tr
                  key={price}
                  className={`border-b border-slate-100/80 dark:border-slate-800/45 ${
                    isLiveRow ? 'bg-blue-500/[0.04]' : ''
                  }`}
                >
                  {/* Sticky Price Ladder + Inline Volume Profile Bar */}
                  <td
                    className={`sticky left-0 z-10 py-1 px-2 border-r border-slate-200 dark:border-slate-800 relative whitespace-nowrap ${
                      isLiveRow
                        ? 'bg-blue-50 dark:bg-[#132238] text-blue-700 dark:text-blue-300 font-bold'
                        : isSessionPoc
                          ? 'bg-amber-50/90 dark:bg-[#231D0F] text-amber-700 dark:text-amber-300 font-bold'
                          : 'bg-white dark:bg-[#0F1725] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {profWidthPct > 0 && (
                      <span
                        className={`absolute inset-y-0.5 right-0 pointer-events-none rounded-l-sm ${
                          isSessionPoc
                            ? 'bg-amber-500/25'
                            : prof?.inValueArea
                              ? 'bg-blue-500/15'
                              : 'bg-slate-400/12'
                        }`}
                        style={{ width: `${profWidthPct}%` }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative flex items-center justify-between gap-1">
                      <span>{formatFlowPrice(price, report.tickSize)}</span>
                      {isSessionPoc && (
                        <span className="text-[9px] font-sans font-bold text-amber-600 dark:text-amber-400">
                          POC
                        </span>
                      )}
                    </span>
                  </td>

                  {/* Bar Price Cells */}
                  {report.bars.map((bar, barIdx) => {
                    if (bar.isContextCandle) {
                      const bodyLo = Math.min(bar.open, bar.close) - report.tickSize * 0.5;
                      const bodyHi = Math.max(bar.open, bar.close) + report.tickSize * 0.5;
                      const inBody = price >= bodyLo && price <= bodyHi;
                      const inWick =
                        price >= bar.low - report.tickSize * 0.5 &&
                        price <= bar.high + report.tickSize * 0.5;
                      const up = bar.close >= bar.open;
                      return (
                        <td
                          key={`${bar.bucketTs}-${price}`}
                          onMouseEnter={() => setHovered({ bar, level: null })}
                          onMouseLeave={() => setHovered(null)}
                          className={`py-1 px-1.5 text-center border-r border-slate-100/80 dark:border-slate-800/50 cursor-crosshair ${
                            inBody
                              ? up
                                ? 'bg-emerald-500/[0.11] shadow-[inset_2px_0_0_rgba(16,185,129,0.55)] text-emerald-700/70 dark:text-emerald-300/70'
                                : 'bg-rose-500/[0.11] shadow-[inset_2px_0_0_rgba(244,63,94,0.55)] text-rose-700/70 dark:text-rose-300/70'
                              : inWick
                                ? up
                                  ? 'shadow-[inset_1px_0_0_rgba(16,185,129,0.3)] text-slate-400/70 dark:text-slate-600'
                                  : 'shadow-[inset_1px_0_0_rgba(244,63,94,0.3)] text-slate-400/70 dark:text-slate-600'
                                : 'text-slate-300/70 dark:text-slate-700/80'
                          }`}
                        >
                          {inBody ? (up ? '▲' : '▼') : '·'}
                        </td>
                      );
                    }

                    const level = barLevelMaps[barIdx].get(price);
                    if (!level) {
                      return (
                        <td
                          key={`${bar.bucketTs}-${price}`}
                          className="py-1 px-1.5 text-center border-r border-slate-100/80 dark:border-slate-800/50 text-slate-300 dark:text-slate-700"
                        >
                          ·
                        </td>
                      );
                    }

                    const isCandleBody =
                      price >= Math.min(bar.open, bar.close) - report.tickSize * 0.5 &&
                      price <= Math.max(bar.open, bar.close) + report.tickSize * 0.5;
                    const bodyAccent = isCandleBody
                      ? bar.close >= bar.open
                        ? 'shadow-[inset_2px_0_0_rgba(16,185,129,0.75)]'
                        : 'shadow-[inset_2px_0_0_rgba(244,63,94,0.75)]'
                      : '';

                    return (
                      <td
                        key={`${bar.bucketTs}-${price}`}
                        onMouseEnter={() => setHovered({ bar, level })}
                        onMouseLeave={() => setHovered(null)}
                        style={cellStyle(level, bar.maxCellVolume)}
                        className={`py-1 px-1.5 border-r border-slate-200/60 dark:border-slate-800/60 cursor-crosshair transition-opacity hover:opacity-90 ${bodyAccent} ${
                          level.isPoc
                            ? 'outline outline-1 -outline-offset-1 outline-amber-500/85'
                            : ''
                        }`}
                      >
                        {mode === 'bid_ask' && (
                          <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                            <span
                              className={`${
                                level.imbalance === 'SELL'
                                  ? 'text-rose-700 dark:text-rose-200 font-bold underline decoration-rose-500/80 underline-offset-2'
                                  : 'text-rose-700/85 dark:text-rose-300/85'
                              }`}
                            >
                              {formatFlowVolume(level.bidVol)}
                            </span>
                            <span className="text-slate-400/50 dark:text-slate-500/50 text-[9px]">
                              ×
                            </span>
                            <span
                              className={`${
                                level.imbalance === 'BUY'
                                  ? 'text-emerald-700 dark:text-emerald-200 font-bold underline decoration-emerald-500/80 underline-offset-2'
                                  : 'text-emerald-700/85 dark:text-emerald-300/85'
                              }`}
                            >
                              {formatFlowVolume(level.askVol)}
                            </span>
                          </div>
                        )}
                        {mode === 'delta' && (
                          <div
                            className={`text-center text-[10.5px] font-semibold leading-tight ${
                              level.delta > 0
                                ? 'text-emerald-700 dark:text-emerald-200'
                                : level.delta < 0
                                  ? 'text-rose-700 dark:text-rose-200'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {formatSignedVolume(level.delta)}
                          </div>
                        )}
                        {mode === 'volume' && (
                          <div className="text-center text-[10.5px] font-medium text-slate-900 dark:text-slate-100 leading-tight">
                            {formatFlowVolume(level.totalVol)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>

          {/* Per-Bar Order Flow Summary Footer */}
          <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111C] text-[10.5px] shadow-[0_-1px_0_rgba(148,163,184,0.2)]">
            <tr className="border-b border-slate-200/70 dark:border-slate-800/70">
              <td className="sticky left-0 z-30 bg-slate-50 dark:bg-[#0B111C] py-1.5 px-2.5 font-sans font-semibold text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800">
                Bar Vol
              </td>
              {report.bars.map((bar) => (
                <td
                  key={`vol-${bar.bucketTs}`}
                  className={`py-1.5 px-1.5 text-center font-medium border-r border-slate-200/70 dark:border-slate-800/70 ${
                    bar.isContextCandle
                      ? 'text-slate-500 dark:text-slate-400'
                      : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {bar.isContextCandle && bar.volume <= 0 ? '—' : formatFlowVolume(bar.volume)}
                </td>
              ))}
            </tr>
            <tr className="border-b border-slate-200/70 dark:border-slate-800/70">
              <td className="sticky left-0 z-30 bg-slate-50 dark:bg-[#0B111C] py-1.5 px-2.5 font-sans font-semibold text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800">
                Bar Delta
              </td>
              {report.bars.map((bar) => (
                <td
                  key={`dlt-${bar.bucketTs}`}
                  className={`py-1.5 px-1.5 text-center font-bold border-r border-slate-200/70 dark:border-slate-800/70 ${
                    bar.isContextCandle
                      ? 'text-slate-400 dark:text-slate-600 font-normal'
                      : bar.delta > 0
                        ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/8'
                        : bar.delta < 0
                          ? 'text-rose-600 dark:text-rose-400 bg-rose-500/8'
                          : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {bar.isContextCandle ? '—' : formatSignedVolume(bar.delta)}
                </td>
              ))}
            </tr>
            <tr className="border-b border-slate-200/70 dark:border-slate-800/70">
              <td className="sticky left-0 z-30 bg-slate-50 dark:bg-[#0B111C] py-1.5 px-2.5 font-sans font-semibold text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800">
                Cum Δ (CVD)
              </td>
              {report.bars.map((bar) => (
                <td
                  key={`cvd-${bar.bucketTs}`}
                  className={`py-1.5 px-1.5 text-center font-semibold border-r border-slate-200/70 dark:border-slate-800/70 ${
                    bar.isContextCandle
                      ? 'text-slate-400 dark:text-slate-600 font-normal'
                      : bar.cvd >= 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {bar.isContextCandle ? '—' : formatSignedVolume(bar.cvd)}
                </td>
              ))}
            </tr>
            <tr>
              <td className="sticky left-0 z-30 bg-slate-50 dark:bg-[#0B111C] py-1.5 px-2.5 font-sans font-semibold text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800">
                Trades / Imb
              </td>
              {report.bars.map((bar) => (
                <td
                  key={`cnt-${bar.bucketTs}`}
                  className="py-1.5 px-1.5 text-center text-slate-500 dark:text-slate-400 border-r border-slate-200/70 dark:border-slate-800/70"
                >
                  {bar.isContextCandle ? (
                    <span className="text-[10px] font-sans text-slate-400 dark:text-slate-500">
                      OHLC
                    </span>
                  ) : (
                    <>
                      {bar.tradeCount}
                      {(bar.buyImbalances > 0 || bar.sellImbalances > 0) && (
                        <span className="ml-1">
                          (<span className="text-emerald-600 dark:text-emerald-400">{bar.buyImbalances}</span>/
                          <span className="text-rose-600 dark:text-rose-400">{bar.sellImbalances}</span>)
                        </span>
                      )}
                    </>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
