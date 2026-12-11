import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';
import { fetchFromKpoeMirrors } from './kpoe.shared';

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback LyricsPlus mirror adapter (`LYRICS_ROUTES.LYRICS_PLUS.MIRRORS`).
 * Skipped automatically whenever no mirror URLs are listed.
 */
export const lyricsPlusProvider: LyricsProvider = {
    id: 'lyricsplus',
    name: 'LyricsPlus',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => LYRICS_ROUTES.LYRICS_PLUS.MIRRORS.length > 0,

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        return fetchFromKpoeMirrors('lyricsplus', LYRICS_ROUTES.LYRICS_PLUS.MIRRORS, query, signal);
    },
};
