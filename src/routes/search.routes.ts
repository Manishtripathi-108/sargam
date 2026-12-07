import { globalSearch, searchAlbums, searchArtists, searchPlaylists, searchSongs } from '../services/search.service';
import { globalSearchQuery, searchQuery } from '../validators/common.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const searchRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/search',
        {
            schema: {
                querystring: globalSearchQuery,
                tags: ['search'],
                summary: 'Global search',
            },
        },
        async (req) => {
            const { q, provider, ...query } = req.query;
            return globalSearch({ query: q, ...query, opts: { provider } });
        }
    );

    api.get(
        '/search/songs',
        {
            schema: {
                querystring: searchQuery,
                tags: ['search'],
                summary: 'Search songs',
            },
        },
        async (req) => {
            const { q, provider, ...query } = req.query;
            return searchSongs({ query: q, ...query, opts: { provider } });
        }
    );

    api.get(
        '/search/albums',
        {
            schema: {
                querystring: searchQuery,
                tags: ['search'],
                summary: 'Search albums',
            },
        },
        async (req) => {
            const { q, provider, ...query } = req.query;
            return searchAlbums({ query: q, ...query, opts: { provider } });
        }
    );

    api.get(
        '/search/artists',
        {
            schema: {
                querystring: searchQuery,
                tags: ['search'],
                summary: 'Search artists',
            },
        },
        async (req) => {
            const { q, provider, ...query } = req.query;
            return searchArtists({ query: q, ...query, opts: { provider } });
        }
    );

    api.get(
        '/search/playlists',
        {
            schema: {
                querystring: searchQuery,
                tags: ['search'],
                summary: 'Search playlists',
            },
        },
        async (req) => {
            const { q, provider, ...query } = req.query;
            return searchPlaylists({ query: q, ...query, opts: { provider } });
        }
    );
};

export default searchRoutes;
