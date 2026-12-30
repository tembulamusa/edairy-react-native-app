#!/usr/bin/env bash
set -euo pipefail
SUDO_PW="${SUDO_PW:-Tembula2017}"
WORKER=/tmp/latest-dev-otp-worker.sh
cat > "$WORKER" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
python3 <<'PY'
import os, subprocess, pathlib, hmac, hashlib, secrets, datetime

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

def mysql_n(sql: str) -> str:
    envp = {**os.environ, "MYSQL_PWD": db_pass}
    return subprocess.check_output(["mysql", f"-u{db_user}", "-D", db_name, "-N", "-e", sql], env=envp, text=True).strip()

def mysql_e(sql: str) -> None:
    envp = {**os.environ, "MYSQL_PWD": db_pass}
    subprocess.check_call(["mysql", f"-u{db_user}", "-D", db_name, "-e", sql], env=envp)

print("==> Latest loan_application_otps")
print(subprocess.check_output(
    ["mysql", f"-u{db_user}", "-D", db_name, "-e",
     "SELECT id, loan_application_id, member_id, phone, status, attempts, created_at, expires_at, verified_at FROM loan_application_otps ORDER BY id DESC LIMIT 5;"],
    env={**os.environ, "MYSQL_PWD": db_pass}, text=True
))

print("==> Container OTP log")
subprocess.run(["docker", "exec", "dev-backend", "sh", "-c", "tail -n 20 /app/logs/dev-otp.log 2>/dev/null || echo '(no log yet)'"], check=False)
host_log = pathlib.Path("/opt/edairy/dev/data/storage/dev-otp.log")
if host_log.exists():
    print("==> Host OTP log")
    print(host_log.read_text()[-2000:])

row = mysql_n("SELECT CONCAT(id, '|', loan_application_id, '|', member_id, '|', phone, '|', status) FROM loan_application_otps ORDER BY id DESC LIMIT 1;")
otp_id, app_id, member_id, phone, status = row.split("|")
print(f"LAST_ROW id={otp_id} app={app_id} member={member_id} phone={phone} status={status}")

# If still PENDING and no plaintext in log for this app, mint a fresh known OTP.
log_text = ""
try:
    log_text = subprocess.check_output(["docker", "exec", "dev-backend", "sh", "-c", "cat /app/logs/dev-otp.log 2>/dev/null || true"], text=True)
except Exception:
    pass
if host_log.exists():
    log_text += "\n" + host_log.read_text()

has_plain = f"application {app_id}" in log_text and "OTP " in log_text
if status == "PENDING" and not any(f"application {app_id}" in line and "OTP " in line for line in log_text.splitlines()[-30:]):
    otp = f"{secrets.randbelow(1_000_000):06d}"
    digest = hmac.new(secret.encode(), f"loan-otp:{app_id}:{otp}".encode(), hashlib.sha256).hexdigest()
    mysql_e(
        "UPDATE loan_application_otps SET "
        f"otp_hash='{digest}', status='PENDING', attempts=0, verified_at=NULL, "
        "expires_at=DATE_ADD(NOW(3), INTERVAL 60 MINUTE), last_sent_at=NOW(3), updated_at=NOW(3) "
        f"WHERE id={otp_id};"
    )
    line = f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} | application {app_id} | member {member_id} | phone {phone} | OTP {otp} (reset)\n"
    host_log.parent.mkdir(parents=True, exist_ok=True)
    with host_log.open("a", encoding="utf-8") as f:
        f.write(line)
    print(f"OTP={otp}")
else:
    # Try extract last OTP for this application from logs
    found = None
    for line in reversed(log_text.splitlines()):
        if f"application {app_id}" in line and "OTP " in line:
            found = line.split("OTP ")[-1].split()[0]
            break
    if found:
        print(f"OTP={found}")
    else:
        print("OTP=(hashed only; request a resend or ask to reset)")
PY
EOS
chmod +x "$WORKER"
printf '%s\n' "$SUDO_PW" | sudo -S -p '' bash "$WORKER"
