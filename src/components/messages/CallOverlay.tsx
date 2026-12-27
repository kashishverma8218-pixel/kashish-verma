import React, { useEffect, useRef } from 'react';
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
  X,
} from 'lucide-react';
import { ActiveCallSnapshot } from '../../hooks/useCallManager';
import { formatCallDuration } from '../../services/callHelpers';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface CallOverlayProps {
  call: ActiveCallSnapshot | null;
  onAccept: () => void;
  onReject: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onToggleSpeaker: () => void;
  onSwitchCamera: () => void;
  onDismiss: () => void;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  onAccept,
  onReject,
  onEnd,
  onToggleMute,
  onToggleVideo,
  onToggleSpeaker,
  onSwitchCamera,
  onDismiss,
}) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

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

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = call?.localStream || null;
    }
  }, [call?.localStream, call?.mode, call?.phase]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = call?.remoteStream || null;
      void remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = call?.remoteStream || null;
      remoteAudioRef.current.volume = call?.isSpeakerOn === false ? 0.3 : 1;
      void remoteAudioRef.current.play().catch(() => {});
    }
  }, [call?.remoteStream, call?.isSpeakerOn, call?.phase, hasRemoteVideo]);

  if (!call) return null;

  const subLabel = isConnected
    ? formatCallDuration(call.durationSeconds)
    : call.statusText;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? 'Video' : 'Audio'} call with ${call.peer.name}`}
      className="fixed inset-0 z-[120] flex flex-col justify-between bg-[#080D1C] text-white overflow-hidden select-none"
    >
      {/* Hidden audio sink for voice-only calls and consistent speaker control */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Background ambient glow or full-bleed remote video */}
      {hasRemoteVideo ? (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover bg-[#080D1C]"
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#155EEF]/35 blur-3xl" />
          <div className="absolute top-1/3 -right-24 h-96 w-96 rounded-full bg-[#713BFF]/30 blur-3xl" />
          <div className="absolute -bottom-24 left-1/3 h-80 w-80 rounded-full bg-[#00CFE8]/20 blur-3xl" />
        </div>
      )}

      {/* Subtle gradient scrims for crisp readability */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#080D1C]/80 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#080D1C]/90 via-[#080D1C]/50 to-transparent" />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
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
        </div>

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

      {/* Floating PiP Local Video Preview (for outgoing/active video calls) */}
      {isVideo && !isIncoming && !isEnded && (
        <div className="absolute right-4 top-20 z-20 h-40 w-28 sm:h-48 sm:w-32 overflow-hidden rounded-2xl border border-white/25 bg-[#0F172D] shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${call.facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
              call.isVideoOff ? 'opacity-0' : 'opacity-100'
            }`}
          />
          {call.isVideoOff && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#0F172D] text-white/70">
              <VideoOff className="h-6 w-6" />
              <span className="text-[10px] font-medium">Camera off</span>
            </div>
          )}
        </div>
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
            <img
              src={call.peer.avatar || DEFAULT_AVATAR_URL}
              alt={call.peer.name}
              referrerPolicy="no-referrer"
              className="relative h-28 w-28 sm:h-32 sm:w-32 rounded-full object-cover ring-4 ring-white/20 shadow-2xl bg-[#15203C]"
            />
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
      {hasRemoteVideo && (
        <div className="relative z-10 mt-auto px-5 pb-4">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-black/45 backdrop-blur-md px-3.5 py-1.5 text-sm font-bold">
            <span>{call.peer.name}</span>
            {call.peer.verified && <CheckCircle2 className="h-4 w-4 text-[#00CFE8]" />}
          </div>
          {isReconnecting && (
            <p className="mt-1.5 text-xs font-medium text-amber-300">Reconnecting...</p>
          )}
        </div>
      )}

      {/* Bottom Controls Dock */}
      <div className="relative z-20 px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-4">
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
          <div className="mx-auto flex max-w-md items-center justify-center gap-3 sm:gap-4 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 px-4 py-3 shadow-2xl">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={call.isAudioMuted ? 'Unmute microphone' : 'Mute microphone'}
              title={call.isAudioMuted ? 'Unmute' : 'Mute'}
              className={`flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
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
              className={`flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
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
                  className={`flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full transition-all cursor-pointer active:scale-95 ${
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
                  className="flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-all cursor-pointer active:scale-95"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              title="End call"
              className="flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/50 transition-all cursor-pointer active:scale-95"
            >
              <PhoneOff className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
