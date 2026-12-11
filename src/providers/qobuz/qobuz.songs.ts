import { env } from '../../config/env';
import type { SongLyrics, StreamItem, StreamQuality } from '../../types/core/song.model';
import type { QobuzFileUrlResponse, QobuzQuality, QobuzStreamResponse, QobuzTrack } from '../../types/qobuz';
import { AppError, assertData } from '../../utils/error.utils';
import { createHttpClient } from '../../utils/http.utils';
import { normalizeSampleRateHz } from '../../utils/stream.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { fetchSongsByIds } from '../shared/songs.batch';
import { getTopTracks as getArtistTopTracks } from './qobuz.artists';
import { ensureUserSession, generateRequestSignature, getAuthHeaders } from './qobuz.auth';
import { qobuzClient } from './qobuz.client';
import { getAppCredentials } from './qobuz.extractor';
import QOBUZ_ROUTES from './qobuz.routes';
import crypto from 'node:crypto';

const fallbackStreamClient = createHttpClient({ browserHeaders: false });

const QUALITY_TO_QOBUZ: Record<StreamQuality, QobuzQuality> = {
    very_low: '5',
    low: '5',
    medium: '5',
    high: '5',
    lossless: '6',
    hi_res: '27',
};

const QOBUZ_TO_QUALITY: Record<QobuzQuality, StreamQuality> = {
    '5': 'high',
    '6': 'lossless',
    '7': 'hi_res',
    '27': 'hi_res',
};

const QOBUZ_STREAM_TIERS: readonly StreamQuality[] = ['high', 'lossless', 'hi_res'];

const resolveQobuzQuality = (quality?: StreamQuality | QobuzQuality): QobuzQuality => {
    if (!quality) return '6';
    if (quality === '5' || quality === '6' || quality === '7' || quality === '27') {
        return quality;
    }
    return QUALITY_TO_QOBUZ[quality] ?? '6';
};

export async function getById(track_id: string) {
    const res = await qobuzClient.get<QobuzTrack>(QOBUZ_ROUTES.TRACK.GET, {
        params: { track_id },
    });

    return assertData(res.data, '[Qobuz] Track not found');
}

export async function getByLink(link: string) {
    const id = extractId(link, 'qobuz', 'song');
    return getById(id);
}

export async function getByIds(ids: string | string[]) {
    return fetchSongsByIds(ids, getById, '[Qobuz] Tracks not found');
}

export async function getSuggestions(_trackId: string, _limit = 10): Promise<QobuzTrack[]> {
    throw new AppError('[Qobuz] Song suggestions are not supported by this provider', 501);
}

/**
 * Get stream URL directly from Qobuz API (requires app secret - extracted if not in env)
 */
export async function getFileUrl(trackId: string, quality: QobuzQuality = '6'): Promise<QobuzFileUrlResponse> {
    const credentials = await getAppCredentials();
    if (!credentials?.appSecret) {
        throw new AppError('[Qobuz] Could not obtain app secret for native stream URLs', 503);
    }

    await ensureUserSession();
    const timestamp = Math.floor(Date.now() / 1000);
    const requestSig = await generateRequestSignature(trackId, quality, timestamp, credentials.appSecret);

    const res = await qobuzClient.get<QobuzFileUrlResponse>(QOBUZ_ROUTES.TRACK.FILE_URL, {
        params: {
            app_id: credentials.appId,
            track_id: trackId,
            format_id: quality,
            intent: 'stream',
            request_ts: timestamp,
            request_sig: requestSig,
        },
        headers: { 'x-app-id': credentials.appId, ...getAuthHeaders() },
    });

    return assertData(res.data, '[Qobuz] Failed to get file URL');
}

/** Get preview URL (30 seconds, no auth required) */
export async function getPreviewUrl(
    trackId: string,
    quality: QobuzQuality = '6'
): Promise<{
    url: string;
    duration: number;
    mime_type: string;
    sample_rate: number | null;
    bit_depth: number;
    is_preview: boolean;
}> {
    // ? Qobuz returns a 30s preview URL for any non-empty secret string; no user auth is required.
    const timestamp = Math.floor(Date.now() / 1000);
    const previewSecret = env.QOBUZ_PREVIEW_SECRET ?? 'preview';
    const rawSignature = `trackgetFileUrlformat_id${quality}intentstreamtrack_id${trackId}${timestamp}${previewSecret}`;
    const requestSig = crypto.createHash('md5').update(rawSignature).digest('hex');

    const res = await qobuzClient.get<QobuzFileUrlResponse>(QOBUZ_ROUTES.TRACK.FILE_URL, {
        params: {
            track_id: trackId,
            format_id: quality,
            intent: 'stream',
            request_ts: timestamp,
            request_sig: requestSig,
        },
    });

    const data = assertData(res.data, '[Qobuz] Failed to get preview URL');

    return {
        url: data.url,
        duration: data.duration,
        mime_type: data.mime_type,
        sample_rate: normalizeSampleRateHz(data.sampling_rate),
        bit_depth: data.bits_depth,
        is_preview: data.file_type === 'preview' || data.duration <= 30,
    };
}

