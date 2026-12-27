import React, { useState, useEffect, useCallback } from 'react';
import {
  Video,
  Plus,
  Search,
  RefreshCw,
  ExternalLink,
  Copy,
  Check,
  Users,
  Film,
  Settings2,
  PhoneOff,
  Clock,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  ConferenceParticipant,
  ConferenceRecord,
  ConferenceRecording,
  MeetAccessType,
  MeetEntryPointAccess,
  MeetSpace,
  createMeetSpace,
  endActiveConference,
  friendlyAccessType,
  friendlyEntryPointAccess,
  getMeetSpace,
  listConferenceParticipants,
  listConferenceRecordings,
  listConferenceRecords,
  updateMeetSpaceConfig,
} from '../../services/googleMeetService';
import { WorkspaceApiError } from '../../services/googleWorkspaceAuth';
import { ConfirmDialogState } from './WorkspaceConfirmModal';

interface MeetPanelProps {
  accessToken: string;
  onAuthExpired: () => void;
  requestConfirm: (dialog: ConfirmDialogState) => void;
  onNotice: (message: string, tone?: 'success' | 'error') => void;
}

function formatMeetTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getParticipantName(p: ConferenceParticipant): string {
  return (
    p.signedinUser?.displayName ||
    p.anonymousUser?.displayName ||
    p.phoneUser?.displayName ||
    'Participant'
  );
}

