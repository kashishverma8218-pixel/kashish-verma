export const MUSIC_MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB
export const MUSIC_MAX_DURATION_SEC = 600; // 10 minutes
export const MUSIC_MIN_TRIM_DURATION_SEC = 1;
export const MUSIC_MAX_TITLE_LENGTH = 120;
export const MUSIC_MAX_ARTIST_LENGTH = 100;
export const MUSIC_MAX_PLAYLIST_TITLE_LENGTH = 80;
export const MUSIC_MAX_PLAYLIST_TRACKS = 200;
export const MUSIC_MAX_REPORT_DETAILS_LENGTH = 1000;

export const MUSIC_ALLOWED_AUDIO_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
] as const;

export type MusicLanguageCategory = 'hindi' | 'english' | 'international' | 'instrumental' | 'custom';

export type MusicSourceKind = 'licensed' | 'user_upload';

export type MusicTrackStatus = 'active' | 'pending_review' | 'takedown' | 'removed';

export type MusicLicenseType =
  | 'royalty_free'
  | 'creative_commons'
  | 'commercial_licensed'
  | 'user_owned'
  | 'user_permitted';

export interface MusicLicense {
  id: string;
  licenseType: MusicLicenseType;
  providerName: string;
  licenseDocumentUrl?: string;
  holderName: string;
  attributionRequired: boolean;
  attributionText?: string;
  allowedInReels: boolean;
  allowedInLongVideos: boolean;
  allowedCommercialUse: boolean;
  allowedRegions?: string[]; // empty/undefined = global
  verifiedByAdmin: boolean;
  verifiedAt?: number;
  expiresAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface MusicCategory {
  id: string;
  slug: string;
  name: string;
  language: MusicLanguageCategory;
  description: string;
  sortOrder: number;
  active: boolean;
  createdAt: number;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  categoryId: string;
  language: MusicLanguageCategory;
  durationSeconds: number;
  bpm?: number;
  audioUrl: string;
  coverUrl?: string;
  waveformPeaks?: number[];
  licenseId: string;
  licenseType: MusicLicenseType;
  licenseExpiresAt?: number;
  providerName: string;
  allowedInReels: boolean;
  allowedInLongVideos: boolean;
  attributionRequired: boolean;
  attributionText?: string;
  verifiedLicense: boolean;
  isTrending: boolean;
  usageCount: number;
  status: MusicTrackStatus;
  createdAt: number;
  updatedAt: number;
}

export interface UserMusicUpload {
  id: string;
  ownerId: string;
  title: string;
  artist: string;
  category: MusicLanguageCategory;
  audioUrl: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
  waveformPeaks?: number[];
  trimStartSec: number;
  trimEndSec: number;
  rightsConfirmed: boolean;
  rightsDeclarationText: string;
  visibility: 'private' | 'public_reuse';
  allowedInReels: boolean;
  allowedInLongVideos: boolean;
  status: MusicTrackStatus;
  usageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface UserFavorite {
  id: string; // `${userId}_${trackId}`
  userId: string;
  trackId: string;
  sourceKind: MusicSourceKind;
  title: string;
  artist: string;
  durationSeconds: number;
  coverUrl?: string;
  createdAt: number;
}

export interface MusicPlaylist {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  trackRefs: Array<{
    trackId: string;
    sourceKind: MusicSourceKind;
    title: string;
    artist: string;
    durationSeconds: number;
    addedAt: number;
  }>;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MusicUsageRecord {
  id: string;
  userId: string;
  targetType: 'reel' | 'video';
  targetId: string;
  trackId: string;
  sourceKind: MusicSourceKind;
  trackTitle: string;
  trackArtist: string;
  licenseId?: string;
  trimStartSec: number;
  trimEndSec: number;
  offsetSec: number;
  musicVolume: number;
  originalVolume: number;
  createdAt: number;
}

export type CopyrightReportReason =
  | 'unauthorized_upload'
  | 'copyright_infringement'
  | 'trademark_issue'
  | 'wrong_attribution'
  | 'other';

export interface CopyrightReport {
  id: string;
  reporterId: string;
  targetType: 'music_track' | 'user_music_upload' | 'video_usage';
  targetId: string;
  targetTitle: string;
  reason: CopyrightReportReason;
  details: string;
  claimantName: string;
  claimantEmail?: string;
  ownershipStatementConfirmed: boolean;
  status: 'open' | 'reviewing' | 'resolved' | 'takedown' | 'dismissed';
  createdAt: number;
  updatedAt: number;
}

export interface VideoMusicMixConfig {
  trackId: string;
  sourceKind: MusicSourceKind;
  title: string;
  artist: string;
  audioUrl: string;
  licenseId?: string;
  licenseExpiresAt?: number;
  attributionText?: string;
  trimStartSec: number;
  trimEndSec: number;
  videoOffsetSec: number; // Where in the video timeline music starts (Long Videos)
  musicVolume: number; // 0 to 1
  originalVolume: number; // 0 to 1
  trackDurationSec: number;
}

export interface MusicSelectionItem {
  id: string;
  sourceKind: MusicSourceKind;
  title: string;
  artist: string;
  audioUrl: string;
  coverUrl?: string;
  durationSeconds: number;
  language: MusicLanguageCategory;
  waveformPeaks?: number[];
  licenseId?: string;
  licenseType: MusicLicenseType | 'user_owned';
  licenseExpiresAt?: number;
  providerName: string;
  allowedInReels: boolean;
  allowedInLongVideos: boolean;
  attributionRequired: boolean;
  attributionText?: string;
  verifiedLicense: boolean;
  status: MusicTrackStatus;
  ownerId?: string;
  visibility?: 'private' | 'public_reuse';
}

export interface MusicProviderStatus {
  configured: boolean;
  providerName: string | null;
  storageReady: boolean;
  bucketName: string;
  storageError?: string;
  message: string;
}

export interface MusicProviderAdapter {
  readonly name: string;
  isConfigured(): boolean;
  searchTracks(params: {
    query?: string;
    category?: string;
    language?: MusicLanguageCategory;
    limit?: number;
  }): Promise<MusicTrack[]>;
}

export interface RecentlyPlayedMusicEntry {
  id: string;
  sourceKind: MusicSourceKind;
  title: string;
  artist: string;
  audioUrl: string;
  coverUrl?: string;
  durationSeconds: number;
  playedAt: number;
}

export const DEFAULT_MUSIC_CATEGORIES: Omit<MusicCategory, 'createdAt'>[] = [
  {
    id: 'cat_hindi',
    slug: 'hindi',
    name: 'Hindi',
    language: 'hindi',
    description: 'Verified licensed Hindi tracks and scores.',
    sortOrder: 1,
    active: true,
  },
  {
    id: 'cat_english',
    slug: 'english',
    name: 'English',
    language: 'english',
    description: 'Verified licensed English pop, cinematic, and acoustic tracks.',
    sortOrder: 2,
    active: true,
  },
  {
    id: 'cat_international',
    slug: 'international',
    name: 'International',
    language: 'international',
    description: 'Global licensed music across regions and moods.',
    sortOrder: 3,
    active: true,
  },
  {
    id: 'cat_instrumental',
    slug: 'instrumental',
    name: 'Instrumental',
    language: 'instrumental',
    description: 'Background scores, lo-fi, and ambient beds for creators.',
    sortOrder: 4,
    active: true,
  },
];

export const RIGHTS_DECLARATION_TEXT =
  'I confirm that I own this audio or have documented permission/license to upload and use it on VIO Streaming. I did not rip or extract it from YouTube, Instagram, or any DRM-protected platform.';
