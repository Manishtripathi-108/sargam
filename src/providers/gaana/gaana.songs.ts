import type { Paginated } from '../../types/core/pagination.model';
import type { Song, SongLyrics, StreamItem, StreamQuality } from '../../types/core/song.model';
import type {
    GaanaLyricsUrlResponse,
    GaanaSongLyricsResponse,
    GaanaSongResponse,
    GaanaStreamUrlResponse,
} from '../../types/gaana';
import { decryptAudio } from '../../utils/decrypt.utils';
import { AppError, assertData } from '../../utils/error.utils';
import { buildStreamItemsFromAudio, selectPreferredStream } from '../../utils/stream.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { getSongs as getArtistSongs } from './gaana.artists';
import { gaanaCdnClient, gaanaClient, gaanaRecClient, gaanaStreamClient, gaanaV2Client } from './gaana.client';
import { mapSong, stripHtmlTags } from './gaana.mapper';
import GAANA_ROUTES from './gaana.routes';

const GAANA_BITRATES: Record<'very_low' | 'low' | 'medium' | 'high', number> = {
    very_low: 16,
    low: 64,
    medium: 128,
    high: 320,
};

async function fetchRawSong(seokey: string): Promise<GaanaSongResponse> {
    const res = await gaanaClient.post<GaanaSongResponse>('/', null, {
        params: {
            seokey,
            type: GAANA_ROUTES.WEB.SONG_DETAILS,
        },
    });

    return assertData(
        res.data,
        '[Gaana] Song not found',
        (d) => d.status === 0 || !Array.isArray(d.tracks) || d.tracks.length === 0 || !d.tracks[0]?.track_id
    );
}

async function fetchStreamPathByTrackId(trackId: string, quality: 'low' | 'medium' | 'high' = 'high'): Promise<string> {
    const body = new URLSearchParams({
        track_id: trackId,
        quality,
        stream_format: 'mp4',
    }).toString();

    const res = await gaanaStreamClient.post<GaanaStreamUrlResponse>(GAANA_ROUTES.STREAM.URL, body);
    const streamPath = res.data?.data?.stream_path;
    return assertData(streamPath, '[Gaana] Stream audio URLs unavailable for this song');
}

export async function getById(seokey: string): Promise<Song> {
    const data = await fetchRawSong(seokey);
    return mapSong(data.tracks[0]);
}

export async function getByIds(ids: string | string[]): Promise<Song[]> {
    const idList = (Array.isArray(ids) ? ids : ids.split(',')).map((id) => id.trim()).filter(Boolean);

    const results = await Promise.all(idList.map((id) => getById(id).catch(() => null)));
    return assertData(
        results.filter((song): song is Song => song !== null),
        '[Gaana] Song not found'
    );
}

export async function getByLink(link: string): Promise<Song> {
    const seokey = extractId(link, 'gaana', 'song');
    return getById(seokey);
}

export async function getSuggestions(id: string, limit: number): Promise<Song[]> {
    try {
        const similarRes = await gaanaClient.post<{ tracks?: GaanaSongResponse['tracks'] }>('/', null, {
            params: {
                seokey: id,
                type: GAANA_ROUTES.WEB.SONG_SIMILAR,
            },
        });
        if (Array.isArray(similarRes.data?.tracks) && similarRes.data.tracks.length > 0) {
            return similarRes.data.tracks.filter((t) => t.seokey !== id).map(mapSong);
        }
    } catch {
        // Fallback to recommendation engine or primary artist top tracks
    }

    const raw = await fetchRawSong(id);
    const track = raw.tracks[0];

    try {
        const recRes = await gaanaRecClient.get<{ tracks?: GaanaSongResponse['tracks'] }>(
            GAANA_ROUTES.REC.RECOMMENDED_SONGS.replace('{id}', track.track_id)
        );
        if (Array.isArray(recRes.data?.tracks) && recRes.data.tracks.length > 0) {
            return recRes.data.tracks.filter((t) => t.track_id !== track.track_id).map(mapSong);
        }
    } catch {
        // Fallback to primary artist top tracks
    }

    const artistId = track.artist?.[0]?.artist_id;
    if (!artistId) {
        throw new AppError('[Gaana] No suggestions found', 404);
    }

    const artistSongs = await getArtistSongs({
        id: artistId,
        limit,
        offset: 0,
        page: 1,
        sortBy: 'popularity',
        sortOrder: 'desc',
    });

    const filtered = artistSongs.items.filter((s) => s.id !== track.seokey && s.lyrics_id !== track.track_id);
    return assertData(filtered, '[Gaana] No suggestions found');
}

