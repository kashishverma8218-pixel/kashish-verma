import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Mic,
  Pause,
  Play,
  Scissors,
  Square,
  Upload,
  X,
} from 'lucide-react';
import {
  MUSIC_MAX_AUDIO_BYTES,
  MusicLanguageCategory,
  RIGHTS_DECLARATION_TEXT,
  UserMusicUpload,
} from '../../types/music';
import {
  clampAudioDuration,
  clampAudioTrimRange,
  formatAudioTime,
  validateAudioFileIntegrity,
} from '../../services/musicHelpers';
import {
  decodeAudioFromSource,
  getPreferredAudioRecordMimeType,
  isAudioRecordingSupported,
  trimAudioBufferToWavFile,
} from '../../services/musicAudioEngine';
import { uploadUserMusicFile } from '../../services/musicService';
import { WaveformTrimmer } from './WaveformTrimmer';

interface MusicUploadModalProps {
  open: boolean;
  onClose: () => void;
  defaultArtist?: string;
  storageReady: boolean;
  storageError?: string;
  onUploaded: (upload: UserMusicUpload) => void;
}

export const MusicUploadModal: React.FC<MusicUploadModalProps> = ({
  open,
  onClose,
  defaultArtist = '',
  storageReady,
  storageError,
  onUploaded,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [decodedBuffer, setDecodedBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [durationSec, setDurationSec] = useState(0);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState(defaultArtist);
  const [category, setCategory] = useState<MusicLanguageCategory>('custom');
  const [visibility, setVisibility] = useState<'private' | 'public_reuse'>('private');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [exportTrimmedBeforeUpload, setExportTrimmedBeforeUpload] = useState(true);

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setArtist(defaultArtist);
  }, [defaultArtist]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [previewUrl]);

  if (!open) return null;

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  };

  const resetAudio = () => {
    stopPreview();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setDecodedBuffer(null);
    setPeaks([]);
    setDurationSec(0);
    setTrimStartSec(0);
    setTrimEndSec(0);
    setCurrentTime(0);
    setError(null);
  };

  const loadAudioFile = async (file: File) => {
    setError(null);
    const check = await validateAudioFileIntegrity(file);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    stopPreview();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const objUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(objUrl);
    if (!title) {
      setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 120));
    }

    setAnalyzing(true);
    try {
      const decoded = await decodeAudioFromSource(file, 72);
      setDecodedBuffer(decoded.buffer);
      setPeaks(decoded.peaks);
      setDurationSec(decoded.durationSeconds);
      setTrimStartSec(0);
      setTrimEndSec(decoded.durationSeconds);
    } catch {
      // Fallback: let HTMLAudioElement read metadata duration even if Web Audio decode fails.
      setDecodedBuffer(null);
      setPeaks([]);
      const probe = new Audio(objUrl);
      probe.onloadedmetadata = () => {
        const d = clampAudioDuration(probe.duration);
        setDurationSec(d);
        setTrimStartSec(0);
        setTrimEndSec(d);
      };
    } finally {
      setAnalyzing(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    if (!isAudioRecordingSupported()) {
      setError('Audio recording is not supported on this device or browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const mimeType = getPreferredAudioRecordMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        const finalType = mimeType || 'audio/webm';
        const ext = finalType.includes('mp4') ? 'm4a' : finalType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunks, { type: finalType });
        if (blob.size <= 0) {
          setError('Recording was empty. Please try again.');
          return;
        }
        const file = new File([blob], `vio_recording_${Date.now()}.${ext}`, { type: finalType.split(';')[0] });
        if (!title) setTitle(`Voice Track ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
        await loadAudioFile(file);
      };

      setRecordSeconds(0);
      setRecording(true);
      recorder.start(250);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission was denied. Enable microphone access in browser or Android settings.');
    }
  };

  const stopRecording = () => {
    setRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !previewUrl) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      if (el.currentTime < trimStartSec || el.currentTime >= trimEndSec) {
        el.currentTime = trimStartSec;
      }
      el.play().then(() => setIsPlaying(true)).catch(() => setError('Could not play audio preview.'));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Select or record an audio file first.');
      return;
    }
    if (!rightsConfirmed) {
      setError('You must confirm that you own or have permission to upload this audio.');
      return;
    }
    setError(null);
    setUploading(true);
    setProgress(0);
    try {
      let fileToUpload = selectedFile;
      let uploadDuration = durationSec;
      let uploadTrimStart = trimStartSec;
      let uploadTrimEnd = trimEndSec;
      let uploadPeaks = peaks;

      const isTrimmed = durationSec > 0 && (trimStartSec > 0.1 || trimEndSec < durationSec - 0.1);
      if (isTrimmed && exportTrimmedBeforeUpload && decodedBuffer) {
        fileToUpload = trimAudioBufferToWavFile({
          buffer: decodedBuffer,
          startSec: trimStartSec,
          endSec: trimEndSec,
          fileNameBase: title || 'vio_audio',
        });
        const range = clampAudioTrimRange(trimStartSec, trimEndSec, durationSec);
        uploadDuration = clampAudioDuration(range.endSec - range.startSec);
        uploadTrimStart = 0;
        uploadTrimEnd = uploadDuration;
        const sIdx = Math.floor((range.startSec / Math.max(1, durationSec)) * peaks.length);
        const eIdx = Math.ceil((range.endSec / Math.max(1, durationSec)) * peaks.length);
        uploadPeaks = peaks.slice(Math.max(0, sIdx), Math.max(sIdx + 1, eIdx));
      }

      const uploaded = await uploadUserMusicFile({
        file: fileToUpload,
        title,
        artist,
        category,
        durationSeconds: uploadDuration,
        waveformPeaks: uploadPeaks,
        trimStartSec: uploadTrimStart,
        trimEndSec: uploadTrimEnd,
        rightsConfirmed: true,
        visibility,
        onProgress: setProgress,
      });

      onUploaded(uploaded);
      resetAudio();
      setTitle('');
      setRightsConfirmed(false);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to upload audio.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center bg-[#080D1C]/75 sm:p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5 shrink-0">
          <h3 className="text-base font-bold">Upload or Record Audio</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload modal"
            className="rounded-full p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleUpload} className="p-5 space-y-4 overflow-y-auto flex-1">
          {!storageReady && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">Cloud Storage bucket not enabled yet</div>
                <p className="leading-relaxed opacity-90">
                  {storageError ||
                    'You can record, preview, and trim audio locally now, but live uploads require enabling Firebase Storage in Firebase Console.'}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
              {error}
            </div>
          )}

          {/* Source selector */}
          {!selectedFile ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#155EEF]/35 bg-[#155EEF]/[0.05] p-6 hover:bg-[#155EEF]/[0.09] transition-colors cursor-pointer"
              >
                <Upload className="h-7 w-7 text-[#155EEF] dark:text-[#00CFE8]" />
                <div className="text-sm font-semibold">Choose Audio File</div>
                <div className="text-[11px] text-[var(--ink-medium)] text-center">
                  MP3, M4A, AAC, WAV, OGG, WebM · Max {Math.round(MUSIC_MAX_AUDIO_BYTES / (1024 * 1024))} MB
                </div>
              </button>

              <button
                type="button"
                onClick={recording ? stopRecording : startRecording}
                className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 transition-colors cursor-pointer ${
                  recording
                    ? 'border-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'border-[#713BFF]/35 bg-[#713BFF]/[0.05] hover:bg-[#713BFF]/[0.09]'
                }`}
              >
                {recording ? <Square className="h-7 w-7 fill-current" /> : <Mic className="h-7 w-7 text-[#713BFF]" />}
                <div className="text-sm font-semibold">
                  {recording ? `Stop Recording (${formatAudioTime(recordSeconds)})` : 'Record Audio'}
                </div>
                <div className="text-[11px] text-[var(--ink-medium)] text-center">
                  {recording ? 'Tap to finish & trim' : 'Use device microphone'}
                </div>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void loadAudioFile(file);
                  e.target.value = '';
                }}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white cursor-pointer"
                    aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{selectedFile.name}</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">
                      {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · {formatAudioTime(durationSec)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={resetAudio}
                  className="text-xs font-medium text-rose-500 hover:underline shrink-0 cursor-pointer"
                >
                  Change
                </button>
              </div>

              {previewUrl && (
                <audio
                  ref={audioRef}
                  src={previewUrl}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime;
                    setCurrentTime(t);
                    if (trimEndSec > 0 && t >= trimEndSec) {
                      e.currentTarget.pause();
                      setIsPlaying(false);
                    }
                  }}
                  onEnded={() => setIsPlaying(false)}
                  className="hidden"
                />
              )}

              {analyzing ? (
                <div className="flex items-center gap-2 py-4 justify-center text-xs text-[var(--ink-medium)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Decoding waveform…
                </div>
              ) : (
                durationSec > 0 && (
                  <>
                    <WaveformTrimmer
                      peaks={peaks}
                      durationSeconds={durationSec}
                      trimStartSec={trimStartSec}
                      trimEndSec={trimEndSec}
                      currentTimeSec={currentTime}
                      onTrimChange={(s, end) => {
                        setTrimStartSec(s);
                        setTrimEndSec(end);
                      }}
                      onSeek={(t) => {
                        if (audioRef.current) {
                          audioRef.current.currentTime = t;
                          setCurrentTime(t);
                        }
                      }}
                    />
                    {decodedBuffer && (
                      <label className="flex items-center gap-2 text-xs text-[var(--ink-medium)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={exportTrimmedBeforeUpload}
                          onChange={(e) => setExportTrimmedBeforeUpload(e.target.checked)}
                          className="accent-[#155EEF]"
                        />
                        <Scissors className="h-3.5 w-3.5" />
                        <span>Export trimmed clip (16-bit WAV) when trimmed</span>
                      </label>
                    )}
                  </>
                )
              )}
            </div>
          )}

          {/* Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium">
              <span>Track title *</span>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Original beat / voiceover"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm outline-none focus:border-[#155EEF]"
              />
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Artist / Creator name</span>
              <input
                type="text"
                maxLength={100}
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Your name"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm outline-none focus:border-[#155EEF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium">
              <span>Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MusicLanguageCategory)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm outline-none focus:border-[#155EEF]"
              >
                <option value="custom">Original / Custom</option>
                <option value="hindi">Hindi</option>
                <option value="english">English</option>
                <option value="international">International</option>
                <option value="instrumental">Instrumental</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Availability</span>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'private' | 'public_reuse')}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2.5 text-sm outline-none focus:border-[#155EEF]"
              >
                <option value="private">Private (Only me)</option>
                <option value="public_reuse">Allow creator reuse</option>
              </select>
            </label>
          </div>

          {/* Mandatory Rights Confirmation */}
          <label className="flex items-start gap-2.5 rounded-xl border border-[#155EEF]/25 bg-[#155EEF]/[0.05] p-3 text-xs leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={rightsConfirmed}
              onChange={(e) => setRightsConfirmed(e.target.checked)}
              className="mt-0.5 accent-[#155EEF]"
            />
            <span>{RIGHTS_DECLARATION_TEXT}</span>
          </label>

          {uploading && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-[var(--ink-medium)]">
                <span>Uploading audio…</span>
                <span className="tabular-nums font-semibold">{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--card-hover)] overflow-hidden">
                <div
                  style={{ width: `${progress}%` }}
                  className="h-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#00CFE8] transition-all"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2.5 text-sm font-medium text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile || !rightsConfirmed || recording}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
              Save &amp; Upload
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
