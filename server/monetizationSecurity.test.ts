import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OWNER_ADMIN_EMAIL,
  MIN_WITHDRAWAL_USD,
  calculateRevenueSplitCents,
  computeCreatorMonetizationSummary,
  computePlatformAdminMonetizationOverview,
  maskPayoutAccount,
  validatePayoutProfileInput,
  validatePaymentReference,
  validateWithdrawalRequestInput,
  isValidWithdrawalStatusTransition,
  isVerifiedOwnerOrClaimAdmin,
} from './monetizationHelpers';
import {
  createCreatorWithdrawalTransaction,
  creditCreatorEarningsLedger,
  FirestoreDbLike,
  updateWithdrawalStatusTransaction,
} from './monetizationService';
import { requireAdminAuth } from './managementRoutes';
import {
  VERIFIED_FIRESTORE_DATABASE_ID,
  VERIFIED_GCP_PROJECT_ID,
  VERIFIED_STORAGE_BUCKET,
  VERIFIED_TRANSCODER_LOCATION,
  isValidFirestoreDatabaseId,
  isValidGcsBucketName,
  parseCorsAllowedOrigins,
  resolveAppCheckEnforcement,
  resolvePlaybackTokenSecret,
  resolveServerEnvironmentConfig,
} from './config';
import {
  isFirestoreAdminFallbackError,
  isSafeAssetOrHttpsUrl,
  isOriginAllowedByPolicy,
  isValidResourceId,
  sanitizeLogError,
} from './securityHelpers';
import {
  createPlaybackToken,
  isAuthorizedForMedia,
  isOwnedMediaObjectPath,
  lookupMediaRecord,
  resolveFallbackMediaUrl,
  rewriteHlsPlaylist,
  verifyPlaybackToken,
} from './playbackService';
import {
  OriginEdgeCache,
  getMediaCachePolicy,
  resolveCdnOrOriginUrl,
} from './cdnService';
import { calculateRevenueSplit } from '../src/utils/revenueSharing';
import {
  ApiRequestError,
  normalizeBaseUrl,
  parseSafeJsonResponse,
} from '../src/config/apiConfig';

// 1. Revenue split invariant: 30% Creator / 70% Platform Owner with zero penny drift
for (const gross of [0.01, 0.33, 1.99, 19.99, 100, 249.95, 1000.33]) {
  const srv = calculateRevenueSplitCents(gross);
  const cli = calculateRevenueSplit(gross);
  assert.equal(srv.creatorPercentage, 30);
  assert.equal(srv.platformPercentage, 70);
  assert.equal(cli.totalEarnings, srv.grossUsd, `Gross mismatch for ${gross}`);
  assert.equal(cli.creatorShare, srv.creatorShareUsd, `Creator share mismatch for ${gross}`);
  assert.equal(cli.platformShare, srv.platformShareUsd, `Platform share mismatch for ${gross}`);
  assert.equal(cli.creatorPercentage, srv.creatorPercentage);
  assert.equal(cli.platformPercentage, srv.platformPercentage);
}
assert.equal(calculateRevenueSplitCents(0).creatorShareUsd, 0);
assert.equal(calculateRevenueSplitCents(-50).platformShareUsd, 0);

// 2. Payout profile validation (XSS/CRLF + method rules)
assert.equal(validatePayoutProfileInput('crypto', '0x123').valid, false);
assert.equal(validatePayoutProfileInput('upi', '<script>@bank').valid, false);
assert.equal(validatePayoutProfileInput('upi', 'invalid_upi_without_at').valid, false);
assert.equal(validatePayoutProfileInput('upi', 'creator.vio@okaxis', 'Creator Name').valid, true);
assert.equal(validatePayoutProfileInput('paypal', 'bad-email').valid, false);
assert.equal(validatePayoutProfileInput('paypal', 'creator@payments.org').valid, true);
assert.equal(validatePayoutProfileInput('bank', '1234').valid, false);
assert.equal(validatePayoutProfileInput('bank', 'HDFC0001234 / 501002345678').valid, true);

// 3. Withdrawal threshold ($100 minimum) & balance checks
assert.equal(MIN_WITHDRAWAL_USD, 100);
assert.equal(
  validateWithdrawalRequestInput({
    amountUsd: 100,
    availableBalanceUsd: 250,
    hasPayoutProfile: false,
  }).code,
  'PAYOUT_PROFILE_REQUIRED'
);
assert.equal(
  validateWithdrawalRequestInput({
    amountUsd: 100,
    availableBalanceUsd: 250,
    hasPayoutProfile: true,
    hasPendingWithdrawal: true,
  }).code,
  'PENDING_WITHDRAWAL_EXISTS'
);
assert.equal(
  validateWithdrawalRequestInput({
    amountUsd: 99.99,
    availableBalanceUsd: 250,
    hasPayoutProfile: true,
  }).code,
  'BELOW_MINIMUM_THRESHOLD'
);
assert.equal(
  validateWithdrawalRequestInput({
    amountUsd: 300,
    availableBalanceUsd: 250,
    hasPayoutProfile: true,
  }).code,
  'INSUFFICIENT_VERIFIED_BALANCE'
);
const okWithdraw = validateWithdrawalRequestInput({
  amountUsd: 125.5,
  availableBalanceUsd: 250,
  hasPayoutProfile: true,
});
assert.equal(okWithdraw.valid, true);
assert.equal(okWithdraw.normalizedAmountUsd, 125.5);

// 4. Fail-closed Owner Admin access control
assert.equal(
  isVerifiedOwnerOrClaimAdmin({
    uid: 'u-1',
    email: 'random@user.com',
    emailVerified: true,
    customClaimAdmin: false,
  }).isAdmin,
  false
);
assert.equal(
  isVerifiedOwnerOrClaimAdmin({
    uid: 'u-owner-unverified',
    email: OWNER_ADMIN_EMAIL,
    emailVerified: false,
  }).isAdmin,
  false,
  'Unverified owner email must NOT pass admin gate'
);
assert.equal(
  isVerifiedOwnerOrClaimAdmin({
    uid: 'u-owner',
    email: 'KashishVerma8218@gmail.com',
    emailVerified: true,
  }).reason,
  'owner_email'
);
assert.equal(
  isVerifiedOwnerOrClaimAdmin({
    uid: 'u-claim',
    email: 'mod@viostreaming.app',
    customClaimAdmin: true,
  }).reason,
  'custom_claim'
);
assert.equal(
  isVerifiedOwnerOrClaimAdmin({
    uid: 'u-doc',
    email: 'ops@viostreaming.app',
    isAdminsCollectionMember: true,
  }).reason,
  'admins_doc'
);

// 5. Playback HMAC token signing & tamper/expiry rejection
const validToken = createPlaybackToken('vid-123', 'user-abc', 3600, {
  collectionName: 'videos',
  visibility: 'private',
  ownerId: 'user-abc',
});
const decoded = verifyPlaybackToken(validToken, 'vid-123');
assert.ok(decoded && decoded.uid === 'user-abc' && decoded.vis === 'private');
assert.equal(verifyPlaybackToken(validToken, 'vid-other'), null, 'Token must fail for wrong videoId');
assert.equal(verifyPlaybackToken(`${validToken}tamper`, 'vid-123'), null, 'Tampered signature must fail');
const expiredToken = createPlaybackToken('vid-123', 'user-abc', -5);
assert.equal(verifyPlaybackToken(expiredToken, 'vid-123'), null, 'Expired token must fail');

