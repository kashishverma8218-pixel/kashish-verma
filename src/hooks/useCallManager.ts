import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CALL_CONNECT_TIMEOUT_MS,
  CALL_RING_TIMEOUT_MS,
  CALL_TERMINAL_DISMISS_MS,
  CallEndReason,
  CallMode,
  CallSessionDocument,
  CallUiPhase,
} from '../types/calls';
import { DmParticipantProfile } from '../types/messages';
import { CallEffectEvent } from '../types/callEffects';
import {
  acceptCallDoc,
  addIceCandidateDoc,
  canStartCall,
  createCallOfferDoc,
  fetchIceServers,
  generateCallId,
  getCallErrorMessage,
  isTerminalCallStatus,
  shouldSurfaceIncomingCall,
  subscribeCallDoc,
  subscribeIncomingCalls,
  subscribeRemoteIceCandidates,
  updateCallStatusDoc,
  WebRtcCallController,
} from '../services/callService';
import {
  playVioSound,
  setCallActiveForSounds,
  startIncomingCallRingtone,
  stopIncomingCallRingtone,
} from '../services/vioSoundService';

export interface ActiveCallSnapshot {
  callId: string;
  conversationId: string;
  mode: CallMode;
  direction: 'outgoing' | 'incoming';
  peer: DmParticipantProfile;
  phase: CallUiPhase;
  statusText: string;
  errorText: string | null;
  turnConfigured: boolean;
  isAudioMuted: boolean;
  isVideoOff: boolean;
  isSpeakerOn: boolean;
  isScreenSharing?: boolean;
  networkQuality?: 'hd' | 'good' | 'low' | null;
  rttMs?: number | null;
  facingMode: 'user' | 'environment';
  durationSeconds: number;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
}

interface UseCallManagerParams {
  currentUser: DmParticipantProfile | null;
  blockedUserIds: Set<string>;
}

