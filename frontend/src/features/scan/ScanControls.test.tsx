import { beforeEach, describe, expect, test } from "@jest/globals";
import type { Scan, ScanWarning } from "@aws-diagrammer/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { ScanJob, ScanStartRequest } from "../../api/client.js";
import type { ConfirmedAccount } from "../account/AccountForm.js";
import type { PreferenceStorage } from "./regionPreferences.js";
import ScanControls, { regionSummary, type ScanApi } from "./ScanControls.js";

const accountId = "111122223333";
const jobId = "00000000-0000-4000-8000-000000000042";
const account: ConfirmedAccount = {
  identity: {
    accountId,
    principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
    partition: "aws-us-gov",
  },
  selection: { region: "us-gov-west-1", profile: "gov", externalId: "fixture-external-id" },
};

const warning: ScanWarning = {
  service: "ec2",
  region: "us-gov-east-1",
  code: "access-denied",
  message: "DescribeVpcs was denied",
};

const scan = (regions: string[]): Scan => ({
  schemaVersion: 1,
  scanId: "00000000-0000-4000-8000-000000000001",
  scannedAt: "2026-10-20T16:00:00.000Z",
  appVersion: "0.1.0",
  identity: account.identity,
  regions,
  graph: { nodes: [], edges: [] },
  warnings: [warning],
});

const job = (status: ScanJob["status"], overrides: Partial<ScanJob> = {}): ScanJob => ({
  jobId,
  status,
  accountId,
  regions: ["us-gov-east-1", "us-gov-west-1"],
  regionProgress: [
    { region: "us-gov-east-1", status: status === "running" ? "running" : "completed" },
    { region: "us-gov-west-1", status: status === "running" ? "pending" : "completed" },
  ],
  warnings: status === "completed" ? [warning] : [],
  ...overrides,
});

const memoryStorage = (): PreferenceStorage & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
};

type Recorder = ScanApi &
  Readonly<{ started: ScanStartRequest[]; polled: string[]; latest: string[][]; regionCalls: string[] }>;

const fakeClient = (overrides: Partial<ScanApi> = {}, jobs: ScanJob[] = [job("running"), job("completed")]): Recorder => {
  const started: ScanStartRequest[] = [];
  const polled: string[] = [];
  const latest: string[][] = [];
  const regionCalls: string[] = [];
  const queue = [...jobs];
  return {
    started,
    polled,
    latest,
    regionCalls,
    getRegions: (partition) => {
      regionCalls.push(partition);
      return Promise.resolve(["us-gov-east-1", "us-gov-west-1", "us-gov-override-1"]);
    },
    startScan: (request) => {
      started.push(request);
      return Promise.resolve({ jobId, duplicate: false });
    },
    getScanJob: (id) => {
      polled.push(id);
      const next = queue.length > 1 ? queue.shift() : queue[0];
      return next === undefined ? Promise.reject(new Error("no job")) : Promise.resolve(next);
    },
    getLatestScan: (_accountId, regions) => {
      latest.push([...regions]);
      return Promise.resolve({ scan: undefined, warnings: [] });
    },
    ...overrides,
  };
};

const noWait = (): Promise<void> => Promise.resolve();

/** Waits for the region list to load, then expands the collapsible Regions block. */
const openRegions = async (): Promise<void> => {
  const block = await screen.findByRole("region", { name: "Regions" });
  await waitFor(() => expect(block.querySelector("p")?.textContent).toMatch(/us-gov-/u));
  const toggle = screen.getByRole("button", { name: "Regions" });
  if (toggle.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(toggle);
  }
};

