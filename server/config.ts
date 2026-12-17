import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export const VERIFIED_GCP_PROJECT_ID = 'gen-lang-client-0261415020';
export const VERIFIED_FIRESTORE_DATABASE_ID =
  'ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527';
export const VERIFIED_TRANSCODER_LOCATION = 'asia-northeast1';
export const VERIFIED_STORAGE_BUCKET = 'gen-lang-client-0261415020.firebasestorage.app';
export const VALID_APP_CHECK_MODES = ['off', 'audit', 'strict'] as const;
export type AppCheckEnforcementMode = (typeof VALID_APP_CHECK_MODES)[number];

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket: string;
  messagingSenderId?: string;
  recaptchaSiteKey?: string;
}

const FIRESTORE_DATABASE_ID_REGEX = /^[a-z](?:[a-z0-9-]{2,61}[a-z0-9])$/;
const GCS_BUCKET_NAME_REGEX = /^[a-z0-9](?:[a-z0-9._-]{1,220}[a-z0-9])$/;
const INSECURE_SECRET_PLACEHOLDERS = new Set([
  'your-persistent-secret-here',
  'changeme',
  'change-me',
  'replace-me',
  'placeholder',
  'secret',
  'default-secret',
  'playback-secret',
  'my-secret',
  'test-secret',
]);

export function isValidFirestoreDatabaseId(rawId: string | undefined | null): boolean {
  if (typeof rawId !== 'string') return false;
  const trimmed = rawId.trim();
  if (!trimmed) return false;
  if (trimmed === '(default)') return true;
  return FIRESTORE_DATABASE_ID_REGEX.test(trimmed);
}

export function isValidGcsBucketName(rawBucket: string | undefined | null): boolean {
  if (typeof rawBucket !== 'string') return false;
  const trimmed = rawBucket.trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.includes('..')) return false;
  return GCS_BUCKET_NAME_REGEX.test(trimmed);
}

export function resolveGcsBucketName(
  envBucketName: string | undefined,
  appletBucketName: string | undefined,
  warnings: string[] = []
): string {
  const trimmedApplet = (appletBucketName || '').trim();
  const canonical = isValidGcsBucketName(trimmedApplet)
    ? trimmedApplet
    : VERIFIED_STORAGE_BUCKET;

  const runtimeRaw = (envBucketName || '').trim();
  if (runtimeRaw) {
    if (!isValidGcsBucketName(runtimeRaw)) {
      warnings.push(
        `[Vio Config Warning] Ignoring malformed GCS_BUCKET_NAME ("${runtimeRaw}"). Using verified storage bucket "${canonical}".`
      );
      return canonical;
    }
    return runtimeRaw;
  }
  return canonical;
}

export function resolveProjectId(
  envProjectId: string | undefined,
  appletProjectId: string | undefined,
  warnings: string[] = []
): string {
  const canonical = (appletProjectId || '').trim() || VERIFIED_GCP_PROJECT_ID;
  const runtimeRaw = (envProjectId || '').trim();
  if (runtimeRaw && runtimeRaw !== canonical) {
    warnings.push(
      `[Vio Config Warning] Runtime GCP_PROJECT_ID ("${runtimeRaw}") differs from verified projectId ("${canonical}"). Using "${canonical}".`
    );
  }
  return canonical;
}

export function resolveFirestoreDatabaseId(
  envDbId: string | undefined,
  appletDbId: string | undefined,
  warnings: string[] = []
): string {
  const trimmedApplet = (appletDbId || '').trim();
  const canonical = isValidFirestoreDatabaseId(trimmedApplet)
    ? trimmedApplet
    : VERIFIED_FIRESTORE_DATABASE_ID;

  const runtimeRaw = (envDbId || '').trim();
  if (runtimeRaw) {
    if (!isValidFirestoreDatabaseId(runtimeRaw)) {
      warnings.push(
        `[Vio Config Warning] Ignoring malformed FIRESTORE_DATABASE_ID ("${runtimeRaw}"). Using verified database ID "${canonical}".`
      );
      return canonical;
    }
    if (runtimeRaw !== canonical) {
      warnings.push(
        `[Vio Config Warning] Runtime FIRESTORE_DATABASE_ID ("${runtimeRaw}") differs from verified database ID ("${canonical}"). Using "${canonical}".`
      );
      return canonical;
    }
  }
  return canonical;
}

