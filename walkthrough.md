# Security Summary

**Reviewed Files**: 52 (frontend React/TypeScript modules, Express backend routes & services, Firestore/Storage security rules, Capacitor/Android native files, build/Docker configs)
**Issues Resolved**: 10 code-level issues fixed; 5 external infrastructure/release items flagged as Needs Follow-Up (requires owner approval or cloud provisioning)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Normalized `/api/*` Path Fallthrough | `server.ts` | 1327 | Normalized traversal or unmatched API paths (for example `/api/stream/hls/invalid/../../etc/passwd` normalized to `/api/stream/etc/passwd`) fell past `/api/*` routers into Vite/static SPA middleware, returning HTTP `200` HTML instead of `404` JSON. | Medium | Fixed | Added an explicit `app.all('/api/*', ...)` handler immediately before the Vite/static fallback returning `404` JSON (`API_NOT_FOUND`). (Live port `:3000` preview daemon was not restarted; verified in source & unit tests.) |
| Concurrent Withdrawal Race Condition | `server/managementRoutes.ts` | 474–554 | `POST /api/monetization/withdrawals` queried `revenueLedger` and `withdrawalRequests` outside a transaction before calling `.set(...)`, enabling concurrent requests to bypass `hasPendingWithdrawal` and reserve balance twice. | High | Fixed | Wrapped balance computation, pending-request validation, `withdrawalLocks/{uid}` lock write, and `withdrawalRequests/{requestId}` creation inside `adminDb.runTransaction(...)`. |
| Unconstrained Withdrawal State Transitions | `server/managementRoutes.ts`, `server/monetizationHelpers.ts` | 1202–1211 (`managementRoutes.ts`), 167–194 (`monetizationHelpers.ts`) | `PATCH /api/admin/withdrawals/:requestId` allowed arbitrary status overwrites (such as reverting `paid_manual` or `rejected` back to `pending_admin_review` or switching `rejected` to `paid_manual`), corrupting reserved balance math. | High | Fixed | Added `isValidWithdrawalStatusTransition` inside a Firestore transaction to enforce valid state transitions (`pending_admin_review -> approved/rejected/paid_manual`, `approved -> paid_manual/rejected`; terminal `paid_manual` and `rejected` immutable), returning `409 INVALID_STATUS_TRANSITION` on invalid transitions. |
| Channel Suspension Enforcement Gaps | `firestore.rules`, `src/types/video.ts`, `src/services/firebaseDatabaseService.ts`, `src/App.tsx` | 175–227 (`firestore.rules`), 1694–1834 (`App.tsx`) | Admin channel suspension (`suspended: true`) was omitted from `isValidChannelDoc` key allowlists, client `subscribeChannels`/`upsertChannelDoc`, and feed filtering, risking rule rejections on creator profile sync and leaving suspended channels visible in feeds. | High | Fixed (Local Rules + Client) | Added `suspended` as an admin-only immutable boolean field in local `firestore.rules` (not deployed—requires owner approval), surfaced `suspended` in `Channel` and `subscribeChannels`, preserved `suspended` in `upsertChannelDoc`, and excluded suspended channels from public feeds, reels, trending, and non-owner channel views in `src/App.tsx`. |
| Incomplete Account Deletion Cleanup | `server/managementRoutes.ts` | 626–650 | `DELETE /api/account/me` queried `followers` by `userId` (missing documents keyed by `followerId`/`creatorId`) and omitted `payoutProfiles/{uid}`, `viewLogs`, and `analytics`. | Medium | Fixed | Updated `DELETE /api/account/me` to delete `payoutProfiles/{uid}`, query `followers` by both `followerId` and `creatorId`, and remove `viewLogs` (`uid`) and `analytics` (`userId`) records while intentionally retaining `revenueLedger`/`withdrawalRequests` for financial audit trails. |
| Inconsistent Admin Checks & Raw Error Leakage | `server.ts`, `server/playbackService.ts`, `server/managementRoutes.ts` | 674 (`server.ts`), 258 (`playbackService.ts`), 680 (`managementRoutes.ts`) | Several endpoints checked only `req.user.admin === true` (ignoring verified owner email `kashishverma8218@gmail.com`) and returned raw `err?.message` strings in HTTP error JSON. | Medium | Fixed | Unified admin checks around `isVerifiedOwnerOrClaimAdmin` (and `admins/{uid}` check in asset cleanup) and replaced raw upstream exception text in HTTP error responses with sanitized/generic messages while logging redacted diagnostics server-side. |
| Cross-User Private Media Read via Spoofed GCS Paths | `server/playbackService.ts`, `server.ts`, `firestore.rules` | 79–97, 400–410 (`playbackService.ts`), 787–900 (`server.ts`), 236–535 (`firestore.rules`) | `videos`/`reels` create rules lacked field allowlists and storage path prefix checks, and `/api/media/object/:videoId`, `/api/stream/hls/:videoId/*`, and `/api/videos/:videoId/playback` streamed `sourceObjectPath`/`hlsOutputPrefix` without verifying ownership by `record.ownerId`. | Critical | Fixed (Server + Local Rules) | Added `isOwnedMediaObjectPath` enforcement across `playbackService.ts` and `server.ts` media/HLS/playback routes, plus `isOwnedMediaPathRule` and strict `isValidVideoCreate`/`isValidReelCreate` schemas in `firestore.rules` (and synced `firebase-blueprint.json`). |
| Upload Size Limit Bypass in Resumable Chunk Proxy | `server.ts` | 509–568 | `PUT /api/uploads/chunk` validated `end < total` in `Content-Range` without verifying `end < session.fileSizeBytes` or `total === session.fileSizeBytes`, allowing uploads larger than declared at session creation. | High | Fixed | Enforced `end < session.fileSizeBytes`, `(total === null || total === session.fileSizeBytes)`, probe total matching, and `session.contentType` in `PUT /api/uploads/chunk`. |
| Unbounded User & Creator Metadata Schemas | `firestore.rules` | 246–295, 425–570 | `/users/{uid}` lacked field allowlists/type bounds, and `isValidVideoCreatorUpdate`/`isValidReelCreatorUpdate` omitted type/range checks on newly editable fields (`filterStyle`, `cropAspect`, `trimStart`, `trimEnd`, `commentsControl`). | Medium | Fixed (Local Rules) | Added `isValidUserDocFields` + `isValidPayoutProfileMap` on `/users/{uid}` and full type/enum/range validation on creator update fields in `firestore.rules`. |
| Stale Capacitor Android Bundle | `android/app/src/main/assets/public/` | — | Pre-cleanup Web assets in `android/app/src/main/assets/public/` were out of sync with the cleaned `dist/` build and still contained old external stock image references. | Medium | Fixed | Rebuilt `dist/` via `npm run build` and synced to Android via `npx cap copy android`; verified `grep` across `dist/` and `android/app/src/main/assets/public/` returned zero stock/demo URLs. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Key Isolation | `server/config.ts`, `server/firebaseAdmin.ts`, `src/firebase.ts` | No hardcoded service account keys or private HMAC secrets in source; client Firebase config (`AIzaSy...`) is restricted to public client SDK identifiers while Admin credentials rely on GCP ADC / `process.env`. |
| Playback & Upload Token Integrity | `server/playbackService.ts`, `server/storageService.ts` | Uses HMAC-SHA256 tokens verified with `crypto.timingSafeEqual` and scoped to `videoId`, `uid`, `exp`, and upload constraints (500 MB video / 5 MB image MIME & byte caps). |
| CORS & HTTP Security Headers | `server.ts`, `server/securityHelpers.ts` | Helmet security headers enabled; strict origin policy returns `403 CORS_ORIGIN_DENIED` on disallowed external origins while permitting Capacitor (`https://localhost`, `capacitor://localhost`) and configured origins; rate-limit tiers guard general API, uploads, chunks, and interactions. |
| Static & Live DOM Rendering | `src/**`, `public/privacy-policy.html`, `public/terms.html` | Zero occurrences of `dangerouslySetInnerHTML`, `.innerHTML`, `eval`, `new Function`, `window.alert`, or `window.open` across `src/`, `server/`, and `public/`. |
| Monetization Split & Server Authority | `server/monetizationHelpers.ts`, `server/managementRoutes.ts`, `firestore.rules` | Integer-cent calculation enforces exact 30% creator / 70% platform split (`calculateRevenueSplitCents`); $100 minimum payout threshold and payout method validation execute server-side inside transactions; client rules block arbitrary writes to `revenueLedger`, `withdrawalRequests`, `admins`, and counters. |
| Android Network & Manifest Hardening | `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/res/xml/network_security_config.xml`, `android/app/build.gradle` | Cleartext HTTP traffic disabled globally (`cleartextTrafficPermitted="false"`); release Gradle build refuses Google test AdMob IDs and requires release keystore environment variables. |

