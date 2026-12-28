import React, { useState } from 'react';
import { Tv, Film } from 'lucide-react';
import { Channel, VideoItem, PlaylistItem } from '../types/video';
import { VideoCard } from './VideoCard';
import { EmptyState } from './EmptyState';
import { formatSubscribers } from '../utils/formatters';

interface SubscriptionsViewProps {
  subscribedChannels: Channel[];
  allChannels: Channel[];
  videos: VideoItem[];
  channelsMap: Record<string, Channel>;
  onPlayVideo: (video: VideoItem) => void;
  onSelectChannel: (channelId: string) => void;
  onToggleSubscribe: (channelId: string) => void;
  onToggleWatchLater: (videoId: string) => void;
  watchLaterIds: string[];
  playlists?: PlaylistItem[];
  onAddToPlaylist?: (playlistId: string, videoId: string) => void;
}

const ChannelAvatar: React.FC<{ src?: string; name: string; sizeClass: string }> = ({
  src,
  name,
  sizeClass,
}) => {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={`${sizeClass} rounded-full overflow-hidden shrink-0 bg-[#155EEF]/15 flex items-center justify-center`}
    >
      {failed || !src ? (
        <span className="font-bold text-sm text-[var(--accent-ink)]">
          {name.charAt(0).toUpperCase()}
        </span>
      ) : (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
};

export const SubscriptionsView: React.FC<SubscriptionsViewProps> = ({
  subscribedChannels,
  allChannels,
  videos,
  channelsMap,
  onPlayVideo,
  onSelectChannel,
  onToggleSubscribe,
  onToggleWatchLater,
  watchLaterIds,
  playlists = [],
  onAddToPlaylist,
}) => {
  const [sortMode, setSortMode] = useState<'latest' | 'relevant'>('latest');
  const subscribedIds = new Set(subscribedChannels.map((c) => c.id));
  const rawSubVideos = videos.filter((v) => subscribedIds.has(v.channelId));
  const subVideos = [...rawSubVideos].sort((a, b) => {
    if (sortMode === 'relevant') {
      const scoreA = (a.views || 0) + (a.likes || 0) * 12;
      const scoreB = (b.views || 0) + (b.likes || 0) * 12;
      if (scoreB !== scoreA) return scoreB - scoreA;
    }
    const tsA = typeof a.createdAt === 'number' ? a.createdAt : 0;
    const tsB = typeof b.createdAt === 'number' ? b.createdAt : 0;
    return tsB - tsA;
  });

  if (subscribedChannels.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--surface)] border border-[var(--ink-faint)] text-[var(--ink-medium)] mx-auto mb-4">
          <Tv className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-bold text-[var(--ink)]">
          Don't miss new videos
        </h2>
        <p className="mt-2 text-sm text-[var(--ink-medium)] max-w-md mx-auto">
          Follow your favorite animation studios, VFX laboratories, and nature creators to see their latest releases here.
        </p>

        {/* Recommended channels strip */}
        <div className="mt-8 text-left">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)] mb-4">
            Recommended Channels to Follow
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {allChannels.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--ink-faint)] bg-[var(--surface)] p-3.5 shadow-xs"
              >
                <div
                  onClick={() => onSelectChannel(ch.id)}
                  className="flex items-center gap-3 min-w-0 cursor-pointer"
                >
                  <ChannelAvatar src={ch.avatar} name={ch.name} sizeClass="h-10 w-10" />
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-[var(--ink)] truncate">
                      {ch.name}
                    </h4>
                    <p className="text-[11px] text-[var(--ink-medium)]">
                      {formatSubscribers(ch.subscribersCount)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleSubscribe(ch.id)}
                  className="min-h-[40px] rounded-full bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-4 py-2 text-xs font-bold text-white shrink-0 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  Follow
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-6">
      {/* Subscribed Channels Avatar Bar */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-medium)] mb-3">
          Channels You Follow ({subscribedChannels.length})
        </h3>
        <div className="flex items-center gap-4 overflow-x-auto pb-2 scrollbar-none">
          {subscribedChannels.map((channel) => (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel.id)}
              className="group min-w-[68px] flex flex-col items-center gap-1.5 shrink-0 focus:outline-none cursor-pointer"
            >
              <div className="relative h-14 w-14 rounded-full overflow-hidden ring-2 ring-transparent group-hover:ring-[#155EEF] dark:group-hover:ring-[#00CFE8] transition-all bg-[var(--surface)]">
                <ChannelAvatar src={channel.avatar} name={channel.name} sizeClass="h-full w-full" />
              </div>
              <span className="text-xs font-medium text-[var(--ink)] truncate max-w-[80px] group-hover:text-[var(--accent-ink)] transition-colors">
                {channel.name}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Latest Uploads Feed */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--ink-faint)]">
          <div>
            <h2 className="text-lg font-bold text-[var(--ink)]">
              {sortMode === 'latest' ? 'Latest from Followed Channels' : 'Top Picks from Followed Channels'}
            </h2>
            <span className="text-xs text-[var(--ink-medium)] tabular-nums">{subVideos.length} videos</span>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-1">
            <button
              type="button"
              onClick={() => setSortMode('latest')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                sortMode === 'latest'
                  ? 'bg-[#155EEF] text-white'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              Latest
            </button>
            <button
              type="button"
              onClick={() => setSortMode('relevant')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                sortMode === 'relevant'
                  ? 'bg-[#155EEF] text-white'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              Relevant
            </button>
          </div>
        </div>

        {subVideos.length === 0 ? (
          <EmptyState
            icon={Film}
            title="No recent uploads yet"
            description="New videos from channels you follow will appear here."
          />
        ) : (
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {subVideos.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                channel={channelsMap[video.channelId]}
                onPlay={onPlayVideo}
                onSelectChannel={onSelectChannel}
                onToggleWatchLater={onToggleWatchLater}
                isWatchLater={watchLaterIds.includes(video.id)}
                playlists={playlists}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
