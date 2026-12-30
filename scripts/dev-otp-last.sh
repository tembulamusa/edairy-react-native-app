#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
WORKER=/tmp/dev-otp-last-worker.sh
cat > "$WORKER" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
ENVF=/opt/edairy/dev/.env
DB_PASS=$(grep -E '^DB_PASSWORD=' "$ENVF" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'")
DB_USER=$(grep -E '^DB_USER=' "$ENVF" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d ' ')
DB_NAME=$(grep -E '^DB_NAME=' "$ENVF" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d ' ')
export MYSQL_PWD="$DB_PASS"
DB_USER="${DB_USER:-edairy}"
DB_NAME="${DB_NAME:-dev_dairy_erp}"

echo "==> Current ENV"
grep -E '^ENV=' "$ENVF" || true

# Ensure development OTP logging on the DEV stack
if grep -q '^ENV=' "$ENVF"; then
  sed -i 's/^ENV=.*/ENV=development/' "$ENVF"
else
  echo 'ENV=development' >> "$ENVF"
fi
if grep -q '^DEV_OTP_LOG_FILE=' "$ENVF"; then
  sed -i 's|^DEV_OTP_LOG_FILE=.*|DEV_OTP_LOG_FILE=/app/logs/dev-otp.log|' "$ENVF"
else
  echo 'DEV_OTP_LOG_FILE=/app/logs/dev-otp.log' >> "$ENVF"
fi
grep -E '^ENV=|^DEV_OTP_LOG_FILE=' "$ENVF"

echo "==> Last loan_application_otps"
mysql -u"$DB_USER" -D "$DB_NAME" -e "SELECT id, loan_application_id, member_id, phone, status, attempts, created_at, expires_at, verified_at FROM loan_application_otps ORDER BY id DESC LIMIT 5;"

echo "==> Last loan_approval_otps"
mysql -u"$DB_USER" -D "$DB_NAME" -e "SELECT * FROM loan_approval_otps ORDER BY id DESC LIMIT 5\G" 2>/dev/null || mysql -u"$DB_USER" -D "$DB_NAME" -e "SHOW COLUMNS FROM loan_approval_otps; SELECT id, loan_application_id, member_id, status, created_at, expires_at FROM loan_approval_otps ORDER BY id DESC LIMIT 5;"

echo "==> Restart backend to pick up ENV=development"
cd /opt/edairy/dev
docker compose up -d --force-recreate backend
sleep 8
docker exec dev-backend sh -c 'mkdir -p /app/logs && touch /app/logs/dev-otp.log && chmod 666 /app/logs/dev-otp.log || true'
docker ps --filter name=dev-backend --format '{{.Names}} {{.Status}}'
curl -s -m 10 https://api.dev.edairy.africa/health || true
echo

# If there is a latest PENDING otp, try resend via in-container note; we cannot reverse hash.
LAST_ID=$(mysql -u"$DB_USER" -D "$DB_NAME" -N -e "SELECT id FROM loan_application_otps ORDER BY id DESC LIMIT 1;")
LAST_APP=$(mysql -u"$DB_USER" -D "$DB_NAME" -N -e "SELECT loan_application_id FROM loan_application_otps ORDER BY id DESC LIMIT 1;")
LAST_STATUS=$(mysql -u"$DB_USER" -D "$DB_NAME" -N -e "SELECT status FROM loan_application_otps ORDER BY id DESC LIMIT 1;")
echo "==> Latest OTP row id=$LAST_ID application=$LAST_APP status=$LAST_STATUS"
EOS
chmod +x "$WORKER"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash "$WORKER"
