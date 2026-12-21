import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Use each checkout's own TypeScript and installed workspace dependencies.
function browserErrors(root) {
  process.chdir(path.join(root, "eg-browser"));
  const ts = createRequire(path.resolve("package.json"))("typescript");
  const format = (error) =>
    ts.flattenDiagnosticMessageText(error.messageText, "\n")
      .replaceAll(root + path.sep, "")
      .replaceAll(root.split(path.sep).join("/") + "/", "");
  const config = ts.getParsedCommandLineOfConfigFile(
    path.resolve("tsconfig.app.json"),
    { noEmit: true },
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(error) {
        throw new Error(format(error));
      },
    },
  );
  if (config.errors.length) throw new Error(config.errors.map(format).join("\n"));

  const program = ts.createProgram(config.fileNames, config.options);
  return ts.getPreEmitDiagnostics(program).map((error) => {
    const { file, start, code } = error;
    if (!file || start === undefined) throw new Error(format(error));
    const name = path.relative(root, file.fileName);
    const { line, character } = file.getLineAndCharacterOfPosition(start);
    const message = `TS${code}: ${format(error)}`;
    return {
      workspace: name.split(path.sep)[0],
      // Moving code within a file may change the location of an existing error.
      key: `${name} ${message}`,
      description: `${name}(${line + 1},${character + 1}): error ${message}`,
    };
  });
}

if (!process.argv[2]) {
  throw new Error("Pass the path to the installed base checkout.");
}
const current = process.cwd();
const base = realpathSync(process.argv[2]);
const before = browserErrors(base);
const after = browserErrors(current);

// Consume each matching occurrence once so a duplicate error still fails CI.
const counts = new Map();
for (const { key } of before) counts.set(key, (counts.get(key) ?? 0) + 1);
const added = after.filter(({ key }) => {
  const count = counts.get(key) ?? 0;
  if (count === 0) return true;
  counts.set(key, count - 1);
  return false;
});

console.log(
  `Browser TypeScript errors: ${before.length} before, ${after.length} now, ${added.length} new.`,
);
for (const workspace of ["eg-browser", "eg-tracks"]) {
  const count = (errors) => errors.filter((error) => error.workspace === workspace).length;
  console.log(`  ${workspace}: ${count(before)} before, ${count(after)} now`);
}
for (const error of added) console.error(error.description);
if (added.length) process.exitCode = 1;
