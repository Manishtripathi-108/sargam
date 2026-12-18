# Sargam

Stateless music streaming aggregation API built with Fastify 5, TypeScript, and Zod. Proxies JioSaavn, Gaana, Qobuz, and Tidal into unified response models with no database storage.

### Local development

- Copy environment variables from `.env.example` to `.env` and fill in required keys.
- Store signing and decryption keys as `base64:<payload>` using standard Base64 with padding where needed. When migrating a legacy value, decode it to its original bytes first, then encode those bytes as Base64. For Qobuz signing secrets, encode the UTF-8 bytes of the signing text. Keep auth credentials and cookies literal. Musixmatch also supports `MUSIXMATCH_SECRET=auto`.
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

Vercel uses its native Fastify preset (`vercel.json` with `"framework": "fastify"` and a standalone `tsdown` build command):

- **Isolated Vercel files**: Only [vercel.json](vercel.json) and [app.mjs](app.mjs) are Vercel-specific (delete both if you stop deploying to Vercel). `vercel.json` runs `npx tsdown src/app.ts --no-config --target node22.0.0 --no-clean` to bundle [src/app.ts](src/app.ts) into `dist/app.mjs`, and [app.mjs](app.mjs) forwards Vercel requests via `app.ready()` and `app.server.emit('request', req, res)`.
- **Standalone Node**: [src/app.ts](src/app.ts) exposes `GET /` and exports `app`, while [src/server.ts](src/server.ts) runs `app.listen()` for `npm run dev` / `npm start` (`npm run build` via [tsdown.config.ts](tsdown.config.ts)).
- **Node version**: Use Node 22.18+ on the 22.x line, 24.11+ on the 24.x line, or 26+. The minimum versions match the build toolchain.
- **Environment variables**: `src/config/env.ts` validates configuration eagerly at startup, so set these in Vercel Project Settings (**Runtime** environment) before deploying:
    - **Required**: `CLIENT_URLS`, `GAANA_DECRYPTION_KEY`, `SAAVN_DECRYPTION_KEY`
    - **Optional provider/runtime**: `QOBUZ_APP_ID`, `QOBUZ_APP_SECRET`, `QOBUZ_PREVIEW_SECRET`, `QOBUZ_USER_AUTH_TOKEN`, `QOBUZ_USER_ID`, `QOBUZ_EMAIL`, `QOBUZ_PASSWORD`, `TIDAL_CLIENT_ID`, `TIDAL_CLIENT_SECRET`, `TIDAL_COUNTRY_CODE`, `KUGOU_KRC_KEY`, `QQ_3DES_KEY`, `QQ_SIGN_XOR_BYTES`, `QQ_SIGN_PART1_INDEXES`, `QQ_SIGN_PART2_INDEXES`, `QQ_QIMEI36`, `QQ_COOKIE`, `MUSIXMATCH_APP_ID`, `MUSIXMATCH_SECRET`, `LOG_LEVEL`, `HTTP_TIMEOUT_MS`

### Notes

- Stateless API: proxies JioSaavn, Gaana, Qobuz, and Tidal with no database storage.
- Validation errors follow the Zod/fastify-type-provider-zod issue format consumed by the global error handler.


## Lyrics API

Use `provider=lrclib` for lyrics lookup, search and retrieval by record ID. For example, `GET /api/lyrics?provider=lrclib&title=Blinding%20Lights&artist=The%20Weeknd&duration_ms=200040&format=structured` returns the available timing layers together. A ♪ marks a timed break between vocals of at least four seconds. See the [LRCLIB integration notes](docs/provider-notes/lrclib.md) and the [architecture and development record](docs/lyrics-architecture.md).
