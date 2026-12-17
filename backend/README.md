# Optional AWS backend

The browser runs without AWS. Keep `eg-browser/public/config.json` at `{}` for a static mirror. Deploy this stack only to prepare an independent backend or test a future upgrade. It needs no VM, VPC, database password or inbound connection to a university server.

## What this stack does

| Component | Access and purpose |
| --- | --- |
| API Gateway HTTP API | The only application route is `GET /health`. It returns `{"status":"ok"}`. |
| Health Lambda | Writes logs and has no storage access. A health response verifies routing and Lambda execution only. |
| Storage probe Lambda | An operator with `lambda:InvokeFunction` invokes it directly. It accepts no resource names or data from callers. |
| DynamoDB | On-demand table with string keys `pk` and `sk` for metadata and a numeric `expiresAt` in Unix seconds. The probe can access only partition keys starting with `probe#`. |
| S3 | Private bucket for compressed JSON. Public access and ACLs are blocked, TLS is required, and default encryption is SSE-S3. The probe can access only `probe/`. |

This release has no public session, TinyURL or Go Live routes. **Do not enable browser features against this API yet.** Existing sites can continue using the [Firebase compatibility settings](../docs/docs/installation.md#existing-firebase-deployments). Deploying this stack does not change Firebase, DNS, or the browser.

## Validate locally

Run the offline tests from the repository root after the usual `yarn install --frozen-lockfile`. CI runs these checks without AWS credentials.

```sh
node --test backend/test/*.test.mjs
```

To check and package the stack, use a current [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) with Node.js 24 runtime support.

```sh
cd backend
sam validate --lint
sam build
```

The two function folders contain only JavaScript. SAM copies them without a package install. The probe uses the [AWS SDK v3 supplied by the Lambda runtime](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html#nodejs-sdk-included). Its minor version can vary by region.

## Deploy a staging stack

This step creates billable resources in your AWS account. Use a staging profile with permission to deploy CloudFormation resources and create the two execution roles. Review the account, region and proposed changes first. Run the following in `backend/` after the build.

```sh
export AWS_PROFILE=your-staging-profile
export AWS_REGION=us-east-1
aws sts get-caller-identity
sam deploy --guided --stack-name eg3-staging --region "$AWS_REGION" --capabilities CAPABILITY_IAM
```

- For `AllowedOrigins`, enter your own browser origins separated by commas, such as `https://browser.example.edu,https://mirror.example.edu`. Omit paths and trailing slashes. The defaults cover the two official sites.
- Keep change confirmation and rollback enabled. The health route is intentionally public. Only approve the expected resources in the intended account. The [guided deployment](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-deploy.html) can also create a managed S3 bucket for deployment artifacts.
- Save the SAM settings locally to repeat the deployment with `sam build && sam deploy`. The generated `samconfig.toml` and build directory are ignored by Git.
- Record the stack outputs. `ApiUrl` is the base URL, `HealthUrl` is the health endpoint, and `ProbeFunctionName`, `TableName` and `BucketName` identify this stack's resources.

CORS controls which browser origins can read cross-origin responses. Anyone can call the health endpoint outside a browser. The API stage targets 5 requests per second with a burst of 10. [API Gateway throttling is best effort](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html). Set a budget alert and monitor API requests, Lambda errors and throttles. Lambda logs expire after 14 days. The handlers do not log request bodies.

## Verify the deployment

These commands contact AWS. Use the same profile, region and stack name as above. Replace the example origin with one configured for the stack.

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

Expect HTTP 200, the configured origin in `Access-Control-Allow-Origin`, and `{"status":"ok"}`. For the [direct Lambda invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html), check that the CLI reports no `FunctionError` and that the result contains `{"status":"ok","dynamodb":"ok","s3":"ok","cleanup":"ok"}`.

The probe generates a unique test snapshot, writes it to S3, writes the pointer to DynamoDB, reads both back, compares the content and attempts cleanup. On failure, the error names the failed step. Check the function role and resource policies before retrying. Orphaned test items have a one-hour TTL and objects under `probe/` have a one-day expiration rule. Both [DynamoDB TTL](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) and [S3 expiration](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-expire-general-considerations.html) run asynchronously. Future session endpoints must enforce expiry on reads.

## Rollback and retirement

For an update, review replacements carefully. To roll back a software change, build and deploy the previous revision to the same stack. The browser stays independent.

Before deleting a staging stack, record its outputs. The table, bucket and TLS policy are [retained after stack deletion or replacement](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html). A failed initial creation can roll back empty resources. A new stack with the same name creates new stores. Check retained resources and SAM artifacts separately for data and ongoing costs before deciding whether to remove them.
