import express, { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { checkBucketHealth } from './storageService';
import { serverConfig } from './config';
import { sanitizeLogError } from './securityHelpers';
import { extractBearerToken, verifyFirebaseToken } from './firebaseAdmin';

interface NormalizedProviderTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  categoryId: string;
  language: 'hindi' | 'english' | 'international' | 'instrumental' | 'custom';
  durationSeconds: number;
  audioUrl: string;
  coverUrl?: string;
  licenseId: string;
  licenseType: 'royalty_free' | 'creative_commons' | 'commercial_licensed';
  licenseExpiresAt?: number;
  providerName: string;
  allowedInReels: boolean;
  allowedInLongVideos: boolean;
  attributionRequired: boolean;
  attributionText?: string;
  verifiedLicense: boolean;
  isTrending: boolean;
  usageCount: number;
  status: 'active';
  createdAt: number;
  updatedAt: number;
}

const VALID_LANGUAGES = new Set(['hindi', 'english', 'international', 'instrumental', 'custom']);
const VALID_LICENSE_TYPES = new Set(['royalty_free', 'creative_commons', 'commercial_licensed']);
const MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB cap

export function isBlockedInternalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  return (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('169.254.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    host.startsWith('::ffff:')
  );
}

export function isSafePublicHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4096 || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isBlockedInternalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function getProviderConfig() {
  const providerName = (process.env.MUSIC_PROVIDER_NAME || '').trim();
  const baseUrlRaw = (process.env.MUSIC_PROVIDER_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.MUSIC_PROVIDER_API_KEY || '').trim();

  let validBaseUrl = '';
  if (baseUrlRaw && isSafePublicHttpsUrl(baseUrlRaw)) {
    try {
      const parsed = new URL(baseUrlRaw);
      validBaseUrl = parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch {
      validBaseUrl = '';
    }
  }

  const configured = Boolean(validBaseUrl && apiKey);
  return {
    configured,
    providerName: configured ? providerName || 'Licensed Music Provider' : null,
    baseUrl: validBaseUrl,
    apiKey,
  };
}

function normalizeTrack(raw: any, fallbackProvider: string, now = Date.now()): NormalizedProviderTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(raw.id) ? raw.id : '';
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
  const artist = typeof raw.artist === 'string' ? raw.artist.trim().slice(0, 100) : '';
  const durationSeconds = Number(raw.durationSeconds ?? raw.duration ?? 0);
  const audioUrl = raw.audioUrl ?? raw.previewUrl ?? '';
  const verifiedLicense = raw.verifiedLicense === true;

  // Reject revoked/inactive/non-active tracks from upstream provider
  if (raw.status !== undefined && raw.status !== 'active') {
    return null;
  }

  // Reject expired licenses
  const rawExpiry = raw.licenseExpiresAt ?? raw.expiresAt;
  let licenseExpiresAt: number | undefined;
  if (rawExpiry !== undefined && rawExpiry !== null) {
    const parsedExpiry = typeof rawExpiry === 'number' ? rawExpiry : Date.parse(String(rawExpiry));
    if (!Number.isFinite(parsedExpiry) || parsedExpiry <= now) {
      return null;
    }
    licenseExpiresAt = parsedExpiry;
  }

  // Never emit tracks without valid public HTTPS audio URL and explicit verified licensing.
  if (
    !id ||
    !title ||
    !artist ||
    !isSafePublicHttpsUrl(audioUrl) ||
    !verifiedLicense ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return null;
  }

  const langRaw = typeof raw.language === 'string' ? raw.language.toLowerCase() : 'international';
  const language = (VALID_LANGUAGES.has(langRaw) ? langRaw : 'international') as NormalizedProviderTrack['language'];
  const licenseTypeRaw = typeof raw.licenseType === 'string' ? raw.licenseType.toLowerCase() : 'commercial_licensed';
  const licenseType = (VALID_LICENSE_TYPES.has(licenseTypeRaw) ? licenseTypeRaw : 'commercial_licensed') as NormalizedProviderTrack['licenseType'];

  return {
    id,
    title,
    artist,
    album: typeof raw.album === 'string' ? raw.album.trim().slice(0, 100) : undefined,
    categoryId: typeof raw.categoryId === 'string' ? raw.categoryId.trim().slice(0, 64) : `cat_${language}`,
    language,
    durationSeconds: Math.min(600, Math.max(1, Math.round(durationSeconds))),
    audioUrl,
    coverUrl: isSafePublicHttpsUrl(raw.coverUrl) ? raw.coverUrl : undefined,
    licenseId: typeof raw.licenseId === 'string' && raw.licenseId.trim() ? raw.licenseId.trim().slice(0, 120) : `ext_${id}`,
    licenseType,
    ...(licenseExpiresAt !== undefined ? { licenseExpiresAt } : {}),
    providerName: typeof raw.providerName === 'string' && raw.providerName.trim() ? raw.providerName.trim().slice(0, 80) : fallbackProvider,
    allowedInReels: raw.allowedInReels !== false,
    allowedInLongVideos: raw.allowedInLongVideos !== false,
    attributionRequired: Boolean(raw.attributionRequired),
    attributionText: typeof raw.attributionText === 'string' ? raw.attributionText.trim().slice(0, 240) : undefined,
    verifiedLicense: true,
    isTrending: Boolean(raw.isTrending),
    usageCount: Number.isFinite(Number(raw.usageCount)) ? Math.max(0, Number(raw.usageCount)) : 0,
    status: 'active',
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : now,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : now,
  };
}