// 6. CORS origin allowlist & security helper assertions
assert.equal(isOriginAllowedByPolicy('https://localhost'), true, 'Capacitor Android HTTPS origin allowed');
assert.equal(isOriginAllowedByPolicy('capacitor://localhost'), true, 'Capacitor scheme allowed');
assert.equal(
  isOriginAllowedByPolicy('https://vio-streaming-xyz.run.app', undefined, {
    appUrl: 'https://vio-streaming-xyz.run.app',
    corsAllowedOrigins: [],
  }),
  true
);
assert.equal(
  isOriginAllowedByPolicy('https://evil-attacker.invalid', undefined, {
    appUrl: 'https://vio-streaming-xyz.run.app',
    corsAllowedOrigins: ['https://vio-streaming-xyz.run.app'],
  }),
  false,
  'Arbitrary external origin must be rejected when allowlist is set'
);

assert.equal(isValidResourceId('video_123-abc'), true);
assert.equal(isValidResourceId('../etc/passwd'), false);
assert.equal(isSafeAssetOrHttpsUrl('https://storage.googleapis.com/bucket/clip.mp4'), true);
assert.equal(isSafeAssetOrHttpsUrl('/api/media/object/abc'), true);
assert.equal(isSafeAssetOrHttpsUrl('/api/../secret'), false);
assert.equal(isSafeAssetOrHttpsUrl('javascript:alert(1)'), false);

const redacted = sanitizeLogError(
  new Error('Fetch failed for https://host/play?pt=secret.sig&X-Goog-Signature=abc123 Bearer eyJhbGci')
);
assert.ok(!redacted.includes('secret.sig'));
assert.ok(!redacted.includes('abc123'));
assert.ok(!redacted.includes('eyJhbGci'));

// 7. Static source hygiene & production readiness checks
const watchSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WatchView.tsx'), 'utf8');
assert.ok(!watchSrc.includes('100K followers'), 'WatchView must not contain 100K followers fallback');
const reelsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ReelsView.tsx'), 'utf8');
assert.ok(!reelsSrc.includes('Blender Animation Studios'), 'ReelsView must not bundle hardcoded demo SHORTS_SERIES');
const settingsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/SettingsModal.tsx'), 'utf8');
assert.ok(settingsSrc.includes('/privacy-policy.html'), 'SettingsModal must link privacy-policy.html');
assert.ok(settingsSrc.includes('/terms.html'), 'SettingsModal must link terms.html');

assert.equal(
  fs.existsSync(path.resolve(process.cwd(), 'src/data/sampleVideos.ts')),
  false,
  'Unused demo file src/data/sampleVideos.ts must be deleted'
);

const dbServiceSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firebaseDatabaseService.ts'), 'utf8');
assert.ok(!dbServiceSrc.includes("'channel-blender'"), 'firebaseDatabaseService must not fall back to channel-blender');
const uploadModalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/VideoUploadModal.tsx'), 'utf8');
assert.ok(!uploadModalSrc.includes("'channel-blender'"), 'VideoUploadModal must not fall back to channel-blender');

const authCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AuthContext.tsx'), 'utf8');
assert.ok(authCtxSrc.includes('sendPasswordResetEmail'), 'AuthContext must support sendPasswordResetEmail');
const authModalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthModal.tsx'), 'utf8');
assert.ok(authModalSrc.includes('Forgot password?'), 'AuthModal must expose Forgot password? recovery UI');

const manifestJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.json'), 'utf8'));
assert.equal(manifestJson.background_color, '#080D1C', 'PWA manifest background_color must match VIO Dark Navy');
assert.equal(manifestJson.theme_color, '#155EEF', 'PWA manifest theme_color must match VIO Royal Blue');

const androidManifestXml = fs.readFileSync(
  path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
  'utf8'
);
assert.ok(
  androidManifestXml.includes('android:networkSecurityConfig="@xml/network_security_config"'),
  'AndroidManifest must enforce network_security_config'
);
assert.ok(
  androidManifestXml.includes('android:scheme="viostreaming"'),
  'AndroidManifest must register deep link scheme'
);
assert.ok(
  fs.existsSync(path.resolve(process.cwd(), 'android/app/src/main/res/xml/network_security_config.xml')),
  'Android network_security_config.xml must exist'
);

const mainActivityJava = fs.readFileSync(
  path.resolve(process.cwd(), 'android/app/src/main/java/com/viostreaming/app/MainActivity.java'),
  'utf8'
);
assert.ok(mainActivityJava.includes('OnBackPressedCallback'), 'MainActivity must handle hardware back navigation');
assert.ok(mainActivityJava.includes('WebViewListener'), 'MainActivity must use WebViewListener for cold-start deep link flushing');
assert.ok(mainActivityJava.includes('__vioPendingDeepLink'), 'MainActivity must buffer cold-start deep links');
assert.ok(!mainActivityJava.includes('AdLoader'), 'MainActivity must not preload unused native AdLoader ads');

const mgmtRoutesSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/managementRoutes.ts'), 'utf8');
assert.ok(mgmtRoutesSrc.includes("'/media/:mediaId/assets'"), 'Media storage asset cleanup route must be registered');
assert.ok(mgmtRoutesSrc.includes("r.status === 'pending'"), 'Admin overview must count pending reports');
assert.ok(mgmtRoutesSrc.includes("new Set(['pending'"), 'Admin report PATCH must support pending status');
assert.ok(mgmtRoutesSrc.includes('deleteUserAccountStorageAssets'), 'Account deletion must clean up user storage prefixes');
assert.ok(mgmtRoutesSrc.includes("['followers', 'followerId']"), 'Account deletion must clean up followers by followerId');
assert.ok(mgmtRoutesSrc.includes("['followers', 'creatorId']"), 'Account deletion must clean up followers by creatorId');
assert.ok(mgmtRoutesSrc.includes("deleteDocWithFallback('payoutProfiles'"), 'Account deletion must clean up payoutProfiles');
assert.ok(mgmtRoutesSrc.includes('adminDb.runTransaction'), 'Withdrawals must run inside Firestore transactions');

const serverTsSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
assert.ok(serverTsSrc.includes("app.all('/api/*'"), 'server.ts must return JSON 404 for unmatched /api/* routes');

const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
assert.ok(rulesSrc.includes("'suspended'"), 'firestore.rules must include suspended field on channels');

const appHygieneSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
assert.ok(appHygieneSrc.includes('fetchWatchHistory(currentUser.uid)'), 'App must hydrate watchHistory from Firestore on sign-in');
assert.ok(!appHygieneSrc.includes(': true\n              )}'), 'canPinComments must not allow signed-out guests');
assert.ok(appHygieneSrc.includes('suspendedChannelsSet'), 'App must exclude suspended channels from discovery feeds');

