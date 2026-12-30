import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Globe,
  ImagePlus,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Smile,
  Star,
  Trash2,
  Type,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  STORY_DEFAULT_IMAGE_DURATION_SEC,
  STORY_MAX_CAPTION_LENGTH,
  STORY_MAX_DURATION_SEC,
  STORY_MAX_OVERLAYS,
  STORY_MAX_STICKERS,
  STORY_STICKER_BADGES,
  StoryItem,
  StoryMediaType,
  StoryPrivacySettings,
  StoryReplySetting,
  StorySticker,
  StoryTextBgStyle,
  StoryTextOverlay,
  StoryVisibility,
} from '../../types/stories';
import { validateStoryMediaFile } from '../../services/storyHelpers';
import { createStory, uploadStoryMedia } from '../../services/storyService';
import { describeMediaPermissionError } from '../../utils/swipeNav';

interface StoryDraftSlide {
  localId: string;
  file: File;
  previewUrl: string;
  mediaType: StoryMediaType;
  durationSeconds: number;
  hasAudio: boolean;
  caption: string;
  textOverlays: StoryTextOverlay[];
  stickers: StorySticker[];
}

interface StoryCreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: {
    uid: string;
    displayName: string;
    handle: string;
    photoURL: string;
    verified?: boolean;
    channelId: string;
  };
  privacySettings: StoryPrivacySettings;
  onOpenPrivacy: () => void;
  onPublished: (stories: StoryItem[]) => void;
  initialFile?: File | null;
  onInitialFileConsumed?: () => void;
}

const TEXT_COLORS = ['#FFFFFF', '#080D1C', '#155EEF', '#713BFF', '#00CFE8', '#FACC15', '#FB7185', '#34D399'];
const QUICK_EMOJIS = ['🔥', '❤️', '😍', '😂', '✨', '🎉', '👏', '🎬', '🎵', '💯', '🚀', '😎'];

