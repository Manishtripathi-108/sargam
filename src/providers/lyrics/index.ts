import type {
    Lyrics,
    LyricsProviderId,
    LyricsSearchItem,
    LyricsSourceInfo,
    LyricsSyncType,
} from '../../types/core/lyrics.model';
import type { Paginated } from '../../types/core/pagination.model';
import { AppError } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import type { LyricsSearchSource } from '../../validators/common.validators';
import { betterLyricsProvider } from './betterlyrics.provider';
import { lrclibProvider } from './lrclib.provider';
import type { LyricsLookupOptions, LyricsProvider, LyricsQuery, LyricsSearchQuery } from './lyrics.types';
import { lyricsPlusProvider } from './lyricsplus.provider';
import { musixmatchProvider } from './musixmatch.provider';
import { paxSenixProvider } from './paxsenix.provider';
import { simpMusicProvider } from './simpmusic.provider';

/* -------------------------------- Registry -------------------------------- */

export const lyricsProviderRegistry = {
    betterlyrics: betterLyricsProvider,
    lyricsplus: lyricsPlusProvider,
    paxsenix: paxSenixProvider,
    lrclib: lrclibProvider,
    musixmatch: musixmatchProvider,
    simpmusic: simpMusicProvider,
} satisfies Record<LyricsProviderId, LyricsProvider>;

const DEFAULT_TIEBREAK_ORDER: readonly LyricsProviderId[] = [
    'betterlyrics',
    'paxsenix',
    'lyricsplus',
    'lrclib',
    'musixmatch',
    'simpmusic',
];

const SYNC_QUALITY_SCORE: Readonly<Record<LyricsSyncType, number>> = {
    syllable: 50,
    word: 40,
    line: 30,
    unsynced: 20,
};

/* ----------------------------- Ranking Helpers ---------------------------- */

function getTiebreakBonus(source: LyricsProviderId, hasVideoId: boolean): number {
    if (hasVideoId && source === 'simpmusic') return 1;
    const idx = DEFAULT_TIEBREAK_ORDER.indexOf(source);
    return idx === -1 ? 0 : (DEFAULT_TIEBREAK_ORDER.length - idx) * 0.1;
}

/**
 * Scores a lyrics hit by sync granularity (`syllable > word > line > unsynced`),
 * keeping `instrumental` below sung hits and breaking ties deterministically.
 */
export function scoreLyricsResult(hit: Lyrics, hasVideoId = false): number {
    const base = hit.instrumental && hit.lines.length === 0 ? 10 : SYNC_QUALITY_SCORE[hit.sync_type];
    return base + getTiebreakBonus(hit.source, hasVideoId);
}

/**
 * Selects the highest-ranked {@link Lyrics} hit from parallel candidate results.
 */
export function selectBestLyricsHit(
    candidates: readonly Lyrics[],
    options: { hasVideoId?: boolean; syncedOnly?: boolean } = {}
): Lyrics | null {
    const filtered = options.syncedOnly ? candidates.filter((hit) => hit.synced) : candidates;
    if (filtered.length === 0) return null;

    let winner = filtered[0];
    let bestScore = scoreLyricsResult(winner, Boolean(options.hasVideoId));

    for (let i = 1; i < filtered.length; i++) {
        const candidateScore = scoreLyricsResult(filtered[i], Boolean(options.hasVideoId));
        if (candidateScore > bestScore) {
            bestScore = candidateScore;
            winner = filtered[i];
        }
    }

    return winner;
}

/* ----------------------------- Public API --------------------------------- */

export function resolveLyricsProvider(source: LyricsProviderId): LyricsProvider {
    const provider = lyricsProviderRegistry[source];
    if (!provider) {
        throw new AppError(`Unsupported lyrics source: ${source}`, 400);
    }
    return provider;
}

export function listLyricsSources(): LyricsSourceInfo[] {
    return DEFAULT_TIEBREAK_ORDER.map((id) => lyricsProviderRegistry[id].info);
}

/**
 * Queries either one targeted lyrics source or races all configured sources in parallel,
 * returning the highest-sync-quality normalized {@link Lyrics} result.
 */
