import {
    getArtistAlbums,
    getArtistById,
    getArtistByLink,
    getArtistPlaylists,
    getArtistRadio,
    getArtistSongs,
    getSimilarArtists,
} from '../services/artist.service';
import { idParam, linkQuery } from '../validators/catalog.validators';
import { listQuery, paginatedProviderQuery } from '../validators/pagination.validators';
import { providerQuery } from '../validators/provider.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const artistsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/artists/resolve',
        {
            schema: {
                querystring: linkQuery,
                tags: ['artists'],
                summary: 'Resolve artist by provider link',
            },
        },
        async (req) => {
            const { link, provider } = req.query;
            return getArtistByLink(link, { provider });
        }
    );

    api.get(
        '/artists/:id',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['artists'],
                summary: 'Retrieve artist by ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getArtistById(id, { provider });
        }
    );

    api.get(
        '/artists/:id/songs',
        {
            schema: {
                params: idParam,
                querystring: listQuery,
                tags: ['artists'],
                summary: 'Retrieve artist songs',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getArtistSongs({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/artists/:id/albums',
        {
            schema: {
                params: idParam,
                querystring: listQuery,
                tags: ['artists'],
                summary: 'Retrieve artist albums',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getArtistAlbums({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/artists/:id/similar',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['artists'],
                summary: 'Retrieve similar artists',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getSimilarArtists({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/artists/:id/playlists',
        {
            schema: {
                params: idParam,
                querystring: listQuery,
                tags: ['artists'],
                summary: 'Retrieve artist playlists',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getArtistPlaylists({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/artists/:id/radio',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['artists'],
                summary: 'Retrieve artist radio songs',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getArtistRadio({ id, ...query, opts: { provider } });
        }
    );
};

export default artistsRoutes;
