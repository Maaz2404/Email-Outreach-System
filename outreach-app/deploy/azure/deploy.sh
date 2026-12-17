#!/usr/bin/env bash
# Upload the app to the Azure VM, build it there, and restart. Safe to re-run for every update.
# Run from anywhere:  bash outreach-app/deploy/azure/deploy.sh
# Uses outreach-app/.env.local as the server's settings (DATA_DIR and the service-account path are rewritten).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
[ -f "$HERE/.vm" ] || { echo "No .vm file: run provision.sh first."; exit 1; }
. "$HERE/.vm"
SSH=(ssh -i "$VM_KEY" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=15 -o ServerAliveCountMax=20 "$VM_USER@$VM_HOST")
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# --- server env: from .env.local, with server paths ---
ENV_LOCAL="$APP/.env.local"
[ -f "$ENV_LOCAL" ] || { echo "Missing $ENV_LOCAL"; exit 1; }
SA_PATH=$(grep -E '^GOOGLE_SERVICE_ACCOUNT_FILE=' "$ENV_LOCAL" | cut -d= -f2- | tr -d '\r' || true)
if [ -n "$SA_PATH" ]; then
  (cd "$APP" && cp "$SA_PATH" "$STAGE/sa.json")
fi
grep -vE '^(DATA_DIR|GOOGLE_SERVICE_ACCOUNT_FILE|DISABLE_SCHEDULER)=' "$ENV_LOCAL" | tr -d '\r' > "$STAGE/env"
{
  echo "DATA_DIR=/var/lib/outreach"
  [ -f "$STAGE/sa.json" ] && echo "GOOGLE_SERVICE_ACCOUNT_FILE=/etc/outreach/sa.json"
} >> "$STAGE/env"

# --- source bundle (no node_modules / build output / local data / secrets) ---
tar -C "$APP" -czf "$STAGE/app.tgz" \
  --exclude=node_modules --exclude=.next --exclude=data --exclude='.env*' \
  --exclude=tests --exclude=deploy --exclude='*.tsbuildinfo' .
echo "Uploading ($(du -h "$STAGE/app.tgz" | cut -f1))..."
scp -i "$VM_KEY" -q "$STAGE"/* "$VM_USER@$VM_HOST:/tmp/"

"${SSH[@]}" 'sudo bash -s' <<'REMOTE'
set -euo pipefail
chown root:outreach /etc/outreach && chmod 750 /etc/outreach
install -o root -g outreach -m 640 /tmp/env /etc/outreach/env
[ -f /tmp/sa.json ] && install -o root -g outreach -m 640 /tmp/sa.json /etc/outreach/sa.json
rm -f /tmp/env /tmp/sa.json

B=/opt/outreach/build
rm -rf "$B" && mkdir -p "$B" && tar -xzf /tmp/app.tgz -C "$B" && rm /tmp/app.tgz
chown -R outreach:outreach "$B"
echo "Building on the VM (a few minutes on 1 GB RAM)..."
sudo -u outreach -H bash -c "cd $B && npm ci --no-audit --no-fund --loglevel=error && NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1536 npm run build" > /tmp/outreach-build.log 2>&1 \
  || { tail -40 /tmp/outreach-build.log; exit 1; }

N=/opt/outreach/run.new
rm -rf "$N" && mkdir -p "$N"
cp -a "$B/.next/standalone/." "$N/"
mkdir -p "$N/.next" && cp -a "$B/.next/static" "$N/.next/static"
cp -a "$B/scripts" "$N/scripts"
[ -d "$B/public" ] && cp -a "$B/public" "$N/public"
chown -R outreach:outreach "$N"

systemctl stop outreach || true
rm -rf /opt/outreach/run.old
[ -d /opt/outreach/run ] && mv /opt/outreach/run /opt/outreach/run.old
mv "$N" /opt/outreach/run
systemctl start outreach

for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/health || true)
  if [ "$code" = 200 ] || [ "$code" = 401 ]; then echo "App is up (health $code)."; exit 0; fi
  sleep 2
done
echo "App did not come up. Last logs:"; journalctl -u outreach -n 40 --no-pager; exit 1
REMOTE
echo "Deployed. Open it with: bash outreach-app/deploy/azure/open.sh"
