import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  UploadTask,
} from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import {
  STORY_MAX_OVERLAYS,
  STORY_MAX_STICKERS,
  StoryAuthorSummary,
  StoryItem,
  StoryMediaType,
  StoryPrivacySettings,
  StoryReactionRecord,
  StoryReplyRecord,
  StoryReplySetting,
  StorySticker,
  StoryTextOverlay,
  StoryViewRecord,
  StoryVisibility,
} from '../types/stories';
import {
  clampOverlays,
  clampStickers,
  clampStoryDuration,
  computeStoryExpiresAt,
  createDefaultStoryPrivacy,
  defaultStoryRateLimiter,
  isOwnedStoryStoragePath,
  isSafeStoryMediaUrl,
  isStoryExpired,
  isValidStoryId,
  sanitizePrivacyUidList,
  sanitizeStoryReply,
  sanitizeStoryText,
  validateStoryMediaFile,
} from './storyHelpers';
import { handleFirestoreError, OperationType } from './firebaseDatabaseService';

export const STORY_COLLECTIONS = {
  STORIES: 'stories',
  AUTHORS: 'storyAuthors',
  PRIVACY: 'storyPrivacy',
  SEEN: 'storySeen',
  GRANTS: 'storyGrants',
  RATE_LIMITS: 'storyRateLimits',
} as const;

const SEEN_CACHE_KEY_PREFIX = 'vio_story_seen_v1_';

function loadLocalSeenIds(uid: string): Set<string> {
  if (typeof window === 'undefined' || !uid) return new Set();
  try {
    const raw = localStorage.getItem(`${SEEN_CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

function saveLocalSeenIds(uid: string, ids: Set<string>): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    localStorage.setItem(`${SEEN_CACHE_KEY_PREFIX}${uid}`, JSON.stringify(Array.from(ids).slice(-500)));
  } catch {
    // ignore storage quota errors
  }
}

function mapStorageError(err: unknown): Error {
  const code = String((err as { code?: unknown } | null)?.code || '').toLowerCase();
  if (code.includes('bucket-not-found') || code.includes('no-default-bucket')) {
    return new Error(
      'Firebase Storage bucket is not set up yet. Enable Storage in Firebase Console to upload story media.'
    );
  }
  if (code.includes('unauthorized') || code.includes('permission')) {
    return new Error('You do not have permission to upload story media. Please sign in and verify Storage rules.');
  }
  if (code.includes('canceled')) {
    return new Error('Story upload was cancelled.');
  }
  if (code.includes('retry-limit-exceeded') || code.includes('network')) {
    return new Error('Network error while uploading story media. Please try again.');
  }
  return err instanceof Error
    ? err
    : new Error('Story media upload failed. Verify Firebase Storage setup and try again.');
}

export async function uploadStoryMedia(params: {
  file: File;
  storyId: string;
  onProgress?: (pct: number) => void;
  onTaskCreated?: (task: UploadTask) => void;
}): Promise<{
  downloadUrl: string;
  storagePath: string;
  mediaType: StoryMediaType;
  contentType: string;
}> {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('Please sign in to upload a story.');
  }
  if (!isValidStoryId(params.storyId)) {
    throw new Error('Invalid story identifier.');
  }
  const validation = validateStoryMediaFile(params.file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const ext = validation.mediaType === 'video' ? 'mp4' : 'jpg';
  const rawName = (params.file.name || `story.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeName = `${Date.now()}_${rawName}`.slice(0, 120);
  const storagePath = `stories/${user.uid}/${params.storyId}/${safeName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    let task: UploadTask;
    try {
      task = uploadBytesResumable(storageRef, params.file, {
        contentType: validation.contentType,
        customMetadata: {
          ownerId: user.uid,
          storyId: params.storyId,
          mediaType: validation.mediaType,
        },
      });
    } catch (err) {
      reject(mapStorageError(err));
      return;
    }

    params.onTaskCreated?.(task);
    task.on(
      'state_changed',
      (snap) => {
        const pct = snap.totalBytes > 0 ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0;
        params.onProgress?.(pct);
      },
      (err) => reject(mapStorageError(err)),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({
            downloadUrl,
            storagePath,
            mediaType: validation.mediaType,
            contentType: validation.contentType,
          });
        } catch (err) {
          reject(mapStorageError(err));
        }
      }
    );
  });
}

export async function fetchStoryPrivacy(uid: string): Promise<StoryPrivacySettings> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) {
    return createDefaultStoryPrivacy(uid);
  }
  try {
    const snap = await getDoc(doc(db, STORY_COLLECTIONS.PRIVACY, uid));
    if (!snap.exists()) {
      return createDefaultStoryPrivacy(uid);
    }
    const d = snap.data() as Partial<StoryPrivacySettings>;
    return {
      uid,
      defaultVisibility:
        d.defaultVisibility && ['public', 'followers', 'close_friends', 'private'].includes(d.defaultVisibility)
          ? d.defaultVisibility
          : 'public',
      closeFriendsIds: Array.isArray(d.closeFriendsIds) ? sanitizePrivacyUidList(d.closeFriendsIds, uid) : [],
      hiddenFromIds: Array.isArray(d.hiddenFromIds) ? sanitizePrivacyUidList(d.hiddenFromIds, uid) : [],
      allowReplies:
        d.allowReplies && ['everyone', 'followers', 'off'].includes(d.allowReplies)
          ? d.allowReplies
          : 'everyone',
      updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    };
  } catch {
    return createDefaultStoryPrivacy(uid);
  }
}

export async function saveStoryPrivacy(
  uid: string,
  settings: Omit<StoryPrivacySettings, 'uid' | 'updatedAt'>
): Promise<StoryPrivacySettings> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) {
    throw new Error('Please sign in to save story privacy settings.');
  }
  const payload: StoryPrivacySettings = {
    uid,
    defaultVisibility: ['public', 'followers', 'close_friends', 'private'].includes(settings.defaultVisibility)
      ? settings.defaultVisibility
      : 'public',
    closeFriendsIds: sanitizePrivacyUidList(settings.closeFriendsIds, uid),
    hiddenFromIds: sanitizePrivacyUidList(settings.hiddenFromIds, uid),
    allowReplies: ['everyone', 'followers', 'off'].includes(settings.allowReplies)
      ? settings.allowReplies
      : 'everyone',
    updatedAt: Date.now(),
  };

  try {
    await setDoc(doc(db, STORY_COLLECTIONS.PRIVACY, uid), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${STORY_COLLECTIONS.PRIVACY}/${uid}`);
  }
}

