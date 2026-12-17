import type { Album } from '../../types/core/album.model';
import type {
    BrowseCategory,
    BrowseEntityType,
    BrowseModulesOverview,
    GenreDetail,
} from '../../types/core/browse.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { PlaylistBase } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type {
    TidalAlbum,
    TidalGenreOrMood,
    TidalPageResponse,
    TidalPaginatedResponse,
    TidalPlaylist,
    TidalTrack,
} from '../../types/tidal';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import type { Pagination } from '../../validators/pagination.validators';
import { tidalClient } from './tidal.client';
import { mapAlbumBase, mapBrowseCategory, mapPlaylistBase, mapSong } from './tidal.mapper';
import TIDAL_ROUTES from './tidal.routes';

export async function getTrending({
    type = 'song',
    limit,
    offset,
}: Pagination & {
    type?: BrowseEntityType;
    language?: string;
}): Promise<Paginated<Song | Omit<Album, 'songs'> | PlaylistBase>> {
    if (type === 'album') {
        const res = await tidalClient.get<TidalPaginatedResponse<TidalAlbum>>(
            TIDAL_ROUTES.BROWSE.FEATURED_RECOMMENDED_ALBUMS,
            { params: { limit, offset } }
        );
        const data = assertData(
            res.data,
            '[Tidal] Trending albums not found',
            (d) => !Array.isArray(d.items) || d.items.length === 0
        );
        return createPaginatedResponse({
            items: data.items.map(mapAlbumBase),
            total: data.totalNumberOfItems,
            offset,
            limit,
            hasNext: offset + data.items.length < data.totalNumberOfItems,
        });
    }

    if (type === 'playlist') {
        const res = await tidalClient.get<TidalPaginatedResponse<TidalPlaylist>>(
            TIDAL_ROUTES.BROWSE.FEATURED_RECOMMENDED_PLAYLISTS,
            { params: { limit, offset } }
        );
        const data = assertData(
            res.data,
            '[Tidal] Trending playlists not found',
            (d) => !Array.isArray(d.items) || d.items.length === 0
        );
        return createPaginatedResponse({
            items: data.items.map(mapPlaylistBase),
            total: data.totalNumberOfItems,
            offset,
            limit,
            hasNext: offset + data.items.length < data.totalNumberOfItems,
        });
    }

    const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(TIDAL_ROUTES.BROWSE.FEATURED_TOP_TRACKS, {
        params: { limit, offset },
    });
    const data = assertData(
        res.data,
        '[Tidal] Top tracks not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return createPaginatedResponse({
        items: data.items.map(mapSong),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getNewReleases({
    limit,
    offset,
}: Pagination & {
    language?: string;
}): Promise<Paginated<Omit<Album, 'songs'>>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalAlbum>>(TIDAL_ROUTES.BROWSE.FEATURED_NEW_ALBUMS, {
        params: { limit, offset },
    });

    const data = assertData(
        res.data,
        '[Tidal] New album releases not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return createPaginatedResponse({
        items: data.items.map(mapAlbumBase),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getAlbums({
    limit,
    offset,
}: Pagination & {
    language?: string;
}): Promise<Paginated<Omit<Album, 'songs'>>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalAlbum>>(
        TIDAL_ROUTES.BROWSE.FEATURED_RECOMMENDED_ALBUMS,
        {
            params: { limit, offset },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Recommended albums not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return createPaginatedResponse({
        items: data.items.map(mapAlbumBase),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getFeaturedPlaylists({ limit, offset }: Pagination): Promise<Paginated<PlaylistBase>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalPlaylist>>(
        TIDAL_ROUTES.BROWSE.FEATURED_RECOMMENDED_PLAYLISTS,
        {
            params: { limit, offset },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Featured playlists not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return createPaginatedResponse({
        items: data.items.map(mapPlaylistBase),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getGenres({ limit, offset }: Pagination): Promise<Paginated<BrowseCategory>> {
    const res = await tidalClient.get<TidalGenreOrMood[]>(TIDAL_ROUTES.BROWSE.GENRES);
    const genres = assertData(res.data, '[Tidal] Genres not found').map((g) => mapBrowseCategory(g, 'genre'));
    const paginated = genres.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: genres.length,
        offset,
        limit,
    });
}

export async function getMoods({ limit, offset }: Pagination): Promise<Paginated<BrowseCategory>> {
    const res = await tidalClient.get<TidalGenreOrMood[]>(TIDAL_ROUTES.BROWSE.MOODS);
    const moods = assertData(res.data, '[Tidal] Moods not found').map((m) => mapBrowseCategory(m, 'mood'));
    const paginated = moods.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: moods.length,
        offset,
        limit,
    });
}

export async function getGenreById({ id, limit, offset }: Pagination & { id: string }): Promise<GenreDetail> {
    const [playlistsRes, albumsRes, tracksRes] = await Promise.allSettled([
        tidalClient.get<TidalPaginatedResponse<TidalPlaylist>>(`/genres/${id}/playlists`, {
            params: { limit, offset },
        }),
        tidalClient.get<TidalPaginatedResponse<TidalAlbum>>(`/genres/${id}/albums`, {
            params: { limit, offset },
        }),
        tidalClient.get<TidalPaginatedResponse<TidalTrack>>(`/genres/${id}/tracks`, {
            params: { limit, offset },
        }),
    ]);

    let playlists =
        playlistsRes.status === 'fulfilled' ? (playlistsRes.value.data?.items ?? []).map(mapPlaylistBase) : [];
    const albums = albumsRes.status === 'fulfilled' ? (albumsRes.value.data?.items ?? []).map(mapAlbumBase) : [];
    const songs = tracksRes.status === 'fulfilled' ? (tracksRes.value.data?.items ?? []).map(mapSong) : [];

    let categoryType: 'genre' | 'mood' = 'genre';
    if (playlists.length === 0 && albums.length === 0 && songs.length === 0) {
        const moodRes = await tidalClient
            .get<TidalPaginatedResponse<TidalPlaylist>>(`/moods/${id}/playlists`, {
                params: { limit, offset },
            })
            .catch(() => null);
        if (moodRes?.data?.items?.length) {
            playlists = moodRes.data.items.map(mapPlaylistBase);
            categoryType = 'mood';
        }
    }

    assertData(
        playlists.length > 0 || albums.length > 0 || songs.length > 0 ? { playlists, albums, songs } : null,
        '[Tidal] Genre not found'
    );

    return {
        category: {
            id,
            name: id,
            type: categoryType,
            slug: id,
        },
        playlists,
        albums,
        songs,
    };
}

export async function getModules(): Promise<BrowseModulesOverview> {
    const overviewPagination = { limit: 10, offset: 0, page: 1 };
    const [trending, newReleases, featuredPlaylists, genres, explorePage] = await Promise.all([
        getTrending({ type: 'song', ...overviewPagination }).catch(() => null),
        getNewReleases(overviewPagination).catch(() => null),
        getFeaturedPlaylists(overviewPagination).catch(() => null),
        getGenres({ limit: 20, offset: 0, page: 1 }).catch(() => null),
        tidalClient
            .get<TidalPageResponse>(TIDAL_ROUTES.BROWSE.EXPLORE, { params: { deviceType: 'BROWSER' } })
            .catch(() => null),
    ]);

    return {
        trending: trending?.items ?? [],
        new_releases: newReleases?.items ?? [],
        featured_playlists: featuredPlaylists?.items ?? [],
        genres: genres?.items ?? [],
        raw: explorePage?.data ? { explore: explorePage.data } : undefined,
    };
}

export async function getCharts(): Promise<never> {
    throw new AppError('[Tidal] Dedicated charts endpoint is not supported by this provider', 501);
}

export async function getAlbumsByYear(): Promise<never> {
    throw new AppError('[Tidal] Top albums by year is not supported by this provider', 501);
}

export async function getStations(): Promise<never> {
    throw new AppError('[Tidal] Featured radio stations list is not supported by this provider', 501);
}

export async function getStationSongs(): Promise<never> {
    throw new AppError('[Tidal] Station tracks lookup is not supported by this provider', 501);
}

export async function getTopSearches(): Promise<never> {
    throw new AppError('[Tidal] Top searches is not supported by this provider', 501);
}

export async function getTopShows(): Promise<never> {
    throw new AppError('[Tidal] Top shows/podcasts is not supported by this provider', 501);
}
