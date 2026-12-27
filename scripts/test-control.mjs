import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

const env = {
  ...process.env,
  VITE_CONTROL_ENABLED: "true",
  ROAMLY_E2E_CONTROL: "1",
};
for (const [file, args] of [
  ["vite/bin/vite.js", ["build", "--outDir", "dist-control"]],
  ["@playwright/test/cli.js", ["test", ...process.argv.slice(2)]],
]) {
  const run = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../node_modules/" + file, import.meta.url)),
      ...args,
    ],
    { env, stdio: "inherit" },
  );
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}
