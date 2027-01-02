import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { diagnose } from "./doctor.mjs";

const ready = { node: "22.12.0", yarn: "1.22.22", exists: () => true };

test("the minimum Node release works without any optional tools", () => {
  const { ok, lines } = diagnose(ready);
  assert.ok(ok);
  assert.ok(lines.some(line => /^Optional.*Chrome.*CHROME_PATH/.test(line)));
  assert.ok(lines.some(line => /^Optional.*pysam.*PYTHON/.test(line)));
  assert.match(lines.at(-1), /yarn dev/);
});

test("requires Node 22.12 or later within the 22 series", () => {
  for (const node of ["21.7.3", "22.11.1", "23.0.0"]) {
    const { ok, lines } = diagnose({ ...ready, node });
    assert.equal(ok, false);
    assert.match(lines.join("\n"), /FIX Node.*22\.12/);
  }
});

test("missing or mismatched Yarn gets a fix using the pinned version", () => {
  for (const yarn of ["", "4.6.0", "1.22.21"]) {
    const { ok, lines } = diagnose({ ...ready, yarn });
    assert.equal(ok, false);
    assert.match(lines.join("\n"), /FIX Yarn.*corepack enable.*1\.22\.22/);
  }
});

test("missing dependencies block startup and point to a frozen root install", () => {
  const { ok, lines } = diagnose({ ...ready, exists: () => false });
  assert.equal(ok, false);
  assert.match(lines.join("\n"), /yarn install --frozen-lockfile.*root/);
  assert.doesNotMatch(lines.join("\n"), /yarn dev/);
});

test("accepts hoisted packages and detects a missing track workspace link", () => {
  const hoisted = file => !file.includes(join("eg-browser", "node_modules"));
  assert.ok(diagnose({ ...ready, exists: hoisted }).ok);
  const exists = file => !file.endsWith(join("wuepgg3-track", "package.json"));
  const { ok, lines } = diagnose({ ...ready, exists });
  assert.equal(ok, false);
  assert.match(lines.join("\n"), /wuepgg3-track/);
});
