import type { Paginated } from '../../types/core/pagination.model';
import type { Playlist } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type { TidalPaginatedResponse, TidalPlaylist, TidalPlaylistItem, TidalTrack } from '../../types/tidal';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { tidalClient } from './tidal.client';
import { mapPlaylist, mapSong } from './tidal.mapper';
import TIDAL_ROUTES from './tidal.routes';

const BATCH_SIZE = 100;

/**
 * Fetches all tracks for a playlist by paginating until completion.
 */
export async function getAllTracks(uuid: string): Promise<TidalTrack[]> {
    let offset = 0;
    const allTracks: TidalTrack[] = [];

    while (true) {
        const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
            TIDAL_ROUTES.PLAYLIST.TRACKS.replace('{uuid}', uuid),
            {
                params: {
                    limit: BATCH_SIZE,
                    offset,
                },
            }
        );

        const data = res.data;
        if (!data?.items || data.items.length === 0) {
            break;
        }

        allTracks.push(...data.items);
        offset += data.items.length;

        if (offset >= data.totalNumberOfItems) {
            break;
        }
    }

    return allTracks;
}

export async function getById(id: string): Promise<Playlist> {
    const res = await tidalClient.get<TidalPlaylist>(`${TIDAL_ROUTES.PLAYLIST.DETAILS}/${id}`);
    const playlist = assertData(res.data, '[Tidal] Playlist not found');

    try {
        const tracks = await getAllTracks(id);
        return mapPlaylist({
            ...playlist,
            tracks,
        });
    } catch {
        return mapPlaylist(playlist);
    }
}

export async function getByLink(link: string): Promise<Playlist> {
    const id = extractId(link, 'tidal', 'playlist');
    return getById(id);
}

export async function getSongs({ id, limit, offset }: PaginationInput): Promise<Paginated<Song>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
        TIDAL_ROUTES.PLAYLIST.TRACKS.replace('{uuid}', id),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Playlist tracks not found',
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

export async function getItems({ id, limit, offset }: PaginationInput): Promise<Paginated<TidalPlaylistItem>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalPlaylistItem>>(
        TIDAL_ROUTES.PLAYLIST.ITEMS.replace('{uuid}', id),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Playlist items not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );

    return createPaginatedResponse({
        items: data.items,
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getSuggestions(_params: PaginationInput): Promise<never> {
    throw new AppError('[Tidal] Playlist suggestions are not supported by this provider', 501);
}
