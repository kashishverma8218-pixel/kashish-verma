import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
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
  isActiveAdminDocData,
  isVerifiedOwnerOrClaimAdmin,
} from './monetizationHelpers';
import {
  createCreatorWithdrawalTransaction,
  creditCreatorEarningsLedger,
  FirestoreDbLike,
  updateWithdrawalStatusTransaction,
} from './monetizationService';
import {
  ADMOB_PRODUCTION_APP_ID_ANDROID,
  ADMOB_PRODUCTION_BANNER_AD_UNIT_ID,
  ADMOB_TEST_APP_ID_ANDROID,
  ADMOB_TEST_BANNER_AD_UNIT_ID,
  isValidAdMobBannerUnitId,
  resolveAdMobBannerConfig,
} from '../src/config/admobConfig';
import {
  AccountDeletionDbLike,
  USER_OWNED_DELETION_COLLECTIONS,
  createRequireAdminAuth,
  deleteCollectionForUser,
  executeUserAccountDeletion,
  requireAdminAuth,
} from './managementRoutes';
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
  serverConfig,
} from './config';
import {
  checkActiveAdminsDoc,
  createRequireFirebaseAuthMiddleware,
  requireFirebaseAuth,
  verifyFirebaseAppCheck,
  verifyFirebaseToken,
} from './firebaseAdmin';
import {
  createApiGeneralLimiter,
  createHealthHandler,
  createInfrastructureStatusHandler,
} from './telemetryHandlers';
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
  getApiConfigStatus,
  isNativeCapacitorRuntime,
  normalizeBaseUrl,
  parseSafeJsonResponse,
  resolveApiUrl,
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
assert.ok(!privacyHtml.includes('ad-free release'), 'Privacy policy must not claim ad-free release once AdMob is integrated');
assert.ok(privacyHtml.includes('Google AdMob'), 'Privacy policy must disclose Google AdMob advertising');
assert.ok(privacyHtml.includes('Advertising ID'), 'Privacy policy must disclose Android Advertising ID usage');
assert.ok(privacyHtml.includes('User Messaging Platform'), 'Privacy policy must disclose UMP consent management');
assert.ok(privacyHtml.includes('/delete-account'), 'Privacy policy must document /delete-account path');

const appAdsTxt = fs.readFileSync(path.resolve(process.cwd(), 'public/app-ads.txt'), 'utf8').trim();
assert.equal(
  appAdsTxt,
  'google.com, pub-7864026646346343, DIRECT, f08c47fec0942fa0',
  'public/app-ads.txt must match the verified AdMob publisher record'
);

const buildGradleSrc = fs.readFileSync(path.resolve(process.cwd(), 'android/app/build.gradle'), 'utf8');
assert.ok(buildGradleSrc.includes(ADMOB_TEST_APP_ID_ANDROID), 'build.gradle debug build must use Google test AdMob App ID');
assert.ok(buildGradleSrc.includes(ADMOB_PRODUCTION_APP_ID_ANDROID), 'build.gradle release build must use production AdMob App ID');
assert.ok(buildGradleSrc.includes(ADMOB_TEST_BANNER_AD_UNIT_ID), 'build.gradle debug build must use Google test Banner Ad Unit ID');
assert.ok(buildGradleSrc.includes(ADMOB_PRODUCTION_BANNER_AD_UNIT_ID), 'build.gradle release build must use production Banner Ad Unit ID');
assert.ok(buildGradleSrc.includes('buildConfigField "boolean", "ADMOB_USE_TEST_ADS", "true"'), 'debug build must force ADMOB_USE_TEST_ADS=true');
assert.ok(buildGradleSrc.includes('buildConfigField "boolean", "ADMOB_USE_TEST_ADS", "false"'), 'release build must set ADMOB_USE_TEST_ADS=false');
assert.ok(buildGradleSrc.includes('manifestPlaceholders = [admobAppId: testAdmobAppId]'), 'debug manifest placeholder must use test App ID');
assert.ok(buildGradleSrc.includes('manifestPlaceholders = [admobAppId: prodAdmobAppId]'), 'release manifest placeholder must use production App ID');
assert.ok(buildGradleSrc.includes('!hasReleaseSigning'), 'Release signing guard must remain enforced');

assert.ok(
  androidManifestXml.includes('com.google.android.gms.ads.APPLICATION_ID'),
  'AndroidManifest.xml must declare AdMob APPLICATION_ID meta-data'
);
assert.ok(
  androidManifestXml.includes('android:value="${admobAppId}"'),
  'AndroidManifest.xml must inject APPLICATION_ID from buildType manifest placeholder'
);
assert.ok(
  androidManifestXml.includes('com.google.android.gms.ads.DELAY_APP_MEASUREMENT_INIT'),
  'AndroidManifest.xml must delay automatic ad measurement until SDK init & consent'
);
assert.ok(
  androidManifestXml.includes('com.google.android.gms.permission.AD_ID'),
  'AndroidManifest.xml must declare AD_ID permission for Android 13+ AdMob compliance'
);

