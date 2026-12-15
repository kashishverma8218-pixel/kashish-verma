/**
 * Vio Streaming Platform - Centralized Firebase Database & Storage Service
 * Fully implements all 14 collections:
 * 1. users
 * 2. videos
 * 3. reels
 * 4. comments
 * 5. likes
 * 6. subscriptions
 * 7. followers
 * 8. notifications
 * 9. watchHistory
 * 10. playlists
 * 11. analytics
 * 12. reports
 * 13. categories
 * 14. searchHistory
 * 15. channels
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  increment,
  writeBatch,
  Unsubscribe,
  DocumentSnapshot,
  QueryDocumentSnapshot
} from 'firebase/firestore';
import {
  ref,
  uploadBytesResumable,
  getDownloadURL,
  UploadTask
} from 'firebase/storage';
import { db, auth, storage } from '../firebase';
import { VideoItem, Channel, Comment, CommentReply, Bookmark, ReelItem, ReelComment, NotificationItem, PlaylistItem } from '../types/video';
import { CATEGORIES } from '../utils/formatters';
import { DEFAULT_AVATAR_URL, DEFAULT_BANNER_URL, DEFAULT_POSTER_URL } from '../utils/defaultAssets';
import {
  resolveCdnAssetUrl,
  sanitizePlayableVideoUrl,
  recordVideoViewOnServer,
  createNotificationOnServer,
} from './streamingService';
import { cleanupMediaAssetsFromServer } from './managementService';

// ----------------------------------------------------
// Error Handling conforming to Firebase Skill Guidelines
// ----------------------------------------------------
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((p) => ({
        providerId: p.providerId,
        email: p.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// ----------------------------------------------------
// Collection Identifiers
// ----------------------------------------------------
export const COLLECTIONS = {
  USERS: 'users',
  VIDEOS: 'videos',
  REELS: 'reels',
  COMMENTS: 'comments',
  LIKES: 'likes',
  SUBSCRIPTIONS: 'subscriptions',
  FOLLOWERS: 'followers',
  NOTIFICATIONS: 'notifications',
  WATCH_HISTORY: 'watchHistory',
  WATCH_LATER: 'watchLater',
  SAVED_REELS: 'savedReels',
  BOOKMARKS: 'bookmarks',
  PLAYLISTS: 'playlists',
  ANALYTICS: 'analytics',
  REPORTS: 'reports',
  CATEGORIES: 'categories',
  SEARCH_HISTORY: 'searchHistory',
  CHANNELS: 'channels',
} as const;

// ----------------------------------------------------
// 1. USERS COLLECTION
// ----------------------------------------------------
export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  handle: string;
  photoURL: string;
  bannerURL: string;
  bio: string;
  subscribersCount: number;
  role?: string;
  createdAt: number;
}

export async function getUserProfile(uid: string): Promise<UserProfileDoc | null> {
  const path = `${COLLECTIONS.USERS}/${uid}`;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.USERS, uid));
    if (snap.exists()) {
      return snap.data() as UserProfileDoc;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(profile: UserProfileDoc): Promise<void> {
  const path = `${COLLECTIONS.USERS}/${profile.uid}`;
  try {
    await setDoc(doc(db, COLLECTIONS.USERS, profile.uid), profile, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ----------------------------------------------------
// 1B. CHANNELS COLLECTION (Public Creator Metadata, No PII)
// ----------------------------------------------------
export interface FirestoreChannelRecord {
  id: string;
  ownerId: string;
  name: string;
  handle: string;
  avatar: string;
  banner: string;
  verified: boolean;
  suspended?: boolean;
  subscribersCount: number;
  followersCount: number;
  bio: string;
  joinedDate: string;
  videoCount: number;
  createdAt: number;
  updatedAt: number;
}

export function subscribeChannels(
  callback: (channels: Record<string, Partial<Channel> & { id: string; ownerId?: string }>) => void
): Unsubscribe {
  const colRef = collection(db, COLLECTIONS.CHANNELS);
  const q = query(colRef, limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const result: Record<string, Partial<Channel> & { id: string; ownerId?: string }> = {};
      snapshot.forEach((d) => {
        const data = d.data();
        if (!data || !data.name) return;
        result[d.id] = {
          id: d.id,
          ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
          name: String(data.name),
          handle: typeof data.handle === 'string' ? data.handle : `@${String(data.name).toLowerCase().replace(/\s+/g, '')}`,
          avatar: typeof data.avatar === 'string' ? resolveCdnAssetUrl(data.avatar) : '',
          banner: typeof data.banner === 'string' ? resolveCdnAssetUrl(data.banner) : '',
          verified: Boolean(data.verified),
          suspended: Boolean(data.suspended),
          subscribersCount: typeof data.subscribersCount === 'number' ? data.subscribersCount : 0,
          followersCount: typeof data.followersCount === 'number' ? data.followersCount : 0,
          bio: typeof data.bio === 'string' ? data.bio : '',
          joinedDate: typeof data.joinedDate === 'string' ? data.joinedDate : 'Joined recently',
          videoCount: typeof data.videoCount === 'number' ? data.videoCount : 0,
        };
      });
      callback(result);
    },
    (error) => {
      console.warn(`Firestore listener warning (${COLLECTIONS.CHANNELS}):`, error?.message || error);
    }
  );
}

function sanitizeChannelMediaUrl(url: string | undefined): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.length > 2048 || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return '';
  }
  return trimmed;
}

export async function upsertChannelDoc(channel: Channel, ownerUid?: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) return;
  const resolvedOwner = ownerUid || currentUser.uid;
  if (resolvedOwner !== currentUser.uid && !isCustomClaimAdminCached) return;
  if (!channel.id || !/^[a-zA-Z0-9_-]{1,256}$/.test(channel.id)) return;

  const docRef = doc(db, COLLECTIONS.CHANNELS, channel.id);
  const now = Date.now();
  try {
    const existingSnap = await getDoc(docRef);
    const existingData = existingSnap.exists() ? existingSnap.data() : null;

    if (existingData && existingData.ownerId && existingData.ownerId !== currentUser.uid && !isCustomClaimAdminCached) {
      return;
    }

    const cleanName = (channel.name || 'Creator').trim().slice(0, 100) || 'Creator';
    const rawHandle = (channel.handle || `@${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '')}`).trim();
    const cleanHandle = (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`).slice(0, 60);

    const payload: FirestoreChannelRecord = {
      id: channel.id,
      ownerId: existingData?.ownerId || resolvedOwner,
      name: cleanName,
      handle: cleanHandle,
      avatar: sanitizeChannelMediaUrl(channel.avatar) || (typeof existingData?.avatar === 'string' ? existingData.avatar : ''),
      banner: sanitizeChannelMediaUrl(channel.banner) || (typeof existingData?.banner === 'string' ? existingData.banner : ''),
      verified: existingData
        ? Boolean(existingData.verified)
        : isCustomClaimAdminCached
        ? Boolean(channel.verified)
        : false,
      suspended: existingData ? Boolean(existingData.suspended) : false,
      subscribersCount: existingData ? Math.max(0, Math.floor(existingData.subscribersCount ?? 0)) : 0,
      followersCount: existingData ? Math.max(0, Math.floor(existingData.followersCount ?? 0)) : 0,
      bio: (channel.bio || '').slice(0, 1000),
      joinedDate: (channel.joinedDate || existingData?.joinedDate || 'Joined recently').slice(0, 64),
      videoCount: Math.max(0, Math.floor(channel.videoCount ?? existingData?.videoCount ?? 0)),
      createdAt: typeof existingData?.createdAt === 'number' ? existingData.createdAt : now,
      updatedAt: now,
    };

    await setDoc(docRef, payload);
  } catch (error) {
    console.warn(`Could not sync channel ${channel.id} to Firestore:`, error);
  }
}

// ----------------------------------------------------
// 2. VIDEOS COLLECTION
// ----------------------------------------------------
// Safe timestamp normalizer (supports Firestore Timestamp objects, milliseconds, and ISO strings)
export const getCreatedAtMillis = (val: any): number => {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
};

// Check admin using Firebase Custom Claims or verified bootstrap owner email
const BOOTSTRAP_OWNER_EMAIL = 'kashishverma8218@gmail.com';
let isCustomClaimAdminCached = false;
auth.onAuthStateChanged(async (user) => {
  if (user) {
    try {
      const token = await user.getIdTokenResult();
      isCustomClaimAdminCached =
        token.claims.admin === true ||
        (typeof user.email === 'string' &&
          user.email.trim().toLowerCase() === BOOTSTRAP_OWNER_EMAIL &&
          user.emailVerified === true);
    } catch {
      isCustomClaimAdminCached = false;
    }
  } else {
    isCustomClaimAdminCached = false;
  }
});

export async function isCurrentUserAdmin(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    const token = await user.getIdTokenResult();
    isCustomClaimAdminCached =
      token.claims.admin === true ||
      (typeof user.email === 'string' &&
        user.email.trim().toLowerCase() === BOOTSTRAP_OWNER_EMAIL &&
        user.emailVerified === true);
    return isCustomClaimAdminCached;
  } catch {
    return false;
  }
}

export async function fetchUserBlockedChannels(uid: string): Promise<string[]> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return [];
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return [];
    const list = snap.data()?.blockedChannelIds;
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export async function updateUserBlockedChannels(uid: string, blockedChannelIds: string[]): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Sign in with your account to manage blocked creators.');
  }
  const cleanIds = Array.from(
    new Set(blockedChannelIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
  ).slice(0, 500);
  await setDoc(doc(db, 'users', uid), { uid, blockedChannelIds: cleanIds }, { merge: true });
}

function mapVideoDocSnapshot(d: QueryDocumentSnapshot | DocumentSnapshot): VideoItem | null {
  const data = d.data();
  if (!data) return null;
  const rawUrl = typeof data.url === 'string' ? data.url.trim() : '';
  if (!rawUrl) return null;
  const videoUrl = sanitizePlayableVideoUrl(rawUrl, d.id, 'video', true);

  return {
    id: d.id,
    ownerId: data.ownerId,
    uploaderId: data.uploaderId || data.ownerId || data.userId,
    userId: data.userId,
    title: data.title || 'Untitled',
    description: data.description || '',
    url: videoUrl,
    poster: data.poster ? resolveCdnAssetUrl(data.poster, data.visibility === 'private') : DEFAULT_POSTER_URL,
    channelId: data.channelId || (data.ownerId ? `channel-${data.ownerId}` : ''),
    views: data.views || 0,
    likes: data.likes || 0,
    dislikes: data.dislikes || 0,
    publishedAt: data.publishedAt || 'Recently',
    duration: data.duration || 120,
    category: data.category || 'Animation',
    tags: Array.isArray(data.tags) ? data.tags : [],
    hashtags: Array.isArray(data.hashtags) ? data.hashtags : undefined,
    isTrending: data.isTrending ?? false,
    visibility: data.visibility || 'public',
    hideLikes: data.hideLikes ?? false,
    commentsControl: data.commentsControl || 'allow_all',
    ageRestricted: data.ageRestricted ?? false,
    createdAt: getCreatedAtMillis(data.createdAt),
    streamQualities: data.streamQualities,
    hlsManifestUrl: data.hlsManifestUrl,
    backupStreams: data.backupStreams,
    transcodingStatus: data.transcodingStatus || 'ready',
    sourceObjectPath: data.sourceObjectPath,
    hlsOutputPrefix: data.hlsOutputPrefix,
    transcoderJobName: data.transcoderJobName,
    transcodingError: data.transcodingError,
    sourceWidth: data.sourceWidth,
    sourceHeight: data.sourceHeight,
    language: data.language,
    monetizationEnabled: data.monetizationEnabled ?? true,
    filterStyle: data.filterStyle,
    filterPreset: data.filterPreset,
    trimStart: typeof data.trimStart === 'number' ? data.trimStart : undefined,
    trimEnd: typeof data.trimEnd === 'number' ? data.trimEnd : undefined,
    cropAspect: data.cropAspect,
    cropFit: data.cropFit,
    isMutedAudio: Boolean(data.isMutedAudio),
    storagePath: data.storagePath,
    thumbnailStoragePath: data.thumbnailStoragePath,
  };
}

export function subscribeVideos(
  callback: (videos: VideoItem[], lastDoc?: DocumentSnapshot | null) => void,
  categoryFilter?: string,
  limitCount: number = 50,
  onError?: (error: unknown) => void
): Unsubscribe {
  const colRef = collection(db, COLLECTIONS.VIDEOS);
  const publicDocsMap = new Map<string, VideoItem>();
  const ownerDocsMap = new Map<string, VideoItem>();
  let lastPublicDoc: DocumentSnapshot | null = null;

  const emitMerged = () => {
    const merged = new Map<string, VideoItem>();
    const currentUid = auth.currentUser?.uid;
    const isAdminUser = isCustomClaimAdminCached;

    publicDocsMap.forEach((v, id) => {
      const isPrivate = v.visibility === 'private';
      const isOwner = Boolean(currentUid && (v.ownerId === currentUid || v.userId === currentUid));
      if (!isPrivate || isOwner || isAdminUser) {
        merged.set(id, v);
      }
    });

    ownerDocsMap.forEach((v, id) => {
      if (!categoryFilter || categoryFilter === 'All' || v.category === categoryFilter) {
        merged.set(id, v);
      }
    });

    const list = Array.from(merged.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    callback(list, lastPublicDoc);
  };

  const publicQuery =
    categoryFilter && categoryFilter !== 'All'
      ? query(
          colRef,
          where('visibility', '==', 'public'),
          where('category', '==', categoryFilter),
          orderBy('createdAt', 'desc'),
          limit(limitCount)
        )
      : query(
          colRef,
          where('visibility', '==', 'public'),
          orderBy('createdAt', 'desc'),
          limit(limitCount)
        );

  const unsubPublic = onSnapshot(
    publicQuery,
    (snapshot) => {
      publicDocsMap.clear();
      snapshot.forEach((d) => {
        const mapped = mapVideoDocSnapshot(d);
        if (mapped) publicDocsMap.set(d.id, mapped);
      });
      lastPublicDoc = snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;
      emitMerged();
    },
    (error) => {
      console.warn(`Firestore listener warning (${COLLECTIONS.VIDEOS} public):`, error?.message || error);
      onError?.(error);
    }
  );

  let unsubOwner: Unsubscribe | null = null;
  const attachOwnerListener = (uid: string | undefined) => {
    if (unsubOwner) {
      unsubOwner();
      unsubOwner = null;
    }
    ownerDocsMap.clear();
    if (!uid) {
      emitMerged();
      return;
    }
    const ownerQuery = query(colRef, where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(limitCount));
    unsubOwner = onSnapshot(
      ownerQuery,
      (snapshot) => {
        ownerDocsMap.clear();
        snapshot.forEach((d) => {
          const mapped = mapVideoDocSnapshot(d);
          if (mapped) ownerDocsMap.set(d.id, mapped);
        });
        emitMerged();
      },
      (error) => {
        console.warn(`Firestore listener warning (${COLLECTIONS.VIDEOS} owner):`, error?.message || error);
      }
    );
  };

  attachOwnerListener(auth.currentUser?.uid);
  const unsubAuth = auth.onAuthStateChanged((user) => {
    attachOwnerListener(user?.uid);
  });

  return () => {
    unsubPublic();
    if (unsubOwner) unsubOwner();
    unsubAuth();
  };
}

// 2 & 3. startAfter() और DocumentSnapshot Cursor आधारित पेजिनेशन (Category Filter के साथ)
export interface PaginatedVideosResult {
  videos: VideoItem[];
  lastDoc: DocumentSnapshot | null;
  hasMore: boolean;
}

export async function fetchMoreVideos(
  lastVisibleDoc: DocumentSnapshot | null = null,
  pageSize: number = 24,
  categoryFilter?: string
): Promise<PaginatedVideosResult> {
  const colRef = collection(db, COLLECTIONS.VIDEOS);
  let q;

  if (categoryFilter && categoryFilter !== 'All') {
    if (lastVisibleDoc) {
      q = query(
        colRef,
        where('visibility', '==', 'public'),
        where('category', '==', categoryFilter),
        orderBy('createdAt', 'desc'),
        startAfter(lastVisibleDoc),
        limit(pageSize)
      );
    } else {
      q = query(
        colRef,
        where('visibility', '==', 'public'),
        where('category', '==', categoryFilter),
        orderBy('createdAt', 'desc'),
        limit(pageSize)
      );
    }
  } else {
    if (lastVisibleDoc) {
      q = query(
        colRef,
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        startAfter(lastVisibleDoc),
        limit(pageSize)
      );
    } else {
      q = query(
        colRef,
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(pageSize)
      );
    }
  }

  const snap = await getDocs(q);
  const vids: VideoItem[] = [];

  snap.forEach((d) => {
    const mapped = mapVideoDocSnapshot(d);
    if (mapped) vids.push(mapped);
  });

  vids.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const newLastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  const hasMore = snap.docs.length === pageSize;

  return {
    videos: vids,
    lastDoc: newLastDoc,
    hasMore,
  };
}

export async function addVideoDoc(video: VideoItem): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    throw new Error('Please sign in to publish videos.');
  }
  const videoId = video.id || `video-${Date.now()}`;
  const path = `${COLLECTIONS.VIDEOS}/${videoId}`;
  const ownerId = currentUser.uid;
  const now = Date.now();

  const docData = {
    id: videoId,
    ownerId,
    uploaderId: video.uploaderId || ownerId,
    userId: ownerId,
    title: video.title,
    description: video.description || '',
    url: video.url,
    poster: video.poster,
    channelId: video.channelId || `channel-${ownerId}`,
    views: video.views || 0,
    likes: video.likes || 0,
    dislikes: video.dislikes || 0,
    publishedAt: video.publishedAt || 'Just now',
    duration: video.duration || 120,
    category: video.category || 'Animation',
    tags: video.tags || [],
    ...(video.hashtags ? { hashtags: video.hashtags } : {}),
    isTrending: video.isTrending ?? false,
    visibility: video.visibility || 'public',
    hideLikes: video.hideLikes ?? false,
    commentsControl: video.commentsControl || 'allow_all',
    ageRestricted: video.ageRestricted ?? false,
    status: 'published',
    createdAt: video.createdAt || now,
    updatedAt: now,
    streamQualities: video.streamQualities || [],
    hlsManifestUrl: video.hlsManifestUrl || '',
    backupStreams: video.backupStreams || [],
    transcodingStatus: video.transcodingStatus || (video.sourceObjectPath ? 'pending' : 'ready'),
    ...(video.sourceObjectPath ? { sourceObjectPath: video.sourceObjectPath } : {}),
    ...(video.storagePath ? { storagePath: video.storagePath } : {}),
    ...(video.thumbnailStoragePath ? { thumbnailStoragePath: video.thumbnailStoragePath } : {}),
    ...(video.hlsOutputPrefix ? { hlsOutputPrefix: video.hlsOutputPrefix } : {}),
    ...(video.transcoderJobName ? { transcoderJobName: video.transcoderJobName } : {}),
    ...(video.transcodingError ? { transcodingError: video.transcodingError } : {}),
    ...(video.sourceWidth ? { sourceWidth: video.sourceWidth } : {}),
    ...(video.sourceHeight ? { sourceHeight: video.sourceHeight } : {}),
    ...(video.language ? { language: video.language } : {}),
    monetizationEnabled: video.monetizationEnabled ?? true,
    ...(video.filterStyle ? { filterStyle: video.filterStyle } : {}),
    ...(video.filterPreset ? { filterPreset: video.filterPreset } : {}),
    ...(typeof video.trimStart === 'number' ? { trimStart: video.trimStart } : {}),
    ...(typeof video.trimEnd === 'number' ? { trimEnd: video.trimEnd } : {}),
    ...(video.cropAspect ? { cropAspect: video.cropAspect } : {}),
    ...(video.cropFit ? { cropFit: video.cropFit } : {}),
    isMutedAudio: Boolean(video.isMutedAudio),
  };

  try {
    await setDoc(doc(db, COLLECTIONS.VIDEOS, videoId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const viewedVideosInSession = new Set<string>();

export async function incrementVideoViews(videoId: string): Promise<void> {
  if (viewedVideosInSession.has(videoId)) {
    return; // Already counted view during this user session
  }
  viewedVideosInSession.add(videoId);

  try {
    await recordVideoViewOnServer(videoId);
  } catch {
    // Non-fatal if server view endpoint is unavailable or Admin SDK IAM is not configured
  }
}

/**
 * 6. Safe backfill for legacy videos that do not have a visibility field.
 * Safely updates docs with visibility='public' without deleting or overwriting any existing data.
 */
