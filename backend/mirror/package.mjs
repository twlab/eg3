// Build a self-contained CloudFormation upload from the same roles, routes and
// handler sources as SAM. No deployment credentials or hosted code bucket.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import { dump, load } from "js-yaml";

const backend = fileURLToPath(new URL("../", import.meta.url));
export const download = new URL("../../docs/static/downloads/eg3-mirror.yaml", import.meta.url);

const ref = Ref => ({ Ref });
const sub = value => ({ "Fn::Sub": value });
const arn = name => ({ "Fn::GetAtt": [name, "Arn"] });
const origin = ref("MirrorOrigin");
const callback = sub("${MirrorOrigin}/browser/");
const prefix = { "Fn::Join": ["", ["eg3-", {
  "Fn::Select": [2, { "Fn::Split": ["/", ref("AWS::StackId")] }],
}]] };

// The console package always includes email accounts and guest sessions.
// Resolve just these fixed switches and leave CloudFormation's other rules,
// e.g. IAM policy Conditions and the opt-in short link routes, intact.
const choices = {
  AccountsEnabled: true, AccountRoutesEnabled: true, SessionsEnabled: true,
  DeleteRoutesEnabled: true, GoogleEnabled: false,
};

function specialize(value, replacements) {
  if (Array.isArray(value)) {
    return value.map(item => specialize(item, replacements))
      .filter(item => item?.Ref !== "AWS::NoValue");
  }
  if (!value || typeof value !== "object") return value;
  if (Object.hasOwn(replacements, value.Ref)) return replacements[value.Ref];
  if (value["Fn::If"]) {
    const [condition, yes, no] = value["Fn::If"];
    if (Object.hasOwn(choices, condition)) {
      return specialize(choices[condition] ? yes : no, replacements);
    }
    // Preserve both branches of unresolved conditions, including AWS::NoValue.
    return { "Fn::If": [condition, specialize(yes, replacements), specialize(no, replacements)] };
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, specialize(v, replacements)]));
}

function inlineFunction(properties) {
  const { CodeUri, Handler, ...settings } = properties;
  const result = buildSync({
    absWorkingDir: backend,
    entryPoints: [CodeUri + Handler.replace(/\.handler$/, ".mjs")],
    bundle: true,
    write: false,
    // CloudFormation writes ZipFile to index.js. Lambda provides the AWS SDK.
    platform: "node",
    format: "cjs",
    target: "node24",
    external: ["@aws-sdk/*"],
    legalComments: "none",
  });
  return { ...settings, Handler: "index.handler", Code: { ZipFile: result.outputFiles[0].text } };
}

