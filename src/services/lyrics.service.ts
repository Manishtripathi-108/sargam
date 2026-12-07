import {
    fetchAggregatedLyrics,
    getLyricsBySourceId,
    listLyricsSources,
    searchAggregatedLyrics,
    type LyricsLookupOptions,
    type LyricsQuery,
    type LyricsSearchQuery,
} from '../providers/lyrics';
import type { LyricsProviderId } from '../types/core/lyrics.model';
import { executeProvider } from '../utils/error.utils';
import type { LyricsSearchSource } from '../validators/common.validators';

/* ----------------------------- Public Service ----------------------------- */

export const getLyrics = (query: LyricsQuery, options: LyricsLookupOptions = {}) =>
    executeProvider(() => fetchAggregatedLyrics(query, options), 'Failed to fetch lyrics');

export const searchLyrics = (query: LyricsSearchQuery, source: LyricsSearchSource = 'all') =>
    executeProvider(() => searchAggregatedLyrics(query, source), 'Failed to search lyrics');

export const getLyricsById = (id: string, source: LyricsProviderId = 'lrclib') =>
    executeProvider(() => getLyricsBySourceId(id, source), 'Failed to fetch lyrics by ID');

export const getLyricsSources = () => listLyricsSources();
