import type { QobuzAlbum, QobuzPaginatedList } from '../../types/qobuz';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { qobuzClient } from './qobuz.client';
import QOBUZ_ROUTES from './qobuz.routes';

export async function getById(album_id: string) {
    const res = await qobuzClient.get<QobuzAlbum>(QOBUZ_ROUTES.ALBUM.GET, {
        params: { album_id },
    });

    return assertData(res.data, '[Qobuz] Album not found');
}

export async function getByLink(link: string) {
    const album_id = extractId(link, 'qobuz', 'album');

    return getById(album_id);
}

export async function getSongs({ id, limit, offset }: PaginationInput) {
    const res = await qobuzClient.get<QobuzAlbum>(QOBUZ_ROUTES.ALBUM.GET, {
        params: {
            album_id: id,
            limit,
            offset,
        },
    });

    const album = assertData(
        res.data,
        '[Qobuz] Album tracks not found',
        () => !res.data?.tracks?.items || res.data.tracks.items.length === 0
    );

    return createPaginatedResponse({
        items: album.tracks.items,
        total: album.tracks.total,
        offset,
        limit,
    });
}

export async function getSuggestions({ id, limit, offset }: PaginationInput) {
    const res = await qobuzClient.get<{ albums: QobuzPaginatedList<QobuzAlbum> }>(QOBUZ_ROUTES.ALBUM.SUGGEST, {
        params: {
            album_id: id,
            limit,
            offset,
        },
    });
    const data = assertData(
        res.data,
        '[Qobuz] Suggested albums not found',
        () => !res.data?.albums?.items || res.data.albums.items.length === 0
    );
    return createPaginatedResponse({
        items: data.albums.items,
        total: data.albums.total,
        offset,
        limit,
    });
}
