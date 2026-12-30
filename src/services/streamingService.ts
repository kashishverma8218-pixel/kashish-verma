/**
 * Vio Streaming Cloud & Adaptive Bitrate (ABR) Client Engine
 * Provides real authorized GCS resumable uploads, Cloud Transcoder job submission,
 * secure playback authorization, and adaptive bitrate calculation.
 */

import { auth, getOptionalAppCheckToken } from '../firebase';
import {
  ApiRequestError,
  fetchJsonWithTimeout,
  getApiConfigStatus,
  parseSafeJsonResponse,
  resolveApiUrl,
  resolveMediaCdnUrl,
} from '../config/apiConfig';
import { NotificationItem, VideoStreamQuality } from '../types/video';
import {
  formatDurationCompact,
  getMaxDurationSeconds,
  MAX_LONG_VIDEO_DURATION_SECONDS,
  MAX_REEL_DURATION_SECONDS,
  validateVideoDuration,
  VideoUploadTarget,
} from '../../shared/videoDuration';

export const DEFAULT_PLAYABLE_VIDEO_URL = '';

export const DEFAULT_PLAYABLE_REEL_URL = '';

export const CDN_STREAM_MIRRORS: Record<string, string[]> = {};

/**
 * Resolves public image/poster/avatar /api/media/asset URLs through the configured CDN
 * when available, or through the backend origin URL otherwise.
 */
