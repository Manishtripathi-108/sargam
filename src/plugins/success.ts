import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

const successPlugin: FastifyPluginAsync = async (app) => {
    // * Matches FastifyReply.success module augmentation in `src/types/fastify.d.ts`.
    app.decorateReply('success', true);

    app.addHook('onRequest', (_req, reply, done) => {
        reply.success = true;
        done();
    });

    app.addHook('preSerialization', async (req, reply, payload) => {
        try {
            // ! Skip wrapping error payloads, buffers, and streaming responses.
            if (reply.statusCode >= 400 || !reply.success) {
                return payload;
            }

            const isBuffer = Buffer.isBuffer(payload);
            const isStream =
                payload !== null &&
                typeof payload === 'object' &&
                'pipe' in payload &&
                typeof (payload as { pipe?: unknown }).pipe === 'function';

            if (isBuffer || isStream) {
                return payload;
            }

            // * Avoid double-wrapping payloads already formatted as an envelope.
            if (
                payload !== null &&
                typeof payload === 'object' &&
                !Array.isArray(payload) &&
                'success' in payload &&
                'data' in payload
            ) {
                return payload;
            }

            return {
                success: true,
                data: payload,
            };
        } catch (err) {
            // ! Never throw inside preSerialization hooks; fall back to a safe failure payload.
            app.log.debug({ err, url: req.url, method: req.method }, 'success-plugin:wrap-failed');
            return { success: false, data: payload };
        }
    });
};

export default fp(successPlugin);
