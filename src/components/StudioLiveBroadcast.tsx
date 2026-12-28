import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Radio,
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  SwitchCamera,
  UserPlus,
  Sparkles,
  MessageSquare,
  HelpCircle,
  BarChart2,
  Shield,
  Send,
  Pin,
  Trash2,
  CheckCircle2,
  Clock,
  Users,
  Wallet,
  Heart,
  Check,
  AlertCircle,
  Plus,
} from 'lucide-react';
import { Channel } from '../types/video';
import { formatUsdCurrency } from '../utils/revenueSharing';
import { formatCallDuration } from '../services/callHelpers';
import {
  CallEffectsState,
  DEFAULT_CALL_EFFECTS_STATE,
  FloatingOverlayItem,
  GESTURE_PRESETS,
  GestureId,
  PinnedStickerItem,
  REACTION_PRESETS,
  ReactionId,
} from '../types/callEffects';
import {
  buildCssFilterString,
  countActiveEffects,
  getAutoFrameScale,
  getBackgroundBlurPx,
} from '../services/callEffectsHelpers';
import { CallEffectsTray } from './messages/CallEffectsTray';
import {
  ArOverlayLayer,
  BackgroundAmbienceLayer,
  FloatingReactionsLayer,
} from './messages/CallEffectsOverlays';

interface StudioLiveBroadcastProps {
  channel: Channel;
  engagementRatePct: string;
  netEarningsUsd: number;
}

type InteractiveTab = 'chat' | 'qa' | 'poll' | 'mod';

interface LocalChatMsg {
  id: string;
  author: string;
  text: string;
  pinned?: boolean;
  ts: number;
}

interface LocalQaItem {
  id: string;
  question: string;
  answered: boolean;
  pinned: boolean;
}

interface LocalPoll {
  question: string;
  options: { id: string; label: string; votes: number }[];
  active: boolean;
}

