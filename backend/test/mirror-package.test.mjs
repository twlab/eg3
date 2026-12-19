import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { load } from "js-yaml";
import { download, renderTemplate } from "../mirror/package.mjs";

const yaml = readFileSync(download, "utf8");
const { Parameters, Resources, Conditions, Outputs } = load(yaml);

test("the console download is current, self-contained and under the 1 MB upload limit", () => {
  assert.ok(yaml === renderTemplate(), "Regenerate the console download with yarn package:mirror");
  assert.ok(Buffer.byteLength(yaml) < 1_000_000);
  assert.doesNotMatch(yaml, /CodeUri:|AWS::Serverless|GoogleProvider|example\.invalid|epigenomegateway\.|\/Users\//);
  assert.deepEqual(Object.keys(Parameters).filter(k => !("Default" in Parameters[k])),
    ["MirrorOrigin", "SesFromEmail"]);
  const origin = new RegExp(Parameters.MirrorOrigin.AllowedPattern);
  assert.match("https://tracks.example.edu", origin);
  for (const invalid of ["http://tracks.example.edu", "https://example.edu/", "https://*.example.edu",
    "https://example.edu/browser/", "https://user@example.edu", "https://a.edu,https://b.edu"]) {
    assert.doesNotMatch(invalid, origin);
  }
  const origins = [{ Ref: "MirrorOrigin" }];
  assert.deepEqual(Resources.BrowserApi.Properties.CorsConfiguration.AllowOrigins, origins);
  assert.equal(Parameters.AdditionalSessionOrigin, undefined);
  const auth = Resources.AuthFunction.Properties.Environment.Variables;
  assert.deepEqual(auth.SESSION_ORIGIN, { Ref: "MirrorOrigin" });
  assert.equal(auth.ADDITIONAL_SESSION_ORIGIN, "");
  for (const name of ["SessionFunction", "AccountFunction", "ShortLinkFunction", "LiveFunction"]) {
    assert.deepEqual(Resources[name].Properties.Environment.Variables.ALLOWED_ORIGINS,
      { "Fn::Join": [",", origins] });
  }
  assert.deepEqual(Resources.AccountClient.Properties.CallbackURLs, [{ "Fn::Sub": "${MirrorOrigin}/browser/" }]);
  assert.equal(Resources.AccountClient.Properties.GenerateSecret, false);
  assert.equal(Resources.AccountPool.Properties.EmailConfiguration.SourceArn["Fn::Sub"],
    "arn:${AWS::Partition}:ses:${AWS::Region}:${AWS::AccountId}:identity/${SesFromEmail}");
  assert.equal(Resources.SessionBucket.DeletionPolicy, "RetainExceptOnCreate");
  assert.equal(Resources.SessionTable.UpdateReplacePolicy, "Retain");
  assert.equal(Resources.AccountPool.UpdateReplacePolicy, "Retain");
});

function bundledHandler(name, env = {}) {
  const { Code, Handler, Runtime } = Resources[name].Properties;
  assert.equal(Handler, "index.handler");
  assert.equal(Runtime, "nodejs24.x");
  const module = { exports: {} };
  const clients = {
    "@aws-sdk/client-dynamodb": { DynamoDB: class {} },
    "@aws-sdk/client-s3": { S3: class {} },
    "@aws-sdk/client-cognito-identity-provider": { CognitoIdentityProvider: class {} },
    "@aws-sdk/client-secrets-manager": { SecretsManager: class {} },
  };
  runInNewContext(Code.ZipFile, {
    module, Buffer, process: { env },
    require(id) {
      if (id.startsWith("node:")) return createRequire(import.meta.url)(id);
      assert.ok(Object.hasOwn(clients, id), "Unexpected external module " + id);
      return clients[id];
    },
  });
  assert.equal(typeof module.exports.handler, "function");
  return module.exports.handler;
}

test("the exact inline CommonJS files start with only Node and the Lambda SDK", async () => {
  for (const [name, { Type }] of Object.entries(Resources)) {
    if (Type === "AWS::Lambda::Function") bundledHandler(name);
  }
  assert.equal((await bundledHandler("HealthFunction")()).statusCode, 200);
  assert.equal((await bundledHandler("SessionFunction")({
    routeKey: "POST /sessions", headers: { origin: "https://other.example" },
  })).statusCode, 403);
});

test("test mode gates new accounts and outgoing codes without confirming a user", async () => {
  assert.equal(Parameters.EmailAccess.Default, "TestOnly");
  assert.deepEqual(Conditions.Testing, { "Fn::Equals": [{ Ref: "EmailAccess" }, "TestOnly"] });
  const arn = { "Fn::GetAtt": ["TestEmailGuard", "Arn"] };
  assert.deepEqual(Resources.AccountPool.Properties.LambdaConfig["Fn::If"],
    ["Testing", { PreSignUp: arn, CustomMessage: arn }, { Ref: "AWS::NoValue" }]);
  assert.equal(Resources.TestEmailGuard.Condition, "Testing");
  assert.deepEqual(Resources.AllowTestEmailGuard.Properties.SourceArn, { "Fn::GetAtt": ["AccountPool", "Arn"] });
  assert.deepEqual(Resources.TestEmailGuard.Properties.Environment.Variables, {
    TEST_EMAIL: { Ref: "SesFromEmail" }, SECOND_TEST_EMAIL: { Ref: "SecondTestEmail" },
  });
  assert.doesNotMatch(JSON.stringify(Outputs), /SecondTestEmail|SECOND_TEST_EMAIL/);
  const owner = "owner@example.org";
  const editor = "owner+editor@example.org";
  const one = bundledHandler("TestEmailGuard", { TEST_EMAIL: owner, SECOND_TEST_EMAIL: "" });
  const two = bundledHandler("TestEmailGuard", { TEST_EMAIL: owner, SECOND_TEST_EMAIL: editor });
  const missing = bundledHandler("TestEmailGuard", { SECOND_TEST_EMAIL: editor });
  for (const triggerSource of ["PreSignUp_SignUp", "CustomMessage_SignUp", "CustomMessage_Authentication", "CustomMessage_ResendCode"]) {
    const event = { triggerSource, request: { userAttributes: { email: "OWNER@example.org" } }, response: {} };
    assert.equal(await one(event), event);
    assert.equal(await two(event), event);
    event.request.userAttributes.email = editor.toUpperCase();
    assert.equal(await two(event), event);
    assert.deepEqual(event.response, {});
    await assert.rejects(one(event), /restricted/);
    await assert.rejects(missing(event), /restricted/);
    for (const invalid of ["", null, [editor], "owner+other@example.org", "o.wner@example.org",
      editor + ".other", owner + "," + editor, " " + owner]) {
      event.request.userAttributes.email = invalid;
      await assert.rejects(one(event), /restricted/);
      await assert.rejects(two(event), /restricted/);
    }
  }
  await assert.rejects(two({}));
});

test("the second test inbox is optional, masked and limited to one exact address", () => {
  const param = Parameters.SecondTestEmail;
  assert.equal(param.Default, "");
  assert.equal(param.NoEcho, true);
  assert.equal(param.MaxLength, 254);
  const allowed = new RegExp(param.AllowedPattern);
  for (const value of ["", "person@example.org", "Owner.Name+editor@lab.example.edu"]) {
    assert.match(value, allowed);
  }
  for (const value of ["*", "*@example.org", "person@", "person@example", "person@.example.org",
    "person @example.org", "a@example.org,b@example.org", "a@example.org b@example.org"]) {
    assert.doesNotMatch(value, allowed);
  }
});

test("console installs gate both Go Live presenter modes behind one opt-in", () => {
  assert.equal(Parameters.EnableLive.Default, "false");
  assert.deepEqual(Conditions.LiveEnabled, { "Fn::Equals": [{ Ref: "EnableLive" }, "true"] });
  for (const id of ["LiveRole", "LiveFunction", "LiveIntegration", "GetLiveRoute"]) {
    assert.equal(Resources[id].Condition, "LiveEnabled");
  }
  assert.equal(Resources.GetLiveRoute.Properties.AuthorizationType, "NONE");
  assert.deepEqual(Resources.BrowserApi.Properties.CorsConfiguration.AllowMethods, ["GET", "POST", "PUT", "DELETE"]);
  for (const verb of ["Create", "Update", "End"]) {
    const account = Resources[verb + "LiveRoute"];
    const guest = Resources[verb + "GuestLiveRoute"];
    for (const route of [account, guest]) {
      assert.equal(route.Condition, "LiveEnabled");
      assert.equal(Resources[route.DependsOn].Condition, "LiveEnabled");
    }
    assert.equal(account.Properties.AuthorizationType, "JWT");
    assert.deepEqual(account.Properties.AuthorizerId, { Ref: "AccountAuthorizer" });
    assert.equal(guest.Properties.AuthorizationType, "NONE");
    assert.equal(guest.Properties.AuthorizerId, undefined);
    assert.equal(guest.Properties.RouteKey, account.Properties.RouteKey.replace("/live", "/guest/live"));
  }
  const collaboration = Resources.CollaborateLiveRoute;
  assert.equal(collaboration.Condition, "LiveEnabled");
  assert.equal(Resources[collaboration.DependsOn].Condition, "LiveEnabled");
  assert.deepEqual(collaboration.Properties, {
    ...Resources.CreateLiveRoute.Properties,
    RouteKey: "POST /live/{id}/collaboration",
  });
  const stage = Resources.ApiStage.Properties;
  assert.deepEqual(stage.RouteSettings["Fn::If"][1], {
    "GET /live/{id}": { ThrottlingRateLimit: 25, ThrottlingBurstLimit: 50 },
    "POST /live/{id}/collaboration": { ThrottlingRateLimit: 15, ThrottlingBurstLimit: 30 },
  });
  assert.match(stage.Description["Fn::If"][1]["Fn::Sub"], /\$\{GetLiveRoute\}.*\$\{CollaborateLiveRoute\}/);
  for (const key of ["RouteSettings", "Description"]) {
    const branches = Resources.ApiStage.Properties[key]["Fn::If"];
    assert.equal(branches[0], "LiveEnabled");
    assert.deepEqual(branches[2], { Ref: "AWS::NoValue" });
  }
});

test("BrowserConfig uses the same pool and domain and exposes only public settings", () => {
  const [json, vars] = Outputs.BrowserConfig.Value["Fn::Sub"];
  assert.deepEqual(vars.Client, { Ref: "AccountClient" });
  assert.deepEqual(vars.Url, Outputs.ApiUrl.Value);
  assert.deepEqual(vars.Issuer, Resources.AccountAuthorizer.Properties.JwtConfiguration.Issuer);
  assert.deepEqual(vars.Domain["Fn::Sub"][1].CognitoDomainPrefix, Resources.AccountDomain.Properties.Domain);
  assert.deepEqual(vars.Short, { "Fn::If": ["ShortLinksEnabled", "true", "false"] });
  assert.equal(Parameters.RememberSignIn.Default, "false");
  assert.equal(Parameters.TinyUrlSecretArn.Default, "");
  for (const [enabled, live] of [[false, false], [true, false], [false, true], [true, true]]) {
    const values = {
      Url: "https://abc123.execute-api.us-east-1.amazonaws.com",
      Client: "client123", Issuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Pool",
      Domain: "https://eg3-sample.auth.us-east-1.amazoncognito.com",
      Short: enabled, RememberSignIn: enabled, EnableLive: live,
    };
    const config = JSON.parse(json.replace(/\$\{(\w+)\}/g, (_, key) => String(values[key])));
    assert.deepEqual(config, {
      apiUrl: values.Url, sessionProvider: "api",
      features: { remoteSessions: true, accounts: true, goLive: live, tinyUrl: enabled },
      accounts: { issuer: values.Issuer, clientId: values.Client, domain: values.Domain,
        google: false, persistSignIn: enabled },
    });
  }
});
