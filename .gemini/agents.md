# Sargam - Agent Instructions

> Music streaming aggregation API built with **Fastify 5 + TypeScript + Zod**.
> Proxies Saavn, Gaana, Qobuz, and Tidal into a unified response format.

---

## Branch Scope

Before editing, check the current Git branch and identify the feature it represents. Keep changes scoped to that feature. For example, on `lyrics`, limit edits to the implementation, tests, documentation, and configuration needed for lyrics. Changes to any other feature require an explicit user request.

---

## Architecture - The Flow (never break this)

```
Request → Route → Service → Provider → External API
                                ↑
                          resolveProvider()
                          (src/providers/index.ts)
```

### Layer responsibilities

| Layer          | Directory         | Does                                                          | Does NOT                                     |
| -------------- | ----------------- | ------------------------------------------------------------- | -------------------------------------------- |
| **Routes**     | `src/routes/`     | Validate input (Zod schemas), extract params, call service    | Business logic, provider logic, direct HTTP  |
| **Services**   | `src/services/`   | Orchestrate providers via `resolveProvider()`, error wrapping | HTTP calls, data mapping, route registration |
| **Providers**  | `src/providers/`  | `index.ts` provider registry & `{name}/` provider modules     | Route registration, validation               |
| **Plugins**    | `src/plugins/`    | Cross-cutting concerns (CORS, error handler, success)         | Business logic                               |
| **Types**      | `src/types/`      | Type definitions, core response shapes, provider API models   | Runtime logic                                |
| **Validators** | `src/validators/` | Zod schemas and type exports                                  | Anything else                                |
| **Utils**      | `src/utils/`      | Pure utility functions                                        | Side effects, business logic                 |

---

## Constraints - Rules that must NEVER be broken

### 1. Provider Pattern

- Every music provider lives in `src/providers/{name}/` with this structure:
    - `index.ts` - single aggregation export object
    - `{name}.client.ts` - Axios instance + interceptors
    - `{name}.routes.ts` - API endpoint constants (as `const` object)
    - `{name}.mapper.ts` (if applicable) - maps raw API response → core models
    - `{name}.search.ts`, `{name}.songs.ts`, `{name}.albums.ts`, `{name}.artists.ts`, `{name}.playlists.ts` - domain modules
- The providers root `src/providers/index.ts` acts as the registry and single entry point exporting `resolveProvider()`, `providerRegistry`, and `ServiceOptions`.
- Provider objects **must** expose: `{ search, songs, albums, artists, playlists }` (minimum)
- Adding a provider = add to `providerEnum` in `src/validators/common.validators.ts` AND to `providerRegistry` in `src/providers/index.ts`

### 2. Unified Core Models

- All providers map to the same core types in `src/types/core/`:
    - `Song`, `SongBase`, `Album`, `AlbumBase`, `Artist`, `ArtistBase`, `Playlist`, `PlaylistBase`
    - `ImageAsset` (`{ low, medium, high, ultra, original }`)
    - `Paginated<T>` (`{ items, total, limit, offset, hasNext }`)
    - Search types: `GlobalSearchResult`, `SearchSong`, `SearchAlbum`, `SearchArtist`, `SearchPlaylist`, `SearchParams`, `GlobalSearchParams`
- **Never change core model shapes** without updating ALL provider mappers

### 3. Validation & Routes

- Use **Zod schemas** for all route input validation via `fastify-type-provider-zod` (`const api = app.withTypeProvider<ZodTypeProvider>();`)
- All validators live in `src/validators/common.validators.ts`, organized by domain with 80-character section banners (`Primitives`, `Providers`, `Pagination`, `Search`, `Browse`, `Music`, `Type Exports`) so they can split cleanly into `src/schemas/` as Sargam grows
- Pagination (`limit` 1..100 default `10`, `offset` >= 0 default `0`, derived `page`), `link` (required `link` query param, no `url` alias), and deduplicated `batchIdsQuery` are validated once in Zod
- Compose schemas with shared primitives/builders (`createPaginatedQuery`) instead of duplicating defaults or page math
- Every route must define `schema.tags` and `schema.summary`, destructure `req.params` and `{ provider, ...query } = req.query` consistently, and never leak `provider` or use inline `req.query.*` repetition
- Type exports derive from schemas: `z.infer<typeof schema>`