async function rebuildStoryAuthorSummary(
  ownerId: string,
  fallbackProfile?: {
    channelId: string;
    authorName: string;
    authorHandle: string;
    authorAvatar: string;
    authorVerified: boolean;
  }
): Promise<void> {
  const now = Date.now();
  const authorRef = doc(db, STORY_COLLECTIONS.AUTHORS, ownerId);

  try {
    const q = query(
      collection(db, STORY_COLLECTIONS.STORIES),
      where('ownerId', '==', ownerId),
      where('expiresAt', '>', now),
      limit(50)
    );
    const snap = await getDocs(q);
    let latestStoryAt = 0;
    let latestExpiresAt = 0;
    let storyCount = 0;
    let hasPublicStory = false;
    let hasFollowersStory = false;
    let hasCloseFriendsStory = false;
    let profile = fallbackProfile;

    snap.forEach((docSnap) => {
      const s = docSnap.data() as StoryItem;
      if (isStoryExpired(s, now)) return;
      storyCount += 1;
      if (s.createdAt > latestStoryAt) latestStoryAt = s.createdAt;
      if (s.expiresAt > latestExpiresAt) latestExpiresAt = s.expiresAt;
      if (s.visibility === 'public') hasPublicStory = true;
      if (s.visibility === 'followers') hasFollowersStory = true;
      if (s.visibility === 'close_friends') hasCloseFriendsStory = true;
      if (!profile) {
        profile = {
          channelId: s.channelId,
          authorName: s.authorName,
          authorHandle: s.authorHandle,
          authorAvatar: s.authorAvatar,
          authorVerified: s.authorVerified,
        };
      }
    });

    // Only advertise authors who have at least one non-private active story
    if (storyCount === 0 || (!hasPublicStory && !hasFollowersStory && !hasCloseFriendsStory)) {
      await deleteDoc(authorRef).catch(() => {});
      return;
    }

    if (!profile) return;
    const summary: StoryAuthorSummary = {
      ownerId,
      channelId: profile.channelId,
      authorName: profile.authorName.slice(0, 100),
      authorHandle: profile.authorHandle.slice(0, 60),
      authorAvatar: profile.authorAvatar.slice(0, 2048),
      authorVerified: Boolean(profile.authorVerified),
      latestStoryAt,
      latestExpiresAt,
      storyCount,
      hasPublicStory,
      hasFollowersStory,
      hasCloseFriendsStory,
      updatedAt: now,
    };
    await setDoc(authorRef, summary);
  } catch {
    // Non-fatal: summary sync can be retried on next story update
  }
}