export async function backfillLegacyVideosVisibility(): Promise<{ updated: number; total: number }> {
  if (!(await isCurrentUserAdmin())) {
    return { updated: 0, total: 0 };
  }
  try {
    const snap = await getDocs(collection(db, COLLECTIONS.VIDEOS));
    let updated = 0;
    for (const d of snap.docs) {
      const data = d.data();
      if (!data.visibility) {
        await updateDoc(d.ref, { visibility: 'public' });
        updated++;
      }
    }
    return { updated, total: snap.size };
  } catch (err) {
    console.warn('Legacy video visibility backfill check:', err);
    return { updated: 0, total: 0 };
  }
}

export async function updateVideoDoc(
  videoId: string,
  updates: Partial<VideoItem>
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    const cleanUpdates: Record<string, any> = {};
    if (updates.title !== undefined) cleanUpdates.title = updates.title;
    if (updates.description !== undefined) cleanUpdates.description = updates.description;
    if (updates.category !== undefined) cleanUpdates.category = updates.category;
    if (updates.visibility !== undefined) cleanUpdates.visibility = updates.visibility;
    if (updates.poster !== undefined) cleanUpdates.poster = updates.poster;
    if (updates.tags !== undefined) cleanUpdates.tags = updates.tags;
    if (updates.language !== undefined) cleanUpdates.language = updates.language;
    if (updates.monetizationEnabled !== undefined) cleanUpdates.monetizationEnabled = updates.monetizationEnabled;
    if (updates.filterStyle !== undefined) cleanUpdates.filterStyle = updates.filterStyle;
    if (updates.filterPreset !== undefined) cleanUpdates.filterPreset = updates.filterPreset;

    await updateDoc(doc(db, COLLECTIONS.VIDEOS, videoId), cleanUpdates);
  } catch (error) {
    console.warn(`Could not sync video update for ${videoId} to Firestore:`, error);
  }
}