export function resolveCdnAssetUrl(url?: string | null, isPrivate: boolean = false): string {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/')) {
    try {
      return resolveMediaCdnUrl(trimmed, isPrivate);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

/**
 * Normalizes playable video URLs loaded from Firestore or API routes.
 * Never substitutes hardcoded demo/sample videos for missing or broken streams.
 */
export function sanitizePlayableVideoUrl(
  url?: string | null,
  _itemId?: string,
  _kind: 'video' | 'reel' = 'video',
  rejectBlob: boolean = false
): string {
  const trimmed = typeof url === 'string' ? url.trim() : '';

  if (!trimmed) {
    return '';
  }

  if (trimmed.startsWith('blob:')) {
    return rejectBlob ? '' : trimmed;
  }

  if (trimmed.startsWith('/api/')) {
    try {
      return resolveMediaCdnUrl(trimmed, false);
    } catch {
      return trimmed;
    }
  }

  return trimmed;
}

export const SUPPORTED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'] as const;
export const SUPPORTED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
] as const;
export {
  formatDurationCompact,
  getMaxDurationSeconds,
  MAX_LONG_VIDEO_DURATION_SECONDS,
  MAX_REEL_DURATION_SECONDS,
  validateVideoDuration,
};
export type { VideoUploadTarget };

export const MAX_SHORTS_DURATION_SECONDS = MAX_REEL_DURATION_SECONDS;
export const MAX_VIDEO_FILE_BYTES = 500 * 1024 * 1024;

export interface VideoFileValidationResult {
  valid: boolean;
  error?: string;
  formatLabel?: 'MP4' | 'MOV' | 'WebM';
}

export function validateUploadVideoFile(file: File): VideoFileValidationResult {
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  let formatLabel: 'MP4' | 'MOV' | 'WebM' | undefined;
  if (lowerName.endsWith('.mp4') || lowerName.endsWith('.m4v') || mime === 'video/mp4' || mime === 'video/x-m4v') {
    formatLabel = 'MP4';
  } else if (lowerName.endsWith('.mov') || mime === 'video/quicktime') {
    formatLabel = 'MOV';
  } else if (lowerName.endsWith('.webm') || mime === 'video/webm') {
    formatLabel = 'WebM';
  }

  if (!formatLabel) {
    return {
      valid: false,
      error: 'Unsupported video format. Please upload an MP4, MOV, or WebM file.',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Selected video file is empty.',
    };
  }

  if (file.size > MAX_VIDEO_FILE_BYTES) {
    return {
      valid: false,
      error: `Video file (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 500 MB upload limit.`,
    };
  }

  return { valid: true, formatLabel };
}

/**
 * Builds truthful stream quality metadata:
 * - Multi-tier ladder only when masterUrl is an HLS .m3u8 playlist
 * - Single source entry when pointing to an untranscoded raw file
 */
export function buildStreamLadder(
  _videoId: string,
  masterUrl: string,
  sourceDims?: { width?: number; height?: number }
): VideoStreamQuality[] {
  const isHlsPlaylist = /\.m3u8(\?|$)/i.test(masterUrl);
  if (!isHlsPlaylist) {
    const w = sourceDims?.width && sourceDims.width > 0 ? sourceDims.width : 1280;
    const h = sourceDims?.height && sourceDims.height > 0 ? sourceDims.height : 720;
    const shortEdge = Math.min(w, h);
    const label = shortEdge >= 1080 ? '1080p Source' : shortEdge >= 720 ? '720p Source' : `${shortEdge}p Source`;
    return [
      {
        label,
        resolution: `${w}x${h}`,
        bitrateKbps: shortEdge >= 1080 ? 5000 : 2500,
        fps: 30,
        url: masterUrl,
        isMaster: true,
      },
    ];
  }

  return [
    {
      label: '1080p HD',
      resolution: '1920x1080',
      bitrateKbps: 5500,
      fps: 30,
      url: masterUrl,
      isMaster: true,
    },
    {
      label: '720p HD',
      resolution: '1280x720',
      bitrateKbps: 2800,
      fps: 30,
      url: masterUrl,
    },
    {
      label: '480p',
      resolution: '854x480',
      bitrateKbps: 1400,
      fps: 30,
      url: masterUrl,
    },
    {
      label: '360p',
      resolution: '640x360',
      bitrateKbps: 800,
      fps: 30,
      url: masterUrl,
    },
  ];
}

/**
 * Calculates optimal streaming quality tier based on buffer health
 */
export function calculateAdaptiveBitrate(
  bufferSeconds: number,
  _currentResolution: string,
  qualities: VideoStreamQuality[]
): VideoStreamQuality {
  if (bufferSeconds < 2.5) {
    return qualities.find((q) => q.bitrateKbps <= 1500) || qualities[qualities.length - 1];
  }
  if (bufferSeconds > 8) {
    return qualities[0];
  }
  return qualities.find((q) => q.bitrateKbps >= 2500 && q.bitrateKbps <= 3500) || qualities[1] || qualities[0];
}

export type UploadStatusPhase =
  | 'idle'
  | 'staged'
  | 'validating'
  | 'uploading'
  | 'paused'
  | 'verifying'
  | 'processing'
  | 'completed'
  | 'failed';

export interface UploadPermissionCheck {
  authorized: boolean;
  uid?: string;
  email?: string | null;
  storageReady: boolean;
  transcoderReady: boolean;
  bucketName?: string;
  storageError?: string;
  transcoderError?: string;
  message?: string;
}

export interface UploadSessionResponse {
  success: boolean;
  videoId: string;
  uploadUrl: string;
  uploadSessionToken: string;
  objectPath: string;
  gcsUri: string;
  bucketName: string;
  maxChunkBytes: number;
  expiresAt: number;
}

export class StreamingServiceError extends Error {
  code?: string;
  statusCode?: number;

  constructor(message: string, code?: string, statusCode?: number) {
    super(message);
    this.name = 'StreamingServiceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

async function getFirebaseAuthToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new StreamingServiceError(
      'Firebase authentication required. Please sign in with Google or Email/Password before uploading to Cloud Storage.',
      'AUTH_REQUIRED',
      401
    );
  }
  return user.getIdToken();
}

async function buildProtectedHeaders(base: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...base };
  const appCheckToken = await getOptionalAppCheckToken();
  if (appCheckToken) {
    headers['X-Firebase-AppCheck'] = appCheckToken;
  }
  return headers;
}

async function parseStreamingApiJson<T = any>(res: Response, fallbackLabel: string): Promise<T> {
  try {
    return await parseSafeJsonResponse<T>(res, fallbackLabel);
  } catch (err: any) {
    if (err instanceof ApiRequestError) {
      throw new StreamingServiceError(err.message, err.code, err.statusCode);
    }
    throw new StreamingServiceError(err?.message || `${fallbackLabel} failed.`, undefined, res.status);
  }
}

async function parseChunk308Range(res: Response): Promise<string | null> {
  const headerRange = res.headers?.get?.('Range') || null;
  const raw = await res.text().catch(() => '');
  const trimmed = raw.trim();
  if (!trimmed) return headerRange;
  if (trimmed.startsWith('<')) {
    throw new StreamingServiceError(
      'Received HTML instead of JSON from chunk upload proxy.',
      'HTML_INSTEAD_OF_JSON',
      res.status
    );
  }
  try {
    const parsed = JSON.parse(trimmed);
    return parsed?.range || headerRange;
  } catch {
    return headerRange;
  }
}

