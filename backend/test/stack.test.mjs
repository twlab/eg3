import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "js-yaml";
import { handler } from "../health/index.mjs";

const template = load(readFileSync(new URL("../template.yaml", import.meta.url), "utf8"));
const { Resources: resources } = template;
const ofType = (type) => Object.values(resources).filter((r) => r.Type === type);

test("the only public route is a constant health response", async () => {
  const response = await handler({ body: "private", rawQueryString: "bundle=secret" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(response.body), { status: "ok" });

  const routes = ofType("AWS::ApiGatewayV2::Route");
  assert.deepEqual(
    routes.map((route) => route.Properties.RouteKey),
    ["GET /health"],
  );
  assert.equal(
    resources.HealthRoute.Properties.Target["Fn::Sub"],
    "integrations/${HealthIntegration}",
  );
  assert.deepEqual(resources.HealthIntegration.Properties.IntegrationUri, {
    "Fn::GetAtt": ["HealthFunction", "Arn"],
  });
  assert.equal(ofType("AWS::Lambda::Url").length, 0);
  for (const fn of ofType("AWS::Serverless::Function")) {
    assert.equal(fn.Properties.Events, undefined);
    assert.equal(fn.Properties.FunctionUrlConfig, undefined);
  }
  const permissions = ofType("AWS::Lambda::Permission");
  assert.equal(permissions.length, 1);
  const permission = permissions[0].Properties;
  assert.equal(permission.FunctionName.Ref, "HealthFunction");
  assert.equal(permission.Principal, "apigateway.amazonaws.com");
  assert.equal(
    permission.SourceArn["Fn::Sub"],
    "arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${BrowserApi}/*/GET/health",
  );
});

test("CORS is limited to explicit HTTPS origins and throttling is enabled", () => {
  const { AllowedPattern, Default } = template.Parameters.AllowedOrigins;
  const origin = new RegExp(`^${AllowedPattern}$`);
  for (const value of Default.split(",")) assert.match(value, origin);
  for (const value of ["*", "https://*", "http://example.org", "https://example.org/browser/"]) {
    assert.doesNotMatch(value, origin);
  }
  const cors = resources.BrowserApi.Properties.CorsConfiguration;
  assert.equal(cors.AllowOrigins.Ref, "AllowedOrigins");
  assert.deepEqual(cors.AllowMethods, ["GET"]);
  const settings = resources.ApiStage.Properties.DefaultRouteSettings;
  assert.ok(settings.ThrottlingRateLimit > 0 && settings.ThrottlingBurstLimit > 0);
});

test("the health role cannot access storage and the probe role is prefix-scoped", () => {
  function statements(name) {
    const [role] = resources[name].Properties.Role["Fn::GetAtt"];
    const { ManagedPolicyArns, Policies } = resources[role].Properties;
    assert.equal(ManagedPolicyArns, undefined);
    return Policies.flatMap((p) => p.PolicyDocument.Statement);
  }
  const logs = {
    Effect: "Allow",
    Action: ["logs:CreateLogStream", "logs:PutLogEvents"],
    Resource: { "Fn::GetAtt": ["FunctionLogs", "Arn"] },
  };
  assert.deepEqual(statements("HealthFunction"), [logs]);
  const [probeLogs, table, objects, ...extra] = statements("StorageProbe");
  assert.deepEqual(extra, []);
  assert.deepEqual(probeLogs, logs);
  assert.deepEqual(table.Action, ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:DeleteItem"]);
  assert.deepEqual(table.Resource["Fn::GetAtt"], ["SessionTable", "Arn"]);
  assert.deepEqual(table.Condition, {
    "ForAllValues:StringLike": { "dynamodb:LeadingKeys": ["probe#*"] },
    Null: { "dynamodb:LeadingKeys": "false" },
  });
  assert.deepEqual(objects.Action, ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]);
  assert.equal(objects.Resource["Fn::Sub"], "${SessionBucket.Arn}/probe/*");
});

test("private stores are retained and abandoned probe data expires", () => {
  for (const store of [
    resources.SessionBucket,
    resources.SessionTable,
    resources.RequireBucketTLS,
  ]) {
    assert.equal(store.DeletionPolicy, "RetainExceptOnCreate");
    assert.equal(store.UpdateReplacePolicy, "Retain");
  }
  const table = resources.SessionTable.Properties;
  assert.equal(table.BillingMode, "PAY_PER_REQUEST");
  assert.deepEqual(table.TimeToLiveSpecification, { AttributeName: "expiresAt", Enabled: true });
  const bucket = resources.SessionBucket.Properties;
  assert.deepEqual(bucket.PublicAccessBlockConfiguration, {
    BlockPublicAcls: true,
    IgnorePublicAcls: true,
    BlockPublicPolicy: true,
    RestrictPublicBuckets: true,
  });
  assert.equal(bucket.OwnershipControls.Rules[0].ObjectOwnership, "BucketOwnerEnforced");
  assert.equal(
    bucket.BucketEncryption.ServerSideEncryptionConfiguration[0].ServerSideEncryptionByDefault
      .SSEAlgorithm,
    "AES256",
  );
  assert.equal(bucket.CorsConfiguration, undefined);
  const [tls] = resources.RequireBucketTLS.Properties.PolicyDocument.Statement;
  assert.equal(tls.Effect, "Deny");
  assert.equal(tls.Condition.Bool["aws:SecureTransport"], "false");
  const rules = bucket.LifecycleConfiguration.Rules;
  assert.equal(rules.length, 1);
  assert.equal(rules[0].Prefix, "probe/");
  assert.equal(rules[0].Status, "Enabled");
  assert.equal(rules[0].ExpirationInDays, 1);
});
