import { importGenArk } from './genark.mjs';
import { catalog } from './catalog.mjs';
import { exportGenomes } from './export.mjs';

const usage = `Usage: node genomehub.cjs COMMAND
  export GENOMES         Export the bundled assemblies to a new directory
  verify GENOMES         Validate a published catalog offline
  split GENOMES SOURCE   Create editable files in a new directory
  genark ID_OR_LIST SOURCE [--cache DIR | --offline DIR]
                         Add GenArk assemblies using UCSC metadata or a saved copy
  check SOURCE           Check the editable catalog offline
  build SOURCE GENOMES   Generate or update the published JSON files locally`;

export async function main(args) {
  const [command, input, output] = args;
  try {
    if (command === '--help' || command === '-h') return console.log(usage);
    if (args.length === 2 && input && command === 'export') return exportGenomes(input);
    if (command === 'genark' && input && output && !output.startsWith('--') && (args.length === 3 ||
        (args.length === 5 && ['--cache', '--offline'].includes(args[3]) && args[4]))) {
      return await importGenArk(...args.slice(1));
    }
    const single = ['check', 'verify'].includes(command) && args.length === 2;
    const pair = ['split', 'build'].includes(command) && args.length === 3 && output;
    if (!input || !(single || pair)) throw new Error(usage);
    catalog(command, input, output);
  } catch (error) {
    console.error('GenomeHub: ' + error.message);
    process.exitCode = 1;
  }
}
