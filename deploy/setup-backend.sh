#!/usr/bin/env bash
# One-time setup for the multi-user backend + PostgreSQL in k3s.
# Creates the secrets (random DB password, random JWT secret) and applies
# deploy/backend.yaml. Existing secrets are preserved; set FORCE_SECRETS=1 to
# rotate them (note: rotating the DB password breaks auth on an existing volume).
#
# Usage (on a machine with kubectl access to the cluster):
#   ./setup-backend.sh
set -euo pipefail

NS="furniture-designer"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v kubectl >/dev/null 2>&1 || { echo "ERROR: kubectl not found" >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "ERROR: openssl not found" >&2; exit 1; }

# Ensure namespace exists (idempotent; also applies the web manifests).
kubectl apply -f "$SCRIPT_DIR/k8s.yaml" >/dev/null

if [[ "${FORCE_SECRETS:-0}" == "1" ]] \
    || ! kubectl -n "$NS" get secret furniture-db >/dev/null 2>&1 \
    || ! kubectl -n "$NS" get secret furniture-backend >/dev/null 2>&1; then
    echo "creating secrets furniture-db and furniture-backend"
    DB_PASS="$(openssl rand -hex 24)"
    JWT_SECRET="$(openssl rand -hex 48)"
    kubectl -n "$NS" delete secret furniture-db furniture-backend --ignore-not-found >/dev/null
    kubectl -n "$NS" create secret generic furniture-db \
        --from-literal=POSTGRES_USER=furniture \
        --from-literal=POSTGRES_PASSWORD="$DB_PASS" \
        --from-literal=POSTGRES_DB=furniture >/dev/null
    kubectl -n "$NS" create secret generic furniture-backend \
        --from-literal=DATABASE_URL="postgres://furniture:${DB_PASS}@furniture-db:5432/furniture?sslmode=disable" \
        --from-literal=JWT_SECRET="$JWT_SECRET" >/dev/null
fi

kubectl apply -f "$SCRIPT_DIR/backend.yaml"
kubectl -n "$NS" rollout status statefulset/furniture-db --timeout=180s
kubectl -n "$NS" rollout status deployment/furniture-backend --timeout=180s
echo "OK: backend deployed; reachable same-origin at /api via the web nginx proxy"