export async function createStory(params: {
  storyId: string;
  ownerId: string;
  channelId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  authorVerified: boolean;
  mediaType: StoryMediaType;
  mediaUrl: string;
  storagePath: string;
  thumbnailUrl?: string;
  caption: string;
  textOverlays: StoryTextOverlay[];
  stickers: StorySticker[];
  durationSeconds: number;
  hasAudio: boolean;
  visibility: StoryVisibility;
  allowReplies: StoryReplySetting;
  closeFriendsIds: string[];
  hiddenFromIds: string[];
}): Promise<StoryItem> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== params.ownerId) {
    throw new Error('Please sign in to post a story.');
  }
  const rateCheck = defaultStoryRateLimiter.check('upload');
  if (!rateCheck.allowed) {
    throw new Error(rateCheck.reason);
  }
  if (!isValidStoryId(params.storyId) || !isValidStoryId(params.channelId)) {
    throw new Error('Invalid story or channel ID.');
  }
  if (!isSafeStoryMediaUrl(params.mediaUrl)) {
    throw new Error('Story media URL must be a valid HTTPS URL.');
  }
  if (!isOwnedStoryStoragePath(params.storagePath, params.ownerId)) {
    throw new Error('Story storage path must belong to your account.');
  }

  const now = Date.now();
  const expiresAt = computeStoryExpiresAt(now);
  const cleanOverlays = clampOverlays(params.textOverlays).slice(0, STORY_MAX_OVERLAYS);
  const cleanStickers = clampStickers(params.stickers).slice(0, STORY_MAX_STICKERS);
  const cleanCloseFriends = sanitizePrivacyUidList(params.closeFriendsIds, params.ownerId);
  const cleanHidden = sanitizePrivacyUidList(params.hiddenFromIds, params.ownerId);

  const story: StoryItem = {
    id: params.storyId,
    ownerId: params.ownerId,
    channelId: params.channelId,
    authorName: sanitizeStoryText(params.authorName, 100) || 'Creator',
    authorHandle: sanitizeStoryText(params.authorHandle, 60),
    authorAvatar: (params.authorAvatar || '').slice(0, 2048),
    authorVerified: Boolean(params.authorVerified),
    mediaType: params.mediaType,
    mediaUrl: params.mediaUrl,
    storagePath: params.storagePath,
    ...(params.thumbnailUrl && isSafeStoryMediaUrl(params.thumbnailUrl)
      ? { thumbnailUrl: params.thumbnailUrl }
      : {}),
    caption: sanitizeStoryText(params.caption),
    textOverlays: cleanOverlays,
    stickers: cleanStickers,
    durationSeconds: clampStoryDuration(params.durationSeconds, params.mediaType),
    hasAudio: Boolean(params.hasAudio),
    visibility: params.visibility,
    allowReplies: params.allowReplies,
    createdAt: now,
    expiresAt,
    expiresAtTimestamp: Timestamp.fromMillis(expiresAt),
    updatedAt: now,
  };

  const storyRef = doc(db, STORY_COLLECTIONS.STORIES, params.storyId);
  const rateRef = doc(db, STORY_COLLECTIONS.RATE_LIMITS, params.ownerId);

  // Batch atomically: story doc + server-time rate-limit doc + Close Friends ACL + Hide-From ACL
  const firstBatch = writeBatch(db);
  firstBatch.set(storyRef, story);
  firstBatch.set(
    rateRef,
    {
      uid: params.ownerId,
      lastUploadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  let opsUsed = 2;
  const overflowOps: Array<() => Promise<void>> = [];

  if (params.visibility === 'close_friends') {
    for (const friendUid of cleanCloseFriends) {
      const allowedRef = doc(db, STORY_COLLECTIONS.STORIES, params.storyId, 'allowedViewers', friendUid);
      const grantRef = doc(db, STORY_COLLECTIONS.GRANTS, friendUid, 'items', params.storyId);
      const allowedData = {
        uid: friendUid,
        storyId: params.storyId,
        ownerId: params.ownerId,
        grantedAt: now,
      };
      const grantData = {
        storyId: params.storyId,
        ownerId: params.ownerId,
        viewerUid: friendUid,
        expiresAt,
      };
      if (opsUsed + 2 <= 450) {
        firstBatch.set(allowedRef, allowedData);
        firstBatch.set(grantRef, grantData);
        opsUsed += 2;
      } else {
        overflowOps.push(async () => {
          const b = writeBatch(db);
          b.set(allowedRef, allowedData);
          b.set(grantRef, grantData);
          await b.commit();
        });
      }
    }
  }

  for (const hiddenUid of cleanHidden) {
    const hiddenRef = doc(db, STORY_COLLECTIONS.STORIES, params.storyId, 'hiddenViewers', hiddenUid);
    const hiddenData = {
      uid: hiddenUid,
      storyId: params.storyId,
      ownerId: params.ownerId,
      hiddenAt: now,
    };
    if (opsUsed + 1 <= 480) {
      firstBatch.set(hiddenRef, hiddenData);
      opsUsed += 1;
    } else {
      overflowOps.push(async () => {
        await setDoc(hiddenRef, hiddenData);
      });
    }
  }

  try {
    await firstBatch.commit();
    for (const fn of overflowOps) {
      await fn();
    }
    await rebuildStoryAuthorSummary(params.ownerId, {
      channelId: story.channelId,
      authorName: story.authorName,
      authorHandle: story.authorHandle,
      authorAvatar: story.authorAvatar,
      authorVerified: story.authorVerified,
    });
    return story;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${STORY_COLLECTIONS.STORIES}/${params.storyId}`);
  }
}

export async function updateStoryMetadata(
  storyId: string,
  ownerId: string,
  patch: Partial<Pick<StoryItem, 'caption' | 'visibility' | 'allowReplies' | 'textOverlays' | 'stickers'>>,
  acl?: { closeFriendsIds?: string[]; hiddenFromIds?: string[] }
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== ownerId) {
    throw new Error('Only the story owner can edit this story.');
  }
  const updates: Record<string, unknown> = { updatedAt: Date.now() };
  if (patch.caption !== undefined) updates.caption = sanitizeStoryText(patch.caption);
  if (patch.visibility !== undefined) updates.visibility = patch.visibility;
  if (patch.allowReplies !== undefined) updates.allowReplies = patch.allowReplies;
  if (patch.textOverlays !== undefined) updates.textOverlays = clampOverlays(patch.textOverlays);
  if (patch.stickers !== undefined) updates.stickers = clampStickers(patch.stickers);

  try {
    await updateDoc(doc(db, STORY_COLLECTIONS.STORIES, storyId), updates);

    if (acl?.closeFriendsIds && patch.visibility === 'close_friends') {
      const storySnap = await getDoc(doc(db, STORY_COLLECTIONS.STORIES, storyId));
      const expiresAt = Number(storySnap.data()?.expiresAt || computeStoryExpiresAt(Date.now()));
      const nextSet = new Set(sanitizePrivacyUidList(acl.closeFriendsIds, ownerId));
      const existingSnap = await getDocs(collection(db, STORY_COLLECTIONS.STORIES, storyId, 'allowedViewers'));
      const batch = writeBatch(db);
      let ops = 0;
      existingSnap.forEach((d) => {
        if (!nextSet.has(d.id) && ops < 450) {
          batch.delete(d.ref);
          batch.delete(doc(db, STORY_COLLECTIONS.GRANTS, d.id, 'items', storyId));
          ops += 2;
        }
      });
      for (const friendUid of nextSet) {
        if (ops + 2 > 450) break;
        batch.set(doc(db, STORY_COLLECTIONS.STORIES, storyId, 'allowedViewers', friendUid), {
          uid: friendUid,
          storyId,
          ownerId,
          grantedAt: Date.now(),
        });
        batch.set(doc(db, STORY_COLLECTIONS.GRANTS, friendUid, 'items', storyId), {
          storyId,
          ownerId,
          viewerUid: friendUid,
          expiresAt,
        });
        ops += 2;
      }
      if (ops > 0) await batch.commit();
    }

    await rebuildStoryAuthorSummary(ownerId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${STORY_COLLECTIONS.STORIES}/${storyId}`);
  }
}

