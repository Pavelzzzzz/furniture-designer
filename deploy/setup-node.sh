#!/usr/bin/env bash
# One-time setup (and idempotent update) ON the k3s node. Run as root/sudo:
#   curl -fsSL https://raw.githubusercontent.com/Pavelzzzzz/furniture-designer/main/deploy/setup-node.sh | sudo bash
# Installs: CD script + systemd timer, single manifest + .env template, generates
# .env with random secrets on first run (preserved afterwards), applies stack.
set -euo pipefail

BRANCH="${BRANCH:-main}"
BASE="https://raw.githubusercontent.com/Pavelzzzzz/furniture-designer/$BRANCH/deploy"
DIR="/opt/furniture-designer"
[[ $EUID -eq 0 ]] || { echo "run with sudo"; exit 1; }

command -v kubectl >/dev/null 2>&1 || { echo "ERROR: kubectl not found" >&2; exit 1; }

install -d -m 755 "$DIR"
curl -fsSL "$BASE/furniture-deploy.sh" -o /usr/local/bin/furniture-deploy.sh
chmod 755 /usr/local/bin/furniture-deploy.sh
curl -fsSL "$BASE/furniture-deploy.service" -o /etc/systemd/system/furniture-deploy.service
curl -fsSL "$BASE/furniture-deploy.timer" -o /etc/systemd/system/furniture-deploy.timer
curl -fsSL "$BASE/deploy.sh" -o "$DIR/deploy.sh"
chmod 755 "$DIR/deploy.sh"
curl -fsSL "$BASE/deployment.yaml" -o "$DIR/deployment.yaml"
curl -fsSL "$BASE/.env.example" -o "$DIR/.env.example"

gen_hex() {
    if command -v openssl >/dev/null 2>&1; then
        openssl rand -hex "$1"
    else
        head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'
    fi
}

if [[ ! -f "$DIR/.env" ]]; then
    install -m 600 "$DIR/.env.example" "$DIR/.env"
    DB_PASS="$(gen_hex 24)"
    JWT_SECRET="$(gen_hex 48)"
    # Preserve credentials from an older imperative secret (keeps existing PVC usable).
    old_db_pass="$(kubectl -n furniture-designer get secret furniture-db \
        -o jsonpath='{.data.POSTGRES_PASSWORD}' 2>/dev/null | base64 -d 2>/dev/null || true)"
    old_jwt="$(kubectl -n furniture-designer get secret furniture-backend \
        -o jsonpath='{.data.JWT_SECRET}' 2>/dev/null | base64 -d 2>/dev/null || true)"
    [[ -n "$old_db_pass" ]] && DB_PASS="$old_db_pass"
    [[ -n "$old_jwt" ]] && JWT_SECRET="$old_jwt"
    sed -i \
        -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$DB_PASS|" \
        -e "s|^JWT_SECRET=.*|JWT_SECRET=$JWT_SECRET|" \
        "$DIR/.env"
    echo "created $DIR/.env with generated POSTGRES_PASSWORD and JWT_SECRET"
else
    chmod 600 "$DIR/.env"
    echo "keeping existing $DIR/.env"
fi

systemctl daemon-reload
systemctl enable --now furniture-deploy.timer

# Apply manifest (including DB + backend, and HTTPS if enabled in .env) now.
"$DIR/deploy.sh"

# Record current digests / run smoke tests via normal CD path.
systemctl start furniture-deploy.service || true
systemctl list-timers furniture-deploy.timer --no-pager || true
echo "OK: auto-deploy timer active (2 min interval). URL: http://$(hostname -I | awk '{print $1}'):$(grep '^WEB_NODE_PORT=' "$DIR/.env" | cut -d= -f2)"
echo "Edit $DIR/.env to change parameters/HTTPS, then run: sudo $DIR/deploy.sh"