export async function deleteVideoDoc(videoId: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const path = `${COLLECTIONS.VIDEOS}/${videoId}`;
  await cleanupMediaAssetsFromServer(videoId);
  try {
    await deleteDoc(doc(db, COLLECTIONS.VIDEOS, videoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ----------------------------------------------------
// 3. REELS COLLECTION
// ----------------------------------------------------
function mapReelDocSnapshot(d: QueryDocumentSnapshot | DocumentSnapshot): (ReelItem & { _createdAtMs: number }) | null {
  const data = d.data();
  if (!data) return null;
  const rawUrl = typeof data.videoUrl === 'string' ? data.videoUrl.trim() : '';
  if (!rawUrl) return null;
  const createdMs = getCreatedAtMillis(data.createdAt);

  return {
    id: d.id,
    ownerId: data.ownerId,
    uploaderId: data.uploaderId || data.ownerId || data.userId,
    title: data.title || '',
    description: data.description || '',
    videoUrl: sanitizePlayableVideoUrl(rawUrl, d.id, 'reel', true),
    poster: data.poster ? resolveCdnAssetUrl(data.poster, data.visibility === 'private') : DEFAULT_POSTER_URL,
    channelId: data.channelId || (data.ownerId ? `channel-${data.ownerId}` : ''),
    views: data.views || 0,
    likes: data.likes || 0,
    commentsCount: data.commentsCount || 0,
    audioTrack: data.audioTrack || 'Original Audio',
    audioArtist: data.audioArtist || 'Vio Sounds',
    tags: Array.isArray(data.tags) ? data.tags : [],
    hashtags: Array.isArray(data.hashtags) ? data.hashtags : undefined,
    visibility: data.visibility || 'public',
    createdAt: createdMs ? new Date(createdMs).toISOString() : undefined,
    duration: typeof data.duration === 'number' ? data.duration : undefined,
    sourceObjectPath: data.sourceObjectPath,
    storagePath: data.storagePath,
    thumbnailStoragePath: data.thumbnailStoragePath,
    hlsOutputPrefix: data.hlsOutputPrefix,
    hlsManifestUrl: data.hlsManifestUrl,
    transcodingStatus: data.transcodingStatus || 'ready',
    streamQualities: data.streamQualities,
    category: data.category,
    language: data.language,
    monetizationEnabled: data.monetizationEnabled ?? true,
    filterStyle: data.filterStyle,
    filterPreset: data.filterPreset,
    trimStart: typeof data.trimStart === 'number' ? data.trimStart : undefined,
    trimEnd: typeof data.trimEnd === 'number' ? data.trimEnd : undefined,
    cropAspect: data.cropAspect,
    cropFit: data.cropFit,
    isMutedAudio: Boolean(data.isMutedAudio),
    _createdAtMs: createdMs,
  };
}

export function subscribeReels(callback: (reels: ReelItem[]) => void): Unsubscribe {
  const colRef = collection(db, COLLECTIONS.REELS);
  const publicMap = new Map<string, ReelItem & { _createdAtMs: number }>();
  const ownerMap = new Map<string, ReelItem & { _createdAtMs: number }>();

  const emitMerged = () => {
    const merged = new Map<string, ReelItem & { _createdAtMs: number }>();
    const currentUid = auth.currentUser?.uid;
    const isAdminUser = isCustomClaimAdminCached;

    publicMap.forEach((r, id) => {
      const isPrivate = r.visibility === 'private';
      const isOwner = Boolean(currentUid && r.ownerId === currentUid);
      if (!isPrivate || isOwner || isAdminUser) {
        merged.set(id, r);
      }
    });

    ownerMap.forEach((r, id) => {
      merged.set(id, r);
    });

    const reelList = Array.from(merged.values()).sort((a, b) => b._createdAtMs - a._createdAtMs);
    callback(reelList.map(({ _createdAtMs, ...rest }) => rest));
  };

  const publicQuery = query(colRef, where('visibility', '==', 'public'), orderBy('createdAt', 'desc'), limit(40));
  const unsubPublic = onSnapshot(
    publicQuery,
    (snapshot) => {
      publicMap.clear();
      snapshot.forEach((d) => {
        const mapped = mapReelDocSnapshot(d);
        if (mapped) publicMap.set(d.id, mapped);
      });
      emitMerged();
    },
    (error) => {
      console.warn(`Firestore listener warning (${COLLECTIONS.REELS} public):`, error?.message || error);
    }
  );

  let unsubOwner: Unsubscribe | null = null;
  const attachOwnerListener = (uid: string | undefined) => {
    if (unsubOwner) {
      unsubOwner();
      unsubOwner = null;
    }
    ownerMap.clear();
    if (!uid) {
      emitMerged();
      return;
    }
    const ownerQuery = query(colRef, where('ownerId', '==', uid), orderBy('createdAt', 'desc'), limit(40));
    unsubOwner = onSnapshot(
      ownerQuery,
      (snapshot) => {
        ownerMap.clear();
        snapshot.forEach((d) => {
          const mapped = mapReelDocSnapshot(d);
          if (mapped) ownerMap.set(d.id, mapped);
        });
        emitMerged();
      },
      (error) => {
        console.warn(`Firestore listener warning (${COLLECTIONS.REELS} owner):`, error?.message || error);
      }
    );
  };

  attachOwnerListener(auth.currentUser?.uid);
  const unsubAuth = auth.onAuthStateChanged((user) => {
    attachOwnerListener(user?.uid);
  });

  return () => {
    unsubPublic();
    if (unsubOwner) unsubOwner();
    unsubAuth();
  };
}

const viewedReelsInSession = new Set<string>();

export async function incrementReelViews(reelId: string): Promise<void> {
  if (viewedReelsInSession.has(reelId)) return;
  viewedReelsInSession.add(reelId);

  try {
    await recordVideoViewOnServer(reelId);
  } catch {
    // Non-fatal if server view endpoint is unavailable or Admin SDK IAM is not configured
  }
}

export async function updateReelDoc(
  reelId: string,
  updates: Partial<ReelItem>
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    const cleanUpdates: Record<string, any> = {};
    if (updates.title !== undefined) cleanUpdates.title = updates.title;
    if (updates.description !== undefined) cleanUpdates.description = updates.description;
    if (updates.visibility !== undefined) cleanUpdates.visibility = updates.visibility;
    if (updates.audioTrack !== undefined) cleanUpdates.audioTrack = updates.audioTrack;
    if (updates.tags !== undefined) cleanUpdates.tags = updates.tags;
    if (updates.language !== undefined) cleanUpdates.language = updates.language;
    if (updates.monetizationEnabled !== undefined) cleanUpdates.monetizationEnabled = updates.monetizationEnabled;
    if (updates.filterStyle !== undefined) cleanUpdates.filterStyle = updates.filterStyle;
    if (updates.filterPreset !== undefined) cleanUpdates.filterPreset = updates.filterPreset;

    await updateDoc(doc(db, COLLECTIONS.REELS, reelId), cleanUpdates);
  } catch (error) {
    console.warn(`Could not sync reel update for ${reelId} to Firestore:`, error);
  }
}

export async function deleteReelDoc(reelId: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const path = `${COLLECTIONS.REELS}/${reelId}`;
  await cleanupMediaAssetsFromServer(reelId);
  try {
    await deleteDoc(doc(db, COLLECTIONS.REELS, reelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addReelDoc(reel: ReelItem): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    throw new Error('Please sign in with Google to publish reels to cloud.');
  }
  const reelId = reel.id || `reel-${Date.now()}`;
  const path = `${COLLECTIONS.REELS}/${reelId}`;
  const ownerId = currentUser.uid;
  const now = Date.now();

  const docData = {
    id: reelId,
    ownerId,
    uploaderId: reel.uploaderId || ownerId,
    userId: ownerId,
    title: reel.title,
    description: reel.description || '',
    videoUrl: reel.videoUrl,
    poster: reel.poster,
    channelId: reel.channelId || `channel-${ownerId}`,
    views: reel.views || 0,
    likes: reel.likes || 0,
    commentsCount: reel.commentsCount || 0,
    audioTrack: reel.audioTrack || 'Original Sound',
    audioArtist: reel.audioArtist || 'Vio Creator',
    tags: reel.tags || [],
    ...(reel.hashtags ? { hashtags: reel.hashtags } : {}),
    visibility: reel.visibility || 'public',
    status: 'published',
    createdAt: now,
    updatedAt: now,
    ...(typeof reel.duration === 'number' ? { duration: reel.duration } : {}),
    ...(reel.sourceObjectPath ? { sourceObjectPath: reel.sourceObjectPath } : {}),
    ...(reel.storagePath ? { storagePath: reel.storagePath } : {}),
    ...(reel.thumbnailStoragePath ? { thumbnailStoragePath: reel.thumbnailStoragePath } : {}),
    ...(reel.hlsOutputPrefix ? { hlsOutputPrefix: reel.hlsOutputPrefix } : {}),
    ...(reel.hlsManifestUrl ? { hlsManifestUrl: reel.hlsManifestUrl } : {}),
    transcodingStatus: reel.transcodingStatus || (reel.sourceObjectPath ? 'pending' : 'ready'),
    ...(reel.streamQualities ? { streamQualities: reel.streamQualities } : {}),
    ...(reel.category ? { category: reel.category } : {}),
    ...(reel.language ? { language: reel.language } : {}),
    monetizationEnabled: reel.monetizationEnabled ?? true,
    ...(reel.filterStyle ? { filterStyle: reel.filterStyle } : {}),
    ...(reel.filterPreset ? { filterPreset: reel.filterPreset } : {}),
    ...(typeof reel.trimStart === 'number' ? { trimStart: reel.trimStart } : {}),
    ...(typeof reel.trimEnd === 'number' ? { trimEnd: reel.trimEnd } : {}),
    ...(reel.cropAspect ? { cropAspect: reel.cropAspect } : {}),
    ...(reel.cropFit ? { cropFit: reel.cropFit } : {}),
    isMutedAudio: Boolean(reel.isMutedAudio),
  };

  try {
    await setDoc(doc(db, COLLECTIONS.REELS, reelId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ----------------------------------------------------
// 4. COMMENTS COLLECTION
// ----------------------------------------------------
export function subscribeComments(
  targetId: string,
  callback: (comments: Comment[]) => void
): Unsubscribe {
  const colRef = collection(db, COLLECTIONS.COMMENTS);
  const q = query(colRef, where('targetId', '==', targetId), orderBy('createdAt', 'desc'), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const comms: Comment[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        comms.push({
          id: d.id,
          videoId: data.targetId || targetId,
          userId: data.userId,
          authorName: data.authorName || 'User',
          authorHandle: data.authorHandle || '@user',
          authorAvatar: data.authorAvatar || DEFAULT_AVATAR_URL,
          content: data.content || data.text || '',
          timestamp: data.timestamp || 'Just now',
          createdAt: getCreatedAtMillis(data.createdAt),
          likes: data.likes || 0,
          userLiked: false,
          userDisliked: false,
          isPinned: Boolean(data.isPinned),
          isEdited: Boolean(data.isEdited),
          replies: [],
        });
      });
      comms.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      callback(comms);
    },
    (error) => {
      console.warn(`Firestore listener warning (${COLLECTIONS.COMMENTS}?targetId=${targetId}):`, error?.message || error);
    }
  );
}

export async function addCommentDoc(
  targetId: string,
  content: string,
  authorName: string,
  authorAvatar: string,
  customId?: string,
  authorHandle?: string,
  targetType: 'video' | 'reel' = 'video'
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const safeContent = content.trim().slice(0, 2000);
  if (!safeContent) return;
  const commentId = customId || `comment-${Date.now()}`;
  const path = `${COLLECTIONS.COMMENTS}/${commentId}`;
  const userId = auth.currentUser.uid;
  const normalizedHandle = authorHandle
    ? (authorHandle.startsWith('@') ? authorHandle : `@${authorHandle}`)
    : `@${authorName.toLowerCase().replace(/\s+/g, '')}`;

  const docData = {
    id: commentId,
    targetId,
    targetType,
    userId,
    authorName: authorName.slice(0, 120),
    authorHandle: normalizedHandle.slice(0, 64),
    authorAvatar: authorAvatar.slice(0, 4096),
    content: safeContent,
    text: safeContent,
    likes: 0,
    dislikes: 0,
    repliesCount: 0,
    timestamp: 'Just now',
    createdAt: Date.now(),
  };

  try {
    const commentRef = doc(db, COLLECTIONS.COMMENTS, commentId);
    if (targetType === 'reel') {
      const reelRef = doc(db, COLLECTIONS.REELS, targetId);
      const reelSnap = await getDoc(reelRef);
      if (reelSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(commentRef, docData);
        batch.update(reelRef, {
          commentsCount: increment(1),
          lastCommentId: commentId,
        });
        await batch.commit();
        return;
      }
    }
    await setDoc(commentRef, docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleCommentReactionDoc(
  userId: string,
  commentId: string,
  type: 'like' | 'dislike'
): Promise<boolean> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId) return false;

  const likeId = `${authUid}_${commentId}`;
  const likeRef = doc(db, COLLECTIONS.LIKES, likeId);
  const commentRef = doc(db, COLLECTIONS.COMMENTS, commentId);

  try {
    const [existingSnap, commentSnap] = await Promise.all([getDoc(likeRef), getDoc(commentRef)]);
    if (!commentSnap.exists()) return false;

    if (existingSnap.exists()) {
      const prevType = existingSnap.data()?.type === 'dislike' ? 'dislike' : 'like';
      if (prevType === type) {
        const batch = writeBatch(db);
        batch.delete(likeRef);
        const field = type === 'like' ? 'likes' : 'dislikes';
        const curr = Number(commentSnap.data()?.[field] || 0);
        if (curr > 0) {
          batch.update(commentRef, { [field]: increment(-1) });
        }
        await batch.commit();
        return false;
      }

      const switchedDoc = {
        id: likeId,
        userId: authUid,
        targetId: commentId,
        targetType: 'comment',
        type,
        createdAt: Date.now(),
      };
      const batch = writeBatch(db);
      batch.set(likeRef, switchedDoc);
      const currLikes = Number(commentSnap.data()?.likes || 0);
      const currDislikes = Number(commentSnap.data()?.dislikes || 0);
      const updates: Record<string, any> = {};
      if (type === 'like') {
        updates.likes = increment(1);
        if (currDislikes > 0) updates.dislikes = increment(-1);
      } else {
        updates.dislikes = increment(1);
        if (currLikes > 0) updates.likes = increment(-1);
      }
      batch.update(commentRef, updates);
      await batch.commit();
      return true;
    }

    const newDoc = {
      id: likeId,
      userId: authUid,
      targetId: commentId,
      targetType: 'comment',
      type,
      createdAt: Date.now(),
    };
    const batch = writeBatch(db);
    batch.set(likeRef, newDoc);
    batch.update(commentRef, {
      [type === 'like' ? 'likes' : 'dislikes']: increment(1),
    });
    await batch.commit();
    return true;
  } catch (error) {
    console.warn(`Could not sync comment ${type} for ${commentId}:`, error);
    return false;
  }
}

export async function toggleCommentLikeDoc(commentId: string, nextLiked: boolean): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  await toggleCommentReactionDoc(uid, commentId, nextLiked ? 'like' : 'like');
}

export async function fetchRepliesForComments(
  commentIds: string[]
): Promise<Record<string, CommentReply[]>> {
  const result: Record<string, CommentReply[]> = {};
  const uniqueIds = Array.from(new Set(commentIds)).slice(0, 40);
  await Promise.all(
    uniqueIds.map(async (commentId) => {
      try {
        const snap = await getDocs(
          query(
            collection(db, COLLECTIONS.COMMENTS, commentId, 'replies'),
            orderBy('createdAt', 'asc'),
            limit(50)
          )
        );
        const list: CommentReply[] = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            id: d.id,
            commentId,
            authorName: data.authorName || 'User',
            authorHandle: data.authorHandle || '@user',
            authorAvatar: data.authorAvatar || DEFAULT_AVATAR_URL,
            content: data.content || '',
            timestamp: data.timestamp || 'Just now',
            likes: Number(data.likes || 0),
            userLiked: false,
          });
        });
        result[commentId] = list;
      } catch {
        // ignore subcollection read errors for non-cloud comment IDs
      }
    })
  );
  return result;
}

export async function addCommentReplyDoc(params: {
  commentId: string;
  content: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  replyId?: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeContent = params.content.trim().slice(0, 2000);
  if (!safeContent) return;

  const replyId = params.replyId || `rep-${Date.now()}`;
  const commentRef = doc(db, COLLECTIONS.COMMENTS, params.commentId);
  const replyRef = doc(db, COLLECTIONS.COMMENTS, params.commentId, 'replies', replyId);

  try {
    const commentSnap = await getDoc(commentRef);
    if (!commentSnap.exists()) return;
    const batch = writeBatch(db);
    batch.set(replyRef, {
      id: replyId,
      commentId: params.commentId,
      userId: uid,
      authorName: params.authorName.slice(0, 120),
      authorHandle: params.authorHandle.slice(0, 64),
      authorAvatar: params.authorAvatar.slice(0, 4096),
      content: safeContent,
      likes: 0,
      timestamp: 'Just now',
      createdAt: Date.now(),
    });
    batch.update(commentRef, {
      repliesCount: increment(1),
      lastReplyId: replyId,
    });
    await batch.commit();
  } catch (error) {
    console.warn(`Could not persist reply for comment ${params.commentId}:`, error);
  }
}

export async function updateCommentContentDoc(commentId: string, content: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const safeContent = content.trim().slice(0, 2000);
  if (!safeContent) return;
  try {
    await updateDoc(doc(db, COLLECTIONS.COMMENTS, commentId), {
      content: safeContent,
      text: safeContent,
      isEdited: true,
    });
  } catch (error) {
    console.warn(`Could not update comment ${commentId}:`, error);
  }
}

export async function pinCommentDoc(commentId: string, isPinned: boolean): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    await updateDoc(doc(db, COLLECTIONS.COMMENTS, commentId), {
      isPinned,
    });
  } catch (error) {
    console.warn(`Could not persist pin state for comment ${commentId}:`, error);
  }
}

export async function incrementCommentRepliesDoc(_commentId: string): Promise<void> {
  // Handled atomically by addCommentReplyDoc alongside /comments/{id}/replies/{replyId}
}

export async function deleteCommentDoc(commentId: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    await deleteDoc(doc(db, COLLECTIONS.COMMENTS, commentId));
  } catch (error) {
    console.warn(`Could not delete comment ${commentId}:`, error);
  }
}

// ----------------------------------------------------
// 5. LIKES COLLECTION
// ----------------------------------------------------
export async function toggleLike(
  userId: string,
  targetId: string,
  targetType: 'video' | 'reel' | 'comment',
  type: 'like' | 'dislike' = 'like'
): Promise<boolean> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId) {
    return false;
  }

  const likeId = `${authUid}_${targetId}`;
  const path = `${COLLECTIONS.LIKES}/${likeId}`;

  try {
    const likeRef = doc(db, COLLECTIONS.LIKES, likeId);
    const existingSnap = await getDoc(likeRef);
    const targetRef =
      targetType === 'video'
        ? doc(db, COLLECTIONS.VIDEOS, targetId)
        : targetType === 'reel'
        ? doc(db, COLLECTIONS.REELS, targetId)
        : null;
    const targetSnap = targetRef ? await getDoc(targetRef) : null;
    const hasTargetDoc = Boolean(targetRef && targetSnap?.exists());

    if (existingSnap.exists()) {
      const prevType = existingSnap.data()?.type === 'dislike' ? 'dislike' : 'like';
      if (prevType === type) {
        // Toggle off existing reaction atomically with target counter
        if (hasTargetDoc && targetRef && targetSnap) {
          const batch = writeBatch(db);
          batch.delete(likeRef);
          if (targetType === 'video') {
            const field = type === 'like' ? 'likes' : 'dislikes';
            const currentCount = Number(targetSnap.data()?.[field] || 0);
            if (currentCount > 0) {
              batch.update(targetRef, { [field]: increment(-1) });
            }
          } else if (targetType === 'reel' && type === 'like') {
            const currentLikes = Number(targetSnap.data()?.likes || 0);
            if (currentLikes > 0) {
              batch.update(targetRef, { likes: increment(-1) });
            }
          }
          await batch.commit();
        } else {
          await deleteDoc(likeRef);
        }
        return false;
      }

      // Switch reaction between 'like' <-> 'dislike' atomically
      const switchedDoc = {
        id: likeId,
        userId: authUid,
        targetId,
        targetType,
        type,
        createdAt: Date.now(),
      };
      if (hasTargetDoc && targetRef && targetSnap && targetType === 'video') {
        const batch = writeBatch(db);
        batch.set(likeRef, switchedDoc);
        const currentLikes = Number(targetSnap.data()?.likes || 0);
        const currentDislikes = Number(targetSnap.data()?.dislikes || 0);
        const targetUpdates: Record<string, any> = {};
        if (type === 'like') {
          targetUpdates.likes = increment(1);
          if (currentDislikes > 0) {
            targetUpdates.dislikes = increment(-1);
          }
        } else {
          targetUpdates.dislikes = increment(1);
          if (currentLikes > 0) {
            targetUpdates.likes = increment(-1);
          }
        }
        batch.update(targetRef, targetUpdates);
        await batch.commit();
      } else {
        await setDoc(likeRef, switchedDoc);
      }
      return true;
    } else {
      // Create new reaction atomically with target counter
      const newLikeDoc = {
        id: likeId,
        userId: authUid,
        targetId,
        targetType,
        type,
        createdAt: Date.now(),
      };
      if (hasTargetDoc && targetRef && (targetType === 'video' || (targetType === 'reel' && type === 'like'))) {
        const batch = writeBatch(db);
        batch.set(likeRef, newLikeDoc);
        if (targetType === 'video') {
          batch.update(targetRef, {
            [type === 'like' ? 'likes' : 'dislikes']: increment(1),
          });
        } else if (targetType === 'reel' && type === 'like') {
          batch.update(targetRef, {
            likes: increment(1),
          });
        }
        await batch.commit();
      } else {
        await setDoc(likeRef, newLikeDoc);
      }
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserReactions(
  userId: string
): Promise<{ likes: Set<string>; dislikes: Set<string> }> {
  const path = `${COLLECTIONS.LIKES}?userId=${userId}`;
  try {
    const q = query(collection(db, COLLECTIONS.LIKES), where('userId', '==', userId));
    const snap = await getDocs(q);
    const likes = new Set<string>();
    const dislikes = new Set<string>();
    snap.forEach((d) => {
      const data = d.data();
      if (data.type === 'dislike') {
        dislikes.add(data.targetId);
      } else {
        likes.add(data.targetId);
      }
    });
    return { likes, dislikes };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserLikes(userId: string): Promise<Set<string>> {
  const { likes } = await fetchUserReactions(userId);
  return likes;
}

// ----------------------------------------------------
// 6. SUBSCRIPTIONS COLLECTION
// ----------------------------------------------------
export async function toggleSubscription(
  userId: string,
  channelId: string,
  channelName: string,
  channelAvatar: string,
  notificationBell: 'all' | 'personalized' | 'none' = 'personalized'
): Promise<boolean> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId) return false;

  const subId = `${authUid}_${channelId}`;
  const path = `${COLLECTIONS.SUBSCRIPTIONS}/${subId}`;
  const subRef = doc(db, COLLECTIONS.SUBSCRIPTIONS, subId);
  const channelRef = doc(db, COLLECTIONS.CHANNELS, channelId);

  try {
    const [existingSnap, channelSnap] = await Promise.all([getDoc(subRef), getDoc(channelRef)]);
    const now = Date.now();

    if (existingSnap.exists()) {
      if (channelSnap.exists()) {
        const batch = writeBatch(db);
        batch.delete(subRef);
        const currSubs = Number(channelSnap.data()?.subscribersCount || 0);
        if (currSubs > 0) {
          batch.update(channelRef, {
            subscribersCount: increment(-1),
            updatedAt: now,
          });
        }
        await batch.commit();
      } else {
        await deleteDoc(subRef);
      }
      return false;
    } else {
      const subData = {
        id: subId,
        userId: authUid,
        channelId,
        channelName: (channelName || 'Creator').slice(0, 120),
        channelAvatar: (channelAvatar || '').slice(0, 4096),
        notificationBell,
        createdAt: now,
        updatedAt: now,
      };
      if (channelSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(subRef, subData);
        batch.update(channelRef, {
          subscribersCount: increment(1),
          updatedAt: now,
        });
        await batch.commit();
      } else {
        await setDoc(subRef, subData);
      }
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateSubscriptionNotificationBell(
  userId: string,
  channelId: string,
  bell: 'all' | 'personalized' | 'none'
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return;
  const subId = `${userId}_${channelId}`;
  try {
    await updateDoc(doc(db, COLLECTIONS.SUBSCRIPTIONS, subId), {
      notificationBell: bell,
      updatedAt: Date.now(),
    });
  } catch (error) {
    console.warn(`Could not update notification bell for ${channelId}:`, error);
  }
}

export async function fetchUserSubscriptionPrefs(
  userId: string
): Promise<Map<string, 'all' | 'personalized' | 'none'>> {
  const path = `${COLLECTIONS.SUBSCRIPTIONS}?userId=${userId}`;
  try {
    const q = query(collection(db, COLLECTIONS.SUBSCRIPTIONS), where('userId', '==', userId));
    const snap = await getDocs(q);
    const subs = new Map<string, 'all' | 'personalized' | 'none'>();
    snap.forEach((d) => {
      const data = d.data();
      if (data.channelId) {
        const bell =
          data.notificationBell === 'all' || data.notificationBell === 'none'
            ? data.notificationBell
            : 'personalized';
        subs.set(data.channelId, bell);
      }
    });
    return subs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserSubscriptions(userId: string): Promise<Set<string>> {
  const prefs = await fetchUserSubscriptionPrefs(userId);
  return new Set(prefs.keys());
}

// ----------------------------------------------------
// 7. FOLLOWERS COLLECTION
// ----------------------------------------------------
export async function toggleFollow(followerId: string, creatorId: string): Promise<boolean> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== followerId) return false;

  const followId = `${authUid}_${creatorId}`;
  const path = `${COLLECTIONS.FOLLOWERS}/${followId}`;
  const followRef = doc(db, COLLECTIONS.FOLLOWERS, followId);
  const channelRef = doc(db, COLLECTIONS.CHANNELS, creatorId);

  try {
    const [existing, channelSnap] = await Promise.all([getDoc(followRef), getDoc(channelRef)]);
    const now = Date.now();
    if (existing.exists()) {
      if (channelSnap.exists()) {
        const batch = writeBatch(db);
        batch.delete(followRef);
        const currFollowers = Number(channelSnap.data()?.followersCount || 0);
        if (currFollowers > 0) {
          batch.update(channelRef, {
            followersCount: increment(-1),
            updatedAt: now,
          });
        }
        await batch.commit();
      } else {
        await deleteDoc(followRef);
      }
      return false;
    } else {
      const followDoc = {
        id: followId,
        followerId: authUid,
        creatorId,
        createdAt: now,
      };
      if (channelSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(followRef, followDoc);
        batch.update(channelRef, {
          followersCount: increment(1),
          updatedAt: now,
        });
        await batch.commit();
      } else {
        await setDoc(followRef, followDoc);
      }
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserFollowing(userId: string): Promise<Set<string>> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) {
    return new Set();
  }
  try {
    const q = query(collection(db, COLLECTIONS.FOLLOWERS), where('followerId', '==', userId));
    const snap = await getDocs(q);
    const following = new Set<string>();
    snap.forEach((d) => {
      const creatorId = d.data()?.creatorId;
      if (creatorId) following.add(creatorId);
    });
    return following;
  } catch {
    return new Set();
  }
}

// ----------------------------------------------------
// 8. NOTIFICATIONS COLLECTION
// ----------------------------------------------------
export function subscribeNotifications(
  userId: string,
  callback: (notifications: NotificationItem[]) => void
): Unsubscribe {
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    return () => {};
  }

  const colRef = collection(db, COLLECTIONS.NOTIFICATIONS);
  const q = query(colRef, where('userId', '==', userId), limit(30));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: NotificationItem[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          type: data.type || 'upload',
          title: data.title || 'Notification',
          message: data.message || '',
          timestamp: data.timestamp || 'Just now',
          createdAt: data.createdAt || Date.now(),
          read: data.read ?? false,
          avatar: data.avatar,
          thumbnailUrl: data.thumbnailUrl,
          videoId: data.videoId,
          channelId: data.channelId,
        });
      });
      callback(items);
    },
    (error) => {
      if (!auth.currentUser) {
        console.warn('Notifications subscription skipped: user not signed into Firebase Auth.');
        return;
      }
      console.warn(`Firestore listener warning (${COLLECTIONS.NOTIFICATIONS}):`, error?.message || error);
    }
  );
}

