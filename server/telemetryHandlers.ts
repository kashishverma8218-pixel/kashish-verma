import os from 'os';
import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { serverConfig } from './config';
import {
  AuthenticatedRequest,
  checkFirestoreAdminHealth,
  extractBearerToken,
  resolveVerifiedAdminEligibility,
} from './firebaseAdmin';
import { checkBucketHealth } from './storageService';
import { checkTranscoderApiHealth } from './transcoderService';
import { originEdgeCache } from './cdnService';
import { sanitizeLogError } from './securityHelpers';

export interface RuntimeTelemetryCounters {
  inFlightStreams: number;
  totalStreamsServed: number;
  apiLatencySampleCount: number;
  apiLatencyTotalMs: number;
}

export interface TelemetryRouteDependencies {
  checkBucketHealthFn?: typeof checkBucketHealth;
  checkTranscoderApiHealthFn?: typeof checkTranscoderApiHealth;
  checkFirestoreAdminHealthFn?: typeof checkFirestoreAdminHealth;
  isAdminsCollectionMemberFn?: (uid: string) => Promise<boolean>;
  runtimeTelemetry?: RuntimeTelemetryCounters;
  config?: Pick<
    typeof serverConfig,
    | 'nodeEnv'
    | 'isCloudRun'
    | 'transcoderLocation'
    | 'cdnBaseUrl'
    | 'hasPersistentPlaybackSecret'
  >;
}

export function createApiGeneralLimiter() {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) =>
      req.path === '/health' ||
      req.path.startsWith('/media/') ||
      req.path.startsWith('/stream/'),
    message: {
      error: 'Too many API requests. Please slow down and try again shortly.',
      code: 'RATE_LIMITED',
    },
  });
}

export function createHealthHandler(deps: TelemetryRouteDependencies = {}) {
  const checkBucket = deps.checkBucketHealthFn ?? checkBucketHealth;
  const checkTranscoder = deps.checkTranscoderApiHealthFn ?? checkTranscoderApiHealth;
  const checkFirestore = deps.checkFirestoreAdminHealthFn ?? checkFirestoreAdminHealth;
  const cfg = deps.config ?? serverConfig;

  return async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const [bucketHealth, transcoderHealth, firestoreAdminHealth] = await Promise.all([
        checkBucket(),
        checkTranscoder(),
        checkFirestore(),
      ]);

      const playbackReady = cfg.nodeEnv !== 'production' || cfg.hasPersistentPlaybackSecret;
      const ready =
        bucketHealth.accessible &&
        transcoderHealth.accessible &&
        playbackReady;

      return res.status(200).json({
        status: ready ? 'online' : 'degraded',
        service: 'VIO Streaming Cloud Run Media Server',
        runtime: cfg.isCloudRun ? 'google-cloud-run' : 'node-server',
        adaptiveBitrateSupported: true,
        hlsProtocolVersion: 7,
        readiness: {
          storageReady: Boolean(bucketHealth.accessible),
          transcoderReady: Boolean(transcoderHealth.accessible),
          firestoreReady: Boolean(firestoreAdminHealth.accessible),
          playbackReady: Boolean(playbackReady),
        },
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[health] Health check failed:', sanitizeLogError(err));
      return res.status(503).json({
        status: 'offline',
        error: 'Backend health check failed.',
        code: 'HEALTH_CHECK_ERROR',
      });
    }
  };
}

