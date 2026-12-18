import { getLyrics, getLyricsById, getLyricsProviders, searchLyrics } from '../services/lyrics.service';
import {
    lyricsProvidersQuery,
    lyricsQuery,
    lyricsSearchQuery,
    lyricsTrackParams,
    lyricsTrackQuery,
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
                summary: 'Look up lyrics by track title and artist',
            },
        },
        async ({ query: { provider, track, ...output } }) => getLyrics(track, output, provider)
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
        async ({ query: { provider, ...query } }) => searchLyrics(query, provider)
    );

    api.get(
        '/lyrics/tracks/:id',
        {
            schema: {
                params: lyricsTrackParams,
                querystring: lyricsTrackQuery,
                tags: ['lyrics'],
                summary: 'Retrieve lyrics by provider and track ID',
            },
        },
        async ({ params: { id }, query: { provider, ...output } }) => getLyricsById(id, output, provider)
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
