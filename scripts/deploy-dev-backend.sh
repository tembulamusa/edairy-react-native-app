#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
sudo() { echo "$SUDO_PW" | command sudo -S -p '' "$@"; }

echo "==> Ensure uploads are world-writable on host mount"
sudo mkdir -p /opt/edairy/dev/data/uploads/members /opt/edairy/dev/data/uploads/transporters /opt/edairy/dev/data/storage/exports
sudo chmod -R a+rwX /opt/edairy/dev/data/uploads /opt/edairy/dev/data/storage

SRC=/home/moses/edairy-api-build
rm -rf "$SRC"
mkdir -p "$SRC"
tar -xzf /home/moses/edairy-api-src.tgz -C "$SRC"
cat > "$SRC/.dockerignore" <<'EOF'
bin
.git
logs
*.exe
*.sql
migrations/*.sql
mpesa/*.cer
.env
EOF

echo "==> Building backend image"
sudo docker build -t edairy-backend:member-errors "$SRC"

echo "==> Point compose at new image"
sudo cp -a /opt/edairy/dev/docker-compose.yml "/opt/edairy/dev/docker-compose.yml.bak.$(date +%Y%m%d%H%M%S)"
sudo sed -i 's|image: .*edairy-backend:.*|image: edairy-backend:member-errors|' /opt/edairy/dev/docker-compose.yml
grep -n 'image:' /opt/edairy/dev/docker-compose.yml | head -5

cd /opt/edairy/dev
sudo docker compose up -d --force-recreate backend
sleep 10

echo "==> Re-apply upload perms after recreate"
sudo chmod -R a+rwX /opt/edairy/dev/data/uploads /opt/edairy/dev/data/storage
sudo docker exec dev-backend sh -c 'id; touch /app/uploads/members/.write-test && rm -f /app/uploads/members/.write-test && echo WRITE_OK'

sudo docker ps --filter name=dev-backend --format '{{.Names}} {{.Image}} {{.Status}}'
curl -s -m 15 https://api.dev.edairy.africa/health || true
echo
sudo docker logs --since 2m dev-backend 2>&1 | grep -iE 'listening|connected|error|CreateMember|SaveFile' | tail -n 40 || true