export const MeetPanel: React.FC<MeetPanelProps> = ({
  accessToken,
  onAuthExpired,
  requestConfirm,
  onNotice,
}) => {
  const [spaceLookup, setSpaceLookup] = useState('');
  const [selectedSpace, setSelectedSpace] = useState<MeetSpace | null>(null);
  const [newAccessType, setNewAccessType] = useState<MeetAccessType>('TRUSTED');
  const [editAccessType, setEditAccessType] = useState<MeetAccessType>('TRUSTED');
  const [editEntryPoint, setEditEntryPoint] = useState<MeetEntryPointAccess>('ALL');
  const [copiedUri, setCopiedUri] = useState(false);

  const [lookingUp, setLookingUp] = useState(false);
  const [records, setRecords] = useState<ConferenceRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [selectedRecord, setSelectedRecord] = useState<ConferenceRecord | null>(null);
  const [participants, setParticipants] = useState<ConferenceParticipant[]>([]);
  const [recordings, setRecordings] = useState<ConferenceRecording[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof WorkspaceApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error && err.message ? err.message : fallback);
    },
    [onAuthExpired]
  );

  const syncSpaceConfigState = (space: MeetSpace) => {
    setEditAccessType(space.config?.accessType || 'TRUSTED');
    setEditEntryPoint(space.config?.entryPointAccess || 'ALL');
  };

  const loadRecords = useCallback(async () => {
    setLoadingRecords(true);
    setError(null);
    try {
      const items = await listConferenceRecords(accessToken, 25);
      setRecords(items);
    } catch (err) {
      handleApiError(err, 'Could not load Google Meet conference history.');
    } finally {
      setLoadingRecords(false);
    }
  }, [accessToken, handleApiError]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleLookupSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = spaceLookup.trim();
    if (!target) return;
    setLookingUp(true);
    setError(null);
    try {
      const space = await getMeetSpace(accessToken, target);
      setSelectedSpace(space);
      syncSpaceConfigState(space);
      onNotice('Loaded Google Meet space details.', 'success');
    } catch (err) {
      handleApiError(err, 'Could not find that Google Meet space.');
    } finally {
      setLookingUp(false);
    }
  };

  const triggerCreateSpace = () => {
    requestConfirm({
      title: 'Create a new Google Meet space?',
      description: 'This will create a live meeting room in your Google Meet account.',
      confirmLabel: 'Create meeting',
      details: [`Access: ${friendlyAccessType(newAccessType)}`],
      onConfirm: async () => {
        const created = await createMeetSpace(accessToken, {
          accessType: newAccessType,
          entryPointAccess: 'ALL',
        });
        setSelectedSpace(created);
        syncSpaceConfigState(created);
        onNotice('Google Meet space created.', 'success');
        void loadRecords();
      },
    });
  };

  const triggerUpdateSpace = () => {
    if (!selectedSpace) return;
    requestConfirm({
      title: 'Update meeting space settings?',
      description: `Save updated access settings for ${selectedSpace.meetingCode || selectedSpace.name}.`,
      confirmLabel: 'Save settings',
      details: [
        `Access: ${friendlyAccessType(editAccessType)}`,
        `Entry points: ${friendlyEntryPointAccess(editEntryPoint)}`,
      ],
      onConfirm: async () => {
        const updated = await updateMeetSpaceConfig(accessToken, selectedSpace.name, {
          accessType: editAccessType,
          entryPointAccess: editEntryPoint,
        });
        setSelectedSpace(updated);
        syncSpaceConfigState(updated);
        onNotice('Meeting space settings updated.', 'success');
      },
    });
  };

  const triggerEndConference = () => {
    if (!selectedSpace) return;
    requestConfirm({
      title: 'End active conference?',
      description:
        'This will immediately end the active call in this meeting space for all participants.',
      confirmLabel: 'End meeting',
      tone: 'danger',
      details: [selectedSpace.meetingCode ? `Code: ${selectedSpace.meetingCode}` : selectedSpace.name],
      onConfirm: async () => {
        await endActiveConference(accessToken, selectedSpace.name);
        const refreshed = await getMeetSpace(accessToken, selectedSpace.name);
        setSelectedSpace(refreshed);
        onNotice('Active conference ended.', 'success');
        void loadRecords();
      },
    });
  };

  const handleCopyLink = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
      onNotice('Meeting link copied.', 'success');
    } catch {
      onNotice('Could not copy meeting link.', 'error');
    }
  };

  const openConferenceRecord = async (record: ConferenceRecord) => {
    setSelectedRecord(record);
    setLoadingDetails(true);
    setParticipants([]);
    setRecordings([]);
    try {
      const [parts, recs] = await Promise.all([
        listConferenceParticipants(accessToken, record.name),
        listConferenceRecordings(accessToken, record.name),
      ]);
      setParticipants(parts);
      setRecordings(recs);
      if (record.space) {
        try {
          const sp = await getMeetSpace(accessToken, record.space);
          setSelectedSpace(sp);
          syncSpaceConfigState(sp);
        } catch {
          // space lookup optional when reading past record
        }
      }
    } catch (err) {
      handleApiError(err, 'Could not load conference participants or recordings.');
    } finally {
      setLoadingDetails(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <form onSubmit={handleLookupSpace} className="flex items-center gap-2 flex-1 max-w-xl">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
            <input
              type="text"
              value={spaceLookup}
              onChange={(e) => setSpaceLookup(e.target.value)}
              placeholder="Lookup meeting code (e.g. abc-defg-hij) or space name..."
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={lookingUp || !spaceLookup.trim()}
            className="rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer disabled:opacity-50"
          >
            {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Lookup'}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={newAccessType}
            onChange={(e) => setNewAccessType(e.target.value as MeetAccessType)}
            aria-label="New meeting access level"
            className="rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
          >
            <option value="OPEN">Open access</option>
            <option value="TRUSTED">Trusted access</option>
            <option value="RESTRICTED">Restricted access</option>
          </select>
          <button
            type="button"
            onClick={triggerCreateSpace}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-4 py-2 text-xs font-semibold text-white shadow-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            New Meeting
          </button>
          <button
            type="button"
            onClick={() => void loadRecords()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingRecords ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-600 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <button
            type="button"
            onClick={() => void loadRecords()}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Selected / Created Meeting Space card */}
      {selectedSpace && (
        <div className="rounded-2xl border border-[#155EEF]/30 bg-[var(--surface)] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500">
                <Video className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  {selectedSpace.meetingCode || selectedSpace.name}
                </h2>
                <p className="text-xs text-[var(--ink-medium)] mt-0.5 break-all">
                  {selectedSpace.meetingUri || selectedSpace.name}
                </p>
                {selectedSpace.activeConference?.conferenceRecord && (
                  <p className="mt-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    Active conference in progress
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedSpace.meetingUri && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(selectedSpace.meetingUri!)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                  >
                    {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUri ? 'Copied' : 'Copy link'}
                  </button>
                  <a
                    href={selectedSpace.meetingUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Join Meeting
                  </a>
                </>
              )}
              {selectedSpace.activeConference?.conferenceRecord && (
                <button
                  type="button"
                  onClick={triggerEndConference}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  End call
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-4 flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 space-y-1">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-medium)]">
                <Settings2 className="h-3.5 w-3.5" />
                Access level
              </label>
              <select
                value={editAccessType}
                onChange={(e) => setEditAccessType(e.target.value as MeetAccessType)}
                className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
              >
                <option value="OPEN">Open (anyone with link can join)</option>
                <option value="TRUSTED">Trusted (organization &amp; invited)</option>
                <option value="RESTRICTED">Restricted (host approval required)</option>
              </select>
            </div>
            <div className="flex-1 space-y-1">
              <label className="block text-xs font-semibold text-[var(--ink-medium)]">
                Entry point access
              </label>
              <select
                value={editEntryPoint}
                onChange={(e) => setEditEntryPoint(e.target.value as MeetEntryPointAccess)}
                className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
              >
                <option value="ALL">All entry points</option>
                <option value="CREATOR_APP_ONLY">Creator app only</option>
              </select>
            </div>
            <button
              type="button"
              onClick={triggerUpdateSpace}
              className="rounded-xl bg-[#155EEF] hover:bg-[#0F4ACC] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Save settings
            </button>
          </div>
        </div>
      )}

      {/* Conference History & Details */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)] gap-4">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--ink-medium)]" />
            <h3 className="text-sm font-bold text-[var(--ink)]">Recent Conferences</h3>
          </div>

          {loadingRecords ? (
            <div className="divide-y divide-[var(--border-subtle)]">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="p-4 space-y-2 animate-pulse">
                  <div className="h-4 w-1/2 rounded bg-[var(--ink-faint)]" />
                  <div className="h-3 w-2/3 rounded bg-[var(--ink-faint)]" />
                </div>
              ))}
            </div>
          ) : records.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 px-5 text-center">
              <Video className="h-9 w-9 text-[var(--ink-medium)] mb-2" />
              <p className="text-sm font-semibold text-[var(--ink)]">No conference records yet</p>
              <p className="text-xs text-[var(--ink-medium)] mt-1">
                Create a new Google Meet space above or look up an existing meeting code.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] max-h-[500px] overflow-y-auto">
              {records.map((rec) => {
                const active = selectedRecord?.name === rec.name;
                return (
                  <button
                    key={rec.name}
                    type="button"
                    onClick={() => void openConferenceRecord(rec)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#155EEF]/10 border-l-2 border-[#155EEF]'
                        : 'hover:bg-[var(--card-hover)]'
                    }`}
                  >
                    <div className="text-sm font-semibold text-[var(--ink)] truncate">
                      {rec.space || rec.name}
                    </div>
                    <div className="text-xs text-[var(--ink-medium)] mt-1">
                      Started: {formatMeetTime(rec.startTime)}
                    </div>
                    {rec.endTime && (
                      <div className="text-xs text-[var(--ink-medium)]">
                        Ended: {formatMeetTime(rec.endTime)}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden">
          {!selectedRecord ? (
            <div className="flex flex-col items-center justify-center py-16 px-6 text-center h-full">
              <Users className="h-9 w-9 text-[var(--ink-medium)] mb-2" />
              <p className="text-sm font-semibold text-[var(--ink)]">Select a conference</p>
              <p className="text-xs text-[var(--ink-medium)] mt-1">
                Inspect live participants and recordings from your Google Meet history.
              </p>
            </div>
          ) : loadingDetails ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--ink-medium)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading conference details...
            </div>
          ) : (
            <div className="p-5 space-y-5">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--ink)]">
                  Conference details
                </h3>
                <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                  {formatMeetTime(selectedRecord.startTime)}
                  {selectedRecord.endTime ? ` — ${formatMeetTime(selectedRecord.endTime)}` : ' (Ongoing)'}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                  <Users className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                  Participants ({participants.length})
                </div>
                {participants.length === 0 ? (
                  <p className="text-xs text-[var(--ink-medium)]">No participant records returned.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                    {participants.map((p) => (
                      <div key={p.name} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                        <span className="font-semibold text-[var(--ink)] truncate">
                          {getParticipantName(p)}
                        </span>
                        <span className="text-[var(--ink-medium)] shrink-0">
                          {formatMeetTime(p.earliestStartTime)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                  <Film className="h-4 w-4 text-[#713BFF]" />
                  Recordings ({recordings.length})
                </div>
                {recordings.length === 0 ? (
                  <p className="text-xs text-[var(--ink-medium)]">No recordings available for this conference.</p>
                ) : (
                  <div className="space-y-2">
                    {recordings.map((rec) => (
                      <div
                        key={rec.name}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[var(--ink)]">
                            Recording ({rec.state || 'Available'})
                          </div>
                          <div className="text-[var(--ink-medium)]">
                            {formatMeetTime(rec.startTime)}
                          </div>
                        </div>
                        {rec.driveDestination?.exportUri && (
                          <a
                            href={rec.driveDestination.exportUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF]/12 px-2.5 py-1 font-semibold text-[#155EEF] dark:text-[#00CFE8]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open in Drive
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
