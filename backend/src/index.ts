import { startServer } from "./server/start.js";

export const applicationName = "AWS Architecture Diagrammer";

if (process.env.NODE_ENV !== "test" && process.env.NODE_ENV !== "development") {
  void startServer().catch(() => {
    process.stderr.write("Unable to start AWS Architecture Diagrammer\n");
    process.exitCode = 1;
  });
}
