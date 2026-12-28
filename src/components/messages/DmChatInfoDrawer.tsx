import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flag,
  Palette,
  Phone,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  User as UserIcon,
  UserMinus,
  Users,
  Video,
} from 'lucide-react';
import { CallMode } from '../../types/calls';
import { DmMessage, DmParticipantProfile } from '../../types/messages';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';
import {
  DM_CHAT_THEMES,
  DisappearingMode,
  DmChatThemeId,
} from './dmUiHelpers';
import { DmSharedMediaPanel } from './DmSharedMediaPanel';

interface DmChatInfoDrawerProps {
  open: boolean;
  onClose: () => void;
  participant: DmParticipantProfile;
  peerOnline: boolean;
  peerStatusText: string;
  isMuted: boolean;
  isRestricted: boolean;
  isBlocked: boolean;
  canCall: boolean;
  themeId: DmChatThemeId;
  disappearingMode: DisappearingMode;
  messages: DmMessage[];
  onSelectTheme: (themeId: DmChatThemeId) => void;
  onSelectDisappearing: (mode: DisappearingMode) => void;
  onViewProfile: () => void;
  onStartSearch: () => void;
  onToggleMute: () => void;
  onOpenPrivacyControls: () => void;
  onRequestRestrict: () => void;
  onRequestBlock: () => void;
  onRequestReport: () => void;
  onRequestDeleteConversation: () => void;
  onStartCall?: (mode: CallMode) => void;
  onOpenImage: (url: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
}

export const DmChatInfoDrawer: React.FC<DmChatInfoDrawerProps> = ({
  open,
  onClose,
  participant,
  peerOnline,
  peerStatusText,
  isMuted,
  isRestricted,
  isBlocked,
  canCall,
  themeId,
  disappearingMode,
  messages,
  onSelectTheme,
  onSelectDisappearing,
  onViewProfile,
  onStartSearch,
  onToggleMute,
  onOpenPrivacyControls,
  onRequestRestrict,
  onRequestBlock,
  onRequestReport,
  onRequestDeleteConversation,
  onStartCall,
  onOpenImage,
  onPlayVideo,
  onPlayReel,
}) => {
  const [showThemes, setShowThemes] = useState(false);
  const [showDisappearing, setShowDisappearing] = useState(false);
  const [pendingDisappearing, setPendingDisappearing] = useState<'24h' | '7d' | null>(null);
  const [showGroupNotice, setShowGroupNotice] = useState(false);

  if (!open) return null;

  const disappearingLabel =
    disappearingMode === '24h'
      ? '24 hours'
      : disappearingMode === '7d'
      ? '7 days'
      : 'Off';

  return (
    <div
      className="fixed inset-0 z-[72] flex justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Chat details for ${participant.name}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[var(--bg)] border-l border-[var(--border-subtle)] flex flex-col shadow-2xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-3 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat info"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="font-display text-sm font-bold text-[var(--ink)]">Chat Details</span>
          <div className="w-9" />
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
          {/* Hero profile */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="relative">
              <div className="rounded-full p-[3px] bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8]">
                <img
                  src={participant.avatar || DEFAULT_AVATAR_URL}
                  alt={participant.name}
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 rounded-full object-cover bg-[var(--thumb-bg)] ring-2 ring-[var(--bg)]"
                />
              </div>
              {peerOnline && !isBlocked && (
                <span className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-emerald-500 ring-2 ring-[var(--bg)]" />
              )}
            </div>

            <div>
              <div className="flex items-center justify-center gap-1.5">
                <h2 className="font-display text-lg font-extrabold text-[var(--ink)]">
                  {participant.name}
                </h2>
                {participant.verified && <CheckCircle2 className="h-4 w-4 text-[#00CFE8]" />}
              </div>
              {participant.handle && (
                <p className="text-xs font-medium text-[var(--ink-medium)]">{participant.handle}</p>
              )}
              {peerStatusText && !isBlocked && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                  {peerStatusText}
                </p>
              )}
              {isBlocked && (
                <p className="text-[11px] text-rose-500 font-semibold mt-0.5">Blocked</p>
              )}
              {isRestricted && !isBlocked && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                  Restricted (private)
                </p>
              )}
            </div>

            {participant.channelId && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewProfile();
                }}
                className="mt-1 rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] hover:bg-[var(--card-hover)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors cursor-pointer"
              >
                View Profile
              </button>
            )}
          </div>

          {/* Quick Actions row (Instagram style) */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <button
              type="button"
              disabled={!participant.channelId}
              onClick={() => {
                onClose();
                onViewProfile();
              }}
              className="flex flex-col items-center gap-1.5 rounded-2xl py-2.5 hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                <UserIcon className="h-4.5 w-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-[var(--ink)]">Profile</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onStartSearch();
              }}
              className="flex flex-col items-center gap-1.5 rounded-2xl py-2.5 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                <Search className="h-4.5 w-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-[var(--ink)]">Search</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              className="flex flex-col items-center gap-1.5 rounded-2xl py-2.5 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full ${
                  isMuted
                    ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                {isMuted ? <BellOff className="h-4.5 w-4.5" /> : <Bell className="h-4.5 w-4.5" />}
              </span>
              <span className="text-[11px] font-semibold text-[var(--ink)]">
                {isMuted ? 'Unmute' : 'Mute'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenPrivacyControls}
              className="flex flex-col items-center gap-1.5 rounded-2xl py-2.5 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                <SlidersHorizontal className="h-4.5 w-4.5" />
              </span>
              <span className="text-[11px] font-semibold text-[var(--ink)]">Options</span>
            </button>
          </div>

          {/* Direct call buttons inside info drawer */}
          {canCall && onStartCall && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartCall('audio');
                }}
                className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)] py-2.5 text-xs font-bold text-[var(--ink)] cursor-pointer"
              >
                <Phone className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                Audio Call
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartCall('video');
                }}
                className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                <Video className="h-4 w-4" />
                Video Call
              </button>
            </div>
          )}

          {/* Customization & Chat Settings */}
          <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden divide-y divide-[var(--border-subtle)]">
            {/* Theme */}
            <div>
              <button
                type="button"
                onClick={() => setShowThemes((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white">
                    <Palette className="h-4 w-4" />
                  </span>
                  <div className="text-left min-w-0">
                    <div className="text-xs font-bold text-[var(--ink)]">Theme</div>
                    <div className="text-[11px] text-[var(--ink-medium)] truncate">
                      {DM_CHAT_THEMES.find((t) => t.id === themeId)?.name || 'VIO Classic'}
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-[var(--ink-medium)] transition-transform ${
                    showThemes ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showThemes && (
                <div className="px-4 pb-3.5 pt-1 space-y-1.5">
                  {DM_CHAT_THEMES.map((theme) => {
                    const selected = theme.id === themeId;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onSelectTheme(theme.id)}
                        className={`w-full flex items-center justify-between rounded-2xl px-3 py-2 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#155EEF]/10 ring-1 ring-[#155EEF]/40'
                            : 'hover:bg-[var(--card-hover)]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className="h-7 w-7 rounded-full shrink-0 shadow-sm"
                            style={{ background: theme.swatchStyle }}
                          />
                          <div>
                            <div className="text-xs font-bold text-[var(--ink)]">{theme.name}</div>
                            <div className="text-[10px] text-[var(--ink-medium)]">
                              {theme.description}
                            </div>
                          </div>
                        </div>
                        {selected && <Check className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />}
                      </button>
                    );
                  })}
                  <p className="text-[10px] text-[var(--ink-medium)] px-1 pt-1">
                    Saved locally on this device for your view of this conversation.
                  </p>
                </div>
              )}
            </div>

            {/* Disappearing Messages */}
            <div>
              <button
                type="button"
                onClick={() => setShowDisappearing((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[#713BFF] dark:text-[#00CFE8]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <div className="text-left min-w-0">
                    <div className="text-xs font-bold text-[var(--ink)]">Disappearing messages</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">{disappearingLabel}</div>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-[var(--ink-medium)] transition-transform ${
                    showDisappearing ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showDisappearing && (
                <div className="px-4 pb-3.5 pt-1 space-y-2.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'off', label: 'Off' },
                        { id: '24h', label: '24 hours' },
                        { id: '7d', label: '7 days' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          if (opt.id === 'off') {
                            setPendingDisappearing(null);
                            onSelectDisappearing('off');
                          } else if (disappearingMode !== opt.id) {
                            setPendingDisappearing(opt.id);
                          }
                        }}
                        className={`rounded-xl py-2 text-xs font-semibold cursor-pointer ${
                          disappearingMode === opt.id
                            ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white'
                            : pendingDisappearing === opt.id
                            ? 'bg-[#713BFF]/15 text-[#713BFF] dark:text-[#00CFE8] ring-1 ring-[#713BFF]/40'
                            : 'bg-[var(--surface-elevated)] text-[var(--ink-medium)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {pendingDisappearing && (
                    <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2 text-[11px] text-[var(--ink)] leading-relaxed">
                      <div className="flex items-start gap-2 font-bold text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>Before enabling {pendingDisappearing === '24h' ? '24 hours' : '7 days'}</span>
                      </div>
                      <p className="text-[var(--ink-medium)]">
                        This is currently a <strong>local preview preference only</strong>. Messages
                        are <strong>not</strong> automatically deleted from Firestore or backups,
                        and the other participant may still keep or screenshot them.
                      </p>
                      <div className="flex justify-end gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setPendingDisappearing(null)}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = pendingDisappearing;
                            setPendingDisappearing(null);
                            onSelectDisappearing(next);
                          }}
                          className="rounded-lg bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                        >
                          Enable preview
                        </button>
                      </div>
                    </div>
                  )}
                  <p className="text-[10px] text-[var(--ink-medium)] leading-relaxed">
                    Device preference preview only. Server-side automatic expiration and backup
                    purging are not enabled. Use Unsend to remove your message text for both people.
                  </p>
                </div>
              )}
            </div>

            {/* Chat Controls */}
            <button
              type="button"
              onClick={onOpenPrivacyControls}
              className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[#155EEF] dark:text-[#00CFE8]">
                  <Shield className="h-4 w-4" />
                </span>
                <div className="text-left min-w-0">
                  <div className="text-xs font-bold text-[var(--ink)]">Chat controls & receipts</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">
                    Activity status, read receipts, requests
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[var(--ink-medium)]" />
            </button>

            {/* Create Group Chat (honest gating) */}
            <div>
              <button
                type="button"
                onClick={() => setShowGroupNotice((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-[var(--ink-medium)]">
                    <Users className="h-4 w-4" />
                  </span>
                  <div className="text-left min-w-0">
                    <div className="text-xs font-bold text-[var(--ink)]">Create group chat</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">
                      Coming soon for multi-user threads
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-[var(--ink-medium)] transition-transform ${
                    showGroupNotice ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showGroupNotice && (
                <div className="px-4 pb-3.5 text-[11px] text-[var(--ink-medium)] leading-relaxed">
                  VIO Direct Messages currently supports private 1-to-1 conversations backed by
                  strict two-participant Firestore security rules. Multi-person group chats will
                  be enabled once group schema rules are deployed.
                </div>
              )}
            </div>
          </div>

          {/* Privacy & Safety */}
          <div className="space-y-2">
            <h3 className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
              Privacy & Safety
            </h3>
            <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden divide-y divide-[var(--border-subtle)]">
              <button
                type="button"
                onClick={onRequestRestrict}
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-xs font-bold text-[var(--ink)]">
                  <UserMinus className="h-4 w-4 text-amber-500" />
                  {isRestricted ? 'Unrestrict' : 'Restrict'} {participant.name}
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--ink-medium)]" />
              </button>

              <button
                type="button"
                onClick={onRequestBlock}
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-xs font-bold text-rose-500">
                  <Ban className="h-4 w-4" />
                  {isBlocked ? 'Unblock' : 'Block'} {participant.name}
                </span>
                <ChevronRight className="h-4 w-4 text-rose-400" />
              </button>

              <button
                type="button"
                onClick={onRequestReport}
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-amber-500/10 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-xs font-bold text-amber-600 dark:text-amber-400">
                  <Flag className="h-4 w-4" />
                  Report conversation or user
                </span>
                <ChevronRight className="h-4 w-4 text-amber-500" />
              </button>

              <button
                type="button"
                onClick={onRequestDeleteConversation}
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-xs font-bold text-rose-500">
                  <Trash2 className="h-4 w-4" />
                  Delete conversation for me
                </span>
                <ChevronRight className="h-4 w-4 text-rose-400" />
              </button>
            </div>
            <p className="px-1 text-[10px] text-[var(--ink-medium)] leading-relaxed">
              Deleting hides this chat from your inbox only and does not delete the other
              person&apos;s copy. Messages are secured by participant-only rules over TLS, not
              end-to-end encryption.
            </p>
          </div>

          {/* Shared Media */}
          <div className="space-y-2">
            <h3 className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
              Shared Media
            </h3>
            <DmSharedMediaPanel
              messages={messages}
              onOpenImage={onOpenImage}
              onPlayVideo={(id) => {
                onClose();
                onPlayVideo(id);
              }}
              onPlayReel={(id) => {
                onClose();
                onPlayReel(id);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
