import {
    getPlaylistById,
    getPlaylistByLink,
    getPlaylistSongs,
    getPlaylistSuggestions,
} from '../services/playlist.service';
import { idParam, linkQuery } from '../validators/catalog.validators';
import { paginatedProviderQuery } from '../validators/pagination.validators';
import { providerQuery } from '../validators/provider.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const playlistsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/playlists/resolve',
        {
            schema: {
                querystring: linkQuery,
                tags: ['playlists'],
                summary: 'Resolve playlist by provider link',
            },
        },
        async (req) => {
            const { link, provider } = req.query;
            return getPlaylistByLink(link, { provider });
        }
    );

    api.get(
        '/playlists/:id',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['playlists'],
                summary: 'Retrieve playlist by ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getPlaylistById(id, { provider });
        }
    );

    api.get(
        '/playlists/:id/songs',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['playlists'],
                summary: 'Retrieve playlist songs',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getPlaylistSongs({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/playlists/:id/suggestions',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['playlists'],
                summary: 'Retrieve playlist suggestions',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getPlaylistSuggestions({ id, ...query, opts: { provider } });
        }
    );
};

export default playlistsRoutes;