### 4. Error Handling

- Use `AppError` from `src/utils/error.utils.ts` for all thrown errors
- Use `executeProvider()` / `wrapError()` in services - it re-throws `AppError` and `AxiosError`, wraps unexpected errors
- Use `assertData()` for null/empty checks
- The global error handler in `src/plugins/error-handler.ts` handles: Zod validation → AppError → Axios (504 on timeout) → generic (redacting 500 internal details in prod)
- **Never** swallow errors silently. Always log or re-throw

### 5. Response Envelope

- The `success` plugin automatically wraps all 2xx JSON responses in a uniform `{ success: true, data: T }` envelope
- **Never** manually add `success` to route return values - the plugin handles it
- Error responses follow: `{ statusCode, error, message, success: false }` (and pass through unwrapped)

### 6. Type Safety

- `strict: true` in tsconfig - **never disable**
- `noImplicitAny: true` - **never disable**
- Use `type` imports (`import type { ... }`) - enforced by ESLint
- No `any` - `@typescript-eslint/no-explicit-any: error`
- All streaming providers in `src/providers/index.ts` must satisfy `MusicProvider` (`src/providers/provider.types.ts`)

### 7. Module System

- ESM only (`"type": "module"` in package.json, `"module": "ESNext"`, `"moduleResolution": "Bundler"` in tsconfig)
- Extensionless relative imports in TypeScript source - bundled into a single ESM artifact by `tsdown` (`npm run build` -> `dist/server.js` via `tsdown.config.ts` for standalone Node; `vercel.json` `buildCommand` -> `dist/app.mjs` loaded by root `app.mjs` ahead of `src/app.ts` on Vercel)
- `src/app.ts` exposes `GET /` and exports `app` (`export default app;`), while `src/server.ts` starts `app.listen()` unconditionally for standalone Node (`npm run dev` / `npm start`)
- **Never** use `require()` or CommonJS
- **Never** append `.js` extensions to TypeScript imports

### 8. Secrets & Decryption

- `src/utils/decrypt.utils.ts` handles Gaana AES-128-CBC and Saavn DES-ECB decryption
- **Never** log decryption keys, secrets, or tokens
- **Never** commit `.env` - only `.env.example`

### 9. Logging

- Fastify uses **Pino** natively
- Dev: `pino-pretty` with colorized output, level from `LOG_LEVEL` env (default `debug`)
- Prod: structured JSON logs, level from `LOG_LEVEL` env (default `info`)
- Use `req.log` inside route handlers, `app.log` in plugins
- Log levels: `fatal` > `error` > `warn` > `info` > `debug` > `trace`

### 10. Testing & Bruno Docs

- **Bruno (OpenCollection 1.0.0)** for API testing and documentation in `bruno/`
- Keep `bruno/opencollection.yml`, `<Folder>/folder.yml`, and request `.yml` files aligned with Fastify routes (`tags`, `description` matching route `summary`, `params[].description`, and Markdown `docs`)
- Environments: `local` (`http://localhost:4000`), `production`

---

## Reference Material (`Music Api` Workspace Folder)

- Use the **`Music Api`** folder from the workspace for better results when inspecting or extending provider integrations-it contains previously built provider projects with working upstream endpoints, headers, query shapes, payload quirks, and decryption/signing flows.
- Because those reference projects are **not unified**, adapt every pattern to Sargam's layered architecture, unified core models (`src/types/core/`), Zod validation, and error handling-and verify upstream behavior live before shipping.

---

## Commenting & Documentation

### 1. Core Philosophy: The "One-Year Return" Rule

Write comments assuming another developer-or your future self-is returning to the file a year later. Keep code clean, scannable, and high-signal.

