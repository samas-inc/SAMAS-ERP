import { spawn } from "node:child_process";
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
const env = {
  ...process.env,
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
