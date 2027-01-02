import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const manifest = (dir) => JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
const { packageManager, workspaces } = manifest(".");
const expectedYarn = packageManager.split("@")[1];

function yarnVersion() {
  const running = process.env.npm_config_user_agent?.match(/^yarn\/(\S+)/);
  if (running) return running[1];

  // A direct Node invocation should never download Yarn through Corepack.
  const [command, ...args] = process.platform === "win32"
    ? ["cmd.exe", "/d", "/c", "yarn", "--version"]
    : ["yarn", "--version"];
  const result = spawnSync(command, args, {
    cwd: root, encoding: "utf8", timeout: 5000,
    env: { ...process.env, COREPACK_ENABLE_NETWORK: "0" },
  });
  return result.status === 0 ? result.stdout.trim() : "";
}

export function diagnose({ node = process.versions.node, yarn = yarnVersion(), exists = existsSync } = {}) {
  const [major, minor] = node.split(".").map(Number);
  const nodeOK = major === 22 && minor >= 12;
  const yarnOK = yarn === expectedYarn;
  const missing = new Set();
  for (const dir of [".", ...workspaces]) {
    const { dependencies, devDependencies } = manifest(dir);
    for (const name of Object.keys({ ...dependencies, ...devDependencies })) {
      // Yarn Classic can hoist a dependency or keep it in the workspace.
      const file = join("node_modules", name, "package.json");
      if (!exists(join(root, dir, file)) && !exists(join(root, file))) missing.add(name);
    }
  }

  const ok = nodeOK && yarnOK && !missing.size;
  const lines = [
    nodeOK ? `OK  Node.js ${node}` : `FIX Node.js ${node}. Use Node.js 22.x (22.12.0 or later).`,
    yarnOK ? `OK  Yarn Classic ${yarn}` : `FIX Yarn ${yarn || "unavailable"}. Run corepack enable and use Yarn Classic ${expectedYarn} from the repository root.`,
    missing.size
      ? `FIX Missing ${[...missing].slice(0, 3).join(", ")}${missing.size > 3 ? " and others" : ""}. Run yarn install --frozen-lockfile from the repository root.`
      : "OK  Direct workspace dependencies are installed.",
    "Optional browser checks use Google Chrome. Set CHROME_PATH to use a Chromium executable.",
    "Optional refBed and indexed track checks use Python 3 with pysam. Set PYTHON to override python3.",
  ];
  if (ok) lines.push("Ready. Run yarn dev from the repository root.");
  return { ok, lines };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ok, lines } = diagnose();
  console.log(lines.join("\n"));
  if (!ok) process.exitCode = 1;
}
