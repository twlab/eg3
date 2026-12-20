import Ajv from "ajv";
import genomeDataSchema from "./genomeDataSchema.json";

// Used by the CLI, tests and source consumers. Production browser builds
// precompile this validator in eg-browser/scripts/genomeValidator.mjs.
export default new Ajv({ allErrors: true }).compile(genomeDataSchema);