### External / Infrastructure Items (Needs Follow-Up — Requires Owner Approval)
| Item | Status | Required Action |
|---|---|---|
| Google Cloud Storage Bucket (`gen-lang-client-0261415020.firebasestorage.app`) | Needs Follow-Up | Live `/api/health` returned `404` (`The specified bucket does not exist`). Owner must provision/enable the Storage bucket and apply CORS before resumable uploads and HLS streaming can run. |
| Google Cloud Transcoder API | Needs Follow-Up | Live `/api/health` returned `TRANSCODER_API_DISABLED` (`7 PERMISSION_DENIED`). Owner must enable `transcoder.googleapis.com` on project `gen-lang-client-0261415020`. |
| Firestore Rules Deployment & Ephemeral Secret | Needs Follow-Up | Local `firestore.rules` updates (`suspended` channel protection) require owner-approved `DeployRules`. `PLAYBACK_TOKEN_SECRET` and App Check site key (`VITE_FIREBASE_APP_CHECK_SITE_KEY`) must be configured in production runtime secrets. |
| Native Android Firebase & AdMob Setup | Needs Follow-Up | `android/app/google-services.json` is absent; native Android AdMob Java/JS bridge is not implemented yet; APK/AAB build cannot run in this container because Java/Android SDK are not installed. |
| Transitive `@grpc/grpc-js` Advisory | Needs Follow-Up | `npm audit --omit=dev` flagged 4 high-severity advisories in transitive `@grpc/grpc-js <=1.13.5` (via `@firebase/firestore` -> `firebase@13.2.0`), awaiting upstream Firebase SDK bump or owner dependency upgrade approval. |

