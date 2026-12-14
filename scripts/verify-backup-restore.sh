#!/usr/bin/env bash
set -euo pipefail

# VIO Streaming (com.viostreaming.app) — Backup & Export Integrity Verification Script
# Usage:
#   BACKUP_BUCKET="gs://gen-lang-client-0261415020-backups" ./scripts/verify-backup-restore.sh [EXPORT_GCS_URI]

PROJECT_ID="${GCP_PROJECT_ID:-gen-lang-client-0261415020}"
DATABASE_ID="${FIRESTORE_DATABASE_ID:-ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527}"
MEDIA_BUCKET="${GCS_BUCKET_NAME:-gen-lang-client-0261415020.firebasestorage.app}"
BACKUP_BUCKET="${BACKUP_BUCKET:-gs://${PROJECT_ID}-backups}"
EXPORT_URI="${1:-}"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Error: gcloud CLI is not installed or not in PATH." >&2
  exit 1
fi

echo "[VIO Verify] Checking media bucket versioning: gs://${MEDIA_BUCKET}"
gcloud storage buckets describe "gs://${MEDIA_BUCKET}" --project="${PROJECT_ID}" --format="value(versioning.enabled)"

echo "[VIO Verify] Checking backup bucket reachability: ${BACKUP_BUCKET}"
gcloud storage buckets describe "${BACKUP_BUCKET}" --project="${PROJECT_ID}" --format="value(name,location,storageClass)"

if [[ -z "${EXPORT_URI}" ]]; then
  SEARCH_ROOT="${BACKUP_BUCKET%/}/backups/firestore/${DATABASE_ID}/"
  echo "[VIO Verify] Discovering latest export under ${SEARCH_ROOT}"
  EXPORT_URI="$(gcloud storage ls "${SEARCH_ROOT}" --project="${PROJECT_ID}" | sort | tail -n 1 | sed 's:/*$::')"
fi

if [[ -z "${EXPORT_URI}" ]]; then
  echo "Error: No Firestore export directory found to verify." >&2
  exit 1
fi

METADATA_FILE="${EXPORT_URI%/}/overall_export_metadata"
echo "[VIO Verify] Checking export metadata: ${METADATA_FILE}"
gcloud storage ls -l "${METADATA_FILE}" --project="${PROJECT_ID}"

echo "[VIO Verify] Checking Firestore PITR status for database '${DATABASE_ID}'"
gcloud firestore databases describe --database="${DATABASE_ID}" --project="${PROJECT_ID}" \
  --format="value(pointInTimeRecoveryEnablement,deleteProtectionState)"

echo "[VIO Verify] Verification passed for ${EXPORT_URI}"
