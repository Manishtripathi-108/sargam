import { getAlbumById, getAlbumByLink, getAlbumSongs, getAlbumSuggestions } from '../services/album.service';
import { idParam, linkQuery } from '../validators/catalog.validators';
import { paginatedProviderQuery } from '../validators/pagination.validators';
import { providerQuery } from '../validators/provider.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const albumsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/albums/resolve',
        {
            schema: {
                querystring: linkQuery,
                tags: ['albums'],
                summary: 'Resolve album by provider link',
            },
        },
        async (req) => {
            const { link, provider } = req.query;
            return getAlbumByLink(link, { provider });
        }
    );

    api.get(
        '/albums/:id',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['albums'],
                summary: 'Retrieve album by ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getAlbumById(id, { provider });
        }
    );

    api.get(
        '/albums/:id/songs',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['albums'],
                summary: 'Retrieve album songs',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getAlbumSongs({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/albums/:id/suggestions',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['albums'],
                summary: 'Retrieve suggested albums',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getAlbumSuggestions({ id, ...query, opts: { provider } });
        }
    );
};

export default albumsRoutes;
