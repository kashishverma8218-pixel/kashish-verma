import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  SwitchCamera,
  CheckCircle2,
  WifiOff,
  Sparkles,
  Eye,
  EyeOff,
  X,
  MonitorUp,
  Minimize2,
  Maximize2,
  Signal,
} from 'lucide-react';
import { ActiveCallSnapshot } from '../../hooks/useCallManager';
import { formatCallDuration } from '../../services/callHelpers';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';
import {
  CallEffectEvent,
  CallEffectsState,
  DEFAULT_CALL_EFFECTS_STATE,
  FloatingOverlayItem,
  GESTURE_PRESETS,
  GestureId,
  PinnedStickerItem,
  REACTION_PRESETS,
  ReactionId,
} from '../../types/callEffects';
import {
  buildCssFilterString,
  countActiveEffects,
  getActiveEffectSummaryLabel,
  getAutoFrameScale,
  getBackgroundBlurPx,
  shouldUseLowPowerFallback,
} from '../../services/callEffectsHelpers';
import { CallAudioEffectsEngine } from '../../services/callAudioEffects';
import { LiveStreamFilterProcessor } from '../../services/vioFilterEngine';
import {
  callEffectsStateToVideoAdjustments,
  isFilterConfigNeutral,
} from '../../types/videoFilters';
import { CallEffectsTray } from './CallEffectsTray';
import {
  ArOverlayLayer,
  BackgroundAmbienceLayer,
  FloatingReactionsLayer,
  ScreenEdgeAmbientPulse,
} from './CallEffectsOverlays';

