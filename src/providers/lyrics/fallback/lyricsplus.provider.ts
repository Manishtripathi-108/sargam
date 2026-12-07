import { env } from '../../../config/env';
import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';
import { fetchFromKpoeMirrors, parseMirrorList } from './kpoe.shared';

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback LyricsPlus mirror adapter (`LYRICS_PLUS_MIRRORS`).
 * Skipped automatically whenever no mirror URLs are configured.
 */
export const lyricsPlusProvider: LyricsProvider = {
    id: 'lyricsplus',
    name: 'LyricsPlus',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => parseMirrorList(env.LYRICS_PLUS_MIRRORS).length > 0,

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const mirrors = parseMirrorList(env.LYRICS_PLUS_MIRRORS);
        return fetchFromKpoeMirrors('lyricsplus', mirrors, query, signal);
    },
};
