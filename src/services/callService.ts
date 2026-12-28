import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { resolveApiUrl } from '../config/apiConfig';
import {
  CALL_COLLECTIONS,
  CALL_DISCONNECT_GRACE_MS,
  CALL_MAX_ICE_CANDIDATES,
  CALL_RING_TIMEOUT_MS,
  CallEndReason,
  CallMode,
  CallSessionDocument,
  CallStatus,
  IceServerConfigResponse,
  SerializedIceCandidate,
} from '../types/calls';
import { DmParticipantProfile } from '../types/messages';
import { CallEffectEvent } from '../types/callEffects';
import { sanitizeEffectEvent } from './callEffectsHelpers';
import {
  buildDefaultIceServers,
  canStartCall,
  formatCallDuration,
  generateCallId,
  getCallErrorMessage,
  isCallStale,
  isTerminalCallStatus,
  isValidCallTransition,
  shouldSurfaceIncomingCall,
} from './callHelpers';

export {
  buildDefaultIceServers,
  canStartCall,
  formatCallDuration,
  generateCallId,
  getCallErrorMessage,
  isCallStale,
  isTerminalCallStatus,
  isValidCallTransition,
  shouldSurfaceIncomingCall,
};

/**
 * Fetches ICE (STUN + optional server-provisioned ephemeral TURN) servers.
 * Falls back gracefully to public STUN if the backend endpoint is unreachable.
 */
export async function fetchIceServers(): Promise<IceServerConfigResponse> {
  const fallback: IceServerConfigResponse = {
    iceServers: buildDefaultIceServers(),
    turnConfigured: false,
    ttlSeconds: 3600,
  };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return fallback;
    const res = await fetch(resolveApiUrl('/api/rtc/ice-servers'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<IceServerConfigResponse>;
    if (!Array.isArray(data.iceServers) || data.iceServers.length === 0) return fallback;
    return {
      iceServers: data.iceServers,
      turnConfigured: Boolean(data.turnConfigured),
      ttlSeconds: typeof data.ttlSeconds === 'number' ? data.ttlSeconds : 3600,
    };
  } catch {
    return fallback;
  }
}

export async function createCallOfferDoc(params: {
  callId: string;
  conversationId: string;
  caller: DmParticipantProfile;
  callee: DmParticipantProfile;
  mode: CallMode;
  offer: RTCSessionDescriptionInit;
}): Promise<CallSessionDocument> {
  const now = Date.now();
  const docData: CallSessionDocument = {
    id: params.callId,
    conversationId: params.conversationId,
    participantIds: [params.caller.uid, params.callee.uid].sort(),
    callerId: params.caller.uid,
    calleeId: params.callee.uid,
    callerProfile: {
      uid: params.caller.uid,
      channelId: params.caller.channelId || '',
      name: params.caller.name || 'Creator',
      handle: params.caller.handle || '',
      avatar: params.caller.avatar || '',
      verified: Boolean(params.caller.verified),
    },
    calleeProfile: {
      uid: params.callee.uid,
      channelId: params.callee.channelId || '',
      name: params.callee.name || 'Creator',
      handle: params.callee.handle || '',
      avatar: params.callee.avatar || '',
      verified: Boolean(params.callee.verified),
    },
    mode: params.mode,
    status: 'ringing',
    offer: {
      type: 'offer',
      sdp: params.offer.sdp || '',
    },
    answer: null,
    endReason: null,
    createdAt: now,
    updatedAt: now,
    answeredAt: null,
    endedAt: null,
    // Keep within firestore.rules cap (<= createdAt + 120_000) while tolerating minor mobile clock skew
    expiresAt: now + CALL_RING_TIMEOUT_MS + 60_000,
  };

  await setDoc(doc(db, CALL_COLLECTIONS.CALLS, params.callId), docData);
  return docData;
}

export async function acceptCallDoc(
  callId: string,
  answer: RTCSessionDescriptionInit
): Promise<void> {
  const now = Date.now();
  await updateDoc(doc(db, CALL_COLLECTIONS.CALLS, callId), {
    status: 'accepted',
    answer: {
      type: 'answer',
      sdp: answer.sdp || '',
    },
    answeredAt: now,
    updatedAt: now,
  });
}

export async function updateCallStatusDoc(
  callId: string,
  status: CallStatus,
  endReason: CallEndReason
): Promise<void> {
  const now = Date.now();
  await updateDoc(doc(db, CALL_COLLECTIONS.CALLS, callId), {
    status,
    endReason,
    endedAt: now,
    updatedAt: now,
  });
}

export async function addIceCandidateDoc(
  callId: string,
  role: 'caller' | 'callee',
  candidate: RTCIceCandidate
): Promise<void> {
  const subCol =
    role === 'caller' ? CALL_COLLECTIONS.CALLER_CANDIDATES : CALL_COLLECTIONS.CALLEE_CANDIDATES;
  const payload: SerializedIceCandidate = {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
    usernameFragment: candidate.usernameFragment ?? null,
    createdAt: Date.now(),
  };
  await addDoc(collection(db, CALL_COLLECTIONS.CALLS, callId, subCol), payload);
}

/**
 * Listens for active calls where the signed-in user is a participant.
 * Filters calleeId === currentUserId & status === 'ringing' client-side so it works
 * without composite indexes and keeps rules strictly participant-only.
 * Fails quietly when call signaling rules have not yet been approved/deployed.
 */
export function subscribeIncomingCalls(
  currentUserId: string,
  onIncoming: (calls: CallSessionDocument[]) => void,
  onPermissionUnavailable?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, CALL_COLLECTIONS.CALLS),
    where('participantIds', 'array-contains', currentUserId),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      const incoming: CallSessionDocument[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as CallSessionDocument;
        if (
          data.calleeId === currentUserId &&
          data.status === 'ringing' &&
          !isCallStale(data)
        ) {
          incoming.push({ ...data, id: docSnap.id });
        }
      });
      incoming.sort((a, b) => b.createdAt - a.createdAt);
      onIncoming(incoming);
    },
    (err) => {
      onPermissionUnavailable?.(err);
    }
  );
}

