import React from 'react';
import {
  Ban,
  CheckCircle2,
  Eye,
  Lock,
  MessageSquare,
  Shield,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { DmMessageRequestSetting, DmPresenceSettings } from '../../types/messages';

interface DmPrivacyModalProps {
  open: boolean;
  draft: DmPresenceSettings | null;
  blockedCount: number;
  restrictedCount: number;
  saving: boolean;
  onChange: (next: DmPresenceSettings) => void;
  onClose: () => void;
  onSave: () => void;
}

interface SwitchRowProps {
  title: string;
  description: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}

const SwitchRow: React.FC<SwitchRowProps> = ({ title, description, checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onToggle(!checked)}
    className="w-full flex items-center justify-between gap-4 py-3 text-left cursor-pointer group"
  >
    <div className="min-w-0">
      <div className="text-sm font-semibold text-[var(--ink)]">{title}</div>
      <div className="text-xs text-[var(--ink-medium)] leading-snug mt-0.5">{description}</div>
    </div>
    <span
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked
          ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF]'
          : 'bg-[var(--ink-faint)]'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
        }`}
      />
    </span>
  </button>
);

const AUDIENCE_OPTIONS: readonly { value: DmMessageRequestSetting; label: string; hint: string }[] = [
  { value: 'everyone', label: 'Everyone', hint: 'Anyone on VIO' },
  { value: 'following', label: 'Followers', hint: 'Only people you follow' },
  { value: 'none', label: 'Nobody', hint: 'Block new requests' },
];

export const DmPrivacyModal: React.FC<DmPrivacyModalProps> = ({
  open,
  draft,
  blockedCount,
  restrictedCount,
  saving,
  onChange,
  onClose,
  onSave,
}) => {
  if (!open || !draft) return null;

  const showOnline = draft.showOnlineStatus !== false && draft.showActivityStatus !== false;
  const showLastActive = draft.showLastActive !== false && draft.showActivityStatus !== false;
  const showTyping = draft.showTypingIndicators !== false;
  const allowUnknown = draft.allowUnknownRequests !== false;
  const groupInvites: DmMessageRequestSetting = draft.allowGroupInvites || 'everyone';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Advanced DM Privacy Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white shadow-sm">
              <Shield className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-[var(--ink)] truncate">
                Privacy &amp; Safety
              </h3>
              <p className="text-[11px] text-[var(--ink-medium)] truncate">
                Saved to your account across devices
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy settings"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* A. Message Privacy */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ink-medium)]">
                Message Privacy
              </h4>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-4">
              <div className="space-y-2">
                <div className="text-sm font-semibold text-[var(--ink)]">Who can message me</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {AUDIENCE_OPTIONS.map((opt) => {
                    const active = draft.allowMessageRequests === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onChange({ ...draft, allowMessageRequests: opt.value })
                        }
                        className={`rounded-xl border px-2 py-2 text-center transition-all cursor-pointer ${
                          active
                            ? 'border-[#155EEF] bg-gradient-to-r from-[#155EEF]/15 to-[#713BFF]/15 text-[#155EEF] dark:text-[#00CFE8] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
                        }`}
                      >
                        <div className="text-xs">{opt.label}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[var(--ink-medium)]">
                  {draft.allowMessageRequests === 'everyone'
                    ? 'Anyone on VIO can start a new chat. People you do not follow land in Requests.'
                    : draft.allowMessageRequests === 'following'
                    ? 'Only creators and accounts you follow can start a new chat with you.'
                    : 'Blocks all new incoming message requests. Existing chats still work.'}
                </p>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-1">
                <SwitchRow
                  title="Allow requests from unknown users"
                  description="Let people outside your follows send a message request for you to review."
                  checked={allowUnknown && draft.allowMessageRequests !== 'none'}
                  onToggle={(next) => onChange({ ...draft, allowUnknownRequests: next })}
                />
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
                    <Users className="h-3.5 w-3.5 text-[var(--ink-medium)]" />
                    Who can add me to group chats
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {AUDIENCE_OPTIONS.map((opt) => {
                    const active = groupInvites === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChange({ ...draft, allowGroupInvites: opt.value })}
                        className={`rounded-xl border px-2 py-2 text-center transition-all cursor-pointer ${
                          active
                            ? 'border-[#713BFF] bg-[#713BFF]/12 text-[#713BFF] dark:text-[#00CFE8] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
                        }`}
                      >
                        <div className="text-xs">{opt.label}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[var(--ink-medium)]">
                  Saved to your account now. Group chats are coming soon and will honor this preference.
                </p>
              </div>
            </div>
          </section>

          {/* B. Online Privacy */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#713BFF] dark:text-[#00CFE8]" />
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ink-medium)]">
                Online Privacy
              </h4>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-4 divide-y divide-[var(--border-subtle)]">
              <SwitchRow
                title="Show online status"
                description="Let others see a green dot when you are active right now."
                checked={showOnline}
                onToggle={(next) =>
                  onChange({
                    ...draft,
                    showOnlineStatus: next,
                    showActivityStatus: next || showLastActive,
                  })
                }
              />
              <SwitchRow
                title="Show last active status"
                description="Share when you were last seen after going offline."
                checked={showLastActive}
                onToggle={(next) =>
                  onChange({
                    ...draft,
                    showLastActive: next,
                    showActivityStatus: showOnline || next,
                  })
                }
              />
              <SwitchRow
                title="Typing indicators"
                description="Show &ldquo;Typing...&rdquo; when composing a reply in a conversation."
                checked={showTyping}
                onToggle={(next) =>
                  onChange({ ...draft, showTypingIndicators: next })
                }
              />
              <SwitchRow
                title="Read receipts (Seen)"
                description="Let others see when you have opened and read their messages."
                checked={draft.showReadReceipts}
                onToggle={(next) =>
                  onChange({ ...draft, showReadReceipts: next })
                }
              />
              <SwitchRow
                title="Message notifications"
                description="Show live in-app banners when new direct messages arrive."
                checked={draft.dmNotificationsEnabled}
                onToggle={(next) =>
                  onChange({ ...draft, dmNotificationsEnabled: next })
                }
              />
            </div>
          </section>

          {/* C. Safety summary & Data Protection */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#00CFE8]" />
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ink-medium)]">
                Security &amp; Data Protection
              </h4>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3.5 py-3 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-rose-500">
                  <Ban className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[var(--ink)]">{blockedCount}</div>
                  <div className="text-[11px] text-[var(--ink-medium)] truncate">Blocked users</div>
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3.5 py-3 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/12 text-amber-500">
                  <UserMinus className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[var(--ink)]">{restrictedCount}</div>
                  <div className="text-[11px] text-[var(--ink-medium)] truncate">Restricted (private)</div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#155EEF]/20 bg-[#155EEF]/6 dark:bg-[#155EEF]/10 p-3.5 space-y-2 text-xs text-[var(--ink-medium)] leading-relaxed">
              <div className="flex items-start gap-2 text-[var(--ink)] font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
                <span>Participant-only backend access</span>
              </div>
              <p>
                Private conversations, messages, and media paths are restricted to authenticated
                participants by Firestore and Storage security rules. Block lists are enforced on
                the backend, and your restricted list is stored in an owner-only private document.
              </p>
              <p className="text-[11px] text-[var(--ink-medium)]">
                Messages travel over HTTPS/TLS but are <strong>not end-to-end encrypted</strong>.
                Do not share passwords or sensitive financial credentials in chat.
              </p>
            </div>
          </section>
        </div>

        {/* Sticky footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)] px-4 py-2 text-xs font-semibold text-[var(--ink)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-5 py-2 text-xs font-bold text-white shadow-sm cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};
