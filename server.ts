import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import path from 'path';
import { serverConfig } from './server/config';
import {
  adminDb,
  AuthenticatedRequest,
  extractBearerToken,
  optionalFirebaseAuth,
  requireFirebaseAuth,
  resolveVerifiedAdminEligibility,
  verifyFirebaseAppCheck,
} from './server/firebaseAdmin';
import {
  createAuthorizedResumableUpload,
  getMediaBucket,
  verifyUploadedObject,
  verifyUploadSessionToken,
} from './server/storageService';
import {
  startCloudTranscodeJob,
  syncTranscodeJobStatus,
} from './server/transcoderService';
import {
  createPlaybackToken,
  isAuthorizedForMedia,
  isOwnedMediaObjectPath,
  lookupMediaRecord,
  resolveFallbackMediaUrl,
  resolveMediaRecordForRequest,
  rewriteHlsPlaylist,
  streamGcsObjectWithRange,
  verifyPlaybackToken,
} from './server/playbackService';
import {
  applyCacheHeaders,
  computeWeakEtag,
  getMediaCachePolicy,
  isNotModifiedMatch,
  originEdgeCache,
  recordUpstreamCdnObservation,
  resolveCdnOrOriginUrl,
} from './server/cdnService';
import { createManagementRouter } from './server/managementRoutes';
import { createMusicRouter } from './server/musicRoutes';
import {
  isOriginAllowedByPolicy,
  isPermissionDeniedErr,
  isSafeAssetOrHttpsUrl,
  isValidResourceId,
  sanitizeLogError,
} from './server/securityHelpers';
import {
  createApiGeneralLimiter,
  createHealthHandler,
  createInfrastructureStatusHandler,
} from './server/telemetryHandlers';
import {
  inspectGcsVideoDuration,
  inspectRemoteVideoDuration,
  signDurationVerificationToken,
} from './server/videoDurationValidator';
import {
  getMaxDurationSeconds,
  validateVideoDuration,
  VideoUploadTarget,
} from './shared/videoDuration';

// Bounded in-memory LRU caches (15 min view dedup + per-UID rate & notification anti-spam)
const VIEW_DEDUP_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 10_000;
const recentViewCache = new Map<string, number>();
const uidRateWindows = new Map<string, { count: number; resetAt: number }>();
const recentNotificationCache = new Map<string, number>();

