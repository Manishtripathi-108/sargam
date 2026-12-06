import { env } from './config/env';
import { createLoggerConfig } from './config/logger';
import corsPlugin from './plugins/cors';
import registerErrorHandler from './plugins/error-handler';
import jwtPlugin from './plugins/jwt';
import successPlugin from './plugins/success';
import apiRoutes from './routes/index';
import fastify from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

const app = fastify({
    logger: createLoggerConfig(),
    // * Trust reverse-proxy headers (X-Forwarded-*) from edge platforms such as Vercel.
    trustProxy: true,
}).withTypeProvider<ZodTypeProvider>();

app.register(corsPlugin);
app.register(jwtPlugin);
app.register(successPlugin);

// * Zod compilers must be set before routes register so request/response schemas bind to Zod.
app.setSerializerCompiler(serializerCompiler);
app.setValidatorCompiler(validatorCompiler);

app.get(
    '/',
    {
        schema: {
            tags: ['health'],
            summary: 'Service status check',
        },
    },
    async () => ({ service: env.APP_NAME, status: 'ok', docs: '/api' })
);

app.register(apiRoutes, { prefix: '/api' });

registerErrorHandler(app);

export default app;
