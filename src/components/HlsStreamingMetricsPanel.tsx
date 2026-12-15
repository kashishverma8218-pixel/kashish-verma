import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import { VideoItem } from '../types/video';
import { resolveApiUrl } from '../config/apiConfig';

interface HlsStreamingMetricsPanelProps {
  videos?: VideoItem[];
  className?: string;
}

interface LiveInfraSnapshot {
  status?: string;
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
    hlsTranscoding?: {
      engine?: string;
      segmentDurationSeconds?: number;
      manifestType?: string;
    };
  };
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
  const [probeLatencyMs, setProbeLatencyMs] = useState<number | null>(null);
  const [infra, setInfra] = useState<LiveInfraSnapshot | null>(null);

  useEffect(() => {
    if (!selectedVideoId && videos[0]?.id) {
      setSelectedVideoId(videos[0].id);
    } else if (selectedVideoId && videos.length > 0 && !videos.some((v) => v.id === selectedVideoId)) {
      setSelectedVideoId(videos[0].id);
    }
  }, [videos, selectedVideoId]);

  const fetchLiveStats = useCallback(async () => {
    const start = performance.now();
    try {
      const res = await fetch(resolveApiUrl('/api/infrastructure/status'));
      const elapsed = Math.round(performance.now() - start);
      if (!res.ok) {
        throw new Error(`Status service returned HTTP ${res.status}`);
      }
      const json = (await res.json()) as LiveInfraSnapshot;
      setInfra(json);
      setProbeLatencyMs(elapsed);
      setStatusError(null);
      setLastRefreshed(new Date());
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to reach streaming infrastructure telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveStats();
    if (!isLiveMonitoring) return;
    const timer = window.setInterval(fetchLiveStats, 15000);
    return () => clearInterval(timer);
  }, [isLiveMonitoring, fetchLiveStats]);

  const selectedVideo = videos.find((v) => v.id === selectedVideoId) || videos[0];
  const renditions = selectedVideo?.streamQualities || [];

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
              {statusError ? (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20">
                  <AlertTriangle className="h-3 w-3" />
                  Telemetry Unavailable
                </span>
              ) : (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {loading ? 'Connecting...' : 'Live Server Feed'}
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
            onClick={() => fetchLiveStats()}
            className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg)] text-[var(--ink)] border border-[var(--ink-faint)] hover:border-[#155EEF] transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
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

      {statusError && (
        <div className="p-4 rounded-2xl border border-rose-500/25 bg-rose-500/10 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-500">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{statusError}</span>
          </div>
          <button
            type="button"
            onClick={fetchLiveStats}
            className="rounded-full bg-rose-500 px-3.5 py-1.5 text-white font-bold text-xs cursor-pointer"
          >
            Retry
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
              {probeLatencyMs !== null ? `${probeLatencyMs}ms` : '—'}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)]">
            {infra?.region ? `Region: ${infra.region}` : 'Awaiting server response'}
          </p>
        </div>

        <div className="p-5 rounded-3xl border border-[var(--ink-faint)] bg-[var(--surface)] shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)]">Service Status</span>
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-[var(--ink)] uppercase font-mono">
              {infra?.status || (statusError ? 'Offline' : '—')}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)] truncate">
            {infra?.cloudStorageAndHls?.bucketName || 'Storage bucket status unavailable'}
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
            <Zap className="h-4 w-4 text-amber-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-black text-[var(--ink)] font-mono">
              {renditions.length} {renditions.length === 1 ? 'Stream' : 'Tiers'}
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-[var(--ink-medium)] truncate">
            {infra?.cloudStorageAndHls?.hlsTranscoding?.manifestType || 'HLS (m3u8) / Direct Source'}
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
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            <span>
              {infra?.cdnGlobalDelivery?.network
                ? `${infra.cdnGlobalDelivery.network} · ${infra.cdnGlobalDelivery.globalCacheHitRatio || 'Warming'}`
                : 'Closed-GOP HLS segmentation & Edge-cached Cloud Storage range streaming'}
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
