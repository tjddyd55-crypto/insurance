#!/usr/bin/env bash
# Run ON the existing Lightsail instance (fc-helper-healthway-testbed) as a sudoer. Idempotent. Creates no AWS resources.
# Usage: sudo ADAPTER_HOSTNAME=<dns-name-pointing-to-3.37.178.48> ./install-on-instance.sh
set -euo pipefail
: "${ADAPTER_HOSTNAME:?set ADAPTER_HOSTNAME}"
[ "$(id -u)" = 0 ] || { echo 'run with sudo'; exit 1; }
apt-get update -q
apt-get install -y -q openjdk-17-jre-headless caddy
id healthway >/dev/null 2>&1 || useradd --system --home /opt/healthway-adapter --shell /usr/sbin/nologin healthway
install -d -o healthway -g healthway -m 750 /opt/healthway-adapter /opt/healthway-adapter/runtime
install -d -o root -g healthway -m 750 /etc/healthway-adapter
if [ ! -f /etc/healthway-adapter/adapter.env ]; then
  install -o root -g root -m 600 adapter.env.example /etc/healthway-adapter/adapter.env
  echo 'Fill /etc/healthway-adapter/adapter.env (shared secret) before starting.'
fi
install -o root -g root -m 644 healthway-adapter.service /etc/systemd/system/healthway-adapter.service
sed "s/{ADAPTER_HOSTNAME}/${ADAPTER_HOSTNAME}/" Caddyfile.example > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable healthway-adapter caddy
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
echo 'Installed. Next: upload artifacts with deploy.sh, fill adapter.env, then: sudo systemctl restart healthway-adapter caddy'
