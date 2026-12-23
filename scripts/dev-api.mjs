import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const noProxyHosts = new Set(
  (process.env.NO_PROXY ?? process.env.no_proxy ?? "")
    .split(/[;,\s]+/)
    .map((host) => host.trim())
    .filter(Boolean),
);
noProxyHosts.add("workers.dev");
noProxyHosts.add(".workers.dev");

const noProxy = [...noProxyHosts].join(",");
const wranglerCli = resolve("node_modules/wrangler/wrangler-dist/cli.js");
const developmentSessionSecret = "local-only-samas-erp-session-secret";
const devVarsPath = resolve(".dev.vars");
let localSecrets = {};
try {
  localSecrets = Object.fromEntries(
    readFileSync(devVarsPath, "utf8")
      .split(/\r?\n/)
      .filter((line) => line && !line.trimStart().startsWith("#"))
      .map((line) => {
        const separator = line.indexOf("=");
        return separator > 0 ? [line.slice(0, separator).trim(), line.slice(separator + 1)] : ["", ""];
      })
      .filter(([key]) => key),
  );
} catch {
  // Local secrets are optional; Wrangler can still read them directly from .dev.vars.
}
const env = {
  ...process.env,
  ...localSecrets,
  NO_PROXY: noProxy,
  no_proxy: noProxy,
  SESSION_SECRET: developmentSessionSecret,
};
const child = spawn(
  process.execPath,
  [wranglerCli, "dev", "--ip", "127.0.0.1"],
  {
  env,
  stdio: "inherit",
  },
);

child.on("error", (error) => {
  console.error("Cloudflare Worker başlatılamadı:", error.message);
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
