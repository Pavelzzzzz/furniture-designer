#!/usr/bin/env bash
# Enable HTTPS for furniture-designer on k3s: installs cert-manager if missing,
# renders deploy/https.yaml with the given domain/email and applies it.
#
# Usage (on a machine with kubectl access to the cluster):
#   ./enable-https.sh <domain> <email>
#
# Optional env:
#   CERT_MANAGER_VERSION  cert-manager release to install (default: v1.22.0)
#   ACME_SERVER           override ACME directory, e.g. Let's Encrypt staging:
#                         https://acme-staging-v02.api.letsencrypt.org/directory
set -euo pipefail

DOMAIN="${1:-${DOMAIN:-}}"
EMAIL="${2:-${EMAIL:-}}"
if [[ -z "$DOMAIN" || -z "$EMAIL" ]]; then
    echo "usage: $0 <domain> <email>" >&2
    exit 1
fi
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "ERROR: invalid domain: $DOMAIN" >&2; exit 1; }
[[ "$EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ ]] || { echo "ERROR: invalid email: $EMAIL" >&2; exit 1; }

CERT_MANAGER_VERSION="${CERT_MANAGER_VERSION:-v1.22.0}"
ACME_SERVER="${ACME_SERVER:-https://acme-v02.api.letsencrypt.org/directory}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v kubectl >/dev/null 2>&1 || { echo "ERROR: kubectl not found" >&2; exit 1; }

if ! kubectl get crd certificates.cert-manager.io >/dev/null 2>&1; then
    echo "cert-manager not found — installing $CERT_MANAGER_VERSION"
    kubectl apply -f "https://github.com/cert-manager/cert-manager/releases/download/$CERT_MANAGER_VERSION/cert-manager.yaml"
    kubectl -n cert-manager rollout status deployment/cert-manager --timeout=180s
    kubectl -n cert-manager rollout status deployment/cert-manager-webhook --timeout=180s
    # give the webhook a moment to register its API types before creating Issuers
    for _ in 1 2 3 4 5 6 7 8 9 10; do
        if kubectl -n cert-manager get endpoints cert-manager-webhook \
            -o jsonpath='{.subsets[0].addresses[0].ip}' 2>/dev/null | grep -q .; then
            break
        fi
        sleep 2
    done
fi

echo "applying HTTPS manifests for $DOMAIN"
sed -e "s|__DOMAIN__|$DOMAIN|g" \
    -e "s|__EMAIL__|$EMAIL|g" \
    -e "s|__ACME_SERVER__|$ACME_SERVER|g" \
    "$SCRIPT_DIR/https.yaml" | kubectl apply -f -

echo "waiting for certificate furniture-designer-tls (HTTP-01)..."
kubectl -n furniture-designer wait --for=condition=Ready certificate/furniture-designer-tls --timeout=300s
echo "OK: https://$DOMAIN"