/**
 * Validates Firebase Auth permissions and queries backend GCP readiness
 * (bucket access & Transcoder API availability) before upload starts.
 */
export async function checkUploadPermissions(): Promise<UploadPermissionCheck> {
  const user = auth.currentUser;
  if (!user?.uid) {
    return {
      authorized: false,
      storageReady: false,
      transcoderReady: false,
      message:
        'Please sign in with a Firebase account (Google or Email/Password) to access Cloud Storage upload permissions.',
    };
  }

  try {
    await user.getIdToken();
  } catch (err: any) {
    return {
      authorized: false,
      uid: user.uid,
      email: user.email,
      storageReady: false,
      transcoderReady: false,
      message: err?.message || 'Could not verify your Firebase ID token. Please sign in again.',
    };
  }

  const apiConfig = getApiConfigStatus();
  if (!apiConfig.isConfigured) {
    return {
      authorized: true,
      uid: user.uid,
      email: user.email,
      storageReady: false,
      transcoderReady: false,
      message: apiConfig.error || 'Backend API URL is not configured.',
    };
  }

  try {
    const headers = await buildProtectedHeaders({
      Authorization: `Bearer ${await user.getIdToken()}`,
    });

    let storageReady = false;
    let transcoderReady = false;
    let bucketName: string | undefined;
    let storageError: string | undefined;
    let transcoderError: string | undefined;

    try {
      const { data } = await fetchJsonWithTimeout<any>('/api/infrastructure/status', {
        headers,
        timeoutMs: 10_000,
        fallbackLabel: 'Infrastructure Telemetry (/api/infrastructure/status)',
      });
      const cs = data?.cloudStorageAndHls || {};
      const ct = cs?.hlsTranscoding || {};
      storageReady = Boolean(cs.bucketAccessible);
      transcoderReady = Boolean(ct.apiAccessible);
      bucketName = typeof cs.bucketName === 'string' ? cs.bucketName : undefined;
      storageError = typeof cs.bucketError === 'string' ? cs.bucketError : undefined;
      transcoderError = typeof ct.apiError === 'string' ? ct.apiError : undefined;
    } catch (infraErr: any) {
      if (infraErr instanceof ApiRequestError && (infraErr.statusCode === 401 || infraErr.statusCode === 403)) {
        throw infraErr;
      }
      const { data } = await fetchJsonWithTimeout<any>('/api/health', {
        timeoutMs: 10_000,
        fallbackLabel: 'Backend Health Check (/api/health)',
      });
      storageReady = Boolean(data?.readiness?.storageReady);
      transcoderReady = Boolean(data?.readiness?.transcoderReady);
    }

    let message: string | undefined;
    if (!storageReady) {
      message =
        storageError ||
        'Cloud Storage bucket is not accessible yet. Direct video uploads require an active Storage bucket, or you can publish via HTTPS Stream URL.';
    }

    return {
      authorized: true,
      uid: user.uid,
      email: user.email,
      storageReady,
      transcoderReady,
      bucketName,
      storageError,
      transcoderError,
      message,
    };
  } catch (err: any) {
    return {
      authorized: true,
      uid: user.uid,
      email: user.email,
      storageReady: false,
      transcoderReady: false,
      message: err?.message || 'Media server unreachable.',
    };
  }
}

/**
 * Requests an authorized Google Cloud Storage resumable upload session from the server.
 */
