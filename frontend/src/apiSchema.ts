/**
 * Named access to the API's generated types (src/generated/api.ts, from the backend's OpenAPI
 * schema; `npm run gen:api` regenerates them).
 *
 * - `ApiSchema<'LyricLineSchema'>` is one of the backend's models as the schema describes it.
 * - `RequestBody<'/api/project/{project_id}/lyrics', 'put'>` is the JSON body a route takes.
 *   Check a body against it with `satisfies`, so a field the route does not know, or a wrong
 *   type, fails the build: `JSON.stringify({ lines } satisfies RequestBody<…>)`.
 * - `Sent<T, …>` reads a model the way the server sends it, where that differs from what a
 *   client may send (see each use in types.ts).
 */

import type { components, paths } from './generated/api';

export type ApiSchema<Name extends keyof components['schemas']> = components['schemas'][Name];

type Method = 'get' | 'put' | 'post' | 'patch' | 'delete';

export type RequestBody<Path extends keyof paths, M extends Method> = paths[Path][M] extends {
  requestBody?: { content: { 'application/json': infer Body } };
}
  ? Body
  : never;

/** The keys of T that it may leave out. */
type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];

/**
 * A model as the server sends it: the `Filled` fields always carry a value, and the other
 * fields the model may leave out are left out rather than sent as null. Required fields stay
 * as they are. The fields themselves, and their types, are the model's, so a field renamed or
 * retyped on the backend changes this too.
 */
export type Sent<T, Filled extends keyof T = never> = Omit<T, Filled | OptionalKeys<T>> & {
  [K in Filled]-?: NonNullable<T[K]>;
} & {
  [K in Exclude<OptionalKeys<T>, Filled>]?: NonNullable<T[K]>;
};
