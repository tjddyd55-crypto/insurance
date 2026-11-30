#!/usr/bin/env bash
# Run on a machine that holds the licensed SDK (stage.sh inputs) and the instance SSH key. Creates no AWS resources.
# Usage: SSH_KEY=~/.ssh/<lightsail-key>.pem HOST=3.37.178.48 ./deploy.sh
# Uploads: build/healthway-adapter.jar, lib/ (SDK + deps), sample-data/ (official offline samples). Never uploads keys.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${SSH_KEY:?set SSH_KEY}"; HOST="${HOST:-3.37.178.48}"; USER_AT="${SSH_USER:-ubuntu}@${HOST}"
[ -d lib ] && [ -d sample-data ] || ./stage.sh
./build.sh
tar czf /tmp/healthway-adapter.tgz build/healthway-adapter.jar lib sample-data
scp -i "$SSH_KEY" /tmp/healthway-adapter.tgz deploy/lightsail/* "$USER_AT":/tmp/
ssh -i "$SSH_KEY" "$USER_AT" 'set -e; sudo tar xzf /tmp/healthway-adapter.tgz -C /opt/healthway-adapter && sudo chown -R healthway:healthway /opt/healthway-adapter && rm /tmp/healthway-adapter.tgz && sudo systemctl restart healthway-adapter'
rm /tmp/healthway-adapter.tgz
echo "Deployed. Check: curl -s https://<ADAPTER_HOSTNAME>/healthz"
