import { getLabelAlbums, getLabelById, getLabelByLink } from '../services/label.service';
import { idParam, linkQuery } from '../validators/catalog.validators';
import { paginatedProviderQuery } from '../validators/pagination.validators';
import { providerQuery } from '../validators/provider.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const labelsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/labels/link',
        {
            schema: {
                querystring: linkQuery,
                tags: ['labels'],
                summary: 'Resolve label by provider link',
            },
        },
        async (req) => {
            const { link, provider } = req.query;
            return getLabelByLink(link, { provider });
        }
    );

    api.get(
        '/labels/:id',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['labels'],
                summary: 'Retrieve label by ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getLabelById(id, { provider });
        }
    );

    api.get(
        '/labels/:id/albums',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['labels'],
                summary: 'Retrieve label albums',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getLabelAlbums({ id, ...query, opts: { provider } });
        }
    );
};

export default labelsRoutes;