// 8. Withdrawal state machine transitions
assert.equal(isValidWithdrawalStatusTransition('pending_admin_review', 'approved').valid, true);
assert.equal(isValidWithdrawalStatusTransition('pending_admin_review', 'rejected').valid, true);
assert.equal(isValidWithdrawalStatusTransition('pending_admin_review', 'paid_manual').valid, true);
assert.equal(isValidWithdrawalStatusTransition('approved', 'paid_manual').valid, true);
assert.equal(isValidWithdrawalStatusTransition('approved', 'rejected').valid, true);
assert.equal(isValidWithdrawalStatusTransition('approved', 'pending_admin_review').valid, false);
assert.equal(isValidWithdrawalStatusTransition('paid_manual', 'rejected').valid, false);
assert.equal(isValidWithdrawalStatusTransition('paid_manual', 'pending_admin_review').valid, false);
assert.equal(isValidWithdrawalStatusTransition('rejected', 'paid_manual').valid, false);
assert.equal(isValidWithdrawalStatusTransition('rejected', 'approved').valid, false);
const dupPaidCheck = isValidWithdrawalStatusTransition('paid_manual', 'paid_manual');
assert.equal(dupPaidCheck.valid, false);
assert.equal(dupPaidCheck.code, 'DUPLICATE_PAYOUT_BLOCKED');

const privacyHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/privacy-policy.html'), 'utf8');
assert.ok(privacyHtml.includes('ad-free release'), 'Privacy policy must accurately describe Ad-Free v1.0');
assert.ok(privacyHtml.includes('/delete-account'), 'Privacy policy must document /delete-account path');

const buildGradleSrc = fs.readFileSync(path.resolve(process.cwd(), 'android/app/build.gradle'), 'utf8');
assert.ok(!buildGradleSrc.includes('play-services-ads'), 'Ad-Free v1.0 must not depend on play-services-ads');
assert.ok(!buildGradleSrc.includes('ADMOB_APP_ID'), 'Ad-Free v1.0 must not require ADMOB_APP_ID');
assert.ok(buildGradleSrc.includes('!hasReleaseSigning'), 'Release signing guard must remain enforced');
assert.ok(!androidManifestXml.includes('com.google.android.gms.ads.APPLICATION_ID'), 'Ad-Free v1.0 must not embed AdMob APPLICATION_ID');

const gitignoreSrc = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
for (const pattern of ['*.jks', '*.keystore', '*.aab', '*.apk', 'keystore.properties', 'android/app/google-services.json']) {
  assert.ok(gitignoreSrc.includes(pattern), `.gitignore must ignore ${pattern}`);
}

const gradleWrapperProps = fs.readFileSync(
  path.resolve(process.cwd(), 'android/gradle/wrapper/gradle-wrapper.properties'),
  'utf8'
);
assert.ok(
  gradleWrapperProps.includes('services.gradle.org/distributions/gradle-8.11.1-bin.zip'),
  'Gradle wrapper must use official services.gradle.org distribution'
);

assert.ok(
  fs.existsSync(path.resolve(process.cwd(), '.github/workflows/android-release-aab.yml')),
  'GitHub Actions manual release AAB workflow must exist'
);

assert.ok(fs.existsSync(path.resolve(process.cwd(), '.dockerignore')), '.dockerignore must exist');

const androidColorsPath = path.resolve(process.cwd(), 'android/app/src/main/res/values/colors.xml');
assert.ok(fs.existsSync(androidColorsPath), 'Android values/colors.xml must exist');
const androidColorsXml = fs.readFileSync(androidColorsPath, 'utf8');
assert.ok(androidColorsXml.includes('colorPrimary'), 'colors.xml must define colorPrimary');
assert.ok(androidColorsXml.includes('colorPrimaryDark'), 'colors.xml must define colorPrimaryDark');
assert.ok(androidColorsXml.includes('colorAccent'), 'colors.xml must define colorAccent');

assert.equal(
  fs.existsSync(path.resolve(process.cwd(), 'public/downloads/vio-streaming-debug.apk')),
  false,
  'Legacy debug APK must not be bundled inside public/downloads/'
);

assert.ok(settingsSrc.includes("initialTab = 'account'"), 'SettingsModal must support initialTab prop');
assert.ok(appHygieneSrc.includes("setSettingsInitialTab('privacy')"), 'App must route /delete-account to privacy tab');

for (const docFile of [
  'docs/PLAY_STORE_RELEASE_KIT.md',
  'docs/CLOUD_SCALING_AND_EXPANSION_BLUEPRINT.md',
  'docs/PROJECT_PROGRESS_TRACKER.md',
]) {
  assert.ok(fs.existsSync(path.resolve(process.cwd(), docFile)), `${docFile} must exist`);
}

// 9. Phase 1 Firestore rules, Storage rules, indexes, sync & backup/restore invariants
assert.ok(rulesSrc.includes('isValidChannelSubscriptionSync'), 'firestore.rules must enforce atomic subscription counter sync');
assert.ok(rulesSrc.includes('isValidChannelFollowerSync'), 'firestore.rules must enforce atomic follower counter sync');
assert.ok(rulesSrc.includes('isValidCommentLikeUpdate'), 'firestore.rules must enforce atomic comment reaction counter sync');
assert.ok(rulesSrc.includes('isValidCommentReplyUpdate'), 'firestore.rules must enforce atomic comment reply counter sync');
assert.ok(rulesSrc.includes('isValidReelCommentCountUpdate'), 'firestore.rules must enforce atomic reel comment count sync');
assert.ok(
  rulesSrc.includes("request.resource.data.userId == request.auth.uid") &&
    rulesSrc.includes("request.resource.data.get('senderId', request.auth.uid) == request.auth.uid"),
  'firestore.rules notifications client creates must be locked to self-notifications only'
);
for (const col of [
  'match /admins/{uid}',
  'match /userRoles/{uid}',
  'match /revenueLedger/{entryId}',
  'match /payoutProfiles/{uid}',
  'match /withdrawalRequests/{requestId}',
  'match /withdrawalLocks/{uid}',
  'match /viewLogs/{logId}',
  'match /watchLater/{watchLaterId}',
  'match /savedReels/{savedReelId}',
  'match /bookmarks/{bookmarkId}',
  'match /replies/{replyId}',
]) {
  assert.ok(rulesSrc.includes(col), `firestore.rules must define explicit rule for ${col}`);
}

const storageRulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
assert.ok(storageRulesSrc.includes('match /reels/{uid}/{allPaths=**}'), 'storage.rules must protect /reels/{uid}');
assert.ok(storageRulesSrc.includes('match /processed/{uid}/{allPaths=**}'), 'storage.rules must protect /processed/{uid}');

const firebaseJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8'));
assert.equal(firebaseJson.firestore?.indexes, 'firestore.indexes.json', 'firebase.json must reference firestore.indexes.json');

const firestoreIndexes = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8'));
assert.ok(Array.isArray(firestoreIndexes.indexes) && firestoreIndexes.indexes.length >= 10, 'firestore.indexes.json must define composite query indexes');

const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
assert.ok(Boolean(pkgJson.dependencies?.tsx), 'tsx must be in runtime dependencies for production npm start');
assert.ok(!pkgJson.devDependencies?.tsx, 'tsx must not remain only in devDependencies');

assert.ok(
  !serverTsSrc.includes("globalCacheHitRatio: bucketHealth.accessible ? '100%' : '0%'"),
  'server.ts must not report hardcoded 100% cache hit ratio'
);
assert.ok(serverTsSrc.includes('runtimeTelemetry'), 'server.ts must track real runtime stream telemetry');

const streamingSvcSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/streamingService.ts'), 'utf8');
assert.ok(
  streamingSvcSrc.includes('const isSelfNotification = notification.userId === auth.currentUser?.uid'),
  'streamingService must restrict client notification fallback to self-notifications'
);

