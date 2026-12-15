import { VideoItem } from '../types/video';
import { formatTime } from './formatTime';

function escapeCsvField(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPlaylistCsv(videos: VideoItem[]): string {
  const header = 'Title,Duration';
  const rows = videos.map((video) => {
    const title = escapeCsvField(video.title || 'Untitled');
    const duration = escapeCsvField(formatTime(video.duration || 0));
    return `${title},${duration}`;
  });
  return [header, ...rows].join('\r\n');
}

export function exportPlaylistToCsv(playlistTitle: string, videos: VideoItem[]): boolean {
  if (videos.length === 0) return false;
  try {
    const csvContent = buildPlaylistCsv(videos);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const safeSlug =
      playlistTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'playlist';

    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