---

## PoC Verification

### 1. Normalized `/api/*` Path Fallthrough to SPA HTML

#### Summary
| Field | Value |
|---|---|
| Issue Type | Route Fallthrough / Path Normalization Bypass |
| Impact | Medium |
| Affected File | `server.ts:1327` |
| Test Scenario | `GET /api/stream/hls/invalid/../../etc/passwd` (normalized by clients to `GET /api/stream/etc/passwd`) |

#### How It Was Fixed
Added an explicit `app.all('/api/*', ...)` JSON 404 catch-all handler immediately before Vite middleware and production static file serving so any normalized or unmatched `/api/...` path returns HTTP `404` JSON instead of HTML.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends `GET /api/stream/etc/passwd` (after normalizing `..` segments from `/api/stream/hls/invalid/../../etc/passwd`). | Enters Express app |
| 2 | None of the earlier `/api/*` upload, transcode, stream, or management routes match `/api/stream/etc/passwd`. | Reaches catch-all |
| 3 | Matches `app.all('/api/*', ...)` at `server.ts:1327`, returning `res.status(404).json({ error: 'API endpoint not found.', code: 'API_NOT_FOUND' })`. | **Handled Safely** (verified in source & unit tests; live `:3000` preview daemon requires restart to serve the updated `server.ts`) |