interface CallOverlayProps {
  call: ActiveCallSnapshot | null;
  remoteEffectEvent?: CallEffectEvent | null;
  localUserId?: string | null;
  onAccept: () => void;
  onReject: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onToggleSpeaker: () => void;
  onSwitchCamera: () => void;
  onToggleScreenShare?: () => void;
  onSendEffectEvent?: (event: CallEffectEvent) => boolean;
  onReplaceAudioTrack?: (track: MediaStreamTrack | null) => Promise<void>;
  onReplaceVideoTrack?: (track: MediaStreamTrack | null) => Promise<void>;
  onDismiss: () => void;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  remoteEffectEvent = null,
  localUserId = null,
  onAccept,
  onReject,
  onEnd,
  onToggleMute,
  onToggleVideo,
  onToggleSpeaker,
  onSwitchCamera,
  onToggleScreenShare,
  onSendEffectEvent,
  onReplaceAudioTrack,
  onReplaceVideoTrack,
  onDismiss,
}) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const audioEngineRef = useRef<CallAudioEffectsEngine | null>(null);
  const videoProcessorRef = useRef<LiveStreamFilterProcessor | null>(null);
  const videoProcessorTrackIdRef = useRef<string | null>(null);
  const lastRemoteEventTsRef = useRef<number>(0);

  const [effectsOpen, setEffectsOpen] = useState(false);
  const [processedStream, setProcessedStream] = useState<MediaStream | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [effectState, setEffectState] = useState<CallEffectsState>(DEFAULT_CALL_EFFECTS_STATE);
  const [floatingItems, setFloatingItems] = useState<FloatingOverlayItem[]>([]);
  const [pinnedSticker, setPinnedSticker] = useState<PinnedStickerItem | null>(null);
  const [waveActive, setWaveActive] = useState(false);
  const [speakerVolume, setSpeakerVolume] = useState(0);
  const [pulseColor, setPulseColor] = useState('#00CFE8');
  const [bgError, setBgError] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [peerAvatarFailed, setPeerAvatarFailed] = useState(false);
  const [audioEngineActive, setAudioEngineActive] = useState(false);
  const [batteryInfo, setBatteryInfo] = useState<{ level: number | null; charging: boolean | null }>({
    level: null,
    charging: null,
  });

  const isVideo = call?.mode === 'video';
  const isIncoming = call?.phase === 'incoming';
  const isConnected = call?.phase === 'connected';
  const isEnded = call?.phase === 'ended';
  const isReconnecting = call?.phase === 'reconnecting';
  const hasRemoteVideo = Boolean(
    isVideo &&
      isConnected &&
      call?.remoteStream &&
      call.remoteStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const remoteTrackCount = call?.remoteStream?.getTracks().length ?? 0;
  const localTrackCount = call?.localStream?.getTracks().length ?? 0;

  useEffect(() => {
    setPeerAvatarFailed(false);
  }, [call?.peer.avatar]);

  // Detect OS prefers-reduced-motion & low battery status
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (evt: MediaQueryListEvent) => setReducedMotion(evt.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  useEffect(() => {
    const nav = navigator as unknown as {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (t: string, cb: () => void) => void;
        removeEventListener: (t: string, cb: () => void) => void;
      }>;
    };
    if (!nav.getBattery) return;
    let active = true;
    let batteryObj: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const sync = () => {
      if (!active || !batteryObj) return;
      setBatteryInfo({ level: batteryObj.level, charging: batteryObj.charging });
    };
    nav
      .getBattery()
      .then((bat) => {
        if (!active) return;
        batteryObj = bat;
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
      })
      .catch(() => {});
    return () => {
      active = false;
      batteryObj?.removeEventListener('levelchange', sync);
      batteryObj?.removeEventListener('chargingchange', sync);
    };
  }, []);

  const deviceMemory =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null
      : null;

  const fallback = useMemo(
    () =>
      shouldUseLowPowerFallback({
        reducedMotion,
        batteryLevel: batteryInfo.level,
        charging: batteryInfo.charging,
        deviceMemory,
      }),
    [reducedMotion, batteryInfo.level, batteryInfo.charging, deviceMemory]
  );

  // Compute shared filter adjustments for WebGL outgoing video pipeline
  const videoFilterAdj = useMemo(
    () => callEffectsStateToVideoAdjustments(effectState),
    [effectState]
  );
  const rawVideoTrack = call?.localStream?.getVideoTracks()[0] || null;
  const rawVideoTrackId = rawVideoTrack?.id || null;
  const wantsProcessedVideo = Boolean(
    isVideo &&
      !isEnded &&
      !call?.isVideoOff &&
      !call?.isScreenSharing &&
      call?.localStream &&
      rawVideoTrack &&
      !effectState.rawBypass &&
      !isFilterConfigNeutral(videoFilterAdj)
  );

  // Attach/update/dispose real-time WebGL video filter processor and replace outgoing WebRTC video track
  useEffect(() => {
    if (!wantsProcessedVideo || !call?.localStream || !rawVideoTrackId) {
      if (videoProcessorRef.current) {
        videoProcessorRef.current.dispose();
        videoProcessorRef.current = null;
        videoProcessorTrackIdRef.current = null;
        setProcessedStream(null);
        void onReplaceVideoTrack?.(null);
      }
      return;
    }

    const mirror = call.facingMode === 'user';
    const maxEdge = fallback.lowPower ? 480 : 720;
    const targetFps = fallback.lowPower ? 18 : 24;

    if (
      !videoProcessorRef.current ||
      videoProcessorTrackIdRef.current !== rawVideoTrackId
    ) {
      videoProcessorRef.current?.dispose();
      const processor = new LiveStreamFilterProcessor(videoFilterAdj);
      const out = processor.attach(call.localStream, {
        mirror,
        lowPower: fallback.lowPower,
        maxEdge,
        targetFps,
      });
      const outTrack = processor.getVideoTrack();
      if (out && outTrack) {
        videoProcessorRef.current = processor;
        videoProcessorTrackIdRef.current = rawVideoTrackId;
        setProcessedStream(out);
        void onReplaceVideoTrack?.(outTrack);
      } else {
        processor.dispose();
        videoProcessorRef.current = null;
        videoProcessorTrackIdRef.current = null;
        setProcessedStream(null);
        void onReplaceVideoTrack?.(null);
      }
    } else {
      videoProcessorRef.current.setConfig(videoFilterAdj);
      videoProcessorRef.current.setOptions({
        mirror,
        lowPower: fallback.lowPower,
        maxEdge,
        targetFps,
      });
    }
  }, [
    wantsProcessedVideo,
    call?.localStream,
    call?.facingMode,
    rawVideoTrackId,
    videoFilterAdj,
    fallback.lowPower,
    onReplaceVideoTrack,
  ]);

  useEffect(() => {
    return () => {
      videoProcessorRef.current?.dispose();
      videoProcessorRef.current = null;
      videoProcessorTrackIdRef.current = null;
      setProcessedStream(null);
    };
  }, [call?.callId]);

  // Bind local & remote media streams (prefers processedStream when active so preview === remote output 1:1)
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = processedStream || call?.localStream || null;
      void localVideoRef.current.play().catch(() => {});
    }
  }, [
    processedStream,
    call?.localStream,
    call?.mode,
    call?.phase,
    localTrackCount,
    isMinimized,
    effectState.splitMode,
    effectState.spotlightLocal,
  ]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = call?.remoteStream || null;
      remoteVideoRef.current.muted = true; // Audio plays exclusively through remoteAudioRef to prevent double-audio echo
      void remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = call?.remoteStream || null;
      remoteAudioRef.current.volume = call?.isSpeakerOn === false ? 0.3 : 1;
      void remoteAudioRef.current.play().catch(() => {});
    }
  }, [call?.remoteStream, call?.isSpeakerOn, call?.phase, remoteTrackCount, isMinimized, hasRemoteVideo, effectState.splitMode]);

  // Attach local Web Audio API effects processor only when a custom audio mode is explicitly chosen
  // (keeps native hardware echo cancellation / noise suppression untouched by default so calls never go silent on suspended AudioContext).
  const targetAudioMode = effectState.rawBypass ? 'raw' : effectState.audioMode;
  const wantsProcessedAudioTrack = targetAudioMode !== 'raw' && targetAudioMode !== 'voice_clarity';

  useEffect(() => {
    const stream = call?.localStream;
    if (!stream || isEnded || !stream.getAudioTracks().length) {
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
      setAudioEngineActive(false);
      setSpeakerVolume(0);
      return;
    }
    if (!wantsProcessedAudioTrack && !audioEngineRef.current) {
      return;
    }
    let engine = audioEngineRef.current;
    if (!engine) {
      engine = new CallAudioEffectsEngine();
      audioEngineRef.current = engine;
      const processedTrack = engine.attach(stream, targetAudioMode, (lvl) => {
        setSpeakerVolume(lvl);
      });
      if (processedTrack && onReplaceAudioTrack && wantsProcessedAudioTrack) {
        void onReplaceAudioTrack(processedTrack);
        setAudioEngineActive(true);
      }
    } else {
      engine.setMode(targetAudioMode);
      if (!wantsProcessedAudioTrack) {
        void onReplaceAudioTrack?.(null);
        setAudioEngineActive(false);
      } else if (!audioEngineActive) {
        const processedTrack = engine.attach(stream, targetAudioMode, (lvl) => {
          setSpeakerVolume(lvl);
        });
        if (processedTrack && onReplaceAudioTrack) {
          void onReplaceAudioTrack(processedTrack);
          setAudioEngineActive(true);
        }
      }
    }
  }, [call?.localStream, isEnded, targetAudioMode, wantsProcessedAudioTrack, audioEngineActive, onReplaceAudioTrack]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
    };
  }, [call?.callId]);

  // Reset call effects, PiP state & revoke custom background blob when call ends/closes
  useEffect(() => {
    if (!call || call.phase === 'ended') {
      setEffectsOpen(false);
      setIsMinimized(false);
      setFloatingItems([]);
      setPinnedSticker(null);
      setWaveActive(false);
      setBgError(null);
      setEffectState((prev) => {
        if (prev.customBackgroundUrl && prev.customBackgroundUrl.startsWith('blob:')) {
          URL.revokeObjectURL(prev.customBackgroundUrl);
        }
        return DEFAULT_CALL_EFFECTS_STATE;
      });
    }
  }, [call?.callId, call?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const spawnFloatingItem = useCallback(
    (item: Omit<FloatingOverlayItem, 'id' | 'createdAt' | 'xPercent'>) => {
      const id = `${item.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const xPercent = 18 + Math.round(Math.random() * 64);
      const next: FloatingOverlayItem = { ...item, id, xPercent, createdAt: Date.now() };
      setPulseColor(item.color);
      setFloatingItems((prev) => [...prev.slice(-8), next]);
      window.setTimeout(() => {
        setFloatingItems((prev) => prev.filter((x) => x.id !== id));
      }, item.durationMs + 150);
    },
    []
  );

  const displayReaction = useCallback(
    (reactionId: ReactionId, fromPeer = false) => {
      const preset = REACTION_PRESETS.find((r) => r.id === reactionId);
      if (!preset) return;
      spawnFloatingItem({
        kind: 'reaction',
        emoji: preset.emoji,
        color: preset.color,
        label: fromPeer ? `${call?.peer.name || 'Peer'} · ${preset.label}` : preset.label,
        durationMs: fallback.lowPower ? 1800 : 2600,
        fromPeer,
      });
    },
    [spawnFloatingItem, fallback.lowPower, call?.peer.name]
  );

  const displayGesture = useCallback(
    (gestureId: GestureId, fromPeer = false) => {
      const preset = GESTURE_PRESETS.find((g) => g.id === gestureId);
      if (!preset) return;
      if (gestureId === 'wave') {
        setWaveActive(true);
        window.setTimeout(() => setWaveActive(false), 2200);
      }
      const bursts = fallback.lowPower || gestureId === 'wave' ? 1 : 3;
      for (let i = 0; i < bursts; i += 1) {
        window.setTimeout(() => {
          spawnFloatingItem({
            kind: 'gesture',
            emoji: preset.emoji,
            color: preset.color,
            label: preset.effectLabel,
            durationMs: fallback.lowPower ? 1800 : 2500 + i * 250,
            fromPeer,
          });
        }, i * 160);
      }
    },
    [spawnFloatingItem, fallback.lowPower]
  );

  const displaySticker = useCallback((emoji: string, senderLabel: string) => {
    const id = `stk-${Date.now()}`;
    const expiresAt = Date.now() + 5000;
    setPinnedSticker({ id, emoji, senderLabel, expiresAt });
    window.setTimeout(() => {
      setPinnedSticker((prev) => (prev?.id === id ? null : prev));
    }, 5000);
  }, []);

  // Consume live peer effect events from WebRTC DataChannel
  useEffect(() => {
    if (!remoteEffectEvent || remoteEffectEvent.ts <= lastRemoteEventTsRef.current) return;
    lastRemoteEventTsRef.current = remoteEffectEvent.ts;
    if (remoteEffectEvent.type === 'reaction') {
      displayReaction(remoteEffectEvent.reaction, true);
    } else if (remoteEffectEvent.type === 'gesture') {
      displayGesture(remoteEffectEvent.gesture, true);
    } else if (remoteEffectEvent.type === 'sticker') {
      displaySticker(remoteEffectEvent.emoji, call?.peer.name || 'Peer');
    } else if (remoteEffectEvent.type === 'layout') {
      setEffectState((prev) => ({
        ...prev,
        splitMode: remoteEffectEvent.splitMode,
      }));
    }
  }, [remoteEffectEvent, displayReaction, displayGesture, displaySticker, call?.peer.name]);

  const handleUpdateEffects = useCallback((patch: Partial<CallEffectsState>) => {
    setBgError(null);
    setEffectState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetAllEffects = useCallback(() => {
    setBgError(null);
    setEffectState((prev) => {
      if (prev.customBackgroundUrl && prev.customBackgroundUrl.startsWith('blob:')) {
        URL.revokeObjectURL(prev.customBackgroundUrl);
      }
      return DEFAULT_CALL_EFFECTS_STATE;
    });
  }, []);

  const handleTriggerReaction = useCallback(
    (id: ReactionId) => {
      displayReaction(id, false);
      if (localUserId) {
        onSendEffectEvent?.({ type: 'reaction', reaction: id, senderId: localUserId, ts: Date.now() });
      }
    },
    [displayReaction, localUserId, onSendEffectEvent]
  );

  const handleTriggerGesture = useCallback(
    (id: GestureId) => {
      displayGesture(id, false);
      if (localUserId) {
        onSendEffectEvent?.({ type: 'gesture', gesture: id, senderId: localUserId, ts: Date.now() });
      }
    },
    [displayGesture, localUserId, onSendEffectEvent]
  );

  const handleDropSticker = useCallback(
    (emoji: string) => {
      displaySticker(emoji, 'You');
      if (localUserId) {
        onSendEffectEvent?.({ type: 'sticker', emoji, senderId: localUserId, ts: Date.now() });
      }
    },
    [displaySticker, localUserId, onSendEffectEvent]
  );

  const handleToggleSpotlight = useCallback(() => {
    setEffectState((prev) => {
      const nextSpotlight = !prev.spotlightLocal;
      if (localUserId) {
        onSendEffectEvent?.({
          type: 'layout',
          spotlight: nextSpotlight,
          splitMode: prev.splitMode,
          senderId: localUserId,
          ts: Date.now(),
        });
      }
      return { ...prev, spotlightLocal: nextSpotlight, rawBypass: false };
    });
  }, [localUserId, onSendEffectEvent]);

  const handleToggleSplitMode = useCallback(() => {
    setEffectState((prev) => {
      const nextSplit = !prev.splitMode;
      if (localUserId) {
        onSendEffectEvent?.({
          type: 'layout',
          spotlight: prev.spotlightLocal,
          splitMode: nextSplit,
          senderId: localUserId,
          ts: Date.now(),
        });
      }
      return { ...prev, splitMode: nextSplit, rawBypass: false };
    });
  }, [localUserId, onSendEffectEvent]);

  const cssFilter = useMemo(
    () => buildCssFilterString(effectState, fallback.lowPower),
    [effectState, fallback.lowPower]
  );
  const autoFrameScale = getAutoFrameScale(effectState.autoFraming, effectState.rawBypass);
  const bgBlurPx = getBackgroundBlurPx(
    effectState.background,
    effectState.intensity,
    effectState.rawBypass,
    fallback.lowPower
  );
  const activeCount = countActiveEffects(effectState);
  const effectChipLabel = getActiveEffectSummaryLabel(effectState);

  if (!call) return null;

  const subLabel = isConnected
    ? formatCallDuration(call.durationSeconds)
    : call.statusText;

  const usingProcessedVideo = Boolean(processedStream && wantsProcessedVideo);
  const localVideoTransform = `${
    !usingProcessedVideo && call.facingMode === 'user' ? 'scaleX(-1) ' : ''
  }scale(${autoFrameScale})`;

  const renderLocalPreviewFrame = (containerClass: string) => (
    <div className={containerClass}>
      <BackgroundAmbienceLayer
        background={effectState.background}
        solidColor={effectState.solidStudioColor}
        customUrl={effectState.customBackgroundUrl}
        intensity={effectState.intensity}
        rawBypass={effectState.rawBypass}
        lowPower={fallback.lowPower}
        mode="frame"
      />
      <video
        ref={localVideoRef}
        autoPlay
        playsInline
        muted
        style={{
          filter: !usingProcessedVideo && cssFilter !== 'none' ? cssFilter : undefined,
          transform: localVideoTransform,
        }}
        className={`h-full w-full object-cover transition-transform duration-300 ${
          call.isVideoOff ? 'opacity-0' : 'opacity-100'
        }`}
      />
      {!usingProcessedVideo && bgBlurPx > 0 && !call.isVideoOff && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backdropFilter: `blur(${bgBlurPx}px)`,
            WebkitBackdropFilter: `blur(${bgBlurPx}px)`,
            maskImage: 'radial-gradient(ellipse at center, transparent 42%, black 88%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, transparent 42%, black 88%)',
          }}
          aria-hidden="true"
        />
      )}
      <ArOverlayLayer
        overlay={effectState.arOverlay}
        intensity={effectState.intensity}
        rawBypass={effectState.rawBypass}
        lowPower={fallback.lowPower}
      />
      {call.isVideoOff && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#0F172D] text-white/70">
          <VideoOff className="h-6 w-6" />
          <span className="text-[10px] font-medium">Camera off</span>
        </div>
      )}
      {effectState.spotlightLocal && !effectState.rawBypass && (
        <div className="pointer-events-none absolute inset-0 border-2 border-[#00CFE8] shadow-[inset_0_0_24px_rgba(0,207,232,0.35)]" />
      )}
    </div>
  );

  const handleTogglePip = async () => {
    if (isMinimized) {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture().catch(() => {});
      }
      setIsMinimized(false);
      return;
    }
    setEffectsOpen(false);
    setIsMinimized(true);
    const rv = remoteVideoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }) | null;
    if (hasRemoteVideo && rv && typeof rv.requestPictureInPicture === 'function' && document.pictureInPictureEnabled) {
      void rv.requestPictureInPicture().catch(() => {});
    }
  };

  if (isMinimized && !isIncoming && !isEnded) {
    return (
      <>
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
        <div
          role="region"
          aria-label={`Minimized call with ${call.peer.name}`}
          className="fixed bottom-20 right-3 sm:bottom-6 sm:right-6 z-[120] flex items-center gap-2.5 rounded-2xl border border-white/15 bg-[#080D1C]/95 backdrop-blur-xl px-3 py-2 text-white shadow-2xl max-w-[300px]"
        >
          <img
            src={call.peer.avatar || DEFAULT_AVATAR_URL}
            alt={call.peer.name}
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-full object-cover ring-2 ring-[#00CFE8]/50 shrink-0"
          />
          <button
            type="button"
            onClick={() => void handleTogglePip()}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <div className="truncate text-xs font-bold">{call.peer.name}</div>
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 tabular-nums">
              <span>{isConnected ? formatCallDuration(call.durationSeconds) : call.statusText}</span>
              {call.isScreenSharing && <span className="text-[#00CFE8]">· Screen</span>}
            </div>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={call.isAudioMuted ? 'Unmute' : 'Mute'}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer ${
              call.isAudioMuted ? 'bg-white text-[#080D1C]' : 'bg-white/15 text-white'
            }`}
          >
            {call.isAudioMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePip()}
            aria-label="Expand call"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white cursor-pointer"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onEnd}
            aria-label="End call"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white cursor-pointer"
          >
            <PhoneOff className="h-4 w-4" />
          </button>
        </div>
      </>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? 'Video' : 'Audio'} call with ${call.peer.name}`}
      onClick={() => {
        if (remoteAudioRef.current && remoteAudioRef.current.paused && call.remoteStream) {
          void remoteAudioRef.current.play().catch(() => {});
        }
      }}
      className="fixed inset-0 z-[120] flex flex-col justify-between bg-[#080D1C] text-white overflow-hidden select-none"
    >
      {/* Hidden audio sink for voice-only calls and consistent speaker control */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Active Speaker / Reaction Screen-Edge Ambient Pulse */}
      <ScreenEdgeAmbientPulse
        volume={speakerVolume}
        accentColor={pulseColor}
        lowPower={fallback.lowPower}
      />

      {/* Live Floating Reactions, Gestures & Pinned Sticker Drop */}
      <FloatingReactionsLayer
        items={floatingItems}
        pinnedSticker={pinnedSticker}
        waveActive={waveActive}
        lowPower={fallback.lowPower}
      />

      {/* Background ambient glow, Split View, or full-bleed remote video */}
      {isVideo && effectState.splitMode && hasRemoteVideo && !isIncoming && !isEnded ? (
        <div className="absolute inset-0 grid grid-cols-1 sm:grid-cols-2 gap-1 bg-[#080D1C] p-1">
          <div className="relative overflow-hidden rounded-2xl bg-[#0F172D]">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          </div>
          {renderLocalPreviewFrame('relative overflow-hidden rounded-2xl bg-[#0F172D]')}
        </div>
      ) : hasRemoteVideo ? (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover bg-[#080D1C]"
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#155EEF]/35 blur-3xl" />
          <div className="absolute top-1/3 -right-24 h-96 w-96 rounded-full bg-[#713BFF]/30 blur-3xl" />
          <div className="absolute -bottom-24 left-1/3 h-80 w-80 rounded-full bg-[#00CFE8]/20 blur-3xl" />
          {!isVideo && (
            <BackgroundAmbienceLayer
              background={effectState.background}
              solidColor={effectState.solidStudioColor}
              customUrl={effectState.customBackgroundUrl}
              intensity={effectState.intensity}
              rawBypass={effectState.rawBypass}
              lowPower={fallback.lowPower}
              mode="ambient"
            />
          )}
        </div>
      )}

      {/* Subtle gradient scrims for crisp readability */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#080D1C]/80 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#080D1C]/90 via-[#080D1C]/50 to-transparent" />

      {/* Top Bar */}
      <div className="relative z-20 flex items-center justify-between gap-2 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <div className="flex items-center gap-1.5 rounded-full bg-white/10 backdrop-blur-md px-3 py-1.5 text-[11px] font-semibold tracking-wide text-white/90 border border-white/15">
            {isReconnecting ? (
              <WifiOff className="h-3.5 w-3.5 text-amber-300" />
            ) : isVideo ? (
              <Video className="h-3.5 w-3.5 text-[#00CFE8]" />
            ) : (
              <Phone className="h-3.5 w-3.5 text-[#00CFE8]" />
            )}
            <span>{isVideo ? 'VIO Video' : 'VIO Audio'}</span>
          </div>
          {isConnected && (
            <span className="rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 tabular-nums">
              {formatCallDuration(call.durationSeconds)}
            </span>
          )}
          {isConnected && call.networkQuality && (
            <span
              title={call.rttMs != null ? `Latency: ${call.rttMs} ms` : 'Adaptive connection quality'}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide border backdrop-blur-md ${
                call.networkQuality === 'hd'
                  ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                  : call.networkQuality === 'good'
                  ? 'bg-[#155EEF]/25 border-[#00CFE8]/35 text-[#00CFE8]'
                  : 'bg-amber-500/20 border-amber-400/35 text-amber-200'
              }`}
            >
              <Signal className="h-3 w-3" />
              <span>{call.networkQuality === 'hd' ? 'HD' : call.networkQuality === 'good' ? 'Good' : 'Low'}</span>
            </span>
          )}
          {/* Active Effect On-Screen Indicator with One-Tap Bypass to Raw Feed */}
          {!isIncoming && !isEnded && (activeCount > 0 || effectState.rawBypass) && (
            <button
              type="button"
              onClick={() => handleUpdateEffects({ rawBypass: !effectState.rawBypass })}
              aria-label={effectState.rawBypass ? 'Re-enable call effects' : 'Bypass effects to raw feed'}
              title={effectState.rawBypass ? 'Tap to re-enable effects' : 'Tap to preview raw feed'}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md border cursor-pointer transition-colors ${
                effectState.rawBypass
                  ? 'bg-amber-500/20 border-amber-300/40 text-amber-200'
                  : 'bg-[#155EEF]/35 border-[#00CFE8]/45 text-white'
              }`}
            >
              {effectState.rawBypass ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3 text-[#00CFE8]" />}
              <span>{effectChipLabel}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isIncoming && !isEnded && (
            <button
              type="button"
              onClick={() => void handleTogglePip()}
              aria-label="Minimize call to Picture-in-Picture"
              title="Picture-in-Picture"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <Minimize2 className="h-4.5 w-4.5" />
            </button>
          )}
          {isEnded && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close call screen"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {/* Floating PiP Local Video Preview (hidden when Split View renders both side-by-side) */}
      {isVideo &&
        !isIncoming &&
        !isEnded &&
        !(effectState.splitMode && hasRemoteVideo) &&
        renderLocalPreviewFrame(
          `absolute right-4 top-20 z-20 overflow-hidden rounded-2xl border border-white/25 bg-[#0F172D] shadow-2xl transition-all duration-300 ${
            effectState.spotlightLocal
              ? 'h-52 w-36 sm:h-64 sm:w-44'
              : 'h-40 w-28 sm:h-48 sm:w-32'
          }`
        )}

      {/* Center Peer Identity (always visible for audio/ringing/ended/no-remote-video) */}
      {!hasRemoteVideo && (
        <div className="relative z-10 flex flex-col items-center justify-center px-6 text-center my-auto">
          <div className="relative mb-6">
            {(isIncoming || call.phase === 'outgoing' || call.phase === 'connecting') && (
              <>
                <span className="absolute -inset-4 rounded-full bg-gradient-to-tr from-[#155EEF]/40 via-[#713BFF]/40 to-[#00CFE8]/40 animate-ping" />
                <span className="absolute -inset-2 rounded-full border border-[#00CFE8]/50 animate-pulse" />
              </>
            )}
            {call.peer.avatar && !peerAvatarFailed ? (
              <img
                src={call.peer.avatar}
                alt={call.peer.name}
                referrerPolicy="no-referrer"
                onError={() => setPeerAvatarFailed(true)}
                className="relative h-28 w-28 sm:h-32 sm:w-32 rounded-full object-cover ring-4 ring-white/20 shadow-2xl bg-[#15203C]"
              />
            ) : (
              <div className="relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-4xl font-bold text-white ring-4 ring-white/20 shadow-2xl uppercase">
                {(call.peer.name || 'V').charAt(0)}
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-1.5 max-w-sm">
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight truncate">
              {call.peer.name}
            </h2>
            {call.peer.verified && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#00CFE8]" />
            )}
          </div>

          <p className="mt-2 text-sm sm:text-base font-medium text-white/80 tabular-nums">
            {subLabel}
          </p>

          {call.errorText && (
            <div className="mt-4 max-w-sm rounded-2xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-100 leading-relaxed">
              {call.errorText}
            </div>
          )}
        </div>
      )}

      {/* Remote video overlay name badge when connected */}
      {hasRemoteVideo && !effectsOpen && (
        <div className="relative z-10 mt-auto px-5 pb-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-black/45 backdrop-blur-md px-3.5 py-1.5 text-sm font-bold">
            <span>{call.peer.name}</span>
            {call.peer.verified && <CheckCircle2 className="h-4 w-4 text-[#00CFE8]" />}
          </div>
          {isReconnecting && (
            <p className="mt-1.5 text-xs font-medium text-amber-300">Reconnecting...</p>
          )}
        </div>
      )}

      {/* Background upload validation toast */}
      {bgError && (
        <div className="relative z-30 mx-auto mb-2 max-w-sm rounded-full bg-rose-600/90 px-4 py-1.5 text-[11px] font-semibold text-white shadow-xl">
          {bgError}
        </div>
      )}

      {/* Translucent Glassmorphic Half-Sheet Effects Tray (without leaving/shrinking call) */}
      {!isIncoming && !isEnded && (
        <CallEffectsTray
          isOpen={effectsOpen}
          isVideoCall={isVideo}
          state={effectState}
          lowPowerReason={fallback.reason}
          onClose={() => setEffectsOpen(false)}
          onUpdate={handleUpdateEffects}
          onResetAll={handleResetAllEffects}
          onTriggerReaction={handleTriggerReaction}
          onTriggerGesture={handleTriggerGesture}
          onDropSticker={handleDropSticker}
          onToggleSpotlight={handleToggleSpotlight}
          onToggleSplitMode={handleToggleSplitMode}
          onBgError={setBgError}
        />
      )}

      {/* Bottom Controls Dock */}
      <div className="relative z-20 px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2">
        {isIncoming ? (
          <div className="mx-auto flex max-w-xs items-center justify-around">
            <button
              type="button"
              onClick={onReject}
              aria-label="Decline call"
              className="flex flex-col items-center gap-2 cursor-pointer group"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 hover:bg-rose-500 shadow-lg shadow-rose-900/40 transition-transform group-active:scale-95">
                <PhoneOff className="h-7 w-7 text-white" />
              </span>
              <span className="text-xs font-semibold text-white/90">Decline</span>
            </button>

            <button
              type="button"
              onClick={onAccept}
              aria-label="Accept call"
              className="flex flex-col items-center gap-2 cursor-pointer group"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-[#00CFE8] hover:brightness-110 shadow-lg shadow-emerald-900/40 transition-transform group-active:scale-95">
                {isVideo ? <Video className="h-7 w-7 text-white" /> : <Phone className="h-7 w-7 text-white" />}
              </span>
              <span className="text-xs font-semibold text-white/90">Accept</span>
            </button>
          </div>
        ) : isEnded ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-full bg-white/15 hover:bg-white/25 px-6 py-2.5 text-sm font-semibold text-white backdrop-blur-md transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-lg items-center justify-center gap-2.5 sm:gap-3.5 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 px-3.5 py-2.5 shadow-2xl">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={call.isAudioMuted ? 'Unmute microphone' : 'Mute microphone'}
              title={call.isAudioMuted ? 'Unmute' : 'Mute'}
              className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
                call.isAudioMuted ? 'bg-white text-[#080D1C]' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {call.isAudioMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={onToggleSpeaker}
              aria-label={call.isSpeakerOn ? 'Turn speaker off' : 'Turn speaker on'}
              title={call.isSpeakerOn ? 'Speaker on' : 'Speaker quiet'}
              className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
                call.isSpeakerOn ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-white text-[#080D1C]'
              }`}
            >
              {call.isSpeakerOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
            </button>

            {isVideo && (
              <>
                <button
                  type="button"
                  onClick={onToggleVideo}
                  aria-label={call.isVideoOff ? 'Turn camera on' : 'Turn camera off'}
                  title={call.isVideoOff ? 'Camera on' : 'Camera off'}
                  className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
                    call.isVideoOff ? 'bg-white text-[#080D1C]' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {call.isVideoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={onSwitchCamera}
                  aria-label="Switch camera"
                  title="Switch camera"
                  className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-all cursor-pointer active:scale-95"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>

                {onToggleScreenShare && (
                  <button
                    type="button"
                    onClick={onToggleScreenShare}
                    aria-label={call.isScreenSharing ? 'Stop screen share' : 'Share screen'}
                    title={call.isScreenSharing ? 'Stop sharing' : 'Share screen'}
                    className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
                      call.isScreenSharing
                        ? 'bg-[#00CFE8] text-[#080D1C]'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <MonitorUp className="h-5 w-5" />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setEffectsOpen((prev) => !prev)}
              aria-label="Call effects and reactions"
              aria-expanded={effectsOpen}
              title="Effects"
              className={`relative flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
                effectsOpen || activeCount > 0
                  ? 'bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white ring-2 ring-[#00CFE8]/70 shadow-lg shadow-[#155EEF]/40'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              <Sparkles className="h-5 w-5" />
              {activeCount > 0 && !effectState.rawBypass && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#00CFE8] text-[9px] font-black text-[#080D1C]">
                  {activeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              title="End call"
              className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/50 transition-all cursor-pointer active:scale-95"
            >
              <PhoneOff className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
