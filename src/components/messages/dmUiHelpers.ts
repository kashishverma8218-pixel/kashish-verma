import { CallSessionDocument } from '../../types/calls';
import { DmMessage } from '../../types/messages';

export type DmChatThemeId =
  | 'vio_classic'
  | 'electric_cyan'
  | 'royal_aurora'
  | 'midnight_navy'
  | 'sunset_pulse';

export interface DmChatTheme {
  id: DmChatThemeId;
  name: string;
  description: string;
  gradientClass: string;
  swatchStyle: string;
  accentHex: string;
  headerTintClass: string;
}

export const DM_CHAT_THEMES: readonly DmChatTheme[] = [
  {
    id: 'vio_classic',
    name: 'VIO Classic',
    description: 'Royal Blue to Electric Purple',
    gradientClass: 'bg-gradient-to-br from-[#155EEF] to-[#713BFF] text-white',
    swatchStyle: 'linear-gradient(135deg, #155EEF 0%, #713BFF 100%)',
    accentHex: '#713BFF',
    headerTintClass: 'from-[#155EEF]/10 to-[#713BFF]/10',
  },
  {
    id: 'electric_cyan',
    name: 'Electric Cyan',
    description: 'Royal Blue to Cyan Glow',
    gradientClass: 'bg-gradient-to-br from-[#155EEF] to-[#00CFE8] text-white',
    swatchStyle: 'linear-gradient(135deg, #155EEF 0%, #00CFE8 100%)',
    accentHex: '#00CFE8',
    headerTintClass: 'from-[#155EEF]/10 to-[#00CFE8]/12',
  },
  {
    id: 'royal_aurora',
    name: 'Royal Aurora',
    description: 'Electric Purple to Cyan',
    gradientClass: 'bg-gradient-to-br from-[#713BFF] to-[#00CFE8] text-white',
    swatchStyle: 'linear-gradient(135deg, #713BFF 0%, #00CFE8 100%)',
    accentHex: '#713BFF',
    headerTintClass: 'from-[#713BFF]/10 to-[#00CFE8]/12',
  },
  {
    id: 'midnight_navy',
    name: 'Midnight Navy',
    description: 'Deep VIO Navy to Royal Blue',
    gradientClass: 'bg-gradient-to-br from-[#080D1C] to-[#155EEF] text-white',
    swatchStyle: 'linear-gradient(135deg, #080D1C 0%, #155EEF 100%)',
    accentHex: '#155EEF',
    headerTintClass: 'from-[#080D1C]/12 to-[#155EEF]/10',
  },
  {
    id: 'sunset_pulse',
    name: 'Sunset Pulse',
    description: 'Electric Purple to Neon Rose',
    gradientClass: 'bg-gradient-to-br from-[#713BFF] to-[#EC4899] text-white',
    swatchStyle: 'linear-gradient(135deg, #713BFF 0%, #EC4899 100%)',
    accentHex: '#EC4899',
    headerTintClass: 'from-[#713BFF]/10 to-[#EC4899]/10',
  },
] as const;

export const DM_STICKER_LIST: readonly string[] = [
  '❤️',
  '🔥',
  '😂',
  '😍',
  '🙌',
  '💯',
  '🎬',
  '✨',
  '🥳',
  '🤩',
  '😎',
  '👏',
  '💜',
  '💙',
  '🫶',
  '🚀',
];

export type DisappearingMode = 'off' | '24h' | '7d';

export interface DmSharedLink {
  id: string;
  url: string;
  host: string;
  messageText: string;
  senderId: string;
  createdAt: number;
}

export type DmTimelineItem =
  | { kind: 'message'; id: string; createdAt: number; message: DmMessage }
  | { kind: 'call'; id: string; createdAt: number; call: CallSessionDocument };

export interface CallCardDisplay {
  direction: 'outgoing' | 'incoming';
  mode: 'audio' | 'video';
  title: string;
  subtitle: string;
  isMissed: boolean;
  canCallBack: boolean;
  durationSec: number;
}

const THEME_STORAGE_PREFIX = 'vio_dm_theme_';
const DISAPPEARING_STORAGE_PREFIX = 'vio_dm_disappear_';
const RESTRICTED_STORAGE_PREFIX = 'vio_dm_restricted_';

export function getDmChatTheme(themeId?: string | null): DmChatTheme {
  return DM_CHAT_THEMES.find((t) => t.id === themeId) || DM_CHAT_THEMES[0];
}

export function loadChatThemeId(conversationId: string): DmChatThemeId {
  try {
    const raw = localStorage.getItem(`${THEME_STORAGE_PREFIX}${conversationId}`);
    if (DM_CHAT_THEMES.some((t) => t.id === raw)) return raw as DmChatThemeId;
  } catch {
    // storage unavailable
  }
  return 'vio_classic';
}

export function saveChatThemeId(conversationId: string, themeId: DmChatThemeId): void {
  try {
    localStorage.setItem(`${THEME_STORAGE_PREFIX}${conversationId}`, themeId);
  } catch {
    // storage unavailable
  }
}

export function loadDisappearingSetting(conversationId: string): DisappearingMode {
  try {
    const raw = localStorage.getItem(`${DISAPPEARING_STORAGE_PREFIX}${conversationId}`);
    if (raw === '24h' || raw === '7d' || raw === 'off') return raw;
  } catch {
    // storage unavailable
  }
  return 'off';
}

export function saveDisappearingSetting(conversationId: string, mode: DisappearingMode): void {
  try {
    localStorage.setItem(`${DISAPPEARING_STORAGE_PREFIX}${conversationId}`, mode);
  } catch {
    // storage unavailable
  }
}

