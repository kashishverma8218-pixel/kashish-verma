import express, { Request, Response } from 'express';
import { checkBucketHealth } from './storageService';
import { serverConfig } from './config';
import { sanitizeLogError } from './securityHelpers';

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

function getProviderConfig() {
  const providerName = (process.env.MUSIC_PROVIDER_NAME || '').trim();
  const baseUrlRaw = (process.env.MUSIC_PROVIDER_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.MUSIC_PROVIDER_API_KEY || '').trim();

  let validBaseUrl = '';
  if (baseUrlRaw) {
    try {
      const parsed = new URL(baseUrlRaw);
      const host = parsed.hostname.toLowerCase();
      const isPrivateHost =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.startsWith('10.') ||
        host.startsWith('169.254.') ||
        host.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host);
      if (parsed.protocol === 'https:' && !isPrivateHost) {
        validBaseUrl = parsed.origin + parsed.pathname.replace(/\/+$/, '');
      }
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

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeTrack(raw: any, fallbackProvider: string): NormalizedProviderTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(raw.id) ? raw.id : '';
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
  const artist = typeof raw.artist === 'string' ? raw.artist.trim().slice(0, 100) : '';
  const durationSeconds = Number(raw.durationSeconds ?? raw.duration ?? 0);
  const audioUrl = raw.audioUrl ?? raw.previewUrl ?? '';
  const verifiedLicense = raw.verifiedLicense === true;

  // Never emit tracks without valid HTTPS audio URL and explicit verified licensing.
  if (!id || !title || !artist || !isHttpsUrl(audioUrl) || !verifiedLicense || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return null;
  }

  const langRaw = typeof raw.language === 'string' ? raw.language.toLowerCase() : 'international';
  const language = (VALID_LANGUAGES.has(langRaw) ? langRaw : 'international') as NormalizedProviderTrack['language'];
  const licenseTypeRaw = typeof raw.licenseType === 'string' ? raw.licenseType.toLowerCase() : 'commercial_licensed';
  const licenseType = (VALID_LICENSE_TYPES.has(licenseTypeRaw) ? licenseTypeRaw : 'commercial_licensed') as NormalizedProviderTrack['licenseType'];
  const now = Date.now();

  return {
    id,
    title,
    artist,
    album: typeof raw.album === 'string' ? raw.album.trim().slice(0, 100) : undefined,
    categoryId: typeof raw.categoryId === 'string' ? raw.categoryId.trim().slice(0, 64) : `cat_${language}`,
    language,
    durationSeconds: Math.min(600, Math.max(1, Math.round(durationSeconds))),
    audioUrl,
    coverUrl: isHttpsUrl(raw.coverUrl) ? raw.coverUrl : undefined,
    licenseId: typeof raw.licenseId === 'string' && raw.licenseId.trim() ? raw.licenseId.trim().slice(0, 120) : `ext_${id}`,
    licenseType,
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

  // Public health probe exposing only safe boolean status & bucket availability (never secrets or keys).
  router.get('/health', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const provider = getProviderConfig();
      const bucket = await checkBucketHealth();
      return res.json({
        configured: provider.configured,
        providerName: provider.providerName,
        storageReady: bucket.accessible,
        bucketName: bucket.bucketName || serverConfig.gcsBucketName || '',
        storageError: bucket.accessible ? undefined : bucket.error,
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
  router.get('/catalog', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const provider = getProviderConfig();
    if (!provider.configured) {
      return res.json({
        configured: false,
        providerName: null,
        tracks: [],
        message: 'External licensed music provider is not configured on this server.',
      });
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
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
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${provider.apiKey}`,
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!upstream.ok) {
        return res.status(502).json({
          configured: true,
          providerName: provider.providerName,
          tracks: [],
          message: `Licensed music provider responded with status ${upstream.status}.`,
        });
      }

      const payload = await upstream.json();
      const list = Array.isArray(payload) ? payload : Array.isArray(payload?.tracks) ? payload.tracks : [];
      const tracks = list
        .map((item: unknown) => normalizeTrack(item, provider.providerName || 'Licensed Provider'))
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
