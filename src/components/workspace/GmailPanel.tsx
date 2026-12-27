import React, { useState, useEffect, useCallback } from 'react';
import {
  Inbox,
  Send,
  Star,
  FileEdit,
  Trash2,
  RefreshCw,
  Search,
  Mail,
  MailOpen,
  Reply,
  RotateCcw,
  Plus,
  Tag,
  X,
  AlertCircle,
  Loader2,
  ChevronLeft,
} from 'lucide-react';
import {
  GmailDraftSummary,
  GmailLabel,
  GmailMessage,
  GmailProfile,
  createGmailDraft,
  createGmailLabel,
  deleteGmailLabel,
  deleteGmailMessagePermanently,
  fetchGmailLabels,
  fetchGmailProfile,
  getGmailMessage,
  listGmailDrafts,
  listGmailMessages,
  modifyGmailMessage,
  sendGmailMessage,
  trashGmailMessage,
  untrashGmailMessage,
} from '../../services/gmailService';
import { WorkspaceApiError } from '../../services/googleWorkspaceAuth';
import { ConfirmDialogState } from './WorkspaceConfirmModal';

interface GmailPanelProps {
  accessToken: string;
  onAuthExpired: () => void;
  requestConfirm: (dialog: ConfirmDialogState) => void;
  onNotice: (message: string, tone?: 'success' | 'error') => void;
}

type MailboxView = 'INBOX' | 'STARRED' | 'SENT' | 'DRAFTS' | 'TRASH' | string;

