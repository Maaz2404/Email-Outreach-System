#!/usr/bin/env bash
# Give the app a public HTTPS address (no tunnel needed):
#   https://<label>.<region>.cloudapp.azure.com  behind a browser login (Caddy basic auth, bcrypt).
# Free: Azure DNS label on the existing IP + Let's Encrypt cert via Caddy. Safe to re-run.
# The login is saved to deploy/azure/.login (git-ignored). Re-run with NEW_PASSWORD=1 to rotate it.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"
command -v az >/dev/null || export PATH="$PATH:/c/Program Files/Microsoft SDKs/Azure/CLI2/wbin"
. ./.vm
RG=outreach-rg
IP_NAME=$(az network public-ip list -g "$RG" --query "[?ipAddress=='$VM_HOST'].name | [0]" -o tsv)
NSG=$(az network nsg list -g "$RG" --query "[0].name" -o tsv)

# --- DNS name (random label, kept once set) ---
FQDN=$(az network public-ip show -g "$RG" -n "$IP_NAME" --query dnsSettings.fqdn -o tsv 2>/dev/null || true)
if [ -z "$FQDN" ]; then
  LABEL="outreach-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"
  az network public-ip update -g "$RG" -n "$IP_NAME" --dns-name "$LABEL" -o none
  FQDN=$(az network public-ip show -g "$RG" -n "$IP_NAME" --query dnsSettings.fqdn -o tsv)
fi

# --- open 80 (cert challenge + redirect) and 443 ---
az network nsg rule show -g "$RG" --nsg-name "$NSG" -n web -o none 2>/dev/null \
  || az network nsg rule create -g "$RG" --nsg-name "$NSG" -n web --priority 1010 \
       --access Allow --protocol Tcp --direction Inbound --destination-port-ranges 80 443 -o none

# --- login ---
if [ ! -f .login ] || [ "${NEW_PASSWORD:-}" = 1 ]; then
  PASS=$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')
  printf 'URL=https://%s\nUSER=maaz\nPASSWORD=%s\n' "$FQDN" "$PASS" > .login
fi
. ./.login

# --- Caddy on the VM ---
ssh -i "$VM_KEY" -o StrictHostKeyChecking=accept-new "$VM_USER@$VM_HOST" \
  "FQDN='$FQDN' LUSER='$USER' PASS='$PASSWORD' sudo -E bash -s" <<'REMOTE'
set -euo pipefail
if ! command -v caddy >/dev/null; then
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg >/dev/null
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
HASH=$(caddy hash-password --plaintext "$PASS")
cat > /etc/caddy/Caddyfile <<EOF
$FQDN {
	encode gzip
	basic_auth {
		$LUSER $HASH
	}
	reverse_proxy 127.0.0.1:3000
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Frame-Options DENY
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
		-Server
	}
}
EOF
chmod 640 /etc/caddy/Caddyfile && chown root:caddy /etc/caddy/Caddyfile
systemctl enable --now caddy >/dev/null 2>&1
systemctl reload caddy
REMOTE

echo "Waiting for the HTTPS certificate..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$FQDN/" || true)
  if [ "$code" = 401 ]; then echo "Live: https://$FQDN  (login saved in deploy/azure/.login)"; exit 0; fi
  sleep 4
done
echo "Not answering yet (last code: $code). Check: ssh ... 'sudo journalctl -u caddy -n 50'"; exit 1