export async function requestResumableUploadSession(params: {
  videoId: string;
  folder: 'videos' | 'thumbnails' | 'profileImages';
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  visibility?: 'public' | 'unlisted' | 'private';
}): Promise<UploadSessionResponse> {
  const idToken = await getFirebaseAuthToken();
  const headers = await buildProtectedHeaders({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  });
  const res = await fetch(resolveApiUrl('/api/uploads/session'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  return parseStreamingApiJson<UploadSessionResponse>(res, 'Upload authorization');
}

export async function verifyUploadedStorageObject(objectPath: string): Promise<{
  exists: boolean;
  sizeBytes: number;
  contentType: string;
  ownerId?: string;
}> {
  const idToken = await getFirebaseAuthToken();
  const headers = await buildProtectedHeaders({
    Authorization: `Bearer ${idToken}`,
  });
  const res = await fetch(resolveApiUrl(`/api/uploads/verify?objectPath=${encodeURIComponent(objectPath)}`), {
    headers,
  });
  return parseStreamingApiJson(res, 'Uploaded object verification');
}

function parseCommittedByteOffset(rangeHeader: string | null): number {
  if (!rangeHeader) return 0;
  const match = /bytes=0-(\d+)/i.exec(rangeHeader);
  if (!match) return 0;
  return parseInt(match[1], 10) + 1;
}

export type ResumableUploadControllerState =
  | 'idle'
  | 'uploading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface ResumableUploadResult {
  objectPath: string;
  gcsUri: string;
  bucketName: string;
  bytesTransferred: number;
  totalBytes: number;
}

/**
 * Stateful resumable chunked upload controller supporting Pause, Resume, Retry,
 * and Cancel while preserving the GCS session URI and committed byte offset.
 */
export class ResumableUploadController {
  readonly file: File;
  readonly videoId: string;
  readonly folder: 'videos' | 'thumbnails' | 'profileImages';
  readonly visibility: 'public' | 'unlisted' | 'private';
  readonly contentType: string;

  private session: UploadSessionResponse | null = null;
  private committedOffset = 0;
  private useServerChunkProxy = false;
  private abortController: AbortController | null = null;
  private state: ResumableUploadControllerState = 'idle';
  private hasAttemptedUpload = false;
  private onProgress?: (pct: number, bytesTransferred: number, totalBytes: number) => void;
  private onStateChange?: (state: ResumableUploadControllerState) => void;

  constructor(params: {
    file: File;
    videoId: string;
    folder: 'videos' | 'thumbnails' | 'profileImages';
    visibility?: 'public' | 'unlisted' | 'private';
    onProgress?: (pct: number, bytesTransferred: number, totalBytes: number) => void;
    onStateChange?: (state: ResumableUploadControllerState) => void;
  }) {
    this.file = params.file;
    this.videoId = params.videoId;
    this.folder = params.folder;
    this.visibility = params.visibility || 'public';
    this.contentType = params.file.type || (this.folder === 'videos' ? 'video/mp4' : 'image/jpeg');
    this.onProgress = params.onProgress;
    this.onStateChange = params.onStateChange;
  }

  getState(): ResumableUploadControllerState {
    return this.state;
  }

  getCommittedOffset(): number {
    return this.committedOffset;
  }

  getSession(): UploadSessionResponse | null {
    return this.session;
  }

  private setState(next: ResumableUploadControllerState) {
    this.state = next;
    this.onStateChange?.(next);
  }

  pause(): void {
    if (this.state !== 'uploading') return;
    this.setState('paused');
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  cancel(): void {
    this.setState('canceled');
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  /**
   * Probes GCS for how many bytes were committed before interruption.
   * Returns -1 if session expired (404/410), or committed byte offset >= 0.
   */
  private async probeRemoteCommittedOffset(session: UploadSessionResponse): Promise<number> {
    const totalSize = this.file.size;
    const probeRange = `bytes */${totalSize}`;

    if (!this.useServerChunkProxy) {
      try {
        const directRes = await fetch(session.uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Range': probeRange,
          },
        });
        if (directRes.status === 308) {
          return parseCommittedByteOffset(directRes.headers.get('Range'));
        }
        if (directRes.ok) {
          return totalSize;
        }
        if (directRes.status === 404 || directRes.status === 410) {
          return -1;
        }
      } catch (err) {
        if (err instanceof TypeError) {
          this.useServerChunkProxy = true;
        }
      }
    }

    const idToken = await getFirebaseAuthToken();
    const proxyHeaders = await buildProtectedHeaders({
      Authorization: `Bearer ${idToken}`,
      'X-Upload-Session-Token': session.uploadSessionToken,
      'Content-Type': this.contentType,
      'Content-Range': probeRange,
    });
    const proxyRes = await fetch(resolveApiUrl('/api/uploads/chunk'), {
      method: 'PUT',
      headers: proxyHeaders,
    });

    if (proxyRes.status === 308) {
      const range = await parseChunk308Range(proxyRes);
      return parseCommittedByteOffset(range);
    }
    if (proxyRes.ok) {
      return totalSize;
    }
    if (proxyRes.status === 404 || proxyRes.status === 410) {
      return -1;
    }
    return this.committedOffset;
  }

  async startOrResume(): Promise<ResumableUploadResult> {
    if (this.state === 'canceled') {
      throw new StreamingServiceError('Upload was canceled.', 'UPLOAD_CANCELED');
    }

    const totalSize = this.file.size;
    this.setState('uploading');

    try {
      // Create a fresh session if none exists or token expired
      if (!this.session || Date.now() >= this.session.expiresAt - 60_000) {
        this.committedOffset = 0;
        this.session = await requestResumableUploadSession({
          videoId: this.videoId,
          folder: this.folder,
          fileName: this.file.name,
          contentType: this.contentType,
          fileSizeBytes: totalSize,
          visibility: this.visibility,
        });
      } else if (this.committedOffset > 0 || this.hasAttemptedUpload) {
        const probed = await this.probeRemoteCommittedOffset(this.session);
        if (probed < 0) {
          // Session expired remotely — cleanly create a new session from byte 0
          this.committedOffset = 0;
          this.session = await requestResumableUploadSession({
            videoId: this.videoId,
            folder: this.folder,
            fileName: this.file.name,
            contentType: this.contentType,
            fileSizeBytes: totalSize,
            visibility: this.visibility,
          });
        } else {
          this.committedOffset = probed;
        }
      }
    } catch (initErr: any) {
      this.setState('failed');
      throw initErr;
    }

    this.hasAttemptedUpload = true;
    const session = this.session;
    const chunkSize = Math.max(256 * 1024, session.maxChunkBytes || 8 * 1024 * 1024);

    const initialPct = totalSize > 0 ? Math.min(100, Math.round((this.committedOffset / totalSize) * 100)) : 100;
    this.onProgress?.(initialPct, this.committedOffset, totalSize);

    while (this.committedOffset < totalSize) {
      if (this.getState() === 'paused') {
        throw new StreamingServiceError('Upload paused by user.', 'UPLOAD_PAUSED');
      }
      if (this.getState() === 'canceled') {
        throw new StreamingServiceError('Upload canceled by user.', 'UPLOAD_CANCELED');
      }

      const end = Math.min(this.committedOffset + chunkSize, totalSize);
      const chunk = this.file.slice(this.committedOffset, end);
      const contentRange = `bytes ${this.committedOffset}-${end - 1}/${totalSize}`;
      let chunkSuccess = false;
      let lastErr: Error | null = null;

      for (let attempt = 0; attempt < 3 && !chunkSuccess; attempt++) {
        if (this.getState() === 'paused') {
          throw new StreamingServiceError('Upload paused by user.', 'UPLOAD_PAUSED');
        }
        if (this.getState() === 'canceled') {
          throw new StreamingServiceError('Upload canceled by user.', 'UPLOAD_CANCELED');
        }

        const controller = new AbortController();
        this.abortController = controller;

        try {
          if (!this.useServerChunkProxy) {
            try {
              const directRes = await fetch(session.uploadUrl, {
                method: 'PUT',
                headers: {
                  'Content-Type': this.contentType,
                  'Content-Range': contentRange,
                },
                body: chunk,
                signal: controller.signal,
              });

              if (directRes.status === 308) {
                const committed = parseCommittedByteOffset(directRes.headers.get('Range'));
                this.committedOffset = committed > this.committedOffset ? committed : end;
                chunkSuccess = true;
                break;
              }
              if (directRes.ok) {
                this.committedOffset = totalSize;
                chunkSuccess = true;
                break;
              }
              if (directRes.status === 404 || directRes.status === 410) {
                this.session = null;
                this.committedOffset = 0;
                throw new StreamingServiceError(
                  'Upload session expired. Click Retry Upload to start a fresh session.',
                  'UPLOAD_SESSION_EXPIRED',
                  directRes.status
                );
              }
              const errText = await directRes.text().catch(() => '');
              throw new StreamingServiceError(
                errText || `Direct GCS upload returned HTTP ${directRes.status}`,
                'GCS_DIRECT_UPLOAD_FAILED',
                directRes.status
              );
            } catch (directErr: any) {
              if (directErr?.name === 'AbortError') {
                throw directErr;
              }
              if (directErr instanceof TypeError) {
                this.useServerChunkProxy = true;
              } else {
                throw directErr;
              }
            }
          }

          if (this.useServerChunkProxy) {
            const idToken = await getFirebaseAuthToken();
            const proxyHeaders = await buildProtectedHeaders({
              Authorization: `Bearer ${idToken}`,
              'X-Upload-Session-Token': session.uploadSessionToken,
              'Content-Type': this.contentType,
              'Content-Range': contentRange,
            });
            const proxyRes = await fetch(resolveApiUrl('/api/uploads/chunk'), {
              method: 'PUT',
              headers: proxyHeaders,
              body: chunk,
              signal: controller.signal,
            });

            if (proxyRes.status === 308) {
              const range = await parseChunk308Range(proxyRes);
              const committed = parseCommittedByteOffset(range);
              this.committedOffset = committed > this.committedOffset ? committed : end;
              chunkSuccess = true;
              break;
            }
            if (proxyRes.ok) {
              const contentType = proxyRes.headers?.get?.('content-type') || '';
              if (contentType.toLowerCase().includes('text/html')) {
                await parseStreamingApiJson(proxyRes, 'Resumable chunk upload');
              }
              this.committedOffset = totalSize;
              chunkSuccess = true;
              break;
            }
            try {
              await parseStreamingApiJson(proxyRes, 'Resumable chunk upload');
            } catch (chunkErr: any) {
              if (
                proxyRes.status === 404 ||
                proxyRes.status === 410 ||
                chunkErr?.code === 'UPLOAD_SESSION_EXPIRED'
              ) {
                this.session = null;
                this.committedOffset = 0;
                throw new StreamingServiceError(
                  chunkErr?.message || 'Upload session expired. Click Retry Upload to restart.',
                  'UPLOAD_SESSION_EXPIRED',
                  410
                );
              }
              throw chunkErr;
            }
          }
        } catch (err: any) {
          this.abortController = null;
          const currentState = this.getState();
          if (err?.name === 'AbortError' || currentState === 'paused' || currentState === 'canceled') {
            throw new StreamingServiceError(
              currentState === 'paused' ? 'Upload paused by user.' : 'Upload canceled by user.',
              currentState === 'paused' ? 'UPLOAD_PAUSED' : 'UPLOAD_CANCELED'
            );
          }

          lastErr = err instanceof Error ? err : new Error(String(err));
          const status = (err as StreamingServiceError)?.statusCode;
          // Do not retry non-transient 4xx validation/permission/session-expired errors
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            break;
          }
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          }
        } finally {
          if (this.abortController === controller) {
            this.abortController = null;
          }
        }
      }

      if (!chunkSuccess) {
        this.setState('failed');
        throw lastErr || new StreamingServiceError('Resumable upload interrupted after 3 retries.');
      }

      const pct = totalSize > 0 ? Math.min(100, Math.round((this.committedOffset / totalSize) * 100)) : 100;
      this.onProgress?.(pct, this.committedOffset, totalSize);
    }

    this.setState('completed');
    return {
      objectPath: session.objectPath,
      gcsUri: session.gcsUri,
      bucketName: session.bucketName,
      bytesTransferred: this.committedOffset,
      totalBytes: totalSize,
    };
  }
}

