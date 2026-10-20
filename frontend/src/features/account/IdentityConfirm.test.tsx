import { describe, expect, test } from "@jest/globals";
import type { AwsIdentity } from "@aws-diagrammer/shared";
import { fireEvent, render, screen } from "@testing-library/react";

import IdentityConfirm from "./IdentityConfirm.js";

const identity: AwsIdentity = {
  accountId: "111122223333",
  alias: "fixture-account",
  principalArn: "arn:aws-us-gov:sts::111122223333:assumed-role/ExampleRole/example-session",
  partition: "aws-us-gov",
};

const noop = (): void => undefined;

describe("IdentityConfirm", () => {
  test("displays account ID, alias, principal ARN, and partition", () => {
    render(<IdentityConfirm identity={identity} onConfirm={noop} onCancel={noop} />);
    const dialog = screen.getByRole("dialog", { name: "Confirm AWS account" });

    expect(dialog.textContent).toContain("111122223333");
    expect(dialog.textContent).toContain("fixture-account");
    expect(dialog.textContent).toContain(identity.principalArn);
    expect(dialog.textContent).toContain("aws-us-gov");
  });

  test("tolerates an omitted alias", () => {
    const { alias: _alias, ...withoutAlias } = identity;
    void _alias;
    render(<IdentityConfirm identity={withoutAlias} onConfirm={noop} onCancel={noop} />);

    expect(screen.queryByText("Account alias")).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("111122223333");
  });

  test("moves focus into the dialog onto the confirm action", () => {
    render(<IdentityConfirm identity={identity} onConfirm={noop} onCancel={noop} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Confirm account" }));
  });

  test("blocks confirmation and focuses cancel when the account does not match", () => {
    const confirmed: AwsIdentity[] = [];
    render(
      <IdentityConfirm
        identity={identity}
        expectedAccountId="123456789012"
        onConfirm={(value) => confirmed.push(value)}
        onCancel={noop}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain("123456789012");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Confirm account" }).disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    expect(confirmed).toEqual([]);
  });

  test("confirms or cancels through labelled buttons and renders nothing when closed", () => {
    const events: string[] = [];
    const { rerender } = render(
      <IdentityConfirm identity={identity} onConfirm={() => events.push("confirm")} onCancel={() => events.push("cancel")} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm account" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(events).toEqual(["confirm", "cancel"]);

    rerender(<IdentityConfirm identity={undefined} onConfirm={noop} onCancel={noop} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
