import { describe, expect, test } from "@jest/globals";
import type { RulesFileEntry } from "@aws-diagrammer/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ApiError } from "../../api/client.js";
import RulesPicker from "./RulesPicker.js";

const files: RulesFileEntry[] = [
  { id: "broken.yaml", fileName: "broken.yaml", source: "user", status: "invalid", error: "system.tagPrefix: Required" },
  { id: "tag-rules.acme.yaml", fileName: "tag-rules.acme.yaml", source: "user", status: "ok", tagPrefix: "Acme" },
  { id: "tag-rules.example.yaml", fileName: "tag-rules.example.yaml", source: "example", status: "ok", tagPrefix: "Fixture" },
];

const fakeClient = (chooseFails = false) => {
  const calls = { lists: 0, chosen: [] as string[] };
  return {
    calls,
    client: {
      getRulesFiles: () => {
        calls.lists += 1;
        return Promise.resolve(files);
      },
      chooseRules: (accountId: string, id: string) => {
        calls.chosen.push(`${accountId}=${id}`);
        return chooseFails ? Promise.reject(new ApiError("Unknown rules file", 400)) : Promise.resolve();
      },
    },
  };
};

describe("RulesPicker", () => {
  test("lists files with prefixes, disables invalid ones with their reason, and shows the active file", async () => {
    const { client } = fakeClient();
    render(<RulesPicker client={client} accountId="111122223333" activeFileName="tag-rules.example.yaml" onChanged={() => undefined} />);
    await screen.findByRole("option", { name: "tag-rules.acme.yaml (Acme)" });
    const options = screen.getAllByRole<HTMLOptionElement>("option");
    expect(options.map((option) => [option.textContent, option.disabled])).toEqual([
      ["broken.yaml (invalid: system.tagPrefix: Required)", true],
      ["tag-rules.acme.yaml (Acme)", false],
      ["tag-rules.example.yaml (Fixture)", false],
    ]);
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Rules file" }).value).toBe("tag-rules.example.yaml");
  });

  test("saves a choice for the account, then asks the parent to re-read the rules", async () => {
    const { client, calls } = fakeClient();
    const changed: number[] = [];
    render(<RulesPicker client={client} accountId="111122223333" activeFileName={undefined} onChanged={() => changed.push(1)} />);
    await screen.findByRole("option", { name: "tag-rules.acme.yaml (Acme)" });
    fireEvent.change(screen.getByRole("combobox", { name: "Rules file" }), { target: { value: "tag-rules.acme.yaml" } });
    await waitFor(() => expect(changed).toEqual([1]));
    expect(calls.chosen).toEqual(["111122223333=tag-rules.acme.yaml"]);
  });

  test("Reload re-lists the files and asks the parent to re-read the rules", async () => {
    const { client, calls } = fakeClient();
    const changed: number[] = [];
    render(<RulesPicker client={client} accountId="111122223333" activeFileName={undefined} onChanged={() => changed.push(1)} />);
    await waitFor(() => expect(calls.lists).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Reload rules" }));
    await waitFor(() => expect(calls.lists).toBe(2));
    expect(changed).toEqual([1]);
  });

  test("shows a fixed error when saving fails, without reloading", async () => {
    const { client } = fakeClient(true);
    const changed: number[] = [];
    render(<RulesPicker client={client} accountId="111122223333" activeFileName={undefined} onChanged={() => changed.push(1)} />);
    await screen.findByRole("option", { name: "tag-rules.acme.yaml (Acme)" });
    fireEvent.change(screen.getByRole("combobox", { name: "Rules file" }), { target: { value: "tag-rules.acme.yaml" } });
    expect((await screen.findByRole("alert")).textContent).toBe("Unknown rules file");
    expect(changed).toEqual([]);
  });
});
