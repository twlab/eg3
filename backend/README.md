# Optional AWS backend

A static mirror needs no AWS account. Leave `config.json` at `{}` to keep sessions in the browser. This AWS SAM stack offers guest sessions, sign-in, [Go Live](#go-live) and TinyURL shortening. All default to off. Sign-in and Go Live each require guest sessions. Guests can present on sites without accounts. Shortening is independent. Deploying the stack leaves the browser, Firebase and DNS unchanged.

## Upgrading for pangenome sessions

Upgrade an existing stack with its original deployment method before enabling online saves of [built-in graph comparisons](../docs/docs/use-the-browser/manage-sessions.md#save-a-pangenome-comparison). Earlier session handlers accept a save but discard the optional `pangenome` field. The updated guest and account handlers preserve the validated settings in the same snapshot as the tracks. No table migration or new resource is required. Verify by saving a Tube comparison and reopening it in a second browser. Local session JSON and full links work without the stack.

## Install through the AWS console

For a new HTTPS mirror at `/browser/`, use the [console guide](../docs/docs/aws-mirror.mdx) and [self-contained template](../docs/static/downloads/eg3-mirror.yaml). On GitHub use **Download raw file**. The template bundles the Lambda code and configures one mirror with guest saves and email sign-in. Start with a verified SES mailbox. The `BrowserConfig` output supplies the public site settings. No AWS CLI or local packaging is needed.

Use the SAM instructions below for custom deployments. Keep existing stacks on their original deployment path. The console template creates its own pool and stores. Its optional `RememberSignIn` switch uses the mirror origin for the [sign-in proxy](#optional-sign-in-across-reloads).

The console template defaults to `EmailAccess=TestOnly`. Only the verified sender and, optionally, one exact address in `SecondTestEmail` can register and receive codes. In the SES sandbox, verify the second address or its domain in the same region. Use [two separate browser profiles](../docs/docs/aws-mirror.mdx#test-with-a-second-account) to test sharing and Collaboration. Sign out of both and clear `SecondTestEmail` afterward. This restricts new codes without ending existing sign-ins. Set `EmailAccess=Public` only when ready for public sign-in.

Maintainers can regenerate the download from the repository root with `yarn package:mirror` after installing the locked dependencies. The generator uses the SAM resources and bundles the handlers as inline CommonJS for [CloudFormation](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-lambda-function-code.html). Run `node --test backend/test/*.test.mjs` and `sam validate --lint --template-file docs/static/downloads/eg3-mirror.yaml` before committing changes. Tests check the packaged code and reject a stale download.

## Routes and access

| Route | Purpose |
| --- | --- |
| `GET /health` | Public liveness check. The function has no storage permissions. |
| `POST /sessions` | Create a guest session from `session`. Returns `id`, `editToken`, `version` and `expiresAt`. |
| `GET /sessions/{id}` | Read the current `session`, `version` and `expiresAt`. |
| `PUT /sessions/{id}` | Replace the view using `session` and the current `version`. Returns the new version and original expiry. A stale version returns HTTP 409. |
| `GET /me/sessions`, `POST /me/sessions` | List the owner's saved views or create a private one from `session`. |
| `GET /me/sessions/{id}`, `PUT /me/sessions/{id}`, `DELETE /me/sessions/{id}` | Read, replace or delete an owned view. |
| `PUT /me/sessions/{id}/sharing` | Set `access` to `private`, `view` or `edit`. Every change revokes the old link. |
| `GET /shared/{id}`, `PUT /shared/{id}` | Read with an active view or edit link. Only edit links allow updates. |
| `POST /guest/live` | Start a guest presentation from `view` without an authorization header. Returns `id`, `viewerToken`, `presenterToken`, `version` and `expiresAt`. |
| `PUT /guest/live/{id}`, `DELETE /guest/live/{id}` | Send the guest presenter token as a bearer credential. Use the same update and end payloads as signed-in presenters. |
| `POST /live` | Start a signed-in presentation from `view`. Add `"collaboration": true` for shared track editing. Returns `id`, `viewerToken`, `version` and `expiresAt`. |
| `GET /live/{id}` | Read with the viewer token. Pass `?since=<version>` for HTTP 204 when unchanged. |
| `PUT /live/{id}`, `DELETE /live/{id}` | Send `view` and `version` to update a standard presentation. A PUT with only `version` checks in. DELETE with `version` ends the presentation. |
| `POST /live/{id}/collaboration` | Use a Cognito access token for [edit requests, permissions, status and individual changes](#shared-track-editing). |
| `POST /auth/session` | Exchange the initial Cognito refresh token for a rotated cookie and short-lived tokens. |
| `POST /auth/refresh`, `POST /auth/logout` | Refresh the sign-in or expire the cookie and attempt revocation. Send an empty JSON object. |
| `POST /short-links` | Shorten a full `?blob=` view on the caller's own browser site. The proxy rejects guest and account sharing links. |

All optional routes require an allowed `Origin`. Use a separate HTTPS API origin such as the API Gateway URL. Proxy only the optional [sign-in routes](#optional-sign-in-across-reloads) through the browser host. Browsers can omit this header on same-origin reads. Send JSON with `Content-Type: application/json` for writes.

Guest sessions require no account. The browser puts the ID and edit token in the link fragment `#session=<id>.<editToken>`. Both GET and PUT on an existing session require `Authorization: Bearer <editToken>`. Anyone with the link can read the track URLs and replace the saved view. Guests cannot delete the online session or revoke a link. The session request limit is 2 MiB. The `expiresAt` timestamp is in Unix seconds.

The `/me` routes require a Cognito access token in the bearer header. [API Gateway checks the JWT](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html) against the configured issuer, client and at least one accepted scope. The Lambda checks token type and uses the [immutable Cognito user ID](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html) (`sub`) for ownership. Email addresses can change. This service never links users by email. An email-code login and a Google login can represent different identities even if they display the same address. Use the original sign-in method to reopen saved views.

Owners receive the new `shareToken` once when creating or replacing a link. The browser builds `#shared=<id>.<shareToken>`. The `/shared` routes require that token in the bearer header. Recipients need no account. A view link permits copying the data and track URLs. Revoking it blocks future API access but cannot remove recipients' copies. Updates send `session` and `version`, sharing changes send `access` and `version`, and deletes send `version`. Stale writes return 409.

The TinyURL proxy accepts `{"url": "<full view link>"}` up to 256 KiB and returns `{"shortUrl": "<short link>"}`.

## Validate locally

Run `node --test backend/test/*.test.mjs` from the repository root after `yarn install --frozen-lockfile`. CI runs these tests without AWS credentials. Package the functions with a current [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) supporting Node.js 24.

```sh
cd backend
sam validate --lint
sam build
```

The functions use the [AWS SDK v3 supplied by Lambda](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html#nodejs-sdk-included). SAM copies the JavaScript without installing packages.

## Deploy a staging stack

Deployment creates billable resources. Use a staging profile with permission to deploy CloudFormation resources and create execution roles. Run these commands in `backend/` after the build.

```sh
export AWS_PROFILE=your-staging-profile
export AWS_REGION=us-east-1
aws sts get-caller-identity
sam deploy --guided --stack-name eg3-staging --region "$AWS_REGION" --capabilities CAPABILITY_IAM
```

Review the account and region. Keep rollback and change confirmation enabled. [Guided deployment](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-deploy.html) can create a managed S3 bucket for artifacts. Save SAM settings locally to repeat the deployment with `sam build && sam deploy`.

| Parameter | Staging choice |
| --- | --- |
| `AllowedOrigins` | Replace the official site defaults with your exact HTTPS origins, comma-separated, e.g. `https://browser.example.edu,https://mirror.example.edu`. Omit paths and trailing slashes. |
| `EnableSessions` | Set to `true` to publish the guest session routes. |
| `TinyUrlSecretArn` | Leave empty to disable shortening or provide the full ARN of an existing secret in this region. |
| `BrowserPath` | Match the mirror's path for shortened links, including both slashes. Defaults to `/browser/`. |

**TinyURL setup.** Revoke any token previously shipped in a frontend build. Generate a fresh token with [Create TinyURL permission](https://tinyurl.com/blog/create-tinyurl-links-google-sheets/). In [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/create_secret.html), choose **Other type of secret → Plaintext** and paste just the token, without JSON, quotes or a `Bearer` prefix. Use the default `aws/secretsmanager` key with the supplied role. [Customer-managed keys require additional decryption permission](https://docs.aws.amazon.com/secretsmanager/latest/apireference/API_GetSecretValue.html). Keep the token out of SAM parameters and public configuration. The Lambda caches the token for up to 60 seconds per instance.

### Optional account setup

Use a dedicated staging stack and trusted browser origins. Email codes work without Google. For the first deployment, configure the following settings and leave both Google parameters empty.

| Parameter | Staging choice |
| --- | --- |
| `EnableSessions`, `EnableAccounts` | Set both to `true`. This creates an Essentials user pool and a sparse `ByOwner` index on the session table. |
| `EnableAccountRoutes` | Leave at `true` to serve `/me`, `/shared` and signed-in Go Live routes when enabled. See the rollback procedure before disabling accounts. |
| `SessionOrigin` | Leave blank for in-memory sign-in or configure one [trusted browser host](#optional-sign-in-across-reloads). |
| `TestEmail` | For SAM, enter one exact inbox to limit registration and code delivery. The default is empty, which allows public sign-up when accounts are enabled. Keep the address out of committed parameter files. |
| `CognitoDomainPrefix` | Choose an [available prefix](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-assign-domain.html) such as `lab-eg3-staging-42`. Use lowercase letters, digits and interior hyphens. |
| `AdditionalSessionOrigin` | Leave blank unless a second trusted site uses the same pool and has its own HTTPS sign-in proxy. Requires `SessionOrigin`. |
| `BrowserCallbackUrls` | Replace the placeholder with the exact trusted browser URL including its path and trailing slash, e.g. `https://browser.example.edu/browser/`. List multiple URLs with commas. Include each origin in `AllowedOrigins`. |
| `SesIdentityArn`, `SesFromEmail` | Provide a [verified SES identity](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-email.html) ARN and a sender address covered by it. Use a supported SES region, preferably the stack region. |

Cognito may need permission to create its SES service-linked role (`iam:CreateServiceLinkedRole`). In the [SES sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html), verify the test recipients first. Request production access in the sending region before inviting the public. The browser uses the [passwordless sign-up API](https://docs.aws.amazon.com/cognito/latest/developerguide/signing-up-users-in-your-app.html) to register by email without collecting a password. Cognito confirms new users and handles subsequent email codes. Only trust mirrors you operate with the same security controls to receive sign-in callbacks.

**Opening registration after a test.** Verify email delivery, a private save and sign-out. Update the same SAM stack with `TestEmail` explicitly cleared. Omitting the parameter on an update can reuse its old value. Review the change set. For this change alone, expect a pool update without replacement and removal of the test function and its invoke permission. Keep the same pool, client and storage. Verify that both the pre-sign-up and custom-message triggers are gone. The test restriction does not end existing sessions or limit guest API access. The console installer uses `EmailAccess` and `SecondTestEmail` instead.

**Optional Google sign-in.** After deploying the pool, copy the `GoogleRedirectUri` output. [Create a Google OAuth web client](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-social-idp-google.html) and register that exact Cognito `/oauth2/idpresponse` URL as an authorized redirect. The browser's own callback stays in `BrowserCallbackUrls`. Set `GoogleClientId` to the web client ID. Store the client secret alone as plaintext in Secrets Manager in the stack region. Set `GoogleClientSecretArn` to its full ARN and redeploy with **both** Google parameters. CloudFormation needs permission to [read the secret](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/dynamic-references-secretsmanager.html). To rotate it, use a new secret ARN and update the stack. Changing the value under the old ARN alone does not refresh the Cognito provider.

The browser app client has no secret. It uses a [code exchange with PKCE](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html) for Google. Keep callback query strings, bearer headers, sign-in codes, links and request bodies out of web, proxy and application logs. Confirm the browser can open the sign-in popup and return to the original tab.

## Verify the deployment

Record the outputs `ApiUrl`, `HealthUrl`, `ProbeFunctionName`, `TableName` and `BucketName`. Use the same account, region and stack name, and substitute an allowed origin. These checks contact AWS.

```sh
stack=eg3-staging
stack_output() {
  aws cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}
curl --fail --include -H 'Origin: https://browser.example.edu' "$(stack_output HealthUrl)"

result=$(mktemp)
aws lambda invoke --function-name "$(stack_output ProbeFunctionName)" "$result"
cat "$result"
```

Expect HTTP 200, the configured origin in `Access-Control-Allow-Origin` and `{"status":"ok"}`. The [private Lambda invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html) requires `lambda:InvokeFunction`. Confirm the CLI reports no `FunctionError` and the result contains `{"status":"ok","dynamodb":"ok","s3":"ok","cleanup":"ok"}`. This probe uses separate test keys and permissions. Verify each enabled service in the browser too.

When upgrading an existing stack, wait until the [new index](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-dynamodb-table.html) reports `ACTIVE` before enabling the browser's account feature. The stack update can finish before index backfill.

```sh
aws dynamodb describe-table --table-name "$(stack_output TableName)" \
  --query "Table.GlobalSecondaryIndexes[?IndexName=='ByOwner'].IndexStatus" --output text
```

### Connect a staging browser

Publish `config.json` alongside `index.html` and reload. Use the HTTPS `ApiUrl` output and enable only the routes you deployed. The browser defaults to the API provider when a URL and remote sessions are enabled.

```json
{
  "apiUrl": "https://api.example.edu",
  "sessionProvider": "api",
  "features": { "remoteSessions": true, "tinyUrl": true }
}
```

To add accounts, use the `CognitoIssuer`, `CognitoDomain` and `CognitoClientId` outputs in the corresponding fields. Here is an email-only example. Set `google` to `true` only after successfully adding the Google provider. You can also enable `tinyUrl` in the same features object. All values in this file are public.

```json
{
  "apiUrl": "https://api.example.edu",
  "sessionProvider": "api",
  "features": { "remoteSessions": true, "accounts": true },
  "accounts": {
    "issuer": "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Example",
    "domain": "https://lab-eg3-staging-42.auth.us-east-1.amazoncognito.com",
    "clientId": "exampleclientid",
    "google": false
  }
}
```

### Go Live

Both deployment paths default to `EnableLive=false`. Set `EnableSessions=true` and `EnableLive=true` for a SAM deployment. The guest-only stack outputs a ready-to-use `BrowserConfig` without requiring an email sender or Cognito. If you already use accounts, keep your account settings and add `"goLive": true` to the existing `features` object. The [console package](../docs/docs/aws-mirror.mdx#optional-changes-later) sets `features.goLive` in `BrowserConfig` from `EnableLive`. Publish the updated configuration after deployment.

A guest presenter receives a private write key once. The Browser keeps it in the original tab's memory for updates and deletion. A signed-in presenter uses a Cognito access token on separate routes. A failed sign-in request never falls back to guest creation.

The Browser puts the read-only key in `#live=<id>.<viewerToken>`. Viewers send `Authorization: Bearer <viewerToken>` and need no account. Treat the link as sensitive. Anyone with it can read the latest region, visible highlights and approved track details, including file and index URLs. A stale write returns HTTP 409. An ended or expired presentation returns HTTP 404.

DynamoDB stores the guest presenter token hash or signed-in presenter ID, viewer token hash, version, expiry and latest compressed view under a separate `live#` key. The view limit is 240 KiB of uncompressed JSON. The live function has no S3 access. Ending deletes the item. The API also enforces two deadlines on every read and write. The absolute deadline (`expiresAt`) is four hours from creation. The connection deadline (`idleExpiresAt`) is 30 minutes after the last successful presenter update or check-in. DynamoDB uses the absolute deadline for TTL cleanup.

The presenter tab sends a version-only PUT after five minutes without an update. In collaboration mode the host checks in every five minutes. This renews the connection deadline without changing the snapshot or advancing the version. Viewers can keep polling with the same version. Viewer activity never extends either deadline.

Test [Apps → Go Live](../docs/docs/use-the-browser/share-settings-help.md#go-live) as a guest with a public track and a second window for the viewer. Change regions, pause and resume following, then end the presentation and verify that reopening the original link fails. Signing out or closing the tab cannot guarantee revocation.

#### Shared track editing

Update the existing stack before publishing the new browser. Collaboration requires Go Live and [accounts](#optional-account-setup) with `EnableAccountRoutes=true`. Enable `features.goLive` and `features.accounts` in the browser. Console mirrors already include account routes. Test editor approval and revocation with two distinct accounts. Console mirrors can use `SecondTestEmail` in test mode.

Start **Collaboration** by adding `"collaboration": true` to a signed-in `POST /live` request. Initial track IDs must be unique positive integers. The read-only viewer response includes `collaboration: true` and omits participant details.

Send one JSON action per `POST /live/{id}/collaboration` with a Cognito access token in the bearer header. For example, `{"action":"settings","id":3,"version":7,"changes":{"flip":true}}` flips track 3 at version 7.

| Action | Who and what to send |
| --- | --- |
| `request` | A signed-in viewer supplies `viewerToken` and a display `name` of up to 40 characters without an email address or URL. Up to 12 pending and approved participants combined can join, excluding the host. |
| `status` | The host, editor or pending applicant can poll. Pass optional `since` equal to the current version to omit the unchanged view. |
| `approve`, `remove` | The host supplies the participant’s eight-character request `id`. Removing a participant declines a request or revokes editing. |
| `leave` | An editor or applicant can drop their own access or request. |
| `navigate` | The host supplies `viewRegion`. |
| `add` | The host or editor sends a `track` with `name` (up to 120 characters), `type`, `url` and optional `indexUrl`. The server assigns a stable numeric ID. |
| `settings` | The host or editor supplies the track `id` and `changes` containing `label` (up to 120 characters), `color` (`#RRGGBB`), `height` (integer 5–1,000), `flip` (boolean) or a supported `displayMode`. |
| `move`, `delete` | The host or editor supplies the track `id`. For moves, set `before` to another track ID or `null` for the end. |

Include the current `version` for navigation and track changes. Each successful change advances the version. On HTTP 409, fetch `status` and check for conflicting edits before retrying. Only the host’s track edits, navigation and check-ins renew the connection deadline. The host retains `PUT /live/{id}` for check-ins and `DELETE /live/{id}` to end the room. Whole-view replacements are disabled.

Successful responses include `role`, `version` and `expiresAt`. Host responses include `participants` with self-reported names, request codes and roles. Verify each code directly before approving. Editors and pending applicants receive only their own `self` entry. The room stores a hash of each applicant’s Cognito ID alongside that entry. **Revoke** stops editing but leaves viewer links and saved copies intact. **Save to My Sessions** creates a separate private copy.

Only share public HTTPS files and indexes without credentials, query strings or fragments. Supported additions are `bigwig`, `bed`, `bedgraph`, `bigbed`, `vcf` and `bam`. Everyone with the link can see added URLs, and their browsers contact the file hosts directly.

### Optional sign-in across reloads

The default sign-in lasts for the current page. A site that controls its own HTTPS origin can enable sign-in across refreshes and new tabs for up to 24 hours. Static mirrors can skip these steps.

1. Set `SessionOrigin` to one HTTPS origin already in `AllowedOrigins`, for example `https://browser.example.edu`. For two sites on one SAM stack, keep that value and set `AdditionalSessionOrigin` to the second HTTPS origin. Both must be in `AllowedOrigins`. The console installer supports one site. Deploy with accounts and account routes enabled. Keep `apiUrl` pointed at the separate API Gateway origin for account and session data.
2. On each browser host, reverse proxy exactly `POST /auth/session`, `POST /auth/refresh` and `POST /auth/logout` to the same paths on the stack's HTTPS API. These paths start at the host root even when the application lives at `/browser/`. Send the original JSON body, `Origin`, `Content-Type`, `Sec-Fetch-Site` when present and only the `__Host-eg3-refresh` cookie. Use the API hostname for the upstream Host header. Return the original status, JSON body and `Set-Cookie` header unchanged. Reject requests with an Origin other than that host’s own HTTPS origin. Never synthesize a trusted Origin header.
3. Disable caching, redirects, response rewriting and request or response logging for these paths, including at any CDN. The cookie applies to the entire host. Use a dedicated trusted host, omit cookie logging and strip this cookie before forwarding other requests, including static assets. Never share this origin with untrusted content.
4. On each host, check that a same-origin JSON POST of `{}` to `/auth/refresh` without a cookie returns 401 with `Cache-Control: no-store`. A request with another origin must be rejected. Then set `"persistSignIn": true` inside the existing `accounts` object in `config.json`. Leave this off until the proxy is in place.
5. Sign in, save a private view, zoom and reload. Verify the zoom remains and **Update online** updates the original view. Open another tab, sign out and verify that both tabs return to guest controls. Each host has its own cookie. Users sign in separately on each site, and both sites show the same saved sessions for the account.

To roll back the second site alone, disable `persistSignIn` there, clear only `AdditionalSessionOrigin` on the stack and remove that site’s proxy rules. To disable persistent sign-in everywhere, turn it off on both sites before clearing both origin parameters and removing the proxy rules. This leaves the account pool and saved sessions intact.

The browser exchanges the initial refresh token for a rotated `Secure`, `HttpOnly`, `SameSite=Strict` cookie. Subsequent refreshes rotate the cookie without extending the original deadline. Access and ID tokens stay in memory. A timestamp in local storage signals login changes between tabs. Tab storage keeps the active ID and owned view metadata, including the owner ID and the last version actually opened or saved. It contains no refresh tokens, access tokens or sharing keys. Sign-out clears the marker immediately and requests cookie removal and token revocation. An offline sign-out cannot confirm server revocation.

### Browser staging checks

1. With public test data, click **Save online** and **Copy session link**. Note the expiry time.
2. Open that link in another browser, change the region and click **Update online**. Confirm the expiry time stays the same.
3. In the original browser, try **Update online**. Check that the conflict message offers **Open latest version** and that it opens the changed region in another local copy. Use **Save a new copy online** to verify that a separate session gets a different link.
4. Test **Share → Create TinyURL** on a public site. This sends the full view including track URLs to TinyURL. Never use sensitive data, private URLs or credentials for this check.
5. Sign in by email with a new test address. Save a private session. Sign out, sign in with another test account in a fresh browser profile and verify that its **My sessions** list excludes the first account's view. Repeat with Google if enabled.
6. Sign in with the original method and reopen the private session. Create a view link. Check in a signed-out browser that it opens but cannot update the online view. Create an edit link, verify the old link stops working, then update through the new link. Confirm that the collaborator's update preserves the expiry.
7. As owner, reopen the latest version, save a change and verify the new expiry. Choose **Make private**, check that the edit link fails and test deletion. Signing out leaves local copies in that browser. Use separate profiles on shared devices.

For existing [Firebase deployments](../docs/docs/installation.md#existing-firebase-deployments), keep the current provider until AWS saves are verified. The [optional read-only transition](../docs/docs/installation.md#read-old-links-after-switching-to-aws) uses a direct browser request for an old bundle link or ID. Only an explicit online save sends a new copy to the API. No migration job or new AWS resources are required.

## Limits and retention

CORS limits browser access. [Non-browser clients can supply an arbitrary origin](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#cors). Guest creation, link access and shortening need no account. API Gateway quotas do not cover direct Cognito sign-up or email requests. Monitor [Cognito usage](https://aws.amazon.com/cognito/pricing/), [SES delivery costs](https://aws.amazon.com/ses/pricing/), Secrets Manager and DynamoDB index capacity. Daily quotas do not limit read traffic. Use budget alerts and monitor data transfer, API requests, errors and throttles. The default gateway target is 5 requests per second with a burst of 10. The live viewer GET route targets 25 per second with a burst of 50. The collaboration POST route targets 15 per second with a burst of 30 across all rooms. [Gateway throttling is best effort](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html).

Daily quotas count POST and PUT attempts, including failures after the quota check. Go Live counts only POST attempts to start presentations. All origins on a stack share each service's limits. IP counters use a daily hash of the source address, so users on a shared network can share a limit. Counters reset at midnight UTC. Exceeding a limit normally returns HTTP 429.

Even at the stack or IP daily save limit, a signed-in owner can use **Make private** to revoke an active sharing link with the current session version. New links, edits and repeat revocations remain subject to the limit. API Gateway throttling still applies.

| Service | Stack total | Per IP |
| --- | --- | --- |
| Guest saves and updates | `SessionDailyLimit` 1000 | `SessionIpDailyLimit` 50 |
| Account saves and updates, including sharing changes (separate counters) | `SessionDailyLimit` 1000 | `SessionIpDailyLimit` 50 |
| Shortening | `ShortLinkDailyLimit` 250 | `ShortLinkIpDailyLimit` 15 |
| Guest Go Live starts | 500 | 10 |
| Signed-in Go Live starts | 1000 | 20 |

Active viewers poll about every two seconds and back off to a maximum interval of 15 seconds after transient failures. Pausing stops viewer reads. Collaboration hosts and editors poll status every 2.5 seconds. Pending requests also poll for approval. Each poll incurs API Gateway, Lambda and DynamoDB usage even if the view stays unchanged. Only starts count against daily Go Live quotas. Gateway throttles and daily quotas do not cap spending.

DynamoDB stores token hashes, metadata and the account owner ID where applicable. S3 stores compressed snapshots in a private encrypted bucket. Function logs expire after 14 days.

Access and ID tokens last 60 minutes. [Refresh token rotation](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html) has a fixed 24-hour window with five seconds of retry grace. The default mode holds all tokens in memory. Sites with the sign-in proxy keep the rotated refresh token in an HttpOnly cookie. [Token revocation](https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html) cannot guarantee immediate invalidation at a JWT verifier. Treat copied access tokens as valid until they expire.

Guest sessions expire 90 days after creation. Owned sessions expire 365 days after the last owner save. Sharing changes and collaborator edits preserve the existing expiry. Physical cleanup can take longer. [DynamoDB TTL](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) removes expired records asynchronously. Updates attempt to remove superseded objects immediately. Remaining objects under `sessions/` qualify for [S3 lifecycle expiration](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-expire-general-considerations.html) 91 days after each object was written. Objects in `owned/` qualify after 366 days. Session expiry does not delete the Cognito account. Abandoned probe records have a one-hour TTL and `probe/` objects expire after one day.

## Rollback and retirement

Publish `{}` to hide remote controls, or set `features.accounts` to `false` to hide sign-in. Guest presentations remain available if `features.goLive` is enabled. The APIs remain reachable. To retire only Go Live, end active presentations, disable `features.goLive` and update the same stack with `EnableLive=false`. This removes the live routes but leaves saved sessions and accounts intact. To pause signed-in routes on a SAM stack, end signed-in presentations and collaborations before redeploying with `EnableAccountRoutes=false`. This also disables `/me` and `/shared`. Guest presentations can stay enabled. Keep `EnableAccounts=true` and `EnableSessions=true` so that the pool, client, domain, index and guest routes remain. Sign-in and email requests to Cognito remain possible. An empty `TinyUrlSecretArn` disables shortening.

**Preserve the original user pool.** Disabling `EnableAccounts`, deleting the stack or deploying a pre-account template can remove the app client and domain. The pool is retained, but re-enabling accounts creates another pool with different subject IDs. Users could lose access to existing sessions. Review the change set and roll back code with a compatible template for the same stack. A guest-only deployment can unpublish guest sessions with `EnableLive=false` and `EnableSessions=false`.

Record outputs before removing a stack. The table, bucket and TLS policy are [retained after deletion or replacement](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html). Recreating the stack creates new stores. Inventory the retained pool, data stores, SAM artifacts, SES identities and separately managed secrets. Plan retirement with access, retention and ongoing costs in mind.
