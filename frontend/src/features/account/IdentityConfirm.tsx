import type { AwsIdentity } from "@aws-diagrammer/shared";
import { CalciteButton, CalciteDialog, CalciteNotice } from "@esri/calcite-components-react";
import { useEffect, useRef } from "react";

export type IdentityConfirmProps = Readonly<{
  identity: AwsIdentity | undefined;
  /** Account the user said they meant to scan; a mismatch blocks confirmation. */
  expectedAccountId?: string | undefined;
  onConfirm: (identity: AwsIdentity) => void;
  onCancel: () => void;
}>;

const IdentityConfirm = ({ identity, expectedAccountId, onConfirm, onCancel }: IdentityConfirmProps) => {
  const confirmButton = useRef<HTMLCalciteButtonElement>(null);
  const cancelButton = useRef<HTMLCalciteButtonElement>(null);
  const mismatch =
    identity !== undefined &&
    expectedAccountId !== undefined &&
    expectedAccountId !== "" &&
    expectedAccountId !== identity.accountId;

  useEffect(() => {
    if (identity !== undefined) {
      (mismatch ? cancelButton : confirmButton).current?.focus();
    }
  }, [identity, mismatch]);

  return (
    <CalciteDialog
      open={identity !== undefined}
      heading="Confirm AWS account"
      modal
      onCalciteDialogClose={onCancel}
    >
      {identity === undefined ? null : (
        <>
          <dl className="identity-details">
            <dt>Account ID</dt>
            <dd>{identity.accountId}</dd>
            {identity.alias === undefined ? null : (
              <>
                <dt>Account alias</dt>
                <dd>{identity.alias}</dd>
              </>
            )}
            <dt>Principal ARN</dt>
            <dd>{identity.principalArn}</dd>
            <dt>Partition</dt>
            <dd>{identity.partition}</dd>
          </dl>
          {mismatch ? (
            <CalciteNotice kind="danger" open role="alert">
              <span slot="message">
                This is not the account you entered ({expectedAccountId}). Check the profile or role.
              </span>
            </CalciteNotice>
          ) : null}
          <CalciteButton
            ref={confirmButton}
            slot="footer-end"
            disabled={mismatch}
            onClick={() => onConfirm(identity)}
          >
            Confirm account
          </CalciteButton>
          <CalciteButton ref={cancelButton} slot="footer-start" appearance="outline" onClick={onCancel}>
            Cancel
          </CalciteButton>
        </>
      )}
    </CalciteDialog>
  );
};

export default IdentityConfirm;
