import { MUSIC_MAX_AUDIO_BYTES } from '../types/music';
import {
  clampAudioDuration,
  clampAudioTrimRange,
  clampVolume,
  computeWaveformPeaks,
  encodePcmSamplesToWavArrayBuffer,
  isSafeAudioUrl,
} from './musicHelpers';

export interface DecodedAudioSummary {
  buffer: AudioBuffer;
  durationSeconds: number;
  peaks: number[];
  sampleRate: number;
  numberOfChannels: number;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext || null;
}

/**
 * Decodes a local File/Blob or CORS-enabled HTTPS audio URL into an AudioBuffer
 * and extracts normalized waveform peaks for the real canvas trimmer.
 */
export async function decodeAudioFromSource(
  source: File | Blob | string,
  barCount = 72
): Promise<DecodedAudioSummary> {
  const Ctor = getAudioContextCtor();
  if (!Ctor) {
    throw new Error('Web Audio API is not supported on this browser or WebView.');
  }

  let arrayBuffer: ArrayBuffer;
  if (typeof source === 'string') {
    if (!isSafeAudioUrl(source)) {
      throw new Error('Blocked unsafe audio URL for decoding.');
    }
    const res = await fetch(source, { mode: 'cors', redirect: 'error' });
    if (!res.ok) {
      throw new Error(`Could not fetch audio for waveform analysis (HTTP ${res.status}).`);
    }
    const contentLen = Number(res.headers.get('content-length') || 0);
    if (contentLen > MUSIC_MAX_AUDIO_BYTES) {
      throw new Error('Remote audio exceeds the 25 MB safety limit.');
    }
    arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MUSIC_MAX_AUDIO_BYTES) {
      throw new Error('Remote audio exceeds the 25 MB safety limit.');
    }
  } else {
    if (source.size > MUSIC_MAX_AUDIO_BYTES) {
      throw new Error('Audio file exceeds the 25 MB safety limit.');
    }
    arrayBuffer = await source.arrayBuffer();
  }

  const ctx = new Ctor();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const ch0 = decoded.getChannelData(0);
    const peaks = computeWaveformPeaks(ch0, barCount);
    return {
      buffer: decoded,
      durationSeconds: clampAudioDuration(decoded.duration),
      peaks,
      sampleRate: decoded.sampleRate,
      numberOfChannels: decoded.numberOfChannels,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Trims an AudioBuffer using real PCM slicing, applies gain + subtle 120ms fade-in/fade-out
 * to prevent clicks, and encodes a valid 16-bit PCM WAV File for preview or upload.
 */
export function trimAudioBufferToWavFile(params: {
  buffer: AudioBuffer;
  startSec: number;
  endSec: number;
  volume?: number;
  fileNameBase?: string;
}): File {
  const { buffer, volume = 1, fileNameBase = 'trimmed_audio' } = params;
  const range = clampAudioTrimRange(params.startSec, params.endSec, buffer.duration);
  const gain = clampVolume(volume);
  const sampleRate = buffer.sampleRate;
  const startSample = Math.max(0, Math.floor(range.startSec * sampleRate));
  const endSample = Math.min(buffer.length, Math.max(startSample + 1, Math.floor(range.endSec * sampleRate)));
  const length = endSample - startSample;
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.12), Math.floor(length / 6));
  const outChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));

  const sliced: Float32Array[] = [];
  for (let ch = 0; ch < outChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      let env = gain;
      if (fadeSamples > 0) {
        if (i < fadeSamples) env *= i / fadeSamples;
        else if (i >= length - fadeSamples) env *= (length - 1 - i) / fadeSamples;
      }
      dst[i] = src[startSample + i] * env;
    }
    sliced.push(dst);
  }

  const wavBuffer = encodePcmSamplesToWavArrayBuffer(sliced, sampleRate);
  const safeBase = fileNameBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'trimmed_audio';
  return new File([wavBuffer], `${safeBase}.wav`, { type: 'audio/wav' });
}

