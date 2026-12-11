import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';
import { fetchFromKpoeMirrors } from './kpoe.shared';

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback KPoe v2 mirror adapter (`LYRICS_ROUTES.KPOE.MIRRORS`).
 */
export const kpoeProvider: LyricsProvider = {
    id: 'kpoe',
    name: 'KPoe',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => LYRICS_ROUTES.KPOE.MIRRORS.length > 0,

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        return fetchFromKpoeMirrors('kpoe', LYRICS_ROUTES.KPOE.MIRRORS, query, signal);
    },
};
