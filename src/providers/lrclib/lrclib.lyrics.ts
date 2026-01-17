import { getLrcLibClient } from './lrclib.client';
import LRCLIB_ROUTES, { type LrcLibSyncType } from './lrclib.routes';
import { assertData, AppError } from '../../utils/error.utils';

/**
 * LRCLIB Response Types
 */
export interface LrcLibTrack {
    id: number;
    name: string;
    trackName: string;
    artistName: string;
    albumName: string;
    duration: number;
    instrumental: boolean;
    plainLyrics: string | null;
    syncedLyrics: string | null;
}

export interface LyricsLine {
    startTimeMs: number;
    endTimeMs?: number;
    words: string;
}

export interface LyricsResult {
    id: number;
    trackName: string;
    artistName: string;
    albumName: string;
    duration: number;
    instrumental: boolean;
    syncType: LrcLibSyncType;
    lines: LyricsLine[];
    plainLyrics?: string;
    syncedLyrics?: string;
}

export interface LyricsSearchResult {
    total: number;
    results: LrcLibTrack[];
}

/**
 * Parse LRC timestamp to milliseconds
 * Format: [mm:ss.xx] where xx is centiseconds
 */
function parseTimestamp(timestamp: string): number {
    const match = timestamp.match(/(\d+):(\d+)\.(\d+)/);
    if (!match) return 0;

    const [, minutes, seconds, centiseconds] = match;
    return parseInt(minutes) * 60 * 1000 + parseInt(seconds) * 1000 + parseInt(centiseconds) * 10;
}

/**
 * Parse synced lyrics string to structured lines
 */
function parseSyncedLyrics(syncedLyrics: string): LyricsLine[] {
    const lines: LyricsLine[] = [];

    for (const line of syncedLyrics.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('[')) continue;

        const closeBracket = trimmed.indexOf(']');
        if (closeBracket === -1) continue;

        const timestamp = trimmed.slice(1, closeBracket);
        const words = trimmed.slice(closeBracket + 1).trim();

        // Skip metadata tags like [ti:], [ar:], etc.
        if (timestamp.includes(':') && !timestamp.match(/^[a-z]{2}:/i)) {
            lines.push({
                startTimeMs: parseTimestamp(timestamp),
                words,
            });
        }
    }

    return lines;
}

/**
 * Parse plain lyrics to lines (no timestamps)
 */
function parsePlainLyrics(plainLyrics: string): LyricsLine[] {
    return plainLyrics
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((words) => ({
            startTimeMs: 0,
            words,
        }));
}

/**
 * Transform raw API response to our format
 */
function transformTrack(track: LrcLibTrack): LyricsResult {
    let syncType: LrcLibSyncType = LRCLIB_ROUTES.SYNC_TYPES.UNSYNCED;
    let lines: LyricsLine[] = [];

    if (track.syncedLyrics) {
        syncType = LRCLIB_ROUTES.SYNC_TYPES.LINE_SYNCED;
        lines = parseSyncedLyrics(track.syncedLyrics);
    } else if (track.plainLyrics) {
        syncType = LRCLIB_ROUTES.SYNC_TYPES.UNSYNCED;
        lines = parsePlainLyrics(track.plainLyrics);
    }

    return {
        id: track.id,
        trackName: track.trackName,
        artistName: track.artistName,
        albumName: track.albumName,
        duration: track.duration,
        instrumental: track.instrumental,
        syncType,
        lines,
        plainLyrics: track.plainLyrics || undefined,
        syncedLyrics: track.syncedLyrics || undefined,
    };
}

/**
 * Get lyrics by track name and artist
 */
export async function getLyrics(trackName: string, artistName: string, duration?: number): Promise<LyricsResult> {
    const client = getLrcLibClient();

    const params: Record<string, string | number> = {
        track_name: trackName,
        artist_name: artistName,
    };

    if (duration && duration > 0) {
        params.duration = duration;
    }

    const { data } = await client.get<LrcLibTrack>(LRCLIB_ROUTES.GET, { params });
    assertData(data, 'No lyrics found');

    return transformTrack(data);
}

/**
 * Get lyrics by LRCLIB ID
 */
export async function getLyricsById(id: number): Promise<LyricsResult> {
    const client = getLrcLibClient();

    const { data } = await client.get<LrcLibTrack>(`${LRCLIB_ROUTES.GET_BY_ID}/${id}`);
    assertData(data, 'Lyrics not found');

    return transformTrack(data);
}

/**
 * Search lyrics
 */