function evictExpiredAndOldest(map: Map<string, number>, now: number, maxEntries: number): void {
  if (map.size < maxEntries) return;
  for (const [k, exp] of map.entries()) {
    if (exp <= now) map.delete(k);
  }
  while (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function recordRecentViewIfFresh(uid: string, videoId: string): boolean {
  const now = Date.now();
  const cacheKey = `${uid}:${videoId}`;
  const existingExp = recentViewCache.get(cacheKey);
  if (existingExp && existingExp > now) {
    return false;
  }
  if (existingExp !== undefined) {
    recentViewCache.delete(cacheKey);
  }
  evictExpiredAndOldest(recentViewCache, now, MAX_CACHE_ENTRIES);
  recentViewCache.set(cacheKey, now + VIEW_DEDUP_TTL_MS);
  return true;
}

function checkPerUidRateLimit(scope: string, uid: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const key = `${scope}:${uid}`;
  const existing = uidRateWindows.get(key);
  if (!existing || existing.resetAt <= now) {
    if (uidRateWindows.size >= MAX_CACHE_ENTRIES) {
      for (const [k, v] of uidRateWindows.entries()) {
        if (v.resetAt <= now) uidRateWindows.delete(k);
      }
      while (uidRateWindows.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = uidRateWindows.keys().next().value;
        if (oldestKey === undefined) break;
        uidRateWindows.delete(oldestKey);
      }
    }
    uidRateWindows.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function recordNotificationCooldownIfFresh(key: string, ttlMs: number = 60_000): boolean {
  const now = Date.now();
  const existingExp = recentNotificationCache.get(key);
  if (existingExp && existingExp > now) {
    return false;
  }
  if (existingExp !== undefined) {
    recentNotificationCache.delete(key);
  }
  evictExpiredAndOldest(recentNotificationCache, now, MAX_CACHE_ENTRIES);
  recentNotificationCache.set(key, now + ttlMs);
  return true;
}

// Shared security, URL, CORS, and error-redaction helpers imported from ./server/securityHelpers

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  if (serverConfig.nodeEnv === 'production' && !serverConfig.hasPersistentPlaybackSecret) {
    console.error(
      '[Vio Streaming Security Error] PLAYBACK_TOKEN_SECRET is missing or invalid in production; token signing will fail closed until configured.'
    );
  }

  if (serverConfig.nodeEnv === 'production' && serverConfig.appCheckEnforcement !== 'strict') {
    console.warn(
      '[Vio Streaming Security Warning] APP_CHECK_ENFORCEMENT is not set to "strict" in production. Ensure Firebase App Check is registered and enforced before launch.'
    );
  }

  const runtimeTelemetry = {
    inFlightStreams: 0,
    totalStreamsServed: 0,
    apiLatencySampleCount: 0,
    apiLatencyTotalMs: 0,
  };

  app.use('/api', (req, res, next) => {
    const start = Date.now();
    const isStreamReq = req.path.startsWith('/stream/') || req.path.startsWith('/media/');
    let finalized = false;
    if (isStreamReq) {
      runtimeTelemetry.inFlightStreams += 1;
      runtimeTelemetry.totalStreamsServed += 1;
      recordUpstreamCdnObservation(req);
    }
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      if (isStreamReq) {
        runtimeTelemetry.inFlightStreams = Math.max(0, runtimeTelemetry.inFlightStreams - 1);
      }
      const elapsed = Math.max(0, Date.now() - start);
      if (runtimeTelemetry.apiLatencySampleCount >= 10_000) {
        runtimeTelemetry.apiLatencySampleCount = 0;
        runtimeTelemetry.apiLatencyTotalMs = 0;
      }
      runtimeTelemetry.apiLatencySampleCount += 1;
      runtimeTelemetry.apiLatencyTotalMs += elapsed;
    };
    res.on('finish', finalize);
    res.on('close', finalize);
    next();
  });

  // Helmet HTTP security headers (tuned for VIO Streaming HLS workers, Firebase popups, external video/image CDNs, and preview iframe)
  app.use(
    helmet({
      contentSecurityPolicy:
        serverConfig.nodeEnv === 'production'
          ? {
              directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", 'https://apis.google.com', 'https://www.gstatic.com'],
                styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
                imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
                mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
                connectSrc: ["'self'", 'https:', 'wss:'],
                frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
                workerSrc: ["'self'", 'blob:'],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
              },
            }
          : false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );

  // Raw binary body parser exclusively for chunked resumable upload proxy (8 MiB chunks, 16 MiB cap)
  app.use(
    '/api/uploads/chunk',
    express.raw({
      type: () => true,
      limit: '16mb',
    })
  );

  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true, limit: '4mb' }));

  // Strict Configurable CORS Policy
  app.use((req, res, next) => {
    const requestOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    let originAllowed = true;

    if (requestOrigin) {
      originAllowed = isOriginAllowedByPolicy(requestOrigin, req);
      if (originAllowed) {
        res.setHeader('Access-Control-Allow-Origin', requestOrigin);
        res.setHeader('Vary', 'Origin');
      }
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Range, Content-Type, Content-Range, Authorization, X-Requested-With, X-Upload-Session-Token, X-Firebase-AppCheck'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Content-Length, Accept-Ranges, Range, ETag, Cache-Control, X-Vio-Cache, X-Vio-Edge-Mode'
    );

    if (requestOrigin && !originAllowed && (req.path.startsWith('/api/') || req.method === 'OPTIONS')) {
      return res.status(403).json({
        error: 'Origin not allowed by CORS policy.',
        code: 'CORS_ORIGIN_DENIED',
      });
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // API Rate Limiting Tiers
  const apiGeneralLimiter = createApiGeneralLimiter();

  const uploadInitLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many upload or transcoding requests. Please wait a few minutes before trying again.',
      code: 'UPLOAD_RATE_LIMITED',
    },
  });

  const chunkProxyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 400,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many chunk upload requests. Please pause and resume in a moment.',
      code: 'CHUNK_RATE_LIMITED',
    },
  });

  const interactionLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many view or notification requests. Please slow down.',
      code: 'INTERACTION_RATE_LIMITED',
    },
  });

  app.use('/api', apiGeneralLimiter);

  // 1. Safe Unauthenticated Liveness & Readiness Endpoint
  app.get('/api/health', createHealthHandler());

  // 1a. Versioned API v1 Compatibility Endpoints (keeps legacy /api/* routes intact)
  app.get('/api/v1/health', createHealthHandler());
  app.get('/api/v1/meta', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(200).json({
      service: 'vio-streaming-api',
      apiVersion: 'v1',
      supportedApiVersions: ['v1'],
      minClientSchemaVersion: 1,
      activeMediaLadder: ['360p', '480p', '720p', '1080p'],
      capabilities: {
        implemented: [
          'adaptive-hls',
          'offline-cache',
          'direct-messaging',
          'webrtc-calling',
          'call-effects',
          'vio-sound-identity',
          'multilingual-ui',
        ],
        architectureReady: [
          'uhd-4k-8k',
          'ai-captions-translation',
          'ai-recommendations',
          'ai-moderation',
          'creator-sponsorships',
          'next-gen-codecs',
        ],
        plannedFuture: [
          'ultra-low-latency-live',
          'spatial-xr-media',
          'voice-navigation',
          'tv-wearable-shells',
        ],
      },
      realPaymentsEnabled: false,
    });
  });

  // 1b. Authenticated Infrastructure Telemetry (Full diagnostics for verified owner/admin only)
  app.get(
    '/api/infrastructure/status',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    createInfrastructureStatusHandler({ runtimeTelemetry })
  );

  // 1c. Authenticated WebRTC ICE/TURN Configuration (never exposes TURN secrets in frontend code)
  app.get(
    '/api/rtc/ice-servers',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Authenticated Firebase user required.' });
      }
      res.setHeader('Cache-Control', 'no-store');

      const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' },
      ];

      const rawTurnUrls = (process.env.TURN_URLS || '')
        .split(',')
        .map((u) => u.trim())
        .filter((u) => u.startsWith('turn:') || u.startsWith('turns:'));

      const parsedTtl = Number.parseInt(process.env.TURN_TTL_SECONDS || '3600', 10);
      const ttlSeconds = Number.isFinite(parsedTtl) && parsedTtl >= 60 && parsedTtl <= 86400 ? parsedTtl : 3600;
      const sharedSecret = (process.env.TURN_SHARED_SECRET || '').trim();
      const staticUser = (process.env.TURN_USERNAME || '').trim();
      const staticCred = (process.env.TURN_CREDENTIAL || '').trim();

      let turnConfigured = false;
      if (rawTurnUrls.length > 0) {
        if (sharedSecret) {
          // coturn REST API time-limited HMAC-SHA1 ephemeral credentials
          const expiresUnix = Math.floor(Date.now() / 1000) + ttlSeconds;
          const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
          const username = `${expiresUnix}:${safeUid}`;
          const credential = crypto.createHmac('sha1', sharedSecret).update(username).digest('base64');
          iceServers.push({ urls: rawTurnUrls, username, credential });
          turnConfigured = true;
        } else if (staticUser && staticCred) {
          iceServers.push({ urls: rawTurnUrls, username: staticUser, credential: staticCred });
          turnConfigured = true;
        }
      }

      return res.json({
        iceServers,
        turnConfigured,
        ttlSeconds,
      });
    }
  );

  // 2. Authorized Upload Session Creation (Google Cloud Storage Resumable Upload)
  app.post(
    '/api/uploads/session',
    uploadInitLimiter,
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) {
      return res.status(401).json({ error: 'Authenticated Firebase user required.' });
    }

    const {
      videoId,
      folder = 'videos',
      fileName,
      contentType,
      fileSizeBytes,
      visibility = 'public',
      uploadTarget = 'video',
      durationHintSeconds,
    } = req.body || {};

    if (!fileName || typeof fileName !== 'string' || fileName.trim().length === 0 || fileName.length > 255) {
      return res.status(400).json({ error: 'fileName must be a non-empty string (max 255 chars).' });
    }
    if (!contentType || typeof contentType !== 'string' || contentType.trim().length === 0 || contentType.length > 128) {
      return res.status(400).json({ error: 'contentType must be a valid MIME type string.' });
    }
    if (typeof fileSizeBytes !== 'number' || !Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
      return res.status(400).json({ error: 'fileSizeBytes must be a positive number.' });
    }
    if (!['videos', 'thumbnails', 'profileImages'].includes(folder)) {
      return res.status(400).json({ error: 'Invalid upload folder.' });
    }
    if (!['public', 'unlisted', 'private'].includes(visibility)) {
      return res.status(400).json({ error: 'Invalid visibility option.' });
    }
    if (uploadTarget !== 'video' && uploadTarget !== 'reel') {
      return res.status(400).json({ error: 'uploadTarget must be "video" or "reel".', code: 'INVALID_UPLOAD_TARGET' });
    }
    // Reject obviously over-limit or invalid hints early; NEVER trust this value to approve uploads.
    if (folder === 'videos' && durationHintSeconds !== undefined) {
      const hintCheck = validateVideoDuration(durationHintSeconds, uploadTarget as VideoUploadTarget);
      if (!hintCheck.valid) {
        return res.status(400).json({
          error: hintCheck.error,
          code: hintCheck.code,
          maxSeconds: hintCheck.maxSeconds,
          target: hintCheck.target,
        });
      }
    }

    const safeVideoId =
      typeof videoId === 'string' && videoId.trim()
        ? videoId.trim().replace(/[^a-zA-Z0-9_-]/g, '')
        : `vid_${Date.now()}`;

    try {
      const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      const session = await createAuthorizedResumableUpload({
        uid,
        videoId: safeVideoId,
        folder,
        fileName,
        contentType,
        fileSizeBytes,
        visibility,
        origin: originHeader,
      });

      return res.status(201).json({
        success: true,
        videoId: safeVideoId,
        ...session,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 503;
      const gcpCode = typeof err?.code === 'number' ? err.code : undefined;
      const errCode =
        typeof err?.code === 'string'
          ? err.code
          : gcpCode === 404
          ? 'GCS_BUCKET_NOT_FOUND'
          : gcpCode === 403
          ? 'GCS_PERMISSION_DENIED'
          : 'GCS_UPLOAD_SESSION_ERROR';
      const safeMessage =
        errCode === 'GCS_BUCKET_NOT_FOUND' ||
        errCode === 'GCS_PERMISSION_DENIED' ||
        errCode === 'PLAYBACK_SECRET_UNCONFIGURED' ||
        (statusCode >= 400 && statusCode < 500)
          ? err?.message || 'Failed to initialize Google Cloud Storage resumable upload.'
          : 'Failed to initialize Google Cloud Storage resumable upload.';
      console.error('[Vio Upload] Failed to create GCS resumable upload session:', sanitizeLogError(err));
      return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 503).json({
        error: safeMessage,
        code: errCode,
        bucketName: serverConfig.gcsBucketName,
      });
    }
  });

  // 2b. Authenticated Resumable Chunk Proxy (for 8 MiB chunks when browser CORS blocks direct GCS PUT)
  app.put(
    '/api/uploads/chunk',
    chunkProxyLimiter,
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.user?.uid;
    const sessionToken = req.headers['x-upload-session-token'];
    if (!sessionToken || typeof sessionToken !== 'string') {
      return res.status(400).json({ error: 'Missing X-Upload-Session-Token header.' });
    }

    const session = verifyUploadSessionToken(sessionToken);
    if (!session || session.uid !== uid) {
      return res.status(403).json({ error: 'Invalid or expired upload session token.' });
    }

    const rawContentRange = req.headers['content-range'];
    if (typeof rawContentRange !== 'string' || !rawContentRange.trim()) {
      return res.status(400).json({
        error: 'Missing Content-Range header.',
        code: 'INVALID_CONTENT_RANGE',
      });
    }

    const contentRange = rawContentRange.trim();
    const probeMatch = /^bytes \*\/(\d+|\*)$/i.exec(contentRange);
    const isStatusProbe = Boolean(probeMatch);
    const chunkRangeMatch = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(contentRange);

    if (!isStatusProbe && !chunkRangeMatch) {
      return res.status(400).json({
        error: 'Malformed Content-Range header.',
        code: 'INVALID_CONTENT_RANGE',
      });
    }

    const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    if (chunkRangeMatch) {
      const start = Number(chunkRangeMatch[1]);
      const end = Number(chunkRangeMatch[2]);
      const total = chunkRangeMatch[3] === '*' ? null : Number(chunkRangeMatch[3]);
      const expectedLen = end - start + 1;

      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end < start ||
        (total !== null && end >= total) ||
        bodyBuffer.length === 0 ||
        bodyBuffer.length !== expectedLen
      ) {
        return res.status(400).json({
          error: 'Chunk payload size does not match Content-Range byte window.',
          code: 'CHUNK_RANGE_MISMATCH',
        });
      }

      if (end >= session.fileSizeBytes || (total !== null && total !== session.fileSizeBytes)) {
        return res.status(413).json({
          error: 'Upload chunk exceeds authorized upload session size.',
          code: 'CHUNK_EXCEEDS_SESSION_SIZE',
        });
      }
    } else if (isStatusProbe) {
      if (bodyBuffer.length > 0) {
        return res.status(400).json({
          error: 'Status probe requests must have an empty body.',
          code: 'INVALID_STATUS_PROBE',
        });
      }
      if (probeMatch && probeMatch[1] !== '*' && Number(probeMatch[1]) !== session.fileSizeBytes) {
        return res.status(400).json({
          error: 'Probe total size does not match authorized upload session size.',
          code: 'CHUNK_EXCEEDS_SESSION_SIZE',
        });
      }
    }

    const contentType = session.contentType;

    try {
      const headers: Record<string, string> = {
        'Content-Type': contentType,
        'Content-Range': contentRange,
      };

      const upstream = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers,
        body: bodyBuffer.length > 0 ? new Uint8Array(bodyBuffer) : undefined,
      });

      const upstreamRange = upstream.headers.get('range');
      if (upstreamRange) {
        res.setHeader('Range', upstreamRange);
      }

      const textBody = await upstream.text();
      if (upstream.status === 308) {
        return res.status(308).json({
          status: 'incomplete',
          range: upstreamRange || null,
        });
      }

      if (upstream.status === 404 || upstream.status === 410) {
        return res.status(410).json({
          error: 'Resumable upload session expired or no longer exists in Cloud Storage.',
          code: 'UPLOAD_SESSION_EXPIRED',
        });
      }

      if (!upstream.ok) {
        return res.status(upstream.status).json({
          error: textBody || `GCS chunk upload failed with status ${upstream.status}`,
          code: 'GCS_CHUNK_UPLOAD_FAILED',
        });
      }

      return res.status(upstream.status).json({
        success: true,
        objectPath: session.objectPath,
      });
    } catch (err: any) {
      console.error('[Vio Upload] Chunk forward error:', sanitizeLogError(err));
      return res.status(502).json({
        error: 'Failed to forward upload chunk to Google Cloud Storage.',
        code: 'GCS_PROXY_ERROR',
      });
    }
  });

  // 2c. Verify uploaded GCS object existence & size
  app.get(
    '/api/uploads/verify',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.user?.uid;
    const rawPath = typeof req.query.objectPath === 'string' ? req.query.objectPath.trim() : '';
    if (!rawPath) {
      return res.status(400).json({ error: 'objectPath query parameter is required.', code: 'MISSING_OBJECT_PATH' });
    }
    const objectPath = path.posix.normalize(rawPath).replace(/^\/+/, '');
    const isOwnedPath =
      Boolean(uid) &&
      !objectPath.includes('..') &&
      (objectPath.startsWith(`videos/${uid}/`) ||
        objectPath.startsWith(`thumbnails/${uid}/`) ||
        objectPath.startsWith(`profileImages/${uid}/`));

    if (!objectPath || !isOwnedPath) {
      return res.status(403).json({ error: 'Forbidden object path.' });
    }
    try {
      const info = await verifyUploadedObject(objectPath);
      if (!info.exists) {
        return res.status(404).json({ exists: false, error: 'Object not found in Cloud Storage.' });
      }
      return res.json(info);
    } catch (err: any) {
      return res.status(503).json({ error: sanitizeLogError(err) || 'Could not verify storage object.' });
    }
  });

  // 2d. Server-side video container duration verification (never trusts client duration)
  app.post(
    '/api/uploads/verify-duration',
    uploadInitLimiter,
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { objectPath: rawObjectPath, url: rawUrl, target = 'video', clientDuration } = req.body || {};
    if (target !== 'video' && target !== 'reel') {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_UPLOAD_TARGET',
        error: 'target must be "video" or "reel".',
      });
    }

    const uploadTarget: VideoUploadTarget = target;
    const maxSeconds = getMaxDurationSeconds(uploadTarget);

    try {
      let check;
      let sourceRef = '';

      if (typeof rawObjectPath === 'string' && rawObjectPath.trim()) {
        const normalized = path.posix.normalize(rawObjectPath.trim()).replace(/^\/+/, '');
        if (normalized.includes('..') || !normalized.startsWith(`videos/${uid}/`)) {
          return res.status(403).json({
            valid: false,
            code: 'FORBIDDEN_OBJECT_PATH',
            error: 'You can only verify videos uploaded by your account.',
          });
        }
        sourceRef = normalized;
        check = await inspectGcsVideoDuration(normalized, uploadTarget);
      } else if (typeof rawUrl === 'string' && rawUrl.trim()) {
        sourceRef = rawUrl.trim();
        check = await inspectRemoteVideoDuration(sourceRef, uploadTarget);
      } else {
        return res.status(400).json({
          valid: false,
          code: 'INVALID_METADATA',
          error: 'Either objectPath or url is required to verify video duration.',
          maxSeconds,
          target: uploadTarget,
        });
      }

      if (!check.valid || typeof check.durationSeconds !== 'number') {
        return res.status(422).json({
          valid: false,
          code: check.code || 'INVALID_METADATA',
          error: check.error || 'Video duration could not be verified or exceeds allowed limit.',
          maxSeconds,
          actualDurationSeconds: check.durationSeconds ?? null,
          target: uploadTarget,
        });
      }

      const clientMismatch =
        typeof clientDuration === 'number' &&
        Number.isFinite(clientDuration) &&
        Math.abs(clientDuration - check.durationSeconds) > 2;

      const verificationToken =
        check.container === 'mp4' || check.container === 'webm'
          ? signDurationVerificationToken({
              uid,
              target: uploadTarget,
              sourceRef,
              durationSeconds: check.durationSeconds,
              container: check.container,
              exp: Date.now() + 30 * 60 * 1000,
            })
          : null;

      return res.json({
        valid: true,
        verifiedDurationSeconds: check.durationSeconds,
        maxSeconds,
        target: uploadTarget,
        container: check.container || 'unknown',
        clientDurationMismatch: clientMismatch,
        ...(verificationToken ? { verificationToken } : {}),
      });
    } catch (err: any) {
      console.error('[Vio Duration] Verification failed:', sanitizeLogError(err));
      return res.status(503).json({
        valid: false,
        code: 'DURATION_VERIFY_ERROR',
        error: 'Unable to verify video duration metadata right now.',
        maxSeconds,
        target: uploadTarget,
      });
    }
  });

  // 3. Real Background Video Processing (Google Cloud Transcoder API -> 360p/480p/720p/1080p HLS)
  app.post(
    '/api/videos/:videoId/process',
    uploadInitLimiter,
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { videoId } = req.params;
    if (!isValidResourceId(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
    }
    const {
      sourceObjectPath,
      collectionName = 'videos',
      sourceWidth,
      sourceHeight,
      trimStart,
      trimEnd,
      isMutedAudio,
    } = req.body || {};

    if (!sourceObjectPath || typeof sourceObjectPath !== 'string') {
      return res.status(400).json({ error: 'sourceObjectPath is required.', code: 'INVALID_INPUT' });
    }
    if (collectionName !== 'videos' && collectionName !== 'reels') {
      return res.status(400).json({ error: 'collectionName must be "videos" or "reels".', code: 'INVALID_INPUT' });
    }

    const normalizedSourcePath = path.posix.normalize(sourceObjectPath.trim()).replace(/^\/+/, '');
    if (normalizedSourcePath.includes('..') || !normalizedSourcePath.startsWith(`videos/${uid}/`)) {
      return res.status(403).json({ error: 'Forbidden sourceObjectPath.', code: 'FORBIDDEN_OBJECT_PATH' });
    }

    const uploadTarget: VideoUploadTarget = collectionName === 'reels' ? 'reel' : 'video';
    try {
      const durationCheck = await inspectGcsVideoDuration(normalizedSourcePath, uploadTarget);
      if (!durationCheck.valid) {
        return res.status(422).json({
          error: durationCheck.error || 'Video exceeds maximum allowed duration or metadata is invalid.',
          code: durationCheck.code || 'DURATION_EXCEEDED',
          maxSeconds: durationCheck.maxSeconds,
          actualDurationSeconds: durationCheck.durationSeconds ?? null,
        });
      }
    } catch (durationErr: any) {
      console.error('[Vio Duration] Process pre-check failed:', sanitizeLogError(durationErr));
      return res.status(422).json({
        error: 'Unable to verify video duration before processing. Upload rejected.',
        code: 'INVALID_METADATA',
      });
    }

    try {
      const result = await startCloudTranscodeJob({
        videoId,
        collectionName,
        ownerId: uid,
        callerIdToken: extractBearerToken(req),
        sourceObjectPath: normalizedSourcePath,
        sourceWidth: typeof sourceWidth === 'number' ? sourceWidth : undefined,
        sourceHeight: typeof sourceHeight === 'number' ? sourceHeight : undefined,
        trimStart: typeof trimStart === 'number' ? trimStart : undefined,
        trimEnd: typeof trimEnd === 'number' ? trimEnd : undefined,
        isMutedAudio: Boolean(isMutedAudio),
      });

      return res.status(202).json({
        success: true,
        videoId,
        transcodingStatus: 'processing',
        ...result,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 503;
      const errCode = typeof err?.code === 'string' ? err.code : 'TRANSCODER_START_FAILED';
      console.error('[Vio Transcoder] Failed to create Cloud Transcoder job:', sanitizeLogError(err));
      return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 503).json({
        error:
          statusCode >= 400 && statusCode < 500
            ? sanitizeLogError(err) || 'Invalid transcoding request.'
            : 'Failed to start Google Cloud Transcoder job.',
        code: errCode,
      });
    }
  });

  // 4. Live Video Transcoding Status Query (read-only for viewers; owner/admin may sync Cloud Transcoder state)
  app.get(
    '/api/videos/:videoId/status',
    verifyFirebaseAppCheck,
    optionalFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const { videoId } = req.params;
    if (!isValidResourceId(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
    }
    try {
      const record = await lookupMediaRecord(videoId, extractBearerToken(req));
      if (!record) {
        return res.status(404).json({ error: 'Video record not found.', code: 'NOT_FOUND' });
      }
      const isVerifiedAdmin = req.user
        ? (await resolveVerifiedAdminEligibility(req.user, extractBearerToken(req))).isAdmin
        : false;
      if (!isAuthorizedForMedia(req, record, isVerifiedAdmin)) {
        return res.status(403).json({ error: 'Forbidden: You do not have access to this private video.' });
      }

      const isOwnerOrAdmin = Boolean(req.user && (req.user.uid === record.ownerId || isVerifiedAdmin));
      if (!isOwnerOrAdmin) {
        const transcodingStatus = record.transcodingStatus || 'ready';
        return res.json({
          success: true,
          videoId,
          state:
            transcodingStatus === 'ready'
              ? 'SUCCEEDED'
              : transcodingStatus === 'failed'
              ? 'FAILED'
              : 'PROCESSING',
          transcodingStatus,
          ...(record.hlsManifestUrl ? { hlsManifestUrl: record.hlsManifestUrl } : {}),
        });
      }

      const status = await syncTranscodeJobStatus(videoId, record.collectionName, undefined, {
        allowMutate: true,
      });
      return res.json({ success: true, ...status });
    } catch (err: any) {
      console.error('[Vio Transcoder] Status query error:', sanitizeLogError(err));
      const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 503;
      return res.status(statusCode).json({
        error: 'Could not query Cloud Transcoder job status.',
      });
    }
  });

  // 5. Authorized Video Playback Bootstrap (returns signed HLS manifest + fallback URL)
  app.get(
    '/api/videos/:videoId/playback',
    verifyFirebaseAppCheck,
    optionalFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
    const { videoId } = req.params;
    if (!isValidResourceId(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
    }
    try {
      const record = await lookupMediaRecord(videoId, extractBearerToken(req));
      if (!record) {
        return res.status(404).json({ error: 'Video record not found in Firestore.', code: 'NOT_FOUND' });
      }

      const isPrivateNonOwnerWithUser =
        record.visibility === 'private' && Boolean(req.user && req.user.uid !== record.ownerId);
      const isAdminsMember = isPrivateNonOwnerWithUser
        ? (await resolveVerifiedAdminEligibility(req.user, extractBearerToken(req))).isAdmin
        : false;
      if (!isAuthorizedForMedia(req, record, isAdminsMember)) {
        return res.status(401).json({
          error: 'Authentication required to play this private video.',
          code: 'PRIVATE_MEDIA_UNAUTHORIZED',
        });
      }

      const viewerUid = req.user?.uid || (record.visibility === 'private' ? record.ownerId : 'anonymous');
      const playbackToken = createPlaybackToken(videoId, viewerUid, 3600, record);
      const cdnBaseForRecord = record.visibility === 'private' ? '' : serverConfig.cdnBaseUrl;
      const originFallbackUrl = await resolveFallbackMediaUrl(record, playbackToken, '');
      const fallbackUrl = await resolveFallbackMediaUrl(record, playbackToken, cdnBaseForRecord);

      const safeHlsPrefix = record.hlsOutputPrefix
        ? isOwnedMediaObjectPath(record.hlsOutputPrefix, record.ownerId, ['processed'])
        : null;
      const hasRealHls =
        Boolean(safeHlsPrefix) ||
        Boolean(!record.hlsOutputPrefix && record.hlsManifestUrl && record.hlsManifestUrl.startsWith('/api/stream/hls/'));

      const originHlsUrl =
        hasRealHls && record.transcodingStatus === 'ready'
          ? `/api/stream/hls/${encodeURIComponent(videoId)}/master.m3u8?pt=${encodeURIComponent(playbackToken)}`
          : null;
      const hlsUrl = originHlsUrl
        ? resolveCdnOrOriginUrl(originHlsUrl, record.visibility, cdnBaseForRecord)
        : null;

      return res.json({
        videoId,
        visibility: record.visibility,
        transcodingStatus: record.transcodingStatus || 'ready',
        hlsUrl,
        fallbackUrl,
        originHlsUrl,
        originFallbackUrl,
        deliveryMode:
          record.visibility === 'private'
            ? 'private-origin'
            : cdnBaseForRecord
            ? 'cdn'
            : 'origin-cache',
        cdnBaseUrl: cdnBaseForRecord || null,
        expiresInSeconds: 3600,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
      const errCode = typeof err?.code === 'string' ? err.code : 'PLAYBACK_AUTH_ERROR';
      console.error('[Vio Playback] Error resolving playback session:', sanitizeLogError(err));
      const safeError =
        errCode === 'PLAYBACK_SECRET_UNCONFIGURED'
          ? 'Playback authorization is unavailable because PLAYBACK_TOKEN_SECRET is not configured on the server.'
          : 'Failed to authorize playback.';
      return res.status(statusCode).json({ error: safeError, code: errCode });
    }
  });

  // 6. Adaptive HLS Manifest & Segment Streaming from Google Cloud Storage
  app.get('/api/stream/hls/:videoId/*', optionalFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { videoId } = req.params;
    if (!isValidResourceId(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
    }
    const rawWildcard = (req.params as Record<string, string>)[0] || 'master.m3u8';
    const cleanRelPath = path.posix.normalize(rawWildcard).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^\/+/, '');

    if (!cleanRelPath || cleanRelPath.includes('..')) {
      return res.status(400).json({ error: 'Invalid HLS asset path.' });
    }

    try {
      const record = await resolveMediaRecordForRequest(req, videoId);
      if (!record) {
        return res.status(404).json({ error: 'Video not found.' });
      }
      const isPrivateNonOwnerWithUser =
        record.visibility === 'private' && Boolean(req.user && req.user.uid !== record.ownerId);
      const isAdminsMember = isPrivateNonOwnerWithUser
        ? (await resolveVerifiedAdminEligibility(req.user, extractBearerToken(req))).isAdmin
        : false;
      if (!isAuthorizedForMedia(req, record, isAdminsMember)) {
        return res.status(403).json({ error: 'Forbidden: Private HLS stream.' });
      }

      const rawHlsPrefix = record.hlsOutputPrefix || `processed/${record.ownerId}/${videoId}/hls/`;
      const ownedHlsPrefix = isOwnedMediaObjectPath(rawHlsPrefix, record.ownerId, ['processed']);
      if (!ownedHlsPrefix) {
        return res.status(403).json({ error: 'Forbidden: Invalid HLS storage prefix.' });
      }
      const hlsPrefix = ownedHlsPrefix.replace(/\/?$/, '/');
      const gcsObjectPath = `${hlsPrefix}${cleanRelPath}`;

      const isPrivateStream = record.visibility === 'private';

      if (cleanRelPath.endsWith('.m3u8')) {
        const viewerUid = req.user?.uid || (isPrivateStream ? record.ownerId : 'anonymous');
        const rawPt = typeof req.query.pt === 'string' ? req.query.pt.trim() : '';
        const validPt = rawPt && verifyPlaybackToken(rawPt, videoId) ? rawPt : '';
        const pt = validPt || createPlaybackToken(videoId, viewerUid, 3600, record);
        const cdnBaseForManifest = isPrivateStream ? '' : serverConfig.cdnBaseUrl;
        const manifestPolicy = getMediaCachePolicy('hls-manifest', isPrivateStream);
        const manifestCacheKey = `m3u8:${gcsObjectPath}:${pt}:${cdnBaseForManifest}`;

        if (manifestPolicy.allowEdgeCache) {
          const cachedManifest = originEdgeCache.get(manifestCacheKey);
          if (cachedManifest) {
            originEdgeCache.hits += 1;
            originEdgeCache.bytesServedFromCache += cachedManifest.byteLength;
            applyCacheHeaders(res, manifestPolicy, 'HIT', cachedManifest.etag);
            res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
            if (isNotModifiedMatch(req, cachedManifest.etag)) {
              return res.status(304).end();
            }
            return res.send(cachedManifest.body);
          }
        } else {
          originEdgeCache.bypasses += 1;
        }

        const bucket = getMediaBucket();
        const file = bucket.file(gcsObjectPath);
        const [exists] = await file.exists();
        if (!exists) {
          return res.status(404).json({ error: 'HLS manifest not ready yet.' });
        }

        const [contents] = await file.download();
        const subDir = path.posix.dirname(cleanRelPath);
        const currentSubDir = subDir === '.' ? '' : subDir;
        const rewritten = rewriteHlsPlaylist(
          contents.toString('utf-8'),
          videoId,
          currentSubDir,
          pt,
          cdnBaseForManifest
        );
        const rewrittenBuf = Buffer.from(rewritten, 'utf-8');
        const etag = computeWeakEtag(rewrittenBuf);

        if (manifestPolicy.allowEdgeCache) {
          originEdgeCache.misses += 1;
          originEdgeCache.set(manifestCacheKey, {
            body: rewrittenBuf,
            contentType: 'application/vnd.apple.mpegurl',
            etag,
            cacheControl: manifestPolicy.cacheControl,
            cdnCacheControl: manifestPolicy.cdnCacheControl,
            ttlMs: manifestPolicy.ttlMs,
          });
        }

        applyCacheHeaders(res, manifestPolicy, manifestPolicy.allowEdgeCache ? 'MISS' : 'BYPASS', etag);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        if (manifestPolicy.allowEdgeCache && isNotModifiedMatch(req, etag)) {
          return res.status(304).end();
        }
        return res.send(rewrittenBuf);
      }

      const mimeType = cleanRelPath.endsWith('.ts')
        ? 'video/mp2t'
        : cleanRelPath.endsWith('.m4s') || cleanRelPath.endsWith('.mp4')
        ? 'video/iso.segment'
        : cleanRelPath.endsWith('.vtt')
        ? 'text/vtt'
        : undefined;

      await streamGcsObjectWithRange(
        req,
        res,
        gcsObjectPath,
        mimeType,
        isPrivateStream,
        'hls-segment'
      );
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
      console.error('[Vio HLS] Streaming error:', sanitizeLogError(err));
      if (!res.headersSent) {
        res.status(statusCode).json({ error: 'Failed to stream HLS asset.' });
      }
    }
  });

  // 7. Secure GCS Original Video Range Streaming (enforces private/unlisted/public authorization)
  app.get('/api/media/object/:videoId', optionalFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { videoId } = req.params;
    if (!isValidResourceId(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
    }
    try {
      const record = await resolveMediaRecordForRequest(req, videoId);
      if (!record || !record.sourceObjectPath) {
        return res.status(404).json({ error: 'Media source object not found.' });
      }
      const isPrivateNonOwnerWithUser =
        record.visibility === 'private' && Boolean(req.user && req.user.uid !== record.ownerId);
      const isAdminsMember = isPrivateNonOwnerWithUser
        ? (await resolveVerifiedAdminEligibility(req.user, extractBearerToken(req))).isAdmin
        : false;
      if (!isAuthorizedForMedia(req, record, isAdminsMember)) {
        return res.status(403).json({ error: 'Forbidden: Private video access denied.' });
      }
      const ownedSourcePath = isOwnedMediaObjectPath(record.sourceObjectPath, record.ownerId, ['videos', 'reels']);
      if (!ownedSourcePath) {
        return res.status(403).json({ error: 'Forbidden: Invalid media storage path.' });
      }
      await streamGcsObjectWithRange(
        req,
        res,
        ownedSourcePath,
        undefined,
        record.visibility === 'private',
        'media-object'
      );
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
      console.error('[Vio Media] Range stream error:', sanitizeLogError(err));
      if (!res.headersSent) {
        res.status(statusCode).json({ error: 'Failed to stream media object.' });
      }
    }
  });

  // 8. Public Image Asset Streaming (thumbnails & profileImages stored in GCS, edge-cached)
  app.get('/api/media/asset', async (req: Request, res: Response) => {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    const cleanPath = path.posix.normalize(rawPath).replace(/^\/+/, '');
    if (
      !cleanPath ||
      cleanPath.includes('..') ||
      (!cleanPath.startsWith('thumbnails/') && !cleanPath.startsWith('profileImages/'))
    ) {
      return res.status(400).json({ error: 'Invalid public image asset path.' });
    }
    try {
      await streamGcsObjectWithRange(req, res, cleanPath, undefined, false, 'public-asset');
    } catch (err: any) {
      console.error('[Vio Media Asset] Load error:', sanitizeLogError(err));
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to load asset.' });
      }
    }
  });

  // 9. Secure Server-Side View Counting (authenticated + creator self-view blocked + atomic Firestore dedup)
  app.post(
    '/api/videos/:videoId/view',
    interactionLimiter,
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
      }

      if (!checkPerUidRateLimit('view', uid, 20, 60_000)) {
        return res.status(429).json({
          error: 'Too many view requests from this account. Please slow down.',
          code: 'VIEW_RATE_LIMITED',
        });
      }

      const { videoId } = req.params;
      if (!isValidResourceId(videoId)) {
        return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
      }

      const rawToken = extractBearerToken(req);
      try {
        const record = await lookupMediaRecord(videoId, rawToken);
        if (!record) {
          return res.status(404).json({ error: 'Media record not found.', code: 'NOT_FOUND' });
        }
        if (!isAuthorizedForMedia(req, record)) {
          return res.status(403).json({
            error: 'Forbidden: Cannot record view for private media.',
            code: 'PRIVATE_MEDIA_UNAUTHORIZED',
          });
        }
        if (record.visibility === 'private') {
          return res.status(403).json({
            error: 'Views are not incremented on private media.',
            code: 'PRIVATE_VIEW_EXCLUDED',
          });
        }
        if (record.ownerId && record.ownerId === uid) {
          return res.status(403).json({
            error: 'Creators cannot increment views on their own media.',
            code: 'SELF_VIEW_FORBIDDEN',
          });
        }

        const isFreshInMemory = recordRecentViewIfFresh(uid, videoId);
        if (!isFreshInMemory) {
          return res.status(200).json({
            success: true,
            videoId,
            counted: false,
            deduplicated: true,
          });
        }

        try {
          const txResult = await adminDb.runTransaction(async (tx) => {
            const mediaRef = adminDb.collection(record.collectionName).doc(videoId);
            const viewLogRef = adminDb.collection('viewLogs').doc(`${uid}_${videoId}`);

            const [mediaSnap, viewLogSnap] = await Promise.all([tx.get(mediaRef), tx.get(viewLogRef)]);
            if (!mediaSnap.exists) {
              return { status: 'not_found' as const };
            }

            const mediaData = mediaSnap.data() || {};
            const liveOwnerId = mediaData.ownerId || mediaData.userId || '';
            const liveVisibility = mediaData.visibility || 'public';
            if (liveVisibility === 'private') {
              return { status: 'private_excluded' as const };
            }
            if (liveOwnerId && liveOwnerId === uid) {
              return { status: 'self_forbidden' as const };
            }

            const now = Date.now();
            const lastViewedAt = Number(viewLogSnap.data()?.lastViewedAt || 0);
            if (viewLogSnap.exists && lastViewedAt > 0 && now - lastViewedAt < VIEW_DEDUP_TTL_MS) {
              return { status: 'deduplicated' as const };
            }

            tx.set(viewLogRef, {
              uid,
              videoId,
              collectionName: record.collectionName,
              lastViewedAt: now,
            });
            tx.update(mediaRef, {
              views: FieldValue.increment(1),
            });
            return { status: 'counted' as const };
          });

          if (txResult.status === 'not_found') {
            return res.status(404).json({ error: 'Media record not found.', code: 'NOT_FOUND' });
          }
          if (txResult.status === 'private_excluded') {
            return res.status(403).json({
              error: 'Views are not incremented on private media.',
              code: 'PRIVATE_VIEW_EXCLUDED',
            });
          }
          if (txResult.status === 'self_forbidden') {
            return res.status(403).json({
              error: 'Creators cannot increment views on their own media.',
              code: 'SELF_VIEW_FORBIDDEN',
            });
          }
          if (txResult.status === 'deduplicated') {
            return res.status(200).json({
              success: true,
              videoId,
              counted: false,
              deduplicated: true,
              mode: 'admin-sdk',
            });
          }

          return res.status(200).json({
            success: true,
            videoId,
            counted: true,
            deduplicated: false,
            mode: 'admin-sdk',
          });
        } catch (dbErr: any) {
          if (!isPermissionDeniedErr(dbErr)) {
            throw dbErr;
          }

          return res.status(200).json({
            success: false,
            videoId,
            counted: false,
            deduplicated: false,
            code: 'FIRESTORE_ADMIN_PERMISSION_DENIED',
            diagnostic: `Firestore Admin SDK lacks write access on "${serverConfig.firebaseProjectId}".`,
          });
        }
      } catch (err: any) {
        console.error('[Vio View Count] Error:', sanitizeLogError(err));
        const statusCode = typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        return res.status(statusCode).json({
          error: 'Failed to record media view.',
          code: err?.code || 'VIEW_COUNT_ERROR',
        });
      }
    }
  );

  // 10. Secure Server-Side Notification Creation (strict ID/URL validation + relationship verification)
  app.post(
    '/api/notifications',
    interactionLimiter,
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const senderUid = req.user?.uid;
      if (!senderUid) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
      }

      if (!checkPerUidRateLimit('notification', senderUid, 15, 60_000)) {
        return res.status(429).json({
          error: 'Too many notification requests from this account. Please slow down.',
          code: 'NOTIFICATION_RATE_LIMITED',
        });
      }

      const {
        userId,
        type,
        title,
        message,
        avatar = '',
        thumbnailUrl = '',
        videoId = '',
        channelId = '',
      } = req.body || {};

      const recipientUid = typeof userId === 'string' ? userId.trim() : '';
      if (!isValidResourceId(recipientUid)) {
        return res.status(400).json({ error: 'Invalid recipient userId.', code: 'INVALID_RECIPIENT' });
      }

      const allowedTypes = new Set(['upload', 'reply', 'milestone', 'subscription']);
      if (typeof type !== 'string' || !allowedTypes.has(type)) {
        return res.status(400).json({ error: 'Invalid notification type.', code: 'INVALID_TYPE' });
      }

      const trimmedVideoId = typeof videoId === 'string' ? videoId.trim() : '';
      const trimmedChannelId = typeof channelId === 'string' ? channelId.trim() : '';
      if (trimmedVideoId && !isValidResourceId(trimmedVideoId)) {
        return res.status(400).json({ error: 'Invalid videoId.', code: 'INVALID_VIDEO_ID' });
      }
      if (trimmedChannelId && !isValidResourceId(trimmedChannelId)) {
        return res.status(400).json({ error: 'Invalid channelId.', code: 'INVALID_CHANNEL_ID' });
      }

      if (!isSafeAssetOrHttpsUrl(avatar) || !isSafeAssetOrHttpsUrl(thumbnailUrl)) {
        return res.status(400).json({
          error: 'Notification image URLs must be relative /api/ paths or HTTPS URLs (max 500 chars).',
          code: 'INVALID_MEDIA_URL',
        });
      }

      if (type === 'milestone' && recipientUid !== senderUid) {
        return res.status(403).json({
          error: 'Forbidden: Milestone notifications can only target the authenticated creator.',
          code: 'NOTIFICATION_FORBIDDEN',
        });
      }
      if (type === 'subscription') {
        if (recipientUid === senderUid) {
          return res.status(403).json({
            error: 'Forbidden: Cannot send subscription notification to yourself.',
            code: 'NOTIFICATION_FORBIDDEN',
          });
        }
        if (!trimmedChannelId) {
          return res.status(400).json({
            error: 'channelId is required for subscription notifications.',
            code: 'INVALID_CHANNEL_ID',
          });
        }
      }
      if ((type === 'upload' || type === 'reply') && !trimmedVideoId) {
        return res.status(400).json({
          error: `videoId is required for ${type} notifications.`,
          code: 'INVALID_VIDEO_ID',
        });
      }

      if (typeof title !== 'string' || title.trim().length === 0 || title.trim().length > 140) {
        return res.status(400).json({ error: 'Notification title must be 1–140 characters.', code: 'INVALID_TITLE' });
      }
      if (typeof message !== 'string' || message.trim().length === 0 || message.trim().length > 500) {
        return res.status(400).json({ error: 'Notification message must be 1–500 characters.', code: 'INVALID_MESSAGE' });
      }

      const dedupKey = `${senderUid}:${recipientUid}:${type}:${trimmedVideoId}:${trimmedChannelId}`;
      if (!recordNotificationCooldownIfFresh(dedupKey, 60_000)) {
        return res.status(429).json({
          error: 'Duplicate notification suppressed. Please wait before sending again.',
          code: 'NOTIFICATION_DUPLICATE',
        });
      }

      const notifId = `notif-${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const now = Date.now();
      const docData = {
        id: notifId,
        userId: recipientUid,
        senderId: senderUid,
        fromUserId: senderUid,
        type,
        title: title.trim(),
        message: message.trim(),
        avatar: typeof avatar === 'string' ? avatar.trim() : '',
        thumbnailUrl: typeof thumbnailUrl === 'string' ? thumbnailUrl.trim() : '',
        videoId: trimmedVideoId,
        channelId: trimmedChannelId,
        read: false,
        timestamp: 'Just now',
        createdAt: now,
      };

      try {
        // Verify authorization & real Firestore relationships before bypassing firestore.rules via adminDb
        if (type === 'subscription') {
          const [channelSnap, subSnap, followSnap] = await Promise.all([
            adminDb.collection('channels').doc(trimmedChannelId).get(),
            adminDb.collection('subscriptions').doc(`${senderUid}_${trimmedChannelId}`).get(),
            adminDb.collection('followers').doc(`${senderUid}_${recipientUid}`).get(),
          ]);
          const channelOwnerId = channelSnap.data()?.ownerId;
          if (!channelSnap.exists || channelOwnerId !== recipientUid) {
            return res.status(403).json({
              error: 'Forbidden: Recipient does not own the specified channel.',
              code: 'NOTIFICATION_FORBIDDEN',
            });
          }
          if (!subSnap.exists && !followSnap.exists) {
            return res.status(403).json({
              error: 'Forbidden: Active subscription or follow relationship required.',
              code: 'NOTIFICATION_FORBIDDEN',
            });
          }
        } else if (type === 'upload') {
          const [videoSnap, reelSnap] = await Promise.all([
            adminDb.collection('videos').doc(trimmedVideoId).get(),
            adminDb.collection('reels').doc(trimmedVideoId).get(),
          ]);
          const mediaSnap = videoSnap.exists ? videoSnap : reelSnap;
          if (!mediaSnap.exists) {
            return res.status(404).json({ error: 'Referenced media not found.', code: 'NOT_FOUND' });
          }
          const mediaData = mediaSnap.data() || {};
          const mediaOwnerId = mediaData.ownerId || mediaData.userId;
          if (!mediaOwnerId || mediaOwnerId !== senderUid) {
            return res.status(403).json({
              error: 'Forbidden: Only the media owner can send upload notifications.',
              code: 'NOTIFICATION_FORBIDDEN',
            });
          }
          if (mediaData.visibility === 'private') {
            return res.status(403).json({
              error: 'Forbidden: Cannot broadcast notifications for private media.',
              code: 'NOTIFICATION_FORBIDDEN',
            });
          }
          if (recipientUid !== senderUid) {
            let recipientSubscribed = false;
            if (trimmedChannelId) {
              const [channelSnap, subSnap] = await Promise.all([
                adminDb.collection('channels').doc(trimmedChannelId).get(),
                adminDb.collection('subscriptions').doc(`${recipientUid}_${trimmedChannelId}`).get(),
              ]);
              if (channelSnap.exists && channelSnap.data()?.ownerId === senderUid && subSnap.exists) {
                recipientSubscribed = true;
              }
            }
            if (!recipientSubscribed) {
              const followSnap = await adminDb.collection('followers').doc(`${recipientUid}_${senderUid}`).get();
              recipientSubscribed = followSnap.exists;
            }
            if (!recipientSubscribed) {
              return res.status(403).json({
                error: 'Forbidden: Recipient is not subscribed to or following this creator.',
                code: 'NOTIFICATION_FORBIDDEN',
              });
            }
          }
        } else if (type === 'reply') {
          const [videoSnap, reelSnap, senderCommentsSnap] = await Promise.all([
            adminDb.collection('videos').doc(trimmedVideoId).get(),
            adminDb.collection('reels').doc(trimmedVideoId).get(),
            adminDb.collection('comments').where('userId', '==', senderUid).limit(50).get(),
          ]);
          const mediaSnap = videoSnap.exists ? videoSnap : reelSnap;
          if (!mediaSnap.exists) {
            return res.status(404).json({ error: 'Referenced media not found.', code: 'NOT_FOUND' });
          }
          const mediaData = mediaSnap.data() || {};
          const mediaOwnerId = mediaData.ownerId || mediaData.userId;
          if (mediaData.visibility === 'private' && (senderUid !== mediaOwnerId || recipientUid !== mediaOwnerId)) {
            return res.status(403).json({
              error: 'Forbidden: Cannot send reply notifications on private media.',
              code: 'NOTIFICATION_FORBIDDEN',
            });
          }
          const hasCommentOnTarget = senderCommentsSnap.docs.some(
            (d) => d.data()?.targetId === trimmedVideoId
          );
          if (!hasCommentOnTarget) {
            return res.status(403).json({
              error: 'Forbidden: Sender has no comment on the referenced media.',
              code: 'NOTIFICATION_FORBIDDEN',
            });
          }
          if (recipientUid !== mediaOwnerId && recipientUid !== senderUid) {
            const recipientSnap = await adminDb.collection('users').doc(recipientUid).get();
            if (!recipientSnap.exists) {
              return res.status(404).json({ error: 'Recipient user not found.', code: 'NOT_FOUND' });
            }
          }
        }

        await adminDb.collection('notifications').doc(notifId).set(docData);
        return res.status(201).json({
          success: true,
          id: notifId,
          mode: 'admin-sdk',
          notification: docData,
        });
      } catch (dbErr: any) {
        if (!isPermissionDeniedErr(dbErr)) {
          console.error('[Vio Notification] Create error:', sanitizeLogError(dbErr));
          return res.status(500).json({
            error: 'Failed to create notification.',
            code: 'NOTIFICATION_CREATE_ERROR',
          });
        }

        // Cross-project fallback: create via Firestore REST using authenticated sender's Bearer token (enforced by firestore.rules)
        const rawToken = extractBearerToken(req);
        if (rawToken && serverConfig.firebaseProjectId) {
          const createUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(serverConfig.firebaseProjectId)}/databases/${encodeURIComponent(serverConfig.firestoreDatabaseId || '(default)')}/documents/notifications?documentId=${encodeURIComponent(notifId)}${serverConfig.firebaseApiKey ? `&key=${encodeURIComponent(serverConfig.firebaseApiKey)}` : ''}`;
          const restRes = await fetch(createUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${rawToken}`,
            },
            body: JSON.stringify({
              fields: {
                id: { stringValue: docData.id },
                userId: { stringValue: docData.userId },
                senderId: { stringValue: docData.senderId },
                fromUserId: { stringValue: docData.fromUserId },
                type: { stringValue: docData.type },
                title: { stringValue: docData.title },
                message: { stringValue: docData.message },
                avatar: { stringValue: docData.avatar },
                thumbnailUrl: { stringValue: docData.thumbnailUrl },
                videoId: { stringValue: docData.videoId },
                channelId: { stringValue: docData.channelId },
                read: { booleanValue: false },
                timestamp: { stringValue: docData.timestamp },
                createdAt: { integerValue: String(docData.createdAt) },
              },
            }),
          });

          if (restRes.ok) {
            return res.status(201).json({
              success: true,
              id: notifId,
              mode: 'rest-user-token',
              notification: docData,
            });
          }
          const restErr = await restRes.text().catch(() => '');
          return res.status(restRes.status).json({
            error: restErr || 'Firestore notification write denied.',
            code: 'FIRESTORE_NOTIFICATION_DENIED',
          });
        }

        return res.status(503).json({
          error: `Firestore Admin SDK permission denied on project "${serverConfig.firebaseProjectId}".`,
          code: 'FIRESTORE_ADMIN_PERMISSION_DENIED',
        });
      }
    }
  );

  // 10b. Music System Provider Proxy & Storage Health Routes
  app.use('/api/music', createMusicRouter());

  // 11. Creator Monetization, Account Management & Owner Administration Routes
  app.use('/api', interactionLimiter, createManagementRouter());

  // 12. Explicit 404 JSON catch-all for unmatched /api/* routes (prevents normalized path traversal falling through to SPA HTML)
  app.all('/api/*', (_req: Request, res: Response) => {
    return res.status(404).json({
      error: 'API endpoint not found.',
      code: 'API_NOT_FOUND',
    });
  });

  // 13. Express JSON error handler for /api/* routes (prevents default Express HTML error pages)
  app.use('/api', (err: any, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const status = Number(err?.status || err?.statusCode) || 500;
    const code =
      err?.type === 'entity.parse.failed'
        ? 'INVALID_JSON_BODY'
        : err?.code || 'INTERNAL_API_ERROR';
    const message =
      err?.type === 'entity.parse.failed'
        ? 'Malformed JSON request body.'
        : status >= 500
        ? 'Internal API server error.'
        : err?.message || 'API request error.';
    console.error('[api error]', sanitizeLogError(err));
    return res.status(status).json({ error: message, code });
  });

  // 14. Public AdMob app-ads.txt endpoint (strictly scoped read-only file, zero auth weakened on other routes)
  app.get('/app-ads.txt', (_req: Request, res: Response) => {
    const prodFile = path.resolve(process.cwd(), 'dist', 'app-ads.txt');
    const pubFile = path.resolve(process.cwd(), 'public', 'app-ads.txt');
    const targetFile = serverConfig.nodeEnv === 'production' ? prodFile : pubFile;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(targetFile, (err) => {
      if (err && !res.headersSent) {
        if (targetFile !== pubFile) {
          return res.sendFile(pubFile, (pubErr) => {
            if (pubErr && !res.headersSent) {
              res.status(404).type('text/plain').send('app-ads.txt not found');
            }
          });
        }
        res.status(404).type('text/plain').send('app-ads.txt not found');
      }
    });
  });

  // Vite Integration (Dev middleware / Prod static files)
  if (serverConfig.nodeEnv === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(serverConfig.port, '0.0.0.0', () => {
    console.log(
      `[Vio Streaming] Production Media Server listening on http://0.0.0.0:${serverConfig.port} (project=${serverConfig.gcpProjectId}, bucket=${serverConfig.gcsBucketName}, transcoder=${serverConfig.transcoderLocation})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Vio streaming server:', sanitizeLogError(err));
  process.exit(1);
});
