/* ------------------------------- Regex Rules ------------------------------ */

const TRACK_NOISE_REGEX =
    /\s*(?:\(|\[)(official|video|audio|lyrics?|visualizer|hd|hq|4k|remaster\w*|live|version|feat\.?|ft\.?|from\s+["']?[^)\]]*["']?)[^)\]]*(?:\)|\])/gi;
const HYPHEN_SUFFIX_NOISE_REGEX = /\s+-\s+(remaster\w*|live|radio edit|acoustic|instrumental|version.*)$/i;
const MULTI_ARTIST_SPLIT_REGEX = /\s*(?:,|&|feat\.?|ft\.?|featuring|x|\/)\s*/i;

/* ----------------------------- Normalization ------------------------------ */

/**
 * Strips common noise suffixes (`(Remastered)`, `(Official Video)`, `- Radio Edit`, etc.)
 * from track titles for fallback lookups and normalized matching.
 *
 * @example
 * simplifyTrackName('Blinding Lights (Remastered 2020) - Radio Edit') // 'Blinding Lights'
 */
export function simplifyTrackName(name: string): string {
    return name.replace(TRACK_NOISE_REGEX, '').replace(HYPHEN_SUFFIX_NOISE_REGEX, '').trim() || name.trim();
}

/**
 * Builds ordered deduplicated search query strings from track metadata,
 * expanding primary artist fallbacks when multiple artists are listed.
 *
 * @example
 * buildSearchQueries('Blinding Lights', 'The Weeknd'); // ['Blinding Lights The Weeknd', 'Blinding Lights']
 */
export function buildSearchQueries(title: string, artist?: string, album?: string): string[] {
    const queries = new Set<string>();

    const add = (value: string) => {
        const trimmed = value.trim();

        if (trimmed) {
            queries.add(trimmed);
        }
    };

    const cleanTitle = title.trim();
    const simplified = simplifyTrackName(cleanTitle);
    const cleanArtist = artist?.trim() ?? '';
    const cleanAlbum = album?.trim() ?? '';

    if (cleanTitle && cleanArtist) {
        add(`${cleanTitle} ${cleanArtist}`);
    }

    if (simplified !== cleanTitle && cleanArtist) {
        add(`${simplified} ${cleanArtist}`);
    }

    const artistParts = cleanArtist.split(MULTI_ARTIST_SPLIT_REGEX).filter(Boolean);

    if (artistParts.length > 1 && cleanTitle) {
        add(`${simplified} ${artistParts[0]}`);
    }

    if (cleanTitle && cleanArtist && cleanAlbum) {
        add(`${cleanTitle} ${cleanArtist} ${cleanAlbum}`);
    }

    if (cleanTitle) {
        add(cleanTitle);
    }

    return [...queries];
}

/* ------------------------------- Scoring ---------------------------------- */

/**
 * Converts a provider's track length in seconds to whole milliseconds.
 * Upstreams can use zero for an unknown length, which should contribute no duration score.
 * @example
 * durationFromSeconds(201.57); // 201570
 */
export function durationFromSeconds(seconds?: number | null): number | undefined {
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
        ? Math.round(seconds * 1_000)
        : undefined;
}

interface TrackMatchParams {
    candidateTitle: string;
    candidateArtist?: string | null;
    candidateAlbum?: string | null;
    candidateDurationMs?: number | null;
    candidateIsrc?: string | null;
    queryTitle: string;
    queryArtist?: string | null;
    queryAlbum?: string | null;
    queryDurationMs?: number | null;
    queryIsrc?: string | null;
}

const TITLE_POINTS = { exact: 80, simplified: 65, partial: 40 };
const ARTIST_POINTS = { exact: 50, partial: 40 };
const ALBUM_POINTS = { exact: 15, partial: 8 };

function scoreText(
    candidate: string | null | undefined,
    query: string | null | undefined,
    points: { exact: number; partial: number; simplified?: number }
): number {
    const actual = candidate?.trim().toLowerCase();
    const expected = query?.trim().toLowerCase();
    if (!actual || !expected) return 0;
    if (actual === expected) return points.exact;
    if (points.simplified !== undefined && simplifyTrackName(actual) === simplifyTrackName(expected)) {
        return points.simplified;
    }
    return actual.includes(expected) || expected.includes(actual) ? points.partial : 0;
}

function scoreDuration(candidateMs?: number | null, queryMs?: number | null): number {
    if (queryMs == null || !candidateMs || candidateMs < 0) return 0;
    const deltaSeconds = Math.abs(candidateMs - queryMs) / 1_000;
    if (deltaSeconds <= 2) return 30;
    if (deltaSeconds <= 5) return 15;
    if (deltaSeconds <= 10) return 5;
    return -Math.min(40, deltaSeconds);
}

/**
 * Ranks a lyrics candidate by recording identifier, title, artist, album, and duration.
 * Missing metadata contributes zero. A duration mismatch beyond ten seconds reduces the score.
 * @param params - Track metadata and the validated lookup query, with durations in milliseconds.
 * @returns A relative score for ranking candidates against the same query.
 *
 * @example
 * scoreTrackMatch({ candidateTitle: 'Hello', queryTitle: 'Hello' }); // 80
 */
export function scoreTrackMatch(params: TrackMatchParams): number {
    const isrc = params.queryIsrc?.trim().toUpperCase();
    const isrcPoints = isrc && isrc === params.candidateIsrc?.trim().toUpperCase() ? 120 : 0;
    return (
        isrcPoints +
        scoreText(params.candidateTitle, params.queryTitle, TITLE_POINTS) +
        scoreText(params.candidateArtist, params.queryArtist, ARTIST_POINTS) +
        scoreText(params.candidateAlbum, params.queryAlbum, ALBUM_POINTS) +
        scoreDuration(params.candidateDurationMs, params.queryDurationMs)
    );
}
