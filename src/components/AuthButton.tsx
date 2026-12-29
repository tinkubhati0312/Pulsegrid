import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Cloud, CloudUpload, LogOut } from 'lucide-react';

interface AuthButtonProps {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  syncState: 'local' | 'syncing' | 'synced' | 'error';
  authError: string | null;
  canImportLocal: boolean;
  localItemCount: number;
  importingLocal: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onImportLocal: () => void;
}

function GoogleMark() {
  return (
    <svg
      className="w-3.5 h-3.5 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.59H1.27a12 12 0 0 0 0 10.82l4.01-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.59l4.01 3.11c.95-2.84 3.6-4.95 6.72-4.95z"
      />
    </svg>
  );
}

export function AuthButton({
  user,
  authReady,
  signingIn,
  syncState,
  authError,
  canImportLocal,
  localItemCount,
  importingLocal,
  onSignIn,
  onSignOut,
  onImportLocal,
}: AuthButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  if (!authReady) {
    return (
      <div
        className="h-8 w-20 rounded-md bg-slate-200/70 dark:bg-slate-800/70 animate-pulse shrink-0"
        aria-hidden="true"
      />
    );
  }

  if (!user) {
    return (
      <div className="relative flex items-center" ref={rootRef}>
        <button
          type="button"
          onClick={onSignIn}
          disabled={signingIn}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:border-blue-500/70 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          title="Sign in with Google to save your trades, alerts, and watchlist"
        >
          <GoogleMark />
          <span>{signingIn ? 'Signing in...' : 'Sign in'}</span>
        </button>
        {authError && (
          <div className="absolute right-0 top-10 z-50 w-72 rounded-md border border-rose-300 dark:border-rose-900 bg-white dark:bg-[#111827] p-2.5 text-[11px] text-rose-700 dark:text-rose-300 shadow-lg">
            {authError}
          </div>
        )}
      </div>
    );
  }

  const firstName = (user.displayName || user.email || 'Account').split(' ')[0];
  const initial = firstName.charAt(0).toUpperCase();

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:border-blue-500/70 transition-colors whitespace-nowrap shrink-0"
      >
        {user.photoURL && !imgFailed ? (
          <img
            src={user.photoURL}
            alt=""
            className="w-5 h-5 rounded-full object-cover shrink-0"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
            {initial}
          </span>
        )}
        <span className="hidden sm:inline max-w-[96px] truncate">{firstName}</span>
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-10 z-50 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl p-2 space-y-1.5"
        >
          <div className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {user.displayName || 'Google User'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user.email}
            </div>
            <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Cloud
                className={`w-3.5 h-3.5 ${
                  syncState === 'error'
                    ? 'text-rose-500'
                    : syncState === 'syncing'
                      ? 'text-amber-500 animate-pulse'
                      : 'text-emerald-500'
                }`}
                aria-hidden="true"
              />
              <span>
                {syncState === 'error'
                  ? 'Cloud sync issue'
                  : syncState === 'syncing'
                    ? 'Syncing account...'
                    : 'Saved to your account'}
              </span>
            </div>
          </div>

          {canImportLocal && localItemCount > 0 && (
            <button
              type="button"
              role="menuitem"
              disabled={importingLocal}
              onClick={() => {
                onImportLocal();
                setMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors disabled:opacity-60"
            >
              <CloudUpload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {importingLocal
                  ? 'Importing local data...'
                  : `Import ${localItemCount} local item${localItemCount === 1 ? '' : 's'}`}
              </span>
            </button>
          )}

          {authError && (
            <div className="px-2.5 py-1.5 text-[11px] text-rose-600 dark:text-rose-400">
              {authError}
            </div>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onSignOut();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