- **Prioritize signal over noise:** Never add redundant comments that merely restate what the code does (e.g., `// increment counter`, `// register plugins`).
- **Explain how non-obvious functions work.** For a parser, matcher, or multi-request lookup, describe its input, the main transformations, and why their order matters. Place short comments beside the steps a reader would struggle to reconstruct. A small example can clarify a wire format, unit conversion, or index mapping.
- **Self-documenting code first:** Prefer expressive symbol names and clear structure; add comments only where intent or external context would otherwise be lost.

### 2. JSDoc Standards for Types & Interfaces

Apply JSDoc (`/** ... */`) strategically-not on every trivial alias, but consistently across **core domain types** (`src/types/core/`), **shared interfaces** (`src/providers/provider.types.ts`), **API/env contracts** (`src/validators/common.validators.ts`, `src/config/env.ts`), and **complex utility types** (`src/types/helper.types.ts`):

- **Convey purpose and domain context:** Explain _what_ the type represents, _why_ it exists, and _where/how_ it is used.
- **Document non-obvious properties:** Add brief inline JSDoc comments on fields whose units (e.g., `_ms`, Hz, kbps), format, nullability behavior, or business constraint is not self-evident from the name.
- **Skip the obvious:** Omit JSDoc on self-explanatory fields (`id`, `name`), simple local types, or boilerplate definitions that add visual clutter without clarity.

### 3. Better Comments Conventions

Format inline comments using **Better Comments** prefixes purposefully and sparingly so critical notes stand out during code scans:

- `// *` **(Highlight / Important Information):** Key architectural notes, ordering invariants, or critical multi-step execution notes.
- `// !` **(Warning / Critical Caveat):** Fragile logic, intentional side effects, security rules, race-condition guards, or provider traps that must not be casually refactored.
- `// ?` **(Question / Assumption):** Open architectural questions, unverified upstream API behaviors, or assumptions needing future verification.
- `// TODO:` **(Actionable Task):** Concrete, scoped follow-up work or tracked technical debt with brief context.

### 4. Section Banners

Use 80-character block-comment banners to separate logical sections or feature blocks (centered dashes inside `/* ... */`, never `// ... //`):

```ts
/* ------------------------ Provider Support Helpers ------------------------ */
```

### Formatting & Conventions

- **Prettier**: 4-space indent, single quotes, trailing commas (es5), 120 char width, LF line endings
- **ESLint**: strict TypeScript checking (`strictTypeChecked` rules), `import type` enforced
- **Naming**: files use `kebab-case` with dot-delimited suffixes (e.g., `search.routes.ts`, `saavn.mapper.ts`)
- **Imports**: sorted by `@trivago/prettier-plugin-sort-imports`

---

## Adding a New Feature - Checklist

### New Provider

1. Create `src/providers/{name}/` with all required files
2. Add provider-specific types in `src/types/{name}/`
3. Add to `providerEnum` in `src/validators/common.validators.ts`
4. Add to `providerRegistry` in `src/providers/index.ts`
5. Add env vars to `.env.example` and `src/config/env.ts` schema
6. Add Bruno requests, `folder.yml`, and Markdown `docs` in `bruno/{Name}/`
7. Add docs in `docs/provider-notes/{name}.md`

### New Route

1. Add/update route handler in `src/routes/` with Zod validation, `tags`, `summary`, and uniform destructuring
2. Create/update service in `src/services/`
3. Register in `src/routes/index.ts`
4. Add/update corresponding Bruno request `.yml` with `tags`, `description`, param docs, and `docs`
5. Use `app.withTypeProvider<ZodTypeProvider>()` as `api` in every route file

### New Utility

1. Add to `src/utils/` with `{name}.utils.ts` naming and re-export from `src/utils/index.ts`
2. Pure functions only - no side effects
3. Add JSDoc with `@example`

### Completing a Feature

- At the end of every completed feature or change set, suggest a Conventional Commit message (e.g., `feat: ...`, `fix: ...`, `refactor: ...`, `docs: ...`) summarizing the changes made.

---

## Environment Variables

Validated eagerly at startup in `src/config/env.ts`. Signing and decryption keys use `base64:<payload>` with canonical padding. Auth credentials and cookies are literal strings.

