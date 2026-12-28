import React, { useMemo, useState } from 'react';
import {
  Check,
  EyeOff,
  Globe,
  Lock,
  MessageCircle,
  Search,
  Shield,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  StoryPrivacySettings,
  StoryReplySetting,
  StoryVisibility,
} from '../../types/stories';
import { Channel } from '../../types/video';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface StoryPrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
  settings: StoryPrivacySettings;
  channels: Record<string, Channel>;
  onSave: (next: Omit<StoryPrivacySettings, 'uid' | 'updatedAt'>) => Promise<void>;
}

interface UserOption {
  uid: string;
  name: string;
  handle: string;
  avatar: string;
}

const VISIBILITY_OPTIONS: Array<{
  value: StoryVisibility;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    value: 'public',
    label: 'Public',
    desc: 'Anyone on VIO Streaming (except blocked or hidden users).',
    icon: Globe,
  },
  {
    value: 'followers',
    label: 'Followers',
    desc: 'Only accounts following your channel can view your stories.',
    icon: Users,
  },
  {
    value: 'close_friends',
    label: 'Close Friends',
    desc: 'Only people on your private Close Friends list. Nobody else can see the list.',
    icon: Star,
  },
  {
    value: 'private',
    label: 'Only Me',
    desc: 'Completely private. Visible only to your account.',
    icon: Lock,
  },
];

const REPLY_OPTIONS: Array<{
  value: StoryReplySetting;
  label: string;
}> = [
  { value: 'everyone', label: 'Everyone who can view' },
  { value: 'followers', label: 'Followers only' },
  { value: 'off', label: 'Off' },
];

