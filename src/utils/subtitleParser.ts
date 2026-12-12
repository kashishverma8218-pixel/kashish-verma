/**
 * Subtitle Parsing & Processing Utilities for Vio Streaming
 * Supports SubRip (.srt) and WebVTT (.vtt) parsing, timing sync, and cue formatting.
 */

export interface SubtitleCue {
  id: string | number;
  startTime: number; // in seconds
  endTime: number;   // in seconds
  text: string;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  language: string;
  cues: SubtitleCue[];
  isCustom?: boolean;
  filename?: string;
}

/**
 * Parses timestamp string (e.g., "00:01:23,456" or "01:23.456") to seconds
 */
export function parseTimestamp(timeStr: string): number {
  if (!timeStr) return 0;
  
  // Clean whitespace and metadata (like WebVTT position tags)
  const clean = timeStr.trim().split(/\s+/)[0];
  const parts = clean.split(':');
  
  if (parts.length === 3) {
    // HH:MM:SS,mmm or HH:MM:SS.mmm
    const hours = parseInt(parts[0], 10) || 0;
    const minutes = parseInt(parts[1], 10) || 0;
    const secParts = parts[2].replace(',', '.');
    const seconds = parseFloat(secParts) || 0;
    return hours * 3600 + minutes * 60 + seconds;
  } else if (parts.length === 2) {
    // MM:SS,mmm or MM:SS.mmm
    const minutes = parseInt(parts[0], 10) || 0;
    const secParts = parts[1].replace(',', '.');
    const seconds = parseFloat(secParts) || 0;
    return minutes * 60 + seconds;
  }
  
  return parseFloat(clean.replace(',', '.')) || 0;
}

/**
 * Strips basic HTML formatting tags from subtitle text
 */
export function cleanSubtitleText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, '') // remove HTML tags like <b>, <i>, <font>
    .replace(/\{[^}]+\}/g, '') // remove SSA/ASS override tags like {\an8}
    .trim();
}

/**
 * Parses standard SubRip (.srt) text content into SubtitleCue items
 */
export function parseSRT(content: string): SubtitleCue[] {
  if (!content || !content.trim()) return [];

  // Normalize line endings
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n\s*\n/);
  const cues: SubtitleCue[] = [];

  const timeRegex = /((?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{1,3})/;

  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].trim().split('\n');
    if (lines.length < 2) continue;

    let timeLineIndex = -1;
    let match: RegExpMatchArray | null = null;

    // Search for the timestamp arrow line
    for (let j = 0; j < lines.length; j++) {
      match = lines[j].match(timeRegex);
      if (match) {
        timeLineIndex = j;
        break;
      }
    }

    if (timeLineIndex !== -1 && match) {
      const startTime = parseTimestamp(match[1]);
      const endTime = parseTimestamp(match[2]);
      const textLines = lines.slice(timeLineIndex + 1);
      const rawText = textLines.join('\n');
      const text = cleanSubtitleText(rawText);

      if (text && endTime > startTime) {
        const id = lines[0] && !isNaN(Number(lines[0].trim())) ? lines[0].trim() : `cue-${i + 1}`;
        cues.push({
          id,
          startTime,
          endTime,
          text,
        });
      }
    }
  }

  return cues;
}

/**
 * Parses WebVTT (.vtt) text content into SubtitleCue items
 */
export function parseVTT(content: string): SubtitleCue[] {
  if (!content || !content.trim()) return [];

  const normalized = content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^WEBVTT[^\n]*\n/, ''); // Strip WebVTT header

  return parseSRT(normalized);
}

/**
 * Universal parser for .srt or .vtt strings
 */
export function parseSubtitleFile(content: string, filename = ''): SubtitleCue[] {
  const isVTT = filename.toLowerCase().endsWith('.vtt') || content.trim().startsWith('WEBVTT');
  return isVTT ? parseVTT(content) : parseSRT(content);
}

/**
 * Formats seconds to SRT timestamp (HH:MM:SS,mmm)
 */
export function formatSRTTimestamp(seconds: number): string {
  const s = Math.max(0, seconds);
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 1000);

  const pad = (n: number, z = 2) => n.toString().padStart(z, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(ms, 3)}`;
}

/**
 * Converts cues back to valid WebVTT string (for native browser track or blob URL)
 */
export function cuesToWebVTT(cues: SubtitleCue[]): string {
  let vtt = 'WEBVTT\n\n';
  cues.forEach((cue, index) => {
    const start = formatSRTTimestamp(cue.startTime).replace(',', '.');
    const end = formatSRTTimestamp(cue.endTime).replace(',', '.');
    vtt += `${index + 1}\n${start} --> ${end}\n${cue.text}\n\n`;
  });
  return vtt;
}

export const PRESET_SUBTITLE_TRACKS: Record<string, SubtitleTrack[]> = {};

/**
 * Returns bundled subtitle tracks for a video ID when available (custom .srt / .vtt tracks
 * uploaded by the viewer or creator are managed by the player).
 */
export function getPresetSubtitleTracks(videoId: string): SubtitleTrack[] {
  return PRESET_SUBTITLE_TRACKS[videoId] || [];
}
