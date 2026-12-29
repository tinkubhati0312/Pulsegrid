import { Lock, ArrowLeft, ShieldCheck } from 'lucide-react';

interface LoginGateCardProps {
  feature: 'autopilot' | 'pnl' | 'oi';
  signingIn: boolean;
  authError: string | null;
  onSignIn: () => void;
  onBackToScreener: () => void;
}

const FEATURE_COPY: Record<
  LoginGateCardProps['feature'],
  { title: string; subtitle: string; points: string[] }
> = {
  autopilot: {
    title: 'Sign in to unlock Auto-Pilot',
    subtitle:
      'Auto-Pilot Equities F&O, Gold Futures, and XAUUSD Spot paper trading requires a Google account so your rules, open positions, and trade journal stay synced to you.',
    points: [
      'Automated Equities F&O, Gold Futures (MGC / GC) & XAUUSD Spot engine',
      'Per-user cloud trade journal & P&L tracking',
      'Risk controls, 10-layer DOM guards & live MTM updates',
    ],
  },
  oi: {
    title: 'Sign in to unlock OI Pulse',
    subtitle:
      'Live NSE Change in OI, Option Chain walls, and institutional buildup signals are available to signed-in members.',
    points: [
      'Real-time NSE Call/Put OI & Change in OI chart',
      'PCR, Max Pain & key support/resistance walls',
      'Long/Short buildup detection across F&O strikes',
    ],
  },
  pnl: {
    title: 'Sign in to unlock P&L',
    subtitle:
      'Your trading account equity curve, realized & open MTM performance, and full trade ledger are private to your Google account.',
    points: [
      'Real-time equity curve, ROI & daily P&L charts',
      'Win rate, profit factor, max drawdown & streaks',
      'Filterable trade ledger with CSV export',
    ],
  },
};

export function LoginGateCard({
  feature,
  signingIn,
  authError,
  onSignIn,
  onBackToScreener,
}: LoginGateCardProps) {
  const copy = FEATURE_COPY[feature];

  return (
    <section
      aria-label={`${copy.title}`}
      className="py-12 px-4 flex items-center justify-center"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0F1725] p-6 sm:p-7 shadow-sm">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/70 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
              {copy.title}
            </h2>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Login required · Free Google Sign-In
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5">
          {copy.subtitle}
        </p>

        <ul className="space-y-2 mb-6">
          {copy.points.map((point) => (
            <li
              key={point}
              className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
            >
              <ShieldCheck
                className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{point}</span>
            </li>
          ))}
        </ul>

        {authError && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            {authError}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#FFFFFF"
                d="M21.8 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.45Z"
              />
              <path
                fill="#E2E8F0"
                d="M12 22c2.76 0 5.08-.91 6.77-2.47l-3.3-2.56c-.92.62-2.1.98-3.47.98-2.67 0-4.93-1.8-5.74-4.22H2.85v2.64A10 10 0 0 0 12 22Z"
              />
              <path
                fill="#CBD5E1"
                d="M6.26 13.73A6 6 0 0 1 5.95 12c0-.6.11-1.18.31-1.73V7.63H2.85A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.37l3.19-2.64Z"
              />
              <path
                fill="#F8FAFC"
                d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 3.01 14.76 2 12 2a10 10 0 0 0-9.15 5.63l3.41 2.64C7.07 7.85 9.33 6.05 12 6.05Z"
              />
            </svg>
            <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          <button
            type="button"
            onClick={onBackToScreener}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Screener (no login required)</span>
          </button>
        </div>

        <p className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-400 text-center">
          Screener, Gold Desk, Charts, Sectors, Alerts, and Watchlist stay open without login.
        </p>
      </div>
    </section>
  );
}
