# Sargam

Stateless music streaming aggregation API built with Fastify 5, TypeScript, and Zod. Proxies JioSaavn, Gaana, Qobuz, and Tidal into unified response models with no database storage.

### Local development

- Copy environment variables from `.env.example` to `.env` and fill in required keys.
- Install dependencies: `npm install`
- Start dev server with hot reload: `npm run dev`
- Type check: `npm run typecheck`
- Lint: `npm run lint`
- Build production bundle: `npm run build` (`npm start` to run `dist/server.js`)

### Sample requests

```bash
curl "http://localhost:3000/"
curl "http://localhost:3000/api"
curl "http://localhost:3000/api/search/songs?q=raga&type=song&limit=5"
```

### Deploying on Vercel

Vercel uses its native Fastify preset (`vercel.json` with `"framework": "fastify"` and `"buildCommand": "npm run build:vercel"`):

- **Vercel build & entrypoint**: `npm run build:vercel` ([tsdown.vercel.config.ts](tsdown.vercel.config.ts)) bundles [src/app.ts](src/app.ts) into a single self-contained ESM artifact (`dist/vercel.mjs`). [app.mjs](app.mjs) loads that bundle and calls `app.listen()` for Vercel's native Fastify integration.
- **Proxy headers & routes**: [src/app.ts](src/app.ts) enables `trustProxy: true`, exposes `GET /`, and exports `app` directly (`export default app;`), also consumed by [src/server.ts](src/server.ts) for standalone builds.
- **Node version**: `engines.node` requires `>=22.0.0` (matches `node:process` `loadEnvFile()` support).
- **Environment variables**: Because `src/config/env.ts` validates environment configuration eagerly at build and startup time, configure these in Vercel Project Settings (**Build & Runtime**) before deploying:
    - **Required**: `CLIENT_URLS`, `JWT_SECRET`, `GAANA_DECRYPTION_KEY`, `SAAVN_DECRYPTION_KEY`, `QOBUZ_APP_ID`
    - **Optional provider/runtime**: `QOBUZ_APP_SECRET`, `QOBUZ_USER_AUTH_TOKEN`, `QOBUZ_USER_ID`, `QOBUZ_EMAIL`, `QOBUZ_PASSWORD`, `TIDAL_CLIENT_ID`, `TIDAL_CLIENT_SECRET`, `TIDAL_COUNTRY_CODE`, `LOG_LEVEL`, `HTTP_TIMEOUT_MS`

### Notes

- Stateless API: proxies JioSaavn, Gaana, Qobuz, and Tidal with no database storage.
- Validation errors follow the Zod/fastify-type-provider-zod issue format consumed by the global error handler.
