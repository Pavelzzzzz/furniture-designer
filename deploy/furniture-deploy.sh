#!/usr/bin/env bash
# furniture-deploy: check GHCR for a new furniture-designer image and roll it out on k3s.
# Runs from systemd timer (every 2 min). Idempotent, quiet when nothing changed.
#
# Failure policy: any error while a NEW image is being deployed is logged and exits 1
# (systemd shows the failure; we do NOT write the state file, so the timer retries).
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
die() { log "ERROR: $*"; exit 1; }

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
HTTP_CODE=$(curl -sS -o /dev/null -w '%{http_code}' -m 15 ${HDRS[@]+"${HDRS[@]}"} \
    -H "Accept: application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json" \
    "https://ghcr.io/v2/$REPO/manifests/$TAG" || echo 000)
DIGEST=$(curl -fsSI -m 15 ${HDRS[@]+"${HDRS[@]}"} \
    -H "Accept: application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json" \
    "https://ghcr.io/v2/$REPO/manifests/$TAG" 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1)=="docker-content-digest:"{print $2}' || true)

if [[ "$HTTP_CODE" == "404" ]]; then
    log "no manifest for $REPO:$TAG yet (404) — nothing to deploy, skip"
    exit 0
fi
if [[ "$HTTP_CODE" != "200" ]]; then
    die "GHCR manifest HTTP $HTTP_CODE for $IMAGE:$TAG — aborting (state not updated, timer will retry)"
fi
if [[ -z "${DIGEST:-}" ]]; then
    die "GHCR returned 200 but no Docker-Content-Digest header — aborting"
fi

mkdir -p "$(dirname "$STATE_FILE")"
CURRENT=$(cat "$STATE_FILE" 2>/dev/null || true)
if [[ "$DIGEST" == "$CURRENT" ]]; then
    exit 0   # nothing new
fi

log "new image $TAG ($DIGEST) — deploying"

# ensure namespace/deployment exist (first run)
[[ -f "$MANIFESTS" ]] && kubectl apply -f "$MANIFESTS" >/dev/null

# NOTE: no `k3s ctr images pull` here — it only pulls on the node where the script
# runs, while the pod may be scheduled elsewhere. With imagePullPolicy: Always in
# k8s.yaml the kubelet pulls the image itself, wherever it schedules the pod.
kubectl -n "$NS" rollout restart deployment/"$DEPLOY"
kubectl -n "$NS" rollout status deployment/"$DEPLOY" --timeout=180s || die "rollout did not complete in 180s"

# --- smoke tests: verify the pod actually serves the new image ---
POD=$(kubectl -n "$NS" get pod -l app="$DEPLOY" -o jsonpath='{.items[?(@.status.phase=="Running")].metadata.name}' | awk '{print $1}')
[[ -n "$POD" ]] || die "no running pod after rollout"

# 1) running pod must be on the digest we just saw in the registry
POD_IMAGE_ID=$(kubectl -n "$NS" get pod "$POD" -o jsonpath='{.status.containerStatuses[0].imageID}')
case "$POD_IMAGE_ID" in
    *"$DIGEST"*) ;;
    *) die "pod $POD runs imageID=$POD_IMAGE_ID, expected digest $DIGEST — rolling back" ;;
esac

# 2) the served HTML must reference an entry bundle that actually exists in the container
#    (no intermediate shell inside the container — avoids quoting issues; grep -oE prints
#    one match per line, head takes the first)
ENTRY_JS=$(kubectl -n "$NS" exec "$POD" -- grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' /usr/share/nginx/html/index.html 2>/dev/null | head -1 | tr -d '[:space:]' || true)
if [[ -z "$ENTRY_JS" ]]; then
    die "entry bundle not found in served index.html — rolling back"
fi
kubectl -n "$NS" exec "$POD" -- test -f "/usr/share/nginx/html$ENTRY_JS" \
    || die "entry bundle $ENTRY_JS missing from container — rolling back"
log "smoke OK: pod $POD serves $ENTRY_JS on digest $DIGEST"

# --- record state ONLY after a successful smoke test ---
echo "$DIGEST" > "$STATE_FILE"
log "deployed $IMAGE:$TAG ($DIGEST)"