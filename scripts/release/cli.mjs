import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { aws } from "./aws.mjs";
import { candidate, eligible, prepare } from "./candidate.mjs";
import { configHash, snapshot, verifyPublic } from "./public.mjs";
import { washu } from "./washu.mjs";

const hosts = { aws: "epigenomegateway.org", washu: "epigenomegateway.wustl.edu" };
const usage = [
  "yarn release:browser status                              Check both live build IDs",
  "yarn release:browser prepare                             Build and test Full locally",
  "yarn release:browser publish --confirm BUILD_ID          Publish AWS, then WashU",
  "yarn release:browser verify BUILD_ID                     Verify both published sites",
  "yarn release:browser rollback aws|washu --confirm BUILD_ID   Restore one site",
].join("\n");

async function updateHost(name, action, dir, pinned, tools) {
  const rollback = action === "rollback";
  const publish = action === "publish";
  const { build } = pinned;
  const { adapters, check, read, readConfig, verify, log } = tools;
  const domain = hosts[name];
  const receipt = join(dir, name + ".json");
  let state = existsSync(receipt) ? JSON.parse(readFileSync(receipt)) : null;
  if (state && (state.checksum !== pinned.checksum || state.domain !== domain || !/^[a-f0-9]{24}$/.test(state.id))) {
    throw new Error("Mismatched release receipt for " + domain);
  }
  function save(status) {
    state.status = status;
    writeFileSync(receipt + ".tmp", JSON.stringify(state) + "\n", { mode: 0o600 });
    renameSync(receipt + ".tmp", receipt);
  }
  if (action === "verify" || (publish && state?.status === "verified")) {
    if (!state) throw new Error("No publication receipt for " + domain);
    await verify(domain, { ...state.before, ...pinned.files });
    log(domain, "verified build", build);
    return;
  }
  if (rollback) {
    if (!["publishing", "recovering", "verified"].includes(state?.status)) {
      throw new Error("No pending or published release to restore on " + domain);
    }
  } else {
    if (state && state.status !== "restored") {
      throw new Error("Interrupted release. Run yarn release:browser rollback " + name + " --confirm " + build);
    }
    check(pinned.sha);
    const { before, previousBuild } = await read(domain);
    if (BigInt(previousBuild) >= BigInt(build)) throw new Error("Build must be newer than " + previousBuild);
    for (const [path, hash] of Object.entries(before)) {
      if (path.startsWith("assets/") && pinned.files[path] && pinned.files[path] !== hash) {
        throw new Error("Release would overwrite the previous entry script");
      }
    }
    state = { id: randomBytes(12).toString("hex"), domain, before, previousBuild, checksum: pinned.checksum };
  }
  const ctx = { ...pinned, id: state.id, before: state.before, dir: join(dir, name + "-" + state.id) };
  const adapter = adapters[name]();
  async function restore() {
    log(domain, "restoring build", state.previousBuild);
    const expected = { ...state.before };
    if (rollback) {
      // A later site settings change is independent of the release.
      try {
        expected["config.json"] = await readConfig(domain);
      } catch {
        log("Could not read settings. Will check against the original configuration.");
      }
    }
    save("recovering");
    await adapter.restore(ctx);
    await verify(domain, expected);
    save("restored");
    log(domain, "verified previous build", state.previousBuild);
  }
  try {
    if (rollback) return await restore();
    mkdirSync(ctx.dir, { mode: 0o700 });
    log(domain, "backing up build", state.previousBuild, "before publishing", build);
    await adapter.prepare(ctx);
    check(pinned.sha);
    save("publishing");
    try {
      await adapter.publish(ctx);
      await verify(domain, { ...ctx.before, ...ctx.files });
      save("verified");
      log(domain, "verified build", build);
    } catch (error) {
      try {
        await restore();
      } catch (recovery) {
        throw new Error(error.message + "\nRecovery could not be verified: " + recovery.message +
          "\nInspect the site before retrying yarn release:browser rollback " + name + " --confirm " + build);
      }
      throw error;
    }
  } finally {
    await adapter.close?.();
  }
}

export async function release(args, {
  root = join(homedir(), ".eg3-releases"), adapters = { aws, washu },
  check = eligible, read = snapshot, readConfig = configHash, verify = verifyPublic, log = console.log,
} = {}) {
  const [action, host] = args;
  if (!args.length || action === "--help") return log(usage);
  if (action === "status" && args.length === 1) {
    for (const site of Object.values(hosts)) log(site, (await read(site)).previousBuild);
    return;
  }
  const build = args.at(-1);
  const rollback = action === "rollback" && Object.hasOwn(hosts, host) && args.length === 4;
  const publish = action === "publish" && args.length === 3;
  const preparing = action === "prepare" && args.length === 1;
  const confirmed = (publish || rollback) && args.at(-2) === "--confirm";
  const verifying = action === "verify" && args.length === 2;
  if (!preparing && (!(verifying || confirmed) || !/^\d{13}$/.test(build))) throw new Error(usage);

  mkdirSync(root, { mode: 0o700, recursive: true });
  const info = lstatSync(root);
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077) {
    throw new Error("Expected a private release folder owned by this user: " + root);
  }
  const lock = join(root, "active");
  const exclusive = action !== "verify";
  if (exclusive) {
    writeFileSync(lock, [process.pid, ...args].join(" ") + "\n", { flag: "wx", mode: 0o600 });
  }
  let site;
  try {
    if (preparing) {
      const pin = prepare(root);
      log("Prepared Full", pin.release, "build", pin.build, "from", pin.sha, "SHA-256", pin.checksum);
      log("After review and approval run yarn release:browser publish --confirm", pin.build);
      return;
    }
    const dir = join(root, build);
    site = mkdtempSync(join(dir, "stage-"));
    const pinned = candidate(dir, build, site);
    for (const name of rollback ? [host] : Object.keys(hosts)) {
      await updateHost(name, action, dir, pinned, { adapters, check, read, readConfig, verify, log });
    }
  } finally {
    if (site) rmSync(site, { recursive: true, force: true });
    if (exclusive) unlinkSync(lock);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.umask(0o077);
  release(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