function formatShortDate(raw: string, internalDate?: string): string {
  const ts = internalDate ? Number(internalDate) : Date.parse(raw);
  if (!ts || Number.isNaN(ts)) return raw || '';
  const date = new Date(ts);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const GmailPanel: React.FC<GmailPanelProps> = ({
  accessToken,
  onAuthExpired,
  requestConfirm,
  onNotice,
}) => {
  const [profile, setProfile] = useState<GmailProfile | null>(null);
  const [labels, setLabels] = useState<GmailLabel[]>([]);
  const [activeView, setActiveView] = useState<MailboxView>('INBOX');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [messages, setMessages] = useState<GmailMessage[]>([]);
  const [drafts, setDrafts] = useState<GmailDraftSummary[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessage | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  const [newLabelOpen, setNewLabelOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof WorkspaceApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      const msg = err instanceof Error && err.message ? err.message : fallback;
      setError(msg);
    },
    [onAuthExpired]
  );

  const loadMeta = useCallback(async () => {
    try {
      const [prof, lbls] = await Promise.all([
        fetchGmailProfile(accessToken),
        fetchGmailLabels(accessToken),
      ]);
      setProfile(prof);
      setLabels(lbls.filter((l) => l.type === 'user'));
    } catch (err) {
      handleApiError(err, 'Could not load Gmail profile.');
    }
  }, [accessToken, handleApiError]);

  const loadMailbox = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      if (activeView === 'DRAFTS') {
        const draftItems = await listGmailDrafts(accessToken, 25);
        setDrafts(draftItems);
        setMessages([]);
      } else {
        const res = await listGmailMessages(accessToken, {
          labelId: activeView,
          query: appliedQuery,
          maxResults: 25,
        });
        setMessages(res.messages);
        setDrafts([]);
      }
    } catch (err) {
      handleApiError(err, 'Could not load Gmail messages.');
    } finally {
      setLoadingList(false);
    }
  }, [accessToken, activeView, appliedQuery, handleApiError]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadMailbox();
  }, [loadMailbox]);

  const openMessage = async (msg: GmailMessage) => {
    setSelectedMessage(msg);
    setLoadingMessage(true);
    try {
      const full = await getGmailMessage(accessToken, msg.id);
      setSelectedMessage(full);
    } catch (err) {
      handleApiError(err, 'Could not load full message.');
    } finally {
      setLoadingMessage(false);
    }
  };

  const handleReply = (msg: GmailMessage) => {
    const replyToMatch = msg.from.match(/<([^>]+)>/);
    setComposeTo(replyToMatch ? replyToMatch[1] : msg.from);
    setComposeSubject(msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`);
    setComposeBody(`\n\n--- On ${msg.date}, ${msg.from} wrote ---\n${msg.bodyText}`);
    setComposeOpen(true);
  };

  const triggerSendEmail = () => {
    if (!composeTo.trim()) {
      onNotice('Please enter a recipient email address.', 'error');
      return;
    }
    requestConfirm({
      title: 'Send this email?',
      description: 'This message will be sent from your Gmail account immediately.',
      confirmLabel: 'Send email',
      details: [`To: ${composeTo.trim()}`, `Subject: ${composeSubject.trim() || '(No subject)'}`],
      onConfirm: async () => {
        await sendGmailMessage(accessToken, {
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          body: composeBody,
        });
        setComposeOpen(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        onNotice('Email sent via Gmail.', 'success');
        void loadMailbox();
      },
    });
  };

  const triggerSaveDraft = () => {
    requestConfirm({
      title: 'Save email draft?',
      description: 'This will create a new draft in your Gmail account.',
      confirmLabel: 'Save draft',
      details: [
        `To: ${composeTo.trim() || '(No recipient)'}`,
        `Subject: ${composeSubject.trim() || '(No subject)'}`,
      ],
      onConfirm: async () => {
        await createGmailDraft(accessToken, {
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          body: composeBody,
        });
        setComposeOpen(false);
        onNotice('Draft saved in Gmail.', 'success');
        if (activeView === 'DRAFTS') void loadMailbox();
      },
    });
  };

  const triggerToggleUnread = (msg: GmailMessage) => {
    const markRead = msg.isUnread;
    requestConfirm({
      title: markRead ? 'Mark message as read?' : 'Mark message as unread?',
      description: `Update the read status of "${msg.subject}" in Gmail.`,
      confirmLabel: markRead ? 'Mark read' : 'Mark unread',
      onConfirm: async () => {
        await modifyGmailMessage(accessToken, msg.id, {
          addLabelIds: markRead ? [] : ['UNREAD'],
          removeLabelIds: markRead ? ['UNREAD'] : [],
        });
        onNotice(markRead ? 'Marked as read.' : 'Marked as unread.', 'success');
        setSelectedMessage((prev) =>
          prev?.id === msg.id ? { ...prev, isUnread: !markRead } : prev
        );
        void loadMailbox();
      },
    });
  };

  const triggerToggleStar = (msg: GmailMessage) => {
    const nextStar = !msg.isStarred;
    requestConfirm({
      title: nextStar ? 'Star this email?' : 'Remove star from this email?',
      description: `Update starred label for "${msg.subject}".`,
      confirmLabel: nextStar ? 'Add star' : 'Remove star',
      onConfirm: async () => {
        await modifyGmailMessage(accessToken, msg.id, {
          addLabelIds: nextStar ? ['STARRED'] : [],
          removeLabelIds: nextStar ? [] : ['STARRED'],
        });
        onNotice(nextStar ? 'Email starred.' : 'Star removed.', 'success');
        setSelectedMessage((prev) =>
          prev?.id === msg.id ? { ...prev, isStarred: nextStar } : prev
        );
        void loadMailbox();
      },
    });
  };

  const triggerTrashOrRestore = (msg: GmailMessage) => {
    const isTrashed = msg.isTrashed || activeView === 'TRASH';
    requestConfirm({
      title: isTrashed ? 'Restore email from Trash?' : 'Move email to Trash?',
      description: isTrashed
        ? `"${msg.subject}" will be restored from your Gmail Trash.`
        : `"${msg.subject}" will be moved to your Gmail Trash.`,
      confirmLabel: isTrashed ? 'Restore' : 'Move to Trash',
      tone: isTrashed ? 'primary' : 'danger',
      onConfirm: async () => {
        if (isTrashed) {
          await untrashGmailMessage(accessToken, msg.id);
          onNotice('Email restored from Trash.', 'success');
        } else {
          await trashGmailMessage(accessToken, msg.id);
          onNotice('Email moved to Trash.', 'success');
        }
        setSelectedMessage(null);
        void loadMailbox();
      },
    });
  };

  const triggerDeletePermanently = (msg: GmailMessage) => {
    requestConfirm({
      title: 'Permanently delete this email?',
      description:
        'This email will be permanently removed from your Gmail account and cannot be recovered.',
      confirmLabel: 'Delete forever',
      tone: 'danger',
      details: [`From: ${msg.from}`, `Subject: ${msg.subject}`],
      onConfirm: async () => {
        await deleteGmailMessagePermanently(accessToken, msg.id);
        setSelectedMessage(null);
        onNotice('Email permanently deleted.', 'success');
        void loadMailbox();
      },
    });
  };

  const triggerCreateLabel = () => {
    if (!newLabelName.trim()) return;
    const trimmed = newLabelName.trim();
    requestConfirm({
      title: `Create Gmail label "${trimmed}"?`,
      description: 'This adds a new label to your Gmail account.',
      confirmLabel: 'Create label',
      onConfirm: async () => {
        await createGmailLabel(accessToken, trimmed);
        setNewLabelName('');
        setNewLabelOpen(false);
        onNotice(`Label "${trimmed}" created.`, 'success');
        void loadMeta();
      },
    });
  };

  const triggerDeleteLabel = (label: GmailLabel) => {
    requestConfirm({
      title: `Delete label "${label.name}"?`,
      description: 'Emails with this label will not be deleted, only the label itself.',
      confirmLabel: 'Delete label',
      tone: 'danger',
      onConfirm: async () => {
        await deleteGmailLabel(accessToken, label.id);
        if (activeView === label.id) setActiveView('INBOX');
        onNotice(`Label "${label.name}" deleted.`, 'success');
        void loadMeta();
      },
    });
  };

  const folderTabs: Array<{ id: MailboxView; label: string; icon: React.ReactNode }> = [
    { id: 'INBOX', label: 'Inbox', icon: <Inbox className="h-4 w-4" /> },
    { id: 'STARRED', label: 'Starred', icon: <Star className="h-4 w-4" /> },
    { id: 'SENT', label: 'Sent', icon: <Send className="h-4 w-4" /> },
    { id: 'DRAFTS', label: 'Drafts', icon: <FileEdit className="h-4 w-4" /> },
    { id: 'TRASH', label: 'Trash', icon: <Trash2 className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Top toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput);
            setSelectedMessage(null);
          }}
          className="relative flex-1 max-w-xl"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search Gmail (e.g. from:name, subject:video)..."
            className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-9 pr-9 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedQuery('');
              }}
              aria-label="Clear Gmail search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </form>

        <div className="flex items-center gap-2">
          {profile && (
            <span className="hidden lg:inline text-xs text-[var(--ink-medium)] pr-1">
              {profile.messagesTotal.toLocaleString()} messages
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              void loadMeta();
              void loadMailbox();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setComposeTo('');
              setComposeSubject('');
              setComposeBody('');
              setComposeOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-4 py-2 text-xs font-semibold text-white shadow-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Compose</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-600 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <button
            type="button"
            onClick={() => void loadMailbox()}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-4">
        {/* Folders & labels */}
        <div className="space-y-4">
          <div className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {folderTabs.map((tab) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveView(tab.id);
                    setSelectedMessage(null);
                  }}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                      : 'text-[var(--ink)]/85 hover:bg-[var(--card-hover)]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1.5">
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-semibold text-[var(--ink-medium)]">Labels</span>
              <button
                type="button"
                onClick={() => setNewLabelOpen((prev) => !prev)}
                aria-label="Create label"
                className="rounded-md p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {newLabelOpen && (
              <div className="flex gap-1.5 px-1">
                <input
                  type="text"
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder="Label name"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--ink-faint)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={triggerCreateLabel}
                  className="rounded-lg bg-[#155EEF] px-2 py-1 text-xs font-semibold text-white cursor-pointer"
                >
                  Add
                </button>
              </div>
            )}
            {labels.length === 0 ? (
              <p className="px-2 text-xs text-[var(--ink-medium)]">No custom labels</p>
            ) : (
              <div className="space-y-0.5 max-h-48 overflow-y-auto">
                {labels.map((label) => (
                  <div
                    key={label.id}
                    className={`group flex items-center justify-between rounded-lg px-2 py-1.5 text-xs ${
                      activeView === label.id
                        ? 'bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                        : 'text-[var(--ink)]/85 hover:bg-[var(--card-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView(label.id);
                        setSelectedMessage(null);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      <Tag className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerDeleteLabel(label)}
                      aria-label={`Delete label ${label.name}`}
                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-[var(--ink-medium)] hover:text-rose-500 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Message list + reading pane */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)] gap-4 min-h-[460px]">
          <div className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden ${selectedMessage ? 'hidden xl:block' : 'block'}`}>
            {loadingList ? (
              <div className="divide-y divide-[var(--border-subtle)]">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="p-4 space-y-2 animate-pulse">
                    <div className="h-3.5 w-1/3 rounded bg-[var(--ink-faint)]" />
                    <div className="h-4 w-2/3 rounded bg-[var(--ink-faint)]" />
                    <div className="h-3 w-full rounded bg-[var(--ink-faint)]" />
                  </div>
                ))}
              </div>
            ) : activeView === 'DRAFTS' ? (
              drafts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                  <FileEdit className="h-8 w-8 text-[var(--ink-medium)] mb-2" />
                  <p className="text-sm font-semibold text-[var(--ink)]">No drafts saved</p>
                  <p className="text-xs text-[var(--ink-medium)] mt-1">
                    Compose an email and save a draft to see it here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {drafts.map((draft) => (
                    <button
                      key={draft.id}
                      type="button"
                      onClick={() => {
                        setComposeTo(draft.to);
                        setComposeSubject(draft.subject === '(No subject)' ? '' : draft.subject);
                        setComposeBody(draft.snippet);
                        setComposeOpen(true);
                      }}
                      className="w-full text-left p-3.5 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">Draft</div>
                      <div className="text-sm font-semibold text-[var(--ink)] truncate mt-0.5">
                        {draft.subject}
                      </div>
                      <div className="text-xs text-[var(--ink-medium)] truncate mt-0.5">
                        {draft.to || 'No recipient'}
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                <Mail className="h-8 w-8 text-[var(--ink-medium)] mb-2" />
                <p className="text-sm font-semibold text-[var(--ink)]">No messages found</p>
                <p className="text-xs text-[var(--ink-medium)] mt-1">
                  {appliedQuery
                    ? 'Try a different search query.'
                    : 'Your selected Gmail folder is currently empty.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] max-h-[600px] overflow-y-auto">
                {messages.map((msg) => {
                  const isSelected = selectedMessage?.id === msg.id;
                  return (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => void openMessage(msg)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#155EEF]/10 border-l-2 border-[#155EEF]'
                          : 'hover:bg-[var(--card-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs truncate ${
                            msg.isUnread ? 'font-bold text-[var(--ink)]' : 'font-medium text-[var(--ink-medium)]'
                          }`}
                        >
                          {msg.from}
                        </span>
                        <span className="text-[11px] text-[var(--ink-medium)] shrink-0">
                          {formatShortDate(msg.date, msg.internalDate)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        {msg.isStarred && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                        <span
                          className={`text-sm truncate ${
                            msg.isUnread ? 'font-bold text-[var(--ink)]' : 'font-medium text-[var(--ink)]/90'
                          }`}
                        >
                          {msg.subject}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--ink-medium)] line-clamp-2">{msg.snippet}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Reading pane */}
          <div className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden flex flex-col ${selectedMessage ? 'block' : 'hidden xl:flex'}`}>
            {!selectedMessage ? (
              <div className="flex-1 flex flex-col items-center justify-center py-16 px-6 text-center">
                <MailOpen className="h-10 w-10 text-[var(--ink-medium)] mb-3" />
                <p className="text-sm font-semibold text-[var(--ink)]">Select an email to read</p>
                <p className="text-xs text-[var(--ink-medium)] mt-1">
                  Messages are loaded directly from your Gmail account.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                  <button
                    type="button"
                    onClick={() => setSelectedMessage(null)}
                    className="xl:hidden inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink)] cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Back
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      onClick={() => handleReply(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ink-faint)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      <Reply className="h-3.5 w-3.5" />
                      Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerToggleUnread(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ink-faint)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      {selectedMessage.isUnread ? <MailOpen className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                      {selectedMessage.isUnread ? 'Mark read' : 'Mark unread'}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerToggleStar(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ink-faint)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      <Star className={`h-3.5 w-3.5 ${selectedMessage.isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
                      {selectedMessage.isStarred ? 'Unstar' : 'Star'}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerTrashOrRestore(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ink-faint)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      {selectedMessage.isTrashed || activeView === 'TRASH' ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-3.5 w-3.5" />
                          Trash
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerDeletePermanently(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                <div className="p-5 overflow-y-auto max-h-[540px] space-y-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                      {selectedMessage.subject}
                    </h2>
                    <div className="mt-2 space-y-0.5 text-xs text-[var(--ink-medium)]">
                      <div>
                        <strong className="text-[var(--ink)]">From:</strong> {selectedMessage.from}
                      </div>
                      {selectedMessage.to && (
                        <div>
                          <strong className="text-[var(--ink)]">To:</strong> {selectedMessage.to}
                        </div>
                      )}
                      {selectedMessage.date && (
                        <div>
                          <strong className="text-[var(--ink)]">Date:</strong> {selectedMessage.date}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-[var(--border-subtle)] pt-4">
                    {loadingMessage ? (
                      <div className="flex items-center gap-2 text-sm text-[var(--ink-medium)]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading message content...
                      </div>
                    ) : (
                      <pre className="whitespace-pre-wrap break-words font-sans text-sm text-[var(--ink)] leading-relaxed">
                        {selectedMessage.bodyText || '(Empty message body)'}
                      </pre>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Compose modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Compose email"
        >
          <div className="w-full max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-base font-bold text-[var(--ink)]">New Gmail message</h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                aria-label="Close compose modal"
                className="rounded-lg p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--ink-medium)] mb-1">To</label>
                <input
                  type="email"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="recipient@example.com"
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--ink-medium)] mb-1">Subject</label>
                <input
                  type="text"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Subject"
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--ink-medium)] mb-1">Message</label>
                <textarea
                  rows={8}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Write your email..."
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[#155EEF] focus:outline-none resize-y"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--surface)]/60">
              <button
                type="button"
                onClick={triggerSaveDraft}
                className="rounded-xl border border-[var(--ink-faint)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                Save draft
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="rounded-xl border border-[var(--ink-faint)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={triggerSendEmail}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
