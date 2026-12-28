# VIO Streaming — AdMob `app-ads.txt`, `google-services.json` & Upload Keystore Setup Guide

Package: `com.viostreaming.app`

---

## 1. Why the AI Studio Staging URL Redirects `/app-ads.txt`

The AI Studio preview URL (`https://ais-pre-fpagfhdiyq4ciosw7vjens-189487773844.asia-northeast1.run.app`) sits behind Google AI Studio's authenticated preview proxy. Every unauthenticated GET request receives **`HTTP 302` → `/__cookie_check.html?return_url=...`**.

Google's AdMob `app-ads.txt` crawler does **not** carry browser session cookies and requires a direct **`HTTP 200`** response with `Content-Type: text/plain` on a public HTTPS domain matching your Google Play Console **Developer website** URL.

### What Is Now Configured in Your Codebase
- **`server.ts`** — Explicit `GET /app-ads.txt` route (before static/SPA fallback) returning `HTTP 200`, `Content-Type: text/plain; charset=utf-8`, `Cache-Control: public, max-age=3600`, and `X-Content-Type-Options: nosniff`. Zero auth/security rules on `/api/*` or any other route were weakened.
- **`vercel.json`** — Adds `Content-Type: text/plain; charset=utf-8` header for `/app-ads.txt` and excludes `/app-ads.txt`, `/privacy-policy.html`, `/terms.html`, `/manifest.json`, `/sw.js`, and `/assets/` from the SPA rewrite to `index.html`.
- **`public/_redirects`** — Adds explicit `200` passthrough entries for `/app-ads.txt`, `/privacy-policy.html`, and `/terms.html` before the `/*` SPA catch-all.
- **`public/app-ads.txt`** — Preserves your exact publisher line (`DIRECT`):
  ```text
  google.com, pub-7864026646346343, DIRECT, f08c47fec0942fa0
  ```

### Public Production Domain Checklist
Once deployed to your own public HTTPS domain (standalone Cloud Run custom domain, Vercel, Netlify, or Cloudflare Pages) **without** an auth proxy, verify all four URLs return `HTTP 200`:
- `https://<your-domain>/app-ads.txt` → `Content-Type: text/plain; charset=utf-8`
- `https://<your-domain>/privacy-policy.html` → `text/html` (includes Auth, Media, DM, Calling/Camera/Mic, AdMob/UMP, Deletion)
- `https://<your-domain>/terms.html` → `text/html`
- `https://<your-domain>/delete-account` → loads VIO Streaming Account Deletion flow

---

## 2. How to Safely Provide `android/app/google-services.json`

Never commit `google-services.json` to a public repository.

1. Open **Firebase Console → Project Settings → General → Your apps → Add app → Android** (or select existing `com.viostreaming.app`).
2. Confirm the Android package name is **exactly** `com.viostreaming.app`.
3. Add **both** SHA-1 and SHA-256 certificate fingerprints:
   - Your **upload keystore** SHA-1 & SHA-256 (from step 3 below)
   - Your **Google Play App Signing** key SHA-1 & SHA-256 (from Play Console → *App integrity → Play App Signing*, once enrolled)
4. Download `google-services.json`.
5. **For local signed builds:** place it at `android/app/google-services.json` (git-ignored).
6. **For GitHub Actions (`android-release-aab.yml`):** base64-encode it locally and store it as the encrypted repository secret **`GOOGLE_SERVICES_JSON_BASE64`**:
   ```bash
   # macOS / Linux
   base64 -i google-services.json | tr -d '\n'
   ```
   ```powershell
   # Windows PowerShell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("google-services.json"))
   ```

---

## 3. Secure Android Upload Keystore Setup (Offline Only)

**Never** share your keystore file or passwords in chat, email, or Git commits. Generate it offline on your own secure machine and store a backup in an encrypted password manager / offline drive.

1. Generate the RSA 2048 upload keystore:
   ```bash
   keytool -genkeypair -v \
     -keystore vio-upload-keystore.jks \
     -keyalg RSA \
     -keysize 2048 \
     -validity 10000 \
     -alias vio-upload
   ```
2. Print SHA-1 and SHA-256 fingerprints (add these to Firebase Console):
   ```bash
   keytool -list -v -keystore vio-upload-keystore.jks -alias vio-upload
   ```
3. **Option A — Local build (`android/keystore.properties`, untracked by Git):**
   ```properties
   storeFile=/absolute/path/to/vio-upload-keystore.jks
   storePassword=<YOUR_STORE_PASSWORD>
   keyAlias=vio-upload
   keyPassword=<YOUR_KEY_PASSWORD>
   ```
4. **Option B — GitHub Actions encrypted secrets (for `.github/workflows/android-release-aab.yml`):**
   - `ANDROID_KEYSTORE_BASE64` — single-line base64 of `vio-upload-keystore.jks`
   - `ANDROID_KEYSTORE_PASSWORD` — keystore password
   - `ANDROID_KEY_ALIAS` — alias (e.g. `vio-upload`)
   - `ANDROID_KEY_PASSWORD` — key password
   - `GOOGLE_SERVICES_JSON_BASE64` — single-line base64 of `google-services.json`
   - `VITE_API_BASE_URL` — your live standalone `https://` Cloud Run backend URL (must return JSON on `/api/health`)
   - Optional overrides: `ADMOB_APP_ID`, `ADMOB_BANNER_AD_UNIT_ID`, `VITE_ADMOB_BANNER_AD_UNIT_ID`, `VITE_CDN_BASE_URL`, `VITE_FIREBASE_APP_CHECK_SITE_KEY`

The workflow automatically deletes temporary `vio-upload.jks` and `google-services.json` files after the build finishes (`if: always()`).

---

## 4. Generating the Signed Play Store AAB

### Via GitHub Actions (Recommended)
1. Configure the encrypted secrets listed above in **GitHub → Settings → Secrets and variables → Actions**.
2. Run **Actions → Build Signed Android Release AAB → Run workflow**.
3. Download the verified artifact `vio-streaming-release-aab` (`app-release.aab`).

### Locally (JDK 21 + Android SDK 36)
```bash
VITE_API_BASE_URL="https://<your-production-api-domain>" npm run build
npx cap copy android
cd android && ./gradlew bundleRelease --no-daemon
```
Output: `android/app/build/outputs/bundle/release/app-release.aab`.

---

## 5. Verifying AdMob Production Readiness
- **Debug builds** always use Google's official test App ID and Banner Ad Unit ID.
- **Release builds** use your real production App ID and Banner Ad Unit ID only when `isProdBuild === true`, `!forceTestAds`, and native `BuildConfig` confirms `!isDebug && !admobUseTestAds`.
- After publishing to Google Play and pointing Play Console's **Developer website** to your public domain hosting `/app-ads.txt`:
  1. Link the Play Store app in **AdMob Console → Apps → `com.viostreaming.app`**.
  2. Confirm `app-ads.txt` status shows **Authorized** and app status shows **Ready**.
  3. Publish **UMP Privacy & Messaging** consent forms (GDPR / US states).
  4. Monitor real impressions, match rate, and requests in **AdMob Console → Reports** (never click your own live ads).