export async function trimAndExportAudioToWavFile(params: {
  source: File | Blob | string;
  startSec: number;
  endSec: number;
  volume?: number;
  fileNameBase?: string;
}): Promise<{ file: File; durationSeconds: number; peaks: number[] }> {
  const decoded = await decodeAudioFromSource(params.source);
  const file = trimAudioBufferToWavFile({
    buffer: decoded.buffer,
    startSec: params.startSec,
    endSec: params.endSec,
    volume: params.volume,
    fileNameBase: params.fileNameBase,
  });
  const trimmed = clampAudioTrimRange(params.startSec, params.endSec, decoded.durationSeconds);
  const durationSeconds = clampAudioDuration(trimmed.endSec - trimmed.startSec);
  const startRatio = decoded.durationSeconds > 0 ? trimmed.startSec / decoded.durationSeconds : 0;
  const endRatio = decoded.durationSeconds > 0 ? trimmed.endSec / decoded.durationSeconds : 1;
  const sliceStart = Math.max(0, Math.floor(startRatio * decoded.peaks.length));
  const sliceEnd = Math.min(decoded.peaks.length, Math.max(sliceStart + 1, Math.ceil(endRatio * decoded.peaks.length)));
  return {
    file,
    durationSeconds,
    peaks: decoded.peaks.slice(sliceStart, sliceEnd),
  };
}

export function isVideoMixingSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const hasAudioCtx = Boolean(getAudioContextCtor());
  const hasRecorder = typeof MediaRecorder !== 'undefined';
  const tempVideo = document.createElement('video');
  const hasCapture =
    typeof (tempVideo as unknown as { captureStream?: () => MediaStream }).captureStream === 'function' ||
    typeof (tempVideo as unknown as { mozCaptureStream?: () => MediaStream }).mozCaptureStream === 'function';
  return hasAudioCtx && hasRecorder && hasCapture;
}

/**
 * Real client-side video + music mixer.
 * Renders the original video frames onto a capture stream (or video.captureStream),
 * blends the original video audio track and trimmed/offset background music track
 * via Web Audio GainNodes into a MediaStreamAudioDestinationNode, and records a real
 * downloadable/uploadable WebM/MP4 file via MediaRecorder.
 */