export async function fetchAggregatedLyrics(query: LyricsQuery, options: LyricsLookupOptions = {}): Promise<Lyrics> {
    if (options.source) {
        const provider = resolveLyricsProvider(options.source);
        if (!provider.info.configured) {
            throw new AppError(`[${provider.info.name}] Source is not configured`, 501);
        }
        if (provider.info.requires_video_id && !query.videoId) {
            throw new AppError(`[${provider.info.name}] videoId is required for this source`, 400);
        }

        const hit = await provider.getLyrics(query);
        if (!hit || (options.syncedOnly && !hit.synced)) {
            throw new AppError(`[${provider.info.name}] Lyrics not found`, 404);
        }
        return hit;
    }

    const candidateIds = options.sources ?? DEFAULT_TIEBREAK_ORDER;
    const activeProviders = candidateIds
        .map((id) => lyricsProviderRegistry[id])
        .filter((p) => p.info.configured && (!p.info.requires_video_id || Boolean(query.videoId)));

    if (activeProviders.length === 0) {
        throw new AppError('No eligible lyrics providers available for this request', 400);
    }

    const settled = await Promise.allSettled(activeProviders.map((provider) => provider.getLyrics(query)));
    const hits = settled
        .filter((res): res is PromiseFulfilledResult<Lyrics | null> => res.status === 'fulfilled')
        .map((res) => res.value)
        .filter((hit): hit is Lyrics => hit !== null);

    const winner = selectBestLyricsHit(hits, {
        hasVideoId: Boolean(query.videoId),
        syncedOnly: options.syncedOnly,
    });

    if (!winner) {
        throw new AppError('Lyrics not found from any configured provider', 404);
    }

    return winner;
}

/**
 * Searches one or all searchable lyrics sources (`lrclib`, `paxsenix`, `musixmatch`).
 */
export async function searchAggregatedLyrics(
    query: LyricsSearchQuery,
    source: LyricsSearchSource = 'all'
): Promise<Paginated<LyricsSearchItem>> {
    if (source !== 'all') {
        const provider = resolveLyricsProvider(source);
        if (!provider.info.configured) {
            throw new AppError(`[${provider.info.name}] Source is not configured`, 501);
        }
        if (!provider.search) {
            throw new AppError(`[${provider.info.name}] Search is not supported by this source`, 501);
        }

        const allItems = await provider.search(query);
        const sliced = source === 'musixmatch' ? allItems : allItems.slice(query.offset, query.offset + query.limit);
        return createPaginatedResponse({
            items: sliced,
            total: source === 'musixmatch' ? query.offset + sliced.length : allItems.length,
            offset: query.offset,
            limit: query.limit,
        });
    }

    const searchableProviders = (['lrclib', 'paxsenix', 'musixmatch'] as const)
        .map((id) => lyricsProviderRegistry[id])
        .filter((provider) => provider.info.configured && Boolean(provider.search));

    const perProviderQuery: LyricsSearchQuery = {
        ...query,
        offset: 0,
        limit: Math.min(50, query.limit + query.offset),
    };
    const settled = await Promise.allSettled(searchableProviders.map((provider) => provider.search!(perProviderQuery)));

    const combined = settled
        .filter((res): res is PromiseFulfilledResult<LyricsSearchItem[]> => res.status === 'fulfilled')
        .flatMap((res) => res.value);

    const sliced = combined.slice(query.offset, query.offset + query.limit);
    return createPaginatedResponse({
        items: sliced,
        total: combined.length,
        offset: query.offset,
        limit: query.limit,
    });
}

/**
 * Fetches lyrics by provider-specific ID (`lrclib`, `paxsenix`, `musixmatch`, `simpmusic`).
 */
export async function getLyricsBySourceId(id: string, source: LyricsProviderId): Promise<Lyrics> {
    const provider = resolveLyricsProvider(source);
    if (!provider.info.configured) {
        throw new AppError(`[${provider.info.name}] Source is not configured`, 501);
    }
    if (!provider.getById) {
        throw new AppError(`[${provider.info.name}] Lookup by ID is not supported by this source`, 501);
    }

    const hit = await provider.getById(id);
    if (!hit) {
        throw new AppError(`[${provider.info.name}] Lyrics not found`, 404);
    }
    return hit;
}

export type * from './lyrics.types';
