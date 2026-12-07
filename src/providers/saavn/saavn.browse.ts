import type { Album } from '../../types/core/album.model';
import type {
    BrowseCategory,
    BrowseEntityType,
    BrowseModulesOverview,
    BrowseStation,
    GenreDetail,
    TopSearchItem,
} from '../../types/core/browse.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { PlaylistBase } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type {
    SaavnAlbumResponse,
    SaavnBrowseModulesResponse,
    SaavnChannelDetailsResponse,
    SaavnChartItem,
    SaavnFeaturedPlaylistItem,
    SaavnFeaturedStation,
    SaavnLaunchDataResponse,
    SaavnPaginatedDataResponse,
    SaavnSongResponse,
    SaavnTopSearchItem,
} from '../../types/saavn';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import type { Pagination } from '../../validators/common.validators';
import { saavnClient } from './saavn.client';
import {
    mapAlbumBase,
    mapBrowseChannel,
    mapBrowseStation,
    mapPlaylistBase,
    mapSong,
    mapTopSearchItem,
} from './saavn.mapper';
import SAAVN_ROUTES from './saavn.routes';
import { fetchStationSongs } from './saavn.songs';

export async function getModules(): Promise<BrowseModulesOverview> {
    const res = await saavnClient.get<SaavnBrowseModulesResponse>('/', {
        params: {
            __call: SAAVN_ROUTES.BROWSE.MODULES,
        },
    });

    const data = assertData(res.data, '[Saavn] Failed to fetch browse modules');

    return {
        trending: Array.isArray(data.new_trending)
            ? data.new_trending.map((item) => {
                  if (item.type === 'song') return mapSong(item as SaavnSongResponse);
                  if (item.type === 'album') return mapAlbumBase(item as SaavnAlbumResponse);
                  return mapPlaylistBase(item as SaavnFeaturedPlaylistItem);
              })
            : [],
        charts: (data.charts ?? []).map(mapPlaylistBase),
        new_releases: (data.new_albums ?? []).map(mapAlbumBase),
        featured_playlists: (data.top_playlists ?? []).map(mapPlaylistBase),
        genres: (data.browse_discover ?? []).map(mapBrowseChannel),
        raw: data.top_shows ? { top_shows: data.top_shows } : undefined,
    };
}

export async function getTrending({
    type = 'song',
    language = 'hindi',
    limit,
    offset,
}: Pagination & {
    type?: BrowseEntityType;
    language?: string;
}): Promise<Paginated<Song | Omit<Album, 'songs'> | PlaylistBase>> {
    const res = await saavnClient.get<Array<SaavnSongResponse | SaavnAlbumResponse | SaavnFeaturedPlaylistItem>>('/', {
        params: {
            entity_type: type,
            entity_language: language,
            __call: SAAVN_ROUTES.BROWSE.TRENDING,
        },
    });

    const rawItems = assertData(res.data, '[Saavn] Trending items not found');
    const mapped = rawItems.map((item) => {
        if (type === 'song' || item.type === 'song') {
            return mapSong(item as SaavnSongResponse);
        }
        if (type === 'album' || item.type === 'album') {
            return mapAlbumBase(item as SaavnAlbumResponse);
        }
        return mapPlaylistBase(item as SaavnFeaturedPlaylistItem);
    });

    const paginated = mapped.slice(offset, offset + limit);
    return createPaginatedResponse({
        items: paginated,
        total: mapped.length,
        offset,
        limit,
    });
}

export async function getCharts({ limit, offset, page }: Pagination): Promise<Paginated<PlaylistBase>> {
    const res = await saavnClient.get<SaavnChartItem[]>('/', {
        params: {
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.BROWSE.CHARTS,
        },
    });

    const charts = assertData(res.data, '[Saavn] Charts not found').map(mapPlaylistBase);
    const paginated = charts.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: charts.length,
        offset,
        limit,
    });
}

