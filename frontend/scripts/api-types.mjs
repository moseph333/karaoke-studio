/**
 * Generates src/generated/api.ts, the API's request and response types, from
 * src/generated/openapi.json, the schema the backend serves at /api/openapi.json.
 *
 *   npm run gen:api               the schema (python -m backend.tools.export_openapi) and the types
 *   npm run gen:api -- --types    the types alone, from the schema as committed
 *
 * Run it after changing a route or a model in backend/schemas.py and commit both files: the
 * backend's tests/tools/test_export_openapi.py fails while the schema is out of date, and
 * src/tests/meta/generatedApiTypes.test.ts while the types are. The types come from
 * openapi-typescript, which writes types only (no client code reaches the bundle); a field is
 * optional exactly when the schema does not list it as required.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const frontend = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repo = path.dirname(frontend);
export const SCHEMA_PATH = path.join(frontend, 'src', 'generated', 'openapi.json');
export const TYPES_PATH = path.join(frontend, 'src', 'generated', 'api.ts');

const HEADER = `/**
 * Generated from src/generated/openapi.json by scripts/api-types.mjs. Do not edit by hand:
 * change the backend, then run \`npm run gen:api\`.
 */

`;

/** The types file for a schema, exactly as it is committed. */
export async function generateApiTypes(schema) {
  const ast = await openapiTS(schema, { defaultNonNullable: false });
  return HEADER + astToString(ast);
}

function exportSchema() {
  const venvPython = path.join(repo, 'venv', 'bin', 'python');
  const python = process.env.PYTHON || (existsSync(venvPython) ? venvPython : 'python3');
  execFileSync(python, ['-m', 'backend.tools.export_openapi'], { cwd: repo, stdio: 'inherit' });
}

async function main() {
  if (!process.argv.includes('--types')) exportSchema();
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
  writeFileSync(TYPES_PATH, await generateApiTypes(schema));
  console.info(`Wrote ${path.relative(frontend, TYPES_PATH)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
