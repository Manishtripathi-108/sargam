import type { Album } from '../../types/core/album.model';
import type {
    BrowseCategory,
    BrowseEntityType,
    BrowseModulesOverview,
    BrowseStation,
    TopSearchItem,
} from '../../types/core/browse.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { PlaylistBase } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type {
    GaanaAlbumListResponse,
    GaanaEntityListResponse,
    GaanaFeaturedPlaylistsResponse,
    GaanaGenreListResponse,
} from '../../types/gaana';
import { safeParseNumber } from '../../utils/common.utils';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import type { Pagination } from '../../validators/common.validators';
import { gaanaApiClient, gaanaClient, gaanaV2Client } from './gaana.client';
import {
    mapAlbumBase,
    mapBrowseGenre,
    mapBrowseStation,
    mapEntityAlbumToAlbumBase,
    mapEntityPlaylistToPlaylistBase,
    mapEntityToTopSearchItem,
    mapEntityTrackToSong,
    mapPlaylistBase,
} from './gaana.mapper';
import GAANA_ROUTES from './gaana.routes';

const WEB_PAGE_SIZE = 40;

export async function getTrending({
    type = 'song',
    language,
    limit,
    offset,
}: Pagination & {
    type?: BrowseEntityType;
    language?: string;
}): Promise<Paginated<Song>> {
    if (type !== 'song') {
        throw new AppError('[Gaana] Trending only supports songs; use /api/browse/albums or /api/browse/charts', 501);
    }

    if (language) {
        const res = await gaanaClient.post<GaanaEntityListResponse>('/', null, {
            params: {
                type: GAANA_ROUTES.WEB.TRENDING_SONGS,
            },
            headers: { Cookie: `__ul=${language};` },
        });

        const data = assertData(
            res.data,
            '[Gaana] Trending songs not found',
            (d) => !Array.isArray(d.entities) || d.entities.length === 0
        );
        const items = data.entities!.map(mapEntityTrackToSong);

        return createPaginatedResponse({
            items,
            total: safeParseNumber(data.count) || items.length,
            offset: 0,
            limit: items.length,
            hasNext: false,
        });
    }

    const res = await gaanaV2Client.get<GaanaEntityListResponse>(GAANA_ROUTES.V2.BROWSE_TRENDING, {
        params: {
            limit: `${offset},${limit}`,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Trending songs not found',
        (d) => !Array.isArray(d.entities) || d.entities.length === 0
    );
    const items = data.entities!.map(mapEntityTrackToSong);

    return createPaginatedResponse({
        items,
        total: items.length,
        offset,
        limit,
        hasNext: items.length >= limit,
    });
}

export async function getCharts({ limit, offset }: Pagination): Promise<Paginated<PlaylistBase>> {
    const res = await gaanaV2Client.get<GaanaEntityListResponse>(GAANA_ROUTES.V2.PLAYLIST_CHARTS, {
        params: {
            view: 'all',
            limit: `${offset},${limit}`,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Charts not found',
        (d) => !Array.isArray(d.entities) || d.entities.length === 0
    );
    const items = data.entities!.map(mapEntityPlaylistToPlaylistBase);
    const total = safeParseNumber(data.count) || items.length;

    return createPaginatedResponse({
        items,
        total,
        offset,
        limit,
        hasNext: offset + items.length < total,
    });
}

export async function getNewReleases({
    language,
    limit,
    offset,
}: Pagination & {
    language?: string;
}): Promise<Paginated<Omit<Album, 'songs'> | Song>> {
    if (language) {
        // ! Legacy `gaana.com/apiv2` endpoints use 0-based `WEB_PAGE_SIZE` pages and ignore `limit`.
        const pageIndex = Math.floor(offset / WEB_PAGE_SIZE);
        const res = await gaanaClient.post<GaanaEntityListResponse>('/', null, {
            params: {
                type: GAANA_ROUTES.WEB.NEW_RELEASES,
                page: pageIndex,
                language,
            },
        });

        const data = assertData(
            res.data,
            '[Gaana] New releases not found',
            (d) => !Array.isArray(d.entities) || d.entities.length === 0
        );

        const items = data.entities!.map((entity) =>
            entity.entity_type === 'TR' ? mapEntityTrackToSong(entity) : mapEntityAlbumToAlbumBase(entity)
        );

        return createPaginatedResponse({
            items,
            total: safeParseNumber(data.count) || items.length,
            offset: pageIndex * WEB_PAGE_SIZE,
            limit: items.length,
            hasNext: !data.eof && items.length >= WEB_PAGE_SIZE,
        });
    }

    const res = await gaanaV2Client.get<GaanaEntityListResponse>(GAANA_ROUTES.V2.BROWSE_NEW_RELEASES, {
        params: {
            limit: `${offset},${limit}`,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] New releases not found',
        (d) => !Array.isArray(d.entities) || d.entities.length === 0
    );
    const items = data.entities!.map(mapEntityAlbumToAlbumBase);

    return createPaginatedResponse({
        items,
        total: items.length,
        offset,
        limit,
        hasNext: items.length >= limit,
    });
}

export async function getAlbums({
    language = 'hindi',
    offset,
}: Pagination & {
    language?: string;
}): Promise<Paginated<Omit<Album, 'songs'>>> {
    // ! Legacy `albumList` returns fixed `WEB_PAGE_SIZE` pages indexed at 0 and ignores `limit`.
    const pageIndex = Math.floor(offset / WEB_PAGE_SIZE);

    const res = await gaanaClient.post<GaanaAlbumListResponse>('/', null, {
        params: {
            type: GAANA_ROUTES.WEB.ALBUM_LIST,
            language: language.toLowerCase(),
            page: pageIndex,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Albums not found',
        (d) => !Array.isArray(d.album) || d.album.length === 0
    );

    const items = data.album!.map(mapAlbumBase);
    const total = safeParseNumber(data.count) || items.length;
    const effectiveOffset = pageIndex * WEB_PAGE_SIZE;

    return createPaginatedResponse({
        items,
        total,
        offset: effectiveOffset,
        limit: items.length,
        hasNext: effectiveOffset + items.length < total,
    });
}

export async function getFeaturedPlaylists({ limit, offset }: Pagination): Promise<Paginated<PlaylistBase>> {
    const res = await gaanaApiClient.get<GaanaFeaturedPlaylistsResponse>('/', {
        params: {
            ...GAANA_ROUTES.API.FEATURED_PLAYLISTS,
            limit: `${offset},${limit}`,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Featured playlists not found',
        (d) => !Array.isArray(d.playlist) || d.playlist.length === 0
    );

    const items = data.playlist!.map(mapPlaylistBase);
    const total = safeParseNumber(data.count) || items.length;

    return createPaginatedResponse({
        items,
        total,
        offset,
        limit,
        hasNext: offset + items.length < total,
    });
}

export async function getGenres(): Promise<Paginated<BrowseCategory>> {
    const res = await gaanaClient.post<GaanaGenreListResponse>('/', null, {
        params: {
            type: GAANA_ROUTES.WEB.GENRE_LIST,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Genres not found',
        (d) => !Array.isArray(d.genre) || d.genre.length === 0
    );

    const items = data.genre!.map(mapBrowseGenre);
    return createPaginatedResponse({
        items,
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });
}

export async function getStations({ limit, offset }: Pagination): Promise<Paginated<BrowseStation>> {
    const res = await gaanaV2Client.get<GaanaEntityListResponse>(GAANA_ROUTES.V2.BROWSE_RADIO, {
        params: {
            limit: `${offset},${limit}`,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Radio stations not found',
        (d) => !Array.isArray(d.entities) || d.entities.length === 0
    );

    const items = data.entities!.map(mapBrowseStation);
    return createPaginatedResponse({
        items,
        total: items.length,
        offset,
        limit,
        hasNext: items.length >= limit,
    });
}

export async function getTopSearches(): Promise<TopSearchItem[]> {
    const res = await gaanaClient.post<GaanaEntityListResponse>('/', null, {
        params: {
            type: GAANA_ROUTES.WEB.SEARCH_TRENDING,
        },
    });

    const data = assertData(
        res.data,
        '[Gaana] Top searches not found',
        (d) => !Array.isArray(d.entities) || d.entities.length === 0
    );

    return data.entities!.map(mapEntityToTopSearchItem);
}

export async function getModules(): Promise<BrowseModulesOverview> {
    const overviewPagination = { limit: 10, offset: 0, page: 1 };
    const [trending, charts, newReleases, featuredPlaylists, genres, stations] = await Promise.all([
        getTrending(overviewPagination).catch(() => null),
        getCharts(overviewPagination).catch(() => null),
        getNewReleases(overviewPagination).catch(() => null),
        getFeaturedPlaylists(overviewPagination).catch(() => null),
        getGenres().catch(() => null),
        getStations(overviewPagination).catch(() => null),
    ]);

    return {
        trending: trending?.items ?? [],
        charts: charts?.items ?? [],
        new_releases: (newReleases?.items ?? []) as Array<Omit<Album, 'songs'>>,
        featured_playlists: featuredPlaylists?.items ?? [],
        genres: genres?.items ?? [],
        stations: stations?.items ?? [],
    };
}

/* ------------------------- Not Supported functions ------------------------ */

export async function getAlbumsByYear(): Promise<never> {
    throw new AppError('[Gaana] Top albums by year is not supported by this provider', 501);
}

export async function getGenreById(): Promise<never> {
    throw new AppError('[Gaana] Genre details are not supported by this provider', 501);
}

export async function getMoods(): Promise<never> {
    throw new AppError('[Gaana] Moods are not supported by this provider', 501);
}

export async function getStationSongs(): Promise<never> {
    throw new AppError('[Gaana] Station tracks are not supported by this provider', 501);
}

export async function getTopShows(): Promise<never> {
    throw new AppError('[Gaana] Top shows are not supported by this provider', 501);
}
