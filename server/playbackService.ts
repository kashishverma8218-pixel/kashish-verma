import crypto from 'crypto';
import path from 'path';
import { Request, Response } from 'express';
import {
  isValidFirestoreDatabaseId,
  serverConfig,
  VERIFIED_FIRESTORE_DATABASE_ID,
} from './config';
import { adminDb, AuthenticatedRequest, extractBearerToken } from './firebaseAdmin';
import { isVerifiedOwnerOrClaimAdmin } from './monetizationHelpers';
import { isFirestoreAdminFallbackError, isValidResourceId } from './securityHelpers';
import { getMediaBucket } from './storageService';
import {
  applyCacheHeaders,
  computeWeakEtag,
  getMediaCachePolicy,
  isNotModifiedMatch,
  MediaCacheAssetKind,
  originEdgeCache,
  resolveCdnOrOriginUrl,
  sendBufferWithRange,
} from './cdnService';

interface PlaybackTokenPayload {
  vid: string;
  uid: string;
  exp: number;
  col?: 'videos' | 'reels';
  oid?: string;
  vis?: 'public' | 'unlisted' | 'private';
  obj?: string;
  hls?: string;
}

export function createPlaybackToken(
  videoId: string,
  uid: string,
  ttlSeconds: number = 3600,
  record?: Partial<MediaRecord>,
  secretOverride?: string
): string {
  const signingSecret = secretOverride ?? serverConfig.playbackTokenSecret;
  if (!signingSecret) {
    throw Object.assign(
      new Error('Playback token signing is unavailable: PLAYBACK_TOKEN_SECRET is not configured.'),
      { statusCode: 503, code: 'PLAYBACK_SECRET_UNCONFIGURED' }
    );
  }

  const isPrivate = record?.visibility === 'private';
  // Quantize positive public/unlisted token timestamps into 30-min UTC windows so all viewers
  // share identical CDN cache keys (?pt=...) while still enforcing HMAC + expiry.
  const bucketMs = 30 * 60 * 1000;
  const exp =
    ttlSeconds <= 0 || isPrivate
      ? Date.now() + ttlSeconds * 1000
      : Math.ceil(Date.now() / bucketMs) * bucketMs + Math.max(ttlSeconds, 1800) * 1000;

  const payload: PlaybackTokenPayload = {
    vid: videoId,
    uid: isPrivate ? uid || 'anonymous' : 'edge-public',
    exp,
    ...(record?.collectionName ? { col: record.collectionName } : {}),
    ...(record?.ownerId ? { oid: record.ownerId } : {}),
    ...(record?.visibility ? { vis: record.visibility } : {}),
    ...(record?.sourceObjectPath ? { obj: record.sourceObjectPath } : {}),
    ...(record?.hlsOutputPrefix ? { hls: record.hlsOutputPrefix } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', signingSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyPlaybackToken(
  token: string,
  expectedVideoId: string,
  secretOverride?: string
): PlaybackTokenPayload | null {
  const signingSecret = secretOverride ?? serverConfig.playbackTokenSecret;
  if (!signingSecret) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', signingSecret)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as PlaybackTokenPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.vid !== expectedVideoId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface MediaRecord {
  id: string;
  collectionName: 'videos' | 'reels';
  ownerId: string;
  visibility: 'public' | 'unlisted' | 'private';
  sourceObjectPath?: string;
  hlsOutputPrefix?: string;
  hlsManifestUrl?: string;
  transcodingStatus?: 'processing' | 'ready' | 'failed';
  url?: string;
  poster?: string;
}

export function isOwnedMediaObjectPath(
  rawPath: string | undefined | null,
  ownerId: string | undefined | null,
  allowedPrefixes: readonly ('videos' | 'reels' | 'processed' | 'thumbnails' | 'profileImages')[]
): string | null {
  if (typeof rawPath !== 'string' || typeof ownerId !== 'string') return null;
  const trimmed = rawPath.trim();
  const cleanOwner = ownerId.trim();
  if (!trimmed || !cleanOwner || !isValidResourceId(cleanOwner)) return null;
  if (/[\r\n\0\\]/.test(trimmed)) return null;

  const normalized = path.posix.normalize(trimmed).replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.startsWith('..')) {
    return null;
  }

  const matched = allowedPrefixes.some((prefix) => normalized.startsWith(`${prefix}/${cleanOwner}/`));
  return matched ? normalized : null;
}

function decodeFirestoreRestFields(fields: Record<string, any> | undefined): Record<string, any> {
  if (!fields || typeof fields !== 'object') return {};
  const decodeVal = (v: any): any => {
    if (!v || typeof v !== 'object') return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('nullValue' in v) return null;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) {
      return Array.isArray(v.arrayValue?.values) ? v.arrayValue.values.map(decodeVal) : [];
    }
    if ('mapValue' in v) {
      return decodeFirestoreRestFields(v.mapValue?.fields);
    }
    return undefined;
  };
  const out: Record<string, any> = {};
  for (const [k, raw] of Object.entries(fields)) {
    out[k] = decodeVal(raw);
  }
  return out;
}

