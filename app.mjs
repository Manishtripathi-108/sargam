// * Explicit `fastify` import lets Vercel's Fastify detector select this root entrypoint ahead of `src/app.ts`.
import app from './dist/vercel.mjs';
import 'fastify';
import process from 'node:process';

const port = Number(process.env.PORT) || 3000;

// * Await Fastify plugin readiness before invoking `app.listen()` so Vercel's listen hook captures `http.Server` immediately without a 1s cold-start race.
await app.ready();

// * Vercel's `@vercel/fastify` runtime intercepts `http.Server.listen()` from `app.listen()` natively (no custom `(req, res)` adapter needed).
void app.listen({ port, host: '0.0.0.0' }).catch((err) => {
    app.log.error(err);
    process.exit(1);
});

export default app;
