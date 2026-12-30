#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
WORKER=/tmp/set-last-dev-otp-worker.sh
cat > "$WORKER" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
python3 <<'PY'
import hmac, hashlib, secrets, subprocess, pathlib, datetime, os

envf = pathlib.Path("/opt/edairy/dev/.env")
env = {}
for line in envf.read_text(errors="ignore").splitlines():
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    env[k.strip()] = v.strip().strip('"').strip("'")

db_user = env.get("DB_USER", "edairy")
db_pass = env.get("DB_PASSWORD", "")
db_name = env.get("DB_NAME", "dev_dairy_erp")
secret = env.get("JWT_SECRET", "")
if not secret:
    raise SystemExit("JWT_SECRET missing")

def mysql_n(sql: str) -> str:
    envp = {**os.environ, "MYSQL_PWD": db_pass}
    out = subprocess.check_output(["mysql", f"-u{db_user}", "-D", db_name, "-N", "-e", sql], env=envp, text=True)
    return out.strip()

def mysql_e(sql: str) -> None:
    envp = {**os.environ, "MYSQL_PWD": db_pass}
    subprocess.check_call(["mysql", f"-u{db_user}", "-D", db_name, "-e", sql], env=envp)

row = mysql_n("SELECT CONCAT(id, '|', loan_application_id, '|', member_id, '|', phone, '|', status) FROM loan_application_otps ORDER BY id DESC LIMIT 1;")
otp_id, app_id, member_id, phone, status = row.split("|")
otp = f"{secrets.randbelow(1_000_000):06d}"
digest = hmac.new(secret.encode(), f"loan-otp:{app_id}:{otp}".encode(), hashlib.sha256).hexdigest()
mysql_e(
    "UPDATE loan_application_otps SET "
    f"otp_hash='{digest}', status='PENDING', attempts=0, verified_at=NULL, "
    "expires_at=DATE_ADD(NOW(3), INTERVAL 60 MINUTE), last_sent_at=NOW(3), updated_at=NOW(3) "
    f"WHERE id={otp_id};"
)
log_line = f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} | application {app_id} | member {member_id} | phone {phone} | OTP {otp} (reset)\n"
path = pathlib.Path("/opt/edairy/dev/data/storage/dev-otp.log")
path.parent.mkdir(parents=True, exist_ok=True)
path.write_text(path.read_text() + log_line if path.exists() else log_line)
subprocess.run(["docker", "exec", "dev-backend", "sh", "-c", "mkdir -p /app/logs"], check=False)
print(f"OTP_ID={otp_id}")
print(f"APPLICATION_ID={app_id}")
print(f"MEMBER_ID={member_id}")
print(f"PHONE={phone}")
print(f"PREV_STATUS={status}")
print(f"OTP={otp}")
PY
EOS
chmod +x "$WORKER"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash "$WORKER"