export async function markNotificationAsRead(notificationId: string, read: boolean = true): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    await updateDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notificationId), {
      read,
    });
  } catch (error) {
    console.warn(`Could not update notification ${notificationId} read status:`, error);
  }
}

export async function deleteNotificationDoc(notificationId: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    await deleteDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notificationId));
  } catch (error) {
    console.warn(`Could not delete notification ${notificationId}:`, error);
  }
}

/**
 * 2. Authorized notification creation.
 * Automatically stamps senderId and fromUserId with auth.currentUser.uid to prevent impersonation.
 */
export async function createNotification(notification: {
  userId: string;
  type: NotificationItem['type'];
  title: string;
  message: string;
  avatar?: string;
  thumbnailUrl?: string;
  videoId?: string;
  channelId?: string;
}): Promise<void> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid) {
    console.warn('Cannot create notification: User is not authenticated.');
    return;
  }

  const serverRes = await createNotificationOnServer(notification);
  if (serverRes.success || !serverRes.fallbackToClient || notification.userId !== currentUid) {
    return;
  }

  const notifId = `notif-${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `${COLLECTIONS.NOTIFICATIONS}/${notifId}`;

  const docData = {
    id: notifId,
    userId: notification.userId,
    senderId: currentUid,
    fromUserId: currentUid,
    type: notification.type,
    title: notification.title,
    message: notification.message,
    avatar: notification.avatar || '',
    thumbnailUrl: notification.thumbnailUrl || '',
    videoId: notification.videoId || '',
    channelId: notification.channelId || '',
    read: false,
    timestamp: 'Just now',
    createdAt: Date.now(),
  };

  try {
    await setDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notifId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ----------------------------------------------------
// 9. WATCH HISTORY COLLECTION
// ----------------------------------------------------
export async function recordWatchHistory(
  userId: string,
  video: VideoItem,
  progressSeconds: number = 0
): Promise<void> {
  const historyId = `${userId}_${video.id}`;
  const path = `${COLLECTIONS.WATCH_HISTORY}/${historyId}`;

  try {
    await setDoc(doc(db, COLLECTIONS.WATCH_HISTORY, historyId), {
      id: historyId,
      userId,
      videoId: video.id,
      videoTitle: video.title,
      videoPoster: video.poster,
      videoDuration: video.duration,
      progressSeconds,
      completed: progressSeconds >= (video.duration * 0.9),
      watchedAt: Date.now(),
    });
  } catch (error) {
    console.warn('Could not record watch history:', error);
  }
}

export async function fetchWatchHistory(userId: string): Promise<any[]> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) {
    return [];
  }
  const path = `${COLLECTIONS.WATCH_HISTORY}?userId=${userId}`;
  try {
    const q = query(
      collection(db, COLLECTIONS.WATCH_HISTORY),
      where('userId', '==', userId),
      limit(50)
    );
    const snap = await getDocs(q);
    const results: any[] = [];
    snap.forEach((d) => results.push(d.data()));
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function removeWatchHistoryDoc(userId: string, videoId: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return;
  const historyId = `${userId}_${videoId}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.WATCH_HISTORY, historyId));
  } catch (error) {
    console.warn(`Could not delete watch history entry ${historyId}:`, error);
  }
}

