import { Request } from 'express';
import { isLocalDevOriginUrl, parseCorsAllowedOrigins, serverConfig } from './config';

export function isSafeAssetOrHttpsUrl(raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === '') return true;
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500 || /[\r\n\0]/.test(trimmed)) return false;
  if (trimmed.startsWith('/api/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseOriginSafely(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'capacitor:' && parsed.hostname.toLowerCase() === 'localhost') {
      return 'capacitor://localhost';
    }
    if (parsed.protocol === 'https:' || isLocalDevOriginUrl(parsed)) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks whether an HTTP Origin header is permitted by VIO Streaming CORS policy.
 * Rejects wildcard "*" entries and unapproved HTTP origins.
 * Allows same-origin requests, configured APP_URL / CDN_BASE_URL, native Capacitor WebView origins
 * (https://localhost, capacitor://localhost), explicitly approved HTTPS origins, and local dev origins
 * when running outside production.
 */
export function isOriginAllowedByPolicy(
  origin: string,
  req?: Pick<Request, 'get'>,
  configOverride?: { appUrl?: string; corsAllowedOrigins?: string[]; nodeEnv?: string }
): boolean {
  const trimmedOrigin = typeof origin === 'string' ? origin.trim() : '';
  if (!trimmedOrigin || trimmedOrigin === '*') {
    return false;
  }

  const normalizedOrigin = parseOriginSafely(trimmedOrigin);
  if (!normalizedOrigin) {
    return false;
  }

  const host = req?.get?.('host');
  if (host) {
    const sameOriginHttps = `https://${host}`;
    const sameOriginHttp = `http://${host}`;
    if (normalizedOrigin === sameOriginHttps || normalizedOrigin === sameOriginHttp) {
      return true;
    }
  }

  // Native Capacitor Android / iOS WebView origins
  if (normalizedOrigin === 'https://localhost' || normalizedOrigin === 'capacitor://localhost') {
    return true;
  }

  const appUrl = configOverride?.appUrl ?? serverConfig.appUrl;
  const appOrigin = appUrl ? parseOriginSafely(appUrl) : null;
  if (appOrigin && normalizedOrigin === appOrigin) {
    return true;
  }

  const cdnOrigin = serverConfig.cdnBaseUrl ? parseOriginSafely(serverConfig.cdnBaseUrl) : null;
  if (cdnOrigin && normalizedOrigin === cdnOrigin) {
    return true;
  }

  const rawAllowedList = configOverride?.corsAllowedOrigins ?? serverConfig.corsAllowedOrigins;
  const explicitAllowed = parseCorsAllowedOrigins(rawAllowedList.join(','));
  if (explicitAllowed.length > 0) {
    return explicitAllowed.includes(normalizedOrigin);
  }

  const effectiveNodeEnv = configOverride?.nodeEnv ?? serverConfig.nodeEnv;
  if (effectiveNodeEnv !== 'production') {
    try {
      const parsed = new URL(normalizedOrigin);
      if (isLocalDevOriginUrl(parsed)) {
        return true;
      }
      if (
        parsed.protocol === 'https:' &&
        (parsed.hostname === 'aistudio.google.com' || parsed.hostname.endsWith('.aistudio.google.com'))
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export function isPermissionDeniedErr(err: any): boolean {
  const msg = String(err?.message || err?.details || '');
  return err?.code === 7 || /PERMISSION_DENIED|Missing or insufficient permissions/i.test(msg);
}

export function isFirestoreAdminFallbackError(err: any): boolean {
  if (isPermissionDeniedErr(err)) return true;
  const msg = String(err?.message || err?.details || '');
  return (
    err?.code === 3 ||
    err?.code === 16 ||
    /INVALID_ARGUMENT|Invalid database id/i.test(msg) ||
    (err?.code === 5 && /database/i.test(msg))
  );
}

export function isValidResourceId(id: string | undefined): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function sanitizeLogError(err: any): string {
  let raw = String(err?.message || err || 'Unknown error');
  if (serverConfig.playbackTokenSecret) {
    raw = raw.split(serverConfig.playbackTokenSecret).join('[REDACTED_SECRET]');
  }
  return raw
    .replace(/([?&](?:pt|token|sig|secret|X-Goog-Signature|X-Goog-Credential|key)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(X-Upload-Session-Token[:=]\s*)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
}
