#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
SQL_FILE="${1:-/home/moses/016_member_id_no_nullable.sql}"
if [[ ! -f "$SQL_FILE" ]]; then
  echo "Missing SQL file: $SQL_FILE" >&2
  exit 1
fi

WORKER=/tmp/nullable-idno-worker.sh
cat > "$WORKER" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
SQL_FILE="$1"
ENVF=""
for candidate in /opt/edairy/dev/.env /opt/edairy/arithi/.env; do
  if [[ -f "$candidate" ]]; then ENVF="$candidate"; break; fi
done
DB_USER="edairy"
DB_PASS=""
if [[ -n "$ENVF" ]]; then
  DB_USER="$(grep -E '^DB_USER=' "$ENVF" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d ' ')"
  DB_PASS="$(grep -E '^DB_PASSWORD=' "$ENVF" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'" )"
fi
DB_USER="${DB_USER:-edairy}"
export MYSQL_PWD="$DB_PASS"
echo "==> MySQL user: ${DB_USER}"
mapfile -t DBS < <(mysql -u"$DB_USER" -N -e "SHOW DATABASES LIKE '%_dairy_erp';")
if [[ ${#DBS[@]} -eq 0 ]]; then
  echo "No *_dairy_erp databases found" >&2
  exit 1
fi
echo "==> Databases:"
printf ' - %s\n' "${DBS[@]}"
for dbname in "${DBS[@]}"; do
  echo "==> Migrating $dbname"
  mysql -u"$DB_USER" "$dbname" < "$SQL_FILE"
  mysql -u"$DB_USER" -N -e "SELECT TABLE_SCHEMA, COLUMN_NAME, IS_NULLABLE, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='${dbname}' AND TABLE_NAME='member_registrations' AND COLUMN_NAME='id_no';"
done
echo "==> DB migration complete"
EOS
chmod +x "$WORKER"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash "$WORKER" "$SQL_FILE"
