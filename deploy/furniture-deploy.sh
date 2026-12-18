#!/usr/bin/env bash
# furniture-deploy: render deploy/deployment.yaml from .env, apply it on k3s and
# roll out new GHCR images. Runs from systemd timer (every 2 min). Idempotent,
# quiet when nothing changed.
#
# Failure policy: any error while a NEW image is being deployed is logged and
# exits 1 (systemd shows the failure; state file is not updated, so the timer
# retries).
set -euo pipefail

ENV_FILE="${ENV_FILE:-/opt/furniture-designer/.env}"
MANIFEST="${MANIFEST:-/opt/furniture-designer/deployment.yaml}"
STATE_DIR="${STATE_DIR:-/var/lib/furniture-deploy}"
STATE_FILE="${STATE_FILE:-$STATE_DIR/current-digest}"
BACKEND_STATE_FILE="${BACKEND_STATE_FILE:-$STATE_DIR/current-backend-digest}"
PAT_FILE="${PAT_FILE:-/etc/furniture-deploy/pat}"   # optional: GHCR token if package is private

WEB_DEPLOY="furniture-designer"
BACKEND_DEPLOY="furniture-backend"
ACCEPT="application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json"

log() { echo "$(date -Is) $*"; }
die() { log "ERROR: $*"; exit 1; }

[[ -f "$ENV_FILE" ]] || die "env file not found: $ENV_FILE"
[[ -f "$MANIFEST" ]] || die "manifest not found: $MANIFEST"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

for var in NAMESPACE REPO TAG KUBE_DNS_IP WEB_NODE_PORT POSTGRES_IMAGE \
    POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD DB_STORAGE \
    JWT_SECRET BIND_ADDR RUST_LOG; do
    [[ -n "${!var:-}" ]] || die "$var is not set in $ENV_FILE"
done
[[ "${#JWT_SECRET}" -ge 32 ]] || die "JWT_SECRET must be at least 32 characters"
NS="$NAMESPACE"
HTTPS_ENABLED="${HTTPS_ENABLED:-false}"

CONFIG_HASH="$(printf '%s\n%s\n%s\n%s\n' \
    "$POSTGRES_USER" "$POSTGRES_PASSWORD" "$POSTGRES_DB" "$JWT_SECRET" \
    | sha256sum | awk '{print $1}')"
export CONFIG_HASH

render_manifest() {
    local src="$1" out="$2" skip_https=1
    [[ "${HTTPS_ENABLED:-false}" == "true" ]] && skip_https=0
    awk -v skip_https="$skip_https" '
        /^# @if-https$/ { if (skip_https) in_https = 1; next }
        /^# @endif$/ { in_https = 0; next }
        {
            if (in_https) next
            line = $0
            while (match(line, /\$\{[A-Z0-9_]+\}/)) {
                name = substr(line, RSTART + 2, RLENGTH - 3)
                val = ENVIRON[name]
                line = substr(line, 1, RSTART - 1) val substr(line, RSTART + RLENGTH)
            }
            print line
        }
    ' "$src" > "$out"
}

