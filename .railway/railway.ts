// Railway Infrastructure as Code for the ONE FC web app service ("app").
// Replaces the deprecated root railway.json (Config as Code). Same settings, nothing added:
//   build.builder=NIXPACKS (nixpacks.toml at repo root keeps `npm ci --include=dev`),
//   build.buildCommand="rm -rf dist && npm run build",
//   deploy.restartPolicyType=ON_FAILURE, deploy.restartPolicyMaxRetries=10.
// Intentionally NOT managed here (stay as they are in the Railway dashboard, per environment):
//   source repo/branch (development=develop, production=main), rootDirectory, start command,
//   healthcheck, domains, replicas/region, variables and secrets.
// Named partial: this file owns only the "app" service; other services/databases in the project are untouched.
// Rollout: `railway config plan --environment development` → review → apply on development only →
// DEV deploy check → production only with explicit approval → then delete railway.json (see docs/RAILWAY_IAC.md).
import { defineRailway, project, service } from "railway/iac";

export const partial = "app";

export default defineRailway(() => {
  const app = service("app", {
    build: {
      builder: "NIXPACKS",
      buildCommand: "rm -rf dist && npm run build",
    },
    deploy: {
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 10,
    },
  });

  return project("CRM-insurance", {
    resources: [app],
  });
});
