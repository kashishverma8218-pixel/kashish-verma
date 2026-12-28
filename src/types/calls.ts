import { DmParticipantProfile } from './messages';

export type CallMode = 'audio' | 'video';

export type CallStatus =
  | 'ringing'
  | 'accepted'
  | 'rejected'
  | 'missed'
  | 'ended'
  | 'failed';

export type CallEndReason =
  | 'completed'
  | 'rejected'
  | 'missed'
  | 'cancelled'
  | 'busy'
  | 'network_error'
  | 'permission_denied';

export interface SerializedRtcSessionDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface SerializedIceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment: string | null;
  createdAt: number;
}

export interface CallSessionDocument {
  id: string;
  conversationId: string;
  participantIds: string[]; // sorted [uidA, uidB]
  callerId: string;
  calleeId: string;
  callerProfile: DmParticipantProfile;
  calleeProfile: DmParticipantProfile;
  mode: CallMode;
  status: CallStatus;
  offer: SerializedRtcSessionDescription;
  answer?: SerializedRtcSessionDescription | null;
  endReason?: CallEndReason | null;
  createdAt: number;
  updatedAt: number;
  answeredAt?: number | null;
  endedAt?: number | null;
  expiresAt: number;
}

export type CallUiPhase =
  | 'idle'
  | 'outgoing'
  | 'incoming'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended';

export interface IceServerConfigResponse {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  ttlSeconds: number;
}

export const CALL_COLLECTIONS = {
  CALLS: 'calls',
  CALLER_CANDIDATES: 'callerCandidates',
  CALLEE_CANDIDATES: 'calleeCandidates',
} as const;

export const CALL_RING_TIMEOUT_MS = 45_000;
export const CALL_STALE_RINGING_MS = 120_000;
export const CALL_CONNECT_TIMEOUT_MS = 25_000;
export const CALL_DISCONNECT_GRACE_MS = 8_000;
export const CALL_MAX_ICE_CANDIDATES = 100;
export const CALL_TERMINAL_DISMISS_MS = 2_200;
