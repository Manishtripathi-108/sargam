import type { Paginated } from '../../types/core/pagination.model';
import type { Song, SongLyrics, StreamItem, StreamQuality } from '../../types/core/song.model';
import type { TidalPaginatedResponse, TidalTrack } from '../../types/tidal';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { tidalClient } from './tidal.client';
import { mapSong } from './tidal.mapper';
import TIDAL_ROUTES from './tidal.routes';

export async function getById(id: string): Promise<Song> {
    const res = await tidalClient.get<TidalTrack>(`${TIDAL_ROUTES.TRACK.DETAILS}/${id}`);
    const track = assertData(res.data, '[Tidal] Track not found');
    return mapSong(track);
}

export async function getByIds(ids: string | string[]): Promise<Song[]> {
    const idList = Array.isArray(ids) ? ids : ids.split(',').map((id) => id.trim());
    const tracks = await Promise.all(idList.map((id) => getById(id).catch(() => null)));

    return tracks.filter((track): track is Song => track !== null);
}

export async function getByLink(link: string): Promise<Song> {
    const id = extractId(link, 'tidal', 'song');
    return getById(id);
}

export async function getSuggestions(id: string, limit = 10): Promise<Song[]> {
    try {
        const radioRes = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
            TIDAL_ROUTES.TRACK_EXTRA.RADIO.replace('{id}', id),
            {
                params: { limit },
            }
        );

        if (radioRes.data?.items?.length) {
            return radioRes.data.items
                .filter((t) => t && t.id !== Number(id))
                .slice(0, limit)
                .map(mapSong);
        }
    } catch {
        // Fall through to track mix or artist top tracks
    }

    try {
        const res = await tidalClient.get<TidalTrack>(`${TIDAL_ROUTES.TRACK.DETAILS}/${id}`);
        const track = res.data;
        let mixId = track?.mixes?.TRACK_MIX;

        if (!mixId) {
            const mixRef = await tidalClient
                .get<{ id?: string }>(TIDAL_ROUTES.TRACK_EXTRA.MIX.replace('{id}', id))
                .catch(() => null);
            mixId = mixRef?.data?.id;
        }

        if (mixId) {
            const mixRes = await tidalClient.get<{ items: Array<{ item: TidalTrack }> }>(
                TIDAL_ROUTES.TRACK.MIXES.replace('{id}', mixId),
                {
                    params: { limit },
                }
            );
            if (mixRes.data?.items?.length) {
                return mixRes.data.items
                    .map((i) => i.item)
                    .filter((t): t is TidalTrack => Boolean(t && t.id && t.id !== Number(id)))
                    .slice(0, limit)
                    .map(mapSong);
            }
        }

        if (track?.artist?.id) {
            const topRes = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
                TIDAL_ROUTES.ARTIST.TOP_TRACKS.replace('{id}', String(track.artist.id)),
                { params: { limit } }
            );
            return (topRes.data?.items || [])
                .filter((t) => t.id !== Number(id))
                .slice(0, limit)
                .map(mapSong);
        }
    } catch {
        // Return empty suggestions if fallback recommendations also fail
    }

    return [];
}

export async function getRelated({
    id,
    by = 'artist',
    limit,
    offset,
}: PaginationInput & { by?: 'artist' | 'actor' }): Promise<Paginated<Song>> {
    if (by === 'actor') {
        throw new AppError('[Tidal] Actor-based related songs are not supported by this provider', 501);
    }

    const res = await tidalClient.get<TidalTrack>(`${TIDAL_ROUTES.TRACK.DETAILS}/${id}`);
    const track = assertData(res.data, '[Tidal] Track not found');

    if (!track.artist?.id) {
        return createPaginatedResponse({ items: [], total: 0, offset, limit });
    }

    const topRes = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
        TIDAL_ROUTES.ARTIST.TOP_TRACKS.replace('{id}', String(track.artist.id)),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        topRes.data,
        '[Tidal] Related tracks not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    const items = assertData(
        data.items.filter((t) => t.id !== Number(id)).map(mapSong),
        '[Tidal] Related tracks not found'
    );

    return createPaginatedResponse({
        items,
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getByIsrc(isrc: string): Promise<Song[]> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(TIDAL_ROUTES.SEARCH.TRACKS, {
        params: {
            query: isrc,
            limit: 10,
            offset: 0,
        },
    });

    const data = assertData(res.data, '[Tidal] Search failed', (): boolean => {
        return !Array.isArray(res.data?.items) || res.data.items.length === 0;
    });

    return data.items.map(mapSong);
}

// ! Client-credentials OAuth cannot access protected Tidal playback manifests.
// TODO: Support user-scoped PKCE tokens if Tidal stream playback is introduced later.
export async function getStreamUrl(_id: string, _quality?: StreamQuality): Promise<StreamItem> {
    throw new AppError('[Tidal] Stream URLs require user subscription authentication and are not supported', 501);
}

export async function getStreams(_id: string): Promise<StreamItem[]> {
    throw new AppError('[Tidal] Stream URLs require user subscription authentication and are not supported', 501);
}

export async function getLyrics(_id: string): Promise<SongLyrics> {
    throw new AppError('[Tidal] Lyrics are not supported by this provider', 501);
}
