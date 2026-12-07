import type { Paginated } from '../../types/core/pagination.model';
import type { Playlist } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type { GaanaPlaylistResponse } from '../../types/gaana';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { gaanaClient } from './gaana.client';
import { mapPlaylist, mapSong } from './gaana.mapper';
import GAANA_ROUTES from './gaana.routes';

async function fetchRawPlaylist(seokey: string): Promise<GaanaPlaylistResponse> {
    const res = await gaanaClient.post<GaanaPlaylistResponse>('/', null, {
        params: {
            seokey,
            type: GAANA_ROUTES.WEB.PLAYLIST_DETAILS,
        },
    });

    return assertData(res.data, '[Gaana] Playlist not found', (d) => d.status === 0 || !d.playlist?.playlist_id);
}

export async function getById(id: string): Promise<Playlist> {
    const data = await fetchRawPlaylist(id);
    return mapPlaylist(data);
}

export async function getByLink(link: string): Promise<Playlist> {
    const seokey = extractId(link, 'gaana', 'playlist');
    return getById(seokey);
}

export async function getSongs({ id }: PaginationInput): Promise<Paginated<Song>> {
    const playlist = await fetchRawPlaylist(id);
    const tracks = assertData(playlist.tracks, '[Gaana] Playlist tracks not found');
    const items = tracks.map(mapSong);

    return createPaginatedResponse({
        items,
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });
}

/* ------------------------- Not Supported functions ------------------------ */

export async function getSuggestions(_params: PaginationInput): Promise<never> {
    throw new AppError('[Gaana] Playlist suggestions are not supported by this provider', 501);
}
