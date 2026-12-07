import { env, isDev } from '../config/env';
import fastifyCors from '@fastify/cors';
import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';

const cors: FastifyPluginAsync = async (app) => {
    const allowedOrigins = env.CLIENT_URLS.split(',')
        .map((u) => u.trim())
        .filter(Boolean);

    const corsOptions = {
        // Using `true` in dev dynamically reflects the request Origin so `credentials: true` remains spec-compliant
        origin: isDev ? true : allowedOrigins,
        credentials: true,
    };

    await app.register(fastifyCors, corsOptions);
};

export default fp(cors);
