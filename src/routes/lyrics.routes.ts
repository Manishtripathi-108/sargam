import { getLyrics, searchLyrics } from '../services/lyrics.service';
import { lyricsQuery, lyricsSearchQuery } from '../validators/common.validators';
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
                summary: 'Lookup track lyrics by metadata in the requested format',
            },
        },
        async (req) => {
            const { title, artist, album, duration, isrc, format, provider, videoId } = req.query;
            return getLyrics(
                {
                    title,
                    artist,
                    album,
                    durationMs: duration,
                    isrc,
                    format,
                    videoId,
                },
                { provider }
            );
        }
    );

    api.get(
        '/lyrics/search',
        {
            schema: {
                querystring: lyricsSearchQuery,
                tags: ['lyrics'],
                summary: 'Search lightweight lyrics track candidates',
            },
        },
        async (req) => {
            const { q, artist, album, duration } = req.query;
            return searchLyrics({
                q,
                artist,
                album,
                durationMs: duration,
            });
        }
    );
};

export default lyricsRoutes;
