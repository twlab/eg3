# Optional AWS backend

A static mirror needs no AWS account. Leave `config.json` at `{}` to keep sessions in the browser. This AWS SAM stack offers guest sessions and TinyURL shortening independently. Both features default to off. Deploying the stack leaves the browser, Firebase and DNS unchanged. Go Live is a separate feature.

## Routes and access

| Route | Purpose |
| --- | --- |
| `GET /health` | Public liveness check. The function has no storage permissions. |
| `POST /sessions` | Create a guest session from `session`. Returns `id`, `editToken`, `version` and `expiresAt`. |
| `GET /sessions/{id}` | Read the current `session`, `version` and `expiresAt`. |
| `PUT /sessions/{id}` | Replace the view using `session` and the current `version`. Returns the new version and original expiry. A stale version returns HTTP 409. |
| `POST /short-links` | Shorten a full `?blob=` view on the caller's own browser site. The proxy rejects guest session links. |

All optional routes require an allowed `Origin`. Host the API on a separate HTTPS origin (such as the API Gateway URL). Browsers can omit this header on same-origin reads. Send JSON with `Content-Type: application/json` for writes.

Guest sessions require no account. The browser puts the ID and edit token in the link fragment `#session=<id>.<editToken>`. Both GET and PUT on an existing session require `Authorization: Bearer <editToken>`. Anyone with the link can read the track URLs and replace the saved view. Guests cannot delete the online session or revoke a link. The session request limit is 2 MiB. The `expiresAt` timestamp is in Unix seconds.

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
| `EnableSessions` | Set to `true` to publish the session routes. |
| `TinyUrlSecretArn` | Leave empty to disable shortening or provide the full ARN of an existing secret in this region. |
| `BrowserPath` | Match the mirror's path for shortened links, including both slashes. Defaults to `/browser/`. |

**TinyURL setup.** Revoke any token previously shipped in a frontend build. Generate a fresh token with [Create TinyURL permission](https://tinyurl.com/blog/create-tinyurl-links-google-sheets/). In [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/create_secret.html), choose **Other type of secret → Plaintext** and paste just the token, without JSON, quotes or a `Bearer` prefix. Use the default `aws/secretsmanager` key with the supplied role. [Customer-managed keys require additional decryption permission](https://docs.aws.amazon.com/secretsmanager/latest/apireference/API_GetSecretValue.html). Keep the token out of SAM parameters and public configuration. The Lambda caches the token for up to 60 seconds per instance.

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

### Connect a staging browser

Publish `config.json` alongside `index.html` and reload. Use the HTTPS `ApiUrl` output and enable only the routes you deployed. The browser defaults to the API provider when a URL and remote sessions are enabled.

```json
{
  "apiUrl": "https://api.example.edu",
  "sessionProvider": "api",
  "features": { "remoteSessions": true, "tinyUrl": true }
}
```

1. With public test data, click **Save online** and **Copy session link**. Note the expiry time.
2. Open that link in another browser, change the region and click **Update online**. Confirm the expiry time stays the same.
3. In the original browser, try **Update online**. Check that the conflict message offers **Open latest version** and that it opens the changed region in another local copy. Use **Save a new copy online** to verify that a separate session gets a different link.
4. Test **Share → Create TinyURL** on a public site. This sends the full view including track URLs to TinyURL. Never use sensitive data, private URLs or credentials for this check.

For legacy bundles, explicitly select [Firebase](../docs/docs/installation.md#existing-firebase-deployments). The browser uses one session provider per deployment. Switching providers does not migrate data.

## Limits and retention

CORS limits browser access. [Non-browser clients can supply an arbitrary origin](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#cors). Session creation and shortening are anonymous. Daily quotas do not limit read traffic. Use budget alerts and monitor data transfer, API requests, errors and throttles. The shared stage targets 5 requests per second with a burst of 10. [Gateway throttling is best effort](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html).

Daily quotas count POST and PUT attempts, including failures after the quota check. All origins on a stack share each service's limits. IP counters use a daily hash of the source address, so users on a shared network can share a limit. Counters reset at midnight UTC. Exceeding a limit returns HTTP 429.

| Service | Stack total | Per IP |
| --- | --- | --- |
| Session saves and updates | `SessionDailyLimit` 1000 | `SessionIpDailyLimit` 50 |
| Shortening | `ShortLinkDailyLimit` 250 | `ShortLinkIpDailyLimit` 15 |

DynamoDB stores edit token hashes and metadata. S3 stores compressed snapshots in a private encrypted bucket. Keep tokens, links and request bodies out of logs. Function logs expire after 14 days.

The API denies access 90 days after creation. Updates keep the original expiry. Physical cleanup can take longer. [DynamoDB TTL](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) removes expired records asynchronously. Updates attempt to remove superseded objects immediately. Remaining objects under `sessions/` qualify for [S3 lifecycle expiration](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-expire-general-considerations.html) 91 days after each object was written. Abandoned probe records have a one-hour TTL and `probe/` objects expire after one day.

## Rollback and retirement

Restore the previous browser configuration or publish `{}` to disable remote controls. The API remains reachable until you redeploy with `EnableSessions=false` and an empty `TinyUrlSecretArn`. For a software rollback, rebuild and deploy the previous revision to the same stack. Review replacements before confirming.

Record outputs before removing a stack. The table, bucket and TLS policy are [retained after deletion or replacement](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html). Recreating the stack creates new stores. Review retained data, SAM artifacts and the separately managed secret for ongoing costs.