# Auth header value for one GHCR repository: PAT file if present, else anonymous pull token.
auth_header() {
    local repo="$1"
    if [[ -f "$PAT_FILE" ]]; then
        printf 'Bearer %s' "$(<"$PAT_FILE")"
        return 0
    fi
    local resp tk
    resp=$(curl -fsS -m 15 "https://ghcr.io/token?scope=repository:$repo:pull" 2>/dev/null || true)
    tk=$(printf '%s' "$resp" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
    [[ -n "$tk" ]] && printf 'Bearer %s' "$tk"
    return 0
}

# Sets HTTP_CODE and DIGEST for ghcr.io/$1:$TAG.
fetch_digest() {
    local repo="$1"
    local auth hdrs=()
    auth=$(auth_header "$repo")
    [[ -n "$auth" ]] && hdrs+=(-H "Authorization: $auth")
    HTTP_CODE=$(curl -sS -o /dev/null -w '%{http_code}' -m 15 "${hdrs[@]+"${hdrs[@]}"}" \
        -H "Accept: $ACCEPT" \
        "https://ghcr.io/v2/$repo/manifests/$TAG" || echo 000)
    DIGEST=$(curl -fsSI -m 15 "${hdrs[@]+"${hdrs[@]}"}" \
        -H "Accept: $ACCEPT" \
        "https://ghcr.io/v2/$repo/manifests/$TAG" 2>/dev/null \
        | tr -d '\r' | awk 'tolower($1)=="docker-content-digest:"{print $2}' || true)
}

deploy_web() {
    fetch_digest "$REPO"
    if [[ "$HTTP_CODE" == "404" ]]; then
        log "no manifest for $REPO:$TAG yet (404) — nothing to deploy, skip"
        return 0
    fi
    if [[ "$HTTP_CODE" != "200" ]]; then
        die "GHCR manifest HTTP $HTTP_CODE for ghcr.io/$REPO:$TAG — aborting (state not updated, timer will retry)"
    fi
    if [[ -z "${DIGEST:-}" ]]; then
        die "GHCR returned 200 but no Docker-Content-Digest header — aborting"
    fi

    mkdir -p "$(dirname "$STATE_FILE")"
    local current
    current=$(cat "$STATE_FILE" 2>/dev/null || true)
    if [[ "$DIGEST" == "$current" ]]; then
        # manifest/env changes may have triggered a rollout
        kubectl -n "$NS" rollout status deployment/"$WEB_DEPLOY" --timeout=180s \
            || die "web rollout did not complete in 180s"
        return 0
    fi

    log "new web image $TAG ($DIGEST) — deploying"
    kubectl -n "$NS" rollout restart deployment/"$WEB_DEPLOY"
    kubectl -n "$NS" rollout status deployment/"$WEB_DEPLOY" --timeout=180s \
        || die "web rollout did not complete in 180s"

    # --- smoke tests: verify the pod actually serves the new image ---
    local pod pod_image_id entry_js
    pod=$(kubectl -n "$NS" get pod -l app="$WEB_DEPLOY" -o jsonpath='{.items[?(@.status.phase=="Running")].metadata.name}' | awk '{print $1}')
    [[ -n "$pod" ]] || die "no running web pod after rollout"

    # 1) running pod must be on the digest we just saw in the registry
    pod_image_id=$(kubectl -n "$NS" get pod "$pod" -o jsonpath='{.status.containerStatuses[0].imageID}')
    case "$pod_image_id" in
        *"$DIGEST"*) ;;
        *) die "web pod $pod runs imageID=$pod_image_id, expected digest $DIGEST — rolling back" ;;
    esac

    # 2) the served HTML must reference an entry bundle that exists in the container
    entry_js=$(kubectl -n "$NS" exec "$pod" -- grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' /usr/share/nginx/html/index.html 2>/dev/null | head -1 | tr -d '[:space:]' || true)
    if [[ -z "$entry_js" ]]; then
        die "entry bundle not found in served index.html — rolling back"
    fi
    kubectl -n "$NS" exec "$pod" -- test -f "/usr/share/nginx/html$entry_js" \
        || die "entry bundle $entry_js missing from container — rolling back"
    log "smoke OK: web pod $pod serves $entry_js on digest $DIGEST"

    # --- record state ONLY after a successful smoke test ---
    echo "$DIGEST" > "$STATE_FILE"
    log "deployed ghcr.io/$REPO:$TAG ($DIGEST)"
}

deploy_backend() {
    fetch_digest "$REPO-backend"
    if [[ "$HTTP_CODE" == "404" ]]; then
        log "no manifest for $REPO-backend:$TAG yet (404) — skip backend"
        return 0
    fi
    if [[ "$HTTP_CODE" != "200" ]]; then
        die "GHCR manifest HTTP $HTTP_CODE for ghcr.io/$REPO-backend:$TAG — aborting (state not updated, timer will retry)"
    fi
    if [[ -z "${DIGEST:-}" ]]; then
        die "GHCR returned 200 but no Docker-Content-Digest header for backend — aborting"
    fi

    mkdir -p "$(dirname "$BACKEND_STATE_FILE")"
    local current
    current=$(cat "$BACKEND_STATE_FILE" 2>/dev/null || true)
    if [[ "$DIGEST" == "$current" ]]; then
        kubectl -n "$NS" rollout status deployment/"$BACKEND_DEPLOY" --timeout=180s \
            || die "backend rollout did not complete in 180s"
        return 0
    fi

    log "new backend image $TAG ($DIGEST) — deploying"
    kubectl -n "$NS" rollout restart deployment/"$BACKEND_DEPLOY"
    kubectl -n "$NS" rollout status deployment/"$BACKEND_DEPLOY" --timeout=180s \
        || die "backend rollout did not complete in 180s"

    local pod pod_image_id
    pod=$(kubectl -n "$NS" get pod -l app="$BACKEND_DEPLOY" -o jsonpath='{.items[?(@.status.phase=="Running")].metadata.name}' | awk '{print $1}')
    [[ -n "$pod" ]] || die "no running backend pod after rollout"
    pod_image_id=$(kubectl -n "$NS" get pod "$pod" -o jsonpath='{.status.containerStatuses[0].imageID}')
    case "$pod_image_id" in
        *"$DIGEST"*) ;;
        *) die "backend pod $pod runs imageID=$pod_image_id, expected digest $DIGEST" ;;
    esac

    echo "$DIGEST" > "$BACKEND_STATE_FILE"
    log "deployed ghcr.io/$REPO-backend:$TAG ($DIGEST)"
}

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

# Manifest is rendered from .env and applied on every run, so env/manifest edits
# reach the cluster even when image digests are unchanged.
render_manifest "$MANIFEST" "$tmp"
kubectl apply -f "$tmp" >/dev/null

deploy_web
deploy_backend