// AdMob banner unit ID resolution fail-safe tests
assert.equal(isValidAdMobBannerUnitId(ADMOB_PRODUCTION_BANNER_AD_UNIT_ID), true);
assert.equal(isValidAdMobBannerUnitId('ca-app-pub-invalid/123'), false);
assert.equal(
  resolveAdMobBannerConfig({ isProdBuild: false, isNativePlatform: true, nativeBuild: { isDebug: false, admobUseTestAds: false } }).adUnitId,
  ADMOB_TEST_BANNER_AD_UNIT_ID,
  'Dev build must always use test Banner Ad Unit ID'
);
assert.equal(
  resolveAdMobBannerConfig({ isProdBuild: true, isNativePlatform: true, nativeBuild: null }).isTesting,
  true,
  'Native platform without verified build metadata must fail safe to test ads'
);
assert.equal(
  resolveAdMobBannerConfig({ isProdBuild: true, isNativePlatform: true, nativeBuild: { isDebug: true, admobUseTestAds: false } }).adUnitId,
  ADMOB_TEST_BANNER_AD_UNIT_ID,
  'Debug native APK must always use test Banner Ad Unit ID even with prod web bundle'
);
assert.equal(
  resolveAdMobBannerConfig({ isProdBuild: true, isNativePlatform: true, forceTestAds: true, nativeBuild: { isDebug: false, admobUseTestAds: false } }).isTesting,
  true,
  'Explicit VITE_ADMOB_USE_TEST_ADS=true override must force test ads'
);
const prodResolved = resolveAdMobBannerConfig({
  isProdBuild: true,
  isNativePlatform: true,
  nativeBuild: { isDebug: false, admobUseTestAds: false, admobBannerAdUnitId: ADMOB_PRODUCTION_BANNER_AD_UNIT_ID },
});
assert.equal(prodResolved.adUnitId, ADMOB_PRODUCTION_BANNER_AD_UNIT_ID, 'Verified release build must use production Banner Ad Unit ID');
assert.equal(prodResolved.isTesting, false, 'Verified release build must disable isTesting');
assert.equal(prodResolved.mode, 'production');