export function loadRestrictedUserIds(ownerUid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${RESTRICTED_STORAGE_PREFIX}${ownerUid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
    }
  } catch {
    // ignore malformed local value
  }
  return new Set();
}

export function saveRestrictedUserIds(ownerUid: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`${RESTRICTED_STORAGE_PREFIX}${ownerUid}`, JSON.stringify(Array.from(ids)));
  } catch {
    // storage unavailable
  }
}

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function shouldShowDateSeparator(prevTs: number | null | undefined, currTs: number): boolean {
  if (!prevTs) return true;
  return startOfLocalDay(prevTs) !== startOfLocalDay(currTs);
}

export function formatDateSeparator(ts: number, now = Date.now()): string {
  const dayStart = startOfLocalDay(ts);
  const todayStart = startOfLocalDay(now);
  const diffDays = Math.round((todayStart - dayStart) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const target = new Date(ts);
  const sameYear = target.getFullYear() === new Date(now).getFullYear();
  if (diffDays > 1 && diffDays < 7) {
    return target.toLocaleDateString(undefined, { weekday: 'long' });
  }
  return target.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

const SAFE_URL_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

function trimTrailingPunctuation(raw: string): string {
  return raw.replace(/[),.;!?]+$/, '');
}

export function extractSharedLinksFromMessages(messages: DmMessage[]): DmSharedLink[] {
  const links: DmSharedLink[] = [];
  const seen = new Set<string>();
  for (const msg of messages) {
    if (msg.unsent || !msg.text) continue;
    const matches = msg.text.match(SAFE_URL_RE);
    if (!matches) continue;
    for (const raw of matches) {
      const cleaned = trimTrailingPunctuation(raw);
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
        const normalized = parsed.toString();
        const key = `${msg.id}_${normalized}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({
          id: key,
          url: normalized,
          host: parsed.hostname.replace(/^www\./i, ''),
          messageText: msg.text.slice(0, 140),
          senderId: msg.senderId,
          createdAt: msg.createdAt,
        });
      } catch {
        // skip invalid URLs
      }
    }
  }
  return links.sort((a, b) => b.createdAt - a.createdAt);
}

export function formatRecordingSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCallCardMeta(
  call: CallSessionDocument,
  currentUserId: string
): CallCardDisplay {
  const isOutgoing = call.callerId === currentUserId;
  const modeLabel = call.mode === 'video' ? 'Video call' : 'Audio call';
  const durationSec =
    call.answeredAt && call.endedAt && call.endedAt > call.answeredAt
      ? Math.floor((call.endedAt - call.answeredAt) / 1000)
      : 0;

  const isMissed =
    call.status === 'missed' ||
    call.status === 'rejected' ||
    call.status === 'failed' ||
    call.endReason === 'missed' ||
    call.endReason === 'rejected' ||
    call.endReason === 'cancelled' ||
    call.endReason === 'busy' ||
    (call.status === 'ended' && !call.answeredAt);

  if (call.status === 'ringing') {
    return {
      direction: isOutgoing ? 'outgoing' : 'incoming',
      mode: call.mode,
      title: isOutgoing ? `Calling (${modeLabel})` : `Incoming ${modeLabel}`,
      subtitle: 'Ringing...',
      isMissed: false,
      canCallBack: false,
      durationSec: 0,
    };
  }

  if (call.status === 'accepted') {
    return {
      direction: isOutgoing ? 'outgoing' : 'incoming',
      mode: call.mode,
      title: `${modeLabel} in progress`,
      subtitle: 'Connected',
      isMissed: false,
      canCallBack: false,
      durationSec,
    };
  }

  if (isMissed) {
    const wasDeclined = call.status === 'rejected' || call.endReason === 'rejected';
    const wasFailed = call.status === 'failed' || call.endReason === 'network_error';
    const title = wasFailed
      ? `${modeLabel} failed`
      : isOutgoing
      ? wasDeclined
        ? `${modeLabel} declined`
        : call.endReason === 'busy'
        ? 'Line busy'
        : `No answer · ${modeLabel}`
      : `Missed ${call.mode === 'video' ? 'video' : 'audio'} call`;
    const subtitle = wasFailed
      ? 'Connection lost · Tap to retry'
      : wasDeclined
      ? 'Tap to call back'
      : isOutgoing
      ? 'Recipient did not answer'
      : 'Tap to call back';
    return {
      direction: isOutgoing ? 'outgoing' : 'incoming',
      mode: call.mode,
      title,
      subtitle,
      isMissed: true,
      canCallBack: true,
      durationSec: 0,
    };
  }

  const mm = Math.floor(durationSec / 60);
  const ss = durationSec % 60;
  const durLabel =
    durationSec >= 60 ? `${mm}m ${ss}s` : durationSec > 0 ? `${ss}s` : 'Ended';

  return {
    direction: isOutgoing ? 'outgoing' : 'incoming',
    mode: call.mode,
    title: `${isOutgoing ? 'Outgoing' : 'Incoming'} ${modeLabel.toLowerCase()}`,
    subtitle: durLabel,
    isMissed: false,
    canCallBack: true,
    durationSec,
  };
}

export function buildDmTimelineItems(
  messages: DmMessage[],
  calls: CallSessionDocument[]
): DmTimelineItem[] {
  const items: DmTimelineItem[] = [
    ...messages.map((message) => ({
      kind: 'message' as const,
      id: `m_${message.id}`,
      createdAt: message.createdAt,
      message,
    })),
    ...calls.map((call) => ({
      kind: 'call' as const,
      id: `c_${call.id}`,
      createdAt: call.createdAt,
      call,
    })),
  ];
  items.sort((a, b) => a.createdAt - b.createdAt);
  return items;
}

export function isSingleEmojiMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 10) return false;
  return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*){1,2}$/u.test(trimmed);
}