export async function deleteStory(story: Pick<StoryItem, 'id' | 'ownerId' | 'storagePath'>): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== story.ownerId) {
    throw new Error('Only the story owner can delete this story.');
  }

  // Clean up subcollections best-effort before deleting story doc (so isStoryParentOwner passes)
  const subcollections = ['allowedViewers', 'hiddenViewers', 'views', 'reactions', 'replies'] as const;
  for (const sub of subcollections) {
    try {
      const snap = await getDocs(collection(db, STORY_COLLECTIONS.STORIES, story.id, sub));
      if (snap.empty) continue;
      const batch = writeBatch(db);
      let count = 0;
      snap.forEach((d) => {
        if (count < 450) {
          batch.delete(d.ref);
          count += 1;
          if (sub === 'allowedViewers') {
            batch.delete(doc(db, STORY_COLLECTIONS.GRANTS, d.id, 'items', story.id));
            count += 1;
          }
        }
      });
      await batch.commit();
    } catch {
      // continue cleanup
    }
  }

  try {
    await deleteDoc(doc(db, STORY_COLLECTIONS.STORIES, story.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${STORY_COLLECTIONS.STORIES}/${story.id}`);
  }

  // Remove underlying Firebase Storage media object (best-effort)
  if (story.storagePath && isOwnedStoryStoragePath(story.storagePath, story.ownerId)) {
    deleteObject(ref(storage, story.storagePath)).catch(() => {});
  }

  await rebuildStoryAuthorSummary(story.ownerId);
}

/**
 * Deletes the signed-in owner's expired stories and refreshes their storyAuthors ring entry.
 */
export async function cleanupExpiredOwnStories(ownerId: string): Promise<number> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== ownerId) return 0;
  try {
    const now = Date.now();
    const q = query(
      collection(db, STORY_COLLECTIONS.STORIES),
      where('ownerId', '==', ownerId),
      where('expiresAt', '<=', now),
      limit(20)
    );
    const snap = await getDocs(q);
    if (snap.empty) return 0;

    let deleted = 0;
    for (const d of snap.docs) {
      const item = d.data() as StoryItem;
      await deleteStory({ id: d.id, ownerId: item.ownerId, storagePath: item.storagePath }).catch(() => {});
      deleted += 1;
    }
    return deleted;
  } catch {
    return 0;
  }
}

export function subscribeActiveStoryAuthors(
  onData: (authors: StoryAuthorSummary[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const now = Date.now();
  const q = query(
    collection(db, STORY_COLLECTIONS.AUTHORS),
    where('latestExpiresAt', '>', now),
    orderBy('latestExpiresAt', 'desc'),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const currentNow = Date.now();
      const authors: StoryAuthorSummary[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as StoryAuthorSummary;
        if (d.latestExpiresAt > currentNow) {
          authors.push({ ...d, ownerId: docSnap.id });
        }
      });
      authors.sort((a, b) => b.latestStoryAt - a.latestStoryAt);
      onData(authors);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function fetchAuthorizedStoriesForAuthor(
  authorOwnerId: string,
  currentUserId: string | null
): Promise<StoryItem[]> {
  const now = Date.now();
  const byId = new Map<string, StoryItem>();

  // Owner sees all of their own unexpired stories (including private & close friends)
  if (currentUserId && currentUserId === authorOwnerId) {
    try {
      const q = query(
        collection(db, STORY_COLLECTIONS.STORIES),
        where('ownerId', '==', authorOwnerId),
        where('expiresAt', '>', now),
        orderBy('expiresAt', 'asc'),
        limit(25)
      );
      const snap = await getDocs(q);
      snap.forEach((d) => {
        const s = { ...(d.data() as StoryItem), id: d.id };
        if (!isStoryExpired(s, now)) byId.set(s.id, s);
      });
    } catch {
      return [];
    }
    return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  }

  // 1. Public unexpired stories (rules also deny blocked or hidden viewers)
  const publicPromise = getDocs(
    query(
      collection(db, STORY_COLLECTIONS.STORIES),
      where('ownerId', '==', authorOwnerId),
      where('visibility', '==', 'public'),
      where('expiresAt', '>', now),
      orderBy('expiresAt', 'asc'),
      limit(10)
    )
  )
    .then((snap) => {
      snap.forEach((d) => {
        const s = { ...(d.data() as StoryItem), id: d.id };
        if (!isStoryExpired(s, now)) byId.set(s.id, s);
      });
    })
    .catch(() => {});

  // 2. Followers-only stories (rules reject cleanly if caller isn't a follower / is blocked / hidden)
  const followersPromise = currentUserId
    ? getDocs(
        query(
          collection(db, STORY_COLLECTIONS.STORIES),
          where('ownerId', '==', authorOwnerId),
          where('visibility', '==', 'followers'),
          where('expiresAt', '>', now),
          orderBy('expiresAt', 'asc'),
          limit(10)
        )
      )
        .then((snap) => {
          snap.forEach((d) => {
            const s = { ...(d.data() as StoryItem), id: d.id };
            if (!isStoryExpired(s, now)) byId.set(s.id, s);
          });
        })
        .catch(() => {})
    : Promise.resolve();

  // 3. Close Friends stories granted to this viewer via private /storyGrants/{viewerUid}/items
  const grantsPromise = currentUserId
    ? getDocs(
        query(
          collection(db, STORY_COLLECTIONS.GRANTS, currentUserId, 'items'),
          where('ownerId', '==', authorOwnerId),
          where('expiresAt', '>', now),
          limit(10)
        )
      )
        .then(async (grantSnap) => {
          const fetches = grantSnap.docs.map(async (gd) => {
            try {
              const sSnap = await getDoc(doc(db, STORY_COLLECTIONS.STORIES, gd.id));
              if (!sSnap.exists()) return;
              const s = { ...(sSnap.data() as StoryItem), id: sSnap.id };
              if (!isStoryExpired(s, now)) byId.set(s.id, s);
            } catch {
              // Revoked, hidden, blocked, or expired
            }
          });
          await Promise.all(fetches);
        })
        .catch(() => {})
    : Promise.resolve();

  await Promise.all([publicPromise, followersPromise, grantsPromise]);
  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}

export async function fetchMySeenStoryIds(uid: string): Promise<Set<string>> {
  const local = loadLocalSeenIds(uid);
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return local;
  try {
    const snap = await getDocs(
      query(collection(db, STORY_COLLECTIONS.SEEN, uid, 'items'), limit(250))
    );
    snap.forEach((d) => local.add(d.id));
    saveLocalSeenIds(uid, local);
  } catch {
    // keep cached seen IDs
  }
  return local;
}

export async function markStorySeen(params: {
  story: Pick<StoryItem, 'id' | 'ownerId'>;
  viewerUid: string;
  viewerName: string;
  viewerHandle: string;
  viewerAvatar: string;
}): Promise<void> {
  const { story, viewerUid, viewerName, viewerHandle, viewerAvatar } = params;
  if (!auth.currentUser?.uid || auth.currentUser.uid !== viewerUid) return;

  const rateCheck = defaultStoryRateLimiter.check('view');
  if (!rateCheck.allowed) return;

  const now = Date.now();
  const seen = loadLocalSeenIds(viewerUid);
  seen.add(story.id);
  saveLocalSeenIds(viewerUid, seen);

  // Record cross-device seen marker (private to viewer)
  setDoc(doc(db, STORY_COLLECTIONS.SEEN, viewerUid, 'items', story.id), {
    storyId: story.id,
    ownerId: story.ownerId,
    seenAt: now,
  }).catch(() => {});

  // Do not record the owner viewing their own story in the viewer list
  if (viewerUid === story.ownerId) return;

  try {
    await setDoc(doc(db, STORY_COLLECTIONS.STORIES, story.id, 'views', viewerUid), {
      viewerUid,
      storyId: story.id,
      viewerName: sanitizeStoryText(viewerName, 100) || 'Viewer',
      viewerHandle: sanitizeStoryText(viewerHandle, 60),
      viewerAvatar: (viewerAvatar || '').slice(0, 2048),
      viewedAt: now,
    });
  } catch {
    // Already viewed (immutable) or unauthorized
  }
}

export async function reactToStory(params: {
  storyId: string;
  reactorUid: string;
  reactorName: string;
  reactorHandle: string;
  reactorAvatar: string;
  emoji: string;
}): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== params.reactorUid) {
    throw new Error('Please sign in to react to stories.');
  }
  const rateCheck = defaultStoryRateLimiter.check('reaction');
  if (!rateCheck.allowed) {
    throw new Error(rateCheck.reason);
  }
  const cleanEmoji = params.emoji.trim().slice(0, 16);
  if (!cleanEmoji) throw new Error('Invalid reaction.');
  const now = Date.now();
  try {
    await setDoc(doc(db, STORY_COLLECTIONS.STORIES, params.storyId, 'reactions', params.reactorUid), {
      reactorUid: params.reactorUid,
      storyId: params.storyId,
      reactorName: sanitizeStoryText(params.reactorName, 100) || 'Viewer',
      reactorHandle: sanitizeStoryText(params.reactorHandle, 60),
      reactorAvatar: (params.reactorAvatar || '').slice(0, 2048),
      emoji: cleanEmoji,
      createdAt: now,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${STORY_COLLECTIONS.STORIES}/${params.storyId}/reactions/${params.reactorUid}`
    );
  }
}