assert.ok(dbServiceSrc.includes('fetchUserWatchLater'), 'firebaseDatabaseService must implement cross-device watchLater');
assert.ok(dbServiceSrc.includes('fetchUserBookmarks'), 'firebaseDatabaseService must implement cross-device bookmarks');
assert.ok(dbServiceSrc.includes('fetchUserSavedReels'), 'firebaseDatabaseService must implement cross-device savedReels');
assert.ok(dbServiceSrc.includes('addCommentReplyDoc'), 'firebaseDatabaseService must implement persisted comment replies');
assert.ok(dbServiceSrc.includes('isCurrentUserAdmin()'), 'backfillLegacyVideosVisibility must be guarded by isCurrentUserAdmin()');

assert.ok(mgmtRoutesSrc.includes("['watchLater', 'userId']"), 'Account deletion must clean up watchLater');
assert.ok(mgmtRoutesSrc.includes("['savedReels', 'userId']"), 'Account deletion must clean up savedReels');
assert.ok(mgmtRoutesSrc.includes("['bookmarks', 'userId']"), 'Account deletion must clean up bookmarks');

for (const backupAsset of [
  'gcs-lifecycle.json',
  'scripts/backup-firestore.sh',
  'scripts/restore-firestore.sh',
  'scripts/verify-backup-restore.sh',
  '.github/workflows/firestore-backup.yml',
  'docs/BACKUP_AND_DISASTER_RECOVERY.md',
]) {
  assert.ok(fs.existsSync(path.resolve(process.cwd(), backupAsset)), `${backupAsset} must exist`);
}

// 10. Cross-user media object path ownership & upload chunk size enforcement
assert.equal(
  isOwnedMediaObjectPath('videos/user-abc/vid-1/clip.mp4', 'user-abc', ['videos', 'reels']),
  'videos/user-abc/vid-1/clip.mp4'
);
assert.equal(
  isOwnedMediaObjectPath('videos/victim-uid/vid-1/secret.mp4', 'attacker-uid', ['videos', 'reels']),
  null,
  'Cross-user GCS sourceObjectPath must be rejected'
);
assert.equal(
  isOwnedMediaObjectPath('videos/attacker-uid/../victim-uid/secret.mp4', 'attacker-uid', ['videos', 'reels']),
  null,
  'Traversal in GCS sourceObjectPath must be rejected'
);
assert.equal(
  isOwnedMediaObjectPath('processed/victim-uid/vid-1/hls/', 'attacker-uid', ['processed']),
  null,
  'Cross-user HLS prefix must be rejected'
);
assert.equal(
  isOwnedMediaObjectPath('processed/user-abc/vid-1/hls/', 'user-abc', ['processed']),
  'processed/user-abc/vid-1/hls/'
);

