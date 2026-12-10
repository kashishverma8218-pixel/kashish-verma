import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OWNER_ADMIN_EMAIL,
  MIN_WITHDRAWAL_USD,
  calculateRevenueSplitCents,
  validatePayoutProfileInput,
  validateWithdrawalRequestInput,
  isVerifiedOwnerOrClaimAdmin,
} from './monetizationHelpers';
import {
  isSafeAssetOrHttpsUrl,
  isOriginAllowedByPolicy,
  isValidResourceId,
  sanitizeLogError,
} from './securityHelpers';
import { createPlaybackToken, verifyPlaybackToken } from './playbackService';
import { calculateRevenueSplit } from '../src/utils/revenueSharing';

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

// 7. Static source hygiene checks (no hardcoded fake channel followers or SHORTS_SERIES demo array)
const watchSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WatchView.tsx'), 'utf8');
assert.ok(!watchSrc.includes('100K followers'), 'WatchView must not contain 100K followers fallback');
const reelsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ReelsView.tsx'), 'utf8');
assert.ok(!reelsSrc.includes('Blender Animation Studios'), 'ReelsView must not bundle hardcoded demo SHORTS_SERIES');
const settingsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/SettingsModal.tsx'), 'utf8');
assert.ok(settingsSrc.includes('/privacy-policy.html'), 'SettingsModal must link privacy-policy.html');
assert.ok(settingsSrc.includes('/terms.html'), 'SettingsModal must link terms.html');

console.log('PASS: All monetization, security, playback HMAC, CORS, and hygiene tests passed.');
