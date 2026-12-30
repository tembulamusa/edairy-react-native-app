#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
WORKER=/tmp/fetch-dev-otp-worker.sh
cat > "$WORKER" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
echo "==> DEV env OTP settings"
grep -E 'DEV_OTP|^ENV=' /opt/edairy/dev/.env || true
echo "==> OTP files on host"
find /opt/edairy/dev -iname '*otp*' 2>/dev/null | head -40 || true
echo "==> Inside container"
docker exec dev-backend sh -c 'pwd; ls -la /app/logs 2>/dev/null; ls -la logs 2>/dev/null; cat /app/logs/dev-otp.log 2>/dev/null | tail -n 20; cat logs/dev-otp.log 2>/dev/null | tail -n 20'
echo "==> Docker log OTP lines"
docker logs --since 720h dev-backend 2>&1 | grep -iE 'OTP |PIN setup|dev-otp' | tail -n 60 || true
DB_PASS=$(grep -E '^DB_PASSWORD=' /opt/edairy/dev/.env | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'")
DB_USER=$(grep -E '^DB_USER=' /opt/edairy/dev/.env | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d ' ')
DB_NAME=$(grep -E '^DB_NAME=' /opt/edairy/dev/.env | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d ' ')
export MYSQL_PWD="$DB_PASS"
echo "==> OTP tables / last records in ${DB_NAME}"
mysql -u"${DB_USER:-edairy}" -D "${DB_NAME:-dev_dairy_erp}" -e "SHOW TABLES LIKE '%otp%';"
mysql -u"${DB_USER:-edairy}" -D "${DB_NAME:-dev_dairy_erp}" -e "SELECT id, application_id, member_id, status, created_at, expires_at FROM loan_application_otps ORDER BY id DESC LIMIT 5;" 2>/dev/null || true
mysql -u"${DB_USER:-edairy}" -D "${DB_NAME:-dev_dairy_erp}" -e "SHOW COLUMNS FROM loan_application_otps;" 2>/dev/null || true
# member pin otps if any
mysql -u"${DB_USER:-edairy}" -D "${DB_NAME:-dev_dairy_erp}" -e "SHOW TABLES LIKE '%pin%'; SELECT * FROM member_pin_otps ORDER BY id DESC LIMIT 5;" 2>/dev/null || true
EOS
chmod +x "$WORKER"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash "$WORKER"
