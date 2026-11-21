#!/usr/bin/env bash
# Open the app running on the VM at http://localhost:3100 through an SSH tunnel.
# The app only listens on the VM's localhost, so nothing is exposed to the internet. Ctrl+C closes the tunnel.
#   bash outreach-app/deploy/azure/open.sh          # open the UI
#   bash outreach-app/deploy/azure/open.sh logs     # follow the app's logs
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# WSL bash can't see Git Bash paths or the Windows key; hand over to the Windows launcher.
if grep -qi microsoft /proc/version 2>/dev/null; then
  exec cmd.exe /c "$(wslpath -w "$HERE/open.cmd")" "$@"
fi
. "$HERE/.vm"
if [ "${1:-}" = logs ]; then
  exec ssh -i "$VM_KEY" "$VM_USER@$VM_HOST" 'sudo journalctl -u outreach -f -n 100'
fi
PORT=${PORT:-3100}
( sleep 3; start "" "http://localhost:$PORT" 2>/dev/null || explorer.exe "http://localhost:$PORT" 2>/dev/null || xdg-open "http://localhost:$PORT" 2>/dev/null || true ) &
echo "Tunnel open: http://localhost:$PORT  (Ctrl+C to close)"
exec ssh -i "$VM_KEY" -N -o StrictHostKeyChecking=accept-new -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L "$PORT:127.0.0.1:3000" "$VM_USER@$VM_HOST"
