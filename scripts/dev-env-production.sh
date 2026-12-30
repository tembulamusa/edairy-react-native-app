#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
WORKER=/tmp/dev-env-production-worker.sh
cat > "$WORKER" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
ENVF=/opt/edairy/dev/.env
if grep -q '^ENV=' "$ENVF"; then
  sed -i 's/^ENV=.*/ENV=production/' "$ENVF"
else
  echo 'ENV=production' >> "$ENVF"
fi
# Keep DEV_OTP_LOG_FILE harmless in production (logging is gated on ENV=development)
grep -E '^ENV=|^DEV_OTP_LOG_FILE=' "$ENVF" || true
cd /opt/edairy/dev
docker compose up -d --force-recreate backend
sleep 8
docker ps --filter name=dev-backend --format '{{.Names}} {{.Image}} {{.Status}}'
curl -s -m 10 https://api.dev.edairy.africa/health || true
echo
EOS
chmod +x "$WORKER"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash "$WORKER"
