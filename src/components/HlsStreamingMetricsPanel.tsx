import React, { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Activity,
  Signal,
  Layers,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Zap,
  Radio,
  Film,
  Lock,
} from 'lucide-react';
import { auth, getOptionalAppCheckToken } from '../firebase';
import { VideoItem } from '../types/video';
import { ApiRequestError, fetchJsonWithTimeout } from '../config/apiConfig';

interface HlsStreamingMetricsPanelProps {
  videos?: VideoItem[];
  className?: string;
}

interface LiveInfraSnapshot {
  status?: string;
  accessLevel?: 'admin' | 'authenticated';
  redacted?: boolean;
  region?: string;
  autoScaleServers?: {
    activeInstances?: number;
    avgCpuUtilization?: string;
    avgMemoryUtilization?: string;
  };
  cdnGlobalDelivery?: {
    network?: string;
    cdnBaseUrl?: string | null;
    globalCacheHitRatio?: string;
    edgeCacheHits?: number;
    edgeCacheMisses?: number;
    edgeCacheEntries?: number;
    averageLatencyMs?: number;
  };
  cloudStorageAndHls?: {
    bucketName?: string;
    bucketAccessible?: boolean;
    bucketError?: string | null;
    hlsTranscoding?: {
      engine?: string;
      apiAccessible?: boolean;
      apiError?: string | null;
      segmentDurationSeconds?: number;
      manifestType?: string;
    };
  };
}

interface HealthEndpointFallback {
  status?: string;
  runtime?: string;
  readiness?: {
    storageReady?: boolean;
    transcoderReady?: boolean;
  };
}

function isValidInfraSnapshot(payload: unknown): payload is LiveInfraSnapshot {
  if (!payload || typeof payload !== 'object') return false;
  const candidate = payload as Record<string, unknown>;
  return (
    typeof candidate.status === 'string' &&
    ('cloudStorageAndHls' in candidate || 'region' in candidate || 'cdnGlobalDelivery' in candidate)
  );
}

