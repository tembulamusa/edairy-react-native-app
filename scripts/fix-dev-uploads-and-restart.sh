#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
sudo() { echo "$SUDO_PW" | command sudo -S -p '' "$@"; }

echo "==> Fix uploads/storage ownership for dev-backend"
CID_USER="$(sudo docker exec dev-backend id -u)"
CID_GROUP="$(sudo docker exec dev-backend id -g)"
echo "container uid=${CID_USER} gid=${CID_GROUP}"
sudo chown -R "${CID_USER}:${CID_GROUP}" /opt/edairy/dev/data/uploads /opt/edairy/dev/data/storage
sudo chmod -R ug+rwX /opt/edairy/dev/data/uploads /opt/edairy/dev/data/storage
ls -la /opt/edairy/dev/data/uploads /opt/edairy/dev/data/uploads/members

echo "==> Write-test inside container"
sudo docker exec dev-backend sh -c 'touch /app/uploads/members/.write-test && rm -f /app/uploads/members/.write-test && echo WRITE_OK'

echo "==> Restart backend"
cd /opt/edairy/dev
sudo docker compose restart backend
sleep 6
sudo docker ps --filter name=dev-backend --format '{{.Names}} {{.Status}}'
curl -s -m 15 https://api.dev.edairy.africa/health || true
echo
echo "==> Recent CreateMember / SaveFile lines"
sudo docker logs --since 5m dev-backend 2>&1 | grep -E 'CreateMember|SaveFile|listening|error' | tail -n 30 || true
