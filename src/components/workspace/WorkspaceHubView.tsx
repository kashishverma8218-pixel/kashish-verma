import React, { useState, useEffect, useCallback } from 'react';
import { User } from 'firebase/auth';
import {
  Mail,
  HardDrive,
  Video,
  LogOut,
  Loader2,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  disconnectWorkspace,
  initWorkspaceAuth,
  signInForWorkspace,
} from '../../services/googleWorkspaceAuth';
import { GmailPanel } from './GmailPanel';
import { DrivePanel } from './DrivePanel';
import { MeetPanel } from './MeetPanel';
import { ConfirmDialogState, WorkspaceConfirmModal } from './WorkspaceConfirmModal';

export type WorkspaceTab = 'gmail' | 'drive' | 'meet';

interface WorkspaceHubViewProps {
  initialTab?: WorkspaceTab;
  onTabChange?: (tab: WorkspaceTab) => void;
}

export const WorkspaceHubView: React.FC<WorkspaceHubViewProps> = ({
  initialTab = 'gmail',
  onTabChange,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const unsubscribe = initWorkspaceAuth(
      (signedInUser, accessToken) => {
        setWorkspaceUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setWorkspaceUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const showNotice = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setNotice({ message, tone });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await signInForWorkspace();
      setToken(result.accessToken);
      setWorkspaceUser(result.user);
      setNeedsAuth(false);
    } catch (err) {
      const detail =
        err instanceof Error && err.message
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.';
      setAuthNotice(detail);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAuthExpired = useCallback(() => {
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice('Your Google Workspace session expired. Please sign in again to continue.');
  }, []);

  const handleDisconnect = async () => {
    await disconnectWorkspace();
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice(null);
  };

  const handleConfirmExecute = async () => {
    if (!confirmDialog) return;
    setConfirmBusy(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : 'Action failed. Please try again.';
      showNotice(message, 'error');
      setConfirmDialog(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const selectTab = (tab: WorkspaceTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  if (isCheckingAuth) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-20 flex flex-col items-center justify-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-[#155EEF] dark:text-[#00CFE8]" />
        <p className="text-sm text-[var(--ink-medium)]">Checking Google Workspace session...</p>
      </div>
    );
  }

  if (needsAuth || !token) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:py-16">
        <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface)] p-7 sm:p-10 shadow-[var(--shadow-card)] space-y-6 text-center">
          <div className="mx-auto flex items-center justify-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-500">
              <Mail className="h-6 w-6" />
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8]">
              <HardDrive className="h-6 w-6" />
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-500">
              <Video className="h-6 w-6" />
            </div>
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-extrabold text-[var(--ink)] tracking-tight">
              Connect Gmail, Drive &amp; Meet
            </h1>
            <p className="text-sm text-[var(--ink-medium)] max-w-md mx-auto leading-relaxed">
              Sign in with your Google account to manage Gmail messages, Google Drive files, and
              Google Meet spaces directly inside VIO Streaming.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                <Mail className="h-4 w-4 text-rose-500" />
                Gmail
              </div>
              <p className="mt-1 text-xs text-[var(--ink-medium)] leading-relaxed">
                Search inbox, read threads, send replies, manage drafts, labels, and trash.
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                <HardDrive className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                Google Drive
              </div>
              <p className="mt-1 text-xs text-[var(--ink-medium)] leading-relaxed">
                Browse folders, check quota, upload files, rename, download, and organize items.
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                <Video className="h-4 w-4 text-emerald-500" />
                Google Meet
              </div>
              <p className="mt-1 text-xs text-[var(--ink-medium)] leading-relaxed">
                Create spaces, manage settings, end calls, and inspect past conferences and recordings.
              </p>
            </div>
          </div>

          {authNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left text-xs text-amber-700 dark:text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{authNotice}</span>
            </div>
          )}

          <div className="flex flex-col items-center gap-3 pt-1">
            {/* Official-style Sign in with Google button */}
            <button
              type="button"
              onClick={() => void handleLogin()}
              disabled={isLoggingIn}
              className="inline-flex h-11 items-center gap-3 rounded-full border border-[#747775] bg-white px-5 text-sm font-medium text-[#1f1f1f] shadow-xs hover:bg-[#f8f9fa] active:bg-[#f1f3f4] transition-colors cursor-pointer disabled:opacity-60"
            >
              {isLoggingIn ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#4285F4]" />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="h-5 w-5 shrink-0"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
              )}
              <span>{isLoggingIn ? 'Connecting...' : 'Sign in with Google'}</span>
            </button>

            <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-medium)]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>Access tokens stay in memory only and every send/delete asks for confirmation.</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1680px] px-3.5 sm:px-6 py-5 sm:py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-md shadow-[#155EEF]/20">
            {activeTab === 'gmail' ? (
              <Mail className="h-5 w-5" />
            ) : activeTab === 'drive' ? (
              <HardDrive className="h-5 w-5" />
            ) : (
              <Video className="h-5 w-5" />
            )}
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[var(--ink)] tracking-tight">
              {activeTab === 'gmail' ? 'Gmail' : activeTab === 'drive' ? 'Google Drive' : 'Google Meet'}
            </h1>
            <p className="text-xs text-[var(--ink-medium)] truncate">
              Connected as {workspaceUser?.email || 'Google account'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-1 shadow-xs">
            <button
              type="button"
              onClick={() => selectTab('gmail')}
              className={`inline-flex items-center gap-1.5 rounded-lg min-h-[34px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                activeTab === 'gmail'
                  ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-[0_3px_10px_rgba(21,94,239,0.28)]'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)]/60'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Gmail
            </button>
            <button
              type="button"
              onClick={() => selectTab('drive')}
              className={`inline-flex items-center gap-1.5 rounded-lg min-h-[34px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                activeTab === 'drive'
                  ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-[0_3px_10px_rgba(21,94,239,0.28)]'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)]/60'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5" />
              Drive
            </button>
            <button
              type="button"
              onClick={() => selectTab('meet')}
              className={`inline-flex items-center gap-1.5 rounded-lg min-h-[34px] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                activeTab === 'meet'
                  ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white shadow-[0_3px_10px_rgba(21,94,239,0.28)]'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)]/60'
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              Meet
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleDisconnect()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] px-3 py-2 text-xs font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-rose-500 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Disconnect
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold ${
            notice.tone === 'error'
              ? 'border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300'
              : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {notice.tone === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {activeTab === 'gmail' ? (
        <GmailPanel
          accessToken={token}
          onAuthExpired={handleAuthExpired}
          requestConfirm={setConfirmDialog}
          onNotice={showNotice}
        />
      ) : activeTab === 'drive' ? (
        <DrivePanel
          accessToken={token}
          onAuthExpired={handleAuthExpired}
          requestConfirm={setConfirmDialog}
          onNotice={showNotice}
        />
      ) : (
        <MeetPanel
          accessToken={token}
          onAuthExpired={handleAuthExpired}
          requestConfirm={setConfirmDialog}
          onNotice={showNotice}
        />
      )}

      <WorkspaceConfirmModal
        dialog={confirmDialog}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmDialog(null);
        }}
        onConfirm={() => void handleConfirmExecute()}
      />
    </div>
  );
};