export function resolveTranscoderLocation(
  envTranscoderLocation: string | undefined,
  envGcpRegion: string | undefined,
  warnings: string[] = []
): string {
  const runtimeRaw = (envTranscoderLocation || envGcpRegion || '').trim().toLowerCase();
  if (runtimeRaw && runtimeRaw !== VERIFIED_TRANSCODER_LOCATION) {
    warnings.push(
      `[Vio Config Warning] Runtime TRANSCODER_LOCATION ("${runtimeRaw}") differs from verified region ("${VERIFIED_TRANSCODER_LOCATION}"). Using "${VERIFIED_TRANSCODER_LOCATION}".`
    );
  }
  return VERIFIED_TRANSCODER_LOCATION;
}

export function resolveAppCheckEnforcement(
  rawValue: string | undefined,
  warnings: string[] = []
): { mode: AppCheckEnforcementMode; valid: boolean } {
  const normalized = (rawValue ?? '').trim().toLowerCase();
  if (!normalized) {
    return { mode: 'audit', valid: true };
  }
  if ((VALID_APP_CHECK_MODES as readonly string[]).includes(normalized)) {
    return { mode: normalized as AppCheckEnforcementMode, valid: true };
  }
  warnings.push(
    `[Vio Config Warning] Invalid APP_CHECK_ENFORCEMENT ("${normalized}"). Supported modes are "off", "audit", "strict". Falling back to "audit".`
  );
  return { mode: 'audit', valid: false };
}

export function isLocalDevOriginUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'capacitor:' && host === 'localhost') {
    return true;
  }
  return (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    (host === 'localhost' || host === '127.0.0.1')
  );
}

export function parseCorsAllowedOrigins(
  rawValue: string | undefined,
  warnings: string[] = []
): string[] {
  const entries = (rawValue || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const approved: string[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    if (entry === '*') {
      warnings.push(
        '[Vio Config Warning] Ignoring wildcard "*" in CORS_ALLOWED_ORIGINS; only explicitly approved HTTPS origins and required local development origins are allowed.'
      );
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      warnings.push(`[Vio Config Warning] Ignoring invalid CORS_ALLOWED_ORIGINS entry ("${entry}").`);
      continue;
    }

    if (parsed.protocol === 'capacitor:' && parsed.hostname.toLowerCase() === 'localhost') {
      if (!seen.has('capacitor://localhost')) {
        seen.add('capacitor://localhost');
        approved.push('capacitor://localhost');
      }
      continue;
    }

    if (parsed.protocol === 'https:' || isLocalDevOriginUrl(parsed)) {
      const origin = parsed.origin;
      if (!seen.has(origin)) {
        seen.add(origin);
        approved.push(origin);
      }
      continue;
    }

    warnings.push(
      `[Vio Config Warning] Ignoring non-HTTPS CORS_ALLOWED_ORIGINS entry ("${entry}").`
    );
  }

  return approved;
}

export function resolvePlaybackTokenSecret(
  rawSecret: string | undefined,
  nodeEnv: string,
  warnings: string[] = []
): { secret: string; hasPersistentSecret: boolean; error?: string } {
  const trimmed = typeof rawSecret === 'string' ? rawSecret.trim() : '';
  const hasWhitespace = /[\s\r\n\0]/.test(trimmed);
  const isPlaceholder =
    INSECURE_SECRET_PLACEHOLDERS.has(trimmed.toLowerCase()) ||
    /^(.)\1+$/.test(trimmed);

  if (trimmed.length >= 32 && !hasWhitespace && !isPlaceholder) {
    return { secret: trimmed, hasPersistentSecret: true };
  }

  const reason = !trimmed
    ? 'is not set'
    : trimmed.length < 32
    ? 'is shorter than the 32-character minimum'
    : 'uses a placeholder or invalid whitespace characters';

  if (nodeEnv === 'production') {
    const error = `PLAYBACK_TOKEN_SECRET ${reason} in production. Configure a persistent 32+ character secret via Secret Manager / Cloud Run environment variables.`;
    warnings.push(`[Vio Streaming Security Error] ${error}`);
    return { secret: '', hasPersistentSecret: false, error };
  }

  warnings.push(
    `[Vio Streaming Security Warning] PLAYBACK_TOKEN_SECRET ${reason}. Using an ephemeral in-memory development secret; playback and upload session tokens will not persist across restarts.`
  );
  return {
    secret: crypto.randomBytes(32).toString('hex'),
    hasPersistentSecret: false,
  };
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch (err) {
    console.warn('[Vio Config] Could not read firebase-applet-config.json, using verified defaults:', err);
    return {
      projectId: VERIFIED_GCP_PROJECT_ID,
      appId: '',
      apiKey: '',
      authDomain: '',
      firestoreDatabaseId: VERIFIED_FIRESTORE_DATABASE_ID,
      storageBucket: VERIFIED_STORAGE_BUCKET,
    };
  }
}

export function normalizeCdnBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isLoopback =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '10.0.2.2';
    const isPrivateIp =
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);

    if (isLoopback || isPrivateIp) {
      console.warn('[Vio Config Warning] Ignoring CDN_BASE_URL pointing to loopback or private IP.');
      return '';
    }
    if (parsed.protocol !== 'https:') {
      console.warn('[Vio Config Warning] Ignoring non-HTTPS CDN_BASE_URL.');
      return '';
    }
    return parsed.origin;
  } catch {
    console.warn('[Vio Config Warning] Ignoring invalid CDN_BASE_URL.');
    return '';
  }
}

