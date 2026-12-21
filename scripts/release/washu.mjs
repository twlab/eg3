import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const host = "epigenomegateway.wustl.edu";
const helper = readFileSync(new URL("./washu.py", import.meta.url), "utf8");

export function washu(run = execFileSync, user = process.env.EG3_WASHU_USER) {
  // Without an override OpenSSH selects the account from local ssh_config.
  if (user && !/^[a-zA-Z_][\w.-]*$/.test(user)) throw new Error("Invalid EG3_WASHU_USER");
  const login = user ? ["-o", "User=" + user] : [];
  let socketDir;
  const options = () => [
    ...login,
    "-o", "ControlPath=" + join(socketDir, "ssh"),
    // A lost master must stop the transfer, not open a second login.
    "-o", "BatchMode=yes", "-o", "ProxyCommand=false",
  ];

  function connect() {
    if (socketDir) return;
    // Keep the socket path short even on macOS. Only OpenSSH handles the prompt.
    socketDir = mkdtempSync("/tmp/eg3-");
    try {
      run("ssh", [
        "-MNf", ...login, "-o", "ConnectTimeout=20", "-o", "ControlPath=" + join(socketDir, "ssh"), "-o", "ControlPersist=5m",
        "-o", "StrictHostKeyChecking=yes", "-o", "ClearAllForwardings=yes",
        "-o", "ForwardAgent=no", "-o", "ServerAliveInterval=20", host,
      ], { stdio: "inherit" });
    } catch {
      close();
      throw new Error("WashU SSH login failed. Check the VPN, trusted host key and SSH user, then retry.");
    }
  }

  function close() {
    if (!socketDir) return;
    try {
      run("ssh", [...options(), "-O", "exit", host], { stdio: "ignore" });
    } catch { /* The master may already have exited. */ }
    rmSync(socketDir, { recursive: true, force: true });
    socketDir = undefined;
  }

  function remote({ id, dir, files, before }, action) {
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) throw new Error("Invalid WashU transaction ID");
    const record = join(dir, "washu-backup.sha256");
    const backup = action === "publish" || action === "restore" ? readFileSync(record, "utf8").trim() : "";
    const request = JSON.stringify({ action, id, files, before, backup });
    connect();
    let result;
    try {
      // Send data via stdin, never as part of the remote shell command.
      result = run("ssh", [...options(), host, "python3 -"], {
        input: helper + "\nrun(json.loads(" + JSON.stringify(request) + "))\n",
        encoding: "utf8", stdio: ["pipe", "pipe", "inherit"],
      }).trim();
    } catch {
      throw new Error("WashU " + action + " failed");
    }
    if (action === "prepare") {
      if (!/^[a-f0-9]{64}$/.test(result)) throw new Error("Invalid WashU backup receipt");
      writeFileSync(record, result + "\n", { flag: "wx", mode: 0o600 });
    }
  }

  return {
    prepare(ctx) {
      // scp -r follows symlinks. Reject them and unexpected files before upload.
      if (!lstatSync(ctx.site).isDirectory()) throw new Error("Invalid WashU candidate directory");
      for (const entry of readdirSync(ctx.site, { recursive: true, withFileTypes: true })) {
        if (entry.isDirectory()) continue;
        const path = relative(ctx.site, join(entry.parentPath, entry.name));
        if (!entry.isFile() || path === "config.json" || !Object.hasOwn(ctx.files, path)) {
          throw new Error("Unexpected WashU candidate file");
        }
      }
      remote(ctx, "reserve");
      try {
        run("scp", [...options(), "-r", ctx.site, host + ":eg3-release-" + ctx.id + "/candidate"],
          { stdio: "ignore" });
      } catch {
        throw new Error("WashU staging transfer failed");
      }
      remote(ctx, "prepare");
    },
    publish: ctx => remote(ctx, "publish"),
    restore: ctx => remote(ctx, "restore"),
    close,
  };
}
