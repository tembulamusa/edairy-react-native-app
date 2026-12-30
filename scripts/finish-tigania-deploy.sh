#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash -c '
cd /opt/edairy/tigania-west
cp -a docker-compose.yml "docker-compose.yml.bak.$(date +%Y%m%d%H%M%S)"
sed -i "s|image: .*edairy-backend:.*|image: edairy-backend:member-idno-optional|" docker-compose.yml
docker compose up -d --force-recreate backend
sleep 6
docker ps --filter name=backend --format "{{.Names}} {{.Image}} {{.Status}}"
curl -s -m 10 https://api.dev.edairy.africa/health || true
echo
'