/**
 * Uploads a File in 8 MiB resumable chunks directly to GCS (with automatic
 * retry/resume offset probing and authenticated server chunk fallback if CORS blocks direct GCS PUT).
 */
export async function uploadFileResumableInChunks(params: {
  file: File;
  videoId: string;
  folder: 'videos' | 'thumbnails' | 'profileImages';
  visibility?: 'public' | 'unlisted' | 'private';
  onProgress?: (pct: number, bytesTransferred: number, totalBytes: number) => void;
}): Promise<{ objectPath: string; gcsUri: string; bucketName: string }> {
  const controller = new ResumableUploadController(params);
  const result = await controller.startOrResume();
  return {
    objectPath: result.objectPath,
    gcsUri: result.gcsUri,
    bucketName: result.bucketName,
  };
}

/**
 * Triggers a real Google Cloud Transcoder API HLS job (360p/480p/720p/1080p) on Cloud Run.
 */
export async function startVideoProcessing(params: {
  videoId: string;
  sourceObjectPath: string;
  collectionName?: 'videos' | 'reels';
  sourceWidth?: number;
  sourceHeight?: number;
  trimStart?: number;
  trimEnd?: number;
  isMutedAudio?: boolean;
}): Promise<{
  success: boolean;
  jobName: string;
  state: string;
  hlsOutputPrefix: string;
}> {
  const idToken = await getFirebaseAuthToken();
  const headers = await buildProtectedHeaders({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  });
  const res = await fetch(resolveApiUrl(`/api/videos/${encodeURIComponent(params.videoId)}/process`), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sourceObjectPath: params.sourceObjectPath,
      collectionName: params.collectionName || 'videos',
      sourceWidth: params.sourceWidth,
      sourceHeight: params.sourceHeight,
      trimStart: params.trimStart,
      trimEnd: params.trimEnd,
      isMutedAudio: params.isMutedAudio,
    }),
  });

  return parseStreamingApiJson(res, 'Cloud Transcoder start');
}

