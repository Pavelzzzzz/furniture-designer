#!/usr/bin/env bash
# One-time setup ON the k3s node. Run as root/sudo on the node:
#   curl -fsSL https://raw.githubusercontent.com/Pavelzzzzz/furniture-designer/main/deploy/setup-node.sh | sudo bash
# Installs: deploy script + systemd timer + k8s manifests, starts auto-deploy.
set -euo pipefail

BRANCH="${BRANCH:-main}"
BASE="https://raw.githubusercontent.com/Pavelzzzzz/furniture-designer/$BRANCH/deploy"
[[ $EUID -eq 0 ]] || { echo "run with sudo"; exit 1; }

install -d -m 755 /opt/furniture-designer
curl -fsSL "$BASE/furniture-deploy.sh"  -o /usr/local/bin/furniture-deploy.sh && chmod 755 /usr/local/bin/furniture-deploy.sh
curl -fsSL "$BASE/furniture-deploy.service" -o /etc/systemd/system/furniture-deploy.service
curl -fsSL "$BASE/furniture-deploy.timer"   -o /etc/systemd/system/furniture-deploy.timer
curl -fsSL "$BASE/k8s.yaml" -o /opt/furniture-designer/k8s.yaml

systemctl daemon-reload
systemctl enable --now furniture-deploy.timer

# first deploy now (image must exist on GHCR — push to main first)
systemctl start furniture-deploy.service || true
systemctl list-timers furniture-deploy.timer --no-pager || true
echo "OK: auto-deploy timer active (2 min interval). URL: http://$(hostname -I | awk '{print $1}'):30100"