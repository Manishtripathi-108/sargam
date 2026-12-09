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
    const queries: string[] = [];
    const seen = new Set<string>();
    const add = (value: string) => {
        const trimmed = value.trim();
        if (trimmed && !seen.has(trimmed)) {
            seen.add(trimmed);
            queries.push(trimmed);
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
    if (cleanTitle) add(cleanTitle);

    return queries;
}

/* ------------------------------- Scoring ---------------------------------- */

/**
 * Ranks candidate tracks using title, artist, album, duration, and ISRC agreement.
 * @param params - Candidate and query metadata. Both duration fields are in milliseconds.
 * @returns A relative ranking score. Higher values indicate stronger agreement, and large duration differences can subtract points.
 *
 * @example
 * scoreTrackMatch({ candidateTitle: 'Hello', queryTitle: 'Hello' }); // 80
 */
export function scoreTrackMatch(params: {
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
}): number {
    let score = 0;

    if (
        params.queryIsrc &&
        params.candidateIsrc &&
        params.queryIsrc.trim().toUpperCase() === params.candidateIsrc.trim().toUpperCase()
    ) {
        score += 120;
    }

    const candTitle = params.candidateTitle.trim().toLowerCase();
    const wantTitle = params.queryTitle.trim().toLowerCase();

    if (candTitle === wantTitle) {
        score += 80;
    } else if (simplifyTrackName(candTitle) === simplifyTrackName(wantTitle)) {
        score += 65;
    } else if (candTitle && wantTitle && (candTitle.includes(wantTitle) || wantTitle.includes(candTitle))) {
        score += 40;
    }

    const candArtist = (params.candidateArtist ?? '').trim().toLowerCase();
    const wantArtist = (params.queryArtist ?? '').trim().toLowerCase();
    if (wantArtist && candArtist) {
        if (candArtist === wantArtist) {
            score += 50;
        } else if (candArtist.includes(wantArtist) || wantArtist.includes(candArtist)) {
            score += 40;
        }
    }

    const candAlbum = (params.candidateAlbum ?? '').trim().toLowerCase();
    const wantAlbum = (params.queryAlbum ?? '').trim().toLowerCase();
    if (wantAlbum && candAlbum) {
        if (candAlbum === wantAlbum) score += 15;
        else if (candAlbum.includes(wantAlbum) || wantAlbum.includes(candAlbum)) score += 8;
    }

    if (
        params.queryDurationMs &&
        params.queryDurationMs > 0 &&
        params.candidateDurationMs &&
        params.candidateDurationMs > 0
    ) {
        const deltaSec = Math.abs(params.candidateDurationMs - params.queryDurationMs) / 1_000;
        if (deltaSec <= 2) score += 30;
        else if (deltaSec <= 5) score += 15;
        else if (deltaSec <= 10) score += 5;
        else score -= Math.min(40, deltaSec);
    }

    return score;
}