export async function getVideoProcessingStatus(videoId: string): Promise<{
  videoId: string;
  state: string;
  transcodingStatus: 'pending' | 'processing' | 'ready' | 'failed';
  hlsManifestUrl?: string;
  errorMessage?: string;
}> {
  const baseHeaders: Record<string, string> = {};
  if (auth.currentUser) {
    try {
      baseHeaders.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    } catch {
      // optional
    }
  }
  const headers = await buildProtectedHeaders(baseHeaders);
  const res = await fetch(resolveApiUrl(`/api/videos/${encodeURIComponent(videoId)}/status`), { headers });
  return parseStreamingApiJson(res, 'Transcode status check');
}

export async function fetchPlaybackSession(videoId: string): Promise<{
  videoId: string;
  visibility: 'public' | 'unlisted' | 'private';
  transcodingStatus: 'pending' | 'processing' | 'ready' | 'failed';
  hlsUrl: string | null;
  fallbackUrl: string | null;
  originHlsUrl?: string | null;
  originFallbackUrl?: string | null;
  deliveryMode?: 'cdn' | 'origin-cache' | 'private-origin';
  cdnBaseUrl?: string | null;
}> {
  const baseHeaders: Record<string, string> = {};
  if (auth.currentUser) {
    try {
      baseHeaders.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    } catch {
      // optional
    }
  }
  const headers = await buildProtectedHeaders(baseHeaders);
  const res = await fetch(resolveApiUrl(`/api/videos/${encodeURIComponent(videoId)}/playback`), { headers });
  const data = await parseStreamingApiJson(res, 'Playback authorization');
  const isPrivate = data.visibility === 'private';
  const resolveSessionMedia = (u: string | null | undefined, preferOrigin: boolean): string | null => {
    if (!u || typeof u !== 'string') return null;
    if (/^https?:\/\//i.test(u)) return u;
    return preferOrigin ? resolveApiUrl(u) : resolveMediaCdnUrl(u, isPrivate);
  };

  return {
    ...data,
    hlsUrl: resolveSessionMedia(data.hlsUrl, false),
    fallbackUrl: resolveSessionMedia(data.fallbackUrl, false),
    originHlsUrl: resolveSessionMedia(data.originHlsUrl || data.hlsUrl, true),
    originFallbackUrl: resolveSessionMedia(data.originFallbackUrl || data.fallbackUrl, true),
  };
}

/**
 * Records a rate-limited, server-deduplicated video/reel view.
 */
export async function recordVideoViewOnServer(videoId: string): Promise<{
  success: boolean;
  counted: boolean;
  deduplicated?: boolean;
  mode?: string;
}> {
  if (!auth.currentUser) {
    return {
      success: false,
      counted: false,
    };
  }

  const baseHeaders: Record<string, string> = {};
  try {
    baseHeaders.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  } catch {
    return {
      success: false,
      counted: false,
    };
  }

  try {
    const headers = await buildProtectedHeaders(baseHeaders);
    const res = await fetch(resolveApiUrl(`/api/videos/${encodeURIComponent(videoId)}/view`), {
      method: 'POST',
      headers,
    });
    const data = await parseSafeJsonResponse<any>(res, 'Record video view');
    return {
      success: Boolean(data.success),
      counted: Boolean(data.counted),
      deduplicated: Boolean(data.deduplicated),
      mode: data.mode,
    };
  } catch {
    return {
      success: false,
      counted: false,
    };
  }
}

/**
 * Creates a validated notification via the backend API (stamps senderId server-side).
 */
export async function createNotificationOnServer(notification: {
  userId: string;
  type: NotificationItem['type'];
  title: string;
  message: string;
  avatar?: string;
  thumbnailUrl?: string;
  videoId?: string;
  channelId?: string;
}): Promise<{
  success: boolean;
  id?: string;
  mode?: string;
  fallbackToClient?: boolean;
}> {
  const idToken = await getFirebaseAuthToken();
  try {
    const headers = await buildProtectedHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    });
    const res = await fetch(resolveApiUrl('/api/notifications'), {
      method: 'POST',
      headers,
      body: JSON.stringify(notification),
    });
    try {
      const data = await parseSafeJsonResponse<any>(res, 'Create notification');
      return {
        success: true,
        id: data.id,
        mode: data.mode,
      };
    } catch (parseErr: any) {
      const isSelfNotification = notification.userId === auth.currentUser?.uid;
      if (res.status >= 500 || parseErr?.code === 'FIRESTORE_ADMIN_PERMISSION_DENIED') {
        return {
          success: false,
          fallbackToClient: isSelfNotification,
        };
      }
      throw new StreamingServiceError(
        parseErr?.message || `Failed to create notification (${res.status}).`,
        parseErr?.code,
        res.status
      );
    }
  } catch (err) {
    if (err instanceof StreamingServiceError) {
      throw err;
    }
    return {
      success: false,
      fallbackToClient: notification.userId === auth.currentUser?.uid,
    };
  }
}

