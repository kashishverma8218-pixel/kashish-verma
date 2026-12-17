import React, { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Server,
  Globe2,
  HardDrive,
  Cpu,
  Layers,
  RefreshCw,
  X,
  Activity,
  ShieldCheck,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { auth, getOptionalAppCheckToken } from '../firebase';
import { ApiRequestError, fetchJsonWithTimeout } from '../config/apiConfig';

interface CloudInfrastructureModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface InfraStatus {
  status: string;
  accessLevel?: 'admin' | 'authenticated';
  redacted?: boolean;
  region?: string;
  autoScaleServers?: {
    activeInstances?: number;
    minInstances?: number;
    maxInstances?: number;
    avgCpuUtilization?: string;
    avgMemoryUtilization?: string;
    autoScalingPolicy?: string;
    regions?: string[];
  };
  cdnGlobalDelivery?: {
    network?: string;
    mode?: string;
    cdnBaseUrl?: string | null;
    edgeCacheEnabled?: boolean;
    edgeLocations?: number | string;
    globalCacheHitRatio?: string;
    edgeCacheHits?: number;
    edgeCacheMisses?: number;
    edgeCacheEntries?: number;
    edgeCacheSizeMb?: number;
    edgeCacheMaxMb?: number;
    detectedUpstreamCdn?: string | null;
    cachePolicies?: {
      hlsSegments?: string;
      hlsManifests?: string;
      publicAssets?: string;
      privateMedia?: string;
    };
    averageLatencyMs?: number;
    sslTlsVersion?: string;
  };
  cloudStorageAndHls?: {
    storageType?: string;
    bucketName?: string;
    bucketAccessible?: boolean;
    bucketError?: string | null;
    redundancy?: string;
    hlsTranscoding?: {
      engine?: string;
      apiAccessible?: boolean;
      apiError?: string | null;
      supportedResolutions?: string[];
      segmentDurationSeconds?: number;
      manifestType?: string;
      audioCodec?: string;
    };
  };
}

export const CloudInfrastructureModal: React.FC<CloudInfrastructureModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [data, setData] = useState<InfraStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [pingLatency, setPingLatency] = useState<number | null>(null);
  const [testingPing, setTestingPing] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<User | null>(() => auth.currentUser);
  const [authResolved, setAuthResolved] = useState<boolean>(Boolean(auth.currentUser));
  const activeControllerRef = useRef<AbortController | null>(null);
  const pingControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthResolved(true);
    });
    return () => unsub();
  }, []);

  const fetchStatus = useCallback(async () => {
    const activeUser = auth.currentUser || currentUser;
    if (!activeUser) {
      activeControllerRef.current?.abort();
      setData(null);
      setPingLatency(null);
      setErrorMsg(null);
      setAuthRequired(authResolved);
      setLoading(!authResolved);
      return;
    }

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setErrorMsg(null);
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

      const { data: json, latencyMs } = await fetchJsonWithTimeout<InfraStatus>(
        '/api/infrastructure/status',
        {
          signal: controller.signal,
          headers: authHeaders,
          timeoutMs: 10_000,
          fallbackLabel: 'Infrastructure Status (/api/infrastructure/status)',
        }
      );
      if (seq !== requestSeqRef.current) return;
      if (!json || typeof json.status !== 'string') {
        throw new Error('Infrastructure status returned an invalid JSON payload.');
      }
      setData(json);
      setPingLatency(latencyMs);
      setAuthRequired(false);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (seq !== requestSeqRef.current) return;
      setData(null);
      setPingLatency(null);
      if (err instanceof ApiRequestError && (err.statusCode === 401 || err.statusCode === 403)) {
        setAuthRequired(true);
      }
      setErrorMsg(err?.message || 'Unable to reach Cloud Infrastructure status service.');
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [currentUser, authResolved]);

  useEffect(() => {
    if (!isOpen) return;
    void fetchStatus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      activeControllerRef.current?.abort();
      pingControllerRef.current?.abort();
    };
  }, [isOpen, onClose, fetchStatus]);

  const testEdgePing = async () => {
    pingControllerRef.current?.abort();
    const controller = new AbortController();
    pingControllerRef.current = controller;
    setTestingPing(true);
    try {
      const { data: healthJson, latencyMs } = await fetchJsonWithTimeout<{ status?: string }>(
        '/api/health',
        {
          signal: controller.signal,
          timeoutMs: 10_000,
          fallbackLabel: 'Backend Health Check (/api/health)',
        }
      );
      if (controller.signal.aborted) return;
      if (!healthJson || typeof healthJson.status !== 'string') {
        throw new Error('Health endpoint returned an invalid payload.');
      }
      setPingLatency(latencyMs);
      setErrorMsg(null);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setPingLatency(null);
      setErrorMsg(err?.message || 'Backend health ping failed.');
    } finally {
      if (!controller.signal.aborted) {
        setTestingPing(false);
      }
    }
  };

  if (!isOpen) return null;

  const regions = data?.autoScaleServers?.regions || (data?.region ? [data.region] : []);
  const resolutions = data?.cloudStorageAndHls?.hlsTranscoding?.supportedResolutions || [];
  const normalizedModalStatus = (data?.status || '').toLowerCase();
  const isHealthyOperational =
    Boolean(data && !errorMsg) &&
    (normalizedModalStatus === 'operational' || normalizedModalStatus === 'online');
  const bucketAccessible = Boolean(data?.cloudStorageAndHls?.bucketAccessible);
  const transcoderAccessible = Boolean(data?.cloudStorageAndHls?.hlsTranscoding?.apiAccessible);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl max-h-[90vh] flex flex-col rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] text-[var(--ink)] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--ink-faint)] bg-[var(--bg)]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#155EEF] via-[#713BFF] to-[#00CFE8] text-white shadow-md">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[var(--ink)]">
                  Cloud Infrastructure & Delivery Status
                </h3>
                {loading && !data ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8] border border-[#155EEF]/25">
                    Checking...
                  </span>
                ) : authRequired && !data ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/25">
                    <Lock className="h-3 w-3" />
                    Sign In Required
                  </span>
                ) : errorMsg || !data ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20">
                    Offline
                  </span>
                ) : isHealthyOperational ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    {data.status}
                  </span>
                ) : (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/25">
                    <AlertTriangle className="h-3 w-3" />
                    {data.status}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--ink-medium)]">
                Live backend API, Cloud Storage bucket & HLS transcoding configuration
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Cloud Infrastructure Modal"
            className="p-2 rounded-full text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {authRequired && !data ? (
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-6 text-center space-y-3">
              <Lock className="h-8 w-8 text-amber-500 mx-auto" />
              <h4 className="text-sm font-bold text-[var(--ink)]">
                Sign In Required for Infrastructure Telemetry
              </h4>
              <p className="text-xs text-[var(--ink-medium)] max-w-md mx-auto">
                {errorMsg ||
                  'Detailed backend infrastructure telemetry requires Firebase Authentication. Sign in to view authenticated status, or test basic backend reachability below.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={testEdgePing}
                  disabled={testingPing}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#155EEF] px-4 py-2 text-xs font-bold text-white hover:bg-[#0F4ACC] disabled:opacity-60 cursor-pointer"
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>
                    {testingPing
                      ? 'Testing...'
                      : pingLatency !== null
                      ? `Backend Reachable (${pingLatency}ms)`
                      : 'Test Health Ping'}
                  </span>
                </button>
              </div>
            </div>
          ) : errorMsg ? (
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 p-6 text-center space-y-3">
              <AlertTriangle className="h-8 w-8 text-rose-500 mx-auto" />
              <h4 className="text-sm font-bold text-[var(--ink)]">
                Infrastructure Telemetry Offline
              </h4>
              <p className="text-xs text-[var(--ink-medium)] max-w-md mx-auto">
                {errorMsg}
              </p>
              <button
                type="button"
                onClick={fetchStatus}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#155EEF] px-4 py-2 text-xs font-bold text-white hover:bg-[#0F4ACC] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Status Check</span>
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                  <div className="flex items-center justify-between text-[var(--ink-medium)] mb-1">
                    <span className="text-[11px] font-medium">Compute Region</span>
                    <Cpu className="h-3.5 w-3.5 text-[#713BFF]" />
                  </div>
                  <div className="text-base font-bold text-[var(--ink)] truncate">
                    {data?.region || regions[0] || '—'}
                  </div>
                  <span className="text-[10px] text-[var(--ink-medium)]">
                    {data?.autoScaleServers?.activeInstances
                      ? `${data.autoScaleServers.activeInstances} active instance(s)`
                      : 'Managed runtime'}
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                  <div className="flex items-center justify-between text-[var(--ink-medium)] mb-1">
                    <span className="text-[11px] font-medium">Delivery Network</span>
                    <Globe2 className="h-3.5 w-3.5 text-[#00CFE8]" />
                  </div>
                  <div className="text-base font-bold text-[var(--ink)] truncate">
                    {data?.cdnGlobalDelivery?.network || 'Direct Cloud Run'}
                  </div>
                  <span className="text-[10px] text-[#00CFE8] font-semibold">
                    {data?.cdnGlobalDelivery?.sslTlsVersion || 'HTTPS / TLS'}
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                  <div className="flex items-center justify-between text-[var(--ink-medium)] mb-1">
                    <span className="text-[11px] font-medium">API Latency</span>
                    <Activity className="h-3.5 w-3.5 text-amber-500" />
                  </div>
                  <div className="text-xl font-bold text-[var(--ink)]">
                    {pingLatency !== null ? `${pingLatency}` : '—'}{' '}
                    {pingLatency !== null && (
                      <span className="text-[11px] font-normal text-[var(--ink-medium)]">ms</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={testEdgePing}
                    disabled={testingPing}
                    className="text-[10px] text-[#155EEF] dark:text-[#00CFE8] font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    {testingPing ? <RefreshCw className="h-2.5 w-2.5 animate-spin" /> : null}
                    {testingPing ? 'Testing...' : 'Test live ping'}
                  </button>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                  <div className="flex items-center justify-between text-[var(--ink-medium)] mb-1">
                    <span className="text-[11px] font-medium">HLS Ladder</span>
                    <Layers className="h-3.5 w-3.5 text-[#713BFF]" />
                  </div>
                  <div className="text-xl font-bold text-[var(--ink)]">
                    {resolutions.length || '—'}{' '}
                    <span className="text-[11px] font-normal text-[var(--ink-medium)]">Tiers</span>
                  </div>
                  <span className="text-[10px] text-[var(--ink-medium)] truncate block">
                    {data?.cloudStorageAndHls?.hlsTranscoding?.manifestType || 'HLS m3u8'}
                  </span>
                </div>
              </div>

              {regions.length > 0 && (
                <div className="rounded-2xl border border-[var(--ink-faint)] p-4 bg-[var(--bg)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                        Active Deployment Regions
                      </h4>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {regions.map((reg, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          <span className="font-medium text-[var(--ink)]">{reg}</span>
                        </div>
                        <span className="text-[10px] text-[var(--ink-medium)] font-mono">Connected</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-[var(--ink-faint)] p-4 bg-[var(--bg)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-[#713BFF]" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                      Cloud Storage & Transcoding Configuration
                    </h4>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-medium)]">
                      <span>Media Bucket</span>
                      <span
                        className={`font-semibold ${
                          bucketAccessible ? 'text-emerald-500' : 'text-amber-500'
                        }`}
                      >
                        {bucketAccessible ? 'Accessible' : 'Unavailable'}
                      </span>
                    </div>
                    <div className="font-mono font-bold text-[var(--ink)] mt-0.5 truncate">
                      {data?.cloudStorageAndHls?.bucketName ||
                        (data?.redacted ? 'Protected (Admin only)' : '—')}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-medium)]">
                      <span>Transcoder Engine</span>
                      <span
                        className={`font-semibold ${
                          transcoderAccessible ? 'text-emerald-500' : 'text-amber-500'
                        }`}
                      >
                        {transcoderAccessible ? 'Ready' : 'API Disabled'}
                      </span>
                    </div>
                    <div className="font-bold text-[var(--ink)] mt-0.5 truncate">
                      {data?.cloudStorageAndHls?.hlsTranscoding?.engine || 'Google Cloud Transcoder'}
                    </div>
                  </div>
                </div>

                {resolutions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {resolutions.map((resLabel) => (
                      <span
                        key={resLabel}
                        className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--ink-faint)] text-[11px] font-mono font-semibold text-[var(--ink)]"
                      >
                        {resLabel}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[var(--ink-faint)] p-4 bg-[var(--bg)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe2 className="h-4 w-4 text-[#00CFE8]" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                      CDN & Origin Edge Cache
                    </h4>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#00CFE8]/10 text-[#00CFE8] border border-[#00CFE8]/25">
                    {data?.cdnGlobalDelivery?.cdnBaseUrl
                      ? 'External CDN + Origin Shield'
                      : 'Origin Edge Cache Active'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                    <div className="text-[11px] text-[var(--ink-medium)]">Cache Hit Ratio</div>
                    <div className="font-mono font-bold text-[var(--ink)] mt-0.5 truncate">
                      {data?.redacted
                        ? 'Admin Diagnostics Only'
                        : data?.cdnGlobalDelivery?.globalCacheHitRatio || 'Warming'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                    <div className="text-[11px] text-[var(--ink-medium)]">Edge RAM Cache</div>
                    <div className="font-mono font-bold text-[var(--ink)] mt-0.5">
                      {data?.redacted
                        ? 'Redacted (Admin only)'
                        : `${data?.cdnGlobalDelivery?.edgeCacheEntries ?? 0} objects · ${
                            data?.cdnGlobalDelivery?.edgeCacheSizeMb ?? 0
                          }/${data?.cdnGlobalDelivery?.edgeCacheMaxMb ?? 64} MB`}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                    <div className="text-[11px] text-[var(--ink-medium)]">CDN Edge Endpoint</div>
                    <div className="font-mono font-bold text-[var(--ink)] mt-0.5 truncate">
                      {data?.redacted
                        ? 'Managed Edge Delivery'
                        : data?.cdnGlobalDelivery?.cdnBaseUrl ||
                          data?.cdnGlobalDelivery?.detectedUpstreamCdn ||
                          'Origin Ready (Attach CDN_BASE_URL)'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-medium)]">HLS Segments</span>
                    <code className="font-mono text-[var(--ink)] truncate">
                      {data?.cdnGlobalDelivery?.cachePolicies?.hlsSegments || 'public, max-age=31536000, immutable'}
                    </code>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] flex items-center justify-between gap-2">
                    <span className="text-[var(--ink-medium)]">Private Media</span>
                    <code className="font-mono text-[var(--ink)] truncate">
                      {data?.cdnGlobalDelivery?.cachePolicies?.privateMedia || 'private, no-store'}
                    </code>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-[var(--ink-faint)] bg-[var(--bg)]">
          <div className="flex items-center gap-2 text-xs text-[var(--ink-medium)]">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <span>Authenticated Media API & Signed Playback</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-[var(--ink)] text-[var(--bg)] font-bold text-xs hover:opacity-90 transition-opacity cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
