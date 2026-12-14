# VIO Streaming — Backup & Disaster Recovery Runbook

**Application:** VIO Streaming (`com.viostreaming.app`)  
**GCP / Firebase Project:** `gen-lang-client-0261415020`  
**Named Firestore Database:** `ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527`  
**Primary Region:** `asia-northeast1`  
**Media Storage Bucket:** `gen-lang-client-0261415020.firebasestorage.app`

---

## 1. Recovery Objectives

| Tier | Target | Mechanism |
| --- | --- | --- |
| **Database Point-in-Time Recovery (PITR)** | **RPO <= 1 minute**, **RTO <= 1 hour** | Firestore Native PITR (7-day rolling window, enabled in Phase 2) |
| **Scheduled Logical Exports** | **RPO <= 24h / 7d**, **RTO <= 2 hours** | `scripts/backup-firestore.sh` + `.github/workflows/firestore-backup.yml` -> dedicated backup GCS bucket |
| **Media & HLS Object Protection** | **RPO = 0 (per-object)**, **RTO <= 30 min** | GCS Object Versioning + `gcs-lifecycle.json` (30-day noncurrent retention, 3 newer versions) |

---

## 2. Phase 2 Infrastructure Enablement Checklist (Owner / Billing Required)

Execute once during Phase 2 cloud provisioning:

1. **Create Dedicated Backup Bucket** (separate from active media bucket):
   ```bash
   gcloud storage buckets create gs://gen-lang-client-0261415020-backups \
     --project=gen-lang-client-0261415020 \
     --location=asia-northeast1 \
     --uniform-bucket-level-access
   ```
2. **Enable Versioning & Apply Lifecycle Policy (`gcs-lifecycle.json`)** on both media & backup buckets:
   ```bash
   gcloud storage buckets update gs://gen-lang-client-0261415020.firebasestorage.app \
     --versioning --lifecycle-file=gcs-lifecycle.json
   gcloud storage buckets update gs://gen-lang-client-0261415020-backups \
     --versioning --lifecycle-file=gcs-lifecycle.json
   ```
3. **Enable Firestore PITR & Delete Protection**:
   ```bash
   gcloud firestore databases update \
     --project=gen-lang-client-0261415020 \
     --database=ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527 \
     --enable-pitr \
     --delete-protection
   ```
4. **Configure GitHub Actions OIDC/WIF Backup Secrets**:
   - Variables: `GCP_BACKUP_ENABLED=true`, `GCP_BACKUP_BUCKET=gs://gen-lang-client-0261415020-backups`
   - Secrets: `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_BACKUP_SERVICE_ACCOUNT` (roles: `roles/datastore.importExportAdmin`, `roles/storage.objectAdmin` on backup bucket)

---

## 3. Operational Backup & Verification Commands

### Manual Firestore Export
```bash
BACKUP_BUCKET="gs://gen-lang-client-0261415020-backups" ./scripts/backup-firestore.sh
```

### Verify Backup Health, Versioning, and Latest Export Metadata
```bash
BACKUP_BUCKET="gs://gen-lang-client-0261415020-backups" ./scripts/verify-backup-restore.sh
```

---

## 4. Disaster Recovery & Restore Procedures

### Scenario A — Accidental Collection / Document Deletion (Firestore Restore)
1. Identify the last known good export URI (e.g., `gs://gen-lang-client-0261415020-backups/backups/firestore/ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527/20261213T030000Z`).
2. **Test first on a scratch/staging Firestore database** by setting `FIRESTORE_RESTORE_DATABASE_ID`:
   ```bash
   FIRESTORE_RESTORE_DATABASE_ID="restore-drill-db" \
     ./scripts/restore-firestore.sh "gs://gen-lang-client-0261415020-backups/.../<TIMESTAMP>" --confirm
   ```
3. Once verified, restore specific collections (preferred) or full database:
   ```bash
   ./scripts/restore-firestore.sh "gs://gen-lang-client-0261415020-backups/.../<TIMESTAMP>" \
     --collections videos,reels,channels --confirm
   ```

### Scenario B — Accidental Media Object Deletion (GCS Version Recovery)
List noncurrent object versions and restore the previous generation:
```bash
gcloud storage ls -a "gs://gen-lang-client-0261415020.firebasestorage.app/videos/<UID>/<OBJECT>"
gcloud storage cp "gs://gen-lang-client-0261415020.firebasestorage.app/videos/<UID>/<OBJECT>#<GENERATION>" \
  "gs://gen-lang-client-0261415020.firebasestorage.app/videos/<UID>/<OBJECT>"
```

---

## 5. Mandatory Phase 2 Restore Drill Sign-Off
Before Play Store launch, run one end-to-end drill against a non-production database (`restore-drill-db`), verify document counts (`videos`, `channels`, `revenueLedger`, `playlists`), and delete the temporary drill database afterward.