/**
 * Checks streaming server and GCP readiness
 */
export async function checkStreamingServerHealth(): Promise<{
  online: boolean;
  edgeRegion: string;
  latencyMs: number;
  gcpReady?: boolean;
}> {
  try {
    const { data, latencyMs } = await fetchJsonWithTimeout<any>('/api/health', {
      timeoutMs: 8_000,
      fallbackLabel: 'Backend Health Check (/api/health)',
    });
    if (data && typeof data.status === 'string') {
      return {
        online: true,
        edgeRegion: data.runtime === 'google-cloud-run' ? 'Google Cloud Run' : 'VIO Media Server',
        latencyMs,
        gcpReady: data.status === 'online',
      };
    }
  } catch {
    // ignore
  }
  return {
    online: false,
    edgeRegion: 'Server Unreachable',
    latencyMs: 0,
    gcpReady: false,
  };
}

/**
 * Reads actual video duration from local File/Blob metadata using an off-screen <video> element.
 * Rejects missing, NaN, Infinity, <= 0, corrupted, or timed-out metadata.
 */
export function readVideoFileDuration(
  source: File | Blob,
  timeoutMs: number = 12_000
): Promise<{ valid: boolean; durationSeconds?: number; width?: number; height?: number; error?: string }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(source);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (result: {
      valid: boolean;
      durationSeconds?: number;
      width?: number;
      height?: number;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.ondurationchange = null;
      video.onerror = null;
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        // ignore cleanup errors
      }
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({
        valid: false,
        error: 'Timed out while reading video duration metadata. The file may be corrupted or unsupported.',
      });
    }, timeoutMs);

    const checkDuration = () => {
      const dur = video.duration;
      if (Number.isFinite(dur) && dur > 0) {
        finish({
          valid: true,
          durationSeconds: Number(dur.toFixed(3)),
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
        });
      }
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        checkDuration();
      } else if (video.duration === Infinity) {
        // Some WebM recordings report Infinity until seeking near the end
        try {
          video.currentTime = 1e101;
          video.ontimeupdate = () => {
            video.ontimeupdate = null;
            video.currentTime = 0;
            checkDuration();
          };
        } catch {
          finish({
            valid: false,
            error: 'Video duration metadata is missing or unverifiable.',
          });
        }
      } else {
        finish({
          valid: false,
          error: 'Video duration metadata is missing, corrupted, or zero.',
        });
      }
    };

    video.ondurationchange = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        checkDuration();
      }
    };

    video.onerror = () => {
      finish({
        valid: false,
        error: 'Could not read video file metadata. The file may be corrupted or unsupported.',
      });
    };

    video.src = objectUrl;
  });
}

