# healthway-adapter on the Lightsail testbed host (3.37.178.48)

Status: **prepared, not deployed** (2026-11-30 KST). Uses only the existing Lightsail instance
`fc-helper-healthway-testbed` (ap-northeast-2 Seoul, Ubuntu 24.04, static IP 3.37.178.48 attached). No new AWS
resources, no paid certificate.

## Why this host
- 정보원 1:1 문의 #4 (2026-11-30): one fixed public IP per service, domestic IP recommended, testbed and production
  IPs managed separately. 3.37.178.48 is in AWS `3.36.0.0/14` = `ap-northeast-2` (ip-ranges.json, checked 2026-11-30).
- Calls that go TO the relay (PG-SDK-0029 key issue, 0221, 0002, 0199/020x …) must originate from the registered IP,
  so the Java SDK adapter runs here.
- PG-SDK-0201 is local RSA decryption (`MymdRsaUtil.decrypt(resultData, decryptionKey)` in the SDK JAR; no relay call),
  so the callback can still land on the app; the app forwards `resultData` only and the adapter applies its own key.

## Topology
```
browser ──/cert?resultData──▶ app (Railway DEV)  ──HTTPS + HMAC──▶ Caddy :443 ─▶ adapter 127.0.0.1:8080 ──▶ relay
                                 (no key)                         (Let's Encrypt)   (holds decryption key,  (from 3.37.178.48)
                                                                                     loopback only)
```
- App: `HEALTHWAY_ADAPTER_URL=https://<ADAPTER_HOSTNAME>`; live providers refuse non-HTTPS (`adapter_https_required`).
- App must NOT have `HEALTHWAY_DECRYPTION_KEY` (live path refuses with `decryption_key_must_live_on_adapter`).
- Adapter: `HEALTHWAY_DECRYPTION_KEY_FILE` (0600, owner `healthway`). Inline `HEALTHWAY_DECRYPTION_KEY` makes it refuse to start.
- Adapter rejects any 0201 request with more than `[resultData]` (HTTP 400), so a key can never come from the caller.

## Files (`services/healthway-adapter/deploy/lightsail/`)
| file | purpose |
|---|---|
| `install-on-instance.sh` | run on the instance: JRE 17 + Caddy (Ubuntu apt), `healthway` system user, dirs, systemd unit, Caddyfile |
| `healthway-adapter.service` | systemd unit, loopback bind (`HEALTHWAY_ADAPTER_BIND_HOST=127.0.0.1`), hardening, stdout discarded |
| `Caddyfile.example` | HTTPS reverse proxy exposing only `/healthz`, `/sdk/*`, `/signature`; everything else 404 |
| `adapter.env.example` | stage 1 offline / stage 2 testbed settings (no values) |
| `deploy.sh` | from a machine holding the licensed SDK + SSH key: build, upload jar/lib/samples, restart |

## Steps
1. Hostname: A record → 3.37.178.48 on our own domain (preferred), or free `3-37-178-48.sslip.io`.
2. Lightsail firewall (console, free): allow TCP 443 (and 80 only if HTTP-01 is wanted; TLS-ALPN works on 443). Keep 22 restricted.
3. `sudo ADAPTER_HOSTNAME=… ./install-on-instance.sh` on the instance.
4. Fill `/etc/healthway-adapter/adapter.env` (stage 1: `HEALTHWAY_PROVIDER=offline`, shared secret = DEV app's).
5. `SSH_KEY=… ./deploy.sh` from the PC that holds the SDK files and the Lightsail key.
6. Verify: `curl https://<host>/healthz` → 200 `{"mode":"offline"}`; then point the DEV app's `HEALTHWAY_ADAPTER_URL` at it
   and run the DEV offline e2e (`/workspace/t746-work/callback-dev-e2e.mjs`).
7. After testbed approval only: mount the official `mymd.properties` (only the test-mode lines may be edited, SDK 기술가이드 p.10),
   issue the key with PG-SDK-0029 from this host, store it in the key file, then lift the code gate in a separate reviewed PR.

## Verified locally (box, 2026-11-30)
- Caddy 2.6.2 `caddy validate` on the Caddyfile: Valid configuration.
- Local Caddy (`tls internal`) → adapter on 127.0.0.1: app client over HTTPS 0201 `[resultData]` → official offline sample;
  `/healthz` 200; other paths 404; 2-arg 0201 rejected; live client with `http://` refused before sending; adapter not reachable on the public interface.
