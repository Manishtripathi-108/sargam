import {
    fetchLyrics,
    searchLyricsCandidates,
    type LyricsLookupOptions,
    type LyricsQuery,
    type LyricsSearchQuery,
} from '../providers/lyrics';
import { executeProvider } from '../utils/error.utils';

/* ----------------------------- Public Service ----------------------------- */

export const getLyrics = (query: LyricsQuery, options: LyricsLookupOptions = {}) =>
    executeProvider(() => fetchLyrics(query, options), 'Failed to fetch lyrics');

export const searchLyrics = (query: LyricsSearchQuery) =>
    executeProvider(() => searchLyricsCandidates(query), 'Failed to search lyrics');
