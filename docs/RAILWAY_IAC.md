# Railway: Config as Code (railway.json) → Infrastructure as Code (.railway/railway.ts)

Railway deprecated `railway.json` / `railway.toml`. Earlier docs said the files stop being read on 2026-12-01; since
2026-11-27 Railway docs say 2027-01-01 (hard cutoff). After the cutoff the next deploy ignores `railway.json`, and the
`app` service would fall back to its dashboard build settings (currently RAILPACK + `npm install && npm run build`),
i.e. a different builder than what production has been building with.

## Current state (checked 2026-11-30 KST, read-only)
- Project `CRM-insurance`, service `app`, environments `development` (branch develop) and `production` (branch main).
- No stored Config File path on `app` in either environment; the builder auto-detects the root `railway.json`.
- DEV build log confirms `railway.json` + `nixpacks.toml` are in effect (`npm ci --include=dev`, `rm -rf dist && npm run build`).
- Other services (healthway-adapter, sms-*) have no root CaC file of their own and are not touched.

## What `.railway/railway.ts` declares
Exactly the `railway.json` settings for `app`, as a named partial `app`:
- build: builder NIXPACKS (keeps reading `nixpacks.toml`), buildCommand `rm -rf dist && npm run build`
- deploy: restartPolicyType ON_FAILURE, restartPolicyMaxRetries 10
Not declared (left to the dashboard per environment): source repo/branch, rootDirectory, start command, healthcheck,
domains, replicas/region, variables/secrets.

## Rollout (each step needs its own go-ahead; production only with explicit approval)
1. Merge this PR into develop (adds the file only; `railway.json` stays, so deploys are unchanged).
2. From a checkout linked to CRM-insurance/development: `railway config plan --environment development`.
   Expect only build/deploy fields of `app`. Abort if it shows any delete, variable, domain, source or other-service change.
3. `railway config apply --environment development`, redeploy DEV, confirm build log + `/api/health`.
4. Production: Prod DB backup, then the same plan/apply on `production` only after explicit approval.
5. After both environments are applied: delete `railway.json` in a follow-up PR (develop, then a selective main PR).
   Keep `nixpacks.toml` (NIXPACKS reads it).

## Rollback
- Before apply: revert this PR (no runtime effect).
- After apply: re-apply the previous dashboard values with `railway config apply` from the prior file, or set them in
  the service settings. `railway.json` remains in the repo until step 5, so it still overrides at deploy time.
