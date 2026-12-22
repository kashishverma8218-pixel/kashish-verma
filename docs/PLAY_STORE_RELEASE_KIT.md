# VIO Streaming — Google Play Store Release Kit

- **App Name:** VIO Streaming (`Vio streaming`)
- **Android Package Name:** `com.viostreaming.app`
- **Target API / Stack:** Capacitor Android 8.6.0 (`compileSdk 36`, `targetSdk 36`), Java 21, `androidx.appcompat`, `@capawesome/capacitor-google-sign-in`, `@capacitor-community/admob@8.5.1`
- **Primary Brand Colors:** Royal Blue `#155EEF`, Electric Purple `#713BFF`, Cyan `#00CFE8`, Dark Navy `#080D1C`, White `#FFFFFF`

---

## 1. Play Store Listing Assets & Copy

1. **App Title (30 chars max):**
   `VIO Streaming - Videos & Reels` (30 characters)

2. **Short Description (80 chars max):**
   `Watch HD long videos & Reels, follow creators, save playlists & share.` (70 characters)

3. **Full Description (4000 chars max):**
   ```text
   VIO Streaming brings full-length HD videos and vertical Reels together in one fast, creator-first streaming platform.

   WATCH & DISCOVER
   • Stream crisp long-form videos with adaptive quality, chapters, theater mode, miniplayer dock, and keyboard shortcuts.
   • Swipe through vertical Reels with instant audio controls, comments, likes, saves, and creator attribution.
   • Browse Trending, category feeds, and channels you Follow.

   BUILD YOUR LIBRARY
   • Save videos to Watch Later and build custom playlists synced to your account.
   • Manage Watch History, Liked Videos, Bookmarks, and Saved Reels in LibraryView.
   • Block channels you do not want to see and customize playback preferences.

   CREATE & PUBLISH
   • Upload long videos (up to 500 MB) and vertical Reels directly from Gallery, Camera Recording, or verified HTTPS media links.
   • Trim clips, select aspect ratios, apply color filters, and choose custom thumbnails.
   • Manage uploads, view analytics, review payout eligibility, and update channel branding in Creator Studio.

   SAFETY, PRIVACY & CONTROL
   • Firebase Authentication with Google Sign-In, Email/Password, and password recovery.
   • Restricted Mode filtering, content reporting, and self-service account deletion directly inside Settings.
   • Full Privacy Policy and Terms of Service accessible both inside the app and on the web.
   ```

4. **App Icon (512×512 PNG):**
   - Existing asset verified at `android/play-store-assets/icon-512.png` and launcher mipmaps in `android/app/src/main/res/mipmap-*`.

5. **Feature Graphic (1024×500 PNG):**
   - Existing asset verified at `android/play-store-assets/feature-graphic-1024x500.png`.

6. **Screenshots (Phone + Tablet):**
   - **Status:** PENDING external device/emulator capture once live Storage bucket + production server URL are active.
   - Required captures (at least 4 phone 9:16 + 2 tablet 16:9/7-inch):
     1. Home Feed (Light & Dark Navy themes)
     2. Long Video Watch View + Comments + Playlists
     3. Vertical Reels Player
     4. Creator Studio Upload / LibraryView
     5. Channel Profile & Settings (Account Deletion + Privacy Policy visible)

7. **Category & Contact Details:**
   - **App Category:** Video Players & Editors
   - **Tags:** Video Streaming, Short Videos, Reels, Creator Studio
   - **Developer Support Email:** `support@viostreaming.app` (or active Google Play Developer Console support email, e.g., owner contact)
   - **Website URL:** Active Cloud Run production custom domain (currently staging Cloud Run URL: `https://ais-pre-fpagfhdiyq4ciosw7vjens-189487773844.asia-northeast1.run.app`)

8. **Privacy Policy & Terms URLs:**
   - Hosted at `/privacy-policy.html` and `/terms.html` on the production web domain and linked inside `SettingsModal.tsx`.

9. **Terms of Service & Account Deletion:**
   - **In-app Account Deletion:** Available in `SettingsModal.tsx` -> *Account & Privacy* -> *Delete Account*, invoking `DELETE /api/account/me` + `firebase/auth` `deleteUser`.
   - **Web Account Deletion URL:** Provide `https://<your-production-domain>/privacy-policy.html#account-deletion` in Play Console Data Safety.

---

## 2. Google Play Policy Declarations

10. **Data Safety Form Draft:**
    - **Does your app collect or share any required user data types?** Yes.
    - **Data Collected:**
      - *Personal Info:* Name, Email address, User IDs (Firebase UID) — Purpose: Account management, App functionality (Authentication, Creator Profile, Payout Requests if creator opts in).
      - *Photos & Videos / Files:* User-uploaded videos, Reels, thumbnails, profile images — Purpose: App functionality (Media hosting & streaming).
      - *User Activity / Interactions:* Watch history, playlists, likes, comments, subscriptions/follows, search history — Purpose: App functionality, Personalization.
      - *Device / Ad Identifiers:* Android Advertising ID (`com.google.android.gms.permission.AD_ID`), IP address, approximate diagnostics, and ad interaction signals via Google Mobile Ads SDK (AdMob) — Purpose: Advertising, analytics, fraud prevention.
    - **Is data encrypted in transit?** Yes (TLS 1.3 / HTTPS enforced via `network_security_config.xml` and `allowMixedContent: false`).
    - **Can users request data deletion?** Yes (self-service inside Settings and via Privacy Policy deletion steps).

