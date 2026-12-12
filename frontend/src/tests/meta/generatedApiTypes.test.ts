/**
 * src/generated/api.ts is what scripts/api-types.mjs makes of src/generated/openapi.json, so a
 * change to the backend's schema reaches the frontend's types. (The backend's own test checks
 * that openapi.json is the schema the server serves.)
 */

import { describe, it, expect } from 'vitest';
import { generateApiTypes, SCHEMA_PATH, TYPES_PATH } from '../../../scripts/api-types.mjs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nodeRequire = eval('require') as (mod: string) => any;
const fs = nodeRequire('fs');

describe('generated API types', () => {
  it('match the committed schema', async () => {
    const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    const expected = await generateApiTypes(schema);
    const committed: string = fs.readFileSync(TYPES_PATH, 'utf8');
    expect(
      committed === expected,
      'src/generated/api.ts is out of date: run `npm run gen:api -- --types` and commit it'
    ).toBe(true);
  });
});
