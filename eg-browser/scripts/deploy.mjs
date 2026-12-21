import { execFileSync } from "node:child_process";
import { accessSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const bucket = "epigenomegateway.org";
export const target = `s3://${bucket}/browser/`;
export const distribution = "E3E258KR33918Y";

export function checkDestination(aws) {
  const config = JSON.parse(aws("cloudfront", "get-distribution-config", "--id", distribution,
    "--query", "DistributionConfig", "--output", "json"));
  const origin = config.Origins.Items.find(item =>
    item.DomainName === `${bucket}.s3-website-us-east-1.amazonaws.com` && !item.OriginPath);
  const routes = (config.CacheBehaviors.Items ?? []).filter(item =>
    /^\/?(browser(?:\/|$|\*)|\*)/.test(item.PathPattern));
  if (!config.Enabled || !config.Aliases.Items?.includes(bucket) || !origin ||
      [config.DefaultCacheBehavior, ...routes].some(item => item.TargetOriginId !== origin.Id)) {
    throw new Error("CloudFront does not match the production browser origin. Deployment stopped.");
  }
  // Site configuration is managed independently. Never publish Vite's empty copy.
  aws("s3api", "head-object", "--bucket", bucket, "--key", "browser/config.json");
}

export function deploy(aws) {
  checkDestination(aws);
  // Keep previous chunks for open tabs. Publish the reload signal last.
  aws("s3", "sync", "dist/", target, "--no-follow-symlinks", "--no-progress",
    "--exclude", "config.json", "--exclude", "index.html", "--exclude", "version.json");
  for (const file of ["index.html", "version.json"]) {
    aws("s3", "cp", "dist/" + file, target + file, "--cache-control", "no-cache");
  }
  return invalidate(aws);
}

export function invalidate(aws) {
  return aws("cloudfront", "create-invalidation", "--distribution-id", distribution,
    "--paths", "/browser", "/browser/*");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 2) throw new Error("Usage: yarn deploy");
  process.chdir(fileURLToPath(new URL("../", import.meta.url)));
  const html = readFileSync("dist/index.html", "utf8");
  const entry = html.match(/src="\/browser\/(assets\/index-[\w-]+\.js)"/);
  if (!entry || !JSON.parse(readFileSync("dist/version.json", "utf8")).version) {
    throw new Error("Incomplete browser build. Run yarn build first.");
  }
  accessSync("dist/" + entry[1]);
  const aws = (...args) => execFileSync("aws", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  console.log(deploy(aws).trim());
}
