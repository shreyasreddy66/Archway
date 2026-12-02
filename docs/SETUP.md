# Local setup: running the app against a real AWS account

Tested on Windows with PowerShell. The app is read-only and only talks to AWS
service endpoints. Never put real keys in this repo (it is under OneDrive and
could sync), in chat, or in screenshots.

## 1. Prerequisites

- Node 22 or newer: `node --version`
- npm
- AWS CLI (used only to set up and check the profile)
- Credentials for a **non-production, read-only** principal. The policy the
  app needs is `backend/policies/least-privilege.json`; AWS managed
  `ReadOnlyAccess` also works. IAM Identity Center (SSO) profiles are not
  supported in v1; use static keys, `credential_process`, or temporary keys.

## 2. Create an AWS profile

```powershell
aws configure --profile myprofile
```

`aws configure` asks four questions, **in this order**:

1. AWS Access Key ID
2. AWS Secret Access Key
3. Default region name (for example `us-west-2`; use `us-gov-west-1` for
   GovCloud)
4. Default output format (`json`, or leave blank)

If an answer lands in the wrong field you will see errors such as
`Unknown output type: us-west-2`. Fix a single field with:

```powershell
aws configure set region us-west-2 --profile myprofile
aws configure set output json --profile myprofile
```

Temporary keys (access key ID starts with `ASIA`) also need a session token,
and they expire:

```powershell
aws configure set aws_session_token "<token>" --profile myprofile
```

## 3. Verify the profile outside the app

```powershell
aws configure list --profile myprofile
aws sts get-caller-identity --profile myprofile
```

`configure list` should show a masked access key, a masked secret key, and the
region. `get-caller-identity` should print the account ID, user ID, and ARN. If
this fails, the app will fail too; fix it here first.

## 4. Clear leftover AWS environment variables (important)

If any of `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, or
`AWS_SESSION_TOKEN` is set, the app uses **only** those and ignores the
profile (`backend/src/aws/credentials.ts`). A partial set causes
"Unable to confirm the AWS identity", and the app shows "Using environment
credentials" with the Profile dropdown greyed out.

```powershell
Remove-Item Env:AWS_ACCESS_KEY_ID -ErrorAction SilentlyContinue
Remove-Item Env:AWS_SECRET_ACCESS_KEY -ErrorAction SilentlyContinue
Remove-Item Env:AWS_SESSION_TOKEN -ErrorAction SilentlyContinue
```

If you ever saved them permanently, remove those too:

```powershell
[Environment]::SetEnvironmentVariable("AWS_ACCESS_KEY_ID", $null, "User")
[Environment]::SetEnvironmentVariable("AWS_SECRET_ACCESS_KEY", $null, "User")
[Environment]::SetEnvironmentVariable("AWS_SESSION_TOKEN", $null, "User")
```

The backend reads the environment once at launch, so restart the app after
changing variables.

## 5. Install and start

From the repo root:

```powershell
npm install
npm start
```

`npm start` builds anything stale, starts the backend on `127.0.0.1` at a
random port, and opens the browser at a one-time bootstrap URL.

## 6. Use the app

1. **Account:** choose `myprofile` in the Profile dropdown. Leave "Region for
   identity check" on a region in the same partition as the account (for
   example `us-west-2` for commercial AWS). Role ARN and External ID are
   optional and only needed to assume a role.
2. Press **Check identity**. Confirm the account ID, alias, and ARN are the
   intended account, then press **Confirm account**.
3. Pick regions (start with one) and press **Scan**. Results are cached in
   `~/.aws-diagrammer/cache/`.
4. **Rules file:** the bundled `config/tag-rules.example.yaml` is used until
   you add your own under `~/.aws-diagrammer/rules/`. Sub-system filtering
   needs resources tagged `<tagPrefix>.Subsystem` (default prefix `EGIS`).
5. Try the Sub-system picker, Unassigned, the tag overlay, and **Export view**.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| "Unable to confirm the AWS identity" | The app hides the real error on purpose. Run `aws sts get-caller-identity --profile myprofile` to see it. Also check step 4 (leftover environment variables). |
| "Using environment credentials" notice, Profile dropdown greyed out | Environment variables are set. See step 4, then restart. |
| `Unknown output type: <region>` | `aws configure` answers were shifted. See step 2. |
| `InvalidClientTokenId` | Wrong or deactivated access key, or a key from a different partition. |
| `SignatureDoesNotMatch` | Wrong secret key, or stray spaces or quotes. |
| `ExpiredToken` or invalid token | Temporary (`ASIA...`) keys: add or refresh the session token. |
| Timeout or hang | Proxy, VPN, or endpoint issue. GovCloud and isolated partitions may need `~/.aws-diagrammer/endpoints.yaml`; `AWS_CA_BUNDLE` and `AWS_USE_FIPS_ENDPOINT` are honored. |
| Coverage banner after a scan | Some services or regions were denied or failed. Expected with limited permissions; the same note is stamped into exports. |

## Notes

- Keep credentials out of the repo. Profiles live in `~/.aws/`, outside it.
- Use a read-only principal on a non-production account for first tests.
- Environment variables set with `$env:` last only for that PowerShell window.