/**
 * Subscribes to recent calls for a specific DM conversation where the signed-in user
 * is a participant. Uses the exact participantIds array-contains query permitted by
 * firestore.rules and filters conversationId client-side (no composite index needed).
 */
export function subscribeConversationCallHistory(
  currentUserId: string,
  conversationId: string,
  onData: (calls: CallSessionDocument[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, CALL_COLLECTIONS.CALLS),
    where('participantIds', 'array-contains', currentUserId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const history: CallSessionDocument[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as CallSessionDocument;
        if (data.conversationId === conversationId) {
          history.push({ ...data, id: docSnap.id });
        }
      });
      history.sort((a, b) => a.createdAt - b.createdAt);
      onData(history);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export function subscribeCallDoc(
  callId: string,
  onData: (call: CallSessionDocument | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, CALL_COLLECTIONS.CALLS, callId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ ...(snap.data() as CallSessionDocument), id: snap.id });
    },
    (err) => onError?.(err)
  );
}

export function subscribeRemoteIceCandidates(
  callId: string,
  remoteRole: 'caller' | 'callee',
  onCandidate: (candidate: RTCIceCandidateInit) => void
): Unsubscribe {
  const subCol =
    remoteRole === 'caller' ? CALL_COLLECTIONS.CALLER_CANDIDATES : CALL_COLLECTIONS.CALLEE_CANDIDATES;
  const q = query(
    collection(db, CALL_COLLECTIONS.CALLS, callId, subCol),
    limit(CALL_MAX_ICE_CANDIDATES)
  );
  return onSnapshot(
    q,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const data = change.doc.data() as SerializedIceCandidate;
          if (data.candidate) {
            onCandidate({
              candidate: data.candidate,
              sdpMid: data.sdpMid,
              sdpMLineIndex: data.sdpMLineIndex,
              usernameFragment: data.usernameFragment,
            });
          }
        }
      });
    },
    () => {
      // candidate listener errors are surfaced via call peer connection state
    }
  );
}

export interface WebRtcCallbacks {
  onLocalStream: (stream: MediaStream) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onConnectionState: (state: 'connecting' | 'connected' | 'reconnecting' | 'failed') => void;
  onLocalIceCandidate: (candidate: RTCIceCandidate) => void;
  onEffectEvent?: (event: CallEffectEvent) => void;
}

/**
 * Self-contained WebRTC RTCPeerConnection wrapper with:
 * - remote ICE candidate buffering until remoteDescription is set
 * - live camera flip via replaceTrack (front <-> rear)
 * - reconnection grace window before reporting failure
 * - deterministic track & listener teardown
 */
export class WebRtcCallController {
  private pc: RTCPeerConnection | null = null;
  private effectChannel: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private candidateCount = 0;
  private disconnectTimer: number | null = null;
  private disposed = false;
  private screenStream: MediaStream | null = null;
  private savedCameraTrack: MediaStreamTrack | null = null;
  private isAudioMuted = false;
  private isVideoOff = false;
  public currentFacingMode: 'user' | 'environment' = 'user';
  public isScreenSharing = false;

