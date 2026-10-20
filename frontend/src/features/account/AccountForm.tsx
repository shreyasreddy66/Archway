import type { AwsIdentity } from "@aws-diagrammer/shared";
import {
  CalciteButton,
  CalciteInput,
  CalciteLabel,
  CalciteNotice,
  CalciteOption,
  CalciteSelect,
} from "@esri/calcite-components-react";
import { useEffect, useState } from "react";

import {
  ApiError,
  type ApiClient,
  type CredentialSelection,
  type ProfilesResponse,
  type SavedTarget,
} from "../../api/client.js";
import { eventValue } from "../../calciteEvents.js";
import IdentityConfirm from "./IdentityConfirm.js";

export type ConfirmedAccount = Readonly<{
  identity: AwsIdentity;
  selection: CredentialSelection;
}>;

export type AccountApi = Pick<ApiClient, "getProfiles" | "getTargets" | "saveTargets" | "confirmIdentity">;

export type AccountFormProps = Readonly<{
  client: AccountApi;
  onConfirmed: (account: ConfirmedAccount) => void;
}>;

const defaultChain = "";
const accountIdPattern = /^[0-9]{12}$/u;

const errorText = (error: unknown): string =>
  error instanceof ApiError ? error.message : "Something went wrong";

const AccountForm = ({ client, onConfirmed }: AccountFormProps) => {
  const [catalog, setCatalog] = useState<ProfilesResponse | undefined>();
  const [targets, setTargets] = useState<SavedTarget[]>([]);
  const [profile, setProfile] = useState(defaultChain);
  const [region, setRegion] = useState("");
  const [accountId, setAccountId] = useState("");
  const [roleArn, setRoleArn] = useState("");
  // Held only in component state for this scan; never stored or saved.
  const [externalId, setExternalId] = useState("");
  const [targetLabel, setTargetLabel] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [identity, setIdentity] = useState<AwsIdentity | undefined>();

  useEffect(() => {
    let active = true;
    Promise.all([client.getProfiles(), client.getTargets()])
      .then(([profiles, saved]) => {
        if (active) {
          setCatalog(profiles);
          setTargets(saved);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorText(cause));
        }
      });
    return () => {
      active = false;
    };
  }, [client]);

  const profileDisabled = catalog?.profileSelectionEnabled !== true;
  const selectedProfile = profileDisabled ? undefined : profile === defaultChain ? undefined : profile;
  const accountIdValid = accountId === "" || accountIdPattern.test(accountId);

  const chooseProfile = (name: string): void => {
    setProfile(name);
    const metadata = catalog?.profiles.find((entry) => entry.name === name);
    if (metadata?.region !== undefined) {
      setRegion(metadata.region);
    }
  };

  const chooseTarget = (label: string): void => {
    const target = targets.find((entry) => entry.label === label);
    if (target === undefined) {
      return;
    }
    setTargetLabel(target.label);
    chooseProfile(target.profile);
    setRoleArn(target.roleArn ?? "");
  };

  const selection = (): CredentialSelection => ({
    region: region.trim(),
    profile: selectedProfile,
    roleArn: roleArn.trim() === "" ? undefined : roleArn.trim(),
    externalId: externalId.trim() === "" ? undefined : externalId.trim(),
  });

  const confirm = async (): Promise<void> => {
    setPending(true);
    setError(undefined);
    try {
      setIdentity(await client.confirmIdentity(selection()));
    } catch (cause: unknown) {
      setError(errorText(cause));
    } finally {
      setPending(false);
    }
  };

  const saveTarget = async (): Promise<void> => {
    if (selectedProfile === undefined || targetLabel.trim() === "") {
      return;
    }
    const target: SavedTarget = {
      label: targetLabel.trim(),
      profile: selectedProfile,
      ...(roleArn.trim() === "" ? {} : { roleArn: roleArn.trim() }),
    };
    setError(undefined);
    try {
      setTargets(
        await client.saveTargets([...targets.filter((entry) => entry.label !== target.label), target]),
      );
    } catch (cause: unknown) {
      setError(errorText(cause));
    }
  };

  return (
    <form
      className="account-form"
      aria-label="AWS account"
      onSubmit={(event) => {
        event.preventDefault();
        void confirm();
      }}
    >
      {catalog?.usingEnvironmentCredentials === true ? (
        <CalciteNotice kind="info" open>
          <span slot="message">Using environment credentials</span>
        </CalciteNotice>
      ) : null}

      <CalciteLabel>
        Saved target
        <CalciteSelect
          label="Saved target"
          value={targetLabel}
          disabled={targets.length === 0}
          onCalciteSelectChange={(event: Event) => chooseTarget(eventValue(event))}
        >
          <CalciteOption value="">Choose a saved target</CalciteOption>
          {targets.map((target) => (
            <CalciteOption key={target.label} value={target.label}>
              {target.label}
            </CalciteOption>
          ))}
        </CalciteSelect>
      </CalciteLabel>

      <CalciteLabel>
        Profile
        <CalciteSelect
          label="Profile"
          value={profile}
          disabled={profileDisabled}
          onCalciteSelectChange={(event: Event) => chooseProfile(eventValue(event))}
        >
          <CalciteOption value={defaultChain}>Default credential chain</CalciteOption>
          {(catalog?.profiles ?? []).map((entry) => (
            <CalciteOption key={entry.name} value={entry.name} disabled={!entry.supported}>
              {entry.supported ? entry.name : `${entry.name} (${entry.unsupportedReason ?? "unsupported"})`}
            </CalciteOption>
          ))}
        </CalciteSelect>
      </CalciteLabel>

      <CalciteLabel>
        Region for identity check
        <CalciteInput
          label="Region for identity check"
          value={region}
          required
          placeholder="us-gov-west-1"
          onCalciteInputInput={(event: Event) => setRegion(eventValue(event))}
        />
      </CalciteLabel>

      <CalciteLabel>
        Target account ID (optional)
        <CalciteInput
          label="Target account ID (optional)"
          value={accountId}
          onCalciteInputInput={(event: Event) => setAccountId(eventValue(event).trim())}
        />
      </CalciteLabel>
      {accountIdValid ? null : (
        <CalciteNotice kind="warning" open role="alert">
          <span slot="message">Account IDs have 12 digits.</span>
        </CalciteNotice>
      )}

      <CalciteLabel>
        Role ARN to assume (optional)
        <CalciteInput
          label="Role ARN to assume (optional)"
          value={roleArn}
          onCalciteInputInput={(event: Event) => setRoleArn(eventValue(event))}
        />
      </CalciteLabel>

      <CalciteLabel>
        External ID (optional, not saved)
        <CalciteInput
          label="External ID (optional, not saved)"
          value={externalId}
          type="password"
          autocomplete="off"
          onCalciteInputInput={(event: Event) => setExternalId(eventValue(event))}
        />
      </CalciteLabel>

      <CalciteButton
        disabled={pending || region.trim() === "" || !accountIdValid}
        onClick={() => void confirm()}
      >
        Check identity
      </CalciteButton>

      <CalciteLabel>
        Save as target
        <CalciteInput
          label="Save as target"
          value={targetLabel}
          placeholder="Target label"
          onCalciteInputInput={(event: Event) => setTargetLabel(eventValue(event))}
        />
      </CalciteLabel>
      <CalciteButton
        appearance="outline"
        disabled={selectedProfile === undefined || targetLabel.trim() === ""}
        onClick={() => void saveTarget()}
      >
        Save target
      </CalciteButton>

      {error === undefined ? null : (
        <CalciteNotice kind="danger" open role="alert">
          <span slot="title">Unable to continue</span>
          <span slot="message">{error}</span>
        </CalciteNotice>
      )}

      <IdentityConfirm
        identity={identity}
        expectedAccountId={accountId}
        onCancel={() => setIdentity(undefined)}
        onConfirm={(confirmed) => {
          setIdentity(undefined);
          onConfirmed({ identity: confirmed, selection: selection() });
        }}
      />
    </form>
  );
};

export default AccountForm;