export function mirrorTemplate() {
  const source = load(readFileSync(new URL("../template.yaml", import.meta.url), "utf8"));
  const { Parameters: params, Resources: resources, Outputs: outputs } = source;
  const parameters = {
    MirrorOrigin: {
      Type: "String",
      Description: "Your HTTPS site, for example https://genome.example.edu. Omit /browser/ and the trailing slash.",
      AllowedPattern: "^https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$",
      ConstraintDescription: "Use a lowercase HTTPS domain without a path, port or trailing slash.",
    },
    SesFromEmail: {
      ...params.SesFromEmail,
      MinLength: 3,
      Description: "An email address verified individually in Amazon SES in this account and region. Use your own inbox for testing.",
    },
    EmailAccess: {
      Type: "String", AllowedValues: ["TestOnly", "Public"], Default: "TestOnly",
      Description: "TestOnly limits sign-in codes to the verified sender and optional second test inbox. Guest sessions and the API are public in both modes.",
    },
    SecondTestEmail: {
      Type: "String", Default: "", NoEcho: true, MaxLength: 254,
      AllowedPattern: "^$|^[a-zA-Z0-9_+%~-]+(?:[.][a-zA-Z0-9_+%~-]+)*@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?[.])+[a-zA-Z]{2,63}$",
      ConstraintDescription: "Leave blank or enter a single email address.",
      Description: "Optional second recipient in TestOnly mode. Verify this inbox in SES first if your region is in the sandbox.",
    },
    RememberSignIn: {
      Type: "String", AllowedValues: ["false", "true"], Default: "false",
      Description: "Set true only after configuring the three same-origin /auth/ routes for 24-hour sign-in.",
    },
    EnableLive: params.EnableLive,
    TinyUrlSecretArn: params.TinyUrlSecretArn,
  };
  delete parameters.SesFromEmail.Default;
  const replacements = {
    AllowedOrigins: [origin],
    AdditionalSessionOrigin: params.AdditionalSessionOrigin.Default,
    BrowserCallbackUrls: [callback],
    SesIdentityArn: sub("arn:${AWS::Partition}:ses:${AWS::Region}:${AWS::AccountId}:identity/${SesFromEmail}"),
    CognitoDomainPrefix: prefix,
    SessionOrigin: origin,
    BrowserPath: params.BrowserPath.Default,
  };
  for (const name of ["SessionDailyLimit", "SessionIpDailyLimit", "ShortLinkDailyLimit", "ShortLinkIpDailyLimit"]) {
    replacements[name] = String(params[name].Default);
  }
  for (const [name, resource] of Object.entries(resources)) {
    if (choices[resource.Condition] === false) {
      delete resources[name];
      continue;
    }
    if (choices[resource.Condition] === true) delete resource.Condition;
    // Console installs include account routes, so the same Go Live switch
    // controls presentations, collaboration and their stage throttles.
    if (resource.Condition === "AccountLiveEnabled") resource.Condition = "LiveEnabled";
    resource.Properties = specialize(resource.Properties, replacements);
    if (resource.Type === "AWS::Serverless::Function") {
      resource.Type = "AWS::Lambda::Function";
      resource.Properties = inlineFunction(resource.Properties);
    }
  }

  // Only the pool can invoke this function. Its execution role can write
  // logs but cannot send email, access storage or modify a Cognito user.
  resources.TestEmailGuard = {
    Type: "AWS::Lambda::Function", Condition: "Testing",
    Properties: inlineFunction({
      ...sourceFunctionSettings(resources.HealthFunction.Properties),
      CodeUri: "mirror/", Handler: "test-email.handler",
      Environment: { Variables: {
        TEST_EMAIL: ref("SesFromEmail"), SECOND_TEST_EMAIL: ref("SecondTestEmail"),
      } },
    }),
  };
  resources.AllowTestEmailGuard = {
    Type: "AWS::Lambda::Permission", Condition: "Testing",
    Properties: {
      Action: "lambda:InvokeFunction", Principal: "cognito-idp.amazonaws.com",
      FunctionName: ref("TestEmailGuard"), SourceAccount: ref("AWS::AccountId"),
      SourceArn: arn("AccountPool"),
    },
  };
  resources.AccountPool.Properties.LambdaConfig = {
    "Fn::If": ["Testing", { PreSignUp: arn("TestEmailGuard"), CustomMessage: arn("TestEmailGuard") }, ref("AWS::NoValue")],
  };

  const domain = { "Fn::Sub": [outputs.CognitoDomain.Value["Fn::Sub"], { CognitoDomainPrefix: prefix }] };
  const config = {
    "Fn::Sub": [
      '{"apiUrl":"${Url}","sessionProvider":"api","features":{"remoteSessions":true,"accounts":true,"goLive":${EnableLive},"tinyUrl":${Short}},"accounts":{"issuer":"${Issuer}","domain":"${Domain}","clientId":"${Client}","google":false,"persistSignIn":${RememberSignIn}}}',
      {
        Url: outputs.ApiUrl.Value, Issuer: outputs.CognitoIssuer.Value, Domain: domain,
        Client: outputs.CognitoClientId.Value, Short: { "Fn::If": ["ShortLinksEnabled", "true", "false"] },
      },
    ],
  };
  return {
    AWSTemplateFormatVersion: source.AWSTemplateFormatVersion,
    Description: "WashU Epigenome Browser mirror at /browser/ with email codes, guest sessions and private saves. Creates public endpoints and usage-based resources.",
    Metadata: {
      "AWS::CloudFormation::Interface": {
        ParameterGroups: [
          { Label: { default: "Your mirror" }, Parameters: ["MirrorOrigin", "SesFromEmail", "EmailAccess"] },
          { Label: { default: "Optional services - leave unchanged for the first test" }, Parameters: ["SecondTestEmail", "RememberSignIn", "EnableLive", "TinyUrlSecretArn"] },
        ],
      },
    },
    Parameters: parameters,
    Conditions: {
      Testing: { "Fn::Equals": [ref("EmailAccess"), "TestOnly"] },
      SessionCookiesEnabled: { "Fn::Equals": [ref("RememberSignIn"), "true"] },
      LiveEnabled: { "Fn::Equals": [ref("EnableLive"), "true"] },
      ShortLinksEnabled: source.Conditions.ShortLinksEnabled,
    },
    Resources: resources,
    Outputs: {
      BrowserConfig: { Description: "Save this entire value as /browser/config.json on your mirror.", Value: config },
      HealthUrl: outputs.HealthUrl, ApiUrl: outputs.ApiUrl, TableName: outputs.TableName,
      BucketName: outputs.BucketName, UserPoolId: { Value: ref("AccountPool") },
      ProbeFunctionName: outputs.ProbeFunctionName,
    },
  };
}

function sourceFunctionSettings({ Runtime, Timeout, MemorySize, Role, LoggingConfig }) {
  return { Runtime, Timeout, MemorySize, Role, LoggingConfig };
}

export function renderTemplate() {
  const yaml = dump(mirrorTemplate(), { noRefs: true, lineWidth: -1 });
  return "# Generated by backend/mirror/package.mjs. Upload this file in CloudFormation.\n" + yaml;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  writeFileSync(download, renderTemplate());
}