export function createInfrastructureStatusHandler(deps: TelemetryRouteDependencies = {}) {
  const checkBucket = deps.checkBucketHealthFn ?? checkBucketHealth;
  const checkTranscoder = deps.checkTranscoderApiHealthFn ?? checkTranscoderApiHealth;
  const checkFirestore = deps.checkFirestoreAdminHealthFn ?? checkFirestoreAdminHealth;
  const cfg = deps.config ?? serverConfig;
  const telemetry = deps.runtimeTelemetry ?? {
    inFlightStreams: 0,
    totalStreamsServed: 0,
    apiLatencySampleCount: 0,
    apiLatencyTotalMs: 0,
  };

  return async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const user = req.user;
    if (!user?.uid) {
      return res.status(401).json({
        error: 'Authentication required to access infrastructure telemetry.',
        code: 'AUTH_REQUIRED',
      });
    }

    try {
      const adminEligibility = await resolveVerifiedAdminEligibility(
        user,
        extractBearerToken(req),
        deps.isAdminsCollectionMemberFn
          ? { isAdminsCollectionMemberFn: deps.isAdminsCollectionMemberFn }
          : undefined
      );
      const isAdmin = adminEligibility.isAdmin;

      const [bucketHealth, transcoderHealth, firestoreAdminHealth] = await Promise.all([
        checkBucket(),
        checkTranscoder(),
        checkFirestore(),
      ]);

      const operationalStatus =
        bucketHealth.accessible && transcoderHealth.accessible ? 'operational' : 'degraded';
      const hasCustomCdn = Boolean(cfg.cdnBaseUrl);
      const cachePolicies = {
        hlsSegments: 'public, max-age=31536000, immutable',
        hlsManifests: 'public, max-age=60, s-maxage=300',
        publicAssets: 'public, max-age=86400, s-maxage=604800',
        privateMedia: 'private, no-store (CDN bypassed)',
      };

      if (!isAdmin) {
        return res.json({
          status: operationalStatus,
          accessLevel: 'authenticated',
          redacted: true,
          region: cfg.transcoderLocation,
          cloudProvider: 'Google Cloud Platform',
          cdnGlobalDelivery: {
            network: hasCustomCdn
              ? 'Edge CDN + Origin Shield'
              : 'Vio Origin Edge Cache (CDN-Ready)',
            mode: hasCustomCdn ? 'cdn-origin-shield' : 'origin-edge-cache',
            edgeCacheEnabled: true,
            cachePolicies,
            sslTlsVersion: 'TLS 1.3',
          },
          cloudStorageAndHls: {
            storageType: 'Managed Cloud Storage',
            bucketAccessible: bucketHealth.accessible,
            firestoreAdminAccessible: firestoreAdminHealth.accessible,
            hlsTranscoding: {
              engine: 'Google Cloud Transcoder API (v1)',
              apiAccessible: transcoderHealth.accessible,
              supportedResolutions: ['1080p HD', '720p HD', '480p', '360p'],
              segmentDurationSeconds: 4.0,
              manifestType: 'HLS (master.m3u8)',
              audioCodec: 'AAC-LC 128kbps Stereo',
            },
          },
        });
      }

      const memUsage = process.memoryUsage();
      const totalMem = os.totalmem() || 1;
      const memPct = ((memUsage.rss / totalMem) * 100).toFixed(1);
      const load1m = os.loadavg()[0] || 0;
      const cpuCount = os.cpus().length || 1;
      const cpuPct = Math.min(100, Math.round((load1m / cpuCount) * 1000) / 10).toFixed(1);

      const cacheStats = originEdgeCache.getStats();
      const detectedProvider = cacheStats.lastDetectedUpstreamCdn;
      const hitRatioLabel =
        cacheStats.hitRatioPct !== null
          ? `${cacheStats.hitRatioPct}% (${cacheStats.hits}/${cacheStats.hits + cacheStats.misses} edge hits)`
          : hasCustomCdn || detectedProvider
          ? 'Edge CDN Ready (Warming)'
          : bucketHealth.accessible
          ? 'Origin Edge Cache Ready (Warming)'
          : 'Unavailable';

      return res.json({
        status: operationalStatus,
        accessLevel: 'admin',
        redacted: false,
        environment: cfg.nodeEnv,
        region: cfg.transcoderLocation,
        cloudProvider: 'Google Cloud Platform (Cloud Run · GCS · Cloud Transcoder API)',
        autoScaleServers: {
          activeInstances: 1,
          minInstances: 0,
          maxInstances: 100,
          avgCpuUtilization: `${cpuPct}%`,
          avgMemoryUtilization: `${memPct}%`,
          autoScalingPolicy: 'Google Cloud Run request-based autoscaling',
          regions: [cfg.transcoderLocation],
        },
        cdnGlobalDelivery: {
          network: hasCustomCdn
            ? `Edge CDN (${new URL(cfg.cdnBaseUrl).hostname}) + Origin Shield`
            : detectedProvider
            ? `${detectedProvider} + Origin Edge Cache`
            : 'Vio Origin Edge Cache (CDN-Ready)',
          mode: hasCustomCdn ? 'cdn-origin-shield' : 'origin-edge-cache',
          cdnBaseUrl: cfg.cdnBaseUrl || null,
          edgeCacheEnabled: true,
          edgeLocations: hasCustomCdn || detectedProvider ? 'Global Edge PoPs' : 1,
          globalCacheHitRatio: hitRatioLabel,
          edgeCacheHits: cacheStats.hits,
          edgeCacheMisses: cacheStats.misses,
          edgeCacheBypasses: cacheStats.bypasses,
          edgeCacheEntries: cacheStats.entries,
          edgeCacheSizeMb: cacheStats.sizeMb,
          edgeCacheMaxMb: cacheStats.maxMb,
          bytesServedFromCache: cacheStats.bytesServedFromCache,
          upstreamCdnHits: cacheStats.upstreamCdnHits,
          detectedUpstreamCdn: detectedProvider,
          cachePolicies,
          averageLatencyMs:
            telemetry.apiLatencySampleCount > 0
              ? Math.round(telemetry.apiLatencyTotalMs / telemetry.apiLatencySampleCount)
              : 0,
          totalStreamsServed: telemetry.totalStreamsServed,
          activeStreamsServed: telemetry.inFlightStreams,
          sslTlsVersion: 'TLS 1.3',
        },
        cloudStorageAndHls: {
          storageType: 'Google Cloud Storage (Firebase Storage Bucket)',
          bucketName: bucketHealth.bucketName || 'unconfigured',
          bucketAccessible: bucketHealth.accessible,
          bucketError: bucketHealth.error || null,
          redundancy: bucketHealth.location || 'Regional / Multi-Region',
          firestoreAdminAccessible: firestoreAdminHealth.accessible,
          firestoreAdminMode: firestoreAdminHealth.mode,
          firestoreAdminError: firestoreAdminHealth.error || null,
          hlsTranscoding: {
            engine: 'Google Cloud Transcoder API (v1)',
            apiAccessible: transcoderHealth.accessible,
            apiError: transcoderHealth.error || null,
            supportedResolutions: ['1080p HD', '720p HD', '480p', '360p'],
            segmentDurationSeconds: 4.0,
            manifestType: 'HLS (master.m3u8)',
            audioCodec: 'AAC-LC 128kbps Stereo',
          },
        },
      });
    } catch (err) {
      console.error('[infrastructure/status] Telemetry probe failed:', sanitizeLogError(err));
      return res.status(503).json({
        status: 'offline',
        error: 'Infrastructure telemetry probe failed.',
        code: 'INFRASTRUCTURE_STATUS_ERROR',
      });
    }
  };
}
