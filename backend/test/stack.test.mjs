import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "js-yaml";
import { handler } from "../health/index.mjs";

const template = load(readFileSync(new URL("../template.yaml", import.meta.url), "utf8"));
const { Resources: resources } = template;
const ofType = (type) => Object.values(resources).filter((r) => r.Type === type);

test("both services are opt-in and the health response stays public", async () => {
  const response = await handler({ body: "private", rawQueryString: "bundle=secret" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(response.body), { status: "ok" });
  assert.equal(template.Parameters.EnableSessions.Default, "false");
  assert.equal(template.Parameters.TinyUrlSecretArn.Default, "");
  assert.deepEqual(template.Conditions.SessionsEnabled, {
    "Fn::Equals": [{ Ref: "EnableSessions" }, "true"],
  });
  assert.deepEqual(template.Conditions.ShortLinksEnabled, {
    "Fn::Not": [{ "Fn::Equals": [{ Ref: "TinyUrlSecretArn" }, ""] }],
  });
  const secret = new RegExp(template.Parameters.TinyUrlSecretArn.AllowedPattern);
  const arn = "arn:aws:secretsmanager:us-east-1:123456789012:secret:browser/tinyurl-abcdef";
  assert.match(arn, secret);
  assert.match("", secret);
  for (const invalid of [
    "raw-token",
    "*",
    arn.replace("tinyurl", "*"),
    arn.replace("tinyurl", "?"),
  ]) {
    assert.doesNotMatch(invalid, secret);
  }
  assert.doesNotMatch(JSON.stringify(template.Outputs), /secret|token/i);
});

test("each route invokes only its intended handler under the same condition", () => {
  const routes = [
    ["Health", "GET /health", "Health", undefined],
    ["CreateSession", "POST /sessions", "Session", "SessionsEnabled"],
    ["GetSession", "GET /sessions/{id}", "Session", "SessionsEnabled"],
    ["UpdateSession", "PUT /sessions/{id}", "Session", "SessionsEnabled"],
    ["DeleteSession", "DELETE /sessions/{id}", "Session", "SessionsEnabled"],
    ["CreateShortLink", "POST /short-links", "ShortLink", "ShortLinksEnabled"],
  ];
  assert.equal(ofType("AWS::ApiGatewayV2::Route").length, routes.length);
  assert.equal(ofType("AWS::Lambda::Permission").length, routes.length);
  assert.equal(ofType("AWS::Lambda::Url").length, 0);
  for (const fn of ofType("AWS::Serverless::Function")) {
    assert.equal(fn.Properties.Events, undefined);
    assert.equal(fn.Properties.FunctionUrlConfig, undefined);
  }
  const arn = "arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${BrowserApi}/*/";
  for (const [name, key, service, condition] of routes) {
    const route = resources[name + "Route"];
    const integration = resources[service + "Integration"];
    const permission = resources["Allow" + name + "Invoke"];
    for (const resource of [
      route,
      integration,
      permission,
      resources[service + "Role"],
      resources[service + "Function"],
    ]) {
      assert.equal(resource.Condition, condition);
    }
    assert.equal(route.Properties.RouteKey, key);
    assert.equal(route.Properties.Target["Fn::Sub"], "integrations/${" + service + "Integration}");
    assert.equal(integration.Properties.PayloadFormatVersion, "2.0");
    assert.deepEqual(integration.Properties.IntegrationUri["Fn::GetAtt"], [
      service + "Function",
      "Arn",
    ]);
    assert.equal(permission.Properties.FunctionName.Ref, service + "Function");
    assert.equal(permission.Properties.Principal, "apigateway.amazonaws.com");
    assert.equal(permission.Properties.SourceAccount.Ref, "AWS::AccountId");
    assert.equal(
      permission.Properties.SourceArn["Fn::Sub"],
      arn + key.replace(" ", "").replace("{id}", "*"),
    );
  }
});

test("the functions receive limits, exact origins and only their own storage references", () => {
  const sessions = resources.SessionFunction.Properties;
  const links = resources.ShortLinkFunction.Properties;
  assert.equal(sessions.Handler, "sessions.handler");
  assert.equal(links.Handler, "short-links.handler");
  for (const [name, fn, extra] of [
    [
      "Session",
      sessions,
      { BUCKET_NAME: { Ref: "SessionBucket" }, SESSION_TTL_DAYS: { Ref: "SessionTtlDays" } },
    ],
    [
      "ShortLink",
      links,
      { TINYURL_SECRET_ARN: { Ref: "TinyUrlSecretArn" }, BROWSER_PATH: { Ref: "BrowserPath" } },
    ],
  ]) {
    assert.equal(fn.CodeUri, "api/");
    assert.deepEqual(fn.Environment.Variables, {
      ALLOWED_ORIGINS: { "Fn::Join": [",", { Ref: "AllowedOrigins" }] },
      TABLE_NAME: { Ref: "SessionTable" },
      DAILY_LIMIT: { Ref: name + "DailyLimit" },
      IP_DAILY_LIMIT: { Ref: name + "IpDailyLimit" },
      ...extra,
    });
    for (const key of ["DailyLimit", "IpDailyLimit"]) {
      const parameter = template.Parameters[name + key];
      assert.ok(parameter.Default >= parameter.MinValue && parameter.MinValue > 0);
    }
  }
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
  assert.deepEqual(cors.AllowMethods["Fn::If"], [
    "SessionsEnabled",
    ["GET", "POST", "PUT", "DELETE"],
    { "Fn::If": ["ShortLinksEnabled", ["GET", "POST"], ["GET"]] },
  ]);
  assert.deepEqual(cors.AllowHeaders["Fn::If"], [
    "SessionsEnabled",
    ["Authorization", "Content-Type"],
    { "Fn::If": ["ShortLinksEnabled", ["Content-Type"], { Ref: "AWS::NoValue" }] },
  ]);
  const settings = resources.ApiStage.Properties.DefaultRouteSettings;
  assert.ok(settings.ThrottlingRateLimit > 0 && settings.ThrottlingBurstLimit > 0);
});

test("execution roles isolate session data, quotas, the proxy secret and probe data", () => {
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
  function table(prefix, actions) {
    return {
      Effect: "Allow",
      Action: actions.map((action) => "dynamodb:" + action),
      Resource: { "Fn::GetAtt": ["SessionTable", "Arn"] },
      Condition: {
        "ForAllValues:StringLike": { "dynamodb:LeadingKeys": [prefix + "*"] },
        Null: { "dynamodb:LeadingKeys": "false" },
      },
    };
  }
  function objects(prefix) {
    return {
      Effect: "Allow",
      Action: ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      Resource: { "Fn::Sub": "${SessionBucket.Arn}/" + prefix + "/*" },
    };
  }
  assert.deepEqual(statements("HealthFunction"), [logs]);
  assert.deepEqual(statements("StorageProbe"), [
    logs,
    table("probe#", ["PutItem", "GetItem", "DeleteItem"]),
    objects("probe"),
  ]);
  assert.deepEqual(statements("SessionFunction"), [
    logs,
    table("session#", ["PutItem", "GetItem", "DeleteItem"]),
    table("quota#sessions#", ["UpdateItem"]),
    objects("sessions"),
  ]);
  assert.deepEqual(statements("ShortLinkFunction"), [
    logs,
    table("quota#short-links#", ["UpdateItem"]),
    {
      Effect: "Allow",
      Action: "secretsmanager:GetSecretValue",
      Resource: { Ref: "TinyUrlSecretArn" },
    },
  ]);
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
  assert.equal(rules.length, 2);
  const probe = rules.find((rule) => rule.Prefix === "probe/");
  assert.equal(probe.Status, "Enabled");
  assert.equal(probe.ExpirationInDays, 1);

  const snapshots = rules.find((rule) => rule.Prefix === "sessions/");
  assert.equal(snapshots.Status, "Enabled");
  const ttl = template.Parameters.SessionTtlDays;
  assert.ok(ttl.MinValue > 0 && ttl.Default <= ttl.MaxValue);
  assert.ok(snapshots.ExpirationInDays > ttl.MaxValue);
});
