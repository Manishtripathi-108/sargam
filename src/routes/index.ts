import { getApiDiscovery } from '../services/api.service';
import albumsRoutes from './albums.routes';
import artistsRoutes from './artists.routes';
import browseRoutes from './browse.routes';
import labelsRoutes from './labels.routes';
import lyricsRoutes from './lyrics.routes';
import playlistsRoutes from './playlists.routes';
import resolveRoutes from './resolve.routes';
import searchRoutes from './search.routes';
import songsRoutes from './songs.routes';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const apiRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    /* --------------------------- Discovery Endpoint --------------------------- */

    api.get(
        '/',
        {
            schema: {
                tags: ['discovery'],
                summary: 'API feature discovery and provider support matrix',
            },
        },
        async () => getApiDiscovery()
    );

    /* ----------------------------- Feature Routes ----------------------------- */

    await app.register(resolveRoutes);
    await app.register(searchRoutes);
    await app.register(songsRoutes);
    await app.register(albumsRoutes);
    await app.register(artistsRoutes);
    await app.register(playlistsRoutes);
    await app.register(labelsRoutes);
    await app.register(browseRoutes);
    await app.register(lyricsRoutes);
};

export default apiRoutes;
