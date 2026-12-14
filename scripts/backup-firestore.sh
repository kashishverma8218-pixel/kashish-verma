#!/usr/bin/env bash
set -euo pipefail

# VIO Streaming (com.viostreaming.app) — Automated Firestore Export Script
# Usage:
#   BACKUP_BUCKET="gs://gen-lang-client-0261415020-backups" ./scripts/backup-firestore.sh

PROJECT_ID="${GCP_PROJECT_ID:-gen-lang-client-0261415020}"
DATABASE_ID="${FIRESTORE_DATABASE_ID:-ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527}"
BACKUP_BUCKET="${BACKUP_BUCKET:-gs://${PROJECT_ID}-backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
EXPORT_PREFIX="${BACKUP_BUCKET%/}/backups/firestore/${DATABASE_ID}/${TIMESTAMP}"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Error: gcloud CLI is not installed or not in PATH." >&2
  exit 1
fi

echo "[VIO Backup] Exporting Firestore database '${DATABASE_ID}' in project '${PROJECT_ID}'"
echo "[VIO Backup] Destination: ${EXPORT_PREFIX}"

gcloud firestore export "${EXPORT_PREFIX}" \
  --project="${PROJECT_ID}" \
  --database="${DATABASE_ID}" \
  --format="json"

echo "[VIO Backup] Verifying export metadata file..."
if ! gcloud storage ls "${EXPORT_PREFIX}/overall_export_metadata" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "Error: overall_export_metadata not found at ${EXPORT_PREFIX}" >&2
  exit 1
fi

echo "[VIO Backup] Export completed and verified: ${EXPORT_PREFIX}"
