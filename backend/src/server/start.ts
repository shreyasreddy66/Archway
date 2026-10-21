import { createRequire } from "node:module";

import type { FastifyInstance } from "fastify";
import open from "open";

import {
  confirmIdentity,
  defaultIdentityDependencies,
  type IdentityRequest,
} from "../aws/identity.js";
import { loadEndpointOverrides } from "../aws/endpoints.js";
import { discoverProfiles } from "../aws/profiles.js";
import { buildRegionCatalog, loadSdkPartitionMetadata } from "../aws/regions.js";
import { createRulesService, getDefaultAccountRulesPath } from "../rules/accountRules.js";
import { getDefaultRulesDirectory, listRulesFiles } from "../rules/rulesDirectory.js";
import { bundledExampleRulesPath, getDefaultRulesPath } from "../rules/rulesFile.js";
import { readSavedTargets, writeSavedTargets } from "../targets/targetStore.js";
import { createScanCache } from "../cache/scanCache.js";
import { registryCollectorUnits } from "../collectors/registry.js";
import { createScanJobs } from "../scan/runScan.js";
import { createApp } from "./app.js";
import { createSessionManager } from "./session.js";
import { defaultStaticRoot } from "./static.js";

const { version: appVersion } = createRequire(import.meta.url)("../../package.json") as {
  version: string;
};

export const serverListenOptions = {
  host: "127.0.0.1",
  port: 0,
} as const;

type BrowserOpener = (url: string) => Promise<void>;

const defaultBrowserOpener: BrowserOpener = async (url) => {
  await open(url, { wait: false });
};

export const startServer = async (
  openBrowser: BrowserOpener = defaultBrowserOpener,
): Promise<Readonly<{ address: string; app: FastifyInstance }>> => {
  const sessions = createSessionManager();
  const identityDependencies = defaultIdentityDependencies(process.env, () =>
    loadEndpointOverrides(),
  );
  const scanCache = createScanCache();
  const rulesLocations = {
    rulesDirectory: getDefaultRulesDirectory(),
    legacyPath: getDefaultRulesPath(),
    examplePath: bundledExampleRulesPath,
  };
  const rulesService = createRulesService({ ...rulesLocations, accountRulesPath: getDefaultAccountRulesPath() });
  const confirm = (request: IdentityRequest) => confirmIdentity(request, identityDependencies);
  const app = await createApp(sessions, {
    staticRoot: defaultStaticRoot,
    confirmIdentity: confirm,
    profiles: {
      discoverProfiles: () => discoverProfiles({ environment: process.env }),
      regionCatalog: async (partition) =>
        buildRegionCatalog(partition, await loadSdkPartitionMetadata(), await loadEndpointOverrides()),
    },
    targets: {
      readTargets: () => readSavedTargets(),
      writeTargets: (targets) => writeSavedTargets(targets),
    },
    scanCache,
    rules: rulesService,
    rulesFiles: { listRulesFiles: () => listRulesFiles(rulesLocations) },
    scanJobs: createScanJobs({
      confirmIdentity: confirm,
      createCollectorUnits: registryCollectorUnits({
        environment: process.env,
        loadOverrides: () => loadEndpointOverrides(),
      }),
      cache: scanCache,
      appVersion,
    }),
  });
  const address = await app.listen({ ...serverListenOptions });
  const bootstrapToken = sessions.createBootstrapToken();
  const bootstrapUrl = `${address}/bootstrap?token=${encodeURIComponent(bootstrapToken)}`;
  await openBrowser(bootstrapUrl);
  return { address, app };
};
