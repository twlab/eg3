// Generate the download from the same checkout as the documentation.
import { readFileSync, writeFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { bundle } from './genomehub.mjs';

const zip = zipSync({
  'eg3-genomehub-tools': {
    'genomehub.cjs': strToU8(bundle()),
    'genark-pilot.tsv': readFileSync(new URL('./genomehub/genark-pilot.tsv', import.meta.url)),
    'README.md': readFileSync(new URL('./genomehub/README.md', import.meta.url)),
    'LICENSE.txt': readFileSync(new URL('../LICENSE.txt', import.meta.url)),
  },
}, { mtime: new Date(2000, 0, 1) });
writeFileSync(new URL('../docs/static/downloads/eg3-genomehub-tools.zip', import.meta.url), zip);
