import { env } from '../../../config/env';
import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { LrcRedSongJsonResponse } from '../../../types/lyrics';
import { durationFromSeconds, normalizeTtmlResponse } from '../../../utils/lyrics';
import { findAppleCatalogSongKeyless } from '../credential/applemusic.provider';
import { createLyricsClient } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const ISRC_PATTERN = /^[A-Z0-9]{12}$/;
const MAX_DURATION_DELTA_MS = 12_000;

const client = createLyricsClient({
    baseURL: LYRICS_ROUTES.LRCRED.BASE,
    headers: {
        'User-Agent': `${env.APP_NAME}/1.0.0 (${env.APP_URL})`,
    },
});

/* -------------------------------- Helpers --------------------------------- */

function normalizeIsrc(value?: string): string | null {
    const cleaned = value?.trim().toUpperCase();
    return cleaned && ISRC_PATTERN.test(cleaned) ? cleaned : null;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct keyless ISRC-indexed TTML provider backed by `https://lrc.red`.
 * When `query.isrc` is omitted, resolves the canonical Apple Music ISRC keylessly via the
 * public WebPlayKid catalog token before reading `/s/{ISRC}.song.json` + `/s/{ISRC}.ttml`.
 */
export const lrcredProvider: LyricsProvider = {
    id: 'lrcred',
    name: 'LRC.red',
    tier: 'direct',
    supportedFormats: ['plain', 'lrc', 'elrc', 'ttml', 'structured'],

    isConfigured: () => Boolean(LYRICS_ROUTES.LRCRED.BASE),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        let isrc = normalizeIsrc(query.isrc);
        let catalogTrackId: string | undefined;
        let catalogTitle: string | undefined;
        let catalogArtist: string | undefined;
        let catalogAlbum: string | undefined;
        let catalogDurationMs: number | undefined;
        let catalogSongwriters: string[] | undefined;

        if (!isrc) {
            const appleSong = await findAppleCatalogSongKeyless(query, signal);
            if (!appleSong || signal?.aborted) return null;
            isrc = normalizeIsrc(appleSong.attributes?.isrc);
            if (!isrc) return null;

            const attrs = appleSong.attributes;
            catalogTrackId = appleSong.id;
            catalogTitle = attrs?.name;
            catalogArtist = attrs?.artistName;
            catalogAlbum = attrs?.albumName;
            catalogDurationMs = attrs?.durationInMillis;
            catalogSongwriters =
                attrs?.songwriterNames && attrs.songwriterNames.length > 0
                    ? attrs.songwriterNames
                    : attrs?.composerName
                      ? [attrs.composerName]
                      : undefined;
        }

        const songJsonPath = LYRICS_ROUTES.LRCRED.SONG_JSON_PATH.replace('{isrc}', isrc);
        const ttmlPath = LYRICS_ROUTES.LRCRED.TTML_PATH.replace('{isrc}', isrc);

        const [songJson, rawTtml] = await Promise.all([
            client
                .get<LrcRedSongJsonResponse>(songJsonPath, {
                    headers: { Accept: 'application/json' },
                    signal,
                })
                .then((res) => res.data ?? null)
                .catch(() => null),
            client
                .get<string>(ttmlPath, {
                    headers: { Accept: 'application/ttml+xml' },
                    responseType: 'text',
                    signal,
                })
                .then((res) => (typeof res.data === 'string' ? res.data : null))
                .catch(() => null),
        ]);

        if (signal?.aborted) return null;
        // Skip model-synced alignment entries just like Better Lyrics (`FF_LRC_RED_SKIP_AI_SYNCED`).
        if (songJson?.byModel === true) return null;

        const songJsonDurationMs = durationFromSeconds(songJson?.duration);
        if (
            query.durationMs !== undefined &&
            songJsonDurationMs !== undefined &&
            Math.abs(songJsonDurationMs - query.durationMs) > MAX_DURATION_DELTA_MS
        ) {
            return null;
        }

        const ttml =
            rawTtml && rawTtml.includes('<tt')
                ? rawTtml
                : typeof songJson?.source === 'string' && songJson.source.includes('<tt')
                  ? songJson.source
                  : null;
        if (!ttml) return null;

        const songwriters =
            songJson?.songwriters && songJson.songwriters.length > 0 ? songJson.songwriters : catalogSongwriters;

        return normalizeTtmlResponse({
            provider: 'lrcred',
            ttml,
            metadata: {
                provider_id: catalogTrackId ?? isrc,
                title: songJson?.title || catalogTitle || query.title,
                artist: songJson?.artist || catalogArtist || query.artist,
                album: songJson?.album || catalogAlbum || query.album,
                duration_ms: songJsonDurationMs ?? catalogDurationMs ?? query.durationMs,
                isrc,
                ...(songJson?.language ? { language: songJson.language } : {}),
                ...(songwriters && songwriters.length > 0 ? { songwriters } : {}),
            },
        });
    },
};