export function createMusicRouter(): express.Router {
  const router = express.Router();

  const musicHealthLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many music health checks. Please wait a moment.' },
  });

  const musicCatalogLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { configured: false, providerName: null, tracks: [], error: 'Rate limit exceeded for music catalog requests.' },
  });

  // Public health probe exposing only safe boolean status & bucket availability (never secrets or keys).
  router.get('/health', musicHealthLimiter, async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const provider = getProviderConfig();
      const bucket = await checkBucketHealth();
      return res.json({
        configured: provider.configured,
        providerName: provider.providerName,
        storageReady: bucket.accessible,
        bucketName: bucket.bucketName || serverConfig.gcsBucketName || '',
        storageError: bucket.accessible ? undefined : 'Cloud Storage bucket is not accessible.',
        message: provider.configured
          ? `Connected to licensed music provider "${provider.providerName}".`
          : 'No external licensed music provider is configured. Set MUSIC_PROVIDER_BASE_URL and MUSIC_PROVIDER_API_KEY on the server, or add admin-verified tracks to Firestore.',
      });
    } catch (err) {
      console.error('[Vio Music] Health check error:', sanitizeLogError(err));
      return res.status(500).json({
        configured: false,
        providerName: null,
        storageReady: false,
        bucketName: serverConfig.gcsBucketName || '',
        message: 'Could not verify music service status.',
      });
    }
  });

  // Server-side proxy for an external licensed music provider catalog.
  // Returns { configured: false, tracks: [] } honestly when no provider credentials exist.
  // If an Authorization Bearer token is provided, verify it strictly and reject forged/expired tokens.
  router.get('/catalog', musicCatalogLimiter, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const bearer = extractBearerToken(req);
    if (bearer) {
      try {
        await verifyFirebaseToken(bearer);
      } catch {
        return res.status(401).json({
          configured: false,
          providerName: null,
          tracks: [],
          message: 'Invalid or expired authentication token.',
        });
      }
    }

    const provider = getProviderConfig();
    if (!provider.configured) {
      return res.json({
        configured: false,
        providerName: null,
        tracks: [],
        message: 'External licensed music provider is not configured on this server.',
      });
    }

    const q = typeof req.query.q === 'string' ? req.query.q.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 100) : '';
    const language = typeof req.query.language === 'string' ? req.query.language.trim().toLowerCase() : '';
    const trending = req.query.trending === 'true' ? 'true' : '';
    const limitRaw = Number.parseInt(String(req.query.limit || '25'), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, limitRaw)) : 25;

    try {
      const targetUrl = new URL(`${provider.baseUrl}/tracks`);
      if (q) targetUrl.searchParams.set('q', q);
      if (language && VALID_LANGUAGES.has(language)) targetUrl.searchParams.set('language', language);
      if (trending) targetUrl.searchParams.set('trending', 'true');
      targetUrl.searchParams.set('limit', String(limit));

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(targetUrl.toString(), {
          method: 'GET',
          redirect: 'manual', // Prevent 301/302 SSRF redirects to internal hosts/metadata services
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${provider.apiKey}`,
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (upstream.status >= 300 && upstream.status < 400) {
        return res.status(502).json({
          configured: true,
          providerName: provider.providerName,
          tracks: [],
          message: 'Upstream licensed music provider attempted an unexpected redirect.',
        });
      }

      if (!upstream.ok) {
        return res.status(502).json({
          configured: true,
          providerName: provider.providerName,
          tracks: [],
          message: 'Licensed music provider is currently unavailable.',
        });
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        return res.status(502).json({
          configured: true,
          providerName: provider.providerName,
          tracks: [],
          message: 'Licensed music provider returned an invalid response format.',
        });
      }

      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > MAX_PROVIDER_RESPONSE_BYTES) {
        return res.status(502).json({
          configured: true,
          providerName: provider.providerName,
          tracks: [],
          message: 'Licensed music provider response exceeded safe size limits.',
        });
      }

      const rawText = await upstream.text();
      if (rawText.length > MAX_PROVIDER_RESPONSE_BYTES) {
        return res.status(502).json({
          configured: true,
          providerName: provider.providerName,
          tracks: [],
          message: 'Licensed music provider response exceeded safe size limits.',
        });
      }

      const payload = JSON.parse(rawText);
      const list = Array.isArray(payload) ? payload : Array.isArray(payload?.tracks) ? payload.tracks : [];
      const now = Date.now();
      const tracks = list
        .map((item: unknown) => normalizeTrack(item, provider.providerName || 'Licensed Provider', now))
        .filter((item: NormalizedProviderTrack | null): item is NormalizedProviderTrack => item !== null)
        .slice(0, limit);

      return res.json({
        configured: true,
        providerName: provider.providerName,
        tracks,
      });
    } catch (err) {
      console.error('[Vio Music] Catalog proxy error:', sanitizeLogError(err));
      return res.status(502).json({
        configured: true,
        providerName: provider.providerName,
        tracks: [],
        message: 'Could not reach the configured licensed music provider.',
      });
    }
  });

  return router;
}
