import type { Paginated } from '../../types/core/pagination.model';
import type { Song, SongLyrics, StreamItem, StreamQuality } from '../../types/core/song.model';
import type { SaavnLyrics, SaavnSongResponse, SaavnSongSuggestionResponse } from '../../types/saavn';
import { decryptAudio } from '../../utils/decrypt.utils';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { buildStreamItemsFromAudio, selectPreferredStream } from '../../utils/stream.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { saavnClient } from './saavn.client';
import { mapSong } from './saavn.mapper';
import SAAVN_ROUTES from './saavn.routes';

const SAAVN_BITRATES: Record<'very_low' | 'low' | 'medium' | 'high', number> = {
    very_low: 12,
    low: 96,
    medium: 160,
    high: 320,
};

async function fetchRawSong(id: string): Promise<SaavnSongResponse> {
    const res = await saavnClient.get<{ songs: SaavnSongResponse[] }>('/', {
        params: {
            pids: id,
            __call: SAAVN_ROUTES.SONG.ID,
        },
    });

    return assertData(res.data?.songs?.[0], '[Saavn] Song not found', (s) => !s.id?.trim() || !s.title?.trim());
}

export async function getById(id: string): Promise<Song> {
    const raw = await fetchRawSong(id);
    return mapSong(raw);
}

export async function getByIds(ids: string | string[]): Promise<Song[]> {
    const pids = Array.isArray(ids) ? ids.join(',') : ids;

    const res = await saavnClient.get<{ songs: SaavnSongResponse[] }>('/', {
        params: {
            pids,
            __call: SAAVN_ROUTES.SONG.ID,
        },
    });

    const songs = res.data?.songs?.filter((song) => song?.id?.trim() && song.title?.trim());
    return assertData(songs, '[Saavn] Songs not found').map(mapSong);
}

export async function getByLink(link: string): Promise<Song> {
    const token = extractId(link, 'saavn', 'song');

    const res = await saavnClient.get<{ songs: SaavnSongResponse[] }>('/', {
        params: {
            token,
            type: 'song',
            __call: SAAVN_ROUTES.SONG.LINK,
        },
    });

    return mapSong(
        assertData(res.data?.songs?.[0], '[Saavn] Song not found', (s) => !s.id?.trim() || !s.title?.trim())
    );
}

export async function getStation(songId: string): Promise<string> {
    const encoded = JSON.stringify([encodeURIComponent(songId)]);

    const res = await saavnClient.get<{ stationid: string }>('/', {
        params: {
            entity_id: encoded,
            entity_type: 'queue',
            ctx: 'android',
            __call: SAAVN_ROUTES.SONG.STATION,
        },
    });

    return assertData(res.data?.stationid, '[Saavn] Failed to create song station');
}

export async function fetchStationSongs(stationId: string, limit = 10): Promise<Song[]> {
    const res = await saavnClient.get<SaavnSongSuggestionResponse>('/', {
        params: {
            stationid: stationId,
            k: limit,
            ctx: 'android',
            __call: SAAVN_ROUTES.SONG.SUGGESTIONS,
        },
    });

    const data = assertData(res.data, '[Saavn] No suggestions found');

    const songs = Object.values(data)
        .map((entry) => {
            if (entry && typeof entry === 'object' && 'song' in entry && entry.song) {
                return mapSong(entry.song);
            }
            return null;
        })
        .filter((s): s is Song => s !== null)
        .slice(0, limit);

    return assertData(songs, '[Saavn] No suggestions found');
}

export async function getRelated({
    id,
    by = 'artist',
    limit,
    offset,
}: PaginationInput & { by?: 'artist' | 'actor' }): Promise<Paginated<Song>> {
    if (by === 'actor') {
        const raw = await fetchRawSong(id);
        const language = raw.language || 'hindi';
        const actorIds = assertData(
            raw.more_info?.artistMap?.artists
                ?.filter((a) => a.role === 'starring')
                .map((a) => a.id)
                .filter(Boolean),
            '[Saavn] Related songs not found'
        );

        const res = await saavnClient.get<SaavnSongResponse[]>('/', {
            params: {
                actor_ids: actorIds.join(','),
                song_id: id,
                language,
                __call: SAAVN_ROUTES.SEARCH.ACTOR_OTHER_TOP_SONGS,
            },
        });
        const items = assertData(res.data, '[Saavn] Related songs not found').map(mapSong);
        return createPaginatedResponse({
            items: items.slice(offset, offset + limit),
            total: items.length,
            offset,
            limit,
        });
    }

    const raw = await fetchRawSong(id);
    const language = raw.language || 'hindi';
    const artistIds = assertData(
        raw.more_info?.artistMap?.primary_artists?.map((a) => a.id).filter(Boolean),
        '[Saavn] Related songs not found'
    );

    const res = await saavnClient.get<SaavnSongResponse[]>('/', {
        params: {
            artist_ids: artistIds.join(','),
            song_id: id,
            language,
            __call: SAAVN_ROUTES.SEARCH.ARTIST_OTHER_TOP_SONGS,
        },
    });
    const items = assertData(res.data, '[Saavn] Related songs not found').map(mapSong);
    return createPaginatedResponse({
        items: items.slice(offset, offset + limit),
        total: items.length,
        offset,
        limit,
    });
}

export async function getSuggestions(id: string, limit: number): Promise<Song[]> {
    try {
        const stationId = await getStation(id);
        const songs = await fetchStationSongs(stationId, limit);
        if (songs.length > 0) {
            return songs;
        }
    } catch {
        // Fallback to recommendation / artist top songs when web radio is unavailable
    }

    try {
        const recoRes = await saavnClient.get<SaavnSongResponse[]>('/', {
            params: {
                pid: id,
                __call: SAAVN_ROUTES.SONG.RECO,
            },
        });
        if (Array.isArray(recoRes.data) && recoRes.data.length > 0) {
            return recoRes.data.slice(0, limit).map(mapSong);
        }
    } catch {
        // Fallback to artist-based top songs
    }

    const related = await getRelated({ id, by: 'artist', limit, offset: 0, page: 1 });
    return related.items;
}

export async function getStreams(id: string): Promise<StreamItem[]> {
    const raw = await fetchRawSong(id);
    const encrypted = raw.more_info?.encrypted_media_url;

    if (!encrypted) {
        throw new AppError('[Saavn] Stream audio URLs unavailable for this song', 404);
    }

    const audio = decryptAudio('saavn', encrypted);
    const streams = buildStreamItemsFromAudio({
        audio,
        bitrates: SAAVN_BITRATES,
        mimeType: 'audio/mp4',
        source: 'saavn',
    });

    if (streams.length === 0) {
        throw new AppError('[Saavn] Stream audio URLs unavailable for this song', 404);
    }

    return streams;
}

export async function getStreamUrl(id: string, quality: StreamQuality = 'high'): Promise<StreamItem> {
    const streams = await getStreams(id);
    const selected = selectPreferredStream(streams, quality);

    if (!selected) {
        throw new AppError('[Saavn] Stream audio URLs unavailable for this song', 404);
    }

    return selected;
}

export async function getLyrics(songId: string): Promise<SongLyrics> {
    const res = await saavnClient.get<SaavnLyrics>('/', {
        params: {
            lyrics_id: songId,
            __call: SAAVN_ROUTES.SONG.LYRICS,
        },
    });

    const lyrics = assertData(res.data?.lyrics, '[Saavn] Lyrics not found');
    return {
        lyrics,
        source: 'saavn',
    };
}
