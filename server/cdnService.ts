import crypto from 'crypto';
import { Request, Response } from 'express';
import { serverConfig } from './config';

export type MediaCacheAssetKind = 'hls-manifest' | 'hls-segment' | 'media-object' | 'public-asset';

export interface MediaCachePolicy {
  cacheControl: string;
  cdnCacheControl: string;
  ttlMs: number;
  allowEdgeCache: boolean;
}

interface EdgeCacheEntry {
  key: string;
  body: Buffer;
  contentType: string;
  etag: string;
  cacheControl: string;
  cdnCacheControl: string;
  expiresAt: number;
  byteLength: number;
}

const MAX_INDIVIDUAL_ENTRY_BYTES = 4 * 1024 * 1024; // 4 MiB cap per RAM-cached segment/asset

export class OriginEdgeCache {
  private readonly store = new Map<string, EdgeCacheEntry>();
  private currentBytes = 0;
  private maxBytes: number;

  public hits = 0;
  public misses = 0;
  public bypasses = 0;
  public bytesServedFromCache = 0;
  public upstreamCdnHits = 0;
  public lastDetectedUpstreamCdn: string | null = null;

  constructor(maxBytes: number) {
    this.maxBytes = Math.max(1024 * 1024, maxBytes);
  }

  public get(key: string): EdgeCacheEntry | null {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.delete(key);
      return null;
    }
    // Refresh LRU position
    this.store.delete(key);
    this.store.set(key, entry);
    return entry;
  }

  public set(
    key: string,
    payload: {
      body: Buffer;
      contentType: string;
      etag?: string;
      cacheControl: string;
      cdnCacheControl: string;
      ttlMs: number;
    }
  ): EdgeCacheEntry | null {
    if (payload.ttlMs <= 0 || payload.body.byteLength === 0 || payload.body.byteLength > MAX_INDIVIDUAL_ENTRY_BYTES) {
      return null;
    }

    if (this.store.has(key)) {
      this.delete(key);
    }

    while (this.currentBytes + payload.body.byteLength > this.maxBytes && this.store.size > 0) {
      const oldestKey = this.store.keys().next().value;
      if (!oldestKey) break;
      this.delete(oldestKey);
    }

    if (payload.body.byteLength > this.maxBytes) {
      return null;
    }

    const etag = payload.etag || computeWeakEtag(payload.body);
    const entry: EdgeCacheEntry = {
      key,
      body: payload.body,
      contentType: payload.contentType,
      etag,
      cacheControl: payload.cacheControl,
      cdnCacheControl: payload.cdnCacheControl,
      expiresAt: Date.now() + payload.ttlMs,
      byteLength: payload.body.byteLength,
    };

    this.store.set(key, entry);
    this.currentBytes += entry.byteLength;
    return entry;
  }

  public delete(key: string): void {
    const existing = this.store.get(key);
    if (!existing) return;
    this.store.delete(key);
    this.currentBytes = Math.max(0, this.currentBytes - existing.byteLength);
  }

  public clear(): void {
    this.store.clear();
    this.currentBytes = 0;
  }

  public getStats() {
    const now = Date.now();
    for (const [k, v] of this.store.entries()) {
      if (v.expiresAt <= now) {
        this.delete(k);
      }
    }
    const totalCacheLookups = this.hits + this.misses;
    const hitRatioPct = totalCacheLookups > 0 ? Math.round((this.hits / totalCacheLookups) * 1000) / 10 : null;
    return {
      entries: this.store.size,
      sizeBytes: this.currentBytes,
      sizeMb: Math.round((this.currentBytes / (1024 * 1024)) * 100) / 100,
      maxMb: Math.round((this.maxBytes / (1024 * 1024)) * 100) / 100,
      hits: this.hits,
      misses: this.misses,
      bypasses: this.bypasses,
      hitRatioPct,
      bytesServedFromCache: this.bytesServedFromCache,
      upstreamCdnHits: this.upstreamCdnHits,
      lastDetectedUpstreamCdn: this.lastDetectedUpstreamCdn,
    };
  }
}

export const originEdgeCache = new OriginEdgeCache(serverConfig.edgeCacheMaxMb * 1024 * 1024);

export function computeWeakEtag(content: Buffer | string): string {
  const hash = crypto.createHash('sha256').update(content).digest('base64url').slice(0, 22);
  return `"vio-${hash}"`;
}

