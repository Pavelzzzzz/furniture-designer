#!/usr/bin/env bash
# furniture-deploy: check GHCR for a new furniture-designer image and roll it out on k3s.
# Runs from systemd timer (every 2 min). Idempotent, quiet when nothing changed.
set -euo pipefail

REPO="${REPO:-pavelzzzzz/furniture-designer}"
IMAGE="ghcr.io/$REPO"
TAG="${TAG:-latest}"
NS="furniture-designer"
DEPLOY="furniture-designer"
STATE_FILE="${STATE_FILE:-/var/lib/furniture-deploy/current-digest}"
PAT_FILE="${PAT_FILE:-/etc/furniture-deploy/pat}"   # optional: GHCR token if package is private
MANIFESTS="${MANIFESTS:-/opt/furniture-designer/k8s.yaml}"

log() { echo "$(date -Is) $*"; }

# --- auth: PAT file if present, else anonymous (public package) ---
AUTHH=""
if [[ -f "$PAT_FILE" ]]; then
    AUTHH="Authorization: Bearer $(<"$PAT_FILE")"
else
    TOKRESP=`curl -fsS -m 15 "https://ghcr.io/token?scope=repository:$REPO:pull" 2>/dev/null || true`
    TK=`echo "$TOKRESP" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p'`
    [[ -n "$TK" ]] && AUTHH="Authorization: Bearer ${TK}"
fi

# --- current digest of $TAG on GHCR ---
HDRS=()
[[ -n "$AUTHH" ]] && HDRS+=(-H "$AUTHH")
DIGEST=$(curl -fsSI -m 15 ${HDRS[@]+"${HDRS[@]}"} \
    -H "Accept: application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json" \
    "https://ghcr.io/v2/$REPO/manifests/$TAG" 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1)=="docker-content-digest:"{print $2}' || true)

if [[ -z "${DIGEST:-}" ]]; then
    log "no digest (image not published yet or auth failed) — skip"
    exit 0
fi

mkdir -p "$(dirname "$STATE_FILE")"
CURRENT=$(cat "$STATE_FILE" 2>/dev/null || true)
if [[ "$DIGEST" == "$CURRENT" ]]; then
    exit 0   # nothing new
fi

log "new image $TAG ($DIGEST) — deploying"

# ensure namespace/deployment exist (first run)
[[ -f "$MANIFESTS" ]] && kubectl apply -f "$MANIFESTS" >/dev/null

# pull into k3s containerd (k3s.io namespace) and force new rollout
k3s ctr -n k3s.io images pull "$IMAGE:$TAG"
kubectl -n "$NS" rollout restart deployment/"$DEPLOY"
kubectl -n "$NS" rollout status deployment/"$DEPLOY" --timeout=180s

echo "$DIGEST" > "$STATE_FILE"
log "deployed $IMAGE:$TAG ($DIGEST)"