export async function clearWatchHistoryDocs(userId: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return;
  try {
    const q = query(
      collection(db, COLLECTIONS.WATCH_HISTORY),
      where('userId', '==', userId),
      limit(100)
    );
    const snap = await getDocs(q);
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch (error) {
    console.warn('Could not clear watch history in Firestore:', error);
  }
}

// ----------------------------------------------------
// 9B. WATCH LATER COLLECTION
// ----------------------------------------------------
export async function fetchUserWatchLater(userId: string): Promise<string[]> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return [];
  try {
    const q = query(
      collection(db, COLLECTIONS.WATCH_LATER),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    const ids: string[] = [];
    snap.forEach((d) => {
      const videoId = d.data()?.videoId;
      if (typeof videoId === 'string' && videoId) ids.push(videoId);
    });
    return ids;
  } catch (error) {
    console.warn('Could not fetch watch later list:', error);
    return [];
  }
}

export async function toggleWatchLaterDoc(userId: string, videoId: string): Promise<boolean> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId || !videoId) return false;
  const docId = `${authUid}_${videoId}`;
  const docRef = doc(db, COLLECTIONS.WATCH_LATER, docId);
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await deleteDoc(docRef);
      return false;
    }
    await setDoc(docRef, {
      id: docId,
      userId: authUid,
      videoId,
      createdAt: Date.now(),
    });
    return true;
  } catch (error) {
    console.warn(`Could not sync watchLater for ${videoId}:`, error);
    return false;
  }
}

