#!/usr/bin/env bash
# One-time: create the always-on VM on an Azure for Students subscription (no card needed).
# Prereq: `az login` done. Run from outreach-app/:  bash deploy/azure/provision.sh
# Tries free-eligible sizes across regions until the student policy + capacity allow one.
# Writes the VM's address to deploy/azure/.vm (git-ignored) for deploy.sh / open.sh.
set -euo pipefail
cd "$(dirname "$0")"
# Git Bash on Windows does not always pick up the Azure CLI install path.
command -v az >/dev/null || export PATH="$PATH:/c/Program Files/Microsoft SDKs/Azure/CLI2/wbin"

RG=outreach-rg
VM=outreach-vm
KEY="$HOME/.ssh/outreach_azure"
# Closest to Pakistan first. The student subscription only allows a few regions; the rest fail fast.
REGIONS=${REGIONS:-"centralindia uaenorth southindia westeurope northeurope eastus eastus2 westus2 swedencentral"}
# 12-month free sizes (750 h/month each): x64 first, Arm last.
SIZES=${SIZES:-"Standard_B2ats_v2 Standard_B1s Standard_B2pts_v2"}

TMPF=$(mktemp)
az account show --query "{subscription:name, user:user.name}" -o table

[ -f "$KEY" ] || ssh-keygen -t ed25519 -N "" -f "$KEY" -C outreach-azure >/dev/null

if az vm show -g "$RG" -n "$VM" >/dev/null 2>&1; then
  echo "VM already exists."
else
  created=""
  for region in $REGIONS; do
    # The resource group's own location is just metadata; the VM can live in any allowed region.
    az group show -n "$RG" -o none 2>/dev/null || az group create -n "$RG" -l "$region" -o none 2>/dev/null || continue
    for size in $SIZES; do
      image="Canonical:ubuntu-24_04-lts:server:latest"
      [[ "$size" == *pts* ]] && image="Canonical:ubuntu-24_04-lts:server-arm64:latest"
      echo "Trying $size in $region ..."
      if az vm create -g "$RG" -n "$VM" -l "$region" --size "$size" --image "$image" \
          --admin-username azureuser --ssh-key-values "$KEY.pub" \
          --os-disk-size-gb 64 --storage-sku Premium_LRS \
          --vnet-name "outreach-vnet-$region" --nsg "outreach-nsg-$region" --public-ip-address "outreach-ip-$region" \
          --public-ip-sku Standard --nsg-rule SSH \
          --custom-data cloud-init.yaml -o none 2> "$TMPF"; then
        created="$size in $region"; break 2
      fi
      echo "  -> $(grep -oiE '"?(code|message)"?[: ]+[^,}]{0,160}' "$TMPF" | head -2 | tr '\n' ' ')"
    done
    # Leftovers from a failed region (network bits) are free and harmless; clean them best-effort.
    az resource list -g "$RG" --query "[?location=='$region' && contains(name,'$region')].id" -o tsv 2>/dev/null \
      | xargs -r az resource delete --ids -o none 2>/dev/null || true
  done
  [ -n "$created" ] || { echo "No size/region combination was allowed. Run: az vm list-skus -l <region> --size Standard_B -o table"; exit 1; }
  echo "Created $created"
fi

IP=$(az vm show -d -g "$RG" -n "$VM" --query publicIps -o tsv)
printf 'VM_HOST=%q\nVM_USER=azureuser\nVM_KEY=%q\n' "$IP" "$KEY" > .vm
echo "VM at $IP. Waiting for first-boot setup (Node, swap) to finish..."
for i in $(seq 1 60); do
  if ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 azureuser@"$IP" test -f /var/lib/cloud/outreach-ready 2>/dev/null; then
    ssh -i "$KEY" azureuser@"$IP" "node -v && free -m | head -2"
    echo "Ready. Next: bash deploy/azure/deploy.sh"; exit 0
  fi
  sleep 10
done
echo "First boot is taking long; check: ssh -i $KEY azureuser@$IP 'sudo tail -50 /var/log/cloud-init-output.log'"
exit 1
