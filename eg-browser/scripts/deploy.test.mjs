import { expect, it, vi } from "vitest";
import { deploy } from "./deploy.mjs";

function distribution() {
  return {
    Enabled: true,
    Aliases: { Items: ["epigenomegateway.org"] },
    Origins: { Items: [{ Id: "web", DomainName: "epigenomegateway.org.s3-website-us-east-1.amazonaws.com", OriginPath: "" }] },
    DefaultCacheBehavior: { TargetOriginId: "web" },
    CacheBehaviors: { Items: [
      { PathPattern: "/auth/session", TargetOriginId: "api" },
      { PathPattern: "/browser/*", TargetOriginId: "web" },
    ] },
  };
}

it("keeps config and older assets, publishes version last and invalidates only the production browser", () => {
  const aws = vi.fn().mockReturnValueOnce(JSON.stringify(distribution()));
  deploy(aws);
  const target = "s3://epigenomegateway.org/browser/";
  expect(aws.mock.calls).toEqual([
    ["cloudfront", "get-distribution-config", "--id", "E3E258KR33918Y", "--query", "DistributionConfig", "--output", "json"],
    ["s3api", "head-object", "--bucket", "epigenomegateway.org", "--key", "browser/config.json"],
    ["s3", "sync", "dist/", target, "--no-follow-symlinks", "--no-progress",
      "--exclude", "config.json", "--exclude", "index.html", "--exclude", "version.json"],
    ["s3", "cp", "dist/index.html", target + "index.html", "--cache-control", "no-cache"],
    ["s3", "cp", "dist/version.json", target + "version.json", "--cache-control", "no-cache"],
    ["cloudfront", "create-invalidation", "--distribution-id", "E3E258KR33918Y", "--paths", "/browser", "/browser/*"],
  ]);
});

it("rejects a mismatched production distribution before writing", () => {
  for (const edit of [
    config => config.Aliases.Items = ["preview.epigenomegateway.org"],
    config => config.Origins.Items[0].DomainName = "preview.example.org",
    config => config.CacheBehaviors.Items[1].TargetOriginId = "api",
  ]) {
    const config = distribution();
    edit(config);
    const aws = vi.fn().mockReturnValue(JSON.stringify(config));
    expect(() => deploy(aws)).toThrow(/CloudFront/);
    expect(aws).toHaveBeenCalledTimes(1);
  }
});

it("stops before switching the page if asset upload fails", () => {
  const aws = vi.fn().mockReturnValueOnce(JSON.stringify(distribution()))
    .mockReturnValueOnce("{}").mockImplementationOnce(() => { throw new Error("upload failed"); });
  expect(() => deploy(aws)).toThrow("upload failed");
  expect(aws).toHaveBeenCalledTimes(3);
});