/** Get one selected stream URL - tries native Qobuz API first, then external fallbacks */
export async function getStreamUrl(
    trackId: string,
    quality: StreamQuality | QobuzQuality = 'lossless'
): Promise<StreamItem> {
    const qobuzQuality = resolveQobuzQuality(quality);
    const mappedQuality = QOBUZ_TO_QUALITY[qobuzQuality];
    const errors: string[] = [];

    // * Prefer native Qobuz API first; fall back to public stream mirrors when native only grants a preview.
    const credentials = await getAppCredentials();
    if (credentials?.appSecret) {
        try {
            const fileUrl = await getFileUrl(trackId, qobuzQuality);
            const isPreview = fileUrl.file_type === 'preview' || fileUrl.duration <= 30;

            if (fileUrl.restrictions?.length && isPreview) {
                const restrictionCodes = fileUrl.restrictions.map((r) => r.code).join(', ');
                errors.push(`qobuz_native: Preview only (${restrictionCodes})`);
            } else {
                return {
                    url: fileUrl.url,
                    quality: mappedQuality,
                    mime_type: fileUrl.mime_type ?? null,
                    bitrate_kbps: qobuzQuality === '5' ? 320 : null,
                    bit_depth: fileUrl.bits_depth ?? null,
                    sample_rate: normalizeSampleRateHz(fileUrl.sampling_rate),
                    is_preview: isPreview,
                    source: 'qobuz_native',
                };
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            errors.push(`qobuz_native: ${message}`);
        }
    }

    const apis = [
        { url: QOBUZ_ROUTES.STREAM.PRIMARY, name: 'primary', paramKey: 'trackId' },
        { url: QOBUZ_ROUTES.STREAM.FALLBACK_1, name: 'fallback_1', paramKey: 'trackId' },
        { url: QOBUZ_ROUTES.STREAM.FALLBACK_2, name: 'fallback_2', paramKey: 'track_id' },
    ];

    for (const api of apis) {
        try {
            const params =
                api.paramKey === 'track_id'
                    ? { track_id: trackId, quality: qobuzQuality }
                    : { trackId, quality: qobuzQuality };

            const res = await fallbackStreamClient.get<QobuzStreamResponse>(api.url, {
                params,
            });

            if (res.data?.url) {
                return {
                    url: res.data.url,
                    quality: mappedQuality,
                    mime_type: qobuzQuality === '5' ? 'audio/mpeg' : 'audio/flac',
                    bitrate_kbps: qobuzQuality === '5' ? 320 : null,
                    bit_depth: qobuzQuality === '6' ? 16 : qobuzQuality === '5' ? null : 24,
                    sample_rate: qobuzQuality === '7' ? 96000 : qobuzQuality === '27' ? 192000 : 44100,
                    is_preview: false,
                    source: api.name,
                };
            }

            errors.push(`${api.name}: Empty URL in response`);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            errors.push(`${api.name}: ${message}`);
        }
    }

    throw new AppError(`[Qobuz] Failed to get stream URL from all sources. Errors: ${errors.join('; ')}`, 502);
}

/** Get all available stream qualities across Qobuz quality tiers */
export async function getStreams(trackId: string): Promise<StreamItem[]> {
    const settled = await Promise.allSettled(QOBUZ_STREAM_TIERS.map((tier) => getStreamUrl(trackId, tier)));

    const seenUrls = new Set<string>();
    const streams: StreamItem[] = [];

    for (const result of settled) {
        if (result.status === 'fulfilled' && !seenUrls.has(result.value.url)) {
            seenUrls.add(result.value.url);
            streams.push(result.value);
        }
    }

    if (streams.length === 0) {
        throw new AppError('[Qobuz] Failed to get stream URLs for this track', 502);
    }

    return streams;
}

export async function getRelated({
    id,
    by = 'artist',
    limit,
    offset,
    page,
}: PaginationInput & { by?: 'artist' | 'actor' }) {
    if (by === 'actor') {
        throw new AppError('[Qobuz] Actor-based related songs are not supported by this provider', 501);
    }

    const track = await getById(id);
    const artistId = track.performer?.id;
    if (!artistId) {
        throw new AppError('[Qobuz] No primary artist found for related tracks', 404);
    }

    return getArtistTopTracks({ id: String(artistId), limit, offset, page });
}

export async function getLyrics(_id: string): Promise<SongLyrics> {
    throw new AppError('[Qobuz] Lyrics are not supported by this provider', 501);
}