// ----------------------------------------------------
// 9C. SAVED REELS COLLECTION
// ----------------------------------------------------
export async function fetchUserSavedReels(userId: string): Promise<Set<string>> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return new Set();
  try {
    const q = query(
      collection(db, COLLECTIONS.SAVED_REELS),
      where('userId', '==', userId),
      limit(200)
    );
    const snap = await getDocs(q);
    const ids = new Set<string>();
    snap.forEach((d) => {
      const reelId = d.data()?.reelId;
      if (typeof reelId === 'string' && reelId) ids.add(reelId);
    });
    return ids;
  } catch (error) {
    console.warn('Could not fetch saved reels:', error);
    return new Set();
  }
}

export async function toggleSavedReelDoc(userId: string, reelId: string): Promise<boolean> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId || !reelId) return false;
  const docId = `${authUid}_${reelId}`;
  const docRef = doc(db, COLLECTIONS.SAVED_REELS, docId);
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await deleteDoc(docRef);
      return false;
    }
    await setDoc(docRef, {
      id: docId,
      userId: authUid,
      reelId,
      createdAt: Date.now(),
    });
    return true;
  } catch (error) {
    console.warn(`Could not sync savedReel for ${reelId}:`, error);
    return false;
  }
}

// ----------------------------------------------------
// 9D. BOOKMARKS COLLECTION
// ----------------------------------------------------
export async function fetchUserBookmarks(userId: string): Promise<Bookmark[]> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return [];
  try {
    const q = query(
      collection(db, COLLECTIONS.BOOKMARKS),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    const items: Bookmark[] = [];
    snap.forEach((d) => {
      const data = d.data();
      items.push({
        id: d.id,
        videoId: String(data.videoId || ''),
        time: Number(data.timestampSeconds ?? 0),
        label: String(data.label || data.note || 'Moment'),
        createdAt: getCreatedAtMillis(data.createdAt) || Date.now(),
      });
    });
    return items.filter((b) => Boolean(b.videoId));
  } catch (error) {
    console.warn('Could not fetch bookmarks:', error);
    return [];
  }
}

export async function addBookmarkDoc(userId: string, bookmark: Bookmark): Promise<void> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId || !bookmark.id || !bookmark.videoId) return;
  try {
    await setDoc(doc(db, COLLECTIONS.BOOKMARKS, bookmark.id), {
      id: bookmark.id,
      userId: authUid,
      videoId: bookmark.videoId,
      timestampSeconds: Math.max(0, Math.round(bookmark.time)),
      label: bookmark.label.slice(0, 120),
      createdAt: bookmark.createdAt || Date.now(),
      updatedAt: Date.now(),
    });
  } catch (error) {
    console.warn(`Could not save bookmark ${bookmark.id}:`, error);
  }
}

export async function updateBookmarkDoc(userId: string, bookmarkId: string, label: string): Promise<void> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId || !bookmarkId) return;
  try {
    await updateDoc(doc(db, COLLECTIONS.BOOKMARKS, bookmarkId), {
      label: label.slice(0, 120),
      updatedAt: Date.now(),
    });
  } catch (error) {
    console.warn(`Could not update bookmark ${bookmarkId}:`, error);
  }
}

export async function deleteBookmarkDoc(bookmarkId: string): Promise<void> {
  if (!auth.currentUser?.uid || !bookmarkId) return;
  try {
    await deleteDoc(doc(db, COLLECTIONS.BOOKMARKS, bookmarkId));
  } catch (error) {
    console.warn(`Could not delete bookmark ${bookmarkId}:`, error);
  }
}

export async function clearVideoBookmarksDocs(userId: string, videoId: string): Promise<void> {
  const authUid = auth.currentUser?.uid;
  if (!authUid || authUid !== userId || !videoId) return;
  try {
    const q = query(
      collection(db, COLLECTIONS.BOOKMARKS),
      where('userId', '==', authUid),
      limit(200)
    );
    const snap = await getDocs(q);
    const matching = snap.docs.filter((d) => d.data()?.videoId === videoId);
    await Promise.all(matching.map((d) => deleteDoc(d.ref)));
  } catch (error) {
    console.warn(`Could not clear bookmarks for video ${videoId}:`, error);
  }
}

// ----------------------------------------------------
// 10. PLAYLISTS COLLECTION
// ----------------------------------------------------
function sanitizePlaylistTitle(title: string): string {
  const trimmed = title.trim().slice(0, 150);
  return trimmed || 'Untitled Playlist';
}

function sanitizePlaylistVideoIds(videoIds: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const id of videoIds) {
    if (typeof id !== 'string') continue;
    const trimmed = id.trim();
    if (!trimmed || trimmed.length > 128 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
    if (cleaned.length >= 500) break;
  }
  return cleaned;
}

export async function createPlaylist(
  userId: string,
  title: string,
  description: string = '',
  isPublic: boolean = true,
  customId?: string,
  initialVideoIds: string[] = []
): Promise<string> {
  const playlistId = customId || `playlist-${Date.now()}`;
  const path = `${COLLECTIONS.PLAYLISTS}/${playlistId}`;
  const cleanTitle = sanitizePlaylistTitle(title);
  const cleanVideoIds = sanitizePlaylistVideoIds(initialVideoIds);
  const now = Date.now();

  try {
    await setDoc(doc(db, COLLECTIONS.PLAYLISTS, playlistId), {
      id: playlistId,
      userId,
      title: cleanTitle,
      description: description.slice(0, 1000),
      isPublic,
      isPrivate: !isPublic,
      videoIds: cleanVideoIds,
      videoCount: cleanVideoIds.length,
      createdAt: now,
      updatedAt: now,
    });
    return playlistId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserPlaylists(
  userId: string,
  callback: (playlists: PlaylistItem[]) => void
): Unsubscribe {
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    return () => {};
  }

  const colRef = collection(db, COLLECTIONS.PLAYLISTS);
  const q = query(colRef, where('userId', '==', userId), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PlaylistItem[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          userId: data.userId,
          title: data.title || 'Untitled Playlist',
          description: data.description || '',
          videoIds: Array.isArray(data.videoIds) ? data.videoIds : [],
          isPublic: data.isPublic ?? true,
          createdAt: getCreatedAtMillis(data.createdAt) || Date.now(),
          updatedAt: getCreatedAtMillis(data.updatedAt) || Date.now(),
        });
      });
      items.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      callback(items);
    },
    (error) => {
      console.warn(`Firestore listener warning (${COLLECTIONS.PLAYLISTS}):`, error?.message || error);
    }
  );
}

