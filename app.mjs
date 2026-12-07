// * Explicit `fastify` import lets Vercel's Fastify detector select this root entrypoint ahead of `src/app.ts` and forward requests into bundled `dist/app.mjs`.
import app from './dist/app.mjs';
import 'fastify';

let readyPromise;

export default async function handler(req, res) {
    readyPromise ??= app.ready().catch((err) => {
        readyPromise = undefined;
        throw err;
    });
    await readyPromise;
    app.server.emit('request', req, res);
}
