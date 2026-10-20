import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import type { AwsIdentity } from "@aws-diagrammer/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ApiError, type CredentialSelection, type SavedTarget } from "../../api/client.js";
import AccountForm, { type AccountApi, type ConfirmedAccount } from "./AccountForm.js";

const identity: AwsIdentity = {
  accountId: "111122223333",
  alias: "fixture-account",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};

const profiles = {
  usingEnvironmentCredentials: false,
  profileSelectionEnabled: true,
  profiles: [
    { name: "default", kind: "default" as const, region: "us-gov-west-1", supported: true },
    { name: "gov", kind: "role" as const, region: "us-gov-east-1", supported: true },
    {
      name: "sso-profile",
      kind: "standard" as const,
      supported: false,
      unsupportedReason: "IAM Identity Center profiles are not supported in v1",
    },
  ],
};

type FakeClient = AccountApi &
  Readonly<{ identityCalls: CredentialSelection[]; savedTargets: SavedTarget[][] }>;

const fakeClient = (overrides: Partial<AccountApi> = {}): FakeClient => {
  const identityCalls: CredentialSelection[] = [];
  const savedTargets: SavedTarget[][] = [];
  return {
    identityCalls,
    savedTargets,
    getProfiles: () => Promise.resolve(profiles),
    getTargets: () =>
      Promise.resolve([{ label: "Gov prod", profile: "gov", roleArn: "arn:aws-us-gov:iam::111122223333:role/Prod" }]),
    saveTargets: (targets) => {
      savedTargets.push([...targets]);
      return Promise.resolve([...targets]);
    },
    confirmIdentity: (selection) => {
      identityCalls.push(selection);
      return Promise.resolve(identity);
    },
    ...overrides,
  };
};

const setInput = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value } });
};

const setSelect = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label, { selector: "select" }), { target: { value } });
};

const renderForm = async (client: AccountApi, onConfirmed: (account: ConfirmedAccount) => void = () => undefined) => {
  render(<AccountForm client={client} onConfirmed={onConfirmed} />);
  await screen.findByRole("option", { name: "gov" });
};

let storageWrites: string[];
beforeEach(() => {
  storageWrites = [];
  jest.spyOn(Storage.prototype, "setItem").mockImplementation((key: string, value: string) => {
    storageWrites.push(`${key}=${value}`);
  });
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe("AccountForm", () => {
  test("submits a default-chain selection", async () => {
    const client = fakeClient();
    await renderForm(client);
    setInput("Region for identity check", "us-gov-west-1");
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));

    await screen.findByRole("dialog", { name: "Confirm AWS account" });
    expect(client.identityCalls).toEqual([
      { region: "us-gov-west-1", profile: undefined, roleArn: undefined, externalId: undefined },
    ]);
  });

  test("submits a named-profile selection and fills its default region", async () => {
    const client = fakeClient();
    await renderForm(client);
    setSelect("Profile", "gov");

    expect(screen.getByLabelText<HTMLInputElement>("Region for identity check", { selector: "input" }).value).toBe(
      "us-gov-east-1",
    );
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));
    await screen.findByRole("dialog");
    expect(client.identityCalls[0]).toMatchObject({ profile: "gov", region: "us-gov-east-1" });
  });

  test("shows unsupported profiles as disabled with their reason", async () => {
    await renderForm(fakeClient());
    const option = screen.getByRole<HTMLOptionElement>("option", { name: /sso-profile/u });

    expect(option.disabled).toBe(true);
    expect(option.textContent).toContain("IAM Identity Center profiles are not supported in v1");
  });

  test("prefers environment credentials and disables the profile picker", async () => {
    const client = fakeClient({
      getProfiles: () =>
        Promise.resolve({ usingEnvironmentCredentials: true, profileSelectionEnabled: false, profiles: [] }),
    });
    render(<AccountForm client={client} onConfirmed={() => undefined} />);

    expect(await screen.findByText("Using environment credentials")).not.toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>("Profile", { selector: "select" }).disabled).toBe(true);
    setInput("Region for identity check", "us-gov-west-1");
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));
    await screen.findByRole("dialog");
    expect(client.identityCalls[0]?.profile).toBeUndefined();
  });

  test("loads a saved target and saves label, profile, and optional role ARN only", async () => {
    const client = fakeClient();
    await renderForm(client);
    setSelect("Saved target", "Gov prod");

    expect(screen.getByLabelText<HTMLSelectElement>("Profile", { selector: "select" }).value).toBe("gov");
    expect(screen.getByLabelText<HTMLInputElement>("Role ARN to assume (optional)", { selector: "input" }).value).toBe(
      "arn:aws-us-gov:iam::111122223333:role/Prod",
    );

    setInput("External ID (optional, not saved)", "fixture-external-id");
    setInput("Save as target", "Gov staging");
    fireEvent.click(screen.getByRole("button", { name: "Save target" }));
    await waitFor(() => expect(client.savedTargets).toHaveLength(1));

    expect(client.savedTargets[0]).toEqual([
      { label: "Gov prod", profile: "gov", roleArn: "arn:aws-us-gov:iam::111122223333:role/Prod" },
      { label: "Gov staging", profile: "gov", roleArn: "arn:aws-us-gov:iam::111122223333:role/Prod" },
    ]);
    expect(JSON.stringify(client.savedTargets)).not.toContain("fixture-external-id");
  });

  test("sends assume-role settings for the scan but never stores the external ID", async () => {
    const client = fakeClient();
    await renderForm(client);
    setInput("Region for identity check", "us-gov-west-1");
    setInput("Role ARN to assume (optional)", "arn:aws-us-gov:iam::111122223333:role/Audit");
    setInput("External ID (optional, not saved)", "fixture-external-id");
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));
    await screen.findByRole("dialog");

    expect(client.identityCalls[0]).toMatchObject({
      roleArn: "arn:aws-us-gov:iam::111122223333:role/Audit",
      externalId: "fixture-external-id",
    });
    expect(storageWrites).toEqual([]);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain("fixture-external-id");
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain("fixture-external-id");
  });

  test("handles sanitized identity errors accessibly without echoing inputs", async () => {
    const client = fakeClient({
      confirmIdentity: () => Promise.reject(new ApiError("Unable to confirm the AWS identity", 502)),
    });
    await renderForm(client);
    setInput("Region for identity check", "us-gov-west-1");
    setInput("External ID (optional, not saved)", "fixture-external-id");
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Unable to confirm the AWS identity");
    expect(document.body.textContent).not.toContain("fixture-external-id");
  });

  test("passes the confirmed identity and selection to the caller", async () => {
    const confirmed: ConfirmedAccount[] = [];
    await renderForm(fakeClient(), (account) => confirmed.push(account));
    setInput("Region for identity check", "us-gov-west-1");
    fireEvent.click(screen.getByRole("button", { name: "Check identity" }));
    await screen.findByRole("dialog");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm account" }));
      await Promise.resolve();
    });

    expect(confirmed).toEqual([{ identity, selection: expect.objectContaining({ region: "us-gov-west-1" }) }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("disables identity check until a region is entered and validates the account ID", async () => {
    await renderForm(fakeClient());
    const check = screen.getByRole<HTMLButtonElement>("button", { name: "Check identity" });

    expect(check.disabled).toBe(true);
    setInput("Region for identity check", "us-gov-west-1");
    setInput("Target account ID (optional)", "1234");
    expect(check.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("12 digits");
    setInput("Target account ID (optional)", "111122223333");
    expect(check.disabled).toBe(false);
  });
});
