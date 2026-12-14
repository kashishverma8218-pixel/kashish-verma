#!/usr/bin/env bash
set -euo pipefail

# VIO Streaming (com.viostreaming.app) — Controlled Firestore Restore Script
# Usage:
#   ./scripts/restore-firestore.sh <gs://bucket/backups/firestore/.../timestamp> [--collections col1,col2] --confirm

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <EXPORT_GCS_URI> [--collections col1,col2] --confirm" >&2
  exit 1
fi

EXPORT_URI="$1"
shift

PROJECT_ID="${GCP_PROJECT_ID:-gen-lang-client-0261415020}"
DATABASE_ID="${FIRESTORE_RESTORE_DATABASE_ID:-ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527}"
COLLECTIONS=""
CONFIRMED=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --collections)
      COLLECTIONS="${2:-}"
      shift 2
      ;;
    --confirm)
      CONFIRMED=true
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "${EXPORT_URI}" != gs://* ]]; then
  echo "Error: EXPORT_GCS_URI must start with gs://" >&2
  exit 1
fi

if [[ "${CONFIRMED}" != "true" ]]; then
  echo "Error: Restore aborted. Re-run with explicit --confirm after verifying target database (${DATABASE_ID})." >&2
  exit 1
fi

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Error: gcloud CLI is not installed or not in PATH." >&2
  exit 1
fi

echo "[VIO Restore] Checking metadata at ${EXPORT_URI%/}/overall_export_metadata..."
gcloud storage ls "${EXPORT_URI%/}/overall_export_metadata" --project="${PROJECT_ID}" >/dev/null

IMPORT_ARGS=(
  "${EXPORT_URI%/}"
  "--project=${PROJECT_ID}"
  "--database=${DATABASE_ID}"
)

if [[ -n "${COLLECTIONS}" ]]; then
  IMPORT_ARGS+=("--collection-ids=${COLLECTIONS}")
  echo "[VIO Restore] Restoring filtered collections (${COLLECTIONS}) into '${DATABASE_ID}'"
else
  echo "[VIO Restore] Restoring full export into '${DATABASE_ID}'"
fi

gcloud firestore import "${IMPORT_ARGS[@]}"
echo "[VIO Restore] Firestore import completed for database '${DATABASE_ID}'."