11. **Content Rating Questionnaire Guidance (IARC):**
    - Category: Streaming / User-Generated Video Platform.
    - Declare User-Generated Content (UGC) sharing and social interactions.
    - Age Rating Target: **Teen / 12+** (due to UGC video & comment capabilities + Restricted Mode toggle + moderation/reporting tools).

12. **Ads Declaration:**
    - **Does your app contain ads?** **Yes** (Google AdMob responsive banner on Home screen; App ID `ca-app-pub-7864026646346343~1411946052`, Banner Unit `ca-app-pub-7864026646346343/1143034469`). Host `app-ads.txt` at `https://<developer-website>/app-ads.txt` and configure UMP consent messaging in AdMob Console.

13. **Target Audience Declaration:**
    - Target Age Group: **13+ / 16+ and 18+** (Do NOT target children under 13 unless COPPA/Families Policy compliance is explicitly implemented).

14. **Permissions Justification:**
    - `android.permission.INTERNET`: Required for video streaming, Firebase Auth, Firestore sync, and uploads.
    - `android.permission.ACCESS_NETWORK_STATE`: Required to detect offline/online transitions for Firestore and player buffering.
    - `com.google.android.gms.permission.AD_ID`: Required for Google AdMob advertising on Android 13+ (must be declared in Play Console Advertising ID declaration).
    - **Media Picker Privacy:** Uses Android system document/photo picker via WebView `<input type="file">`; broad `READ_MEDIA_VIDEO` / `READ_EXTERNAL_STORAGE` permissions are intentionally NOT declared, avoiding Play Console media permission audits.

15. **User-Generated Content (UGC) Policy Compliance:**
    - Content Reporting implemented (`reports` collection + report UI on Watch/Reels/Comments).
    - Channel Blocking implemented (`blockedChannelIds` synced to `users/{uid}` and filtered across feeds).
    - Owner/Admin moderation panel implemented (`AdminPanel.tsx` + `/api/admin/*`) to hide/delete violating media, delete comments, and suspend channels.
    - Community guidelines & Terms of Service published at `/terms.html`.

16. **Account Deletion Policy Compliance:**
    - Implemented in `SettingsModal.tsx` + `DELETE /api/account/me` + client `deleteUser()`.

17. **Play App Signing & Keystore Instructions:**
    - **CRITICAL:** Never commit `.jks` / `.keystore` files or passwords into Git.
    - Generate upload keystore offline on secure build machine:
      ```bash
      keytool -genkey -v -keystore vio-upload-keystore.jks \
        -keyalg RSA -keysize 2048 -validity 10000 -alias vio-upload
      ```
    - Export SHA-1 and SHA-256 fingerprints (`keytool -list -v -keystore vio-upload-keystore.jks`) and add BOTH debug + upload + Play App Signing SHA-1/SHA-256 certificates to Firebase Console -> Project Settings -> Android App (`com.viostreaming.app`), then download `android/app/google-services.json`.

18. **Reviewer Test Account Instructions (For Play Console Review):**
    - Provide a dedicated non-admin test email/password created in Firebase Auth inside Play Console -> *App content -> App access* so Google Play reviewers can verify Sign-In, Watch, Reels, Playlists, Comments, Reporting, and Account settings without OAuth domain issues.

---

## 3. Release Track Rollout Plan

19. **Release Build Prerequisites (Use Local JDK 21/Android SDK, `.github/workflows/android-release-apk.yml`, or `.github/workflows/android-release-aab.yml`):**
    - Install JDK 21 & Android SDK (Platform 36 + Build Tools 35.0.0).
    - Place real `android/app/google-services.json` for `com.viostreaming.app`.
    - Provide signing credentials via environment variables (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), Gradle properties (`VIO_KEYSTORE_*`), or local untracked `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`).
    - Set GitHub Encrypted Secrets for manual workflows:
      - `VITE_API_BASE_URL` (HTTPS Cloud Run backend URL)
      - `GOOGLE_SERVICES_JSON_BASE64`
      - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
      - Optional: `VITE_FIREBASE_APP_CHECK_SITE_KEY` (valid `6L...` reCAPTCHA v3 key), `VITE_CDN_BASE_URL`, `ADMOB_APP_ID`, `ADMOB_BANNER_AD_UNIT_ID`, `VITE_ADMOB_BANNER_AD_UNIT_ID`
    - Run locally:
      ```bash
      npm run build
      npx cap copy android
      cd android && ./gradlew assembleRelease   # Signed APK
      cd android && ./gradlew bundleRelease     # Signed Play Store AAB
      ```
    - Output artifacts:
      - Signed APK: `android/app/build/outputs/apk/release/app-release.apk`
      - Signed AAB: `android/app/build/outputs/bundle/release/app-release.aab`

20. **Internal Testing -> Closed Testing -> Production Checklist:**
    - **Internal Track:** Upload `app-release.aab`, install via Play Internal Testing link on physical Android 12/13/14/15 devices, test Google Sign-In, Email Sign-In/Sign-Up/Reset, Video & Reel upload/playback, Back button navigation, and deep links (`com.viostreaming.app://` / `viostreaming://`).
    - **Closed Testing:** (Required for new personal Play Developer accounts: 12+ opted-in testers for 14 continuous days) monitor Android Vitals crash-free rate (>99.5%) and ANR rate (<0.47%).
    - **Production Release:** Phased rollout (10% -> 25% -> 50% -> 100%) after Closed Testing sign-off and Cloud Run / Storage / Transcoder readiness verification.