| Variable                | Purpose                                                         |
| ----------------------- | --------------------------------------------------------------- |
| `NODE_ENV`              | Runtime mode (`development`, `production`, `test`)              |
| `PORT`                  | Server port (default `3000`)                                    |
| `LOG_LEVEL`             | Pino log level override (`debug` in dev, `info` prod)           |
| `CLIENT_URLS`           | CORS origins (comma-separated)                                  |
| `HTTP_TIMEOUT_MS`       | External HTTP timeout in ms (default `10000`)                   |
| `GAANA_DECRYPTION_KEY`  | Gaana AES-128-CBC stream key (16 bytes)                         |
| `SAAVN_DECRYPTION_KEY`  | Saavn DES-ECB stream key (8 bytes)                              |
| `QOBUZ_APP_ID`          | Optional Qobuz API app ID (auto-extracted from bundle if unset) |
| `QOBUZ_APP_SECRET`      | Optional Qobuz bundle secret (auto-extracted if unset)          |
| `QOBUZ_PREVIEW_SECRET`  | Optional Qobuz preview signature secret (default `preview`)     |
| `TIDAL_CLIENT_ID`       | Tidal OAuth client ID                                           |
| `TIDAL_CLIENT_SECRET`   | Tidal OAuth client secret                                       |
| `TIDAL_COUNTRY_CODE`    | Tidal catalog country code (default `US`)                       |
| `KUGOU_KRC_KEY`         | Kugou KRC XOR key (16 bytes)                                    |
| `QQ_3DES_KEY`           | QQ QRC 24-byte 3DES-ECB key                                     |
| `QQ_SIGN_XOR_BYTES`     | QQ `zzc` 20-byte scramble mask                                  |
| `QQ_SIGN_PART1_INDEXES` | QQ `zzc` part-1 SHA-1 hex indexes                               |
| `QQ_SIGN_PART2_INDEXES` | QQ `zzc` part-2 SHA-1 hex indexes                               |
| `QQ_QIMEI36`            | QQ `musicu.fcg` QIMEI36 device identifier                       |
| `MUSIXMATCH_APP_ID`     | Musixmatch `app_id` (default `community-app-v1.0`)              |
| `MUSIXMATCH_SECRET`     | Musixmatch HMAC-SHA256 secret (or `auto` for bundle extraction) |

---

## Commands

| Command             | Purpose                                     |
| ------------------- | ------------------------------------------- |
| `npm run dev`       | Start dev server (tsx watch)                |
| `npm run build`     | Bundle standalone server (`dist/server.js`) |
| `npm run typecheck` | TypeScript type checking (`tsc`)            |
| `npm start`         | Run bundled JS (`node dist/server.js`)      |
| `npm run lint`      | ESLint check                                |
| `npm run format`    | Prettier format                             |

---

## Performance & Resilience Guidelines

- Provider clients are built with `createHttpClient()` (`src/utils/http.utils.ts`) - handles timeouts (`HTTP_TIMEOUT_MS`), browser-header rotation, and auth/param hooks
- Pagination is validated once in Zod schemas (`src/validators/common.validators.ts`) with derived `page` - never normalize pagination inside services/providers
- Image URLs are upgraded to HTTPS via `upgradeToHttps()` - always use it
- User agents and browser headers are randomized per request automatically via `createHttpClient()`

---

## What NOT to do

- ❌ Don't add business logic to routes - delegate to services
- ❌ Don't call external APIs from services - delegate to providers
- ❌ Don't create new Axios instances outside provider clients
- ❌ Don't use `console.log` - use Fastify's Pino logger (`app.log` / `req.log`)
- ❌ Don't add `success` field manually - the plugin handles it
- ❌ Don't use CommonJS (`require`, `module.exports`)
- ❌ Don't skip Zod validation on routes or re-normalize pagination/defaults downstream
- ❌ Don't commit `.env` or log secrets
- ❌ Don't create circular imports between layers
- ❌ Don't clutter code with redundant comments on self-explanatory statements