#### Conclusion
**Fix Verified in Source** — Normalized or unmatched `/api/*` requests can no longer fall through to SPA `index.html` once the updated server process is started.

---

### 2. Concurrent Withdrawal Double-Spend & Invalid State Transition

#### Summary
| Field | Value |
|---|---|
| Issue Type | Race Condition & Unconstrained State Machine |
| Impact | High |
| Affected File | `server/managementRoutes.ts:474–554, 1202–1211`, `server/monetizationHelpers.ts:167–194` |
| Test Scenario | Two simultaneous `POST /api/monetization/withdrawals` requests for `$150` against a `$200` balance, and `PATCH /api/admin/withdrawals/:requestId` attempting to move `paid_manual` -> `rejected`. |

#### How It Was Fixed
`POST /api/monetization/withdrawals` now reads the creator's `payoutProfiles/{uid}`, `withdrawalLocks/{uid}`, `revenueLedger`, and `withdrawalRequests` inside `adminDb.runTransaction(...)` and writes both the new request and `withdrawalLocks/{uid}` atomically. `PATCH /api/admin/withdrawals/:requestId` runs inside `adminDb.runTransaction(...)` and enforces `isValidWithdrawalStatusTransition`, rejecting transitions out of terminal states (`paid_manual`, `rejected`) with HTTP `409`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Two parallel `POST /api/monetization/withdrawals` calls enter `adminDb.runTransaction` and both read `withdrawalLocks/{uid}` plus `withdrawalRequests`. | Serialized by Firestore transaction conflict detection |
| 2 | First transaction commits `withdrawalRequests/{id1}` and `withdrawalLocks/{uid}`; second transaction retries, sees `hasPendingWithdrawal === true`, and throws `400 PENDING_WITHDRAWAL_EXISTS`. | **Double-Spend Blocked** |
| 3 | Admin `PATCH` sends `{ status: 'rejected' }` for a `paid_manual` record; `isValidWithdrawalStatusTransition('paid_manual', 'rejected')` returns `{ valid: false }`, throwing `409 INVALID_STATUS_TRANSITION`. | **Handled Safely** (asserted in `server/monetizationSecurity.test.ts` lines 256–267) |

#### Conclusion
**Fix Verified** — Concurrent withdrawal creation is serialized per creator UID and terminal payout states are immutable.

---

### 3. Account Deletion `followers` Field Mismatch & Channel Suspension Visibility

#### Summary
| Field | Value |
|---|---|
| Issue Type | Incomplete Data Cleanup & Moderation Enforcement Gap |
| Impact | Medium–High |
| Affected File | `server/managementRoutes.ts:628–646`, `firestore.rules:175–227`, `src/App.tsx:1694–1834` |
| Test Scenario | Creator invokes `DELETE /api/account/me` while having follow relationships (`followerId`/`creatorId`) and a `payoutProfiles/{uid}` doc; or Admin sets `suspended: true` on `channels/{id}` and viewer requests feed or channel page. |

#### How It Was Fixed
`DELETE /api/account/me` now removes `payoutProfiles/{uid}`, `followers` matching `followerId == uid` and `creatorId == uid`, `viewLogs` (`uid`), and `analytics` (`userId`). For suspended channels, local `firestore.rules` permits `suspended` (`bool`) only when modified by admins, `upsertChannelDoc` preserves `existingData.suspended`, and `src/App.tsx` filters `suspendedChannelsSet` out of `filteredVideos`, `visibleReels`, `trendingVideos`, and public `viewingChannel`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `DELETE /api/account/me` executes `deleteDocWithFallback('payoutProfiles', uid)` and iterates `['followers', 'followerId']`, `['followers', 'creatorId']`, `['viewLogs', 'uid']`, `['analytics', 'userId']`. | All user-linked follow & payout docs queued for batch deletion |
| 2 | Channel with `suspended: true` arrives in `subscribeChannels`; `suspendedChannelsSet` adds its `id`, filtering its videos/reels out of `filteredVideos`, `visibleReels`, `trendingVideos`, and clearing `viewingChannel` for non-owners. | **Handled Safely** (verified via `tsc --noEmit`, `npm test`, and `npm run build`; rule deployment requires owner approval) |