export async function fetchFirestoreDocViaRest(
  collectionName: 'videos' | 'reels',
  videoId: string,
  idToken?: string | null
): Promise<Record<string, any> | null | 'FORBIDDEN'> {
  if (!serverConfig.firebaseProjectId) return null;
  const safeDbId = isValidFirestoreDatabaseId(serverConfig.firestoreDatabaseId)
    ? serverConfig.firestoreDatabaseId
    : VERIFIED_FIRESTORE_DATABASE_ID;
  const dbId = encodeURIComponent(safeDbId);
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(serverConfig.firebaseProjectId)}/databases/${dbId}/documents/${collectionName}/${encodeURIComponent(videoId)}`;
  const url = serverConfig.firebaseApiKey ? `${base}?key=${encodeURIComponent(serverConfig.firebaseApiKey)}` : base;
  const headers: Record<string, string> = {};
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) return 'FORBIDDEN';
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const statusCode = res.status === 400 ? 503 : res.status;
    throw Object.assign(new Error(errText || `Firestore REST lookup failed (${res.status})`), {
      statusCode,
      code: res.status === 400 ? 'FIRESTORE_CONFIG_ERROR' : 'FIRESTORE_REST_ERROR',
    });
  }
  const json = (await res.json()) as { fields?: Record<string, any> };
  return decodeFirestoreRestFields(json.fields);
}

function mapDocToMediaRecord(
  videoId: string,
  collectionName: 'videos' | 'reels',
  d: Record<string, any>
): MediaRecord {
  return {
    id: videoId,
    collectionName,
    ownerId: d.ownerId || d.userId || '',
    visibility: d.visibility || 'public',
    sourceObjectPath: d.sourceObjectPath,
    hlsOutputPrefix: d.hlsOutputPrefix,
    hlsManifestUrl: d.hlsManifestUrl,
    transcodingStatus: d.transcodingStatus,
    url: collectionName === 'reels' ? d.videoUrl || d.url : d.url,
    poster: d.poster,
  };
}

export async function lookupMediaRecord(
  videoId: string,
  idToken?: string | null,
  deps?: {
    adminDbRef?: Pick<typeof adminDb, 'collection'>;
    restFetcher?: typeof fetchFirestoreDocViaRest;
  }
): Promise<MediaRecord | null> {
  const dbRef = deps?.adminDbRef ?? adminDb;
  const restFetcher = deps?.restFetcher ?? fetchFirestoreDocViaRest;

  try {
    const videoSnap = await dbRef.collection('videos').doc(videoId).get();
    if (videoSnap.exists) {
      return mapDocToMediaRecord(videoId, 'videos', videoSnap.data() || {});
    }

    const reelSnap = await dbRef.collection('reels').doc(videoId).get();
    if (reelSnap.exists) {
      return mapDocToMediaRecord(videoId, 'reels', reelSnap.data() || {});
    }
    return null;
  } catch (err: any) {
    if (!isFirestoreAdminFallbackError(err)) {
      throw err;
    }

    // Fallback to Firestore REST API (governed by firestore.rules + caller ID token)
    let sawForbidden = false;
    for (const col of ['videos', 'reels'] as const) {
      const restDoc = await restFetcher(col, videoId, idToken);
      if (restDoc === 'FORBIDDEN') {
        sawForbidden = true;
        continue;
      }
      if (restDoc) {
        return mapDocToMediaRecord(videoId, col, restDoc);
      }
    }

    if (sawForbidden) {
      const deniedErr = new Error(
        idToken
          ? 'Video not found or you do not have permission to access this private media.'
          : 'Authentication required or media does not exist.'
      );
      (deniedErr as any).statusCode = idToken ? 403 : 404;
      throw deniedErr;
    }

    return null;
  }
}

export async function resolveMediaRecordForRequest(
  req: AuthenticatedRequest,
  videoId: string
): Promise<MediaRecord | null> {
  const pt = typeof req.query.pt === 'string' ? req.query.pt : '';
  const bearerToken = extractBearerToken(req);

  if (pt) {
    const decoded = verifyPlaybackToken(pt, videoId);
    try {
      const liveRecord = await lookupMediaRecord(videoId, bearerToken);
      if (!liveRecord) {
        return null;
      }
      return liveRecord;
    } catch (err: any) {
      // If Firestore Admin SDK lacks IAM (cross-project rest-fallback) and <video>/HLS segment
      // requests do not carry a Bearer token, unauthenticated REST returns 403 -> statusCode 404.
      // Only allow fallback for tokens originally minted for an authenticated private owner;
      // if decoded.vis was 'public'/'unlisted' and REST now denies access, visibility changed to private -> reject.
      if (
        decoded &&
        decoded.vis === 'private' &&
        decoded.uid &&
        decoded.uid !== 'anonymous' &&
        decoded.uid === decoded.oid
      ) {
        const safeObj = isOwnedMediaObjectPath(decoded.obj, decoded.oid, ['videos', 'reels']);
        const safeHls = isOwnedMediaObjectPath(decoded.hls, decoded.oid, ['processed']);
        if (safeObj || safeHls) {
          return {
            id: videoId,
            collectionName: decoded.col || 'videos',
            ownerId: decoded.oid || '',
            visibility: 'private',
            ...(safeObj ? { sourceObjectPath: safeObj } : {}),
            ...(safeHls ? { hlsOutputPrefix: safeHls.replace(/\/?$/, '/') } : {}),
          };
        }
      }
      throw err;
    }
  }

  return lookupMediaRecord(videoId, bearerToken);
}

/**
 * Checks whether the current request is authorized to stream the given media item.
 * Enforces owner/admin identity when visibility === 'private', or validates a signed playback token.
 */
export function isAuthorizedForMedia(
  req: AuthenticatedRequest,
  record: MediaRecord,
  isAdminsCollectionMember?: boolean
): boolean {
  if (record.visibility !== 'private') {
    return true;
  }

  // Check Firebase ID Token user (creator owner, custom claim admin, active admins doc, or verified owner email)
  if (req.user) {
    const isAdmin = isVerifiedOwnerOrClaimAdmin({
      uid: req.user.uid,
      email: req.user.email,
      emailVerified: req.user.email_verified,
      signInProvider: req.user.firebase?.sign_in_provider ?? null,
      customClaimAdmin: req.user.admin,
      isAdminsCollectionMember,
    }).isAdmin;
    if (req.user.uid === record.ownerId || isAdmin) {
      return true;
    }
  }

  // Check scoped playback token query param (?pt=...)
  const pt = typeof req.query.pt === 'string' ? req.query.pt : '';
  if (pt) {
    const decoded = verifyPlaybackToken(pt, record.id);
    if (
      decoded &&
      decoded.uid &&
      decoded.uid !== 'anonymous' &&
      decoded.uid === record.ownerId
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Rewrites relative URIs inside an HLS .m3u8 playlist so variant playlists
 * and .ts/.m4s segments carry the signed playback token (?pt=...) and, for
 * non-private streams, route through CDN_BASE_URL when configured.
 */
export function rewriteHlsPlaylist(
  content: string,
  videoId: string,
  currentSubDir: string,
  playbackToken: string,
  cdnBaseUrl: string = ''
): string {
  const lines = content.split(/\r?\n/);
  const buildTargetUrl = (relPath: string): string => {
    const cleanPath = relPath.replace(/^\/+/, '');
    const apiPath = `/api/stream/hls/${encodeURIComponent(videoId)}/${cleanPath}?pt=${encodeURIComponent(playbackToken)}`;
    return resolveCdnOrOriginUrl(apiPath, 'public', cdnBaseUrl);
  };

  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    // Rewrite URI="..." inside tags such as #EXT-X-MAP:URI="..."
    if (trimmed.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_match, uriValue: string) => {
        if (/^https?:\/\//i.test(uriValue) || uriValue.startsWith('/api/')) {
          return `URI="${uriValue}"`;
        }
        const joined = currentSubDir ? `${currentSubDir}/${uriValue}` : uriValue;
        return `URI="${buildTargetUrl(joined)}"`;
      });
    }

    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/api/')) {
      return trimmed;
    }

    const joined = currentSubDir ? `${currentSubDir}/${trimmed}` : trimmed;
    return buildTargetUrl(joined);
  });

  return rewritten.join('\n');
}

/**
 * Streams a Google Cloud Storage object to the HTTP response with:
 * - Built-in Origin Edge LRU caching + ETag/304 for hot public assets & HLS segments
 * - CDN-friendly Cache-Control / CDN-Cache-Control headers for public/unlisted media
 * - Strict private/no-store bypass for private media
 * - Full HTTP 206 Partial Content byte-range support
 */
export async function streamGcsObjectWithRange(
  req: Request,
  res: Response,
  objectPath: string,
  contentTypeOverride?: string,
  isPrivate: boolean = false,
  assetKind: MediaCacheAssetKind = 'media-object'
): Promise<void> {
  const policy = getMediaCachePolicy(assetKind, isPrivate);
  const cacheKey = `gcs:${objectPath}:${contentTypeOverride || ''}`;

  if (policy.allowEdgeCache) {
    const cached = originEdgeCache.get(cacheKey);
    if (cached) {
      originEdgeCache.hits += 1;
      originEdgeCache.bytesServedFromCache += cached.byteLength;
      sendBufferWithRange(req, res, {
        body: cached.body,
        contentType: cached.contentType,
        etag: cached.etag,
        policy,
        cacheStatus: 'HIT',
      });
      return;
    }
  } else {
    originEdgeCache.bypasses += 1;
  }

  const bucket = getMediaBucket();
  const file = bucket.file(objectPath);

  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ error: 'Media object not found in Google Cloud Storage.' });
    return;
  }

  const [metadata] = await file.getMetadata();
  const fileSize = parseInt(String(metadata.size || '0'), 10);
  const contentType = contentTypeOverride || metadata.contentType || 'application/octet-stream';
  const gcsEtag = metadata.etag ? `"${String(metadata.etag).replace(/"/g, '')}"` : undefined;

  if (policy.allowEdgeCache && !req.headers.range && isNotModifiedMatch(req, gcsEtag)) {
    originEdgeCache.hits += 1;
    applyCacheHeaders(res, policy, 'HIT', gcsEtag);
    res.status(304).end();
    return;
  }

  // Cache small/medium public segments, thumbnails, and avatars (<= 4 MiB) in the Origin Edge LRU cache
  if (policy.allowEdgeCache && fileSize > 0 && fileSize <= 4 * 1024 * 1024) {
    const [downloaded] = await file.download();
    const etag = gcsEtag || computeWeakEtag(downloaded);
    originEdgeCache.misses += 1;
    originEdgeCache.set(cacheKey, {
      body: downloaded,
      contentType,
      etag,
      cacheControl: policy.cacheControl,
      cdnCacheControl: policy.cdnCacheControl,
      ttlMs: policy.ttlMs,
    });
    sendBufferWithRange(req, res, {
      body: downloaded,
      contentType,
      etag,
      policy,
      cacheStatus: 'MISS',
    });
    return;
  }

  if (policy.allowEdgeCache) {
    originEdgeCache.misses += 1;
  }
  applyCacheHeaders(res, policy, policy.allowEdgeCache ? 'MISS' : 'BYPASS', gcsEtag);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);

  const rangeHeader = req.headers.range;
  if (rangeHeader && fileSize > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));

    const stream = file.createReadStream({ start, end });
    stream.on('error', (err) => {
      console.error('[Vio Media] GCS range stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Stream read failure.' });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
    return;
  }

  if (fileSize > 0) {
    res.setHeader('Content-Length', String(fileSize));
  }
  const stream = file.createReadStream();
  stream.on('error', (err) => {
    console.error('[Vio Media] GCS stream error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Stream read failure.' });
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

export async function resolveFallbackMediaUrl(
  record: MediaRecord,
  playbackToken: string,
  cdnBaseUrl: string = ''
): Promise<string | null> {
  if (record.sourceObjectPath) {
    const ownedPath = isOwnedMediaObjectPath(record.sourceObjectPath, record.ownerId, ['videos', 'reels']);
    if (!ownedPath) {
      return null;
    }
    const relPath = `/api/media/object/${encodeURIComponent(record.id)}?pt=${encodeURIComponent(playbackToken)}`;
    return resolveCdnOrOriginUrl(relPath, record.visibility, cdnBaseUrl);
  }
  return record.url || null;
}
