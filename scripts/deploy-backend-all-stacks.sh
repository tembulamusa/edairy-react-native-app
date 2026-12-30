#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
sudo() { echo "$SUDO_PW" | command sudo -S -p '' "$@"; }

IMAGE_TAG="${IMAGE_TAG:-edairy-backend:member-idno-optional}"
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

echo "==> Building $IMAGE_TAG"
sudo docker build -t "$IMAGE_TAG" "$SRC"

# Prefer known dairy stacks under /opt/edairy
mapfile -t STACKS < <(find /opt/edairy -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)
echo "==> Stacks:"
printf ' - %s\n' "${STACKS[@]}"

for slug in "${STACKS[@]}"; do
  compose="/opt/edairy/${slug}/docker-compose.yml"
  if [[ ! -f "$compose" ]]; then
    continue
  fi
  if ! grep -q 'edairy-backend' "$compose"; then
    continue
  fi
  echo "==> Updating stack: $slug"
  sudo cp -a "$compose" "${compose}.bak.$(date +%Y%m%d%H%M%S)"
  sudo sed -i "s|image: .*edairy-backend:.*|image: ${IMAGE_TAG}|" "$compose"
  sudo chmod -R a+rwX "/opt/edairy/${slug}/data/uploads" "/opt/edairy/${slug}/data/storage" 2>/dev/null || true
  (cd "/opt/edairy/${slug}" && sudo docker compose up -d --force-recreate backend)
done

sleep 8
echo "==> Backend containers:"
sudo docker ps --filter name=backend --format '{{.Names}} {{.Image}} {{.Status}}'
curl -s -m 15 https://api.dev.edairy.africa/health || true
echo
echo "Done."
