import { Request } from 'express';
import { serverConfig } from './config';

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
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

/**
 * Checks whether an HTTP Origin header is permitted by VIO Streaming CORS policy.
 * Always allows same-origin requests, configured APP_URL, native Capacitor Android WebView origins
 * (https://localhost, capacitor://localhost), and explicit CORS_ALLOWED_ORIGINS entries.
 */
export function isOriginAllowedByPolicy(
  origin: string,
  req?: Pick<Request, 'get'>,
  configOverride?: { appUrl?: string; corsAllowedOrigins?: string[] }
): boolean {
  const host = req?.get?.('host');
  if (host) {
    const sameOriginHttps = `https://${host}`;
    const sameOriginHttp = `http://${host}`;
    if (origin === sameOriginHttps || origin === sameOriginHttp) {
      return true;
    }
  }

  // Native Capacitor Android / iOS WebView origins
  if (origin === 'https://localhost' || origin === 'capacitor://localhost') {
    return true;
  }

  const appUrl = configOverride?.appUrl ?? serverConfig.appUrl;
  const appOrigin = appUrl ? parseOriginSafely(appUrl) : null;
  if (appOrigin && origin === appOrigin) {
    return true;
  }

  const cdnOrigin = serverConfig.cdnBaseUrl ? parseOriginSafely(serverConfig.cdnBaseUrl) : null;
  if (cdnOrigin && origin === cdnOrigin) {
    return true;
  }

  const allowedList = configOverride?.corsAllowedOrigins ?? serverConfig.corsAllowedOrigins;
  if (allowedList.length > 0) {
    return allowedList.includes(origin);
  }

  // Default preview/development origin allowlist when CORS_ALLOWED_ORIGINS is not explicitly configured
  try {
    const parsed = new URL(origin);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname === 'aistudio.google.com' ||
      parsed.hostname.endsWith('.aistudio.google.com')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function isPermissionDeniedErr(err: any): boolean {
  const msg = String(err?.message || err?.details || '');
  return err?.code === 7 || /PERMISSION_DENIED|Missing or insufficient permissions/i.test(msg);
}

export function isValidResourceId(id: string | undefined): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function sanitizeLogError(err: any): string {
  const raw = String(err?.message || err || 'Unknown error');
  return raw
    .replace(/([?&](?:pt|token|sig|X-Goog-Signature|X-Goog-Credential|key)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
}
