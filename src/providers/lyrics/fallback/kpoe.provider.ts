import { env } from '../../../config/env';
import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';
import { fetchFromKpoeMirrors, parseMirrorList } from './kpoe.shared';

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback KPoe v2 mirror adapter (`KPOE_MIRRORS`).
 * Skipped automatically whenever no mirror URLs are configured.
 */
export const kpoeProvider: LyricsProvider = {
    id: 'kpoe',
    name: 'KPoe',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => parseMirrorList(env.KPOE_MIRRORS).length > 0,

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const mirrors = parseMirrorList(env.KPOE_MIRRORS);
        return fetchFromKpoeMirrors('kpoe', mirrors, query, signal);
    },
};
