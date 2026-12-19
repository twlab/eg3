import { strict as assert } from "node:assert";
import { existsSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { load } from "js-yaml";
import { accountRoutes } from "../api/accounts/service.mjs";
import { authRoutes } from "../api/auth/service.mjs";
import { liveRoutes } from "../api/live/service.mjs";
import { handler } from "../health/index.mjs";

const template = load(readFileSync(new URL("../template.yaml", import.meta.url), "utf8"));
const { Resources: resources } = template;
const ofType = (type) => Object.values(resources).filter((r) => r.Type === type);

test("services are opt-in and the health response stays public", async () => {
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

test("Lambda handlers resolve to unshadowed ES modules", () => {
  for (const fn of ofType("AWS::Serverless::Function")) {
    const { CodeUri, Handler } = fn.Properties;
    const [name] = Handler.split(".");
    const path = `${CodeUri}${name}`;
    // Node.js 24 Lambda checks the extensionless path before trying .mjs.
    assert.equal(existsSync(new URL(`../${path}`, import.meta.url)), false, `${path} shadows ${path}.mjs`);
    assert.ok(statSync(new URL(`../${path}.mjs`, import.meta.url)).isFile(), `${path}.mjs`);
  }
});

test("each route invokes only its intended handler with corresponding permissions", () => {
  const routes = [
    ["Health", "GET /health", "Health", undefined],
    ["CreateSession", "POST /sessions", "Session", "SessionsEnabled"],
    ["GetSession", "GET /sessions/{id}", "Session", "SessionsEnabled"],
    ["UpdateSession", "PUT /sessions/{id}", "Session", "SessionsEnabled"],
    ["CreateShortLink", "POST /short-links", "ShortLink", "ShortLinksEnabled"],
    ["ListAccountSessions", "GET /me/sessions", "Account", "AccountRoutesEnabled"],
    ["CreateAccountSession", "POST /me/sessions", "Account", "AccountRoutesEnabled"],
    ["GetAccountSession", "GET /me/sessions/{id}", "Account", "AccountRoutesEnabled"],
    ["UpdateAccountSession", "PUT /me/sessions/{id}", "Account", "AccountRoutesEnabled"],
    ["DeleteAccountSession", "DELETE /me/sessions/{id}", "Account", "AccountRoutesEnabled"],
    ["SetSharing", "PUT /me/sessions/{id}/sharing", "Account", "AccountRoutesEnabled"],
    ["GetSharedSession", "GET /shared/{id}", "Account", "AccountRoutesEnabled"],
    ["UpdateSharedSession", "PUT /shared/{id}", "Account", "AccountRoutesEnabled"],
    ["StartSignIn", "POST /auth/session", "Auth", "SessionCookiesEnabled"],
    ["RefreshSignIn", "POST /auth/refresh", "Auth", "SessionCookiesEnabled"],
    ["EndSignIn", "POST /auth/logout", "Auth", "SessionCookiesEnabled"],
    ["CreateLive", "POST /live", "Live", "AccountLiveEnabled"],
    ["GetLive", "GET /live/{id}", "Live", "LiveEnabled"],
    ["UpdateLive", "PUT /live/{id}", "Live", "AccountLiveEnabled"],
    ["EndLive", "DELETE /live/{id}", "Live", "AccountLiveEnabled"],
    ["CreateGuestLive", "POST /guest/live", "Live", "LiveEnabled"],
    ["UpdateGuestLive", "PUT /guest/live/{id}", "Live", "LiveEnabled"],
    ["EndGuestLive", "DELETE /guest/live/{id}", "Live", "LiveEnabled"],
    ["CollaborateLive", "POST /live/{id}/collaboration", "Live", "AccountLiveEnabled"],
  ];
  assert.deepEqual(routes.filter((row) => row[2] === "Account").map((row) => row[1]), accountRoutes);
  assert.deepEqual(routes.filter((row) => row[2] === "Auth").map((row) => row[1]), authRoutes);
  assert.deepEqual(routes.filter((row) => row[2] === "Live").map((row) => row[1]), liveRoutes);
  assert.equal(ofType("AWS::ApiGatewayV2::Route").length, routes.length);
  assert.equal(ofType("AWS::Lambda::Permission").length, routes.length + 1); // Plus the optional Cognito guard.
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
    assert.equal(route.Condition, condition);
    if (condition) assert.equal(route.DependsOn, "Allow" + name + "Invoke");
    assert.equal(permission.Condition, condition);
    const serviceCondition = service === "Live" ? "LiveEnabled" : condition;
    for (const resource of [integration, resources[service + "Role"], resources[service + "Function"]]) {
      assert.equal(resource.Condition, serviceCondition);
    }
    assert.equal(route.Properties.RouteKey, key);
    if (key.includes(" /me/") || condition === "AccountLiveEnabled") {
      assert.equal(route.Properties.AuthorizationType, "JWT");
      assert.equal(route.Properties.AuthorizerId.Ref, "AccountAuthorizer");
      assert.deepEqual(route.Properties.AuthorizationScopes, ["openid", "aws.cognito.signin.user.admin"]);
    } else {
      assert.equal(route.Properties.AuthorizationType, "NONE");
      assert.equal(route.Properties.AuthorizerId, undefined);
    }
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
  const accounts = resources.AccountFunction.Properties;
  assert.equal(accounts.Handler, "accounts-handler.handler");
  assert.equal(sessions.Handler, "sessions-handler.handler");
  assert.equal(links.Handler, "short-links-handler.handler");
  for (const [name, fn, extra] of [
    ["Session", accounts, { BUCKET_NAME: { Ref: "SessionBucket" } }],
    ["Session", sessions, { BUCKET_NAME: { Ref: "SessionBucket" } }],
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
  assert.deepEqual(template.Conditions.DeleteRoutesEnabled, {
    "Fn::Or": [{ Condition: "AccountRoutesEnabled" }, { Condition: "LiveEnabled" }],
  });
  assert.deepEqual(cors.AllowMethods["Fn::If"], [
    "SessionsEnabled",
    { "Fn::If": ["DeleteRoutesEnabled", ["GET", "POST", "PUT", "DELETE"], ["GET", "POST", "PUT"]] },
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
  assert.deepEqual(statements("AuthFunction"), [logs]);
  assert.deepEqual(statements("LiveFunction"), [
    logs,
    table("live#", ["PutItem", "GetItem", "UpdateItem", "DeleteItem"]),
    table("quota#live#", ["UpdateItem"]),
  ]);
  assert.deepEqual(statements("StorageProbe"), [
    logs,
    table("probe#", ["PutItem", "GetItem", "DeleteItem"]),
    objects("probe"),
  ]);
  assert.deepEqual(statements("SessionFunction"), [
    logs,
    table("session#", ["PutItem", "GetItem"]),
    table("quota#sessions#", ["UpdateItem"]),
    objects("sessions"),
  ]);
  assert.deepEqual(statements("AccountFunction"), [
    logs,
    table("owned#", ["PutItem", "GetItem", "DeleteItem"]),
    {
      Effect: "Allow",
      Action: "dynamodb:Query",
      Resource: [
        { "Fn::GetAtt": ["SessionTable", "Arn"] },
        { "Fn::Sub": "${SessionTable.Arn}/index/ByOwner" },
      ],
      Condition: {
        "ForAllValues:StringNotLike": { "dynamodb:LeadingKeys": ["*#*"] },
        Null: { "dynamodb:LeadingKeys": "false" },
      },
    },
    table("quota#accounts#", ["UpdateItem"]),
    objects("owned"),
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
  assert.equal(rules.length, 3);
  const accounts = rules.find((rule) => rule.Prefix === "owned/");
  assert.equal(accounts.Status, "Enabled");
  assert.equal(accounts.ExpirationInDays, 366);
  const probe = rules.find((rule) => rule.Prefix === "probe/");
  assert.equal(probe.Status, "Enabled");
  assert.equal(probe.ExpirationInDays, 1);

  const snapshots = rules.find((rule) => rule.Prefix === "sessions/");
  assert.equal(snapshots.Status, "Enabled");
  assert.equal(template.Parameters.SessionTtlDays, undefined);
  assert.equal(snapshots.ExpirationInDays, 91);
});

test("accounts require explicit configuration, but routes can be paused independently", () => {
  const { Parameters: params, Conditions: conditions, Rules: rules } = template;
  assert.equal(params.EnableAccounts.Default, "false");
  assert.equal(params.EnableAccountRoutes.Default, "true");
  assert.deepEqual(conditions.AccountsEnabled["Fn::And"][0], {
    "Fn::Equals": [{ Ref: "EnableAccounts" }, "true"],
  });
  assert.deepEqual(conditions.AccountRoutesEnabled, {
    "Fn::And": [
      { Condition: "AccountsEnabled" },
      { "Fn::Equals": [{ Ref: "EnableAccountRoutes" }, "true"] },
    ],
  });
  assert.deepEqual(rules.RequiredAccountSettings.Assertions[0].Assert, {
    "Fn::Equals": [{ Ref: "EnableSessions" }, "true"],
  });
  const redirect = new RegExp(params.BrowserCallbackUrls.AllowedPattern);
  assert.match("https://test.example.org/browser/", redirect);
  for (const invalid of [
    "*", "http://test.example.org/", "https://test.example.org@other.org/",
    "https://*.example.org/", "https://test.example.org/#token", "https://test.example.org/?code=x",
  ]) {
    assert.doesNotMatch(invalid, redirect);
  }
  for (const resource of ["AccountPool", "AccountClient", "AccountDomain", "AccountBranding"]) {
    assert.equal(resources[resource].Condition, "AccountsEnabled");
  }
  assert.equal(resources.AccountPool.DeletionPolicy, "RetainExceptOnCreate");
  assert.equal(resources.AccountPool.UpdateReplacePolicy, "Retain");
  const table = resources.SessionTable.Properties;
  const noValue = { Ref: "AWS::NoValue" };
  assert.deepEqual(table.AttributeDefinitions[2]["Fn::If"], [
    "AccountsEnabled", { AttributeName: "ownerSub", AttributeType: "S" }, noValue,
  ]);
  assert.deepEqual(table.GlobalSecondaryIndexes["Fn::If"], [
    "AccountsEnabled",
    [{
      IndexName: "ByOwner",
      KeySchema: [{ AttributeName: "ownerSub", KeyType: "HASH" }],
      Projection: { ProjectionType: "ALL" },
    }],
    noValue,
  ]);
});

test("passwordless email and Google use a public code-flow client and one JWT authorizer", () => {
  const pool = resources.AccountPool.Properties;
  assert.equal(pool.UserPoolTier, "ESSENTIALS");
  assert.deepEqual(pool.UsernameAttributes, ["email"]);
  assert.deepEqual(pool.AutoVerifiedAttributes, ["email"]);
  assert.equal(pool.VerificationMessageTemplate.DefaultEmailOption, "CONFIRM_WITH_CODE");
  assert.ok(pool.Policies.SignInPolicy.AllowedFirstAuthFactors.includes("EMAIL_OTP"));
  assert.equal(pool.MfaConfiguration, "OFF");
  assert.deepEqual(pool.EmailConfiguration, {
    EmailSendingAccount: "DEVELOPER",
    SourceArn: { Ref: "SesIdentityArn" },
    From: { Ref: "SesFromEmail" },
  });
  assert.equal(resources.AccountDomain.Properties.ManagedLoginVersion, 2);
  assert.equal(resources.AccountBranding.Properties.ClientId.Ref, "AccountClient");
  const client = resources.AccountClient.Properties;
  assert.equal(client.UserPoolId.Ref, "AccountPool");
  assert.equal(client.GenerateSecret, false);
  assert.equal(client.PreventUserExistenceErrors, "ENABLED");
  assert.equal(client.EnableTokenRevocation, true);
  assert.equal(client.RefreshTokenRotation.Feature, "ENABLED");
  assert.equal(client.RefreshTokenValidity, 24);
  assert.equal(client.TokenValidityUnits.RefreshToken, "hours");
  assert.deepEqual(client.ExplicitAuthFlows, ["ALLOW_USER_AUTH"]);
  assert.deepEqual(client.AllowedOAuthFlows, ["code"]);
  assert.deepEqual(client.AllowedOAuthScopes, ["openid", "email"]);
  assert.equal(client.CallbackURLs.Ref, "BrowserCallbackUrls");
  assert.deepEqual(client.CallbackURLs, client.LogoutURLs);
  assert.deepEqual(client.SupportedIdentityProviders, [
    "COGNITO",
    { "Fn::If": ["GoogleEnabled", { Ref: "GoogleProvider" }, { Ref: "AWS::NoValue" }] },
  ]);
  assert.equal(resources.GoogleProvider.Condition, "GoogleEnabled");
  const google = resources.GoogleProvider.Properties;
  assert.equal(google.ProviderName, "Google");
  assert.equal(google.ProviderType, "Google");
  assert.equal(google.ProviderDetails.client_id.Ref, "GoogleClientId");
  assert.equal(google.ProviderDetails.client_secret["Fn::Sub"],
    "{{resolve:secretsmanager:${GoogleClientSecretArn}:SecretString}}");
  assert.deepEqual(google.AttributeMapping, { email: "email", email_verified: "email_verified" });
  assert.equal(resources.AccountAuthorizer.Condition, "AccountRoutesEnabled");
  const auth = resources.AccountAuthorizer.Properties;
  assert.equal(auth.AuthorizerType, "JWT");
  assert.deepEqual(auth.IdentitySource, ["$request.header.Authorization"]);
  assert.equal(pool.IssuerConfiguration.Type, "ORIGINAL");
  assert.deepEqual(auth.JwtConfiguration.Audience, [{ Ref: "AccountClient" }]);
  assert.deepEqual(auth.JwtConfiguration.Issuer, template.Outputs.CognitoIssuer.Value);
  assert.equal(auth.JwtConfiguration.Issuer["Fn::Sub"],
    "https://cognito-idp.${AWS::Region}.${AWS::URLSuffix}/${AccountPool}");
  for (const name of ["CognitoIssuer", "CognitoClientId", "CognitoDomain", "GoogleRedirectUri"]) {
    assert.equal(template.Outputs[name].Condition, "AccountsEnabled");
  }
  assert.equal(template.Outputs.CognitoClientId.Value.Ref, "AccountClient");
  assert.equal(template.Outputs.GoogleRedirectUri.Value["Fn::Sub"],
    template.Outputs.CognitoDomain.Value["Fn::Sub"] + "/oauth2/idpresponse");
});

test("guest-only stacks publish BrowserConfig without account credentials", () => {
  const config = template.Outputs.BrowserConfig;
  assert.equal(config.Condition, "GuestSessionsOnly");
  assert.deepEqual(template.Conditions.GuestSessionsOnly, {
    "Fn::And": [{ Condition: "SessionsEnabled" }, { "Fn::Not": [{ Condition: "AccountRoutesEnabled" }] }],
  });
  const [json, vars] = config.Value["Fn::Sub"];
  assert.deepEqual(vars.Short, { "Fn::If": ["ShortLinksEnabled", "true", "false"] });
  for (const goLive of [false, true]) {
    const apiUrl = "https://abc123.execute-api.us-east-1.amazonaws.com";
    const values = { "BrowserApi.ApiEndpoint": apiUrl, EnableLive: goLive, Short: false };
    assert.deepEqual(JSON.parse(json.replace(/\$\{([\w.]+)\}/g, (_, key) => String(values[key]))), {
      apiUrl, sessionProvider: "api",
      features: { remoteSessions: true, accounts: false, goLive, tinyUrl: false },
    });
  }
});

test("Go Live works without accounts and only publishes collaboration throttles with account routes", () => {
  const enabled = { "Fn::Equals": [{ Ref: "EnableLive" }, "true"] };
  assert.equal(template.Parameters.EnableLive.Default, "false");
  assert.deepEqual(template.Conditions.LiveEnabled, {
    "Fn::And": [{ Condition: "SessionsEnabled" }, enabled],
  });
  assert.deepEqual(template.Conditions.AccountLiveEnabled, {
    "Fn::And": [{ Condition: "LiveEnabled" }, { Condition: "AccountRoutesEnabled" }],
  });
  const rule = template.Rules.RequireLiveSessions;
  assert.deepEqual(rule.RuleCondition, enabled);
  assert.deepEqual(rule.Assertions.map(item => item.Assert), [template.Conditions.SessionsEnabled]);
  const fn = resources.LiveFunction.Properties;
  assert.equal(fn.Handler, "live-handler.handler");
  assert.deepEqual(fn.Environment.Variables, {
    ALLOWED_ORIGINS: { "Fn::Join": [",", { Ref: "AllowedOrigins" }] },
    TABLE_NAME: { Ref: "SessionTable" },
  });
  const stage = resources.ApiStage.Properties;
  assert.deepEqual(stage.DefaultRouteSettings, { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 });
  assert.deepEqual(stage.RouteSettings["Fn::If"], [
    "LiveEnabled",
    {
      "GET /live/{id}": { ThrottlingRateLimit: 25, ThrottlingBurstLimit: 50 },
      "POST /live/{id}/collaboration": { "Fn::If": [
        "AccountRoutesEnabled",
        { ThrottlingRateLimit: 15, ThrottlingBurstLimit: 30 },
        { Ref: "AWS::NoValue" },
      ] },
    },
    { Ref: "AWS::NoValue" },
  ]);
  const [live, descriptions, disabled] = stage.Description["Fn::If"];
  assert.equal(live, "LiveEnabled");
  assert.deepEqual(disabled, { Ref: "AWS::NoValue" });
  const [accounts, both, guests] = descriptions["Fn::If"];
  assert.equal(accounts, "AccountRoutesEnabled");
  assert.match(both["Fn::Sub"], /\$\{GetLiveRoute\}.*\$\{CollaborateLiveRoute\}/);
  assert.match(guests["Fn::Sub"], /\$\{GetLiveRoute\}/);
  assert.doesNotMatch(guests["Fn::Sub"], /CollaborateLiveRoute/);
});

test("the cookie bridge requires a primary origin and restricts both hosts to the browser allowlist", () => {
  const session = template.Parameters.SessionOrigin;
  assert.equal(session.Default, "");
  const additional = template.Parameters.AdditionalSessionOrigin;
  assert.equal(additional.Default, "");
  assert.equal(additional.AllowedPattern, session.AllowedPattern);
  const allowed = new RegExp(session.AllowedPattern);
  for (const value of ["", "https://example.org", "https://test.example.org:4433"]) {
    assert.match(value, allowed);
  }
  for (const value of [
    "*", "https://*.example.org", "http://example.org", "https://example.org/path",
    "https://example.org@other.org", "https://example.org,https://other.org",
  ]) {
    assert.doesNotMatch(value, allowed);
  }
  const enabled = { "Fn::Not": [{ "Fn::Equals": [{ Ref: "SessionOrigin" }, ""] }] };
  const rule = template.Rules.TrustedSessionOrigin;
  assert.deepEqual(rule.RuleCondition, enabled);
  assert.deepEqual(rule.Assertions.map((entry) => entry.Assert), [
    { "Fn::Equals": [{ Ref: "EnableAccounts" }, "true"] },
    { "Fn::Contains": [{ Ref: "AllowedOrigins" }, { Ref: "SessionOrigin" }] },
  ]);
  const extra = template.Rules.TrustedAdditionalSessionOrigin;
  assert.deepEqual(extra.RuleCondition, {
    "Fn::Not": [{ "Fn::Equals": [{ Ref: "AdditionalSessionOrigin" }, ""] }],
  });
  assert.deepEqual(extra.Assertions.map((entry) => entry.Assert), [
    enabled,
    { "Fn::Contains": [{ Ref: "AllowedOrigins" }, { Ref: "AdditionalSessionOrigin" }] },
  ]);
  assert.deepEqual(template.Conditions.SessionCookiesEnabled, {
    "Fn::And": [{ Condition: "AccountRoutesEnabled" }, enabled],
  });
  const fn = resources.AuthFunction.Properties;
  assert.equal(fn.Handler, "auth-handler.handler");
  assert.deepEqual(fn.Environment.Variables, {
    SESSION_ORIGIN: { Ref: "SessionOrigin" },
    ADDITIONAL_SESSION_ORIGIN: { Ref: "AdditionalSessionOrigin" },
    CLIENT_ID: { Ref: "AccountClient" },
  });
  assert.equal(resources.BrowserApi.Properties.CorsConfiguration.AllowCredentials, undefined);
});

test("one optional test inbox protects registration and later codes on the same pool", () => {
  const param = template.Parameters.TestEmail;
  assert.equal(param.Default, "");
  assert.equal(param.NoEcho, true);
  assert.match("one+test@example.org", new RegExp(param.AllowedPattern));
  assert.doesNotMatch("one@example.org,two@example.org", new RegExp(param.AllowedPattern));
  assert.deepEqual(template.Conditions.Testing["Fn::And"], [
    { Condition: "AccountsEnabled" },
    { "Fn::Not": [{ "Fn::Equals": [{ Ref: "TestEmail" }, ""] }] },
  ]);
  const guard = resources.TestEmailGuard;
  assert.equal(guard.Condition, "Testing");
  assert.deepEqual(guard.Properties.Role, resources.HealthFunction.Properties.Role);
  assert.deepEqual(guard.Properties.Environment.Variables, { TEST_EMAIL: { Ref: "TestEmail" } });
  const trigger = { "Fn::GetAtt": ["TestEmailGuard", "Arn"] };
  assert.deepEqual(resources.AccountPool.Properties.LambdaConfig["Fn::If"], [
    "Testing", { PreSignUp: trigger, CustomMessage: trigger }, { Ref: "AWS::NoValue" },
  ]);
  assert.equal(resources.AllowTestEmailGuard.Condition, "Testing");
  assert.deepEqual(resources.AllowTestEmailGuard.Properties, {
    Action: "lambda:InvokeFunction", Principal: "cognito-idp.amazonaws.com",
    FunctionName: { Ref: "TestEmailGuard" }, SourceAccount: { Ref: "AWS::AccountId" },
    SourceArn: { "Fn::GetAtt": ["AccountPool", "Arn"] },
  });
});