export const StoryPrivacyModal: React.FC<StoryPrivacyModalProps> = ({
  isOpen,
  onClose,
  currentUserId,
  settings,
  channels,
  onSave,
}) => {
  const [defaultVisibility, setDefaultVisibility] = useState<StoryVisibility>(
    settings.defaultVisibility
  );
  const [allowReplies, setAllowReplies] = useState<StoryReplySetting>(settings.allowReplies);
  const [closeFriendsIds, setCloseFriendsIds] = useState<string[]>(settings.closeFriendsIds);
  const [hiddenFromIds, setHiddenFromIds] = useState<string[]>(settings.hiddenFromIds);
  const [activeTab, setActiveTab] = useState<'general' | 'close_friends' | 'hidden'>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    setDefaultVisibility(settings.defaultVisibility);
    setAllowReplies(settings.allowReplies);
    setCloseFriendsIds(settings.closeFriendsIds);
    setHiddenFromIds(settings.hiddenFromIds);
    setError(null);
    setSearchQuery('');
  }, [isOpen, settings]);

  const userOptions = useMemo<UserOption[]>(() => {
    const seen = new Set<string>();
    const list: UserOption[] = [];
    for (const ch of Object.values(channels)) {
      const uid =
        (ch as Channel & { ownerId?: string }).ownerId ||
        (ch.id.startsWith('channel-') ? ch.id.slice('channel-'.length) : '');
      if (!uid || uid === currentUserId || seen.has(uid)) continue;
      seen.add(uid);
      list.push({
        uid,
        name: ch.name || 'Creator',
        handle: ch.handle || '',
        avatar: ch.avatar || DEFAULT_AVATAR_URL,
      });
    }
    const q = searchQuery.trim().toLowerCase();
    return list
      .filter(
        (u) =>
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [channels, currentUserId, searchQuery]);

  if (!isOpen) return null;

  const toggleUid = (list: string[], setter: (v: string[]) => void, uid: string) => {
    if (list.includes(uid)) {
      setter(list.filter((id) => id !== uid));
    } else if (list.length < 500) {
      setter([...list, uid]);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({
        defaultVisibility,
        allowReplies,
        closeFriendsIds,
        hiddenFromIds,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save story privacy settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Story Privacy Settings"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white flex items-center justify-center">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold leading-tight">Story Privacy</h2>
              <p className="text-[11px] text-[var(--ink-medium)]">
                Enforced on the backend via Firestore Security Rules
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy settings"
            className="h-9 w-9 rounded-full flex items-center justify-center hover:bg-[var(--card-hover)] text-[var(--ink-medium)] cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] px-2 pt-1.5 gap-1">
          {[
            { id: 'general' as const, label: 'Controls' },
            { id: 'close_friends' as const, label: `Close Friends (${closeFriendsIds.length})` },
            { id: 'hidden' as const, label: `Hide From (${hiddenFromIds.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-2 px-1 text-[12px] font-semibold border-b-2 transition-colors cursor-pointer truncate ${
                activeTab === tab.id
                  ? 'border-[#155EEF] text-[#155EEF] dark:text-[#00CFE8] dark:border-[#00CFE8]'
                  : 'border-transparent text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {activeTab === 'general' && (
            <>
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">
                  Default Visibility
                </h3>
                <div className="space-y-2">
                  {VISIBILITY_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = defaultVisibility === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDefaultVisibility(opt.value)}
                        className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#155EEF] bg-[#155EEF]/8 dark:border-[#00CFE8] dark:bg-[#00CFE8]/10'
                            : 'border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)]'
                        }`}
                      >
                        <div
                          className={`mt-0.5 h-8 w-8 shrink-0 rounded-full flex items-center justify-center ${
                            opt.value === 'close_friends'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-[var(--card-hover)] text-[var(--ink)]'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold">{opt.label}</div>
                          <div className="text-[11px] text-[var(--ink-medium)] leading-snug mt-0.5">
                            {opt.desc}
                          </div>
                        </div>
                        {active && (
                          <Check className="h-4.5 w-4.5 shrink-0 text-[#155EEF] dark:text-[#00CFE8] mt-1" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)] flex items-center gap-1.5">
                  <MessageCircle className="h-3.5 w-3.5" />
                  Allow Replies
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {REPLY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAllowReplies(opt.value)}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        allowReplies === opt.value
                          ? 'border-[#155EEF] bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white'
                          : 'border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-[11px] text-[var(--ink-medium)] space-y-1 leading-relaxed">
                <p>
                  <strong className="text-[var(--ink)]">Blocked users:</strong> Anyone you block (or who blocks you) in Direct Messages is automatically blocked from viewing, reacting to, or replying to your stories.
                </p>
                <p>
                  <strong className="text-[var(--ink)]">24-hour expiration:</strong> Stories expire strictly 24 hours after posting and stop being readable by other accounts immediately after expiration.
                </p>
              </div>
            </>
          )}

          {(activeTab === 'close_friends' || activeTab === 'hidden') && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--ink-medium)]">
                {activeTab === 'close_friends'
                  ? 'Select people allowed to view your Close Friends stories. This list is strictly private to your account.'
                  : 'Select accounts that will be blocked from viewing any of your new stories. They are never notified.'}
              </p>

              <div className="relative">
                <Search className="h-4 w-4 text-[var(--ink-medium)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search creators..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:border-[#155EEF]"
                />
              </div>

              {userOptions.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--ink-medium)]">
                  No matching creators found.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {userOptions.map((u) => {
                    const isClose = activeTab === 'close_friends';
                    const selected = isClose
                      ? closeFriendsIds.includes(u.uid)
                      : hiddenFromIds.includes(u.uid);
                    return (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() =>
                          toggleUid(
                            isClose ? closeFriendsIds : hiddenFromIds,
                            isClose ? setCloseFriendsIds : setHiddenFromIds,
                            u.uid
                          )
                        }
                        className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                      >
                        <img
                          src={u.avatar}
                          alt={u.name}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-full object-cover bg-[var(--surface)]"
                        />
                        <div className="min-w-0 flex-1 text-left">
                          <div className="text-sm font-semibold truncate">{u.name}</div>
                          {u.handle && (
                            <div className="text-[11px] text-[var(--ink-medium)] truncate">
                              {u.handle}
                            </div>
                          )}
                        </div>
                        <span
                          className={`h-7 w-7 rounded-full flex items-center justify-center border transition-colors ${
                            selected
                              ? isClose
                                ? 'bg-emerald-500 border-emerald-500 text-white'
                                : 'bg-rose-500 border-rose-500 text-white'
                              : 'border-[var(--border-strong)] text-transparent'
                          }`}
                        >
                          {isClose ? (
                            <Star className="h-3.5 w-3.5 fill-current" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-500">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--surface)]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full text-xs font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-10 px-5 rounded-full text-xs font-bold text-white bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Privacy'}
          </button>
        </div>
      </div>
    </div>
  );
};
