import { spawn } from "node:child_process";

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const workspaces = ["backend", "frontend"];
const children = workspaces.map((workspace) =>
  spawn(npmCommand, ["run", "dev", "--workspace", workspace], {
    stdio: "inherit",
  }),
);

const stop = () => {
  for (const child of children) {
    child.kill();
  }
};

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const exitCodes = await Promise.all(
  children.map(
    (child) =>
      new Promise((resolve) => {
        child.on("exit", (code) => resolve(code ?? 1));
      }),
  ),
);

process.exitCode = exitCodes.find((code) => code !== 0) ?? 0;