export const StoryCreatorModal: React.FC<StoryCreatorModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  privacySettings,
  onOpenPrivacy,
  onPublished,
  initialFile = null,
  onInitialFileConsumed,
}) => {
  const [slides, setSlides] = useState<StoryDraftSlide[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [visibility, setVisibility] = useState<StoryVisibility>(privacySettings.defaultVisibility);
  const [allowReplies, setAllowReplies] = useState<StoryReplySetting>(privacySettings.allowReplies);

  // Editing tools
  const [toolMode, setToolMode] = useState<'none' | 'text' | 'sticker' | 'privacy'>('none');
  const [draftText, setDraftText] = useState('');
  const [draftTextColor, setDraftTextColor] = useState('#FFFFFF');
  const [draftTextBg, setDraftTextBg] = useState<StoryTextBgStyle>('gradient');
  const [draftFontSize, setDraftFontSize] = useState(24);

  // Camera capture state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Upload state
  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const draggingRef = useRef<{ kind: 'text' | 'sticker'; id: string } | null>(null);

  const stopCamera = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    setRecordingVideo(false);
    setRecordSeconds(0);
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setSlides((prev) => {
        prev.forEach((s) => URL.revokeObjectURL(s.previewUrl));
        return [];
      });
      setActiveSlideIdx(0);
      setToolMode('none');
      setError(null);
      setPublishing(false);
      setUploadProgress(0);
      setUploadStatusText('');
      return;
    }
    setVisibility(privacySettings.defaultVisibility);
    setAllowReplies(privacySettings.allowReplies);
  }, [isOpen, privacySettings.defaultVisibility, privacySettings.allowReplies]);

  useEffect(() => {
    if (isOpen && initialFile) {
      addFileAsSlide(initialFile);
      onInitialFileConsumed?.();
    }
  }, [isOpen, initialFile]);

  useEffect(() => {
    if (error && visibility === 'close_friends' && privacySettings.closeFriendsIds.length > 0) {
      setError(null);
    }
  }, [error, visibility, privacySettings.closeFriendsIds.length]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const addFileAsSlide = (file: File) => {
    const check = validateStoryMediaFile(file);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError(null);
    const previewUrl = URL.createObjectURL(file);
    const slide: StoryDraftSlide = {
      localId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl,
      mediaType: check.mediaType,
      durationSeconds: check.mediaType === 'video' ? 15 : STORY_DEFAULT_IMAGE_DURATION_SEC,
      hasAudio: check.mediaType === 'video',
      caption: '',
      textOverlays: [],
      stickers: [],
    };
    setSlides((prev) => {
      const next = [...prev, slide].slice(0, 10);
      setActiveSlideIdx(next.length - 1);
      return next;
    });
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((f) => addFileAsSlide(f));
    e.target.value = '';
  };

  const startLiveCamera = async (facing: 'user' | 'environment' = cameraFacing) => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      nativeCameraRef.current?.click();
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing },
        audio: true,
      });
      mediaStreamRef.current = stream;
      setCameraFacing(facing);
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          videoPreviewRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setError(describeMediaPermissionError(err, 'camera-mic'));
    }
  };

  const capturePhoto = () => {
    const videoEl = videoPreviewRef.current;
    if (!videoEl || !videoEl.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (cameraFacing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `story_${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopCamera();
        addFileAsSlide(file);
      },
      'image/jpeg',
      0.92
    );
  };

  const toggleVideoRecording = () => {
    if (recordingVideo) {
      mediaRecorderRef.current?.stop();
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setRecordingVideo(false);
      return;
    }
    const stream = mediaStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setError('Video recording is not supported on this browser. Please upload a video from your gallery.');
      return;
    }
    recordedChunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm'
      : MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : '';
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    mediaRecorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const resolvedMime = mimeType || 'video/webm';
      const ext = resolvedMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(recordedChunksRef.current, { type: resolvedMime });
      if (blob.size > 0) {
        const file = new File([blob], `story_${Date.now()}.${ext}`, { type: resolvedMime });
        stopCamera();
        addFileAsSlide(file);
      }
    };
    recorder.start();
    setRecordingVideo(true);
    setRecordSeconds(0);
    recordTimerRef.current = window.setInterval(() => {
      setRecordSeconds((sec) => {
        if (sec + 1 >= STORY_MAX_DURATION_SEC) {
          recorder.stop();
          if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
          setRecordingVideo(false);
          return STORY_MAX_DURATION_SEC;
        }
        return sec + 1;
      });
    }, 1000);
  };

  const activeSlide = slides[activeSlideIdx] || null;

  const updateActiveSlide = (updater: (s: StoryDraftSlide) => StoryDraftSlide) => {
    setSlides((prev) => prev.map((s, idx) => (idx === activeSlideIdx ? updater(s) : s)));
  };

  const handleAddTextOverlay = () => {
    if (!activeSlide || !draftText.trim()) return;
    if (activeSlide.textOverlays.length >= STORY_MAX_OVERLAYS) {
      setError(`Maximum ${STORY_MAX_OVERLAYS} text overlays per story.`);
      return;
    }
    const overlay: StoryTextOverlay = {
      id: `txt_${Date.now()}`,
      text: draftText.trim().slice(0, 180),
      color: draftTextColor,
      bgStyle: draftTextBg,
      x: 50,
      y: 42,
      scale: 1,
      rotation: 0,
      fontSize: draftFontSize,
    };
    updateActiveSlide((s) => ({ ...s, textOverlays: [...s.textOverlays, overlay] }));
    setDraftText('');
    setToolMode('none');
  };

  const handleAddSticker = (content: string, kind: 'emoji' | 'badge') => {
    if (!activeSlide) return;
    if (activeSlide.stickers.length >= STORY_MAX_STICKERS) {
      setError(`Maximum ${STORY_MAX_STICKERS} stickers per story.`);
      return;
    }
    const sticker: StorySticker = {
      id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 4)}`,
      content,
      kind,
      x: 50,
      y: 55,
      scale: 1,
      rotation: 0,
    };
    updateActiveSlide((s) => ({ ...s, stickers: [...s.stickers, sticker] }));
    setToolMode('none');
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = Math.min(92, Math.max(8, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(88, Math.max(12, ((e.clientY - rect.top) / rect.height) * 100));
    const { kind, id } = draggingRef.current;
    updateActiveSlide((s) =>
      kind === 'text'
        ? {
            ...s,
            textOverlays: s.textOverlays.map((o) => (o.id === id ? { ...o, x, y } : o)),
          }
        : {
            ...s,
            stickers: s.stickers.map((st) => (st.id === id ? { ...st, x, y } : st)),
          }
    );
  };

  const handlePublish = async () => {
    if (slides.length === 0) return;
    if (visibility === 'close_friends' && privacySettings.closeFriendsIds.length === 0) {
      setError('Add at least one person to your Close Friends list in Story Privacy first.');
      return;
    }

    setPublishing(true);
    setError(null);
    const created: StoryItem[] = [];

    try {
      for (let i = 0; i < slides.length; i++) {
        const slide = slides[i];
        const storyId = `story_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        setUploadStatusText(`Uploading ${i + 1} of ${slides.length}...`);
        setUploadProgress(0);

        const uploaded = await uploadStoryMedia({
          file: slide.file,
          storyId,
          onProgress: (pct) => setUploadProgress(pct),
        });

        setUploadStatusText(`Publishing ${i + 1} of ${slides.length}...`);
        const story = await createStory({
          storyId,
          ownerId: currentUser.uid,
          channelId: currentUser.channelId,
          authorName: currentUser.displayName,
          authorHandle: currentUser.handle,
          authorAvatar: currentUser.photoURL,
          authorVerified: Boolean(currentUser.verified),
          mediaType: uploaded.mediaType,
          mediaUrl: uploaded.downloadUrl,
          storagePath: uploaded.storagePath,
          caption: slide.caption,
          textOverlays: slide.textOverlays,
          stickers: slide.stickers,
          durationSeconds: slide.durationSeconds,
          hasAudio: slide.hasAudio,
          visibility,
          allowReplies,
          closeFriendsIds: privacySettings.closeFriendsIds,
          hiddenFromIds: privacySettings.hiddenFromIds,
        });
        created.push(story);

        // Respect server-time 2s upload cooldown when publishing multiple stories
        if (i < slides.length - 1) {
          await new Promise((r) => setTimeout(r, 2600));
        }
      }

      onPublished(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish story.');
    } finally {
      setPublishing(false);
      setUploadStatusText('');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Story"
      className="fixed inset-0 z-[130] bg-black/90 flex items-center justify-center sm:p-4"
    >
      <div className="relative w-full h-full sm:h-[92vh] sm:max-w-[440px] sm:rounded-3xl bg-[#080D1C] text-white overflow-hidden flex flex-col shadow-2xl border border-white/10">
        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,video/x-m4v"
          className="hidden"
          onChange={handleFilesSelected}
        />
        <input
          ref={nativeCameraRef}
          type="file"
          accept="image/*,video/*"
          capture="environment"
          className="hidden"
          onChange={handleFilesSelected}
        />

        {/* Top Bar */}
        <div className="flex items-center justify-between px-3 py-3 pt-safe border-b border-white/10 z-20 bg-[#080D1C]/90 backdrop-blur-md">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close story creator"
            className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          <span className="text-sm font-bold">
            {cameraActive ? 'Camera' : activeSlide ? 'Edit Story' : 'Create Story'}
          </span>

          <div className="flex items-center gap-1.5">
            {activeSlide && (
              <>
                <button
                  type="button"
                  onClick={() => setToolMode(toolMode === 'text' ? 'none' : 'text')}
                  aria-label="Add text"
                  className={`h-9 w-9 rounded-full flex items-center justify-center cursor-pointer ${
                    toolMode === 'text' ? 'bg-[#155EEF]' : 'bg-white/10 hover:bg-white/20'
                  }`}
                >
                  <Type className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode(toolMode === 'sticker' ? 'none' : 'sticker')}
                  aria-label="Add emoji or sticker"
                  className={`h-9 w-9 rounded-full flex items-center justify-center cursor-pointer ${
                    toolMode === 'sticker' ? 'bg-[#713BFF]' : 'bg-white/10 hover:bg-white/20'
                  }`}
                >
                  <Smile className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpenPrivacy}
              aria-label="Story privacy settings"
              className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <Shield className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Canvas */}
        <div
          ref={stageRef}
          onPointerMove={handleStagePointerMove}
          onPointerUp={() => {
            draggingRef.current = null;
          }}
          className="relative flex-1 bg-black flex items-center justify-center overflow-hidden touch-none"
        >
          {cameraActive ? (
            <div className="relative w-full h-full">
              <video
                ref={videoPreviewRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraFacing === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              <div className="absolute bottom-6 left-0 right-0 flex items-center justify-center gap-6">
                <button
                  type="button"
                  onClick={() => void startLiveCamera(cameraFacing === 'user' ? 'environment' : 'user')}
                  aria-label="Switch camera"
                  className="h-12 w-12 rounded-full bg-black/50 backdrop-blur-md text-white flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={capturePhoto}
                  aria-label="Take photo"
                  className="h-16 w-16 rounded-full border-4 border-white bg-white/25 hover:bg-white/40 flex items-center justify-center cursor-pointer"
                >
                  <Camera className="h-6 w-6 text-white" />
                </button>
                <button
                  type="button"
                  onClick={toggleVideoRecording}
                  aria-label={recordingVideo ? 'Stop recording' : 'Record video'}
                  className={`h-12 w-12 rounded-full flex items-center justify-center cursor-pointer ${
                    recordingVideo ? 'bg-rose-600 animate-pulse' : 'bg-black/50 backdrop-blur-md'
                  }`}
                >
                  <Video className="h-5 w-5 text-white" />
                </button>
              </div>
              {recordingVideo && (
                <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-rose-600 px-3 py-1 text-xs font-bold">
                  REC {recordSeconds}s / {STORY_MAX_DURATION_SEC}s
                </div>
              )}
            </div>
          ) : activeSlide ? (
            <>
              {activeSlide.mediaType === 'video' ? (
                <video
                  src={activeSlide.previewUrl}
                  playsInline
                  autoPlay
                  loop
                  muted
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) {
                      updateActiveSlide((s) => ({
                        ...s,
                        durationSeconds: Math.min(STORY_MAX_DURATION_SEC, Math.max(3, Math.round(d))),
                      }));
                    }
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={activeSlide.previewUrl}
                  alt="Story preview"
                  draggable={false}
                  className="w-full h-full object-cover"
                />
              )}

              {/* Draggable Text Overlays */}
              {activeSlide.textOverlays.map((overlay) => {
                const bgClass =
                  overlay.bgStyle === 'solid'
                    ? 'bg-black/80 px-3 py-1.5 rounded-xl'
                    : overlay.bgStyle === 'translucent'
                    ? 'bg-white/20 backdrop-blur-md px-3 py-1.5 rounded-xl'
                    : overlay.bgStyle === 'gradient'
                    ? 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-3 py-1.5 rounded-xl'
                    : 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]';

                return (
                  <div
                    key={overlay.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      draggingRef.current = { kind: 'text', id: overlay.id };
                    }}
                    className={`absolute cursor-grab active:cursor-grabbing max-w-[85%] text-center font-bold break-words group ${bgClass}`}
                    style={{
                      left: `${overlay.x}%`,
                      top: `${overlay.y}%`,
                      color: overlay.color,
                      fontSize: `${overlay.fontSize}px`,
                      transform: `translate(-50%, -50%) scale(${overlay.scale}) rotate(${overlay.rotation}deg)`,
                    }}
                  >
                    {overlay.text}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateActiveSlide((s) => ({
                          ...s,
                          textOverlays: s.textOverlays.filter((o) => o.id !== overlay.id),
                        }));
                      }}
                      aria-label="Remove text"
                      className="ml-1.5 inline-flex h-5 w-5 rounded-full bg-black/75 text-white items-center justify-center text-[10px] align-middle cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                );
              })}

              {/* Draggable Stickers */}
              {activeSlide.stickers.map((sticker) => (
                <div
                  key={sticker.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingRef.current = { kind: 'sticker', id: sticker.id };
                  }}
                  className={`absolute cursor-grab active:cursor-grabbing select-none flex items-center gap-1 ${
                    sticker.kind === 'badge'
                      ? 'rounded-full bg-white/95 text-[#080D1C] px-3.5 py-1.5 text-sm font-extrabold shadow-xl'
                      : 'text-4xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]'
                  }`}
                  style={{
                    left: `${sticker.x}%`,
                    top: `${sticker.y}%`,
                    transform: `translate(-50%, -50%) scale(${sticker.scale}) rotate(${sticker.rotation}deg)`,
                  }}
                >
                  <span>{sticker.content}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateActiveSlide((s) => ({
                        ...s,
                        stickers: s.stickers.filter((st) => st.id !== sticker.id),
                      }));
                    }}
                    aria-label="Remove sticker"
                    className="h-5 w-5 rounded-full bg-black/75 text-white flex items-center justify-center text-[10px] cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div className="p-6 text-center space-y-5 max-w-xs">
              <div className="mx-auto h-16 w-16 rounded-2xl bg-gradient-to-br from-[#155EEF] via-[#713BFF] to-[#00CFE8] flex items-center justify-center shadow-xl">
                <Camera className="h-8 w-8 text-white" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold">Share a 24-hour Story</h3>
                <p className="text-xs text-white/70 leading-relaxed">
                  Upload photos (up to 10 MB) or videos (up to 50 MB), add text & stickers, and control exactly who can view.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void startLiveCamera()}
                  className="h-12 rounded-2xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  Camera
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-12 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ImagePlus className="h-4 w-4" />
                  Gallery
                </button>
              </div>
            </div>
          )}

          {/* Text Tool Drawer */}
          {toolMode === 'text' && activeSlide && (
            <div className="absolute inset-x-0 bottom-0 z-30 bg-[#080D1C]/95 backdrop-blur-lg p-4 border-t border-white/10 space-y-3">
              <input
                type="text"
                autoFocus
                value={draftText}
                onChange={(e) => setDraftText(e.target.value.slice(0, 180))}
                placeholder="Type overlay text..."
                className="w-full h-11 rounded-xl bg-white/10 border border-white/20 px-3.5 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-[#00CFE8]"
              />
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDraftTextColor(c)}
                    className={`h-7 w-7 rounded-full shrink-0 border-2 cursor-pointer ${
                      draftTextColor === c ? 'border-[#00CFE8] scale-110' : 'border-white/30'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Color ${c}`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(['none', 'solid', 'translucent', 'gradient'] as StoryTextBgStyle[]).map((bg) => (
                    <button
                      key={bg}
                      type="button"
                      onClick={() => setDraftTextBg(bg)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize cursor-pointer ${
                        draftTextBg === bg ? 'bg-white text-[#080D1C]' : 'bg-white/10 text-white/80'
                      }`}
                    >
                      {bg}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={16}
                  max={40}
                  value={draftFontSize}
                  onChange={(e) => setDraftFontSize(Number(e.target.value))}
                  className="w-20"
                  aria-label="Text size"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setToolMode('none')}
                  className="h-9 px-3 rounded-full text-xs text-white/75 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddTextOverlay}
                  disabled={!draftText.trim()}
                  className="h-9 px-4 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  Add Text
                </button>
              </div>
            </div>
          )}

          {/* Sticker Tool Drawer */}
          {toolMode === 'sticker' && activeSlide && (
            <div className="absolute inset-x-0 bottom-0 z-30 bg-[#080D1C]/95 backdrop-blur-lg p-4 border-t border-white/10 space-y-3">
              <div className="flex flex-wrap gap-2">
                {STORY_STICKER_BADGES.map((badge) => (
                  <button
                    key={badge}
                    type="button"
                    onClick={() => handleAddSticker(badge, 'badge')}
                    className="rounded-full bg-white text-[#080D1C] px-3 py-1.5 text-xs font-bold cursor-pointer hover:scale-105 transition"
                  >
                    {badge}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-6 gap-2">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => handleAddSticker(em, 'emoji')}
                    className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-2xl flex items-center justify-center cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Upload Overlay */}
          {publishing && (
            <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="text-sm font-bold">{uploadStatusText || 'Publishing story...'}</div>
              <div className="w-56 h-2 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#00CFE8] transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              <div className="text-xs text-white/70">{uploadProgress}%</div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-3 py-3 pb-safe border-t border-white/10 bg-[#080D1C] space-y-2.5 z-20">
          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-[11px] font-medium text-rose-200 flex items-center justify-between gap-2">
              <span className="leading-snug">{error}</span>
              {visibility === 'close_friends' && privacySettings.closeFriendsIds.length === 0 && (
                <button
                  type="button"
                  onClick={onOpenPrivacy}
                  className="shrink-0 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white px-2.5 py-1 text-[10px] font-bold cursor-pointer"
                >
                  Add Friends
                </button>
              )}
            </div>
          )}

          {activeSlide && (
            <>
              {/* Multi-Story Thumbnails */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {slides.map((s, idx) => (
                  <div key={s.localId} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveSlideIdx(idx)}
                      className={`h-11 w-9 rounded-lg overflow-hidden border-2 cursor-pointer ${
                        idx === activeSlideIdx ? 'border-[#00CFE8]' : 'border-white/20 opacity-75'
                      }`}
                    >
                      {s.mediaType === 'video' ? (
                        <video src={s.previewUrl} muted className="h-full w-full object-cover" />
                      ) : (
                        <img src={s.previewUrl} alt="" className="h-full w-full object-cover" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(s.previewUrl);
                        setSlides((prev) => {
                          const next = prev.filter((_, i) => i !== idx);
                          setActiveSlideIdx((cur) => Math.max(0, Math.min(cur, next.length - 1)));
                          return next;
                        });
                      }}
                      aria-label="Remove slide"
                      className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
                {slides.length < 10 && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Add another slide"
                    className="h-11 w-9 rounded-lg border border-dashed border-white/30 bg-white/5 hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Caption + Share button */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={activeSlide.caption}
                  onChange={(e) =>
                    updateActiveSlide((s) => ({
                      ...s,
                      caption: e.target.value.slice(0, STORY_MAX_CAPTION_LENGTH),
                    }))
                  }
                  placeholder="Add a caption..."
                  className="flex-1 min-w-0 h-10 rounded-full bg-white/10 border border-white/15 px-4 text-xs text-white placeholder:text-white/55 focus:outline-none focus:border-[#00CFE8]"
                />
                <button
                  type="button"
                  onClick={handlePublish}
                  disabled={publishing}
                  className="h-10 px-4 rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer shadow-lg"
                >
                  <Send className="h-3.5 w-3.5" />
                  Share {slides.length > 1 ? `(${slides.length})` : ''}
                </button>
              </div>

              {/* Privacy selector — all 4 options always visible on mobile */}
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { v: 'public', label: 'Public', icon: Globe },
                    { v: 'followers', label: 'Followers', icon: Users },
                    { v: 'close_friends', label: 'Close', icon: Star },
                    { v: 'private', label: 'Only Me', icon: Lock },
                  ] as const
                ).map(({ v, label, icon: Icon }) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setVisibility(v);
                      setError(null);
                    }}
                    className={`h-8 px-1.5 rounded-full text-[10.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition min-w-0 ${
                      visibility === v
                        ? v === 'close_friends'
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white text-[#080D1C]'
                        : 'bg-white/10 text-white/80 hover:bg-white/20'
                    }`}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    <span className="truncate">{label}</span>
                    {visibility === v && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