export async function searchLyrics(query: string): Promise<LyricsSearchResult> {
    const client = getLrcLibClient();

    const { data } = await client.get<LrcLibTrack[]>(LRCLIB_ROUTES.SEARCH, {
        params: { q: query },
    });

    return {
        total: data?.length || 0,
        results: data || [],
    };
}

/**
 * Search lyrics by track and artist
 */
export async function searchLyricsByTrack(trackName: string, artistName: string): Promise<LyricsSearchResult> {
    const query = `${artistName} ${trackName}`;
    return searchLyrics(query);
}

/**
 * Get best matching lyrics from search results
 * Prioritizes synced lyrics over plain lyrics
 */
export async function getBestLyrics(trackName: string, artistName: string): Promise<LyricsResult | null> {
    const searchResult = await searchLyricsByTrack(trackName, artistName);

    if (searchResult.total === 0) {
        return null;
    }

    // Prioritize synced lyrics
    let bestMatch = searchResult.results.find((r) => r.syncedLyrics);
    if (!bestMatch) {
        bestMatch = searchResult.results.find((r) => r.plainLyrics);
    }
    if (!bestMatch) {
        bestMatch = searchResult.results[0];
    }

    return transformTrack(bestMatch);
}

/**
 * Get lyrics with fallback to search
 * First tries exact match, then falls back to search
 */
export async function getLyricsWithFallback(
    trackName: string,
    artistName: string,
    duration?: number
): Promise<LyricsResult> {
    // Try exact match first
    try {
        return await getLyrics(trackName, artistName, duration);
    } catch {
        // Fall back to search
    }

    // Try search
    const bestMatch = await getBestLyrics(trackName, artistName);
    if (bestMatch) {
        return bestMatch;
    }

    // Try with simplified track name (remove parentheses content, " - " suffix)
    const simplifiedTrack = simplifyTrackName(trackName);
    if (simplifiedTrack !== trackName) {
        try {
            return await getLyrics(simplifiedTrack, artistName, duration);
        } catch {
            // Try search with simplified name
        }

        const simplifiedMatch = await getBestLyrics(simplifiedTrack, artistName);
        if (simplifiedMatch) {
            return simplifiedMatch;
        }
    }

    throw new AppError('Lyrics not found', 404);
}

/**
 * Simplify track name for better matching
 * Removes content in parentheses and after " - "
 */
function simplifyTrackName(name: string): string {
    let simplified = name;

    // Remove content in parentheses
    const parenIndex = simplified.indexOf('(');
    if (parenIndex > 0) {
        simplified = simplified.slice(0, parenIndex).trim();
    }

    // Remove content after " - "
    const dashIndex = simplified.indexOf(' - ');
    if (dashIndex > 0) {
        simplified = simplified.slice(0, dashIndex).trim();
    }

    return simplified;
}

/**
 * Convert lyrics to LRC format string
 */
export function toLrcFormat(lyrics: LyricsResult, includeMetadata = true): string {
    const lines: string[] = [];

    if (includeMetadata) {
        lines.push(`[ti:${lyrics.trackName}]`);
        lines.push(`[ar:${lyrics.artistName}]`);
        if (lyrics.albumName) {
            lines.push(`[al:${lyrics.albumName}]`);
        }
        lines.push('[by:Sargam]');
        lines.push('');
    }

    for (const line of lyrics.lines) {
        if (!line.words) continue;

        if (lyrics.syncType === LRCLIB_ROUTES.SYNC_TYPES.LINE_SYNCED && line.startTimeMs > 0) {
            const timestamp = msToLrcTimestamp(line.startTimeMs);
            lines.push(`${timestamp}${line.words}`);
        } else {
            lines.push(line.words);
        }
    }

    return lines.join('\n');
}

/**
 * Convert milliseconds to LRC timestamp
 * Format: [mm:ss.xx]
 */
function msToLrcTimestamp(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    const centiseconds = Math.floor((ms % 1000) / 10);

    return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}]`;
}

/**
 * Check if lyrics are synced
 */
export function isSynced(lyrics: LyricsResult): boolean {
    return lyrics.syncType === LRCLIB_ROUTES.SYNC_TYPES.LINE_SYNCED;
}

/**
 * Get lyrics duration (estimated from last line timestamp)
 */
export function getLyricsDuration(lyrics: LyricsResult): number {
    if (lyrics.duration > 0) {
        return lyrics.duration;
    }

    if (lyrics.lines.length === 0) {
        return 0;
    }

    const lastLine = lyrics.lines[lyrics.lines.length - 1];
    return lastLine.startTimeMs > 0 ? lastLine.startTimeMs + 5000 : 0;
}
