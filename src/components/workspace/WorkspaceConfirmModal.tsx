import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';

export interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  details?: string[];
  onConfirm: () => Promise<void> | void;
}

interface WorkspaceConfirmModalProps {
  dialog: ConfirmDialogState | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const WorkspaceConfirmModal: React.FC<WorkspaceConfirmModalProps> = ({
  dialog,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  if (!dialog) return null;

  const isDanger = dialog.tone === 'danger';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-confirm-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isDanger
                  ? 'bg-rose-500/12 text-rose-500'
                  : 'bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8]'
              }`}
            >
              {isDanger ? <AlertTriangle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
            </div>
            <div>
              <h3
                id="workspace-confirm-title"
                className="font-display text-base font-bold text-[var(--ink)]"
              >
                {dialog.title}
              </h3>
              <p className="mt-1 text-sm text-[var(--ink-medium)] leading-relaxed">
                {dialog.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {dialog.details && dialog.details.length > 0 && (
          <div className="mx-5 mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3.5 py-2.5 text-xs text-[var(--ink)] space-y-1">
            {dialog.details.map((line, idx) => (
              <div key={idx} className="truncate">
                {line}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-[var(--border-subtle)] bg-[var(--surface)]/60">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition-all cursor-pointer disabled:opacity-60 ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110'
            }`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{dialog.confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
