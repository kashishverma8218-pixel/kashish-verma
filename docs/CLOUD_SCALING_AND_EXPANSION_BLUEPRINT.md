# VIO Streaming — Cloud Scaling, Cost Estimation & Business Expansion Blueprint

**Important Disclosure on Costs:**
- **Verified Live Facts:** Project `gen-lang-client-0261415020`, Firestore database `ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527` (`adminDb` accessible), Cloud Run service region `asia-northeast1`. Storage bucket `gen-lang-client-0261415020.firebasestorage.app` currently returns `404` (not yet provisioned) and `transcoder.googleapis.com` is currently disabled (`PERMISSION_DENIED`).
- **Estimated Costs:** Monthly figures below are planning estimates based on typical Google Cloud / Firebase public pricing (`1 USD ≈ ₹85 INR`) assuming moderate HD video + Reels streaming ratios. Exact invoices depend on video bitrate, average watch duration, cache hit ratio, and region.

---

## 1. Tiered Cloud Scaling & Monthly Cost Estimates (USD & INR)

| Scale Tier | Active Users / Storage Profile | Key Infrastructure Components | Estimated Monthly Cost (USD) | Estimated Monthly Cost (INR @ ₹85/$) |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: Initial Launch / Dev** | 0–50 DAU, <10 GB media, <20 GB egress | Firebase Auth + Firestore Free/Spark-tier quotas, Cloud Run scale-to-zero (`min-instances=0`), GCS Standard bucket, direct MP4/range streaming (Transcoder off or pay-per-minute minimal) | **$2 – $15 / mo** | **₹170 – ₹1,275 / mo** |
| **Tier 2: 100 Active Users** | ~100 DAU, ~50 GB stored, ~150 GB egress, ~5 hrs HD transcode/mo | Cloud Run 1 instance burst, GCS `asia-northeast1`, Cloud Transcoder (~300 SD/HD mins), Firestore reads/writes | **$20 – $45 / mo** | **₹1,700 – ₹3,825 / mo** |
| **Tier 3: 1,000 Active Users** | ~1,000 DAU, ~250 GB stored, ~1.5 TB egress, ~40 hrs transcode/mo | Cloud Run auto-scaling (`min=1`), GCS + Cloud CDN edge caching (reduces origin egress), Cloud Transcoder HLS 360p–1080p, App Check + Armor basics | **$120 – $260 / mo** | **₹10,200 – ₹22,100 / mo** |
| **Tier 4: 10,000 Active Users** | ~10,000 DAU, ~2 TB stored, ~15 TB CDN egress, ~250 hrs transcode/mo | Multi-instance Cloud Run, Cloud CDN mandatory (high cache-hit ratio), GCS Nearline archive for older clips, Transcoder batch queue, Firestore composite indexes, Cloud Monitoring alerts | **$850 – $1,850 / mo** | **₹72,250 – ₹1,57,250 / mo** |
| **Tier 5: 100,000 Active Users** | ~100,000 DAU, ~20 TB stored, ~150 TB CDN egress, ~2,000 hrs transcode/mo | Dedicated Media CDN / Multi-CDN, Cloud Run + Cloud Tasks async ingestion workers, Firestore + Redis/Memorystore hot-feed cache, Cloud Armor WAF + DDoS, BigQuery analytics export | **$6,500 – $14,500 / mo** | **₹5,52,500 – ₹12,32,500 / mo** |
| **Tier 6: Large Commercial Scale (1M+ Users)** | 1M+ MAU, >150 TB stored, >1 PB monthly egress | Google Cloud Media CDN, multi-region origin replication, custom GKE/FFmpeg GPU transcoding pool (cuts per-minute transcode cost vs managed API at scale), distributed search (Typesense/Elasticsearch), automated AI moderation pipeline | **$35,000 – $85,000+ / mo** | **₹29,75,000 – ₹72,25,000+ / mo** |

### Cost-Control Guardrails
1. **Enable Cloud CDN early (before 1,000 DAU):** Serving HLS `.m3u8` / `.ts` / `.m4s` segments directly through Cloud Run multiplies compute + network egress cost; Cloud CDN cache offload cuts bandwidth cost by 60–80%.
2. **Transcode only verified uploads & cap Reel resolution:** Skip re-encoding already web-optimized 720p/1080p H.264 Shorts/Reels under threshold size, or generate 360p/720p/1080p HLS ladders selectively.
3. **Storage Lifecycle Rules:** Move unviewed source master files older than 30 days to Nearline/Coldline once HLS segments exist, and delete orphaned uploads older than 24 hours.
4. **Budget Alerts:** Configure Google Cloud Billing Budgets at 50%, 80%, and 100% of monthly cap before marketing campaigns.

---

## 2. Commercial Monetization & Future Expansion Architecture

### A. Monetization System (Existing Foundation + Next Milestones)
- **Currently Implemented & Verified (Code + Unit Tests):**
  - Canonical **70% Platform / 30% Creator** cent-precise revenue split (`server/monetizationHelpers.ts` & `src/utils/revenueSharing.ts`).
  - **$100 USD Minimum Withdrawal Threshold**, one pending withdrawal guard, creator Payout Profile (UPI / PayPal / Bank) saved cleanly via `/api/monetization/payout-profile`, and Owner Admin approval workflow (`pending_admin_review` -> `approved` -> `paid_manual` / `rejected`).
- **Next Commercial Expansion Phases:**
  1. **Automated Ad Revenue Attribution:** Connect Google AdMob / AdSense / VAST ad impression webhooks via signed server callbacks to auto-credit `revenueLedger` per creator (`creatorShareUsd = 30%`).
  2. **Creator Subscriptions / Channel Memberships & Super Chat / Tips:** Integrate Google Play Billing (`com.android.billingclient`) on Android and Stripe/Razorpay Checkout on Web with server-verified purchase receipts.
  3. **Automated Payout Disbursement & Tax KYC:** Connect RazorpayX / Wise / Stripe Connect Payouts with PAN/GST/W-9 compliance checks before releasing withdrawals.

### B. Streaming, Discovery & Platform Expansion Roadmap
1. **CDN & Edge Media Delivery:** Route `/api/stream/hls/*` public streams behind Google Cloud CDN / Media CDN with short-lived signed cookies or signed URLs (`Edge Cache` key ignoring auth cookies for public VOD).
2. **Algorithmic Feed & Full-Text Search:** Export `videos`, `reels`, and `channels` metadata to Typesense/Algolia or Vertex AI Search for typo-tolerant search, trending velocity scoring, and personalized Home/Reels feeds.
3. **Live Streaming Module:** Add RTMPS/WHIP ingest (Mux, LiveKit, or Google Cloud Live Stream API) with real-time Firestore chat & live viewer count.
4. **Automated AI Moderation & Subtitles:** Run uploaded video frames/audio through Cloud Video Intelligence / Speech-to-Text on upload completion to auto-flag policy violations and generate `.vtt` multi-language captions.
5. **Firebase Cloud Messaging (FCM) Push Notifications:** Once `android/app/google-services.json` is added, wire Capacitor `@capacitor/push-notifications` to send real-time push alerts for creator uploads, replies, and follower milestones.
