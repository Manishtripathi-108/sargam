import {
    getAlbumsByYear,
    getBrowseAlbums,
    getBrowseModules,
    getCharts,
    getFeaturedPlaylists,
    getGenreById,
    getGenres,
    getMoods,
    getNewReleases,
    getStations,
    getStationSongs,
    getTopSearches,
    getTopShows,
    getTrending,
} from '../services/browse.service';
import {
    albumsByYearQuery,
    browsePaginatedQuery,
    browseTrendingQuery,
    stationSongsQuery,
    yearParam,
} from '../validators/browse.validators';
import { idParam } from '../validators/catalog.validators';
import { paginatedProviderQuery } from '../validators/pagination.validators';
import { providerQuery } from '../validators/provider.validators';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const browseRoutes: FastifyPluginAsync = async (app) => {
    const api = app.withTypeProvider<ZodTypeProvider>();

    api.get(
        '/browse/modules',
        {
            schema: {
                querystring: providerQuery,
                tags: ['browse'],
                summary: 'Retrieve browse overview modules',
            },
        },
        async (req) => {
            const { provider } = req.query;
            return getBrowseModules({ provider });
        }
    );

    api.get(
        '/browse/trending',
        {
            schema: {
                querystring: browseTrendingQuery,
                tags: ['browse'],
                summary: 'Retrieve trending songs, albums, or playlists',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getTrending({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/charts',
        {
            schema: {
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve music charts',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getCharts({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/new-releases',
        {
            schema: {
                querystring: browsePaginatedQuery,
                tags: ['browse'],
                summary: 'Retrieve new album releases',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getNewReleases({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/albums',
        {
            schema: {
                querystring: browsePaginatedQuery,
                tags: ['browse'],
                summary: 'Retrieve browse albums',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getBrowseAlbums({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/albums/year/:year',
        {
            schema: {
                params: yearParam,
                querystring: albumsByYearQuery,
                tags: ['browse'],
                summary: 'Retrieve top albums by release year',
            },
        },
        async (req) => {
            const { year } = req.params;
            const { provider, ...query } = req.query;
            return getAlbumsByYear({ ...query, year, opts: { provider } });
        }
    );

    api.get(
        '/browse/featured-playlists',
        {
            schema: {
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve featured playlists',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getFeaturedPlaylists({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/genres',
        {
            schema: {
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve browse genres',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getGenres({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/genres/:id',
        {
            schema: {
                params: idParam,
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve genre details by ID',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getGenreById({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/moods',
        {
            schema: {
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve browse moods',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getMoods({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/stations',
        {
            schema: {
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve radio stations',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getStations({ ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/stations/:id/songs',
        {
            schema: {
                params: idParam,
                querystring: stationSongsQuery,
                tags: ['browse'],
                summary: 'Retrieve radio station songs',
            },
        },
        async (req) => {
            const { id } = req.params;
            const { provider, ...query } = req.query;
            return getStationSongs({ id, ...query, opts: { provider } });
        }
    );

    api.get(
        '/browse/top-searches',
        {
            schema: {
                querystring: providerQuery,
                tags: ['browse'],
                summary: 'Retrieve top trending search terms',
            },
        },
        async (req) => {
            const { provider } = req.query;
            return getTopSearches({ provider });
        }
    );

    api.get(
        '/browse/shows',
        {
            schema: {
                querystring: paginatedProviderQuery,
                tags: ['browse'],
                summary: 'Retrieve top shows and podcasts',
            },
        },
        async (req) => {
            const { provider, ...query } = req.query;
            return getTopShows({ ...query, opts: { provider } });
        }
    );
};

export default browseRoutes;