  constructor(private readonly callbacks: WebRtcCallbacks) {}

  async init(mode: CallMode, iceServers: RTCIceServer[]): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Your browser or device does not support WebRTC media calling.');
    }

    const constraints: MediaStreamConstraints =
      mode === 'video'
        ? {
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: {
              facingMode: this.currentFacingMode,
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          }
        : {
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          };

    let local: MediaStream;
    try {
      local = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (firstErr) {
      const errName = (firstErr as { name?: string } | null)?.name || '';
      if (mode === 'video' && (errName === 'NotAllowedError' || errName === 'NotFoundError' || errName === 'OverconstrainedError' || errName === 'NotReadableError')) {
        // Retry audio-only so calls still connect when camera permission/hardware is unavailable
        local = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } else if (errName === 'OverconstrainedError' || errName === 'NotReadableError' || errName === 'TypeError') {
        // Retry with minimal audio constraint for older Android WebViews
        local = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } else {
        throw firstErr;
      }
    }
    if (this.disposed) {
      local.getTracks().forEach((t) => t.stop());
      throw new Error('Call cancelled.');
    }

    this.localStream = local;
    this.remoteStream = new MediaStream();
    this.callbacks.onLocalStream(local);
    this.callbacks.onRemoteStream(this.remoteStream);

    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    local.getTracks().forEach((track) => {
      pc.addTrack(track, local);
    });

    pc.ontrack = (event) => {
      const existingTracks = this.remoteStream ? this.remoteStream.getTracks() : [];
      const incomingTracks =
        event.streams && event.streams[0]
          ? event.streams[0].getTracks()
          : event.track
            ? [event.track]
            : [];
      const nextTracks = [...existingTracks];
      let changed = false;
      for (const track of incomingTracks) {
        if (!nextTracks.some((t) => t.id === track.id)) {
          nextTracks.push(track);
          changed = true;
          const emitStreamRefresh = () => {
            if (this.disposed || !this.remoteStream) return;
            const liveTracks = this.remoteStream.getTracks();
            this.remoteStream = new MediaStream(liveTracks);
            this.callbacks.onRemoteStream(this.remoteStream);
          };
          track.onunmute = emitStreamRefresh;
          track.onmute = emitStreamRefresh;
          track.onended = emitStreamRefresh;
        }
      }
      if (changed || !this.remoteStream) {
        this.remoteStream = new MediaStream(nextTracks);
        this.callbacks.onRemoteStream(this.remoteStream);
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !event.candidate.candidate || this.disposed) return;
      if (this.candidateCount >= CALL_MAX_ICE_CANDIDATES) return;
      this.candidateCount += 1;
      this.callbacks.onLocalIceCandidate(event.candidate);
    };

    const handleStateChange = () => {
      if (this.disposed || !this.pc) return;
      const iceState = this.pc.iceConnectionState;
      const connState = this.pc.connectionState;

      if (iceState === 'connected' || iceState === 'completed' || connState === 'connected') {
        this.clearDisconnectTimer();
        this.callbacks.onConnectionState('connected');
      } else if (iceState === 'disconnected' || connState === 'disconnected') {
        this.callbacks.onConnectionState('reconnecting');
        if (this.disconnectTimer === null) {
          this.disconnectTimer = window.setTimeout(() => {
            if (!this.disposed) {
              this.callbacks.onConnectionState('failed');
            }
          }, CALL_DISCONNECT_GRACE_MS);
        }
      } else if (iceState === 'failed' || connState === 'failed') {
        this.clearDisconnectTimer();
        this.callbacks.onConnectionState('failed');
      }
    };

    pc.oniceconnectionstatechange = handleStateChange;
    pc.onconnectionstatechange = handleStateChange;
    pc.ondatachannel = (event) => {
      if (event.channel.label === 'vio-effects') {
        this.bindEffectChannel(event.channel);
      }
    };

    return local;
  }

  private bindEffectChannel(channel: RTCDataChannel): void {
    this.effectChannel = channel;
    channel.onmessage = (evt) => {
      if (this.disposed || typeof evt.data !== 'string') return;
      try {
        const parsed = sanitizeEffectEvent(JSON.parse(evt.data));
        if (parsed) this.callbacks.onEffectEvent?.(parsed);
      } catch {
        // ignore malformed peer payloads
      }
    };
  }

  sendEffectEvent(event: CallEffectEvent): boolean {
    if (!this.effectChannel || this.effectChannel.readyState !== 'open') return false;
    try {
      this.effectChannel.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  async replaceAudioTrack(nextTrack: MediaStreamTrack | null): Promise<void> {
    if (!this.pc || this.disposed) return;
    const sender = this.pc.getSenders().find((s) => s.track?.kind === 'audio' || (!s.track && this.localStream?.getAudioTracks().length));
    if (!sender) return;
    const target = nextTrack || this.localStream?.getAudioTracks()[0] || null;
    if (!target) return;
    target.enabled = !this.isAudioMuted;
    if (sender.track === target) return;
    try {
      await sender.replaceTrack(target);
    } catch {
      // keep existing track if replaceTrack is unsupported on this runtime
    }
  }

  async replaceVideoTrack(nextTrack: MediaStreamTrack | null): Promise<void> {
    if (!this.pc || this.disposed || this.isScreenSharing) return;
    const sender = this.pc
      .getSenders()
      .find(
        (s) =>
          s.track?.kind === 'video' ||
          (!s.track && Boolean(this.localStream?.getVideoTracks().length))
      );
    if (!sender) return;
    const target = nextTrack || this.localStream?.getVideoTracks()[0] || null;
    if (!target) return;
    target.enabled = !this.isVideoOff;
    if (sender.track === target) return;
    try {
      await sender.replaceTrack(target);
    } catch {
      // keep existing raw camera track if replaceTrack is unsupported on this runtime
    }
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    if (!this.pc) throw new Error('Peer connection not initialized.');
    try {
      const channel = this.pc.createDataChannel('vio-effects', { ordered: true });
      this.bindEffectChannel(channel);
    } catch {
      // DataChannel is optional for older WebViews
    }
    const offer = await this.pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: Boolean(this.localStream?.getVideoTracks().length),
    });
    await this.pc.setLocalDescription(offer);
    return offer;
  }

  async createAnswer(remoteOffer: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> {
    if (!this.pc || this.disposed || this.pc.signalingState === 'closed') {
      throw new Error('Peer connection not initialized.');
    }
    await this.pc.setRemoteDescription(new RTCSessionDescription(remoteOffer));
    await this.flushPendingCandidates();
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return answer;
  }

  async applyRemoteAnswer(remoteAnswer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.pc || this.disposed || this.pc.signalingState === 'closed') return;
    if (this.pc.currentRemoteDescription) return;
    await this.pc.setRemoteDescription(new RTCSessionDescription(remoteAnswer));
    await this.flushPendingCandidates();
  }

  async addRemoteIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.disposed || !this.pc || this.pc.signalingState === 'closed') return;
    if (!this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // stale or duplicate candidates can arrive safely out of order
    }
  }

  private async flushPendingCandidates(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queued = [...this.pendingCandidates];
    this.pendingCandidates = [];
    for (const c of queued) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // ignore stale candidate
      }
    }
  }

  setAudioMuted(muted: boolean): void {
    this.isAudioMuted = muted;
    this.localStream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
    this.pc?.getSenders().forEach((sender) => {
      if (sender.track && sender.track.kind === 'audio') {
        sender.track.enabled = !muted;
      }
    });
  }

  setVideoOff(off: boolean): void {
    this.isVideoOff = off;
    this.localStream?.getVideoTracks().forEach((track) => {
      track.enabled = !off;
    });
    this.pc?.getSenders().forEach((sender) => {
      if (sender.track && sender.track.kind === 'video') {
        sender.track.enabled = !off;
      }
    });
  }

  async switchCamera(): Promise<'user' | 'environment'> {
    if (!this.pc || !this.localStream) {
      throw new Error('No active video call to switch camera.');
    }
    const nextFacing: 'user' | 'environment' =
      this.currentFacingMode === 'user' ? 'environment' : 'user';
    const nextStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { exact: nextFacing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    }).catch(() =>
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      })
    );

    const nextVideoTrack = nextStream.getVideoTracks()[0];
    if (!nextVideoTrack) {
      nextStream.getTracks().forEach((t) => t.stop());
      throw new Error('Could not access the alternate camera.');
    }

    const oldVideoTrack = this.localStream.getVideoTracks()[0];
    if (oldVideoTrack) {
      nextVideoTrack.enabled = oldVideoTrack.enabled;
    }

    const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (sender) {
      await sender.replaceTrack(nextVideoTrack);
    }

    if (oldVideoTrack) {
      this.localStream.removeTrack(oldVideoTrack);
      oldVideoTrack.stop();
    }
    this.localStream.addTrack(nextVideoTrack);
    this.currentFacingMode = nextFacing;
    this.callbacks.onLocalStream(this.localStream);
    return nextFacing;
  }

  async toggleScreenShare(onEnded?: () => void): Promise<boolean> {
    if (!this.pc || !this.localStream || this.disposed) {
      throw new Error('No active call for screen sharing.');
    }
    if (this.isScreenSharing) {
      await this.stopScreenShare();
      return false;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Screen sharing is not supported on this browser or WebView.');
    }
    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      throw new Error('No screen video track was selected.');
    }

    const currentVideoTrack = this.localStream.getVideoTracks()[0] || null;
    if (currentVideoTrack && !this.savedCameraTrack) {
      this.savedCameraTrack = currentVideoTrack;
    }

    const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (videoSender) {
      await videoSender.replaceTrack(screenTrack);
    }
    if (currentVideoTrack) {
      this.localStream.removeTrack(currentVideoTrack);
    }
    this.localStream.addTrack(screenTrack);
    this.screenStream = displayStream;
    this.isScreenSharing = true;
    screenTrack.onended = () => {
      void this.stopScreenShare().finally(() => onEnded?.());
    };
    this.callbacks.onLocalStream(this.localStream);
    return true;
  }

  async stopScreenShare(): Promise<void> {
    if (!this.screenStream && !this.isScreenSharing) return;
    const screenTracks = this.screenStream?.getVideoTracks() || [];
    if (this.localStream) {
      for (const st of screenTracks) {
        this.localStream.removeTrack(st);
      }
    }
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    const restoreTrack = this.savedCameraTrack;
    this.savedCameraTrack = null;
    this.isScreenSharing = false;

    if (restoreTrack && restoreTrack.readyState === 'live') {
      const videoSender = this.pc?.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(restoreTrack).catch(() => {});
      }
      this.localStream?.addTrack(restoreTrack);
      if (this.localStream) {
        this.callbacks.onLocalStream(this.localStream);
      }
    }
  }

  async getConnectionQuality(): Promise<{ quality: 'hd' | 'good' | 'low'; rttMs: number | null }> {
    if (!this.pc || this.disposed) {
      return { quality: 'good', rttMs: null };
    }
    try {
      const stats = await this.pc.getStats();
      let rttMs: number | null = null;
      let lossRatio = 0;
      stats.forEach((report) => {
        if (report.type === 'candidate-pair' && report.state === 'succeeded' && typeof report.currentRoundTripTime === 'number') {
          rttMs = Math.round(report.currentRoundTripTime * 1000);
        }
        if (report.type === 'inbound-rtp' && (report.kind === 'video' || report.kind === 'audio')) {
          const lost = Number(report.packetsLost || 0);
          const received = Number(report.packetsReceived || 0);
          const total = lost + received;
          if (total > 0) {
            lossRatio = Math.max(lossRatio, lost / total);
          }
        }
      });

      let quality: 'hd' | 'good' | 'low' = 'hd';
      if ((rttMs !== null && rttMs > 280) || lossRatio > 0.08) {
        quality = 'low';
      } else if ((rttMs !== null && rttMs > 120) || lossRatio > 0.03) {
        quality = 'good';
      }

      // Adaptive outgoing video bitrate hint based on measured connection quality
      const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender && typeof videoSender.getParameters === 'function' && typeof videoSender.setParameters === 'function') {
        const params = videoSender.getParameters();
        if (params.encodings && params.encodings.length > 0) {
          const targetMax = quality === 'low' ? 350_000 : quality === 'good' ? 900_000 : 1_800_000;
          if (params.encodings[0].maxBitrate !== targetMax) {
            params.encodings[0].maxBitrate = targetMax;
            void videoSender.setParameters(params).catch(() => {});
          }
        }
      }

      return { quality, rttMs };
    } catch {
      return { quality: 'good', rttMs: null };
    }
  }

  private clearDisconnectTimer(): void {
    if (this.disconnectTimer !== null) {
      window.clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearDisconnectTimer();
    this.pendingCandidates = [];
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((track) => track.stop());
      this.screenStream = null;
    }
    if (this.savedCameraTrack) {
      this.savedCameraTrack.stop();
      this.savedCameraTrack = null;
    }
    this.isScreenSharing = false;
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }
    if (this.remoteStream) {
      this.remoteStream.getTracks().forEach((track) => track.stop());
      this.remoteStream = null;
    }
    if (this.effectChannel) {
      try {
        this.effectChannel.onmessage = null;
        this.effectChannel.close();
      } catch {
        // already closed
      }
      this.effectChannel = null;
    }
    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.onconnectionstatechange = null;
      this.pc.ondatachannel = null;
      try {
        this.pc.close();
      } catch {
        // already closed
      }
      this.pc = null;
    }
  }
}