/**
 * Verifies real video duration independently on the backend server.
 * Client duration values are never trusted to approve uploads.
 */
export async function verifyServerVideoDuration(params: {
  objectPath?: string;
  url?: string;
  target: VideoUploadTarget;
}): Promise<{
  valid: boolean;
  verifiedDurationSeconds?: number;
  maxSeconds: number;
  code?: string;
  error?: string;
  container?: string;
  verificationToken?: string;
}> {
  const idToken = await getFirebaseAuthToken();
  const headers = await buildProtectedHeaders({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  });
  const res = await fetch(resolveApiUrl('/api/uploads/verify-duration'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      objectPath: params.objectPath,
      url: params.url,
      target: params.target,
    }),
  });
  const rawText = await res.text().catch(() => '');
  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    throw new StreamingServiceError('Invalid response from duration verification server.', 'INVALID_RESPONSE', res.status);
  }
  if (!res.ok || !data?.valid) {
    return {
      valid: false,
      maxSeconds: typeof data?.maxSeconds === 'number' ? data.maxSeconds : getMaxDurationSeconds(params.target),
      code: data?.code || 'DURATION_REJECTED',
      error: data?.error || 'Video duration validation failed on the server.',
    };
  }
  return {
    valid: true,
    verifiedDurationSeconds: data.verifiedDurationSeconds,
    maxSeconds: data.maxSeconds,
    container: data.container,
    verificationToken: data.verificationToken,
  };
}

