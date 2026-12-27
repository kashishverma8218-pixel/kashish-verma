import { workspaceApiFetch } from './googleWorkspaceAuth';

const MEET_API_BASE = 'https://meet.googleapis.com/v2';

export type MeetAccessType = 'ACCESS_TYPE_UNSPECIFIED' | 'OPEN' | 'TRUSTED' | 'RESTRICTED';
export type MeetEntryPointAccess = 'ENTRY_POINT_ACCESS_UNSPECIFIED' | 'ALL' | 'CREATOR_APP_ONLY';

export interface MeetSpaceConfig {
  accessType?: MeetAccessType;
  entryPointAccess?: MeetEntryPointAccess;
}

export interface MeetSpace {
  name: string;
  meetingUri?: string;
  meetingCode?: string;
  config?: MeetSpaceConfig;
  activeConference?: {
    conferenceRecord?: string;
  };
}

export interface ConferenceRecord {
  name: string;
  startTime?: string;
  endTime?: string;
  expireTime?: string;
  space?: string;
}

export interface ConferenceParticipant {
  name: string;
  earliestStartTime?: string;
  latestEndTime?: string;
  signedinUser?: {
    user?: string;
    displayName?: string;
  };
  anonymousUser?: {
    displayName?: string;
  };
  phoneUser?: {
    displayName?: string;
  };
}

export interface ConferenceRecording {
  name: string;
  state?: string;
  startTime?: string;
  endTime?: string;
  driveDestination?: {
    file?: string;
    exportUri?: string;
  };
}

function normalizeSpacePath(spaceNameOrCode: string): string {
  const cleaned = spaceNameOrCode.trim();
  if (cleaned.startsWith('spaces/')) {
    return `spaces/${encodeURIComponent(cleaned.slice('spaces/'.length))}`;
  }
  return `spaces/${encodeURIComponent(cleaned)}`;
}

export function friendlyAccessType(accessType?: MeetAccessType): string {
  switch (accessType) {
    case 'OPEN':
      return 'Open (anyone with link can join)';
    case 'TRUSTED':
      return 'Trusted (organization & invited)';
    case 'RESTRICTED':
      return 'Restricted (host approval required)';
    default:
      return 'Default';
  }
}

export function friendlyEntryPointAccess(entryPointAccess?: MeetEntryPointAccess): string {
  switch (entryPointAccess) {
    case 'ALL':
      return 'All entry points';
    case 'CREATOR_APP_ONLY':
      return 'Creator app only';
    default:
      return 'Default';
  }
}

export async function createMeetSpace(
  accessToken: string,
  config?: MeetSpaceConfig
): Promise<MeetSpace> {
  const body: { config?: MeetSpaceConfig } = {};
  if (config && (config.accessType || config.entryPointAccess)) {
    body.config = config;
  }
  return workspaceApiFetch<MeetSpace>(`${MEET_API_BASE}/spaces`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function getMeetSpace(
  accessToken: string,
  spaceNameOrCode: string
): Promise<MeetSpace> {
  return workspaceApiFetch<MeetSpace>(
    `${MEET_API_BASE}/${normalizeSpacePath(spaceNameOrCode)}`,
    accessToken
  );
}

export async function updateMeetSpaceConfig(
  accessToken: string,
  spaceName: string,
  config: MeetSpaceConfig
): Promise<MeetSpace> {
  const masks: string[] = [];
  if (config.accessType && config.accessType !== 'ACCESS_TYPE_UNSPECIFIED') {
    masks.push('config.accessType');
  }
  if (config.entryPointAccess && config.entryPointAccess !== 'ENTRY_POINT_ACCESS_UNSPECIFIED') {
    masks.push('config.entryPointAccess');
  }
  const updateMask = encodeURIComponent(masks.join(','));
  return workspaceApiFetch<MeetSpace>(
    `${MEET_API_BASE}/${normalizeSpacePath(spaceName)}?updateMask=${updateMask}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config }),
    }
  );
}

export async function endActiveConference(
  accessToken: string,
  spaceName: string
): Promise<void> {
  await workspaceApiFetch(
    `${MEET_API_BASE}/${normalizeSpacePath(spaceName)}:endActiveConference`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }
  );
}

export async function listConferenceRecords(
  accessToken: string,
  pageSize = 20
): Promise<ConferenceRecord[]> {
  const data = await workspaceApiFetch<{ conferenceRecords?: ConferenceRecord[] }>(
    `${MEET_API_BASE}/conferenceRecords?pageSize=${pageSize}`,
    accessToken
  );
  return data.conferenceRecords || [];
}

export async function listConferenceParticipants(
  accessToken: string,
  conferenceRecordName: string
): Promise<ConferenceParticipant[]> {
  const data = await workspaceApiFetch<{ participants?: ConferenceParticipant[] }>(
    `${MEET_API_BASE}/${conferenceRecordName}/participants?pageSize=50`,
    accessToken
  );
  return data.participants || [];
}

export async function listConferenceRecordings(
  accessToken: string,
  conferenceRecordName: string
): Promise<ConferenceRecording[]> {
  const data = await workspaceApiFetch<{ recordings?: ConferenceRecording[] }>(
    `${MEET_API_BASE}/${conferenceRecordName}/recordings?pageSize=25`,
    accessToken
  );
  return data.recordings || [];
}