export const HlsStreamingMetricsPanel: React.FC<HlsStreamingMetricsPanelProps> = ({
  videos = [],
  className = '',
}) => {
  const [selectedVideoId, setSelectedVideoId] = useState<string>(videos[0]?.id || '');
  const [isLiveMonitoring, setIsLiveMonitoring] = useState<boolean>(true);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [probeLatencyMs, setProbeLatencyMs] = useState<number | null>(null);
  const [infra, setInfra] = useState<LiveInfraSnapshot | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(() => auth.currentUser);
  const [authResolved, setAuthResolved] = useState<boolean>(Boolean(auth.currentUser));

  const activeControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthResolved(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!selectedVideoId && videos[0]?.id) {
      setSelectedVideoId(videos[0].id);
    } else if (selectedVideoId && videos.length > 0 && !videos.some((v) => v.id === selectedVideoId)) {
      setSelectedVideoId(videos[0].id);
    }
  }, [videos, selectedVideoId]);

  const fetchLiveStats = useCallback(async () => {
    const activeUser = auth.currentUser || currentUser;
    if (!activeUser) {
      activeControllerRef.current?.abort();
      setInfra(null);
      setProbeLatencyMs(null);
      setStatusError(null);
      setAuthRequired(authResolved);
      setLoading(!authResolved);
      return;
    }

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setAuthRequired(false);

    try {
      const [idToken, appCheckToken] = await Promise.all([
        activeUser.getIdToken(),
        getOptionalAppCheckToken(),
      ]);
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;

      const authHeaders: Record<string, string> = {
        Authorization: `Bearer ${idToken}`,
      };
      if (appCheckToken) {
        authHeaders['X-Firebase-AppCheck'] = appCheckToken;
      }

      let snapshot: LiveInfraSnapshot | null = null;
      let measuredLatency = 0;

      try {
        const result = await fetchJsonWithTimeout<LiveInfraSnapshot>('/api/infrastructure/status', {
          signal: controller.signal,
          headers: authHeaders,
          timeoutMs: 10_000,
          fallbackLabel: 'HLS Infrastructure Telemetry (/api/infrastructure/status)',
        });
        if (!isValidInfraSnapshot(result.data)) {
          throw new ApiRequestError(
            'Infrastructure telemetry endpoint returned an unexpected JSON payload.',
            { code: 'INVALID_TELEMETRY_PAYLOAD', statusCode: result.statusCode }
          );
        }
        snapshot = result.data;
        measuredLatency = result.latencyMs;
      } catch (primaryErr: any) {
        if (primaryErr?.name === 'AbortError' && controller.signal.aborted && !primaryErr?.isTimeout) {
          return;
        }
        if (
          primaryErr instanceof ApiRequestError &&
          (primaryErr.statusCode === 401 || primaryErr.statusCode === 403)
        ) {
          if (seq !== requestSeqRef.current) return;
          setInfra(null);
          setProbeLatencyMs(null);
          setAuthRequired(true);
          setStatusError(
            primaryErr.message || 'Sign in with a verified account to view infrastructure telemetry.'
          );
          return;
        }
        const shouldProbeHealthFallback =
          primaryErr instanceof ApiRequestError &&
          (primaryErr.statusCode === 404 || primaryErr.code === 'API_NOT_FOUND');

        if (!shouldProbeHealthFallback) {
          throw primaryErr;
        }

        const healthRes = await fetchJsonWithTimeout<HealthEndpointFallback>('/api/health', {
          signal: controller.signal,
          timeoutMs: 10_000,
          fallbackLabel: 'Backend Health Check (/api/health)',
        });
        if (!healthRes.data || typeof healthRes.data.status !== 'string') {
          throw primaryErr;
        }

        snapshot = {
          status: healthRes.data.status,
          redacted: true,
          region: 'cloud-run',
          cloudStorageAndHls: {
            bucketAccessible: Boolean(healthRes.data.readiness?.storageReady),
            hlsTranscoding: {
              engine: 'Google Cloud Transcoder API (v1)',
              apiAccessible: Boolean(healthRes.data.readiness?.transcoderReady),
              manifestType: 'HLS (master.m3u8)',
            },
          },
        };
        measuredLatency = healthRes.latencyMs;
      }

      if (seq !== requestSeqRef.current) return;

      setInfra(snapshot);
      setProbeLatencyMs(measuredLatency);
      setStatusError(null);
      setAuthRequired(false);
      setLastRefreshed(new Date());
    } catch (err: any) {
      if (err?.name === 'AbortError' && !(err instanceof ApiRequestError)) {
        return;
      }
      if (seq !== requestSeqRef.current) return;

      setInfra(null);
      setProbeLatencyMs(null);
      setStatusError(err?.message || 'Unable to reach streaming infrastructure telemetry.');
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [currentUser, authResolved]);

  useEffect(() => {
    void fetchLiveStats();
    return () => {
      activeControllerRef.current?.abort();
    };
  }, [fetchLiveStats]);

  useEffect(() => {
    if (!isLiveMonitoring) return;
    const timer = window.setInterval(() => {
      void fetchLiveStats();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [isLiveMonitoring, fetchLiveStats]);

  const selectedVideo = videos.find((v) => v.id === selectedVideoId) || videos[0];
  const renditions = selectedVideo?.streamQualities || [];

  const hasLiveResponse = Boolean(infra && !statusError);
  const normalizedStatus = (infra?.status || '').toLowerCase();
  const isExplicitOffline = normalizedStatus === 'offline';
  const isHealthyOperational =
    hasLiveResponse && (normalizedStatus === 'operational' || normalizedStatus === 'online');
  const isDegraded = hasLiveResponse && !isHealthyOperational && !isExplicitOffline;
  const transcoderAccessible = Boolean(infra?.cloudStorageAndHls?.hlsTranscoding?.apiAccessible);
  const bucketAccessible = Boolean(infra?.cloudStorageAndHls?.bucketAccessible);

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#155EEF] text-white shadow-md">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-[var(--ink)]">
                HLS Streaming & Transcoding Status
              </h3>
              {loading && !hasLiveResponse ? (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8] border border-[#155EEF]/25">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Connecting...
                </span>
              ) : authRequired && !hasLiveResponse ? (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/25">
                  <Lock className="h-3 w-3" />
                  Sign In Required
                </span>
              ) : statusError || !hasLiveResponse || isExplicitOffline ? (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20">
                  <AlertTriangle className="h-3 w-3" />
                  Telemetry Unavailable
                </span>
              ) : isHealthyOperational ? (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live Server Feed
                </span>
              ) : (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/25">
                  <AlertTriangle className="h-3 w-3" />
                  Backend Connected · Degraded
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--ink-medium)]">
              Live backend service status, transcoder job state, and real rendition metadata for your catalog
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {videos.length > 0 && (
            <div className="relative">
              <select
                value={selectedVideoId}
                onChange={(e) => setSelectedVideoId(e.target.value)}
                aria-label="Select video for telemetry"
                className="min-h-[40px] rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] px-3 pr-8 text-base sm:text-xs font-semibold text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[#155EEF]"
              >
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title.length > 32 ? `${v.title.slice(0, 32)}...` : v.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchLiveStats()}
            disabled={loading}
            className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg)] text-[var(--ink)] border border-[var(--ink-faint)] hover:border-[#155EEF] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsLiveMonitoring(!isLiveMonitoring)}
            className={`min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isLiveMonitoring
                ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8] border border-[#155EEF]/30'
                : 'bg-[var(--bg)] text-[var(--ink-medium)] border border-[var(--ink-faint)]'
            }`}
          >
            <Radio className={`h-3.5 w-3.5 ${isLiveMonitoring ? 'text-[#155EEF] dark:text-[#00CFE8] animate-pulse' : ''}`} />
            <span>{isLiveMonitoring ? 'Auto-Poll On' : 'Paused'}</span>
          </button>
        </div>
      </div>

      {authRequired && !statusError && !hasLiveResponse && (
        <div className="p-4 rounded-2xl border border-amber-500/25 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-600 dark:text-amber-400">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <Lock className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="break-words">
              Sign in with your Firebase account to inspect authenticated HLS and cloud storage telemetry. Full diagnostics are restricted to verified administrators.
            </span>
          </div>
        </div>
      )}

      {statusError && (
        <div className="p-4 rounded-2xl border border-rose-500/25 bg-rose-500/10 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-500">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="break-words">{statusError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchLiveStats()}
            disabled={loading}
            className="rounded-full bg-rose-500 px-3.5 py-1.5 text-white font-bold text-xs hover:bg-rose-600 disabled:opacity-60 cursor-pointer shrink-0"
          >
            {loading ? 'Retrying...' : 'Retry'}
          </button>
        </div>
      )}

      {/* Primary Live KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">API Latency</span>
            <Signal className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-[var(--ink)] font-mono">
              {hasLiveResponse && probeLatencyMs !== null ? `${probeLatencyMs}ms` : '—'}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)]">
            {hasLiveResponse && infra?.region
              ? `Region: ${infra.region}`
              : loading
              ? 'Probing backend endpoint...'
              : statusError
              ? 'Backend unreachable'
              : 'Awaiting server response'}
          </p>
        </div>

        <div className="p-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">Service Status</span>
            <ShieldCheck
              className={`h-4 w-4 ${
                isHealthyOperational
                  ? 'text-emerald-500'
                  : isDegraded
                  ? 'text-amber-500'
                  : 'text-rose-500'
              }`}
            />
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-2xl font-black uppercase font-mono ${
                isHealthyOperational
                  ? 'text-emerald-500'
                  : isDegraded
                  ? 'text-amber-500'
                  : statusError || !loading
                  ? 'text-rose-500'
                  : 'text-[var(--ink)]'
              }`}
            >
              {isHealthyOperational
                ? 'ONLINE'
                : isDegraded
                ? 'DEGRADED'
                : authRequired && !statusError
                ? 'RESTRICTED'
                : loading && !hasLiveResponse
                ? 'Connecting'
                : 'OFFLINE'}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)] truncate">
            {hasLiveResponse && !isExplicitOffline
              ? `${
                  infra?.cloudStorageAndHls?.bucketName ||
                  (infra?.redacted ? 'Managed Storage (Redacted)' : 'unconfigured')
                } · ${bucketAccessible ? 'Storage ready' : 'Bucket unavailable'}`
              : authRequired
              ? 'Authentication required for telemetry'
              : 'Storage bucket status unavailable'}
          </p>
        </div>

        <div className="p-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">Selected Video</span>
            <Film className="h-4 w-4 text-[var(--link)]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-[var(--ink)] capitalize font-mono">
              {selectedVideo?.transcodingStatus || (selectedVideo ? 'ready' : 'None')}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)] truncate">
            {selectedVideo ? selectedVideo.title : 'Upload a video to inspect its stream'}
          </p>
        </div>

        <div className="p-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">Transcoder Engine</span>
            <Zap className={`h-4 w-4 ${hasLiveResponse && transcoderAccessible ? 'text-emerald-500' : 'text-amber-500'}`} />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-[var(--ink)] font-mono">
              {!hasLiveResponse
                ? loading
                  ? 'Checking...'
                  : 'Offline'
                : transcoderAccessible
                ? `${renditions.length} ${renditions.length === 1 ? 'Stream' : 'Tiers'}`
                : 'API Disabled'}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)] truncate">
            {!hasLiveResponse
              ? 'Backend telemetry unavailable'
              : transcoderAccessible
              ? infra?.cloudStorageAndHls?.hlsTranscoding?.manifestType || 'HLS (m3u8) / Direct Source'
              : `${renditions.length} catalog ${renditions.length === 1 ? 'tier' : 'tiers'} · Cloud Transcoder disabled`}
          </p>
        </div>
      </div>

      {/* Real Video Rendition Table */}
      <div className="rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--ink-faint)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
            <h4 className="text-sm font-bold text-[var(--ink)]">
              Registered Stream Renditions
            </h4>
          </div>
          <span className="text-xs text-[var(--ink-medium)] font-mono truncate max-w-full">
            {selectedVideo?.hlsManifestUrl ? (
              <>
                Manifest: <code className="text-[var(--link)]">{selectedVideo.hlsManifestUrl}</code>
              </>
            ) : selectedVideo ? (
              `Video ID: ${selectedVideo.id}`
            ) : (
              'No video selected'
            )}
          </span>
        </div>

        {renditions.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[var(--ink-medium)]">
            {selectedVideo
              ? 'No adaptive bitrate ladder metadata has been recorded for this video yet.'
              : 'No videos in your catalog yet. Upload a video or Reel to view its stream ladder.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg)] text-[11px] font-bold uppercase tracking-wider text-[var(--ink-medium)] border-b border-[var(--ink-faint)]">
                <tr>
                  <th className="px-6 py-3">Label</th>
                  <th className="px-4 py-3">Resolution</th>
                  <th className="px-4 py-3">Bitrate</th>
                  <th className="px-4 py-3">Frame Rate</th>
                  <th className="px-6 py-3 text-right">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ink-faint)] font-mono">
                {renditions.map((tier, idx) => (
                  <tr key={`${tier.label}-${idx}`} className="hover:bg-[var(--card-hover)] transition-colors">
                    <td className="px-6 py-3.5 font-bold text-[var(--ink)]">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                        <span>{tier.label}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[var(--ink)]">{tier.resolution}</td>
                    <td className="px-4 py-3.5 text-[var(--ink)] font-semibold">
                      {tier.bitrateKbps.toLocaleString()} kbps
                    </td>
                    <td className="px-4 py-3.5 text-[var(--ink-medium)]">{tier.fps} fps</td>
                    <td className="px-6 py-3.5 text-right font-bold text-[var(--link)]">
                      {tier.isMaster ? 'Primary' : 'ABR Tier'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-6 py-3 bg-[var(--bg)] border-t border-[var(--ink-faint)] flex flex-col sm:flex-row sm:items-center justify-between text-[11px] text-[var(--ink-medium)] gap-2">
          <div className="flex items-center gap-2">
            {hasLiveResponse && bucketAccessible ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            ) : (
              <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${hasLiveResponse ? 'text-amber-500' : 'text-rose-500'}`} />
            )}
            <span>
              {isHealthyOperational && infra?.cdnGlobalDelivery?.network
                ? `${infra.cdnGlobalDelivery.network} · ${infra.cdnGlobalDelivery.globalCacheHitRatio || 'Warming'}`
                : isDegraded && infra?.cdnGlobalDelivery?.network
                ? `${infra.cdnGlobalDelivery.network} · Degraded (${infra.cdnGlobalDelivery.globalCacheHitRatio || 'Unavailable'})`
                : hasLiveResponse && !isExplicitOffline
                ? 'Backend reachable · Storage/Transcoder configuration pending'
                : 'Backend telemetry offline — waiting for valid JSON response'}
            </span>
          </div>
          <span>
            {lastRefreshed
              ? `Last checked: ${lastRefreshed.toLocaleTimeString()}`
              : 'Waiting for initial telemetry check'}
          </span>
        </div>
      </div>
    </div>
  );
};

function ShieldCheck(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