export async function mixVideoWithMusicToFile(params: {
  videoFile: File;
  musicUrl: string;
  trimStartSec: number;
  trimEndSec: number;
  videoOffsetSec: number;
  musicVolume: number;
  originalVolume: number;
  maxDurationSec?: number;
  outputFileName?: string;
  onProgress?: (pct: number) => void;
}): Promise<File> {
  const Ctor = getAudioContextCtor();
  if (!Ctor || typeof MediaRecorder === 'undefined') {
    throw new Error('This browser/WebView does not support in-browser video audio mixing.');
  }
  if (!isSafeAudioUrl(params.musicUrl)) {
    throw new Error('Blocked unsafe music source URL for video mixing.');
  }

  const videoObjUrl = URL.createObjectURL(params.videoFile);
  const videoEl = document.createElement('video');
  videoEl.src = videoObjUrl;
  videoEl.playsInline = true;
  videoEl.crossOrigin = 'anonymous';
  videoEl.muted = false;
  videoEl.volume = 1;

  let musicBuffer: AudioBuffer;
  try {
    const decoded = await decodeAudioFromSource(params.musicUrl);
    musicBuffer = decoded.buffer;
  } catch {
    URL.revokeObjectURL(videoObjUrl);
    throw new Error(
      'Unable to decode the selected music track for mixing (the audio host may block CORS). Try uploading your own audio file.'
    );
  }

  let audioCtx: AudioContext | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Could not load source video for audio mixing.'));
      };
      const cleanup = () => {
        videoEl.removeEventListener('loadedmetadata', onLoaded);
        videoEl.removeEventListener('error', onError);
      };
      videoEl.addEventListener('loadedmetadata', onLoaded);
      videoEl.addEventListener('error', onError);
      videoEl.load();
    });

    const captureFn =
      (videoEl as unknown as { captureStream?: () => MediaStream }).captureStream ||
      (videoEl as unknown as { mozCaptureStream?: () => MediaStream }).mozCaptureStream;
    if (!captureFn) {
      throw new Error('captureStream() is not supported on this browser. Mix preview still works, and the mix config is saved with your video.');
    }

    const totalDuration = Math.min(
      Math.max(0.5, Number.isFinite(videoEl.duration) ? videoEl.duration : 10),
      params.maxDurationSec ?? 600
    );

    const videoStream = captureFn.call(videoEl);
    const videoTracks = videoStream.getVideoTracks();
    if (videoTracks.length === 0) {
      throw new Error('No video track found in the selected file.');
    }

    audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const destination = audioCtx.createMediaStreamDestination();

    // Original video audio branch
    const origGain = audioCtx.createGain();
    origGain.gain.value = clampVolume(params.originalVolume);
    const origSource = audioCtx.createMediaElementSource(videoEl);
    origSource.connect(origGain);
    origGain.connect(destination);

    // Background music branch (trimmed + positioned at videoOffsetSec)
    const musicGain = audioCtx.createGain();
    musicGain.gain.value = clampVolume(params.musicVolume);
    const musicSource = audioCtx.createBufferSource();
    musicSource.buffer = musicBuffer;
    musicSource.connect(musicGain);
    musicGain.connect(destination);

    const trim = clampAudioTrimRange(params.trimStartSec, params.trimEndSec, musicBuffer.duration);
    const clipDuration = Math.max(0.5, trim.endSec - trim.startSec);
    const safeOffset = Math.max(0, Math.min(Math.max(0, totalDuration - 0.2), params.videoOffsetSec || 0));

    const combinedStream = new MediaStream([...videoTracks, ...destination.stream.getAudioTracks()]);
    const preferredMime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(
      (mime) => MediaRecorder.isTypeSupported(mime)
    );
    const recorder = preferredMime
      ? new MediaRecorder(combinedStream, { mimeType: preferredMime, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(combinedStream);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const recordedPromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: preferredMime || 'video/webm' }));
      recorder.onerror = () => reject(new Error('MediaRecorder failed while exporting the mixed video.'));
    });

    const progressTimer = window.setInterval(() => {
      if (totalDuration > 0 && params.onProgress) {
        const pct = Math.min(99, Math.round((videoEl.currentTime / totalDuration) * 100));
        params.onProgress(pct);
      }
    }, 200);

    recorder.start(250);
    await videoEl.play();
    const musicStartWhen = audioCtx.currentTime + safeOffset;
    musicSource.start(musicStartWhen, trim.startSec, Math.min(clipDuration, Math.max(0.2, totalDuration - safeOffset)));

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(safetyTimer);
        videoEl.removeEventListener('ended', finish);
        resolve();
      };
      const safetyTimer = window.setTimeout(finish, Math.ceil((totalDuration + 1.2) * 1000));
      videoEl.addEventListener('ended', finish);
    });

    window.clearInterval(progressTimer);
    try {
      musicSource.stop();
    } catch {
      // already ended
    }
    videoEl.pause();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const blob = await recordedPromise;
    params.onProgress?.(100);
    const ext = (preferredMime || 'video/webm').includes('mp4') ? 'mp4' : 'webm';
    const base = (params.outputFileName || params.videoFile.name.replace(/\.[^.]+$/, '') || 'vio_mixed').replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );
    return new File([blob], `${base}_mixed.${ext}`, { type: blob.type || 'video/webm' });
  } finally {
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    URL.revokeObjectURL(videoObjUrl);
  }
}

export function isAudioRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function getPreferredAudioRecordMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}