describe("ScanControls", () => {
  // Components without an injected store persist to jsdom's localStorage.
  beforeEach(() => {
    window.localStorage.clear();
  });

  test("defaults to the resolved profile region and allows multiple regions", async () => {
    const storage = memoryStorage();
    render(
      <ScanControls client={fakeClient()} account={account} onScanLoaded={() => undefined} storage={storage} wait={noWait} />,
    );
    await openRegions();
    const west = await screen.findByLabelText<HTMLInputElement>("us-gov-west-1");
    const east = screen.getByLabelText<HTMLInputElement>("us-gov-east-1");

    expect(west.checked).toBe(true);
    expect(east.checked).toBe(false);
    fireEvent.click(east);
    expect(east.checked).toBe(true);
    expect(west.checked).toBe(true);
  });

  test("includes an override-only region and makes no discovery request", async () => {
    const client = fakeClient();
    render(<ScanControls client={client} account={account} onScanLoaded={() => undefined} wait={noWait} />);

    await openRegions();
    expect(await screen.findByLabelText("us-gov-override-1")).not.toBeNull();
    expect(client.regionCalls).toEqual(["aws-us-gov"]);
  });

  test("persists and reloads regions by account ID only", async () => {
    const storage = memoryStorage();
    const { unmount } = render(
      <ScanControls client={fakeClient()} account={account} onScanLoaded={() => undefined} storage={storage} wait={noWait} />,
    );
    await openRegions();
    fireEvent.click(await screen.findByLabelText("us-gov-east-1"));

    expect([...storage.entries.entries()]).toEqual([
      ["aws-diagrammer.regions.111122223333", '["us-gov-east-1","us-gov-west-1"]'],
    ]);
    expect(JSON.stringify([...storage.entries])).not.toMatch(/fixture-external-id|ExampleRole|gov"/u);
    unmount();

    render(
      <ScanControls client={fakeClient()} account={account} onScanLoaded={() => undefined} storage={storage} wait={noWait} />,
    );
    await openRegions();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("us-gov-east-1").checked).toBe(true));
  });

  test("disables scan until identity is confirmed and a region is selected", async () => {
    const { rerender } = render(
      <ScanControls client={fakeClient()} account={undefined} onScanLoaded={() => undefined} wait={noWait} />,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Scan" }).disabled).toBe(true);

    rerender(<ScanControls client={fakeClient()} account={account} onScanLoaded={() => undefined} wait={noWait} />);
    await openRegions();
    const west = await screen.findByLabelText("us-gov-west-1");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Scan" }).disabled).toBe(false);
    fireEvent.click(west);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Scan" }).disabled).toBe(true);
  });

  test("starts a job, polls by jobId, and renders per-region progress and warnings", async () => {
    const client = fakeClient();
    const loaded: Array<Scan | undefined> = [];
    render(
      <ScanControls client={client} account={account} onScanLoaded={(value) => loaded.push(value)} wait={noWait} />,
    );
    await openRegions();
    fireEvent.click(await screen.findByLabelText("us-gov-east-1"));
    fireEvent.click(screen.getByRole("button", { name: "Scan" }));

    const progress = await screen.findByRole("list", { name: "Region progress" });
    await waitFor(() => expect(progress.textContent).toContain("us-gov-west-1: completed"));
    expect(client.started).toEqual([
      {
        accountId,
        regions: ["us-gov-east-1", "us-gov-west-1"],
        profile: "gov",
        roleArn: undefined,
        externalId: "fixture-external-id",
      },
    ]);
    expect(client.polled).toEqual([jobId, jobId]);
    expect(screen.getByRole("list", { name: "Scan warnings" }).textContent).toContain("DescribeVpcs was denied");
    await waitFor(() => expect(client.latest.at(-1)).toEqual(["us-gov-east-1", "us-gov-west-1"]));
  });

  test("follows the existing jobId returned for a duplicate scan", async () => {
    const otherJob = "00000000-0000-4000-8000-000000000077";
    const client = fakeClient(
      { startScan: () => Promise.resolve({ jobId: otherJob, duplicate: true }) },
      [job("completed", { jobId: otherJob })],
    );
    render(<ScanControls client={client} account={account} onScanLoaded={() => undefined} wait={noWait} />);
    await openRegions();
    await screen.findByLabelText("us-gov-west-1");
    fireEvent.click(screen.getByRole("button", { name: "Scan" }));

    await waitFor(() => expect(client.polled).toEqual([otherJob]));
  });

  test("renders scan warnings without hiding a usable partial graph", async () => {
    const partial = scan(["us-gov-east-1", "us-gov-west-1"]);
    const loaded: Array<Scan | undefined> = [];
    const client = fakeClient({
      getLatestScan: () => Promise.resolve({ scan: partial, warnings: [] }),
    });
    render(
      <ScanControls client={client} account={account} onScanLoaded={(value) => loaded.push(value)} wait={noWait} />,
    );
    await openRegions();
    await screen.findByLabelText("us-gov-west-1");
    fireEvent.click(screen.getByRole("button", { name: "Scan" }));

    await screen.findByRole("list", { name: "Scan warnings" });
    await waitFor(() => expect(loaded.at(-1)).toBe(partial));
  });

  test("reports a failed job's sanitized error", async () => {
    const client = fakeClient({}, [job("failed", { error: "Unable to confirm the AWS identity" })]);
    render(<ScanControls client={client} account={account} onScanLoaded={() => undefined} wait={noWait} />);
    await openRegions();
    await screen.findByLabelText("us-gov-west-1");
    fireEvent.click(screen.getByRole("button", { name: "Scan" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Unable to confirm the AWS identity");
    expect(document.body.textContent).not.toContain("fixture-external-id");
  });

  test("collapses the region picker when a region is selected and summarizes the selection", async () => {
    render(<ScanControls client={fakeClient()} account={account} onScanLoaded={() => undefined} wait={noWait} />);
    const block = await screen.findByRole("region", { name: "Regions" });
    const toggle = screen.getByRole("button", { name: "Regions" });

    await waitFor(() => expect(block.querySelector("p")?.textContent).toBe("us-gov-west-1"));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("us-gov-east-1")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Scan" }).disabled).toBe(false);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByLabelText("us-gov-east-1"));
    expect(block.querySelector("p")?.textContent).toBe("us-gov-east-1, us-gov-west-1");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("us-gov-east-1")).toBeNull();
  });

  test("keeps the region picker open while nothing is selected", async () => {
    const client = fakeClient({ getRegions: () => Promise.resolve(["us-gov-east-1"]) });
    render(<ScanControls client={client} account={account} onScanLoaded={() => undefined} wait={noWait} />);

    expect(await screen.findByLabelText("us-gov-east-1")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Regions" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("region", { name: "Regions" }).querySelector("p")?.textContent).toBe(
      "No regions selected",
    );
  });
});

describe("regionSummary", () => {
  test.each([
    [[], "No regions selected"],
    [["us-gov-west-1"], "us-gov-west-1"],
    [["us-gov-east-1", "us-gov-west-1", "us-east-1"], "us-gov-east-1, us-gov-west-1, us-east-1"],
    [["a-1", "b-1", "c-1", "d-1"], "4 regions: a-1, b-1, …"],
  ])("summarizes %j", (regions, text) => {
    expect(regionSummary(regions)).toBe(text);
  });
});
