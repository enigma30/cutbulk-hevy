#!/usr/bin/env bash
set -euo pipefail

# Isolated Cloud Run Always-Free Deployment for CutBulk AI (cutbulk-hevy)
# Zero touch to calorie-tracker service or ct_* Firestore collections.

SECRETS_FILE="${CUTBULK_SECRETS_ENV_PATH:-$(cd "$(dirname "$0")/../.." && pwd)/secrets/cutbulk-hevy/cutbulk-hevy.env}"
if [[ -f "${SECRETS_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${SECRETS_FILE}"
  set +a
fi

PROJECT_ID="${1:-${GCP_PROJECT_ID:-gen-lang-client-0724125144}}"
REGION="${2:-us-central1}"
SERVICE_NAME="${3:-cutbulk-hevy}"
REPO_NAME="cutbulk-hevy"

ENV_YAML="$(mktemp /tmp/cb-env-XXXXXX.yaml)"
POLICY_FILE="$(mktemp /tmp/cb-policy-XXXXXX.json)"
cleanup() {
  rm -f "${ENV_YAML}" "${POLICY_FILE}"
}
trap cleanup EXIT

echo "==> Target GCP Project: ${PROJECT_ID} | Region: ${REGION} | Service: ${SERVICE_NAME}"

if ! gcloud artifacts repositories describe "${REPO_NAME}" --project="${PROJECT_ID}" --location="${REGION}" --quiet >/dev/null 2>&1; then
  echo "==> Creating isolated Artifact Registry repository '${REPO_NAME}'..."
  gcloud artifacts repositories create "${REPO_NAME}" \
    --project="${PROJECT_ID}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="CutBulk AI Cloud Run images (pruned to 2 latest for Always-Free tier)" \
    --quiet
fi

cat > "${POLICY_FILE}" <<'EOF'
[
  {
    "name": "keep-latest-2",
    "action": { "type": "Keep" },
    "mostRecentVersions": { "keepCount": 2 }
  },
  {
    "name": "delete-older",
    "action": { "type": "Delete" },
    "condition": { "olderThan": "86400s" }
  }
]
EOF

gcloud artifacts repositories set-cleanup-policies "${REPO_NAME}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --policy="${POLICY_FILE}" \
  --no-dry-run \
  --quiet >/dev/null 2>&1 || true

IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:latest"

echo "==> Building standalone container image via Cloud Build..."
gcloud builds submit . \
  --project="${PROJECT_ID}" \
  --tag="${IMAGE_URI}" \
  --quiet

python3 - "${ENV_YAML}" <<'PY'
import os, sys, json

keys = [
    "HEVY_CLIENT_ID",
    "HEVY_CLIENT_SECRET",
    "HEVY_REDIRECT_URI",
    "AUTH_SESSION_SECRET",
    "GEMINI_API_KEY",
    "GEMINI_VISION_MODEL",
    "GEMINI_PER_USER_DAILY_LIMIT",
    "GEMINI_PER_USER_RPM_LIMIT",
    "GEMINI_GLOBAL_DAILY_LIMIT",
    "USDA_FDC_API_KEY",
    "CB_COLLECTION_PREFIX",
    "GCP_PROJECT_ID",
]

lines = []
for k in keys:
    v = os.environ.get(k, "").strip()
    if v:
        lines.append(f"{k}: {json.dumps(v)}")

with open(sys.argv[1], "w") as f:
    f.write("\n".join(lines) + "\n")
PY

echo "==> Deploying '${SERVICE_NAME}' to Cloud Run Always-Free (5-Layer Cost Shield active)..."
gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --image="${IMAGE_URI}" \
  --region="${REGION}" \
  --allow-unauthenticated \
  --port=8080 \
  --min-instances=0 \
  --max-instances=2 \
  --cpu=1 \
  --memory=512Mi \
  --cpu-throttling \
  --concurrency=80 \
  --timeout=25 \
  --env-vars-file="${ENV_YAML}" \
  --quiet

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)' --quiet)"
echo "==> Live Cloud Run URL: ${SERVICE_URL}"
echo "==> Verifying /api/health, /, /privacy, and /terms..."
for ROUTE in "/api/health" "/" "/privacy" "/terms"; do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' "${SERVICE_URL}${ROUTE}")"
  echo "  GET ${ROUTE} -> HTTP ${CODE}"
  if [[ "${CODE}" != "200" ]]; then
    echo "ERROR: ${SERVICE_URL}${ROUTE} returned ${CODE}" >&2
    exit 1
  fi
done
echo "==> Deployment verified! Add '${SERVICE_URL}/api/hevy/oauth/callback' & '${SERVICE_URL}/api/hevy/webhook' on developers.hevy.com/apps"