export function useCallManager({ currentUser, blockedUserIds }: UseCallManagerParams) {
  const [activeCall, setActiveCall] = useState<ActiveCallSnapshot | null>(null);
  const [callNotice, setCallNotice] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [remoteEffectEvent, setRemoteEffectEvent] = useState<CallEffectEvent | null>(null);

  const controllerRef = useRef<WebRtcCallController | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const callDocUnsubRef = useRef<(() => void) | null>(null);
  const iceUnsubRef = useRef<(() => void) | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const incomingDocRef = useRef<CallSessionDocument | null>(null);
  const blockedIdsRef = useRef<Set<string>>(blockedUserIds);
  const handledBusyCallIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    blockedIdsRef.current = blockedUserIds;
  }, [blockedUserIds]);

  const showNotice = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setCallNotice({ text, tone });
    window.setTimeout(() => {
      setCallNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const clearTimers = useCallback(() => {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    startedAtRef.current = null;
  }, []);

  const cleanupTransport = useCallback(() => {
    clearTimers();
    if (callDocUnsubRef.current) {
      callDocUnsubRef.current();
      callDocUnsubRef.current = null;
    }
    if (iceUnsubRef.current) {
      iceUnsubRef.current();
      iceUnsubRef.current = null;
    }
    if (controllerRef.current) {
      controllerRef.current.dispose();
      controllerRef.current = null;
    }
  }, [clearTimers]);

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current !== null) return;
    startedAtRef.current = Date.now();
    durationTimerRef.current = window.setInterval(() => {
      if (!startedAtRef.current) return;
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setActiveCall((prev) => (prev ? { ...prev, durationSeconds: elapsed } : prev));
    }, 1000);
  }, []);

  const finishCallUi = useCallback(
    (statusText: string, errorText: string | null = null) => {
      stopIncomingCallRingtone();
      playVioSound('call-ended', { forceBypassGap: true });
      cleanupTransport();
      incomingDocRef.current = null;
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              phase: 'ended',
              statusText,
              errorText,
              localStream: null,
              remoteStream: null,
            }
          : null
      );
      dismissTimerRef.current = window.setTimeout(() => {
        activeCallIdRef.current = null;
        setActiveCall(null);
      }, errorText ? CALL_TERMINAL_DISMISS_MS + 1200 : CALL_TERMINAL_DISMISS_MS);
    },
    [cleanupTransport]
  );

  const mapTerminalLabel = (endReason?: CallEndReason | null, status?: string): string => {
    if (endReason === 'rejected') return 'Call declined';
    if (endReason === 'busy') return 'User is busy on another call';
    if (endReason === 'missed') return 'No answer';
    if (endReason === 'cancelled') return 'Call cancelled';
    if (endReason === 'permission_denied') return 'Permission denied';
    if (endReason === 'network_error' || status === 'failed') return 'Connection failed';
    return 'Call ended';
  };

  // Global incoming call listener (rings on any page while signed in)
  useEffect(() => {
    const uid = currentUser?.uid;
    if (!uid) {
      cleanupTransport();
      activeCallIdRef.current = null;
      incomingDocRef.current = null;
      setActiveCall(null);
      return;
    }

    const unsub = subscribeIncomingCalls(
      uid,
      (incomingList) => {
        for (const call of incomingList) {
          const decision = shouldSurfaceIncomingCall({
            call,
            currentUserId: uid,
            activeCallId: activeCallIdRef.current,
            blockedUserIds: blockedIdsRef.current,
          });
          if (decision === 'busy' && !handledBusyCallIdsRef.current.has(call.id)) {
            handledBusyCallIdsRef.current.add(call.id);
            void updateCallStatusDoc(call.id, 'rejected', 'busy').catch(() => {});
            continue;
          }
          if (decision === 'ring' && activeCallIdRef.current !== call.id) {
            activeCallIdRef.current = call.id;
            incomingDocRef.current = call;
            setActiveCall({
              callId: call.id,
              conversationId: call.conversationId,
              mode: call.mode,
              direction: 'incoming',
              peer: call.callerProfile,
              phase: 'incoming',
              statusText: call.mode === 'video' ? 'Incoming video call...' : 'Incoming audio call...',
              errorText: null,
              turnConfigured: false,
              isAudioMuted: false,
              isVideoOff: call.mode === 'audio',
              isSpeakerOn: true,
              facingMode: 'user',
              durationSeconds: 0,
              localStream: null,
              remoteStream: null,
            });

            startIncomingCallRingtone();

            // Callee-side ring timeout so a crashed caller never leaves the phone ringing forever
            if (ringTimeoutRef.current !== null) {
              window.clearTimeout(ringTimeoutRef.current);
            }
            ringTimeoutRef.current = window.setTimeout(() => {
              if (activeCallIdRef.current !== call.id) return;
              if (incomingDocRef.current?.status !== 'ringing') return;
              void updateCallStatusDoc(call.id, 'missed', 'missed').catch(() => {});
              finishCallUi('Missed call');
            }, CALL_RING_TIMEOUT_MS);

            // Subscribe to cancel/missed updates while ringing
            if (callDocUnsubRef.current) callDocUnsubRef.current();
            callDocUnsubRef.current = subscribeCallDoc(call.id, (updated) => {
              if (!updated || activeCallIdRef.current !== call.id) return;
              incomingDocRef.current = updated;
              if (isTerminalCallStatus(updated.status)) {
                finishCallUi(mapTerminalLabel(updated.endReason, updated.status));
              }
            });
            break;
          }
        }
      },
      () => {
        // Call signaling rules may not be deployed yet — stay silent during passive page loads.
      }
    );

    return () => {
      unsub();
    };
  }, [currentUser?.uid, cleanupTransport, finishCallUi]);

  // Keep global sound service aware of active/incoming calls without re-running every second on duration ticks
  const isCallPhaseActive = Boolean(activeCall && activeCall.phase !== 'ended');
  useEffect(() => {
    setCallActiveForSounds(isCallPhaseActive);
    return () => {
      if (!isCallPhaseActive) return;
      setCallActiveForSounds(false);
    };
  }, [isCallPhaseActive]);

  // Poll WebRTC connection quality & apply adaptive bitrate hint while connected
  useEffect(() => {
    if (activeCall?.phase !== 'connected') return;
    const callId = activeCall.callId;
    const timer = window.setInterval(() => {
      const controller = controllerRef.current;
      if (!controller || activeCallIdRef.current !== callId) return;
      void controller.getConnectionQuality().then(({ quality, rttMs }) => {
        setActiveCall((prev) =>
          prev && prev.callId === callId
            ? { ...prev, networkQuality: quality, rttMs }
            : prev
        );
      });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activeCall?.phase, activeCall?.callId]);

  // Clean up media & listeners on app unmount
  useEffect(() => {
    return () => {
      stopIncomingCallRingtone();
      setCallActiveForSounds(false);
      cleanupTransport();
    };
  }, [cleanupTransport]);

  const startCall = useCallback(
    async (params: {
      conversationId: string;
      callee: DmParticipantProfile;
      mode: CallMode;
    }) => {
      const check = canStartCall({
        callerId: currentUser?.uid,
        calleeId: params.callee.uid,
        conversationId: params.conversationId,
        hasActiveCall: Boolean(activeCallIdRef.current),
        isBlocked: blockedIdsRef.current.has(params.callee.uid),
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      });
      if (!check.ok) {
        showNotice(check.reason, 'error');
        return;
      }
      if (!currentUser) return;

      const callId = generateCallId(params.conversationId);
      activeCallIdRef.current = callId;
      cleanupTransport();

      setActiveCall({
        callId,
        conversationId: params.conversationId,
        mode: params.mode,
        direction: 'outgoing',
        peer: params.callee,
        phase: 'outgoing',
        statusText: 'Calling...',
        errorText: null,
        turnConfigured: false,
        isAudioMuted: false,
        isVideoOff: params.mode === 'audio',
        isSpeakerOn: true,
        facingMode: 'user',
        durationSeconds: 0,
        localStream: null,
        remoteStream: null,
      });

      try {
        const iceConfig = await fetchIceServers();
        if (activeCallIdRef.current !== callId) return;

        setActiveCall((prev) =>
          prev && prev.callId === callId ? { ...prev, turnConfigured: iceConfig.turnConfigured } : prev
        );

        let callDocReady = false;
        const bufferedLocalCandidates: RTCIceCandidate[] = [];

        const controller = new WebRtcCallController({
          onLocalStream: (stream) => {
            setActiveCall((prev) => (prev && prev.callId === callId ? { ...prev, localStream: stream } : prev));
          },
          onRemoteStream: (stream) => {
            setActiveCall((prev) => (prev && prev.callId === callId ? { ...prev, remoteStream: stream } : prev));
          },
          onConnectionState: (state) => {
            if (activeCallIdRef.current !== callId) return;
            if (state === 'connected') {
              if (connectTimeoutRef.current !== null) {
                window.clearTimeout(connectTimeoutRef.current);
                connectTimeoutRef.current = null;
              }
              stopIncomingCallRingtone();
              playVioSound('call-connected', { forceBypassGap: true });
              startDurationTimer();
              setActiveCall((prev) =>
                prev ? { ...prev, phase: 'connected', statusText: 'Connected' } : prev
              );
            } else if (state === 'reconnecting') {
              setActiveCall((prev) =>
                prev ? { ...prev, phase: 'reconnecting', statusText: 'Reconnecting...' } : prev
              );
            } else if (state === 'failed') {
              void updateCallStatusDoc(callId, 'failed', 'network_error').catch(() => {});
              finishCallUi('Connection failed', 'Could not establish a media connection. Check network or TURN setup.');
            }
          },
          onLocalIceCandidate: (candidate) => {
            if (!callDocReady) {
              bufferedLocalCandidates.push(candidate);
              return;
            }
            void addIceCandidateDoc(callId, 'caller', candidate).catch(() => {});
          },
          onEffectEvent: (evt) => {
            if (activeCallIdRef.current === callId) {
              setRemoteEffectEvent({ ...evt });
            }
          },
        });
        controllerRef.current = controller;

        await controller.init(params.mode, iceConfig.iceServers);
        if (activeCallIdRef.current !== callId) {
          controller.dispose();
          return;
        }

        const offer = await controller.createOffer();
        await createCallOfferDoc({
          callId,
          conversationId: params.conversationId,
          caller: currentUser,
          callee: params.callee,
          mode: params.mode,
          offer,
        });

        if (activeCallIdRef.current !== callId) {
          void updateCallStatusDoc(callId, 'ended', 'cancelled').catch(() => {});
          controller.dispose();
          return;
        }

        // Flush early ICE candidates gathered while creating the Firestore call document
        callDocReady = true;
        for (const buffered of bufferedLocalCandidates.splice(0)) {
          void addIceCandidateDoc(callId, 'caller', buffered).catch(() => {});
        }

        setActiveCall((prev) =>
          prev && prev.callId === callId ? { ...prev, statusText: 'Ringing...' } : prev
        );

        // Ring timeout -> missed
        ringTimeoutRef.current = window.setTimeout(() => {
          if (activeCallIdRef.current !== callId) return;
          void updateCallStatusDoc(callId, 'missed', 'missed').catch(() => {});
          finishCallUi('No answer');
        }, CALL_RING_TIMEOUT_MS);

        // Listen for callee ICE candidates
        iceUnsubRef.current = subscribeRemoteIceCandidates(callId, 'callee', (candidate) => {
          void controller.addRemoteIceCandidate(candidate).catch(() => {});
        });

        // Listen for answer / reject / end
        callDocUnsubRef.current = subscribeCallDoc(
          callId,
          (docData) => {
            if (!docData || activeCallIdRef.current !== callId) return;
            if (docData.status === 'accepted' && docData.answer) {
              if (ringTimeoutRef.current !== null) {
                window.clearTimeout(ringTimeoutRef.current);
                ringTimeoutRef.current = null;
              }
              setActiveCall((prev) =>
                prev && prev.phase === 'outgoing'
                  ? { ...prev, phase: 'connecting', statusText: 'Connecting...' }
                  : prev
              );
              if (connectTimeoutRef.current === null) {
                connectTimeoutRef.current = window.setTimeout(() => {
                  if (activeCallIdRef.current !== callId) return;
                  void updateCallStatusDoc(callId, 'failed', 'network_error').catch(() => {});
                  finishCallUi(
                    'Connection failed',
                    'Could not connect audio/video on this network. Try Wi-Fi or configure a TURN relay server for mobile data.'
                  );
                }, CALL_CONNECT_TIMEOUT_MS);
              }
              void controller.applyRemoteAnswer(docData.answer).catch((err) => {
                if (activeCallIdRef.current === callId) {
                  finishCallUi('Connection failed', getCallErrorMessage(err, params.mode));
                }
              });
            } else if (isTerminalCallStatus(docData.status)) {
              finishCallUi(mapTerminalLabel(docData.endReason, docData.status));
            }
          },
          (err) => {
            finishCallUi('Call failed', getCallErrorMessage(err, params.mode));
          }
        );
      } catch (err) {
        const message = getCallErrorMessage(err, params.mode);
        finishCallUi('Unable to start call', message);
      }
    },
    [currentUser, cleanupTransport, finishCallUi, showNotice, startDurationTimer]
  );

  const acceptIncomingCall = useCallback(async () => {
    const incoming = incomingDocRef.current;
    if (!incoming || activeCallIdRef.current !== incoming.id) return;
    if (incoming.status !== 'ringing') {
      finishCallUi(mapTerminalLabel(incoming.endReason, incoming.status));
      return;
    }
    stopIncomingCallRingtone();
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }

    setActiveCall((prev) =>
      prev && prev.callId === incoming.id
        ? { ...prev, phase: 'connecting', statusText: 'Connecting...' }
        : prev
    );

    try {
      const iceConfig = await fetchIceServers();
      if (activeCallIdRef.current !== incoming.id) return;

      setActiveCall((prev) =>
        prev && prev.callId === incoming.id ? { ...prev, turnConfigured: iceConfig.turnConfigured } : prev
      );

      let answerPublished = false;
      const bufferedCalleeCandidates: RTCIceCandidate[] = [];

      const controller = new WebRtcCallController({
        onLocalStream: (stream) => {
          setActiveCall((prev) =>
            prev && prev.callId === incoming.id ? { ...prev, localStream: stream } : prev
          );
        },
        onRemoteStream: (stream) => {
          setActiveCall((prev) =>
            prev && prev.callId === incoming.id ? { ...prev, remoteStream: stream } : prev
          );
        },
        onConnectionState: (state) => {
          if (activeCallIdRef.current !== incoming.id) return;
          if (state === 'connected') {
            if (connectTimeoutRef.current !== null) {
              window.clearTimeout(connectTimeoutRef.current);
              connectTimeoutRef.current = null;
            }
            stopIncomingCallRingtone();
            playVioSound('call-connected', { forceBypassGap: true });
            startDurationTimer();
            setActiveCall((prev) =>
              prev ? { ...prev, phase: 'connected', statusText: 'Connected' } : prev
            );
          } else if (state === 'reconnecting') {
            setActiveCall((prev) =>
              prev ? { ...prev, phase: 'reconnecting', statusText: 'Reconnecting...' } : prev
            );
          } else if (state === 'failed') {
            void updateCallStatusDoc(incoming.id, 'failed', 'network_error').catch(() => {});
            finishCallUi('Connection failed', 'Could not establish a media connection. Check network or TURN setup.');
          }
        },
        onLocalIceCandidate: (candidate) => {
          if (!answerPublished) {
            bufferedCalleeCandidates.push(candidate);
            return;
          }
          void addIceCandidateDoc(incoming.id, 'callee', candidate).catch(() => {});
        },
        onEffectEvent: (evt) => {
          if (activeCallIdRef.current === incoming.id) {
            setRemoteEffectEvent({ ...evt });
          }
        },
      });
      controllerRef.current = controller;

      await controller.init(incoming.mode, iceConfig.iceServers);
      if (activeCallIdRef.current !== incoming.id || incomingDocRef.current?.status !== 'ringing') {
        controller.dispose();
        return;
      }

      // Start listening for caller ICE candidates right away (controller buffers until remoteDescription is set)
      iceUnsubRef.current = subscribeRemoteIceCandidates(incoming.id, 'caller', (candidate) => {
        void controller.addRemoteIceCandidate(candidate).catch(() => {});
      });

      const answer = await controller.createAnswer(incoming.offer);
      if (activeCallIdRef.current !== incoming.id || incomingDocRef.current?.status !== 'ringing') {
        controller.dispose();
        return;
      }
      await acceptCallDoc(incoming.id, answer);
      answerPublished = true;
      for (const buffered of bufferedCalleeCandidates.splice(0)) {
        void addIceCandidateDoc(incoming.id, 'callee', buffered).catch(() => {});
      }

      if (connectTimeoutRef.current === null) {
        connectTimeoutRef.current = window.setTimeout(() => {
          if (activeCallIdRef.current !== incoming.id) return;
          void updateCallStatusDoc(incoming.id, 'failed', 'network_error').catch(() => {});
          finishCallUi(
            'Connection failed',
            'Could not connect audio/video on this network. Try Wi-Fi or configure a TURN relay server for mobile data.'
          );
        }, CALL_CONNECT_TIMEOUT_MS);
      }
    } catch (err) {
      const message = getCallErrorMessage(err, incoming.mode);
      const errName = (err as { name?: string } | null)?.name || '';
      const isPermErr = errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
      if (incomingDocRef.current?.status === 'ringing') {
        void updateCallStatusDoc(
          incoming.id,
          'failed',
          isPermErr ? 'permission_denied' : 'network_error'
        ).catch(() => {});
      }
      finishCallUi('Unable to join call', message);
      showNotice(message, 'error');
    }
  }, [finishCallUi, showNotice, startDurationTimer]);

  const rejectIncomingCall = useCallback(async () => {
    const callId = activeCallIdRef.current;
    if (!callId) return;
    void updateCallStatusDoc(callId, 'rejected', 'rejected').catch(() => {});
    finishCallUi('Call declined');
  }, [finishCallUi]);

  const endActiveCall = useCallback(async () => {
    const callId = activeCallIdRef.current;
    if (!callId) return;
    const isRingingOutgoing = activeCall?.phase === 'outgoing';
    const status = 'ended';
    const reason: CallEndReason = isRingingOutgoing ? 'cancelled' : 'completed';
    void updateCallStatusDoc(callId, status, reason).catch(() => {});
    finishCallUi(isRingingOutgoing ? 'Call cancelled' : 'Call ended');
  }, [activeCall?.phase, finishCallUi]);

  const toggleMute = useCallback(() => {
    setActiveCall((prev) => {
      if (!prev) return prev;
      const next = !prev.isAudioMuted;
      controllerRef.current?.setAudioMuted(next);
      return { ...prev, isAudioMuted: next };
    });
  }, []);

  const toggleVideo = useCallback(() => {
    setActiveCall((prev) => {
      if (!prev || prev.mode !== 'video') return prev;
      const next = !prev.isVideoOff;
      controllerRef.current?.setVideoOff(next);
      return { ...prev, isVideoOff: next };
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setActiveCall((prev) => (prev ? { ...prev, isSpeakerOn: !prev.isSpeakerOn } : prev));
  }, []);

  const switchCamera = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    try {
      const nextFacing = await controller.switchCamera();
      setActiveCall((prev) => (prev ? { ...prev, facingMode: nextFacing } : prev));
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Camera switching is not supported on this device.', 'error');
    }
  }, [showNotice]);

  const toggleScreenShare = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    try {
      const active = await controller.toggleScreenShare(() => {
        setActiveCall((prev) => (prev ? { ...prev, isScreenSharing: false } : prev));
      });
      setActiveCall((prev) => (prev ? { ...prev, isScreenSharing: active } : prev));
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Screen sharing is not supported on this device.',
        'error'
      );
    }
  }, [showNotice]);

  const sendEffectEvent = useCallback((event: CallEffectEvent): boolean => {
    return controllerRef.current?.sendEffectEvent(event) ?? false;
  }, []);

  const replaceAudioTrack = useCallback(async (track: MediaStreamTrack | null): Promise<void> => {
    await controllerRef.current?.replaceAudioTrack(track);
  }, []);

  const replaceVideoTrack = useCallback(async (track: MediaStreamTrack | null): Promise<void> => {
    await controllerRef.current?.replaceVideoTrack(track);
  }, []);

  const dismissCallOverlay = useCallback(() => {
    stopIncomingCallRingtone();
    setCallActiveForSounds(false);
    cleanupTransport();
    activeCallIdRef.current = null;
    incomingDocRef.current = null;
    setRemoteEffectEvent(null);
    setActiveCall(null);
  }, [cleanupTransport]);

  return {
    activeCall,
    callNotice,
    remoteEffectEvent,
    localUserId: currentUser?.uid || null,
    startCall,
    acceptIncomingCall,
    rejectIncomingCall,
    endActiveCall,
    toggleMute,
    toggleVideo,
    toggleSpeaker,
    switchCamera,
    toggleScreenShare,
    sendEffectEvent,
    replaceAudioTrack,
    replaceVideoTrack,
    dismissCallOverlay,
  };
}