export async function getStreams(id: string): Promise<StreamItem[]> {
    let encrypted: string | undefined;

    if (/^\d+$/.test(id)) {
        encrypted = await fetchStreamPathByTrackId(id, 'high');
    } else {
        const data = await fetchRawSong(id);
        const track = data.tracks[0];
        encrypted = track.urls?.high?.message ?? track.urls?.medium?.message ?? track.urls?.auto?.message;

        if (!encrypted && track.track_id) {
            encrypted = await fetchStreamPathByTrackId(track.track_id, 'high');
        }
    }

    if (!encrypted) {
        throw new AppError('[Gaana] Stream audio URLs unavailable for this song', 404);
    }

    const audio = decryptAudio('gaana', encrypted);
    const streams = buildStreamItemsFromAudio({
        audio,
        bitrates: GAANA_BITRATES,
        mimeType: 'audio/mp4',
        source: 'gaana',
    });

    if (streams.length === 0) {
        throw new AppError('[Gaana] Stream audio URLs unavailable for this song', 404);
    }

    return streams;
}

export async function getStreamUrl(id: string, quality: StreamQuality = 'high'): Promise<StreamItem> {
    const streams = await getStreams(id);
    const selected = selectPreferredStream(streams, quality);

    if (!selected) {
        throw new AppError('[Gaana] Stream audio URLs unavailable for this song', 404);
    }

    return selected;
}

export async function getRelated({
    id,
    by = 'artist',
    limit,
    offset,
    page,
}: PaginationInput & { by?: 'artist' | 'actor' }): Promise<Paginated<Song>> {
    if (by === 'actor') {
        throw new AppError('[Gaana] Actor-based related songs are not supported by this provider', 501);
    }

    const data = await fetchRawSong(id);
    const artistId = data.tracks[0]?.artist?.[0]?.artist_id;
    if (!artistId) {
        throw new AppError('[Gaana] No primary artist found for related songs', 404);
    }

    return getArtistSongs({
        id: artistId,
        limit,
        offset,
        page,
        sortBy: 'popularity',
        sortOrder: 'desc',
    });
}

export async function getLyrics(id: string): Promise<SongLyrics> {
    let trackId = id;
    let seokey: string | null = null;

    if (!/^\d+$/.test(id)) {
        const data = await fetchRawSong(id);
        const track = data.tracks[0];
        trackId = track.track_id;
        seokey = track.seokey || id;
    }

    const lyricsUrlRes = await gaanaV2Client.get<GaanaLyricsUrlResponse>(GAANA_ROUTES.V2.SONG_LYRICS_URL, {
        params: { track_id: trackId },
    });

    if (lyricsUrlRes.data?.lyrics_url) {
        const lrcRes = await gaanaCdnClient.get<string>(lyricsUrlRes.data.lyrics_url, {
            responseType: 'text',
        });
        const lrcText = assertData(lrcRes.data, '[Gaana] Lyrics not found');
        const isLrc = lyricsUrlRes.data.lyrics_type === 'lrc';

        return {
            lyrics: lrcText.trim(),
            type: isLrc ? 'lrc' : 'text',
            synced: isLrc,
            source: 'gaana',
        };
    }

    if (seokey) {
        const htmlRes = await gaanaClient.post<GaanaSongLyricsResponse>('/', null, {
            params: {
                seokey,
                type: GAANA_ROUTES.WEB.SONG_LYRICS,
            },
        });
        const cleaned = stripHtmlTags(htmlRes.data?.lyrics_html);
        if (cleaned) {
            return {
                lyrics: cleaned,
                type: 'text',
                synced: false,
                source: 'gaana',
            };
        }
    }

    throw new AppError('[Gaana] Lyrics not found', 404);
}
