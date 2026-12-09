import type { Paginated } from '../../types/core/pagination.model';
import type { Playlist, PlaylistBase } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type { SaavnFeaturedPlaylistItem, SaavnPlaylistResponse } from '../../types/saavn';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { readOffsetPage } from '../shared/pagination.reader';
import { saavnClient } from './saavn.client';
import { mapPlaylist, mapPlaylistBase } from './saavn.mapper';
import SAAVN_ROUTES from './saavn.routes';

export async function getById(id: string, limit = 100, page = 1): Promise<Playlist> {
    const res = await saavnClient.get<SaavnPlaylistResponse>('/', {
        params: {
            listid: id,
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.PLAYLIST.DETAILS,
        },
    });

    return mapPlaylist(assertData(res.data, '[Saavn] Playlist not found', (d) => !d.id?.trim() || !d.title?.trim()));
}

export async function getByLink(link: string, limit = 100, page = 1): Promise<Playlist> {
    const token = extractId(link, 'saavn', 'playlist');

    const res = await saavnClient.get<SaavnPlaylistResponse>('/', {
        params: {
            token,
            type: 'playlist',
            p: page,
            n: limit,
            __call: SAAVN_ROUTES.PLAYLIST.LINK,
        },
    });

    return mapPlaylist(assertData(res.data, '[Saavn] Playlist not found', (d) => !d.id?.trim() || !d.title?.trim()));
}

export async function getSongs({ id, limit, offset }: PaginationInput): Promise<Paginated<Song>> {
    return readOffsetPage({
        offset,
        limit,
        pageSize: limit,
        fetchPage: async (pageIndex) => {
            const playlist = await getById(id, limit, pageIndex + 1);
            const items = playlist.songs ?? [];
            if (offset === 0) assertData(items, '[Saavn] Playlist songs not found');
            return { items, total: playlist.total_songs || undefined };
        },
    });
}

export async function getSuggestions({ id, limit, offset }: PaginationInput): Promise<Paginated<PlaylistBase>> {
    const res = await saavnClient.get<SaavnFeaturedPlaylistItem[]>('/', {
        params: {
            listid: id,
            __call: SAAVN_ROUTES.PLAYLIST.SUGGESTIONS,
        },
    });

    const items = assertData(res.data, '[Saavn] Playlist suggestions not found').map(mapPlaylistBase);
    const paginated = items.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: items.length,
        offset,
        limit,
    });
}
