#!/usr/bin/env bash
# Render deploy/deployment.yaml from deploy/.env and apply it to k3s.
# Use this after editing .env (secrets, parameters, HTTPS_DOMAIN) or for the
# first deploy. Routine image updates are handled by furniture-deploy.sh.
#
# Usage:
#   cp deploy/.env.example deploy/.env   # once, edit secrets/parameters
#   ./deploy/deploy.sh                   # or ENV_FILE=/path/.env ./deploy/deploy.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/.env}"
MANIFEST="${MANIFEST:-$SCRIPT_DIR/deployment.yaml}"

die() { echo "ERROR: $*" >&2; exit 1; }
log() { echo "$(date -Is) $*"; }

command -v kubectl >/dev/null 2>&1 || die "kubectl not found"
[[ -f "$ENV_FILE" ]] || die "env file not found: $ENV_FILE (copy $SCRIPT_DIR/.env.example)"
[[ -f "$MANIFEST" ]] || die "manifest not found: $MANIFEST"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

for var in NAMESPACE REPO TAG WEB_NODE_PORT KUBE_DNS_IP POSTGRES_IMAGE \
    POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD DB_STORAGE \
    JWT_SECRET BIND_ADDR RUST_LOG; do
    [[ -n "${!var:-}" ]] || die "$var is not set in $ENV_FILE"
done
[[ "$POSTGRES_PASSWORD" != change-me* ]] || die "POSTGRES_PASSWORD still has the placeholder value in $ENV_FILE"
[[ "${#JWT_SECRET}" -ge 32 ]] || die "JWT_SECRET must be at least 32 characters"
[[ "$WEB_NODE_PORT" =~ ^[0-9]+$ ]] || die "WEB_NODE_PORT must be a number"

HTTPS_ENABLED="${HTTPS_ENABLED:-false}"
if [[ "$HTTPS_ENABLED" == "true" ]]; then
    [[ -n "${DOMAIN:-}" && "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "DOMAIN is required/valid when HTTPS_ENABLED=true"
    [[ "${ACME_EMAIL:-}" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ ]] || die "ACME_EMAIL is required/valid when HTTPS_ENABLED=true"
    [[ -n "${ACME_SERVER:-}" ]] || die "ACME_SERVER is required when HTTPS_ENABLED=true"
    CERT_MANAGER_VERSION="${CERT_MANAGER_VERSION:-v1.22.0}"
fi

# Roll backend pods when DB credentials or JWT_SECRET change in .env.
CONFIG_HASH="$(printf '%s\n%s\n%s\n%s\n' \
    "$POSTGRES_USER" "$POSTGRES_PASSWORD" "$POSTGRES_DB" "$JWT_SECRET" \
    | sha256sum | awk '{print $1}')"
export CONFIG_HASH

# The optional HTTPS block in deployment.yaml is wrapped in # @if-https markers.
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

ensure_cert_manager() {
    if kubectl get crd certificates.cert-manager.io >/dev/null 2>&1; then
        return 0
    fi
    log "cert-manager not found — installing $CERT_MANAGER_VERSION"
    kubectl apply -f "https://github.com/cert-manager/cert-manager/releases/download/$CERT_MANAGER_VERSION/cert-manager.yaml"
    kubectl -n cert-manager rollout status deployment/cert-manager --timeout=180s
    kubectl -n cert-manager rollout status deployment/cert-manager-webhook --timeout=180s
    for _ in 1 2 3 4 5 6 7 8 9 10; do
        if kubectl -n cert-manager get endpoints cert-manager-webhook \
            -o jsonpath='{.subsets[0].addresses[0].ip}' 2>/dev/null | grep -q .; then
            break
        fi
        sleep 2
    done
}

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

if [[ "$HTTPS_ENABLED" == "true" ]]; then
    ensure_cert_manager
fi

render_manifest "$MANIFEST" "$tmp"
log "applying deployment to namespace $NAMESPACE"
kubectl apply -f "$tmp" >/dev/null

kubectl -n "$NAMESPACE" rollout status statefulset/furniture-db --timeout=180s
kubectl -n "$NAMESPACE" rollout status deployment/furniture-backend --timeout=180s
kubectl -n "$NAMESPACE" rollout status deployment/furniture-designer --timeout=180s

if [[ "$HTTPS_ENABLED" == "true" ]]; then
    log "waiting for certificate furniture-designer-tls (HTTP-01)..."
    kubectl -n "$NAMESPACE" wait --for=condition=Ready certificate/furniture-designer-tls --timeout=300s
    log "OK: https://$DOMAIN"
else
    log "OK: http://<node>:$WEB_NODE_PORT"
fi