export function resolveServerEnvironmentConfig(
  env: NodeJS.ProcessEnv,
  applet: FirebaseAppletConfig
) {
  const warnings: string[] = [];
  const nodeEnv = (env.NODE_ENV || 'development').trim() || 'development';
  const resolvedProjectId = resolveProjectId(env.GCP_PROJECT_ID, applet.projectId, warnings);
  const resolvedFirestoreDatabaseId = resolveFirestoreDatabaseId(
    env.FIRESTORE_DATABASE_ID,
    applet.firestoreDatabaseId,
    warnings
  );
  const resolvedTranscoderLocation = resolveTranscoderLocation(
    env.TRANSCODER_LOCATION,
    env.GCP_REGION,
    warnings
  );
  const appCheckResolution = resolveAppCheckEnforcement(env.APP_CHECK_ENFORCEMENT, warnings);
  const corsAllowedOrigins = parseCorsAllowedOrigins(env.CORS_ALLOWED_ORIGINS, warnings);
  const playbackSecretResolution = resolvePlaybackTokenSecret(
    env.PLAYBACK_TOKEN_SECRET,
    nodeEnv,
    warnings
  );

  return {
    port: parseInt(env.PORT || '3000', 10),
    nodeEnv,
    isCloudRun: Boolean(env.K_SERVICE),
    cloudRunService: env.K_SERVICE || null,
    cloudRunRevision: env.K_REVISION || null,

    firebaseProjectId: resolvedProjectId,
    firebaseApiKey: applet.apiKey || env.FIREBASE_API_KEY || '',
    gcpProjectId: resolvedProjectId,
    gcsBucketName: resolveGcsBucketName(env.GCS_BUCKET_NAME, applet.storageBucket, warnings),
    firestoreDatabaseId: resolvedFirestoreDatabaseId,
    transcoderLocation: resolvedTranscoderLocation,

    // Optional external Edge CDN origin (e.g. https://cdn.viostreaming.app via Cloudflare / Cloud CDN / Bunny)
    cdnBaseUrl: normalizeCdnBaseUrl(env.CDN_BASE_URL),
    edgeCacheMaxMb: Math.max(8, Math.min(256, parseInt(env.EDGE_CACHE_MAX_MB || '64', 10) || 64)),

    playbackTokenSecret: playbackSecretResolution.secret,
    hasPersistentPlaybackSecret: playbackSecretResolution.hasPersistentSecret,
    playbackSecretError: playbackSecretResolution.error || null,

    // Max upload sizes (aligned with storage.rules and server/storageService.ts: 500 MB video / 5 MB image)
    maxVideoUploadBytes: parseInt(env.MAX_VIDEO_UPLOAD_BYTES || String(500 * 1024 * 1024), 10), // 500 MiB
    maxImageUploadBytes: parseInt(env.MAX_IMAGE_UPLOAD_BYTES || String(5 * 1024 * 1024), 10), // 5 MiB

    // Public app origin (used alongside CORS_ALLOWED_ORIGINS)
    appUrl: (env.APP_URL || '').trim(),

    // Firebase App Check backend enforcement: 'off' | 'audit' | 'strict'
    appCheckEnforcement: appCheckResolution.mode,
    appCheckEnforcementValid: appCheckResolution.valid,
    recaptchaSiteKey: (env.VITE_FIREBASE_APP_CHECK_SITE_KEY || applet.recaptchaSiteKey || '').trim(),

    // Firebase ID token revocation checks (requires roles/firebaseauth.viewer IAM on runtime SA)
    checkRevokedTokens: (env.FIREBASE_CHECK_REVOKED_TOKENS || '').trim().toLowerCase() === 'true',

    // Allowed CORS origins (comma-separated in CORS_ALLOWED_ORIGINS; wildcard '*' is rejected)
    corsAllowedOrigins,
    configWarnings: warnings,
  };
}

const appletConfig = loadFirebaseAppletConfig();
export const serverConfig = resolveServerEnvironmentConfig(process.env, appletConfig);

for (const warning of serverConfig.configWarnings) {
  if (warning.includes('Security Error')) {
    console.error(warning);
  } else {
    console.warn(warning);
  }
}