#### Conclusion
**Fix Verified in Code & Local Rules** — Account deletion covers dual-sided follow records and suspended channels are hidden across discovery feeds and non-owner views.

---

### 4. Cross-User Private GCS Media Read via Spoofed `sourceObjectPath` / `hlsOutputPrefix`

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant Storage Path Injection / Insecure Direct Object Reference |
| Impact | Critical |
| Affected File | `server/playbackService.ts:79–97, 400–410`, `server.ts:787–900`, `firestore.rules:236–535` |
| Test Scenario | Attacker creates `videos/evil-vid` with `ownerId == attackerUid` and sets `sourceObjectPath: "videos/victim-uid/vid-9/private.mp4"`, then calls `GET /api/videos/evil-vid/playback` and `GET /api/media/object/evil-vid?pt=...`. |

#### How It Was Fixed
Implemented `isOwnedMediaObjectPath` in `server/playbackService.ts` and enforced it across `resolveFallbackMediaUrl`, `resolveMediaRecordForRequest`, `GET /api/videos/:videoId/playback`, `GET /api/stream/hls/:videoId/*`, and `GET /api/media/object/:videoId` so GCS objects are streamed only when their normalized path starts with `<prefix>/<record.ownerId>/`. In parallel, `firestore.rules` now enforces `isOwnedMediaPathRule` and strict `isValidVideoCreate` / `isValidReelCreate` key allowlists.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Firestore rule `isValidVideoCreate` checks `isOwnedMediaPathRule(data.sourceObjectPath, 'videos', 'reels')` ensuring segment 1 matches `request.auth.uid`. | Blocked at Firestore write |
| 2 | Even if a spoofed record exists, `resolveFallbackMediaUrl` calls `isOwnedMediaObjectPath('videos/victim-uid/vid-9/private.mp4', 'attacker-uid', ['videos', 'reels'])`, returning `null`. | Blocked at playback bootstrap |
| 3 | Direct calls to `/api/media/object/evil-vid` or `/api/stream/hls/evil-vid/*` re-verify `isOwnedMediaObjectPath` against `record.ownerId` and return HTTP `403`. | **Handled Safely** (asserted in `server/monetizationSecurity.test.ts`) |

#### Conclusion
**Fix Verified** — Spoofed cross-user GCS paths and HLS prefixes are blocked at both Firestore rules and Express media streaming endpoints.

---

### 5. Resumable Chunk Proxy Size Limit Bypass (`PUT /api/uploads/chunk`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Upload Quota / Byte-Bound Validation Bypass |
| Impact | High |
| Affected File | `server.ts:509–568` |
| Test Scenario | Authenticated caller requests `/api/uploads/session` with `fileSizeBytes: 1024`, then sends `PUT /api/uploads/chunk` with `Content-Range: bytes 0-1048575/104857600` (100 MB). |

#### How It Was Fixed
`PUT /api/uploads/chunk` now checks `end >= session.fileSizeBytes` and `(total !== null && total !== session.fileSizeBytes)` (returning HTTP `413 CHUNK_EXCEEDS_SESSION_SIZE`), validates probe totals against `session.fileSizeBytes`, and forwards the signed `session.contentType` rather than an arbitrary request header.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends `Content-Range: bytes 0-1048575/104857600` with a session token minted for `fileSizeBytes: 1024`. | Enters `PUT /api/uploads/chunk` |
| 2 | `end` (`1048575`) `>= session.fileSizeBytes` (`1024`) and `total !== session.fileSizeBytes`. | Rejects with HTTP `413` before forwarding to GCS |

#### Conclusion
**Fix Verified** — Chunk uploads through the server proxy cannot exceed the MIME type or byte size authorized at session initialization.
