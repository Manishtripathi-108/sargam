import type {
    GlobalSearchResult,
    SearchAlbum,
    SearchArtist,
    SearchParams,
    SearchPlaylist,
    SearchSong,
} from '../../types/core/search.model';
import type { SongBase } from '../../types/core/song.model';
import type {
    TidalArtist,
    TidalPaginatedResponse,
    TidalPlaylist,
    TidalSearchAlbum,
    TidalSearchAllResponse,
    TidalTrack,
} from '../../types/tidal';
import { assertData } from '../../utils/error.utils';
import { tidalClient } from './tidal.client';
import { mapGlobalSearch, mapSearchAlbum, mapSearchArtist, mapSearchPlaylist, mapSearchSong } from './tidal.mapper';
import TIDAL_ROUTES from './tidal.routes';

export async function all({ query, limit, offset }: SearchParams): Promise<GlobalSearchResult> {
    const res = await tidalClient.get<TidalSearchAllResponse>(TIDAL_ROUTES.SEARCH.BASE, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(
        res.data,
        '[Tidal] No results found',
        (d) =>
            !d.topHit &&
            !d.tracks?.items?.length &&
            !d.albums?.items?.length &&
            !d.artists?.items?.length &&
            !d.playlists?.items?.length
    );
    return mapGlobalSearch(data);
}

export async function songs({ query, limit, offset }: SearchParams): Promise<SearchSong> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(TIDAL_ROUTES.SEARCH.TRACKS, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(res.data, '[Tidal] No songs found', (d) => !Array.isArray(d.items) || d.items.length === 0);
    return mapSearchSong(data, limit);
}

export async function albums({ query, limit, offset }: SearchParams): Promise<SearchAlbum> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalSearchAlbum>>(TIDAL_ROUTES.SEARCH.ALBUMS, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(
        res.data,
        '[Tidal] No albums found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return mapSearchAlbum(data, limit);
}

export async function artists({ query, limit, offset }: SearchParams): Promise<SearchArtist> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalArtist>>(TIDAL_ROUTES.SEARCH.ARTISTS, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(
        res.data,
        '[Tidal] No artists found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return mapSearchArtist(data, limit);
}

export async function playlists({ query, limit, offset }: SearchParams): Promise<SearchPlaylist> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalPlaylist>>(TIDAL_ROUTES.SEARCH.PLAYLISTS, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(
        res.data,
        '[Tidal] No playlists found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return mapSearchPlaylist(data, limit);
}

export async function byIsrc({ isrc }: { isrc: string }): Promise<SongBase | null> {
    const result = await songs({ query: isrc, limit: 10, offset: 0, page: 1 });
    const exactMatch = result.items.find((track) => track.isrc === isrc);

    if (exactMatch) {
        return exactMatch;
    }

    return result.items.length > 0 ? result.items[0] : null;
}
