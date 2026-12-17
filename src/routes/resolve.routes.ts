import { resolveLink } from '../services/resolve.service';
import { resolveQuery } from '../validators/catalog.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const resolveRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/resolve',
        {
            schema: {
                querystring: resolveQuery,
                tags: ['resolve'],
                summary: 'Auto-detect and resolve any supported provider streaming URL',
            },
        },
        async (req) => {
            const { link, provider, type } = req.query;
            return resolveLink({ link, provider, type });
        }
    );
};

export default resolveRoutes;
