import { getLyrics, getLyricsById, getLyricsSources, searchLyrics } from '../services/lyrics.service';
import { idParam, lyricsByIdQuery, lyricsQuery, lyricsSearchQuery } from '../validators/common.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

/* ------------------------------ Lyrics Routes ----------------------------- */

const lyricsRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/lyrics',
        {
            schema: {
                querystring: lyricsQuery,
                tags: ['lyrics'],
                summary: 'Retrieve unified lyrics with parallel multi-provider aggregation',
            },
        },
        async (req) => {
            const { track, title, artist, album, duration, durationMs, videoId, source, sources, syncedOnly } =
                req.query;
            const resolvedDurationMs =
                durationMs ?? (duration !== undefined ? Math.round(duration * 1_000) : undefined);

            return getLyrics(
                {
                    track: track ?? title ?? '',
                    artist,
                    album,
                    durationMs: resolvedDurationMs,
                    videoId,
                },
                { source, sources, syncedOnly }
            );
        }
    );

    api.get(
        '/lyrics/sources',
        {
            schema: {
                tags: ['lyrics'],
                summary: 'List supported lyrics sources and capabilities',
            },
        },
        async () => getLyricsSources()
    );

    api.get(
        '/lyrics/search',
        {
            schema: {
                querystring: lyricsSearchQuery,
                tags: ['lyrics'],
                summary: 'Search lyrics entries across searchable lyrics providers',
            },
        },
        async (req) => {
            const { source, ...query } = req.query;
            return searchLyrics(query, source);
        }
    );

    api.get(
        '/lyrics/:id',
        {
            schema: {
                params: idParam,
                querystring: lyricsByIdQuery,
                tags: ['lyrics'],
                summary: 'Retrieve lyrics by provider-specific track or lyrics ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { source } = req.query;
            return getLyricsById(id, source);
        }
    );
};

export default lyricsRoutes;