async function runAsyncSecurityChecks() {
  const spoofedUrl = await resolveFallbackMediaUrl(
    {
      id: 'evil-vid',
      collectionName: 'videos',
      ownerId: 'attacker-uid',
      visibility: 'private',
      sourceObjectPath: 'videos/victim-uid/vid-9/private.mp4',
    },
    validToken
  );
  assert.equal(spoofedUrl, null, 'Spoofed cross-user sourceObjectPath must never yield a playable media URL');

  const validOwnedUrl = await resolveFallbackMediaUrl(
    {
      id: 'vid-123',
      collectionName: 'videos',
      ownerId: 'user-abc',
      visibility: 'private',
      sourceObjectPath: 'videos/user-abc/vid-123/clip.mp4',
    },
    validToken
  );
  assert.ok(validOwnedUrl?.startsWith('/api/media/object/vid-123?pt='), 'Valid owner-scoped media URL must resolve');

  assert.ok(serverTsSrc.includes('CHUNK_EXCEEDS_SESSION_SIZE'), 'server.ts chunk proxy must enforce session.fileSizeBytes');
  assert.ok(serverTsSrc.includes('isOwnedMediaObjectPath'), 'server.ts must validate media & HLS path ownership');
  assert.ok(rulesSrc.includes('isOwnedMediaPathRule'), 'firestore.rules must enforce UID-scoped storage path prefixes');
  assert.ok(rulesSrc.includes('isValidVideoCreate'), 'firestore.rules must enforce strict video create schema');
  assert.ok(rulesSrc.includes('isValidReelCreate'), 'firestore.rules must enforce strict reel create schema');
  assert.ok(rulesSrc.includes('isValidUserDocFields'), 'firestore.rules must enforce strict user profile schema');

  // 11. CDN routing, private bypass, cache policies, stable public cache keys & LRU cache bounds
  assert.equal(
    resolveCdnOrOriginUrl('/api/stream/hls/vid-1/master.m3u8?pt=abc', 'public', 'https://cdn.viostreaming.app'),
    'https://cdn.viostreaming.app/api/stream/hls/vid-1/master.m3u8?pt=abc'
  );
  assert.equal(
    resolveCdnOrOriginUrl('/api/stream/hls/vid-1/master.m3u8?pt=abc', 'private', 'https://cdn.viostreaming.app'),
    '/api/stream/hls/vid-1/master.m3u8?pt=abc',
    'Private streams must always bypass external CDN'
  );

  const segPolicy = getMediaCachePolicy('hls-segment', false);
  assert.equal(segPolicy.allowEdgeCache, true);
  assert.ok(segPolicy.cacheControl.includes('immutable'));

  const privPolicy = getMediaCachePolicy('hls-segment', true);
  assert.equal(privPolicy.allowEdgeCache, false);
  assert.equal(privPolicy.cacheControl, 'private, no-store');

  const pubTokenA = createPlaybackToken('vid-pub-1', 'viewer-1', 3600, { visibility: 'public', ownerId: 'creator-1' });
  const pubTokenB = createPlaybackToken('vid-pub-1', 'viewer-2', 3600, { visibility: 'public', ownerId: 'creator-1' });
  assert.equal(pubTokenA, pubTokenB, 'Public viewers in the same window must share CDN cache keys');

  const privTokenA = createPlaybackToken('vid-priv-1', 'owner-1', 3600, { visibility: 'private', ownerId: 'owner-1' });
  const privTokenB = createPlaybackToken('vid-priv-1', 'other-2', 3600, { visibility: 'private', ownerId: 'owner-1' });
  assert.notEqual(privTokenA, privTokenB, 'Private playback tokens must stay user-bound');

  const cdnPlaylist = rewriteHlsPlaylist('#EXTM3U\n720p/index.m3u8', 'vid-1', '', 'tok1', 'https://cdn.viostreaming.app');
  assert.ok(cdnPlaylist.includes('https://cdn.viostreaming.app/api/stream/hls/vid-1/720p/index.m3u8?pt=tok1'));

  const edgeLru = new OriginEdgeCache(1024 * 1024);
  edgeLru.set('k1', {
    body: Buffer.from('hello-cdn'),
    contentType: 'text/plain',
    cacheControl: segPolicy.cacheControl,
    cdnCacheControl: segPolicy.cdnCacheControl,
    ttlMs: 60_000,
  });
  assert.equal(edgeLru.get('k1')?.body.toString('utf-8'), 'hello-cdn');

  // 12. Phase 2 Step 2: Backend configuration validation, wildcard CORS fix & playback error handling
  assert.equal(isValidFirestoreDatabaseId(VERIFIED_FIRESTORE_DATABASE_ID), true);
  assert.equal(isValidFirestoreDatabaseId('(default)'), true);
  assert.equal(isValidFirestoreDatabaseId('vio-streming. firbaseio. com'), false);
  assert.equal(isValidFirestoreDatabaseId('has spaces'), false);
  assert.equal(isValidGcsBucketName(VERIFIED_STORAGE_BUCKET), true);
  assert.equal(isValidGcsBucketName('vio-streming.appspot. com'), false);
  assert.equal(isValidGcsBucketName('vio-streaming-media'), true);

  const mockApplet = {
    projectId: VERIFIED_GCP_PROJECT_ID,
    appId: '1:21645879067:web:test',
    apiKey: 'test-key',
    authDomain: 'gen-lang-client-0261415020.firebaseapp.com',
    firestoreDatabaseId: VERIFIED_FIRESTORE_DATABASE_ID,
    storageBucket: 'gen-lang-client-0261415020.firebasestorage.app',
  };

  const repairedConfig = resolveServerEnvironmentConfig(
    {
      NODE_ENV: 'production',
      GCP_PROJECT_ID: 'vio-streaming',
      GCS_BUCKET_NAME: 'vio-streming.appspot. com',
      FIRESTORE_DATABASE_ID: 'vio-streming. firbaseio. com',
      TRANSCODER_LOCATION: 'us-central1',
      CORS_ALLOWED_ORIGINS: '*, http://unencrypted-external.example, https://app.viostreaming.app, http://localhost:3000',
      APP_CHECK_ENFORCEMENT: 'false',
      PLAYBACK_TOKEN_SECRET: '',
    } as unknown as NodeJS.ProcessEnv,
    mockApplet
  );

  assert.equal(repairedConfig.gcpProjectId, VERIFIED_GCP_PROJECT_ID);
  assert.equal(repairedConfig.firebaseProjectId, VERIFIED_GCP_PROJECT_ID);
  assert.equal(repairedConfig.gcsBucketName, VERIFIED_STORAGE_BUCKET);
  assert.equal(repairedConfig.firestoreDatabaseId, VERIFIED_FIRESTORE_DATABASE_ID);
  assert.equal(repairedConfig.transcoderLocation, VERIFIED_TRANSCODER_LOCATION);
  assert.deepEqual(repairedConfig.corsAllowedOrigins, [
    'https://app.viostreaming.app',
    'http://localhost:3000',
  ]);
  assert.equal(repairedConfig.appCheckEnforcement, 'audit');
  assert.equal(repairedConfig.appCheckEnforcementValid, false);
  assert.equal(repairedConfig.hasPersistentPlaybackSecret, false);
  assert.equal(repairedConfig.playbackTokenSecret, '', 'Production must never auto-generate a playback secret');
  assert.ok(Boolean(repairedConfig.playbackSecretError), 'Production must report playback secret error');

  // Ensure CORS_ALLOWED_ORIGINS='*' does not allow arbitrary origins or break local dev
  const corsWarnList: string[] = [];
  assert.deepEqual(parseCorsAllowedOrigins('*, *', corsWarnList), []);
  assert.ok(corsWarnList.some((w) => w.includes('wildcard "*"')));
  assert.equal(
    isOriginAllowedByPolicy('https://evil-attacker.invalid', undefined, {
      corsAllowedOrigins: ['*'],
      appUrl: 'https://ais-dev-test.asia-northeast1.run.app',
    }),
    false
  );
  assert.equal(
    isOriginAllowedByPolicy('https://random-unapproved.run.app', undefined, {
      corsAllowedOrigins: [],
      appUrl: 'https://ais-dev-test.asia-northeast1.run.app',
    }),
    false
  );
  assert.equal(
    isOriginAllowedByPolicy('https://localhost:3000', undefined, {
      corsAllowedOrigins: ['*'],
      nodeEnv: 'development',
    }),
    true
  );
  assert.equal(
    isOriginAllowedByPolicy('http://localhost:5173', undefined, {
      corsAllowedOrigins: [],
      nodeEnv: 'production',
    }),
    false
  );

  // App Check modes: off, audit, strict + invalid fallback
  assert.deepEqual(resolveAppCheckEnforcement('off'), { mode: 'off', valid: true });
  assert.deepEqual(resolveAppCheckEnforcement('AUDIT'), { mode: 'audit', valid: true });
  assert.deepEqual(resolveAppCheckEnforcement(' strict '), { mode: 'strict', valid: true });
  assert.equal(resolveAppCheckEnforcement('false').valid, false);
  assert.equal(resolveAppCheckEnforcement('false').mode, 'audit');

  // Persistent secret validation (dev vs prod, placeholder rejection, no secret in logs)
  const secretLeakProbe = 'your-persistent-secret-here';
  const weakProdSecret = resolvePlaybackTokenSecret(secretLeakProbe, 'production');
  assert.equal(weakProdSecret.hasPersistentSecret, false);
  assert.equal(weakProdSecret.secret, '');
  const shortProdSecret = resolvePlaybackTokenSecret('short-secret', 'production');
  assert.equal(shortProdSecret.hasPersistentSecret, false);
  assert.equal(shortProdSecret.secret, '');
  const validSecretValue = '9f4b2c7d8e1a60354f2b8c9d0e1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c';
  const validProdSecret = resolvePlaybackTokenSecret(validSecretValue, 'production');
  assert.equal(validProdSecret.hasPersistentSecret, true);
  assert.equal(validProdSecret.secret, validSecretValue);

  assert.throws(
    () => createPlaybackToken('vid-1', 'user-1', 3600, undefined, ''),
    (err: any) => err?.code === 'PLAYBACK_SECRET_UNCONFIGURED' && err?.statusCode === 503
  );
  assert.equal(verifyPlaybackToken(validToken, 'vid-123', ''), null);

  // Playback authorization & Firestore malformed-config / permission-denied fallback handling
  assert.equal(isFirestoreAdminFallbackError({ code: 3, message: '3 INVALID_ARGUMENT: Invalid database id' }), true);
  assert.equal(isFirestoreAdminFallbackError({ code: 7, message: '7 PERMISSION_DENIED' }), true);

  const failingAdminDb = {
    collection: () => ({
      doc: () => ({
        get: async () => {
          throw Object.assign(new Error('3 INVALID_ARGUMENT: Invalid database id'), { code: 3 });
        },
      }),
    }),
  } as any;

  const fallbackFound = await lookupMediaRecord('vid-fallback', null, {
    adminDbRef: failingAdminDb,
    restFetcher: async (col) =>
      col === 'videos'
        ? { ownerId: 'owner-1', visibility: 'public', url: 'https://cdn.viostreaming.app/v.mp4' }
        : null,
  });
  assert.equal(fallbackFound?.id, 'vid-fallback');
  assert.equal(fallbackFound?.ownerId, 'owner-1');

  const fallbackMissing = await lookupMediaRecord('vid-missing', null, {
    adminDbRef: failingAdminDb,
    restFetcher: async () => null,
  });
  assert.equal(fallbackMissing, null);

  await assert.rejects(
    () =>
      lookupMediaRecord('vid-priv', 'fake-bearer-token', {
        adminDbRef: failingAdminDb,
        restFetcher: async () => 'FORBIDDEN',
      }),
    (err: any) => err?.statusCode === 403
  );

  await assert.rejects(
    () =>
      lookupMediaRecord('vid-priv', null, {
        adminDbRef: failingAdminDb,
        restFetcher: async () => 'FORBIDDEN',
      }),
    (err: any) => err?.statusCode === 404
  );

  // isAuthorizedForMedia checks on private vs public records
  const privateRec = {
    id: 'vid-priv-1',
    collectionName: 'videos' as const,
    ownerId: 'owner-1',
    visibility: 'private' as const,
  };
  assert.equal(
    isAuthorizedForMedia({ query: {}, user: undefined } as any, privateRec),
    false
  );
  assert.equal(
    isAuthorizedForMedia({ query: {}, user: { uid: 'other-user' } } as any, privateRec),
    false
  );
  assert.equal(
    isAuthorizedForMedia({ query: {}, user: { uid: 'owner-1' } } as any, privateRec),
    true
  );
  const ownerScopedPt = createPlaybackToken('vid-priv-1', 'owner-1', 3600, privateRec);
  assert.equal(
    isAuthorizedForMedia({ query: { pt: ownerScopedPt }, user: undefined } as any, privateRec),
    true
  );
  const otherScopedPt = createPlaybackToken('vid-priv-1', 'other-user', 3600, privateRec);
  assert.equal(
    isAuthorizedForMedia({ query: { pt: otherScopedPt }, user: undefined } as any, privateRec),
    false
  );

  // =========================================================================
  // 13. Complete Creator Monetization System Tests
  // =========================================================================

  function createInMemoryTransactionalDb(seed?: Record<string, Record<string, Record<string, any>>>): {
    db: FirestoreDbLike;
    store: Map<string, Map<string, Record<string, any>>>;
  } {
    const store = new Map<string, Map<string, Record<string, any>>>();
    if (seed) {
      for (const [colName, docs] of Object.entries(seed)) {
        const colMap = new Map<string, Record<string, any>>();
        for (const [docId, docData] of Object.entries(docs)) {
          colMap.set(docId, { ...docData });
        }
        store.set(colName, colMap);
      }
    }

    const getCol = (name: string) => {
      let col = store.get(name);
      if (!col) {
        col = new Map<string, Record<string, any>>();
        store.set(name, col);
      }
      return col;
    };

    let txChain: Promise<any> = Promise.resolve();

    const makeDocRef = (colName: string, id: string) => ({
      __kind: 'doc' as const,
      colName,
      id,
      get: async () => {
        const data = getCol(colName).get(id);
        return {
          exists: Boolean(data),
          id,
          data: () => (data ? { ...data } : undefined),
        };
      },
      set: async (data: Record<string, any>, options?: { merge?: boolean }) => {
        const col = getCol(colName);
        const prev = options?.merge ? col.get(id) || {} : {};
        col.set(id, { ...prev, ...data });
      },
    });

    const runQuery = (colName: string, filter?: { field: string; op: string; value: any }, max?: number) => {
      const col = getCol(colName);
      const matched: Array<{ id: string; data: () => Record<string, any> }> = [];
      for (const [id, doc] of col.entries()) {
        if (!filter || (filter.op === '==' && doc[filter.field] === filter.value)) {
          matched.push({ id, data: () => ({ ...doc }) });
        }
        if (max && matched.length >= max) break;
      }
      return {
        docs: matched,
        empty: matched.length === 0,
        size: matched.length,
      };
    };

    const db: FirestoreDbLike = {
      collection: (name: string) => ({
        doc: (id: string) => makeDocRef(name, id),
        where: (field: string, op: string, value: any) => ({
          limit: (n: number) => ({
            __kind: 'query' as const,
            colName: name,
            filter: { field, op, value },
            max: n,
            get: async () => runQuery(name, { field, op, value }, n),
          }),
          get: async () => runQuery(name, { field, op, value }),
        }),
        limit: (n: number) => ({
          get: async () => runQuery(name, undefined, n),
        }),
      }),
      runTransaction: <T>(fn: (tx: any) => Promise<T>): Promise<T> => {
        const exec = txChain.then(async () => {
          const pendingWrites: Array<() => void> = [];
          const tx = {
            get: async (refOrQuery: any) => {
              if (refOrQuery?.__kind === 'query') {
                return runQuery(refOrQuery.colName, refOrQuery.filter, refOrQuery.max);
              }
              return refOrQuery.get();
            },
            set: (ref: any, data: Record<string, any>, options?: { merge?: boolean }) => {
              pendingWrites.push(() => {
                const col = getCol(ref.colName);
                const prev = options?.merge ? col.get(ref.id) || {} : {};
                col.set(ref.id, { ...prev, ...data });
              });
            },
          };
          const result = await fn(tx);
          for (const write of pendingWrites) {
            write();
          }
          return result;
        });
        txChain = exec.catch(() => undefined);
        return exec;
      },
    };

    return { db, store };
  }

  // Test 1: 30/70 revenue calculation, video vs reel attribution, and balance separation
  assert.equal(maskPayoutAccount('upi', 'creator.vio@okaxis'), 'cr***@okaxis');
  assert.equal(maskPayoutAccount('bank', 'HDFC0001234 / 501002345678'), '****5678');

  const summaryTest = computeCreatorMonetizationSummary({
    ledgerEntries: [
      {
        id: 'led-v1',
        creatorUid: 'creator-1',
        sourceType: 'ad_revenue',
        settlementStatus: 'available',
        grossUsd: 500, // $150 creator / $350 owner
        mediaId: 'vid-101',
        mediaType: 'video',
        mediaTitle: 'Long Film Breakdown',
        createdAt: 1000,
      },
      {
        id: 'led-r1',
        creatorUid: 'creator-1',
        sourceType: 'reels_bonus',
        settlementStatus: 'pending',
        grossUsd: 100, // $30 creator pending / $70 owner
        mediaId: 'reel-202',
        mediaType: 'reel',
        mediaTitle: 'Vertical Action Hook',
        createdAt: 2000,
      },
    ],
    withdrawalRequests: [
      {
        id: 'wd-paid-1',
        creatorUid: 'creator-1',
        amountUsd: 100,
        payoutMethod: 'upi',
        payoutAccountMasked: 'creator.vio@okaxis',
        status: 'paid_manual',
        createdAt: 1500,
      },
    ],
  });

  assert.equal(summaryTest.grossEarnedUsd, 600);
  assert.equal(summaryTest.totalEarningsUsd, 180);
  assert.equal(summaryTest.platformShareUsd, 420);
  assert.equal(summaryTest.pendingEarningsUsd, 30);
  assert.equal(summaryTest.availableBalanceUsd, 50);
  assert.equal(summaryTest.lifetimePaidUsd, 100);
  assert.equal(summaryTest.videoEarningsUsd, 150);
  assert.equal(summaryTest.reelsEarningsUsd, 30);
  assert.equal(summaryTest.mediaBreakdown.length, 2);
  assert.equal(summaryTest.sanitizedWithdrawals[0].payoutAccountMasked, 'cr***@okaxis');

  // Test 2: Concurrent withdrawal requests & idempotency protection
  const { db: txDb, store: txStore } = createInMemoryTransactionalDb({
    payoutProfiles: {
      'creator-conc': {
        uid: 'creator-conc',
        method: 'upi',
        account: 'kashish.creator@okicici',
        holderName: 'Kashish Creator',
      },
    },
    videos: {
      'vid-owned': {
        ownerId: 'creator-conc',
        title: 'Owned Studio Video',
      },
      'vid-other': {
        ownerId: 'other-creator',
        title: 'Someone Else Video',
      },
    },
  });

  const credited = await creditCreatorEarningsLedger(txDb, {
    adminUid: 'admin-owner-1',
    creatorUid: 'creator-conc',
    grossUsd: 500, // $150 creator share (available)
    sourceType: 'ad_revenue',
    mediaId: 'vid-owned',
    settlementStatus: 'available',
    idempotencyKey: 'credit-conc-001',
  });
  assert.equal(credited.creatorShareUsd, 150);
  assert.equal(credited.platformShareUsd, 350);
  assert.equal(credited.mediaType, 'video');
  assert.equal(credited.mediaTitle, 'Owned Studio Video');

  // Duplicate ledger credit with same idempotency key must fail with 409 DUPLICATE_TRANSACTION
  await assert.rejects(
    () =>
      creditCreatorEarningsLedger(txDb, {
        adminUid: 'admin-owner-1',
        creatorUid: 'creator-conc',
        grossUsd: 500,
        sourceType: 'ad_revenue',
        idempotencyKey: 'credit-conc-001',
      }),
    (err: any) => err?.statusCode === 409 && err?.code === 'DUPLICATE_TRANSACTION'
  );

  // Media owned by another creator must be rejected
  await assert.rejects(
    () =>
      creditCreatorEarningsLedger(txDb, {
        adminUid: 'admin-owner-1',
        creatorUid: 'creator-conc',
        grossUsd: 50,
        sourceType: 'ad_revenue',
        mediaId: 'vid-other',
      }),
    (err: any) => err?.statusCode === 400 && err?.code === 'MEDIA_CREATOR_MISMATCH'
  );

  // Fire 5 concurrent $100 withdrawal requests against $150 available balance
  const concurrentResults = await Promise.allSettled([
    createCreatorWithdrawalTransaction(txDb, {
      uid: 'creator-conc',
      email: 'creator@viostreaming.app',
      amountUsd: 100,
      idempotencyKey: 'wd-race-1',
    }),
    createCreatorWithdrawalTransaction(txDb, {
      uid: 'creator-conc',
      email: 'creator@viostreaming.app',
      amountUsd: 100,
      idempotencyKey: 'wd-race-2',
    }),
    createCreatorWithdrawalTransaction(txDb, {
      uid: 'creator-conc',
      email: 'creator@viostreaming.app',
      amountUsd: 100,
      idempotencyKey: 'wd-race-3',
    }),
    createCreatorWithdrawalTransaction(txDb, {
      uid: 'creator-conc',
      email: 'creator@viostreaming.app',
      amountUsd: 100,
      idempotencyKey: 'wd-race-4',
    }),
    createCreatorWithdrawalTransaction(txDb, {
      uid: 'creator-conc',
      email: 'creator@viostreaming.app',
      amountUsd: 100,
      idempotencyKey: 'wd-race-5',
    }),
  ]);

  const succeededWithdrawals = concurrentResults.filter((r) => r.status === 'fulfilled');
  const failedWithdrawals = concurrentResults.filter((r) => r.status === 'rejected');
  assert.equal(succeededWithdrawals.length, 1, 'Exactly one concurrent withdrawal must succeed');
  assert.equal(failedWithdrawals.length, 4, 'Four concurrent duplicate withdrawals must be rejected');

  const wonWithdrawal = (succeededWithdrawals[0] as PromiseFulfilledResult<any>).value;
  assert.equal(wonWithdrawal.remainingBalanceUsd, 50);
  assert.equal(wonWithdrawal.record.payoutAccountMasked, 'ka***@okicici');
  assert.equal(txStore.get('withdrawalRequests')?.size, 1);

  // Replay with same idempotencyKey returns existing request cleanly without creating a 2nd doc
  const winningIdemKey = wonWithdrawal.record.idempotencyKey;
  const replayRes = await createCreatorWithdrawalTransaction(txDb, {
    uid: 'creator-conc',
    email: 'creator@viostreaming.app',
    amountUsd: 100,
    idempotencyKey: winningIdemKey,
  });
  assert.equal(replayRes.replayed, true);
  assert.equal(replayRes.record.id, wonWithdrawal.record.id);
  assert.equal(txStore.get('withdrawalRequests')?.size, 1);

  // Test 3: Duplicate payout prevention & owner approval workflow
  assert.equal(validatePaymentReference('', true).valid, false);
  assert.equal(validatePaymentReference('123', true).code, 'PAYMENT_REFERENCE_REQUIRED');
  assert.equal(validatePaymentReference('UTR420987654321', true).valid, true);

  const approvedWd = await updateWithdrawalStatusTransaction(txDb, {
    requestId: wonWithdrawal.record.id,
    nextStatus: 'approved',
    adminUid: 'owner-uid',
    adminNote: 'KYC and balance verified',
  });
  assert.equal(approvedWd.status, 'approved');

  // Marking paid_manual WITHOUT a real UTR/transaction reference MUST be rejected with 400 PAYMENT_REFERENCE_REQUIRED
  await assert.rejects(
    () =>
      updateWithdrawalStatusTransaction(txDb, {
        requestId: wonWithdrawal.record.id,
        nextStatus: 'paid_manual',
        adminUid: 'owner-uid',
        paymentReference: '',
      }),
    (err: any) => err?.statusCode === 400 && err?.code === 'PAYMENT_REFERENCE_REQUIRED'
  );

  const paidWd = await updateWithdrawalStatusTransaction(txDb, {
    requestId: wonWithdrawal.record.id,
    nextStatus: 'paid_manual',
    adminUid: 'owner-uid',
    adminNote: 'Transferred via UPI',
    paymentReference: 'UTR420987654321',
  });
  assert.equal(paidWd.status, 'paid_manual');
  assert.equal(paidWd.paymentReference, 'UTR420987654321');

  // Re-paying or rejecting an already-paid withdrawal MUST throw 409 DUPLICATE_PAYOUT_BLOCKED
  await assert.rejects(
    () =>
      updateWithdrawalStatusTransaction(txDb, {
        requestId: wonWithdrawal.record.id,
        nextStatus: 'paid_manual',
        adminUid: 'owner-uid',
        paymentReference: 'UTR999',
      }),
    (err: any) => err?.statusCode === 409 && err?.code === 'DUPLICATE_PAYOUT_BLOCKED'
  );
  await assert.rejects(
    () =>
      updateWithdrawalStatusTransaction(txDb, {
        requestId: wonWithdrawal.record.id,
        nextStatus: 'rejected',
        adminUid: 'owner-uid',
      }),
    (err: any) => err?.statusCode === 409 && err?.code === 'DUPLICATE_PAYOUT_BLOCKED'
  );

  // Test 4: Unauthorized access enforcement on requireAdminAuth middleware
  const runAdminGate = async (user?: Record<string, any>) => {
    let statusCode = 200;
    let body: any = null;
    let calledNext = false;
    const req: any = { user };
    const res: any = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: any) {
        body = payload;
        return this;
      },
    };
    await requireAdminAuth(req, res, () => {
      calledNext = true;
    });
    return { statusCode, body, calledNext, adminReason: req.adminReason };
  };

  const unauthRes = await runAdminGate(undefined);
  assert.equal(unauthRes.statusCode, 401);
  assert.equal(unauthRes.calledNext, false);

  const nonAdminRes = await runAdminGate({
    uid: 'creator-conc',
    email: 'creator@viostreaming.app',
    email_verified: true,
    admin: false,
  });
  assert.equal(nonAdminRes.statusCode, 403);
  assert.equal(nonAdminRes.calledNext, false);

  const unverifiedOwnerRes = await runAdminGate({
    uid: 'owner-unverified',
    email: OWNER_ADMIN_EMAIL,
    email_verified: false,
  });
  assert.equal(unverifiedOwnerRes.statusCode, 403);
  assert.equal(unverifiedOwnerRes.calledNext, false);

  const verifiedOwnerRes = await runAdminGate({
    uid: 'owner-uid',
    email: OWNER_ADMIN_EMAIL,
    email_verified: true,
  });
  assert.equal(verifiedOwnerRes.calledNext, true);
  assert.equal(verifiedOwnerRes.adminReason, 'owner_email');

  // Test 5: Transaction history & multi-creator Owner Admin platform overview
  const adminOverview = computePlatformAdminMonetizationOverview({
    ledgerEntries: [
      {
        id: 'l-1',
        creatorUid: 'c-alpha',
        grossUsd: 1000,
        sourceType: 'ad_revenue',
        settlementStatus: 'available',
        createdAt: 1000,
      },
      {
        id: 'l-2',
        creatorUid: 'c-beta',
        grossUsd: 200,
        sourceType: 'reels_bonus',
        settlementStatus: 'pending',
        createdAt: 2000,
      },
    ],
    withdrawalRequests: [
      {
        id: 'w-old',
        creatorUid: 'c-alpha',
        creatorEmail: 'alpha@vio.test',
        amountUsd: 150,
        payoutMethod: 'bank',
        payoutAccountMasked: 'HDFC0001 / 9876543210',
        status: 'paid_manual',
        paymentReference: 'IMPS111222',
        createdAt: 1500,
        updatedAt: 1600,
      },
      {
        id: 'w-new',
        creatorUid: 'c-alpha',
        creatorEmail: 'alpha@vio.test',
        amountUsd: 100,
        payoutMethod: 'upi',
        payoutAccountMasked: 'alpha.vio@ybl',
        status: 'pending_admin_review',
        createdAt: 2500,
        updatedAt: 2600,
      },
    ],
    channels: [
      { ownerId: 'c-alpha', name: 'Alpha Studio', handle: 'alpha' },
      { ownerId: 'c-beta', name: 'Beta Reels', handle: 'beta' },
    ],
  });

  assert.equal(adminOverview.totalPlatformRevenueUsd, 1200);
  assert.equal(adminOverview.totalCreatorShareUsd, 360);
  assert.equal(adminOverview.totalOwnerShareUsd, 840);
  assert.equal(adminOverview.totalPendingEarningsUsd, 160); // $60 pending ledger (beta) + $100 pending withdrawal (alpha)
  assert.equal(adminOverview.totalAvailableCreatorBalancesUsd, 50); // alpha $300 - $150 paid - $100 pending
  assert.equal(adminOverview.totalPendingWithdrawalsUsd, 100);
  assert.equal(adminOverview.totalPaidOutUsd, 150);
  assert.equal(adminOverview.creatorSummaries.length, 2);
  assert.equal(adminOverview.creatorSummaries[0].creatorName, 'Alpha Studio');
  assert.equal(adminOverview.paymentHistory.length, 2);
  assert.equal(adminOverview.paymentHistory[0].id, 'w-new');
  assert.equal(adminOverview.paymentHistory[0].payoutAccountMasked, 'al***@ybl');
  assert.equal(adminOverview.paymentHistory[1].payoutAccountMasked, '****3210');

  // Test 6: Manual payout confirmation & playback API hardening invariants
  const adminPanelSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPanel.tsx'), 'utf8');
  assert.ok(adminPanelSrc.includes('confirmPaidId'), 'AdminPanel must enforce 2-step confirmation before paid_manual');
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(
    serverSrc.includes("error: 'Video record not found in Firestore.', code: 'NOT_FOUND'"),
    'Playback 404 response must return structured NOT_FOUND code'
  );
  assert.ok(
    serverSrc.includes('verifyPlaybackToken(rawPt, videoId)'),
    'HLS playlist handler must validate incoming query playback tokens before reuse'
  );
  assert.ok(
    serverSrc.includes("'INVALID_JSON_BODY'") && serverSrc.includes("'INTERNAL_API_ERROR'"),
    'server.ts must define /api JSON error middleware to avoid HTML error pages'
  );

  // Test 7: Backend URL normalization, HTML-vs-JSON response detection & Studio Telemetry safety
  assert.equal(normalizeBaseUrl('https://vio-api.run.app/api/'), 'https://vio-api.run.app');
  assert.equal(normalizeBaseUrl('https://vio-api.run.app/api'), 'https://vio-api.run.app');
  assert.equal(normalizeBaseUrl('https://api.viostreaming.app/'), 'https://api.viostreaming.app');

  const spaFallbackRes = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
  await assert.rejects(
    () => parseSafeJsonResponse(spaFallbackRes, '/api/infrastructure/status'),
    (err: any) =>
      err instanceof ApiRequestError &&
      err.isHtmlResponse === true &&
      err.code === 'HTML_INSTEAD_OF_JSON'
  );

  const proxyAuthHtmlRes: any = {
    status: 200,
    ok: true,
    url: 'https://ais-dev-example.asia-northeast1.run.app/__cookie_check.html?return_url=%2Fapi%2Fhealth',
    headers: new Headers({ 'content-type': 'text/html; charset=UTF-8' }),
    async text() {
      return '<!doctype html><script src="/_aistudio-iframe.js"></script>';
    },
  };
  await assert.rejects(
    () => parseSafeJsonResponse(proxyAuthHtmlRes, '/api/health'),
    (err: any) =>
      err instanceof ApiRequestError &&
      err.isHtmlResponse === true &&
      err.code === 'PROXY_AUTH_HTML_RESPONSE'
  );

  const validTelemetryRes = new Response(
    JSON.stringify({
      status: 'degraded',
      region: 'asia-northeast1',
      cloudStorageAndHls: { bucketAccessible: false, hlsTranscoding: { apiAccessible: false } },
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }
  );
  const parsedTelemetry = await parseSafeJsonResponse<any>(
    validTelemetryRes,
    '/api/infrastructure/status'
  );
  assert.equal(parsedTelemetry.status, 'degraded');
  assert.equal(parsedTelemetry.region, 'asia-northeast1');

  const telemetryPanelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'HlsStreamingMetricsPanel.tsx'),
    'utf8'
  );
  assert.ok(
    telemetryPanelSrc.includes('fetchJsonWithTimeout'),
    'HlsStreamingMetricsPanel must use fetchJsonWithTimeout'
  );
  assert.ok(
    telemetryPanelSrc.includes('setInfra(null)') && telemetryPanelSrc.includes('setProbeLatencyMs(null)'),
    'HlsStreamingMetricsPanel must clear stale telemetry & latency on backend failure'
  );

  console.log('PASS: All monetization, security, playback HMAC, CDN edge cache, CORS, Android/PWA, database sync, backup, and hygiene tests passed.');
}

runAsyncSecurityChecks().catch((err) => {
  console.error(err);
  process.exit(1);
});
