import {
    getRelatedSongs,
    getSongById,
    getSongByLink,
    getSongLyrics,
    getSongsByIds,
    getSongStream,
    getSongStreams,
    getSongSuggestions,
} from '../services/song.service';
import {
    batchIdsQuery,
    idParam,
    linkQuery,
    providerQuery,
    songRelatedQuery,
    streamQuery,
    suggestionsQuery,
} from '../validators/common.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const songsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/songs/batch',
        {
            schema: {
                querystring: batchIdsQuery,
                tags: ['songs'],
                summary: 'Retrieve multiple songs by comma-separated IDs',
            },
        },
        async (req) => {
            const { ids, provider } = req.query;
            return getSongsByIds(ids, { provider });
        }
    );

    api.get(
        '/songs/resolve',
        {
            schema: {
                querystring: linkQuery,
                tags: ['songs'],
                summary: 'Resolve song by provider link',
            },
        },
        async (req) => {
            const { link, provider } = req.query;
            return getSongByLink(link, { provider });
        }
    );

    api.get(
        '/songs/:id',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['songs'],
                summary: 'Retrieve song by ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getSongById(id, { provider });
        }
    );

    api.get(
        '/songs/:id/suggestions',
        {
            schema: {
                params: idParam,
                querystring: suggestionsQuery,
                tags: ['songs'],
                summary: 'Retrieve similar/suggested songs',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getSongSuggestions({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/songs/:id/stream',
        {
            schema: {
                params: idParam,
                querystring: streamQuery,
                tags: ['songs'],
                summary: 'Retrieve one selected stream for a song',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getSongStream({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/songs/:id/streams',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['songs'],
                summary: 'Retrieve all available stream qualities for a song',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getSongStreams(id, { provider });
        }
    );

    api.get(
        '/songs/:id/lyrics',
        {
            schema: {
                params: idParam,
                querystring: providerQuery,
                tags: ['songs'],
                summary: 'Retrieve song lyrics',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider } = req.query;
            return getSongLyrics(id, { provider });
        }
    );

    api.get(
        '/songs/:id/related',
        {
            schema: {
                params: idParam,
                querystring: songRelatedQuery,
                tags: ['songs'],
                summary: 'Retrieve related songs by same artist or actor',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getRelatedSongs({ id, ...query, opts: { provider } });
        }
    );
};

export default songsRoutes;
