import React, { useEffect, useState, useMemo } from 'react';
import { X, Search, Send, CheckCircle2, Loader2, Film, Sparkles } from 'lucide-react';
import {
  DmConversation,
  DmDirectoryUser,
  DmParticipantProfile,
  DmSharedContent,
} from '../../types/messages';
import {
  fetchMessageableUsers,
  getOrCreateConversation,
  getParticipantOtherThan,
  sendDmMessage,
} from '../../services/dmService';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface ShareToDmModalProps {
  isOpen: boolean;
  onClose: () => void;
  content: DmSharedContent | null;
  currentUser: DmParticipantProfile | null;
  conversations: DmConversation[];
  blockedUserIds: Set<string>;
  onOpenAuth: () => void;
  onShared?: (conversationId: string, recipientName: string) => void;
}

export const ShareToDmModal: React.FC<ShareToDmModalProps> = ({
  isOpen,
  onClose,
  content,
  currentUser,
  conversations,
  blockedUserIds,
  onOpenAuth,
  onShared,
}) => {
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [directory, setDirectory] = useState<DmDirectoryUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [sendingUid, setSendingUid] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !currentUser?.uid) return;
    let active = true;
    setLoadingUsers(true);
    setError(null);
    fetchMessageableUsers(currentUser.uid, '')
      .then((users) => {
        if (active) setDirectory(users);
      })
      .finally(() => {
        if (active) setLoadingUsers(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, currentUser?.uid]);

  useEffect(() => {
    if (!isOpen) {
      setSearch('');
      setNote('');
      setSentTo({});
      setError(null);
    }
  }, [isOpen]);

  const candidates = useMemo(() => {
    if (!currentUser) return [];
    const seen = new Set<string>();
    const list: Array<{ profile: DmParticipantProfile; existingConv?: DmConversation }> = [];

    for (const conv of conversations) {
      const other = getParticipantOtherThan(conv, currentUser.uid);
      if (!other || seen.has(other.uid) || blockedUserIds.has(other.uid)) continue;
      seen.add(other.uid);
      list.push({ profile: other, existingConv: conv });
    }
    for (const u of directory) {
      if (seen.has(u.uid) || blockedUserIds.has(u.uid)) continue;
      seen.add(u.uid);
      list.push({
        profile: {
          uid: u.uid,
          channelId: u.channelId,
          name: u.name,
          handle: u.handle,
          avatar: u.avatar,
          verified: u.verified,
        },
      });
    }
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      ({ profile }) =>
        profile.name.toLowerCase().includes(q) || profile.handle.toLowerCase().includes(q)
    );
  }, [conversations, directory, currentUser, search, blockedUserIds]);

  if (!isOpen || !content) return null;

  const handleSend = async (target: { profile: DmParticipantProfile; existingConv?: DmConversation }) => {
    if (!currentUser?.uid) {
      onClose();
      onOpenAuth();
      return;
    }
    setSendingUid(target.profile.uid);
    setError(null);
    try {
      const conv =
        target.existingConv ||
        (await getOrCreateConversation({
          sender: currentUser,
          recipient: target.profile,
        }));
      await sendDmMessage({
        conversation: conv,
        senderId: currentUser.uid,
        type: content.kind === 'reel' ? 'reel_share' : 'video_share',
        text: note.trim(),
        sharedContent: content,
        clientId: `share_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      });
      setSentTo((prev) => ({ ...prev, [target.profile.uid]: true }));
      onShared?.(conv.id, target.profile.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message. Please try again.');
    } finally {
      setSendingUid(null);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Send in VIO Messages"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="font-display text-base font-bold">Send in Direct Messages</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shared content preview */}
        <div className="px-5 pt-4 flex items-center gap-3">
          <div className="relative h-14 w-20 shrink-0 rounded-xl overflow-hidden bg-[var(--thumb-bg)]">
            {content.poster ? (
              <img src={content.poster} alt={content.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--ink-medium)]">
                {content.kind === 'reel' ? <Sparkles className="h-5 w-5" /> : <Film className="h-5 w-5" />}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#155EEF] dark:text-[#00CFE8]">
              VIO {content.kind === 'reel' ? 'Reel' : 'Video'}
            </div>
            <div className="text-sm font-semibold truncate">{content.title}</div>
            <div className="text-xs text-[var(--ink-medium)] truncate">{content.channelName}</div>
          </div>
        </div>

        {!currentUser ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm text-[var(--ink-medium)]">
              Sign in to share videos and Reels directly with other VIO users.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Sign in
            </button>
          </div>
        ) : (
          <>
            <div className="px-5 pt-3 space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search creators or chats..."
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-9 pr-3 text-sm focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={240}
                placeholder="Write an optional message..."
                className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs focus:border-[#155EEF] focus:outline-none"
              />
              {error && <p className="text-xs text-rose-500">{error}</p>}
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1 min-h-[180px]">
              {loadingUsers && candidates.length === 0 ? (
                <div className="flex items-center justify-center py-10 text-sm text-[var(--ink-medium)] gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading users...
                </div>
              ) : candidates.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--ink-medium)]">
                  No matching users found.
                </div>
              ) : (
                candidates.map((target) => {
                  const isSent = sentTo[target.profile.uid];
                  const isBusy = sendingUid === target.profile.uid;
                  return (
                    <div
                      key={target.profile.uid}
                      className="flex items-center justify-between gap-3 rounded-2xl px-2.5 py-2 hover:bg-[var(--card-hover)] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={target.profile.avatar || DEFAULT_AVATAR_URL}
                          alt={target.profile.name}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-full object-cover shrink-0 bg-[var(--thumb-bg)]"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-sm font-semibold truncate">
                            <span className="truncate">{target.profile.name}</span>
                            {target.profile.verified && (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00CFE8]" />
                            )}
                          </div>
                          {target.profile.handle && (
                            <div className="text-xs text-[var(--ink-medium)] truncate">
                              {target.profile.handle}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isSent || isBusy}
                        onClick={() => void handleSend(target)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-all cursor-pointer disabled:cursor-default ${
                          isSent
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white hover:brightness-110'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isSent ? (
                          <span>Sent</span>
                        ) : (
                          <>
                            <Send className="h-3 w-3" />
                            <span>Send</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
