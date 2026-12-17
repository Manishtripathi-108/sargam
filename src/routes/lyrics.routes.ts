import { getLyrics, getLyricsById, getLyricsProviders, searchLyrics } from '../services/lyrics.service';
import {
    lyricsOutputQuery,
    lyricsProvidersQuery,
    lyricsQuery,
    lyricsSearchQuery,
    lyricsTrackParams,
} from '../validators/lyrics.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const lyricsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.addHook('onRequest', async (_req, reply) => {
        reply.header('Cache-Control', 'no-store');
    });

    api.get(
        '/lyrics',
        {
            schema: {
                querystring: lyricsQuery,
                tags: ['lyrics'],
                summary: 'Look up lyrics by track metadata or ISRC',
            },
        },
        async ({ query, signal, log }) => getLyrics(query, { signal, log })
    );

    api.get(
        '/lyrics/search',
        {
            schema: {
                querystring: lyricsSearchQuery,
                tags: ['lyrics'],
                summary: 'Search for lyrics track candidates',
            },
        },
        async ({ query, signal, log }) => searchLyrics(query, { signal, log })
    );

    api.get(
        '/lyrics/tracks/:provider/:id',
        {
            schema: {
                params: lyricsTrackParams,
                querystring: lyricsOutputQuery,
                tags: ['lyrics'],
                summary: 'Retrieve lyrics by provider and track ID',
            },
        },
        async ({ params, query, signal, log }) => getLyricsById(params, query, { signal, log })
    );

    api.get(
        '/lyrics/providers',
        {
            schema: {
                querystring: lyricsProvidersQuery,
                tags: ['lyrics'],
                summary: 'List lyrics providers and capabilities',
            },
        },
        async () => getLyricsProviders()
    );
};

export default lyricsRoutes;