assert.ok(mainActivityJava.includes('injectNativeBuildFlags'), 'MainActivity must inject native build flags for debug/release AdMob separation');
assert.ok(mainActivityJava.includes('FLAG_DEBUGGABLE'), 'MainActivity must check FLAG_DEBUGGABLE');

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
  assert.ok(
    telemetryPanelSrc.includes("'ONLINE'") &&
      telemetryPanelSrc.includes("'DEGRADED'") &&
      telemetryPanelSrc.includes("'OFFLINE'"),
    'HlsStreamingMetricsPanel must support explicit ONLINE, DEGRADED, and OFFLINE states'
  );
  assert.ok(
    telemetryPanelSrc.includes('AbortController') && telemetryPanelSrc.includes('requestSeqRef'),
    'HlsStreamingMetricsPanel must cancel overlapping Refresh/Retry/poll requests'
  );

  const cloudInfraModalSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'CloudInfrastructureModal.tsx'),
    'utf8'
  );
  assert.ok(
    cloudInfraModalSrc.includes('fetchJsonWithTimeout') &&
      cloudInfraModalSrc.includes('AbortController') &&
      cloudInfraModalSrc.includes('requestSeqRef'),
    'CloudInfrastructureModal must use fetchJsonWithTimeout, AbortController, and sequence guards'
  );
  assert.ok(
    cloudInfraModalSrc.includes('setData(null)') && cloudInfraModalSrc.includes('setPingLatency(null)'),
    'CloudInfrastructureModal must clear stale telemetry & ping latency on failure'
  );
  assert.ok(
    cloudInfraModalSrc.includes('bucketAccessible') && cloudInfraModalSrc.includes('transcoderAccessible'),
    'CloudInfrastructureModal must report real storage and transcoder readiness'
  );

  const apiConfigSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'config', 'apiConfig.ts'),
    'utf8'
  );
  assert.ok(
    apiConfigSrc.includes('API_BASE_URL_MISSING') &&
      apiConfigSrc.includes('Production backend API URL is not configured for Android'),
    'apiConfig must throw structured error when VITE_API_BASE_URL is missing on Android'
  );

  const capConfig = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'capacitor.config.json'), 'utf8')
  );
  assert.equal(capConfig.appId, 'com.viostreaming.app', 'capacitor.config.json appId must be com.viostreaming.app');
  assert.equal(capConfig.server?.androidScheme, 'https', 'capacitor.config.json must enforce https androidScheme');
  assert.equal(capConfig.android?.allowMixedContent, false, 'capacitor.config.json must forbid mixed HTTP content');

  // Test 8: Static SPA /api fallback guards, Android runtime detection, cookie-check HTML & standalone URL validation
  const vercelJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));
  assert.ok(
    Array.isArray(vercelJson.rewrites) &&
      vercelJson.rewrites.some(
        (r: any) => typeof r.source === 'string' && r.source.includes('?!api') && r.destination === '/index.html'
      ),
    'vercel.json SPA rewrite must exclude /api/* paths so API requests never fall back to index.html'
  );
  assert.ok(
    !vercelJson.rewrites.some((r: any) => r.source === '/(.*)' && r.destination === '/index.html'),
    'vercel.json must not rewrite /(.*) directly to /index.html'
  );
  assert.ok(
    fs.existsSync(path.join(process.cwd(), 'api', '[...path].ts')),
    'api/[...path].ts Vercel JSON error handler must exist'
  );
  const vercelApiHandlerSrc = fs.readFileSync(
    path.join(process.cwd(), 'api', '[...path].ts'),
    'utf8'
  );
  assert.ok(
    vercelApiHandlerSrc.includes('404') && vercelApiHandlerSrc.includes('API_UNAVAILABLE_ON_STATIC_HOST'),
    'Vercel /api fallback must return HTTP 404 structured JSON'
  );
  const redirectsTxt = fs.readFileSync(path.join(process.cwd(), 'public', '_redirects'), 'utf8');
  assert.ok(
    redirectsTxt.includes('/api/*') && redirectsTxt.includes('404'),
    'public/_redirects must return 404 for /api/* before SPA catch-all'
  );
  const apiUnavailableJson = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'public', 'api-unavailable.json'), 'utf8')
  );
  assert.equal(apiUnavailableJson.code, 'API_UNAVAILABLE_ON_STATIC_HOST');

  // Android Capacitor runtime detection (native bridge + https://localhost without dev port)
  assert.equal(isNativeCapacitorRuntime({ isNativeBridge: true }), true);
  assert.equal(isNativeCapacitorRuntime({ hasAndroidBridge: true }), true);
  assert.equal(isNativeCapacitorRuntime({ protocol: 'capacitor:', hostname: 'localhost' }), true);
  assert.equal(isNativeCapacitorRuntime({ protocol: 'https:', hostname: 'localhost', port: '', isProd: true }), true);
  assert.equal(isNativeCapacitorRuntime({ protocol: 'http:', hostname: 'localhost', port: '3000', isProd: false }), false);

  // Missing Android API URL fails clearly with API_BASE_URL_MISSING
  const missingAndroidStatus = getApiConfigStatus({
    configuredBaseUrl: '',
    isNativePlatform: true,
    isProd: true,
  });
  assert.equal(missingAndroidStatus.isConfigured, false);
  assert.equal(missingAndroidStatus.code, 'API_BASE_URL_MISSING');
  assert.throws(
    () =>
      resolveApiUrl('/api/infrastructure/status', {
        configuredBaseUrl: '',
        isNativePlatform: true,
        isProd: true,
      }),
    (err: any) => err instanceof ApiRequestError && err.code === 'API_BASE_URL_MISSING'
  );

  // Static frontend & AI Studio preview proxy URLs rejected as production backends
  assert.equal(
    getApiConfigStatus({
      configuredBaseUrl: 'https://vio-streaming.vercel.app',
      isNativePlatform: true,
      isProd: true,
    }).code,
    'STATIC_FRONTEND_BACKEND_REJECTED'
  );
  assert.equal(
    getApiConfigStatus({
      configuredBaseUrl: 'https://ais-dev-test.asia-northeast1.run.app',
      isNativePlatform: true,
      isProd: true,
    }).code,
    'AI_STUDIO_PROXY_URL_REJECTED'
  );
  assert.equal(
    getApiConfigStatus({
      configuredBaseUrl: 'https://ais-pre-test.asia-northeast1.run.app',
      isNativePlatform: false,
      isProd: true,
    }).code,
    'AI_STUDIO_PROXY_URL_REJECTED'
  );

  // Valid standalone Cloud Run backend URL resolves cleanly
  assert.equal(
    resolveApiUrl('/api/infrastructure/status', {
      configuredBaseUrl: 'https://vio-media-server-xyz-an.a.run.app/api/',
      isNativePlatform: true,
      isProd: true,
    }),
    'https://vio-media-server-xyz-an.a.run.app/api/infrastructure/status'
  );

  // Cookie-check HTML detected even without res.url or _aistudio-iframe.js
  const cookieCheckTitleRes = new Response(
    '<!doctype html><html><head><title>Cookie check</title></head><body></body></html>',
    {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }
  );
  await assert.rejects(
    () => parseSafeJsonResponse(cookieCheckTitleRes, '/api/health'),
    (err: any) =>
      err instanceof ApiRequestError &&
      err.isHtmlResponse === true &&
      err.code === 'PROXY_AUTH_HTML_RESPONSE'
  );

  const workflowSrc = fs.readFileSync(
    path.join(process.cwd(), '.github', 'workflows', 'android-release-aab.yml'),
    'utf8'
  );
  assert.ok(
    workflowSrc.includes('ais-(dev|pre)-') &&
      workflowSrc.includes('vercel\\.app') &&
      workflowSrc.includes('Verify standalone backend health JSON') &&
      workflowSrc.includes('npx cap copy android'),
    'GitHub Actions workflow must reject preview/static URLs, verify live /api/health JSON, and run cap copy android'
  );

  // =========================================================================
  // Test 9: Step 11 Security Hardening (CORS, /api/health, /api/infrastructure/status, App Check, Rate Limiter, Vite, Dockerfile)
  // =========================================================================

  // 9a. Production CORS fallback rejects AI Studio domains when CORS_ALLOWED_ORIGINS is empty, while preserving Capacitor origins
  assert.equal(
    isOriginAllowedByPolicy('https://aistudio.google.com', undefined, {
      corsAllowedOrigins: [],
      appUrl: '',
      nodeEnv: 'production',
    }),
    false,
    'Production must never allow aistudio.google.com via empty CORS fallback'
  );
  assert.equal(
    isOriginAllowedByPolicy('https://makersuite-preview.aistudio.google.com', undefined, {
      corsAllowedOrigins: [],
      appUrl: '',
      nodeEnv: 'production',
    }),
    false,
    'Production must never allow *.aistudio.google.com via empty CORS fallback'
  );
  assert.equal(
    isOriginAllowedByPolicy('https://aistudio.google.com', undefined, {
      corsAllowedOrigins: [],
      appUrl: '',
      nodeEnv: 'development',
    }),
    true,
    'Development preview keeps aistudio.google.com fallback'
  );
  assert.equal(
    isOriginAllowedByPolicy('https://localhost', undefined, {
      corsAllowedOrigins: [],
      appUrl: 'https://vio-api.example.run.app',
      nodeEnv: 'production',
    }),
    true,
    'Production must preserve https://localhost Capacitor Android origin'
  );
  assert.equal(
    isOriginAllowedByPolicy('capacitor://localhost', undefined, {
      corsAllowedOrigins: [],
      appUrl: 'https://vio-api.example.run.app',
      nodeEnv: 'production',
    }),
    true,
    'Production must preserve capacitor://localhost Capacitor origin'
  );
  assert.equal(
    isOriginAllowedByPolicy('*', undefined, {
      corsAllowedOrigins: ['https://vio-api.example.run.app'],
      nodeEnv: 'production',
    }),
    false,
    'Wildcard origin must always be rejected'
  );

  // 9b. Live Express HTTP tests for /api/health, /api/infrastructure/status auth/App Check, and rate limiting
  const testHealthDeps = {
    checkBucketHealthFn: async () => ({
      configured: true,
      bucketName: 'gen-lang-client-0261415020.firebasestorage.app',
      accessible: false,
      error: 'Bucket gen-lang-client-0261415020.firebasestorage.app missing',
      errorCode: 404,
    }),
    checkTranscoderApiHealthFn: async () => ({
      projectId: 'gen-lang-client-0261415020',
      location: 'asia-northeast1',
      accessible: false,
      code: 'TRANSCODER_API_DISABLED',
      error: 'Transcoder API disabled in gen-lang-client-0261415020',
    }),
    checkFirestoreAdminHealthFn: async () => ({
      firebaseProjectId: 'gen-lang-client-0261415020',
      databaseId: VERIFIED_FIRESTORE_DATABASE_ID,
      accessible: true,
      mode: 'admin-sdk' as const,
    }),
    isAdminsCollectionMemberFn: async () => false,
    config: {
      nodeEnv: 'production',
      isCloudRun: true,
      transcoderLocation: 'asia-northeast1',
      cdnBaseUrl: 'https://cdn.viostreaming.app',
      hasPersistentPlaybackSecret: true,
    },
  };

  const testApp = express();
  testApp.use('/api', createApiGeneralLimiter());
  testApp.get('/api/health', createHealthHandler(testHealthDeps));
  testApp.get(
    '/api/infrastructure/status',
    verifyFirebaseAppCheck,
    requireFirebaseAuth,
    createInfrastructureStatusHandler(testHealthDeps)
  );

  const server = await new Promise<import('http').Server>((resolve) => {
    const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
  });

  const prevAppCheckMode = serverConfig.appCheckEnforcement;
  try {
    const addr = server.address() as import('net').AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Safe /api/health payload must omit project IDs, DB IDs, bucket names, and raw GCP errors
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    const healthSerialized = JSON.stringify(healthJson);
    assert.equal(healthJson.status, 'degraded');
    assert.equal(healthJson.service, 'VIO Streaming Cloud Run Media Server');
    assert.equal(healthJson.readiness?.firestoreReady, true);
    assert.equal(healthJson.readiness?.storageReady, false);
    assert.ok(typeof healthJson.serverTime === 'string');
    assert.ok(!('gcpServices' in healthJson), '/api/health must not expose gcpServices');
    assert.ok(!('firebaseProjectId' in healthJson), '/api/health must not expose firebaseProjectId');
    assert.ok(!('firestoreDatabaseId' in healthJson), '/api/health must not expose firestoreDatabaseId');
    assert.ok(!healthSerialized.includes(VERIFIED_GCP_PROJECT_ID), '/api/health must not leak GCP project ID');
    assert.ok(!healthSerialized.includes(VERIFIED_STORAGE_BUCKET), '/api/health must not leak bucket name');
    assert.ok(!healthSerialized.includes('Transcoder API disabled'), '/api/health must not leak raw GCP error text');

    // Unauthenticated /api/infrastructure/status must be rejected with 401 AUTH_MISSING_TOKEN
    const unauthInfraRes = await fetch(`${baseUrl}/api/infrastructure/status`);
    assert.equal(unauthInfraRes.status, 401);
    const unauthInfraJson = await unauthInfraRes.json();
    assert.equal(unauthInfraJson.code, 'AUTH_MISSING_TOKEN');

    // App Check strict enforcement rejects missing or forged X-Firebase-AppCheck token with 401
    serverConfig.appCheckEnforcement = 'strict';
    const missingAppCheckRes = await fetch(`${baseUrl}/api/infrastructure/status`);
    assert.equal(missingAppCheckRes.status, 401);
    const missingAppCheckJson = await missingAppCheckRes.json();
    assert.equal(missingAppCheckJson.code, 'APP_CHECK_MISSING');

    const forgedAppCheckRes = await fetch(`${baseUrl}/api/infrastructure/status`, {
      headers: { 'X-Firebase-AppCheck': 'forged.appcheck.token' },
    });
    assert.equal(forgedAppCheckRes.status, 401);
    const forgedAppCheckJson = await forgedAppCheckRes.json();
    assert.equal(forgedAppCheckJson.code, 'APP_CHECK_INVALID');

    // Reset App Check mode for rate-limiting burst check against /api/infrastructure/status
    serverConfig.appCheckEnforcement = 'off';
    let hitRateLimit = false;
    for (let i = 0; i < 125; i += 1) {
      const r = await fetch(`${baseUrl}/api/infrastructure/status`);
      if (r.status === 429) {
        const body = await r.json();
        assert.equal(body.code, 'RATE_LIMITED');
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true, '/api/infrastructure/status must enforce rate limiting (HTTP 429)');

    // /api/health must remain unthrottled for readiness probes even after rate limiter triggers
    const postRateLimitHealthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(postRateLimitHealthRes.status, 200, '/api/health must stay excluded from rate limit');
  } finally {
    serverConfig.appCheckEnforcement = prevAppCheckMode;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 9c. Infrastructure handler redacts sensitive fields for non-admin users and reveals full telemetry only for verified admin
  const infraHandler = createInfrastructureStatusHandler(testHealthDeps);
  const invokeInfraHandler = async (user?: Record<string, any>) => {
    let statusCode = 200;
    let payload: any = null;
    const req: any = { user };
    const res: any = {
      setHeader() {},
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: any) {
        payload = body;
        return this;
      },
    };
    await infraHandler(req, res);
    return { statusCode, payload };
  };

  const creatorTelemetry = await invokeInfraHandler({
    uid: 'creator-non-admin',
    email: 'creator@viostreaming.app',
    email_verified: true,
    admin: false,
  });
  assert.equal(creatorTelemetry.statusCode, 200);
  assert.equal(creatorTelemetry.payload.accessLevel, 'authenticated');
  assert.equal(creatorTelemetry.payload.redacted, true);
  assert.equal(creatorTelemetry.payload.cloudStorageAndHls?.bucketName, undefined);
  assert.equal(creatorTelemetry.payload.cloudStorageAndHls?.bucketError, undefined);
  assert.equal(creatorTelemetry.payload.cloudStorageAndHls?.hlsTranscoding?.apiError, undefined);
  assert.equal(creatorTelemetry.payload.autoScaleServers, undefined);
  assert.equal(creatorTelemetry.payload.cdnGlobalDelivery?.cdnBaseUrl, undefined);

  const adminTelemetry = await invokeInfraHandler({
    uid: 'owner-admin-uid',
    email: OWNER_ADMIN_EMAIL,
    email_verified: true,
  });
  assert.equal(adminTelemetry.statusCode, 200);
  assert.equal(adminTelemetry.payload.accessLevel, 'admin');
  assert.equal(adminTelemetry.payload.redacted, false);
  assert.equal(adminTelemetry.payload.cloudStorageAndHls?.bucketName, VERIFIED_STORAGE_BUCKET);
  assert.ok(typeof adminTelemetry.payload.autoScaleServers?.avgCpuUtilization === 'string');
  assert.ok(typeof adminTelemetry.payload.cloudStorageAndHls?.bucketError === 'string');

  // 9d. Frontend telemetry components & server/Dockerfile hardening assertions
  assert.ok(
    telemetryPanelSrc.includes('Authorization: `Bearer ${idToken}`') &&
      telemetryPanelSrc.includes('X-Firebase-AppCheck') &&
      telemetryPanelSrc.includes('RESTRICTED'),
    'HlsStreamingMetricsPanel must pass Firebase Auth + App Check headers and show restricted state when unauthenticated'
  );
  assert.ok(
    cloudInfraModalSrc.includes('Authorization: `Bearer ${idToken}`') &&
      cloudInfraModalSrc.includes('X-Firebase-AppCheck') &&
      cloudInfraModalSrc.includes('Sign In Required'),
    'CloudInfrastructureModal must pass Firebase Auth + App Check headers and show sign-in-required state when unauthenticated'
  );

  const updatedServerSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(
    !updatedServerSrc.includes("from 'vite'") && updatedServerSrc.includes("await import('vite')"),
    'server.ts must dynamically import vite only in non-production branch'
  );

  const dockerfileSrc = fs.readFileSync(path.join(process.cwd(), 'Dockerfile'), 'utf8');
  assert.ok(
    dockerfileSrc.includes('AS builder') &&
      dockerfileSrc.includes('AS runner') &&
      dockerfileSrc.includes('npm ci --omit=dev') &&
      dockerfileSrc.includes('USER node'),
    'Dockerfile must use multi-stage build, --omit=dev, and non-root node user'
  );

  // =========================================================================
  // Test 10: Step 13 Account Deletion, Token Revocation & Admin Authorization
  // =========================================================================

  function createInMemoryDeletionDb(options?: {
    seed?: Record<string, Record<string, Record<string, any>>>;
    failOnCollection?: string;
    failWithPermissionDenied?: boolean;
    ignoreDeletesOnCollection?: string;
  }) {
    const store = new Map<string, Map<string, Record<string, any>>>();
    if (options?.seed) {
      for (const [colName, docs] of Object.entries(options.seed)) {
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

    let activeFailCollection = options?.failOnCollection;
    let activePermDenied = Boolean(options?.failWithPermissionDenied);

    const db: AccountDeletionDbLike = {
      collection: (colName: string) => ({
        doc: (id: string) => ({
          get: async () => {
            if (activePermDenied) {
              throw Object.assign(new Error('7 PERMISSION_DENIED'), { code: 7 });
            }
            const data = getCol(colName).get(id);
            return {
              exists: Boolean(data),
              data: () => (data ? { ...data } : undefined),
            };
          },
          delete: async () => {
            if (activePermDenied || activeFailCollection === colName) {
              throw Object.assign(
                new Error(activePermDenied ? '7 PERMISSION_DENIED' : 'Transient Firestore delete failure'),
                activePermDenied ? { code: 7 } : {}
              );
            }
            if (options?.ignoreDeletesOnCollection !== colName) {
              getCol(colName).delete(id);
            }
          },
        }),
        where: (field: string, _op: '==', value: string) => ({
          limit: (n: number) => ({
            get: async () => {
              if (activePermDenied || activeFailCollection === colName) {
                throw Object.assign(
                  new Error(activePermDenied ? '7 PERMISSION_DENIED' : `Transient query failure on ${colName}`),
                  activePermDenied ? { code: 7 } : {}
                );
              }
              const col = getCol(colName);
              const matched: Array<{ id: string; ref: { colName: string; id: string } }> = [];
              for (const [docId, docData] of col.entries()) {
                if (docData[field] === value) {
                  matched.push({ id: docId, ref: { colName, id: docId } });
                }
                if (matched.length >= n) break;
              }
              return {
                empty: matched.length === 0,
                size: matched.length,
                docs: matched,
              };
            },
          }),
        }),
      }),
      batch: () => {
        const refs: Array<{ colName: string; id: string }> = [];
        return {
          delete(ref: { colName: string; id: string }) {
            refs.push(ref);
          },
          commit: async () => {
            for (const ref of refs) {
              if (options?.ignoreDeletesOnCollection !== ref.colName) {
                getCol(ref.colName).delete(ref.id);
              }
            }
          },
        };
      },
    };

    return {
      db,
      store,
      clearFailures() {
        activeFailCollection = undefined;
        activePermDenied = false;
      },
    };
  }

  // 10a. Account deletion full success & cleanup verification
  const delUid = 'user-del-success';
  const successMock = createInMemoryDeletionDb({
    seed: {
      users: { [delUid]: { uid: delUid, email: 'user@example.com' } },
      channels: { [`channel-${delUid}`]: { ownerId: delUid, name: 'Test Channel' } },
      payoutProfiles: { [delUid]: { creatorUid: delUid, method: 'upi' } },
      videos: { 'v-1': { ownerId: delUid }, 'v-other': { ownerId: 'someone-else' } },
      reels: { 'r-1': { ownerId: delUid } },
      comments: { 'c-1': { userId: delUid } },
      followers: {
        'f-1': { followerId: delUid, creatorId: 'c-other' },
        'f-2': { followerId: 'c-other', creatorId: delUid },
      },
      watchLater: { 'wl-1': { userId: delUid } },
    },
  });

  let deletedAuthUid: string | null = null;
  const fullDelOutcome = await executeUserAccountDeletion(
    { uid: delUid },
    {
      db: successMock.db,
      deleteStorageAssetsFn: async () => ({ bucketAvailable: true, deletedObjects: 4 }),
      deleteAuthUserFn: async (uid) => {
        deletedAuthUid = uid;
      },
    }
  );
  assert.equal(fullDelOutcome.statusCode, 200);
  assert.equal(fullDelOutcome.body.success, true);
  assert.equal(fullDelOutcome.body.deletedFirestore, true);
  assert.equal(fullDelOutcome.body.partialFirestoreDeletion, false);
  assert.equal(fullDelOutcome.body.failedFirestoreTargets.length, 0);
  assert.equal(fullDelOutcome.body.deletedFirestoreTargets.length, 3 + USER_OWNED_DELETION_COLLECTIONS.length);
  assert.equal(fullDelOutcome.body.deletedStorage, true);
  assert.equal(fullDelOutcome.body.deletedAuth, true);
  assert.equal(fullDelOutcome.body.requiresClientAuthDelete, false);
  assert.equal(deletedAuthUid, delUid);
  assert.equal(successMock.store.get('users')?.has(delUid), false);
  assert.equal(successMock.store.get('videos')?.has('v-1'), false);
  assert.equal(successMock.store.get('videos')?.has('v-other'), true, 'Other users videos must remain untouched');

  // 10b. Existing client fallback behavior preserved when Firestore succeeds and Admin Auth deletion is unavailable
  const fallbackMock = createInMemoryDeletionDb({
    seed: {
      users: { [delUid]: { uid: delUid } },
      channels: { [`channel-${delUid}`]: { ownerId: delUid } },
    },
  });
  const fallbackAuthOutcome = await executeUserAccountDeletion(
    { uid: delUid },
    {
      db: fallbackMock.db,
      deleteStorageAssetsFn: async () => ({ bucketAvailable: false }),
      deleteAuthUserFn: async () => {
        throw Object.assign(new Error('7 PERMISSION_DENIED: roles/firebaseauth.admin missing'), { code: 7 });
      },
    }
  );
  assert.equal(fallbackAuthOutcome.statusCode, 200);
  assert.equal(fallbackAuthOutcome.body.success, true);
  assert.equal(fallbackAuthOutcome.body.deletedFirestore, true);
  assert.equal(fallbackAuthOutcome.body.deletedAuth, false);
  assert.equal(fallbackAuthOutcome.body.requiresClientAuthDelete, true);

  // 10c. Partial Firestore failure must NEVER return deletedFirestore: true, must report failed targets, preserve Auth for retry, and recover idempotently
  const partialUid = 'user-del-partial';
  const partialMock = createInMemoryDeletionDb({
    seed: {
      users: { [partialUid]: { uid: partialUid } },
      channels: { [`channel-${partialUid}`]: { ownerId: partialUid } },
      payoutProfiles: { [partialUid]: { creatorUid: partialUid } },
      videos: { 'v-p1': { ownerId: partialUid } },
      bookmarks: { 'b-p1': { userId: partialUid } },
    },
    failOnCollection: 'videos',
  });
  let authDeleteCalls = 0;
  const partialOutcome = await executeUserAccountDeletion(
    { uid: partialUid },
    {
      db: partialMock.db,
      deleteStorageAssetsFn: async () => ({ bucketAvailable: true }),
      deleteAuthUserFn: async () => {
        authDeleteCalls += 1;
      },
    }
  );
  assert.equal(partialOutcome.statusCode, 500);
  assert.equal(partialOutcome.body.success, false);
  assert.equal(partialOutcome.body.code, 'ACCOUNT_DELETE_PARTIAL_FAILURE');
  assert.equal(partialOutcome.body.deletedFirestore, false, 'Partial failure must NEVER claim deletedFirestore: true');
  assert.equal(partialOutcome.body.partialFirestoreDeletion, true);
  assert.ok(partialOutcome.body.failedFirestoreTargets.some((f) => f.target === 'videos:ownerId'));
  assert.ok(partialOutcome.body.deletedFirestoreTargets.includes('bookmarks:userId'));
  assert.equal(authDeleteCalls, 0, 'Auth deletion must NOT proceed when Firestore deletion is incomplete');
  assert.equal(partialOutcome.body.requiresClientAuthDelete, false);
  assert.equal(partialMock.store.get('videos')?.has('v-p1'), true);

  // Retry after clearing failure succeeds idempotently (even if already-deleted targets have 0 docs and Auth returns user-not-found)
  partialMock.clearFailures();
  const retryOutcome = await executeUserAccountDeletion(
    { uid: partialUid },
    {
      db: partialMock.db,
      deleteStorageAssetsFn: async () => ({ bucketAvailable: true }),
      deleteAuthUserFn: async () => {
        authDeleteCalls += 1;
      },
    }
  );
  assert.equal(retryOutcome.statusCode, 200);
  assert.equal(retryOutcome.body.success, true);
  assert.equal(retryOutcome.body.deletedFirestore, true);
  assert.equal(retryOutcome.body.partialFirestoreDeletion, false);
  assert.equal(retryOutcome.body.failedFirestoreTargets.length, 0);
  assert.equal(retryOutcome.body.deletedAuth, true);
  assert.equal(authDeleteCalls, 1);
  assert.equal(partialMock.store.get('videos')?.has('v-p1'), false);

  const secondRetryOutcome = await executeUserAccountDeletion(
    { uid: partialUid },
    {
      db: partialMock.db,
      deleteStorageAssetsFn: async () => ({ bucketAvailable: true }),
      deleteAuthUserFn: async () => {
        throw Object.assign(new Error('User record not found'), { code: 'auth/user-not-found' });
      },
    }
  );
  assert.equal(secondRetryOutcome.statusCode, 200);
  assert.equal(secondRetryOutcome.body.deletedFirestore, true);
  assert.equal(secondRetryOutcome.body.deletedAuth, true);

  // 10d. Missing Firestore permissions fails cleanly with 503 and deletedFirestore: false
  const permDeniedMock = createInMemoryDeletionDb({
    seed: { users: { [delUid]: { uid: delUid } }, videos: { 'v-pd': { ownerId: delUid } } },
    failWithPermissionDenied: true,
  });
  const permOutcome = await executeUserAccountDeletion(
    { uid: delUid },
    {
      db: permDeniedMock.db,
      deleteStorageAssetsFn: async () => ({ bucketAvailable: false }),
      deleteAuthUserFn: async () => {
        throw new Error('Should not be called');
      },
    }
  );
  assert.equal(permOutcome.statusCode, 503);
  assert.equal(permOutcome.body.success, false);
  assert.equal(permOutcome.body.code, 'ACCOUNT_DELETE_PERMISSION_DENIED');
  assert.equal(permOutcome.body.deletedFirestore, false);
  assert.ok(permOutcome.body.failedFirestoreTargets.every((f) => f.permissionDenied === true));

  // 10e. Silent non-deletion caught by deleteCollectionForUser post-delete verification
  const silentNonDelMock = createInMemoryDeletionDb({
    seed: { comments: { 'c-stuck': { userId: delUid } } },
    ignoreDeletesOnCollection: 'comments',
  });
  await assert.rejects(
    () => deleteCollectionForUser('comments', 'userId', delUid, { db: silentNonDelMock.db, allowRestFallback: false }),
    (err: any) => err?.code === 'DELETION_VERIFICATION_FAILED'
  );

  // 10f. Firebase token verification, revocation/disabled classification, and env checkRevokedTokens toggle
  assert.equal(serverConfig.checkRevokedTokens, false, 'Default checkRevokedTokens must stay false without roles/firebaseauth.viewer');
  assert.equal(
    resolveServerEnvironmentConfig({ FIREBASE_CHECK_REVOKED_TOKENS: 'true' } as any, mockApplet).checkRevokedTokens,
    true
  );

  let observedRevokeFlag: boolean | undefined;
  const decodedTok = await verifyFirebaseToken('valid-token', {
    verifyIdTokenFn: async (_t, checkRevoked) => {
      observedRevokeFlag = checkRevoked;
      return { uid: 'u-auth-ok', email: 'ok@viostreaming.app', email_verified: true } as any;
    },
  });
  assert.equal(decodedTok.uid, 'u-auth-ok');
  assert.equal(observedRevokeFlag, false);

  await verifyFirebaseToken('valid-token', {
    checkRevoked: true,
    verifyIdTokenFn: async (_t, checkRevoked) => {
      observedRevokeFlag = checkRevoked;
      return { uid: 'u-auth-ok' } as any;
    },
  });
  assert.equal(observedRevokeFlag, true);

  const runAuthMiddleware = async (
    authHeader: string | undefined,
    verifyIdTokenFn: (t: string, cr?: boolean) => Promise<any>
  ) => {
    const mw = createRequireFirebaseAuthMiddleware({ verifyIdTokenFn });
    let statusCode = 200;
    let body: any = null;
    let calledNext = false;
    const req: any = { headers: authHeader ? { authorization: authHeader } : {} };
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
    await mw(req, res, () => {
      calledNext = true;
    });
    return { statusCode, body, calledNext, user: req.user };
  };

  const validAuthRes = await runAuthMiddleware('Bearer ok.jwt', async () => ({ uid: 'u-1', email_verified: true }));
  assert.equal(validAuthRes.calledNext, true);
  assert.equal(validAuthRes.user?.uid, 'u-1');

  const expiredAuthRes = await runAuthMiddleware('Bearer exp.jwt', async () => {
    throw Object.assign(new Error('Firebase ID token has expired.'), { code: 'auth/id-token-expired' });
  });
  assert.equal(expiredAuthRes.statusCode, 401);
  assert.equal(expiredAuthRes.body?.code, 'AUTH_TOKEN_EXPIRED');
  assert.equal(expiredAuthRes.calledNext, false);

  const revokedAuthRes = await runAuthMiddleware('Bearer rev.jwt', async () => {
    throw Object.assign(new Error('Firebase ID token has been revoked.'), { code: 'auth/id-token-revoked' });
  });
  assert.equal(revokedAuthRes.statusCode, 401);
  assert.equal(revokedAuthRes.body?.code, 'AUTH_TOKEN_REVOKED');
  assert.equal(revokedAuthRes.calledNext, false);

  const disabledAuthRes = await runAuthMiddleware('Bearer dis.jwt', async () => {
    throw Object.assign(new Error('The user record is disabled.'), { code: 'auth/user-disabled' });
  });
  assert.equal(disabledAuthRes.statusCode, 403);
  assert.equal(disabledAuthRes.body?.code, 'AUTH_USER_DISABLED');
  assert.equal(disabledAuthRes.calledNext, false);

  const iamDeniedAuthRes = await runAuthMiddleware('Bearer iam.jwt', async () => {
    throw Object.assign(new Error('Insufficient permission'), { code: 'auth/insufficient-permission' });
  });
  assert.equal(iamDeniedAuthRes.statusCode, 503);
  assert.equal(iamDeniedAuthRes.body?.code, 'AUTH_VERIFICATION_UNAVAILABLE');

  // 10g. Admin authorization hardening (claims, active/revoked admins/{uid}, anonymous owner block, ordinary user block)
  assert.equal(isActiveAdminDocData({ active: true }), true);
  assert.equal(isActiveAdminDocData({ active: false }), false);
  assert.equal(isActiveAdminDocData({ revoked: true }), false);
  assert.equal(isActiveAdminDocData({ status: 'revoked' }), false);

  assert.equal(
    isVerifiedOwnerOrClaimAdmin({
      uid: 'anon-owner',
      email: OWNER_ADMIN_EMAIL,
      emailVerified: true,
      signInProvider: 'anonymous',
    }).isAdmin,
    false,
    'Anonymous sign-in provider must never gain owner admin access'
  );
  assert.equal(
    isVerifiedOwnerOrClaimAdmin({
      uid: 'forged-claim',
      customClaimAdmin: 'true',
    }).isAdmin,
    false,
    'Non-boolean customClaimAdmin must be rejected'
  );

  assert.equal(
    await checkActiveAdminsDoc('u-admin-active', null, {
      getAdminDocFn: async () => ({ exists: true, data: () => ({ active: true }) }),
    }),
    true
  );
  assert.equal(
    await checkActiveAdminsDoc('u-admin-revoked', null, {
      getAdminDocFn: async () => ({ exists: true, data: () => ({ revoked: true }) }),
    }),
    false
  );

  const runInjectedAdminGate = async (
    user: Record<string, any> | undefined,
    isAdminsMember: boolean
  ) => {
    const mw = createRequireAdminAuth({ isAdminsCollectionMemberFn: async () => isAdminsMember });
    let statusCode = 200;
    let body: any = null;
    let calledNext = false;
    const req: any = { user, headers: {} };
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
    await mw(req, res, () => {
      calledNext = true;
    });
    return { statusCode, body, calledNext, adminReason: req.adminReason };
  };

  assert.equal((await runInjectedAdminGate({ uid: 'u-adm', admin: true }, false)).adminReason, 'custom_claim');
  assert.equal((await runInjectedAdminGate({ uid: 'u-doc', email: 'ops@vio.app' }, true)).adminReason, 'admins_doc');
  assert.equal((await runInjectedAdminGate({ uid: 'u-user', email: 'user@vio.app', email_verified: true, role: 'admin' }, false)).statusCode, 403);
  assert.ok(
    rulesSrc.includes('match /admins/{uid}') && rulesSrc.includes('allow write: if false'),
    'firestore.rules must prevent users from self-writing /admins/{uid}'
  );

  // Ensure creator-facing monetization UI and API payloads never expose revenue share details
  const creatorDashSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'CreatorDashboard.tsx'), 'utf8');
  const langCtxSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'context', 'LanguageContext.tsx'), 'utf8');
  for (const forbidden of ['30/70', '30%', '70%', 'platformShare', 'creatorShareUsd']) {
    assert.ok(!creatorDashSrc.includes(forbidden), `CreatorDashboard.tsx must not expose "${forbidden}"`);
    assert.ok(!langCtxSrc.includes(forbidden), `LanguageContext.tsx must not expose "${forbidden}"`);
  }
  const summaryStart = mgmtRoutesSrc.indexOf("'/monetization/summary'");
  const summaryEnd = mgmtRoutesSrc.indexOf("'/monetization/payout-profile'", summaryStart);
  assert.ok(summaryStart > -1 && summaryEnd > summaryStart, 'Creator monetization summary route must exist');
  const summaryBlock = mgmtRoutesSrc.slice(summaryStart, summaryEnd);
  assert.ok(summaryBlock.includes('netEarningsUsd:'), 'Creator summary must expose netEarningsUsd');
  assert.ok(!summaryBlock.includes('creatorShareUsd:'), 'Creator summary must not expose creatorShareUsd');
  assert.ok(!summaryBlock.includes('platformShareUsd:'), 'Creator summary must not expose platformShareUsd');
  assert.ok(!summaryBlock.includes('grossUsd:'), 'Creator summary must not expose grossUsd');

  console.log('PASS: All monetization, security, playback HMAC, CDN edge cache, CORS, Android/PWA, telemetry hardening, database sync, backup, Step 13 account deletion/revocation/admin, and hygiene tests passed.');
}

runAsyncSecurityChecks().catch((err) => {
  console.error(err);
  process.exit(1);
});
