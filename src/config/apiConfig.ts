import { Capacitor } from '@capacitor/core';

export interface ApiConfigStatus {
  baseUrl: string;
  isNativePlatform: boolean;
  isConfigured: boolean;
  error?: string;
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath === '/api') {
      return parsed.origin;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return trimmed.replace(/\/api$/i, '');
  }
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
  const hasViteEnv = typeof import.meta !== 'undefined' && Boolean(import.meta.env);
  const configuredRaw = normalizeBaseUrl((hasViteEnv ? import.meta.env.VITE_API_BASE_URL : '') || '');
  const isProdEnv = hasViteEnv ? Boolean(import.meta.env.PROD) : false;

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

    if ((isProdEnv || isNativePlatform) && isLocalhostOrigin(configuredRaw)) {
      return {
        baseUrl: '',
        isNativePlatform,
        isConfigured: false,
        error:
          'localhost cannot be used as the production backend URL. Configure VITE_API_BASE_URL with your deployed HTTPS backend URL.',
      };
    }

    if (isProdEnv && isNativePlatform && parsed.protocol !== 'https:') {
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
  const hasViteEnv = typeof import.meta !== 'undefined' && Boolean(import.meta.env);
  const configuredRaw = normalizeBaseUrl((hasViteEnv ? import.meta.env.VITE_CDN_BASE_URL : '') || '');
  const isProdEnv = hasViteEnv ? Boolean(import.meta.env.PROD) : false;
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

  if (isProdEnv && parsed.protocol !== 'https:') {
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

export class ApiRequestError extends Error {
  code?: string;
  statusCode?: number;
  isHtmlResponse: boolean;
  isNetworkError: boolean;
  isTimeout: boolean;

  constructor(
    message: string,
    options?: {
      code?: string;
      statusCode?: number;
      isHtmlResponse?: boolean;
      isNetworkError?: boolean;
      isTimeout?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = options?.code;
    this.statusCode = options?.statusCode;
    this.isHtmlResponse = Boolean(options?.isHtmlResponse);
    this.isNetworkError = Boolean(options?.isNetworkError);
    this.isTimeout = Boolean(options?.isTimeout);
  }
}

function looksLikeHtmlBody(rawBody: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const sample = rawBody.trimStart().slice(0, 128).toLowerCase();
  return (
    sample.startsWith('<!doctype') ||
    sample.startsWith('<html') ||
    sample.startsWith('<head') ||
    sample.startsWith('<body') ||
    sample.startsWith('<script') ||
    sample.startsWith('<')
  );
}

export async function parseSafeJsonResponse<T = any>(
  res: Response,
  fallbackLabel: string = 'Backend API request'
): Promise<T> {
  const contentType = res.headers?.get?.('content-type') || '';
  const rawBody = await res.text().catch(() => '');
  const trimmedBody = rawBody.trim();

  if (looksLikeHtmlBody(trimmedBody, contentType)) {
    const responseUrl = typeof res.url === 'string' ? res.url : '';
    const isProxyAuthHtml =
      responseUrl.includes('__cookie_check.html') ||
      responseUrl.includes('accounts.google.com') ||
      trimmedBody.includes('_aistudio-iframe.js');

    if (isProxyAuthHtml) {
      throw new ApiRequestError(
        'Backend proxy returned an authentication/cookie check HTML page instead of JSON. Open the app in an authenticated browser session or configure VITE_API_BASE_URL to your deployed standalone Cloud Run backend URL.',
        {
          code: 'PROXY_AUTH_HTML_RESPONSE',
          statusCode: res.status,
          isHtmlResponse: true,
        }
      );
    }

    throw new ApiRequestError(
      `Received HTML instead of JSON from ${fallbackLabel} (HTTP ${res.status || 200}). Verify the backend server is running and VITE_API_BASE_URL points to the Cloud Run API rather than a static frontend or undeployed URL.`,
      {
        code: 'HTML_INSTEAD_OF_JSON',
        statusCode: res.status,
        isHtmlResponse: true,
      }
    );
  }

  let parsed: any = null;
  if (trimmedBody.length > 0) {
    try {
      parsed = JSON.parse(trimmedBody);
    } catch {
      if (!res.ok) {
        throw new ApiRequestError(`${fallbackLabel} failed with HTTP ${res.status}.`, {
          code: 'HTTP_ERROR_NON_JSON',
          statusCode: res.status,
        });
      }
      throw new ApiRequestError(
        `Invalid JSON response received from ${fallbackLabel} (HTTP ${res.status}).`,
        {
          code: 'INVALID_JSON_RESPONSE',
          statusCode: res.status,
        }
      );
    }
  }

  if (!res.ok) {
    const message =
      (parsed && typeof parsed.error === 'string' && parsed.error.trim()) ||
      `${fallbackLabel} failed (HTTP ${res.status}).`;
    const code = parsed && typeof parsed.code === 'string' ? parsed.code : `HTTP_${res.status}`;
    throw new ApiRequestError(message, {
      code,
      statusCode: res.status,
    });
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new ApiRequestError(
      `Backend returned an empty or unexpected payload for ${fallbackLabel}.`,
      {
        code: 'EMPTY_OR_INVALID_PAYLOAD',
        statusCode: res.status,
      }
    );
  }

  return parsed as T;
}

export async function fetchJsonWithTimeout<T = any>(
  pathOrUrl: string,
  options: RequestInit & { timeoutMs?: number; fallbackLabel?: string } = {}
): Promise<{ data: T; latencyMs: number; statusCode: number }> {
  const { timeoutMs = 10_000, fallbackLabel, signal: externalSignal, headers, ...fetchInit } = options;
  const resolvedUrl = resolveApiUrl(pathOrUrl);

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer =
    typeof window !== 'undefined' && timeoutMs > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('Accept')) {
    mergedHeaders.set('Accept', 'application/json');
  }

  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    const res = await fetch(resolvedUrl, {
      ...fetchInit,
      cache: fetchInit.cache ?? 'no-store',
      headers: mergedHeaders,
      signal: controller.signal,
    });
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const latencyMs = Math.max(0, Math.round(now - start));
    const data = await parseSafeJsonResponse<T>(res, fallbackLabel || pathOrUrl);
    return {
      data,
      latencyMs,
      statusCode: res.status,
    };
  } catch (err: any) {
    if (err instanceof ApiRequestError) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      if (timedOut) {
        throw new ApiRequestError(
          `Backend request to ${fallbackLabel || pathOrUrl} timed out after ${Math.round(timeoutMs / 1000)}s.`,
          {
            code: 'REQUEST_TIMEOUT',
            statusCode: 408,
            isTimeout: true,
          }
        );
      }
      throw err;
    }
    throw new ApiRequestError(
      `Network error reaching backend (${fallbackLabel || pathOrUrl}): ${err?.message || 'connection failed'}.`,
      {
        code: 'NETWORK_ERROR',
        statusCode: 0,
        isNetworkError: true,
      }
    );
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