export async function replyToStory(params: {
  story: Pick<StoryItem, 'id' | 'ownerId'>;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatar: string;
  text: string;
}): Promise<StoryReplyRecord> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== params.senderId) {
    throw new Error('Please sign in to reply to stories.');
  }
  const rateCheck = defaultStoryRateLimiter.check('reply');
  if (!rateCheck.allowed) {
    throw new Error(rateCheck.reason);
  }
  const cleanText = sanitizeStoryReply(params.text);
  if (!cleanText) {
    throw new Error('Reply cannot be empty.');
  }
  const replyId = `sr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: StoryReplyRecord = {
    id: replyId,
    storyId: params.story.id,
    storyOwnerId: params.story.ownerId,
    senderId: params.senderId,
    senderName: sanitizeStoryText(params.senderName, 100) || 'Viewer',
    senderHandle: sanitizeStoryText(params.senderHandle, 60),
    senderAvatar: (params.senderAvatar || '').slice(0, 2048),
    text: cleanText,
    createdAt: Date.now(),
  };

  try {
    await setDoc(doc(db, STORY_COLLECTIONS.STORIES, params.story.id, 'replies', replyId), record);
    return record;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `${STORY_COLLECTIONS.STORIES}/${params.story.id}/replies/${replyId}`
    );
  }
}

export async function fetchStoryOwnerInsights(
  storyId: string,
  ownerId: string
): Promise<{
  views: StoryViewRecord[];
  reactions: StoryReactionRecord[];
  replies: StoryReplyRecord[];
}> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== ownerId) {
    return { views: [], reactions: [], replies: [] };
  }
  const [viewsSnap, reactionsSnap, repliesSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, STORY_COLLECTIONS.STORIES, storyId, 'views'),
        orderBy('viewedAt', 'desc'),
        limit(100)
      )
    ).catch(() => null),
    getDocs(
      query(
        collection(db, STORY_COLLECTIONS.STORIES, storyId, 'reactions'),
        orderBy('updatedAt', 'desc'),
        limit(100)
      )
    ).catch(() => null),
    getDocs(
      query(
        collection(db, STORY_COLLECTIONS.STORIES, storyId, 'replies'),
        orderBy('createdAt', 'desc'),
        limit(100)
      )
    ).catch(() => null),
  ]);

  const views: StoryViewRecord[] = [];
  viewsSnap?.forEach((d) => views.push(d.data() as StoryViewRecord));

  const reactions: StoryReactionRecord[] = [];
  reactionsSnap?.forEach((d) => reactions.push(d.data() as StoryReactionRecord));

  const replies: StoryReplyRecord[] = [];
  repliesSnap?.forEach((d) => replies.push(d.data() as StoryReplyRecord));

  return { views, reactions, replies };
}

export async function fetchMyStoryReaction(
  storyId: string,
  viewerUid: string
): Promise<string | null> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== viewerUid) return null;
  try {
    const snap = await getDoc(doc(db, STORY_COLLECTIONS.STORIES, storyId, 'reactions', viewerUid));
    if (!snap.exists()) return null;
    const emoji = snap.data()?.emoji;
    return typeof emoji === 'string' ? emoji : null;
  } catch {
    return null;
  }
}