export async function fetchUserPlaylists(userId: string): Promise<PlaylistItem[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    return [];
  }
  const path = `${COLLECTIONS.PLAYLISTS}?userId=${userId}`;
  try {
    const q = query(collection(db, COLLECTIONS.PLAYLISTS), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    const items: PlaylistItem[] = [];
    snap.forEach((d) => {
      const data = d.data();
      items.push({
        id: d.id,
        userId: data.userId,
        title: data.title || 'Untitled Playlist',
        description: data.description || '',
        videoIds: Array.isArray(data.videoIds) ? data.videoIds : [],
        isPublic: data.isPublic ?? true,
        createdAt: getCreatedAtMillis(data.createdAt) || Date.now(),
        updatedAt: getCreatedAtMillis(data.updatedAt) || Date.now(),
      });
    });
    items.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function renamePlaylistDoc(
  playlistId: string,
  title: string
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const cleanTitle = sanitizePlaylistTitle(title);
  try {
    await updateDoc(doc(db, COLLECTIONS.PLAYLISTS, playlistId), {
      title: cleanTitle,
      updatedAt: Date.now(),
    });
  } catch (error) {
    console.warn(`Could not rename playlist ${playlistId}:`, error);
  }
}

export async function updatePlaylistVideosDoc(
  playlistId: string,
  videoIds: string[]
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const cleanVideoIds = sanitizePlaylistVideoIds(videoIds);
  try {
    await updateDoc(doc(db, COLLECTIONS.PLAYLISTS, playlistId), {
      videoIds: cleanVideoIds,
      videoCount: cleanVideoIds.length,
      updatedAt: Date.now(),
    });
  } catch (error) {
    console.warn(`Could not update playlist ${playlistId}:`, error);
  }
}

export async function deletePlaylistDoc(playlistId: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    await deleteDoc(doc(db, COLLECTIONS.PLAYLISTS, playlistId));
  } catch (error) {
    console.warn(`Could not delete playlist ${playlistId}:`, error);
  }
}

// ----------------------------------------------------
// 11. ANALYTICS COLLECTION
// ----------------------------------------------------
export async function recordStreamAnalytics(
  videoId: string,
  metrics: {
    views?: number;
    watchTimeSeconds?: number;
    bufferEvents?: number;
    rebufferingDurationMs?: number;
  }
): Promise<void> {
  if (!auth.currentUser?.uid) return;
  const analyticsId = `metric-${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  try {
    await setDoc(doc(db, COLLECTIONS.ANALYTICS, analyticsId), {
      id: analyticsId,
      videoId,
      userId: auth.currentUser.uid,
      ...metrics,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.warn('Could not record analytics:', error);
  }
}

// ----------------------------------------------------
// 12. REPORTS COLLECTION
// ----------------------------------------------------
export async function submitContentReport(
  targetId: string,
  targetType: 'video' | 'reel' | 'comment',
  reason: string,
  details: string = ''
): Promise<'cloud' | 'local'> {
  if (!auth.currentUser?.uid) {
    try {
      const existing = JSON.parse(localStorage.getItem('vio_local_reports') || '[]');
      existing.unshift({
        id: `report-${Date.now()}`,
        targetId,
        targetType,
        reason,
        details,
        createdAt: Date.now(),
      });
      localStorage.setItem('vio_local_reports', JSON.stringify(existing.slice(0, 50)));
    } catch {}
    return 'local';
  }

  const reportId = `report-${Date.now()}`;
  const path = `${COLLECTIONS.REPORTS}/${reportId}`;

  try {
    await setDoc(doc(db, COLLECTIONS.REPORTS, reportId), {
      id: reportId,
      userId: auth.currentUser.uid,
      targetId,
      targetType,
      reason,
      details,
      status: 'pending',
      createdAt: Date.now(),
    });
    return 'cloud';
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ----------------------------------------------------
// 13. CATEGORIES COLLECTION
// ----------------------------------------------------
export async function fetchCategories(): Promise<string[]> {
  try {
    const snap = await getDocs(collection(db, COLLECTIONS.CATEGORIES));
    if (snap.empty) {
      return CATEGORIES;
    }
    const list: string[] = [];
    snap.forEach((d) => {
      const name = d.data().name;
      if (name) list.push(name);
    });
    return list.length > 0 ? list : CATEGORIES;
  } catch {
    return CATEGORIES;
  }
}

// ----------------------------------------------------
// 14. SEARCH HISTORY COLLECTION
// ----------------------------------------------------
export async function recordSearchQuery(userId: string, queryText: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId || !queryText.trim()) return;
  const searchId = `search-${Date.now()}`;

  try {
    await setDoc(doc(db, COLLECTIONS.SEARCH_HISTORY, searchId), {
      id: searchId,
      userId,
      query: queryText.trim(),
      timestamp: Date.now(),
    });
  } catch (error) {
    console.warn('Could not save search history:', error);
  }
}

export interface MatchedVideoSuggestion {
  video: VideoItem;
  channelName: string;
  channelVerified: boolean;
}

export interface SearchSuggestionResults {
  channels: Channel[];
  videos: MatchedVideoSuggestion[];
  source: 'local' | 'firestore';
}

interface SearchCatalogCacheEntry {
  fetchedAt: number;
  uidKey: string;
  videos: VideoItem[];
  channels: Channel[];
}

const SEARCH_CATALOG_CACHE_TTL_MS = 45_000;
let searchCatalogCache: SearchCatalogCacheEntry | null = null;
let searchCatalogInFlight: Promise<{ videos: VideoItem[]; channels: Channel[] }> | null = null;

function scoreTextMatch(text: string | undefined, normalizedQuery: string): number {
  if (!text) return 0;
  const lower = text.toLowerCase();
  if (lower === normalizedQuery) return 140;
  if (lower.startsWith(normalizedQuery)) return 115;
  const words = lower.split(/[\s\-_:./|]+/);
  if (words.some((w) => w.startsWith(normalizedQuery))) return 95;
  if (lower.includes(normalizedQuery)) return 75;
  return 0;
}

function mapFirestoreChannelDoc(d: QueryDocumentSnapshot | DocumentSnapshot): Channel | null {
  const data = d.data();
  if (!data || !data.name) return null;
  const name = String(data.name);
  const rawHandle = typeof data.handle === 'string' && data.handle ? data.handle : `@${name.toLowerCase().replace(/\s+/g, '')}`;
  return {
    id: d.id,
    name,
    handle: rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`,
    avatar:
      typeof data.avatar === 'string' && data.avatar
        ? data.avatar
        : DEFAULT_AVATAR_URL,
    banner:
      typeof data.banner === 'string' && data.banner
        ? data.banner
        : DEFAULT_BANNER_URL,
    verified: Boolean(data.verified),
    subscribersCount: typeof data.subscribersCount === 'number' ? data.subscribersCount : 0,
    followersCount: typeof data.followersCount === 'number' ? data.followersCount : undefined,
    isSubscribed: false,
    notificationBell: 'none',
    bio: typeof data.bio === 'string' ? data.bio : '',
    joinedDate: typeof data.joinedDate === 'string' ? data.joinedDate : 'Joined recently',
    videoCount: typeof data.videoCount === 'number' ? data.videoCount : undefined,
  };
}

export function filterAndRankSearchSuggestions(params: {
  queryText: string;
  videos: VideoItem[];
  channels: Channel[];
  currentUid?: string;
  restrictedMode?: boolean;
  maxChannels?: number;
  maxVideos?: number;
  source?: 'local' | 'firestore';
}): SearchSuggestionResults {
  const {
    queryText,
    videos,
    channels,
    currentUid,
    restrictedMode = false,
    maxChannels = 4,
    maxVideos = 6,
    source = 'local',
  } = params;

  const q = queryText.trim().toLowerCase();
  if (!q) {
    return { channels: [], videos: [], source };
  }

  const channelMap = new Map<string, Channel>();
  channels.forEach((ch) => {
    if (ch?.id) channelMap.set(ch.id, ch);
  });

  // Ensure channels referenced by videos are also searchable
  videos.forEach((v) => {
    if (v.channel && v.channel.id && !channelMap.has(v.channel.id)) {
      channelMap.set(v.channel.id, v.channel);
    }
  });

  const rankedChannels: Array<{ channel: Channel; score: number }> = [];
  channelMap.forEach((ch) => {
    const nameScore = scoreTextMatch(ch.name, q);
    const cleanHandle = (ch.handle || '').replace(/^@/, '');
    const handleScore = Math.max(
      scoreTextMatch(ch.handle, q),
      scoreTextMatch(cleanHandle, q.replace(/^@/, ''))
    );
    const best = Math.max(nameScore, handleScore > 0 ? Math.min(handleScore, 85) : 0);
    if (best > 0) {
      rankedChannels.push({ channel: ch, score: best });
    }
  });

  rankedChannels.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.channel.subscribersCount || 0) - (a.channel.subscribersCount || 0);
  });

  const rankedVideos: Array<{ item: MatchedVideoSuggestion; score: number }> = [];
  const seenVideoIds = new Set<string>();

  for (const v of videos) {
    if (!v?.id || seenVideoIds.has(v.id)) continue;
    seenVideoIds.add(v.id);

    const isOwner = Boolean(
      currentUid && (v.ownerId === currentUid || v.uploaderId === currentUid || v.userId === currentUid)
    );
    const visibility = v.visibility || 'public';
    if (visibility !== 'public' && !isOwner) continue;
    if (restrictedMode && v.ageRestricted) continue;

    const ch = channelMap.get(v.channelId) || v.channel;
    const channelName = ch?.name || v.author || 'Vio Creator';
    const channelHandle = ch?.handle || '';

    const titleScore = scoreTextMatch(v.title, q);
    const channelNameScore = Math.max(
      scoreTextMatch(channelName, q),
      scoreTextMatch(channelHandle.replace(/^@/, ''), q.replace(/^@/, ''))
    );
    const categoryScore = scoreTextMatch(v.category, q) > 0 ? 35 : 0;
    const tagScore = Array.isArray(v.tags) && v.tags.some((tag) => tag.toLowerCase().includes(q)) ? 30 : 0;

    const bestScore = Math.max(
      titleScore,
      channelNameScore > 0 ? Math.min(68, Math.round(channelNameScore * 0.65)) : 0,
      categoryScore,
      tagScore
    );

    if (bestScore > 0) {
      rankedVideos.push({
        item: {
          video: v,
          channelName,
          channelVerified: Boolean(ch?.verified),
        },
        score: bestScore,
      });
    }
  }

  rankedVideos.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.item.video.views || 0) - (a.item.video.views || 0);
  });

  return {
    channels: rankedChannels.slice(0, maxChannels).map((r) => r.channel),
    videos: rankedVideos.slice(0, maxVideos).map((r) => r.item),
    source,
  };
}