export const StudioLiveBroadcast: React.FC<StudioLiveBroadcastProps> = ({
  channel,
  engagementRatePct,
  netEarningsUsd,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const [isLive, setIsLive] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasPreviewStream, setHasPreviewStream] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [streamTitle, setStreamTitle] = useState(`${channel.name} Live Session`);
  const [inviteCopied, setInviteCopied] = useState(false);

  // Effects tray state (reuses existing CallEffectsTray + overlays)
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [effectState, setEffectState] = useState<CallEffectsState>(DEFAULT_CALL_EFFECTS_STATE);
  const [floatingItems, setFloatingItems] = useState<FloatingOverlayItem[]>([]);
  const [pinnedSticker, setPinnedSticker] = useState<PinnedStickerItem | null>(null);
  const [waveActive, setWaveActive] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);

  // Interactive Tools state (real working local studio rehearsal state)
  const [toolTab, setToolTab] = useState<InteractiveTab>('chat');
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<LocalChatMsg[]>([]);
  const [qaInput, setQaInput] = useState('');
  const [qaItems, setQaItems] = useState<LocalQaItem[]>([]);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('Option A\nOption B');
  const [activePoll, setActivePoll] = useState<LocalPoll | null>(null);
  const [slowModeSec, setSlowModeSec] = useState(0);
  const [followersOnly, setFollowersOnly] = useState(false);
  const [blockLinks, setBlockLinks] = useState(true);
  const [blockedWords, setBlockedWords] = useState<string[]>([]);
  const [newBlockedWord, setNewBlockedWord] = useState('');

  const activeEffectsCount = useMemo(() => countActiveEffects(effectState), [effectState]);
  const filterCss = useMemo(
    () => buildCssFilterString(effectState, false),
    [effectState]
  );
  const frameScale = useMemo(
    () => getAutoFrameScale(effectState.autoFraming, effectState.rawBypass),
    [effectState.autoFraming, effectState.rawBypass]
  );
  const blurPx = useMemo(
    () => getBackgroundBlurPx(effectState.background, effectState.intensity, effectState.rawBypass, false),
    [effectState.background, effectState.intensity, effectState.rawBypass]
  );

  const stopAllMedia = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    cameraTrackRef.current = null;
    setHasPreviewStream(false);
    setScreenSharing(false);
  }, []);

  const startCameraPreview = useCallback(
    async (targetFacing: 'user' | 'environment' = facingMode) => {
      setMediaError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera and microphone preview are not supported on this browser.');
        return false;
      }
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: targetFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        streamRef.current = nextStream;
        cameraTrackRef.current = nextStream.getVideoTracks()[0] || null;
        if (videoRef.current) {
          videoRef.current.srcObject = nextStream;
          void videoRef.current.play().catch(() => {});
        }
        setCameraOn(true);
        setMicOn(true);
        setHasPreviewStream(true);
        setScreenSharing(false);
        return true;
      } catch (err: any) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setMediaError('Camera or microphone permission was denied. Enable it in browser/app settings.');
        } else {
          setMediaError(err?.message || 'Could not start camera preview.');
        }
        return false;
      }
    },
    [facingMode]
  );

  // Clean up media & timer on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      stopAllMedia();
      if (effectState.customBackgroundUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(effectState.customBackgroundUrl);
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Elapsed timer when live session is active
  useEffect(() => {
    if (!isLive) {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    const startedAt = Date.now() - elapsedSec * 1000;
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isLive]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleLive = async () => {
    if (isLive) {
      setIsLive(false);
      return;
    }
    if (!hasPreviewStream) {
      const ok = await startCameraPreview();
      if (!ok) return;
    }
    setElapsedSec(0);
    setIsLive(true);
  };

  const handleToggleCamera = () => {
    const tracks = streamRef.current?.getVideoTracks() || [];
    if (!tracks.length) {
      void startCameraPreview();
      return;
    }
    const next = !cameraOn;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    setCameraOn(next);
  };

  const handleToggleMic = () => {
    const tracks = streamRef.current?.getAudioTracks() || [];
    if (!tracks.length) return;
    const next = !micOn;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    setMicOn(next);
  };

  const handleSwitchCamera = async () => {
    if (screenSharing) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (hasPreviewStream) {
      await startCameraPreview(nextFacing);
    }
  };

  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setScreenSharing(false);
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, []);

  const handleToggleScreenShare = async () => {
    if (screenSharing) {
      stopScreenShare();
      return;
    }
    setMediaError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Screen sharing is not supported in this browser or WebView.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      screenStreamRef.current = displayStream;
      const track = displayStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => stopScreenShare();
      }
      if (videoRef.current) {
        videoRef.current.srcObject = displayStream;
        void videoRef.current.play().catch(() => {});
      }
      setScreenSharing(true);
      setHasPreviewStream(true);
    } catch (err: any) {
      if (err?.name !== 'NotAllowedError') {
        setMediaError(err?.message || 'Could not start screen sharing.');
      }
    }
  };

  const handleCopyGuestInvite = () => {
    const inviteUrl = `${window.location.origin}${window.location.pathname}?channel=${encodeURIComponent(
      channel.id
    )}&live_invite=1`;
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    setInviteCopied(true);
    window.setTimeout(() => setInviteCopied(false), 2500);
  };

  const spawnFloatingItem = useCallback(
    (item: Omit<FloatingOverlayItem, 'id' | 'createdAt' | 'xPercent'>) => {
      const id = `${item.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const xPercent = 18 + Math.round(Math.random() * 64);
      const next: FloatingOverlayItem = { ...item, id, xPercent, createdAt: Date.now() };
      setFloatingItems((prev) => [...prev.slice(-8), next]);
      window.setTimeout(() => {
        setFloatingItems((prev) => prev.filter((x) => x.id !== id));
      }, item.durationMs + 150);
    },
    []
  );

  const handleUpdateEffects = useCallback((patch: Partial<CallEffectsState>) => {
    setEffectState((prev) => {
      if (
        patch.customBackgroundUrl !== undefined &&
        prev.customBackgroundUrl &&
        prev.customBackgroundUrl.startsWith('blob:') &&
        prev.customBackgroundUrl !== patch.customBackgroundUrl
      ) {
        URL.revokeObjectURL(prev.customBackgroundUrl);
      }
      return { ...prev, ...patch };
    });
  }, []);

  const handleResetEffects = useCallback(() => {
    setEffectState((prev) => {
      if (prev.customBackgroundUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(prev.customBackgroundUrl);
      }
      return DEFAULT_CALL_EFFECTS_STATE;
    });
  }, []);

  const handleTriggerReaction = useCallback(
    (id: ReactionId) => {
      const preset = REACTION_PRESETS.find((r) => r.id === id);
      if (!preset) return;
      spawnFloatingItem({
        kind: 'reaction',
        emoji: preset.emoji,
        label: preset.label,
        color: preset.color,
        durationMs: 2200,
      });
    },
    [spawnFloatingItem]
  );

  const handleTriggerGesture = useCallback(
    (id: GestureId) => {
      const preset = GESTURE_PRESETS.find((g) => g.id === id);
      if (!preset) return;
      if (id === 'wave') {
        setWaveActive(true);
        window.setTimeout(() => setWaveActive(false), 1600);
      }
      spawnFloatingItem({
        kind: 'gesture',
        emoji: preset.emoji,
        label: preset.label,
        color: '#00CFE8',
        durationMs: 2400,
      });
    },
    [spawnFloatingItem]
  );

  const handleDropSticker = useCallback(
    (emoji: string) => {
      const id = `stk-${Date.now()}`;
      setPinnedSticker({
        id,
        emoji,
        senderLabel: channel.name,
        expiresAt: Date.now() + 3200,
      });
      window.setTimeout(() => {
        setPinnedSticker((prev) => (prev?.id === id ? null : prev));
      }, 3200);
    },
    [channel.name]
  );

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    if (blockLinks && /https?:\/\//i.test(text)) {
      setMediaError('Links are currently blocked by your Moderator Controls.');
      return;
    }
    const lower = text.toLowerCase();
    if (blockedWords.some((w) => w && lower.includes(w.toLowerCase()))) {
      setMediaError('Message matched a filtered word in Moderator Controls.');
      return;
    }
    setChatMessages((prev) => [
      ...prev,
      { id: `msg-${Date.now()}`, author: `${channel.name} (Host)`, text, ts: Date.now() },
    ]);
    setChatInput('');
  };

  const handleAddQa = (e: React.FormEvent) => {
    e.preventDefault();
    const q = qaInput.trim();
    if (!q) return;
    setQaItems((prev) => [{ id: `qa-${Date.now()}`, question: q, answered: false, pinned: false }, ...prev]);
    setQaInput('');
  };

  const handleCreatePoll = (e: React.FormEvent) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const opts = pollOptionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    if (!q || opts.length < 2) return;
    setActivePoll({
      question: q,
      options: opts.map((label, idx) => ({ id: `opt-${idx}`, label, votes: 0 })),
      active: true,
    });
  };

  return (
    <div className="space-y-5">
      {/* Real-Time Studio KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
            <span>Viewers</span>
            <Users className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
          </div>
          <div className="mt-1.5 text-xl font-black tabular-nums text-[var(--ink)]">
            {isLive ? '0' : '—'}
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-medium)]">
            {isLive ? 'Local broadcast session' : 'Start preview to broadcast'}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
            <span>Duration</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-xl font-black tabular-nums text-[var(--ink)]">
            {formatCallDuration(elapsedSec)}
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-medium)]">
            {isLive ? 'Session timer running' : 'Idle'}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
            <span>Engagement</span>
            <Heart className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1.5 text-xl font-black tabular-nums text-[var(--ink)]">
            {engagementRatePct}%
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-medium)]">Channel like-to-view rate</p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)]">
            <span>Your Earnings</span>
            <Wallet className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-xl font-black font-mono tabular-nums text-emerald-500">
            {formatUsdCurrency(netEarningsUsd)}
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--ink-medium)]">Verified net earnings</p>
        </div>
      </div>

      {/* Main Broadcast Stage + Interactive Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Stage Column */}
        <div className="lg:col-span-7 space-y-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[#080D1C] shadow-lg">
            {/* Background Ambience / Blur */}
            <BackgroundAmbienceLayer
              background={effectState.background}
              solidColor={effectState.solidStudioColor}
              customUrl={effectState.customBackgroundUrl}
              intensity={effectState.intensity}
              rawBypass={effectState.rawBypass}
              lowPower={false}
              mode="ambient"
            />

            {/* Live Video / Screen Preview */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{
                filter: blurPx > 0 ? `${filterCss} contrast(1.03)` : filterCss,
                transform: `scale(${frameScale})${facingMode === 'user' && !screenSharing ? ' scaleX(-1)' : ''}`,
              }}
              className={`absolute inset-0 h-full w-full transition-transform duration-300 ${
                screenSharing ? 'object-contain bg-[#080D1C]' : 'object-cover'
              } ${hasPreviewStream && cameraOn ? 'opacity-100' : 'opacity-0'}`}
            />

            {/* AR Overlays & Floating Reactions */}
            <ArOverlayLayer
              overlay={effectState.arOverlay}
              intensity={effectState.intensity}
              rawBypass={effectState.rawBypass}
              lowPower={false}
            />
            <FloatingReactionsLayer
              items={floatingItems}
              pinnedSticker={pinnedSticker}
              waveActive={waveActive}
              lowPower={false}
            />

            {/* Empty / Off-Air State */}
            {(!hasPreviewStream || !cameraOn) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-white">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md">
                  <Radio className="h-7 w-7 text-[#00CFE8]" />
                </div>
                <h3 className="text-base font-bold">
                  {hasPreviewStream ? 'Camera paused' : 'Live Broadcast Studio'}
                </h3>
                <p className="mt-1 max-w-sm text-xs text-white/75">
                  Preview your camera, apply lighting &amp; AR filters, or share your screen before going live.
                </p>
                {!hasPreviewStream && (
                  <button
                    type="button"
                    onClick={() => void startCameraPreview()}
                    className="mt-4 min-h-[44px] inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-5 py-2 text-xs font-bold text-white shadow-md hover:brightness-110 active:scale-95 transition-all cursor-pointer"
                  >
                    <Video className="h-4 w-4" />
                    <span>Enable Camera &amp; Mic</span>
                  </button>
                )}
              </div>
            )}

            {/* Top Status Bar */}
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3.5 bg-gradient-to-b from-[#080D1C]/80 to-transparent">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${
                    isLive
                      ? 'bg-rose-600 text-white'
                      : 'bg-white/15 text-white/90 backdrop-blur-md'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${isLive ? 'bg-white animate-pulse' : 'bg-[#00CFE8]'}`}
                  />
                  <span>{isLive ? 'Session Active' : 'Standby'}</span>
                </span>
                {screenSharing && (
                  <span className="rounded-full bg-[#155EEF]/85 px-2.5 py-1 text-[11px] font-semibold text-white">
                    Screen Sharing
                  </span>
                )}
              </div>
              {isLive && (
                <span className="rounded-full bg-black/50 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white tabular-nums">
                  {formatCallDuration(elapsedSec)}
                </span>
              )}
            </div>

            {/* Quick-Access Floating Sparkle Button (opens existing CallEffectsTray!) */}
            <button
              type="button"
              onClick={() => setEffectsOpen((prev) => !prev)}
              aria-label="Open live filters and effects tray"
              title="Filters & Effects"
              className={`absolute bottom-3.5 right-3.5 z-20 flex h-12 w-12 items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer shadow-xl ${
                effectsOpen || activeEffectsCount > 0
                  ? 'bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white ring-2 ring-[#00CFE8]/80'
                  : 'bg-black/55 hover:bg-black/70 text-white border border-white/25 backdrop-blur-md'
              }`}
            >
              <Sparkles className="h-5 w-5" />
              {activeEffectsCount > 0 && !effectState.rawBypass && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#00CFE8] px-1 text-[9px] font-black text-[#080D1C]">
                  {activeEffectsCount}
                </span>
              )}
            </button>

            {/* Half-Sheet Effects Tray Reused Directly from WebRTC Calling */}
            <CallEffectsTray
              isOpen={effectsOpen}
              isVideoCall={true}
              state={effectState}
              lowPowerReason={null}
              onClose={() => setEffectsOpen(false)}
              onUpdate={handleUpdateEffects}
              onResetAll={handleResetEffects}
              onTriggerReaction={handleTriggerReaction}
              onTriggerGesture={handleTriggerGesture}
              onDropSticker={handleDropSticker}
              onToggleSpotlight={() => handleUpdateEffects({ spotlightLocal: !effectState.spotlightLocal })}
              onToggleSplitMode={() => {}}
              onBgError={(msg) => setBgError(msg)}
            />
          </div>

          {(mediaError || bgError) && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-600 dark:text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{mediaError || bgError}</span>
            </div>
          )}

          {/* Stream Title + Controls Bar */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-3">
            <input
              type="text"
              value={streamTitle}
              onChange={(e) => setStreamTitle(e.target.value)}
              placeholder="Broadcast title..."
              className="w-full min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg)] px-3.5 text-sm font-semibold text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleCamera}
                  aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all cursor-pointer active:scale-95 ${
                    cameraOn && hasPreviewStream
                      ? 'border-[var(--border-subtle)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                  }`}
                >
                  {cameraOn ? <Video className="h-4.5 w-4.5" /> : <VideoOff className="h-4.5 w-4.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleToggleMic}
                  aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all cursor-pointer active:scale-95 ${
                    micOn && hasPreviewStream
                      ? 'border-[var(--border-subtle)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                  }`}
                >
                  {micOn ? <Mic className="h-4.5 w-4.5" /> : <MicOff className="h-4.5 w-4.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchCamera()}
                  disabled={screenSharing}
                  aria-label="Flip camera"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-40 transition-all cursor-pointer active:scale-95"
                >
                  <SwitchCamera className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleScreenShare()}
                  aria-label="Toggle screen share"
                  title="Share screen"
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all cursor-pointer active:scale-95 ${
                    screenSharing
                      ? 'border-[#155EEF] bg-[#155EEF] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                  }`}
                >
                  <MonitorUp className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyGuestInvite}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-all cursor-pointer"
                >
                  {inviteCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Invite Guest</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleToggleLive()}
                className={`min-h-[44px] inline-flex items-center gap-2 rounded-full px-5 text-xs font-bold text-white shadow-md transition-all active:scale-95 cursor-pointer ${
                  isLive
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110'
                }`}
              >
                <Radio className="h-4 w-4" />
                <span>{isLive ? 'End Session' : 'Go Live'}</span>
              </button>
            </div>

            <p className="text-[11px] text-[var(--ink-medium)]">
              Studio preview runs live on your device. Public multi-viewer streaming fan-out requires connecting a live RTMP/WebRTC ingest endpoint.
            </p>
          </div>
        </div>

        {/* Interactive Tools Column */}
        <div className="lg:col-span-5 rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden flex flex-col">
          <div className="flex items-center border-b border-[var(--border-subtle)] overflow-x-auto scrollbar-none">
            {[
              { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
              { id: 'qa' as const, label: 'Q&A', icon: HelpCircle },
              { id: 'poll' as const, label: 'Polls', icon: BarChart2 },
              { id: 'mod' as const, label: 'Moderation', icon: Shield },
            ].map((t) => {
              const Icon = t.icon;
              const active = toolTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setToolTab(t.id)}
                  className={`flex-1 min-w-[78px] min-h-[46px] inline-flex items-center justify-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#155EEF] text-[#155EEF] dark:border-[#00CFE8] dark:text-[#00CFE8]'
                      : 'border-transparent text-[var(--ink-medium)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 p-4 flex flex-col min-h-[300px]">
            {toolTab === 'chat' && (
              <div className="flex-1 flex flex-col gap-3">
                <div className="flex-1 space-y-2 overflow-y-auto max-h-[260px]">
                  {chatMessages.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--ink-medium)]">
                      Send a host message or pin an announcement for your session.
                    </div>
                  ) : (
                    chatMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-2xl border p-2.5 text-xs ${
                          msg.pinned
                            ? 'border-[#155EEF]/40 bg-[#155EEF]/10'
                            : 'border-[var(--border-subtle)] bg-[var(--bg)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[var(--ink)]">{msg.author}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setChatMessages((prev) =>
                                  prev.map((m) => (m.id === msg.id ? { ...m, pinned: !m.pinned } : m))
                                )
                              }
                              aria-label="Pin message"
                              className="p-1 text-[var(--ink-medium)] hover:text-[#155EEF] cursor-pointer"
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setChatMessages((prev) => prev.filter((m) => m.id !== msg.id))}
                              aria-label="Delete message"
                              className="p-1 text-[var(--ink-medium)] hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-1 text-[var(--ink-medium)] break-words">{msg.text}</p>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleSendChat} className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Send a message..."
                    className="flex-1 min-h-[44px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg)] px-4 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#155EEF] text-white hover:bg-[#0F4ACC] cursor-pointer"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            )}

            {toolTab === 'qa' && (
              <div className="flex-1 flex flex-col gap-3">
                <form onSubmit={handleAddQa} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={qaInput}
                    onChange={(e) => setQaInput(e.target.value)}
                    placeholder="Add a Q&A prompt or question..."
                    className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg)] px-3.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#155EEF] text-white hover:bg-[#0F4ACC] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </form>
                <div className="flex-1 space-y-2 overflow-y-auto max-h-[260px]">
                  {qaItems.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--ink-medium)]">
                      Prepare or queue audience questions here.
                    </div>
                  ) : (
                    qaItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg)] p-3 text-xs"
                      >
                        <span className={item.answered ? 'line-through text-[var(--ink-medium)]' : 'font-medium text-[var(--ink)]'}>
                          {item.question}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setQaItems((prev) =>
                                prev.map((q) => (q.id === item.id ? { ...q, answered: !q.answered } : q))
                              )
                            }
                            aria-label="Toggle answered"
                            className={`p-1 cursor-pointer ${item.answered ? 'text-emerald-500' : 'text-[var(--ink-medium)]'}`}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQaItems((prev) => prev.filter((q) => q.id !== item.id))}
                            aria-label="Remove question"
                            className="p-1 text-[var(--ink-medium)] hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {toolTab === 'poll' && (
              <div className="space-y-4">
                <form onSubmit={handleCreatePoll} className="space-y-2.5">
                  <input
                    type="text"
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="Ask your audience a question..."
                    className="w-full min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg)] px-3.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    value={pollOptionsText}
                    onChange={(e) => setPollOptionsText(e.target.value)}
                    placeholder="One choice per line (2–4 options)"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg)] px-3.5 py-2.5 text-xs text-[var(--ink)] focus:border-[#155EEF] focus:outline-none resize-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] w-full rounded-xl bg-[#155EEF] text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
                  >
                    Launch Poll Preview
                  </button>
                </form>

                {activePoll && (
                  <div className="rounded-2xl border border-[#155EEF]/30 bg-[#155EEF]/[0.06] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--ink)]">{activePoll.question}</span>
                      <button
                        type="button"
                        onClick={() => setActivePoll(null)}
                        className="text-[11px] font-semibold text-rose-500 cursor-pointer"
                      >
                        End
                      </button>
                    </div>
                    {activePoll.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setActivePoll((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  options: prev.options.map((o) =>
                                    o.id === opt.id ? { ...o, votes: o.votes + 1 } : o
                                  ),
                                }
                              : null
                          )
                        }
                        className="flex w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                      >
                        <span>{opt.label}</span>
                        <span className="font-mono font-bold tabular-nums text-[#155EEF] dark:text-[#00CFE8]">
                          {opt.votes}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {toolTab === 'mod' && (
              <div className="space-y-4 text-xs">
                <label className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[var(--ink)]">Followers-only chat</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">Limit chat to users who follow you</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={followersOnly}
                    onChange={(e) => setFollowersOnly(e.target.checked)}
                    className="h-4.5 w-4.5 accent-[#155EEF]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[var(--ink)]">Block external links</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">Prevent spam URLs in host chat</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={blockLinks}
                    onChange={(e) => setBlockLinks(e.target.checked)}
                    className="h-4.5 w-4.5 accent-[#155EEF]"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="font-semibold text-[var(--ink)]">Slow mode (seconds)</div>
                  <div className="flex items-center gap-1.5">
                    {[0, 5, 15, 30].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setSlowModeSec(sec)}
                        className={`min-h-[36px] flex-1 rounded-xl border text-xs font-semibold cursor-pointer ${
                          slowModeSec === sec
                            ? 'border-[#155EEF] bg-[#155EEF] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg)] text-[var(--ink-medium)]'
                        }`}
                      >
                        {sec === 0 ? 'Off' : `${sec}s`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-semibold text-[var(--ink)]">Blocked words filter</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newBlockedWord}
                      onChange={(e) => setNewBlockedWord(e.target.value)}
                      placeholder="Add word..."
                      className="flex-1 min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const w = newBlockedWord.trim();
                        if (w && !blockedWords.includes(w)) {
                          setBlockedWords((prev) => [...prev, w]);
                          setNewBlockedWord('');
                        }
                      }}
                      className="min-h-[40px] rounded-xl bg-[#155EEF] px-3.5 text-xs font-bold text-white cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  {blockedWords.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {blockedWords.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setBlockedWords((prev) => prev.filter((x) => x !== w))}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] cursor-pointer"
                        >
                          <span>{w}</span>
                          <Trash2 className="h-3 w-3 text-rose-500" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