export function getMediaCachePolicy(
  kind: MediaCacheAssetKind,
  isPrivate: boolean
): MediaCachePolicy {
  if (isPrivate) {
    return {
      cacheControl: 'private, no-store',
      cdnCacheControl: 'no-store',
      ttlMs: 0,
      allowEdgeCache: false,
    };
  }

  switch (kind) {
    case 'hls-segment':
      return {
        cacheControl: 'public, max-age=31536000, s-maxage=31536000, immutable',
        cdnCacheControl: 'public, max-age=31536000, immutable',
        ttlMs: 15 * 60 * 1000, // 15 min hot segment RAM cache; edge CDNs keep immutable 1y
        allowEdgeCache: true,
      };
    case 'hls-manifest':
      return {
        cacheControl: 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
        cdnCacheControl: 'public, max-age=300, stale-while-revalidate=600',
        ttlMs: 60 * 1000,
        allowEdgeCache: true,
      };
    case 'public-asset':
      return {
        cacheControl: 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
        cdnCacheControl: 'public, max-age=604800, stale-while-revalidate=86400',
        ttlMs: 10 * 60 * 1000,
        allowEdgeCache: true,
      };
    case 'media-object':
    default:
      return {
        cacheControl: 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
        cdnCacheControl: 'public, max-age=604800, stale-while-revalidate=86400',
        ttlMs: 5 * 60 * 1000,
        allowEdgeCache: true,
      };
  }
}

export function applyCacheHeaders(
  res: Response,
  policy: MediaCachePolicy,
  cacheStatus: 'HIT' | 'MISS' | 'BYPASS',
  etag?: string
): void {
  res.setHeader('Cache-Control', policy.cacheControl);
  res.setHeader('CDN-Cache-Control', policy.cdnCacheControl);
  res.setHeader('X-Vio-Cache', cacheStatus);
  res.setHeader('X-Vio-Edge-Mode', serverConfig.cdnBaseUrl ? 'cdn-origin-shield' : 'origin-edge-cache');
  res.setHeader('Vary', 'Origin, Range');
  if (etag) {
    res.setHeader('ETag', etag);
  }
}

export function isNotModifiedMatch(req: Request, etag: string | undefined): boolean {
  if (!etag) return false;
  const ifNoneMatch = req.headers['if-none-match'];
  if (typeof ifNoneMatch !== 'string' || !ifNoneMatch.trim()) return false;
  if (ifNoneMatch.trim() === '*') return true;
  const candidates = ifNoneMatch.split(',').map((item) => item.trim());
  const normalizedTarget = etag.replace(/^W\//, '');
  return candidates.some((c) => c === etag || c.replace(/^W\//, '') === normalizedTarget);
}

/**
 * Resolves a public/unlisted /api/... media URL through the configured CDN_BASE_URL.
 * Private media ALWAYS bypasses external CDN domains so private videos stay origin-bound.
 */
export function resolveCdnOrOriginUrl(
  relativeApiPath: string,
  visibility: 'public' | 'unlisted' | 'private' = 'public',
  cdnBaseUrl: string = serverConfig.cdnBaseUrl
): string {
  if (!relativeApiPath) return relativeApiPath;
  if (visibility === 'private') return relativeApiPath;
  const cleanCdn = (cdnBaseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanCdn || !relativeApiPath.startsWith('/api/')) {
    return relativeApiPath;
  }
  return `${cleanCdn}${relativeApiPath}`;
}

export function detectUpstreamCdnProvider(req: Request): string | null {
  const headers = req.headers;
  if (headers['cf-ray'] || headers['cf-connecting-ip'] || headers['cf-cache-status']) {
    return 'Cloudflare CDN';
  }
  if (headers['x-goog-cdn-cache-status'] || headers['x-cloud-trace-context'] && String(headers['via'] || '').toLowerCase().includes('google')) {
    return 'Google Cloud CDN';
  }
  const via = String(headers['via'] || '').toLowerCase();
  const serverHeader = String(headers['x-served-by'] || '').toLowerCase();
  const cdnLoop = String(headers['cdn-loop'] || '').toLowerCase();
  if (via.includes('cloudfront') || headers['x-amz-cf-id']) return 'Amazon CloudFront';
  if (serverHeader.includes('cache') || via.includes('varnish') || cdnLoop.includes('fastly')) return 'Fastly / Varnish Edge';
  if (headers['cdn-pullzone'] || cdnLoop.includes('bunny')) return 'Bunny CDN';
  if (headers['x-cache'] || headers['cdn-loop']) return 'External Edge CDN';
  return null;
}

export function recordUpstreamCdnObservation(req: Request): void {
  const detected = detectUpstreamCdnProvider(req);
  if (detected) {
    originEdgeCache.upstreamCdnHits += 1;
    originEdgeCache.lastDetectedUpstreamCdn = detected;
  }
}

export function sendBufferWithRange(
  req: Request,
  res: Response,
  payload: {
    body: Buffer;
    contentType: string;
    etag: string;
    policy: MediaCachePolicy;
    cacheStatus: 'HIT' | 'MISS' | 'BYPASS';
  }
): void {
  const { body, contentType, etag, policy, cacheStatus } = payload;
  const fileSize = body.byteLength;

  applyCacheHeaders(res, policy, cacheStatus, etag);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);

  const rangeHeader = req.headers.range;
  if (!rangeHeader && isNotModifiedMatch(req, etag)) {
    res.status(304).end();
    return;
  }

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

    const slice = body.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(slice.byteLength));
    res.send(slice);
    return;
  }

  res.setHeader('Content-Length', String(fileSize));
  res.send(body);
}
