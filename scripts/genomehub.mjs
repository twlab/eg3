#!/usr/bin/env node
// Build with the same models and parsers that ship with this checkout.
import { buildSync } from 'esbuild';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function bundle() {
  const { outputFiles, metafile } = buildSync({
    absWorkingDir: root, metafile: true,
    entryPoints: ['scripts/genomehub/cli.mjs'],
    bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node22',
    loader: { '.js': 'jsx' },
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'eof',
    banner: { js: '/*\n' + readFileSync(new URL('../LICENSE.txt', import.meta.url), 'utf8') + '\n*/' },
    footer: { js: 'if (require.main === module) module.exports.main(process.argv.slice(2));' },
  });
  // Keep the license notices with the single-file download.
  const packages = new Set(Object.keys(Object.values(metafile.outputs)[0].inputs)
    .map(input => input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
  const notices = [...packages].sort().map(dir => {
    const folder = join(root, dir);
    const file = readdirSync(folder).find(name => /^license(\.md|\.txt)?$/i.test(name));
    if (!file) throw new Error('Missing license for ' + dir);
    return [dir, ...readFileSync(join(folder, file), 'utf8').split('\n')].map(line => '// ' + line).join('\n');
  });
  return outputFiles[0].text + '\n' + notices.join('\n\n') + '\n';
}

export async function run(args) {
  const code = bundle();
  if (args[0] === 'bundle') {
    if (args.length !== 2 || !args[1].endsWith('.cjs')) throw new Error('Specify a new .cjs filename');
    writeFileSync(args[1], code, { flag: 'wx' });
    return;
  }
  const temp = mkdtempSync(join(tmpdir(), 'eg3-genomehub-'));
  try {
    const file = join(temp, 'genomehub.cjs');
    writeFileSync(file, code);
    await createRequire(import.meta.url)(file).main(args);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await run(process.argv.slice(2));
}
