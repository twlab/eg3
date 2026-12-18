#!/usr/bin/env node
// Preserve the original exporter and --check commands for existing mirrors.
import { run } from './genomehub.mjs';

const check = process.argv[2] === '--check';
if (process.argv.length !== (check ? 4 : 3)) {
  throw new Error('Usage: node scripts/export-genomes.mjs NEW_DIRECTORY or --check EXISTING_DIRECTORY');
}
await run([check ? 'verify' : 'export', process.argv.at(-1)]);
