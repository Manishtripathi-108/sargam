import 'fastify';

declare module 'fastify' {
    interface FastifyReply {
        /** Internal per-request flag set to `false` by `error-handler.ts` so `success.ts` skips wrapping errors. */
        success: boolean;
    }
}
