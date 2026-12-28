import React, { useState } from 'react';
import { ShieldAlert, X, CheckCircle2, Loader2 } from 'lucide-react';
import { CopyrightReportReason } from '../../types/music';
import { submitCopyrightReport } from '../../services/musicService';

interface CopyrightReportModalProps {
  open: boolean;
  onClose: () => void;
  targetType: 'music_track' | 'user_music_upload' | 'video_usage';
  targetId: string;
  targetTitle: string;
  defaultClaimantName?: string;
  defaultClaimantEmail?: string;
}

const REASON_OPTIONS: Array<{ value: CopyrightReportReason; label: string }> = [
  { value: 'unauthorized_upload', label: 'Unauthorized upload of my audio' },
  { value: 'copyright_infringement', label: 'Copyright infringement' },
  { value: 'wrong_attribution', label: 'Missing or incorrect attribution' },
  { value: 'trademark_issue', label: 'Trademark concern' },
  { value: 'other', label: 'Other rights issue' },
];

export const CopyrightReportModal: React.FC<CopyrightReportModalProps> = ({
  open,
  onClose,
  targetType,
  targetId,
  targetTitle,
  defaultClaimantName = '',
  defaultClaimantEmail = '',
}) => {
  const [reason, setReason] = useState<CopyrightReportReason>('copyright_infringement');
  const [claimantName, setClaimantName] = useState(defaultClaimantName);
  const [claimantEmail, setClaimantEmail] = useState(defaultClaimantEmail);
  const [details, setDetails] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await submitCopyrightReport({
        targetType,
        targetId,
        targetTitle,
        reason,
        claimantName,
        claimantEmail,
        details,
        ownershipStatementConfirmed: confirmed,
      });
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message || 'Could not submit copyright report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[160] flex items-center justify-center bg-[#080D1C]/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-500" />
            <h3 className="text-base font-bold">Report Copyright Issue</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="rounded-full p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {submitted ? (
          <div className="p-6 text-center space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
            <h4 className="text-base font-bold">Report submitted for review</h4>
            <p className="text-sm text-[var(--ink-medium)]">
              Your copyright complaint for <span className="font-semibold text-[var(--ink)]">{targetTitle}</span> has been recorded for administrator review and potential takedown.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 rounded-xl bg-[#155EEF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#155EEF]/90 cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3.5 py-2.5 text-xs">
              <div className="text-[var(--ink-medium)]">Reporting audio item</div>
              <div className="font-semibold text-[var(--ink)] truncate">{targetTitle}</div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
                {error}
              </div>
            )}

            <label className="block space-y-1 text-xs font-medium">
              <span>Reason</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as CopyrightReportReason)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[#155EEF]"
              >
                {REASON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium">
              <span>Your full name / Rights holder name *</span>
              <input
                type="text"
                required
                maxLength={120}
                value={claimantName}
                onChange={(e) => setClaimantName(e.target.value)}
                placeholder="Name or label"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[#155EEF]"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium">
              <span>Contact email (optional)</span>
              <input
                type="email"
                maxLength={200}
                value={claimantEmail}
                onChange={(e) => setClaimantEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[#155EEF]"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium">
              <span>Details &amp; proof reference *</span>
              <textarea
                required
                maxLength={1000}
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe the copyrighted work and why this upload violates your rights."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[#155EEF] resize-none"
              />
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-xs leading-relaxed cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 accent-[#155EEF]"
              />
              <span>
                I declare in good faith that I am the rights holder or authorized to submit this complaint, and the information provided is accurate.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !confirmed}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit Report
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
