import { Capacitor } from '@capacitor/core';

export interface ApiConfigStatus {
  baseUrl: string;
  isNativePlatform: boolean;
  isConfigured: boolean;
  error?: string;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function isLocalhostOrigin(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '10.0.2.2'
    );
  } catch {
    return /\b(localhost|127\.0\.0\.1|0\.0\.0\.0|10\.0\.2\.2)\b/i.test(urlString);
  }
}

function isNativeCapacitorRuntime(): boolean {
  try {
    if (Capacitor.isNativePlatform()) {
      return true;
    }
  } catch {
    // ignore if called outside Capacitor runtime
  }
  if (typeof window !== 'undefined') {
    return window.location.protocol === 'capacitor:';
  }
  return false;
}

export function getApiConfigStatus(): ApiConfigStatus {
  const isNativePlatform = isNativeCapacitorRuntime();
  const configuredRaw = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL || '');

  if (configuredRaw) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(configuredRaw);
    } catch {
      return {
        baseUrl: '',
        isNativePlatform,
        isConfigured: false,
        error: 'VITE_API_BASE_URL is not a valid URL.',
      };
    }

    if ((import.meta.env.PROD || isNativePlatform) && isLocalhostOrigin(configuredRaw)) {
      return {
        baseUrl: '',
        isNativePlatform,
        isConfigured: false,
        error:
          'localhost cannot be used as the production backend URL. Configure VITE_API_BASE_URL with your deployed HTTPS backend URL.',
      };
    }

    if (import.meta.env.PROD && isNativePlatform && parsed.protocol !== 'https:') {
      return {
        baseUrl: '',
        isNativePlatform,
        isConfigured: false,
        error: 'Production Android builds require an HTTPS VITE_API_BASE_URL.',
      };
    }

    return {
      baseUrl: configuredRaw,
      isNativePlatform,
      isConfigured: true,
    };
  }

  // When no VITE_API_BASE_URL is configured:
  // - Native Android WebView runs on https://localhost, so relative /api/* paths cannot reach a backend.
  // - Web dev (localhost:3000) and same-origin Cloud Run web hosting use relative /api/* routes cleanly.
  if (isNativePlatform) {
    return {
      baseUrl: '',
      isNativePlatform: true,
      isConfigured: false,
      error:
        'Production backend API URL is not configured for Android. Set VITE_API_BASE_URL before building the Android bundle.',
    };
  }

  return {
    baseUrl: '',
    isNativePlatform: false,
    isConfigured: true,
  };
}

export interface CdnConfigStatus {
  baseUrl: string;
  isConfigured: boolean;
  error?: string;
}

export function getCdnConfigStatus(): CdnConfigStatus {
  const configuredRaw = normalizeBaseUrl(import.meta.env.VITE_CDN_BASE_URL || '');
  if (!configuredRaw) {
    return { baseUrl: '', isConfigured: false };
  }

  let parsed: URL | null = null;
  try {
    parsed = new URL(configuredRaw);
  } catch {
    return {
      baseUrl: '',
      isConfigured: false,
      error: 'VITE_CDN_BASE_URL is not a valid URL.',
    };
  }

  if (isLocalhostOrigin(configuredRaw)) {
    return {
      baseUrl: '',
      isConfigured: false,
      error: 'localhost cannot be used as VITE_CDN_BASE_URL.',
    };
  }

  if (import.meta.env.PROD && parsed.protocol !== 'https:') {
    return {
      baseUrl: '',
      isConfigured: false,
      error: 'Production builds require an HTTPS VITE_CDN_BASE_URL.',
    };
  }

  return {
    baseUrl: parsed.origin,
    isConfigured: true,
  };
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (!pathOrUrl.startsWith('/api/') && pathOrUrl !== '/api') {
    return pathOrUrl;
  }

  const status = getApiConfigStatus();
  if (!status.isConfigured) {
    throw new Error(status.error || 'Backend API URL is not configured.');
  }

  return status.baseUrl ? `${status.baseUrl}${pathOrUrl}` : pathOrUrl;
}

/**
 * Resolves public/unlisted /api/media/* and /api/stream/* URLs through VITE_CDN_BASE_URL
 * when configured, falling back to resolveApiUrl(pathOrUrl) for origin delivery.
 * Private media ALWAYS bypasses CDN and routes directly via origin.
 */
export function resolveMediaCdnUrl(pathOrUrl: string, isPrivate: boolean = false): string {
  if (!pathOrUrl) return pathOrUrl;
  if (isPrivate) {
    return resolveApiUrl(pathOrUrl);
  }

  const isCacheableMediaRoute =
    pathOrUrl.startsWith('/api/media/asset') ||
    pathOrUrl.startsWith('/api/media/object/') ||
    pathOrUrl.startsWith('/api/stream/hls/');

  if (isCacheableMediaRoute) {
    const cdn = getCdnConfigStatus();
    if (cdn.isConfigured && cdn.baseUrl) {
      return `${cdn.baseUrl}${pathOrUrl}`;
    }
  }

  return resolveApiUrl(pathOrUrl);
}
