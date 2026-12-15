# VIO Streaming — CDN & Origin Edge Cache Setup Guide

VIO Streaming includes a **dual-mode CDN delivery architecture** that works immediately out of the box and scales globally when you connect an external CDN (Cloudflare, Google Cloud CDN, Bunny CDN, or Fastly).

---

## 1. Built-In Origin Edge Cache (Active Automatically)

Even before attaching an external CDN domain, `server/cdnService.ts` provides a built-in Origin Edge LRU Cache & CDN-ready HTTP header engine:

- **Cache-Key-Stable Public Tokens**: Public and unlisted streams use 30-minute UTC-quantized HMAC playback tokens (`?pt=...`) so every viewer hits the same CDN cache key while unsigned scraping remains blocked.
- **Asset-Specific Cache Policies**:
  - **HLS Video Segments (`.ts`, `.m4s`, `.mp4`, `.vtt`)**: `public, max-age=31536000, s-maxage=31536000, immutable`
  - **HLS Playlists (`.m3u8`)**: `public, max-age=60, s-maxage=300, stale-while-revalidate=600`
  - **Thumbnails & Avatars (`/api/media/asset`)**: `public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`
  - **Private Media (`visibility === 'private'`)**: Strictly `private, no-store` (`CDN-Cache-Control: no-store`), always routed directly to the origin and never stored in shared edge caches.
- **ETag / `304 Not Modified` + Byte-Range (`206`)**: Hot segments, manifests, and thumbnails (`<= 4 MiB`) are served directly from RAM (`X-Vio-Cache: HIT`) with zero Cloud Storage round-trips.

---

## 2. Attaching Your Custom External CDN (Cloudflare / Cloud CDN / Bunny)

### Step A — Point a CDN Origin to Cloud Run
Create a custom subdomain (for example `cdn.viostreaming.app`) in Cloudflare / Google Cloud Load Balancer + Cloud CDN / Bunny CDN pointing to your deployed Cloud Run URL:
- Enable **Respect Origin `Cache-Control`** (or Honor Origin Cache Headers).
- Ensure **Query String Caching** includes the full query string (`?path=...` and `?pt=...`).
- Forward `Range` and `Origin` headers.

### Step B — Configure Environment Variables
1. **Backend (Cloud Run)**:
   ```bash
   CDN_BASE_URL="https://cdn.viostreaming.app"
   EDGE_CACHE_MAX_MB="64"
   PLAYBACK_TOKEN_SECRET="<your-persistent-secret>"
   ```
2. **Frontend / Android `.aab` Build**:
   ```bash
   VITE_API_BASE_URL="https://<your-cloud-run-url>"
   VITE_CDN_BASE_URL="https://cdn.viostreaming.app"
   npm run build
   rm -rf dist/downloads
   npx cap sync android
   ```

### Step C — Automatic Origin Failover
If the external CDN fails to serve an HLS manifest due to DNS propagation or a transient edge outage, `VideoPlayer`, `ReelsView`, and `MiniplayerDock` automatically fail over to `originHlsUrl` / `originFallbackUrl` on the Cloud Run origin.

---

## 3. Verifying CDN & Edge Cache Headers

Check cache headers directly with `curl -I`:
```bash
curl -I "https://cdn.viostreaming.app/api/media/asset?path=thumbnails/<uid>/<file>"
```
Look for:
- `Cache-Control: public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`
- `X-Vio-Cache: HIT` (or `MISS` on first request)
- `X-Vio-Edge-Mode: cdn-origin-shield` (or `origin-edge-cache`)
- `ETag: "vio-..."`
