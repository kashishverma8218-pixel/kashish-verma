import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Play,
  Sparkles,
} from 'lucide-react';
import { DmMessage } from '../../types/messages';
import { extractSharedLinksFromMessages } from './dmUiHelpers';

export type SharedMediaTab = 'photos' | 'videos' | 'links';

interface DmSharedMediaPanelProps {
  messages: DmMessage[];
  onOpenImage: (url: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
}

export const DmSharedMediaPanel: React.FC<DmSharedMediaPanelProps> = ({
  messages,
  onOpenImage,
  onPlayVideo,
  onPlayReel,
}) => {
  const [activeTab, setActiveTab] = useState<SharedMediaTab>('photos');

  const { photos, videosAndShares, links } = useMemo(() => {
    const photoItems: DmMessage[] = [];
    const videoItems: DmMessage[] = [];
    for (const msg of [...messages].reverse()) {
      if (msg.unsent) continue;
      if (msg.type === 'image' && msg.mediaUrl) {
        photoItems.push(msg);
      } else if (
        (msg.type === 'video' && msg.mediaUrl) ||
        ((msg.type === 'video_share' || msg.type === 'reel_share') && msg.sharedContent)
      ) {
        videoItems.push(msg);
      }
    }
    return {
      photos: photoItems,
      videosAndShares: videoItems,
      links: extractSharedLinksFromMessages(messages),
    };
  }, [messages]);

  const tabs: { id: SharedMediaTab; label: string; count: number; icon: React.ReactNode }[] = [
    { id: 'photos', label: 'Photos', count: photos.length, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'videos', label: 'Videos', count: videosAndShares.length, icon: <Film className="h-3.5 w-3.5" /> },
    { id: 'links', label: 'Links', count: links.length, icon: <Link2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-3">
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-[var(--border-subtle)]">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span className="text-[10px] opacity-70">{tab.count}</span>
              )}
              {isActive && (
                <span className="absolute bottom-0 left-3 right-3 h-0.5 rounded-full bg-gradient-to-r from-[#155EEF] via-[#713BFF] to-[#00CFE8]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'photos' && (
        photos.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <ImageIcon className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared photos yet</p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Photos you send or receive in this chat will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {photos.map((msg) => (
              <button
                key={msg.id}
                type="button"
                onClick={() => msg.mediaUrl && onOpenImage(msg.mediaUrl)}
                className="group relative aspect-square overflow-hidden rounded-xl bg-[var(--thumb-bg)] cursor-pointer"
              >
                <img
                  src={msg.mediaUrl}
                  alt={msg.mediaName || 'Shared photo'}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        )
      )}

      {activeTab === 'videos' && (
        videosAndShares.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Film className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared videos yet</p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Uploaded clips, shared VIO videos, and Reels will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {videosAndShares.map((msg) => {
              if (msg.type === 'video' && msg.mediaUrl) {
                return (
                  <a
                    key={msg.id}
                    href={msg.mediaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group relative aspect-square overflow-hidden rounded-xl bg-[#080D1C] flex items-center justify-center"
                  >
                    <video
                      src={msg.mediaUrl}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover opacity-85"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-[#080D1C]">
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      </span>
                    </span>
                  </a>
                );
              }
              const shared = msg.sharedContent;
              if (!shared) return null;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() =>
                    shared.kind === 'reel' ? onPlayReel(shared.id) : onPlayVideo(shared.id)
                  }
                  className="group relative aspect-square overflow-hidden rounded-xl bg-[#080D1C] cursor-pointer text-left"
                >
                  {shared.poster && (
                    <img
                      src={shared.poster}
                      alt={shared.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  )}
                  <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white">
                    {shared.kind === 'reel' ? (
                      <Sparkles className="h-3 w-3" />
                    ) : (
                      <Play className="h-2.5 w-2.5 fill-current ml-0.5" />
                    )}
                  </span>
                  <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10px] font-semibold text-white line-clamp-1">
                    {shared.title}
                  </span>
                </button>
              );
            })}
          </div>
        )
      )}

      {activeTab === 'links' && (
        links.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Link2 className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared links yet</p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Web links shared inside this conversation will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {links.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 hover:bg-[var(--card-hover)] transition-colors"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF]/15 to-[#713BFF]/15 text-[#155EEF] dark:text-[#00CFE8]">
                  <Link2 className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)] truncate">
                    <span className="truncate">{item.host}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-[var(--ink-medium)]" />
                  </div>
                  <div className="text-[11px] text-[#155EEF] dark:text-[#00CFE8] truncate">
                    {item.url}
                  </div>
                  <div className="text-[10px] text-[var(--ink-medium)] mt-0.5">
                    {new Date(item.createdAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </div>
                </div>
              </a>
            ))}
          </div>
        )
      )}
    </div>
  );
};