export async function getNewReleases({
    limit,
    offset,
    page,
}: Pagination & {
    language?: string;
}): Promise<Paginated<Omit<Album, 'songs'>>> {
    const res = await saavnClient.get<SaavnPaginatedDataResponse<SaavnAlbumResponse>>('/', {
        params: {
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.BROWSE.ALBUMS,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] New releases not found',
        (d) => !Array.isArray(d.data) || d.data.length === 0
    );
    const items = data.data.map(mapAlbumBase);

    return createPaginatedResponse({
        items,
        total: data.count ?? items.length,
        offset,
        limit,
        hasNext: !data.last_page,
    });
}

export async function getFeaturedPlaylists({ limit, offset, page }: Pagination): Promise<Paginated<PlaylistBase>> {
    const res = await saavnClient.get<SaavnPaginatedDataResponse<SaavnFeaturedPlaylistItem>>('/', {
        params: {
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.BROWSE.FEATURED_PLAYLISTS,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Featured playlists not found',
        (d) => !Array.isArray(d.data) || d.data.length === 0
    );
    const items = data.data.map(mapPlaylistBase);

    return createPaginatedResponse({
        items,
        total: data.count ?? items.length,
        offset,
        limit,
        hasNext: !data.last_page,
    });
}

export const getAlbums = getNewReleases;

export async function getAlbumsByYear({
    year,
    language = 'hindi',
    limit,
    offset,
}: Pagination & {
    year: string | number;
    language?: string;
}): Promise<Paginated<Omit<Album, 'songs'>>> {
    const res = await saavnClient.get<SaavnAlbumResponse[]>('/', {
        params: {
            album_year: String(year),
            album_lang: language,
            __call: SAAVN_ROUTES.SEARCH.TOP_ALBUMS_OF_YEAR,
        },
    });

    const albums = assertData(res.data, '[Saavn] Albums not found for this year').map(mapAlbumBase);
    const paginated = albums.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: albums.length,
        offset,
        limit,
    });
}

export async function getGenres({ limit, offset }: Pagination): Promise<Paginated<BrowseCategory>> {
    const res = await saavnClient.get<SaavnLaunchDataResponse>('/', {
        params: {
            __call: SAAVN_ROUTES.BROWSE.LAUNCH_DATA,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Channels not found',
        (d) => !Array.isArray(d.browse_discover) || d.browse_discover.length === 0
    );
    const items = data.browse_discover!.map(mapBrowseChannel);
    const paginated = items.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: items.length,
        offset,
        limit,
    });
}

export async function getMoods({ limit, offset }: Pagination): Promise<Paginated<BrowseCategory>> {
    const res = await saavnClient.get<SaavnLaunchDataResponse>('/', {
        params: {
            __call: SAAVN_ROUTES.BROWSE.LAUNCH_DATA,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Moods not found',
        (d) => !Array.isArray(d.browse_discover) || d.browse_discover.length === 0
    );
    const items = assertData(
        data
            .browse_discover!.filter((item) => item.more_info?.sub_type === 'mood')
            .map((item) => ({ ...mapBrowseChannel(item), type: 'mood' as const })),
        '[Saavn] Moods not found'
    );
    const paginated = items.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: items.length,
        offset,
        limit,
    });
}

export async function getGenreById({ id }: { id: string }): Promise<GenreDetail> {
    const res = await saavnClient.get<SaavnChannelDetailsResponse>('/', {
        params: {
            channel_id: id,
            __call: SAAVN_ROUTES.BROWSE.CHANNEL,
        },
    });

    const data = assertData(res.data, '[Saavn] Channel not found', (d) => !d.id?.trim() || !d.title?.trim());
    return {
        category: mapBrowseChannel({
            id: data.id,
            title: data.title,
            type: 'channel',
            image: data.image,
            perma_url: data.perma_url,
        }),
        playlists: (data.top_playlists ?? []).map(mapPlaylistBase),
        songs: (data.top_songs ?? []).map(mapSong),
        albums: [],
    };
}

export async function getStations({ limit, offset, page }: Pagination): Promise<Paginated<BrowseStation>> {
    const res = await saavnClient.get<SaavnFeaturedStation[]>('/', {
        params: {
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.BROWSE.STATIONS,
        },
    });

    const stations = assertData(res.data, '[Saavn] Stations not found').map(mapBrowseStation);
    const paginated = stations.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: stations.length,
        offset,
        limit,
    });
}

export async function getStationSongs({
    id,
    language = 'hindi',
    limit,
}: {
    id: string;
    language?: string;
    limit: number;
}): Promise<Paginated<Song>> {
    const stationRes = await saavnClient.get<{ stationid?: string }>('/', {
        params: {
            name: id,
            language,
            __call: SAAVN_ROUTES.BROWSE.FEATURED_STATION,
        },
    });

    const stationId = assertData(stationRes.data?.stationid, '[Saavn] Failed to create featured radio station');
    const songs = await fetchStationSongs(stationId, limit);
    return createPaginatedResponse({
        items: songs,
        total: songs.length,
        offset: 0,
        limit,
        hasNext: songs.length >= limit,
    });
}

export async function getTopSearches(): Promise<TopSearchItem[]> {
    const res = await saavnClient.get<SaavnTopSearchItem[]>('/', {
        params: {
            __call: SAAVN_ROUTES.BROWSE.TOP_SEARCHES,
        },
    });

    return assertData(res.data, '[Saavn] Top searches not found').map(mapTopSearchItem);
}

export async function getTopShows({ limit, offset, page }: Pagination) {
    const res = await saavnClient.get<{ data?: unknown[]; last_page?: boolean; trendingPodcasts?: unknown[] }>('/', {
        params: {
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.BROWSE.TOP_SHOWS,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Top shows not found',
        (d) => !Array.isArray(d.data) || d.data.length === 0
    );
    const items = data.data!;

    return createPaginatedResponse({
        items,
        total: items.length,
        offset,
        limit,
        hasNext: !data.last_page,
    });
}