async function fetchLiveSearchCatalog(currentUid?: string): Promise<{ videos: VideoItem[]; channels: Channel[] }> {
  const uidKey = currentUid || 'anon';
  const now = Date.now();

  if (
    searchCatalogCache &&
    searchCatalogCache.uidKey === uidKey &&
    now - searchCatalogCache.fetchedAt < SEARCH_CATALOG_CACHE_TTL_MS
  ) {
    return {
      videos: searchCatalogCache.videos,
      channels: searchCatalogCache.channels,
    };
  }

  if (searchCatalogInFlight) {
    return searchCatalogInFlight;
  }

  searchCatalogInFlight = (async () => {
    const publicVideosQuery = query(
      collection(db, COLLECTIONS.VIDEOS),
      where('visibility', '==', 'public'),
      limit(150)
    );
    const channelsQuery = query(collection(db, COLLECTIONS.CHANNELS), limit(100));

    const queries: Promise<any>[] = [getDocs(publicVideosQuery), getDocs(channelsQuery)];
    if (currentUid) {
      queries.push(
        getDocs(query(collection(db, COLLECTIONS.VIDEOS), where('ownerId', '==', currentUid), limit(50))).catch(
          () => null
        )
      );
    }

    const [videosSnap, channelsSnap, ownerVideosSnap] = await Promise.all(queries);

    const videoMap = new Map<string, VideoItem>();
    if (videosSnap) {
      videosSnap.forEach((d: QueryDocumentSnapshot) => {
        const mapped = mapVideoDocSnapshot(d);
        if (mapped) videoMap.set(mapped.id, mapped);
      });
    }
    if (ownerVideosSnap) {
      ownerVideosSnap.forEach((d: QueryDocumentSnapshot) => {
        const mapped = mapVideoDocSnapshot(d);
        if (mapped) videoMap.set(mapped.id, mapped);
      });
    }

    const fetchedChannels: Channel[] = [];
    if (channelsSnap) {
      channelsSnap.forEach((d: QueryDocumentSnapshot) => {
        const mapped = mapFirestoreChannelDoc(d);
        if (mapped) fetchedChannels.push(mapped);
      });
    }

    const result = {
      videos: Array.from(videoMap.values()),
      channels: fetchedChannels,
    };

    searchCatalogCache = {
      fetchedAt: Date.now(),
      uidKey,
      ...result,
    };

    return result;
  })().finally(() => {
    searchCatalogInFlight = null;
  });

  return searchCatalogInFlight;
}

export async function querySearchCatalogFromFirestore(params: {
  queryText: string;
  localVideos?: VideoItem[];
  localChannels?: Channel[];
  currentUid?: string;
  restrictedMode?: boolean;
  maxChannels?: number;
  maxVideos?: number;
}): Promise<SearchSuggestionResults> {
  const {
    queryText,
    localVideos = [],
    localChannels = [],
    currentUid,
    restrictedMode = false,
    maxChannels = 4,
    maxVideos = 6,
  } = params;

  try {
    const live = await fetchLiveSearchCatalog(currentUid);

    // Merge local and Firestore records (preferring local reactive state for current subscriber/like flags)
    const mergedVideosMap = new Map<string, VideoItem>();
    live.videos.forEach((v) => mergedVideosMap.set(v.id, v));
    localVideos.forEach((v) => mergedVideosMap.set(v.id, v));

    const mergedChannelsMap = new Map<string, Channel>();
    live.channels.forEach((ch) => mergedChannelsMap.set(ch.id, ch));
    localChannels.forEach((ch) => mergedChannelsMap.set(ch.id, ch));

    return filterAndRankSearchSuggestions({
      queryText,
      videos: Array.from(mergedVideosMap.values()),
      channels: Array.from(mergedChannelsMap.values()),
      currentUid,
      restrictedMode,
      maxChannels,
      maxVideos,
      source: 'firestore',
    });
  } catch {
    return filterAndRankSearchSuggestions({
      queryText,
      videos: localVideos,
      channels: localChannels,
      currentUid,
      restrictedMode,
      maxChannels,
      maxVideos,
      source: 'local',
    });
  }
}


// ----------------------------------------------------
// FIREBASE STORAGE UPLOAD HANDLER
// ----------------------------------------------------
function inferMediaContentType(file: File, folder: 'videos' | 'profileImages' | 'thumbnails'): string {
  if (file.type && (file.type.startsWith('video/') || file.type.startsWith('image/'))) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (folder === 'videos') {
    if (lower.endsWith('.mov')) return 'video/quicktime';
    if (lower.endsWith('.webm')) return 'video/webm';
    return 'video/mp4';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function formatStorageError(err: any): Error {
  const code = String(err?.code || '');
  const message = String(err?.message || err || '');
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return new Error(
      'Firebase Storage permission denied. Ensure you are signed in and Storage rules allow authenticated owner uploads.'
    );
  }
  if (code === 'storage/canceled') {
    return new Error('Upload was canceled. Click Retry Upload to start again.');
  }
  if (code === 'storage/bucket-not-found' || message.includes('does not exist') || message.includes('404')) {
    return new Error(
      'Firebase Storage bucket not provisioned yet. Open Firebase Console -> Storage -> Get Started to activate your Storage bucket, then click Retry Upload.'
    );
  }
  if (code === 'storage/quota-exceeded') {
    return new Error('Firebase Storage quota exceeded for this project.');
  }
  if (code === 'storage/retry-limit-exceeded') {
    return new Error('Network interrupted while uploading to Firebase Storage. Check your connection and click Retry Upload.');
  }
  return err instanceof Error ? err : new Error(message || 'Firebase Storage upload failed.');
}

export async function uploadMediaFileToFirebaseStorage(params: {
  file: File;
  folder?: 'videos' | 'profileImages' | 'thumbnails';
  videoId?: string;
  visibility?: 'public' | 'unlisted' | 'private';
  onProgress?: (progressPct: number, bytesTransferred: number, totalBytes: number) => void;
  onTaskCreated?: (task: UploadTask) => void;
}): Promise<{ downloadUrl: string; storagePath: string }> {
  const {
    file,
    folder = 'videos',
    videoId,
    visibility = 'public',
    onProgress,
    onTaskCreated,
  } = params;

  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    throw new Error('Please sign in to your Vio account before uploading files.');
  }

  if (folder === 'videos' && file.size > 500 * 1024 * 1024) {
    throw new Error(
      `Video file size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 500 MB Firebase Storage rule limit.`
    );
  }
  if ((folder === 'thumbnails' || folder === 'profileImages') && file.size > 5 * 1024 * 1024) {
    throw new Error(
      `Image file size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 5 MB limit.`
    );
  }

  const userId = currentUser.uid;
  const prefix = videoId ? `${videoId}_` : '';
  const cleanFileName = `${Date.now()}_${prefix}${file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`.slice(0, 140);
  const storagePath = `${folder}/${userId}/${cleanFileName}`;
  const storageRef = ref(storage, storagePath);
  const contentType = inferMediaContentType(file, folder);

  const uploadMetadata = {
    contentType,
    customMetadata: {
      userId,
      uploaderId: userId,
      uploadedAt: new Date().toISOString(),
      visibility,
      fileName: file.name,
      ...(videoId ? { videoId } : {}),
    },
  };

  return new Promise((resolve, reject) => {
    const uploadTask = uploadBytesResumable(storageRef, file, uploadMetadata);
    onTaskCreated?.(uploadTask);

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const pct =
          snapshot.totalBytes > 0
            ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
            : 0;
        onProgress?.(pct, snapshot.bytesTransferred, snapshot.totalBytes);
      },
      (error) => {
        console.error('Firebase Storage upload error:', error);
        reject(formatStorageError(error));
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve({ downloadUrl, storagePath });
        } catch (err) {
          console.error('Firebase Storage getDownloadURL error:', err);
          reject(formatStorageError(err));
        }
      }
    );
  });
}

export async function uploadFileToStorage(
  file: File,
  folder: 'videos' | 'profileImages' | 'thumbnails' = 'videos',
  onProgress?: (progressPct: number, bytesTransferred: number, totalBytes: number) => void,
  metadata?: { visibility?: 'public' | 'unlisted' | 'private'; [key: string]: any }
): Promise<string> {
  const result = await uploadMediaFileToFirebaseStorage({
    file,
    folder,
    visibility: metadata?.visibility || 'public',
    onProgress,
  });
  return result.downloadUrl;
}

/**
 * Shared image asset processor & uploader for profile avatars, banners, and video thumbnails.
 * Uploads directly to Firebase Storage when Firebase Auth is active; otherwise compresses
 * cleanly on canvas into a persistent Data URL for local/offline sessions.
 */
export async function compressImageToDataUrl(
  file: File,
  maxWidth: number = 960,
  quality: number = 0.82
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, or GIF).');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing canvas is unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadImageAsset(
  file: File,
  folder: 'profileImages' | 'thumbnails' = 'thumbnails',
  onProgress?: (progressPct: number) => void
): Promise<{ url: string; storage: 'cloud' }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (.jpg, .png, .webp).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error(`Image file (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 5 MB maximum limit.`);
  }

  if (!auth.currentUser?.uid) {
    throw new Error('Please sign in with Google or Email/Password to upload images to cloud storage.');
  }

  const downloadUrl = await uploadFileToStorage(
    file,
    folder,
    (pct) => onProgress?.(pct),
    { visibility: 'public' }
  );
  return { url: downloadUrl, storage: 'cloud' };
}

// ----------------------------------------------------
// INITIAL DATABASE SEEDING (DISABLED FOR PRODUCTION)
// Existing Firestore documents are never deleted or overwritten.
// Demo videos and sample reels are no longer auto-seeded.
// ----------------------------------------------------
export async function seedInitialFirestoreData(): Promise<void> {
  return;
}
