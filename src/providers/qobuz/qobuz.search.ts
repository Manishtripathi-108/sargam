import type { SearchParams } from '../../types/core/search.model';
import type {
    QobuzAlbumSearchResponse,
    QobuzArtistSearchResponse,
    QobuzCatalogSearchResponse,
    QobuzPlaylistSearchResponse,
    QobuzTrackSearchResponse,
} from '../../types/qobuz';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { qobuzClient } from './qobuz.client';
import QOBUZ_ROUTES from './qobuz.routes';

export async function all({ query, limit, offset }: SearchParams) {
    const res = await qobuzClient.get<QobuzCatalogSearchResponse>(QOBUZ_ROUTES.SEARCH.CATALOG, {
        params: {
            query,
            limit,
            offset,
        },
    });

    return assertData(
        res.data,
        '[Qobuz] No results found',
        (d) =>
            !d.tracks?.items?.length &&
            !d.albums?.items?.length &&
            !d.artists?.items?.length &&
            !d.playlists?.items?.length
    );
}

export async function songs({ query, limit, offset }: SearchParams) {
    const res = await qobuzClient.get<QobuzTrackSearchResponse>(QOBUZ_ROUTES.TRACK.SEARCH, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(res.data, '[Qobuz] No songs found', (d) => !d.tracks?.items?.length);

    return createPaginatedResponse({
        items: data.tracks.items,
        total: data.tracks.total,
        offset,
        limit,
    });
}

export async function albums({ query, limit, offset }: SearchParams) {
    const res = await qobuzClient.get<QobuzAlbumSearchResponse>(QOBUZ_ROUTES.ALBUM.SEARCH, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(res.data, '[Qobuz] No albums found', (d) => !d.albums?.items?.length);

    return createPaginatedResponse({
        items: data.albums.items,
        total: data.albums.total,
        offset,
        limit,
    });
}

export async function artists({ query, limit, offset }: SearchParams) {
    const res = await qobuzClient.get<QobuzArtistSearchResponse>(QOBUZ_ROUTES.ARTIST.SEARCH, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(res.data, '[Qobuz] No artists found', (d) => !d.artists?.items?.length);

    return createPaginatedResponse({
        items: data.artists.items,
        total: data.artists.total,
        offset,
        limit,
    });
}

export async function playlists({ query, limit, offset }: SearchParams) {
    const res = await qobuzClient.get<QobuzPlaylistSearchResponse>(QOBUZ_ROUTES.PLAYLIST.SEARCH, {
        params: {
            query,
            limit,
            offset,
        },
    });

    const data = assertData(res.data, '[Qobuz] No playlists found', (d) => !d.playlists?.items?.length);

    return createPaginatedResponse({
        items: data.playlists.items,
        total: data.playlists.total,
        offset,
        limit,
    });
}
