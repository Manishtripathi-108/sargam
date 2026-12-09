import { env } from '../../config/env';
import type {
    LyricsFormat,
    LyricsLookupResponse,
    LyricsProviderId,
    LyricsProviderTier,
    LyricsSearchCandidate,
    LyricsSearchResponse,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../types/core/lyrics.model';
import { AppError } from '../../utils/error.utils';
import { canServeLyricsFormat, scoreTrackMatch, serializeLyricsResponse } from '../../utils/lyrics';
import { appleMusicProvider } from './credential/applemusic.provider';
import { deezerProvider } from './credential/deezer.provider';
import { musixmatchProvider } from './credential/musixmatch.provider';
import { spotifyProvider } from './credential/spotify.provider';
import { kugouProvider } from './direct/kugou.provider';
import { lrclibProvider } from './direct/lrclib.provider';
import { qqmusicProvider } from './direct/qqmusic.provider';
import { betterLyricsProvider } from './fallback/betterlyrics.provider';
import { kpoeProvider } from './fallback/kpoe.provider';
import { lyricsPlusProvider } from './fallback/lyricsplus.provider';
import { paxSenixProvider } from './fallback/paxsenix.provider';
import { simpMusicProvider } from './fallback/simpmusic.provider';
import { lyricsTimeout, lyricsUpstreamError, runLyricsProvider } from './lyrics.http';
import type { LyricsLookupOptions, LyricsProvider, LyricsQuery, LyricsSearchQuery } from './lyrics.types';

/* -------------------------------- Registry -------------------------------- */

export const lyricsProviderRegistry = {
    lrclib: lrclibProvider,
    qqmusic: qqmusicProvider,
    kugou: kugouProvider,
    applemusic: appleMusicProvider,
    spotify: spotifyProvider,
    deezer: deezerProvider,
    musixmatch: musixmatchProvider,
    betterlyrics: betterLyricsProvider,
    paxsenix: paxSenixProvider,
    lyricsplus: lyricsPlusProvider,
    kpoe: kpoeProvider,
    simpmusic: simpMusicProvider,
} satisfies Record<LyricsProviderId, LyricsProvider>;

const PROVIDER_TIERS: ReadonlyArray<readonly LyricsProviderId[]> = [
    ['lrclib', 'qqmusic', 'kugou'],
    ['applemusic', 'spotify', 'deezer', 'musixmatch'],
    ['betterlyrics', 'paxsenix', 'lyricsplus', 'kpoe', 'simpmusic'],
];

const PROVIDER_ORDER: readonly LyricsProviderId[] = PROVIDER_TIERS.flat();

const SYNC_SCORE: Readonly<Record<LyricsSyncLevel, number>> = {
    syllable: 50,
    word: 40,
    line: 30,
    unsynced: 10,
};

const TIER_SCORE: Readonly<Record<LyricsProviderTier, number>> = {
    direct: 6,
    credential: 4,
    fallback: 2,
};

const MAX_SEARCH_RESULTS = 15;

/* ----------------------------- Ranking Helpers ---------------------------- */

function getGraceWindowMs(): number {
    return Math.min(1_200, Math.max(400, Math.floor(env.HTTP_TIMEOUT_MS / 4)));
}

/**
 * Scores a normalized document by non-instrumental content, sync quality
 * (`syllable > word > line > unsynced`), tier priority, metadata match, and provider order.
 */
export function scoreLyricsDocument(doc: NormalizedLyricsDocument, query?: LyricsQuery): number {
    const tier = lyricsProviderRegistry[doc.provider].tier;
    const isInstrumentalEmpty = doc.instrumental && doc.lines.length === 0;
    const baseScore = (isInstrumentalEmpty ? 0 : 1_000) + SYNC_SCORE[doc.sync_level] + TIER_SCORE[tier];

    const matchBonus = query
        ? scoreTrackMatch({
              candidateTitle: doc.metadata.title ?? query.title,
              candidateArtist: doc.metadata.artist,
              candidateAlbum: doc.metadata.album,
              candidateDurationMs: doc.metadata.duration_ms,
              candidateIsrc: doc.metadata.isrc,
              queryTitle: query.title,
              queryArtist: query.artist,
              queryAlbum: query.album,
              queryDurationMs: query.durationMs,
              queryIsrc: query.isrc,
          }) * 0.01
        : 0;

    const idx = PROVIDER_ORDER.indexOf(doc.provider);
    const tieBreak = idx === -1 ? 0 : (PROVIDER_ORDER.length - idx) * 0.001;

    return baseScore + matchBonus + tieBreak;
}

/**
 * Selects the highest-ranked normalized hit capable of fulfilling `format`.
 */
export function selectBestLyricsDocument(
    candidates: readonly NormalizedLyricsDocument[],
    format: LyricsFormat,
    query?: LyricsQuery
): NormalizedLyricsDocument | null {
    const eligible = candidates.filter((doc) => canServeLyricsFormat(doc, format));
    if (eligible.length === 0) return null;

    let winner = eligible[0];
    let bestScore = scoreLyricsDocument(winner, query);

    for (let i = 1; i < eligible.length; i++) {
        const candidateScore = scoreLyricsDocument(eligible[i], query);
        if (candidateScore > bestScore) {
            bestScore = candidateScore;
            winner = eligible[i];
        }
    }

    return winner;
}

function isSatisfactoryTierHit(doc: NormalizedLyricsDocument, format: LyricsFormat): boolean {
    if (!canServeLyricsFormat(doc, format)) return false;
    if (doc.instrumental && doc.lines.length === 0) return false;
    if (format === 'structured') return doc.sync_level !== 'unsynced';
    return true;
}

/* ------------------------- Bounded Concurrent Tier ------------------------- */

type TierResult<T> = { hits: T[]; failure?: AppError };

/**
 * Runs a tier concurrently while arming a short settle grace window once at least one
 * satisfactory hit arrives, so hanging/blocked peers cannot stall responsive providers.
 */
async function executeWithGrace<T>(
    tasks: ReadonlyArray<(signal: AbortSignal) => Promise<T | null>>,
    hasSatisfactoryResult: (value: T) => boolean,
    deadline: AbortSignal
): Promise<TierResult<T>> {
    const outcome: TierResult<T> = { hits: [] };
    if (tasks.length === 0 || deadline.aborted) return outcome;

    const controller = new AbortController();
    let settledCount = 0;
    let graceTimer: NodeJS.Timeout | undefined;

    return new Promise((resolve) => {
        const finish = () => {
            clearTimeout(graceTimer);
            deadline.removeEventListener('abort', finish);
            controller.abort();
            resolve(outcome);
        };

        deadline.addEventListener('abort', finish, { once: true });
        for (const runTask of tasks) {
            void runLyricsProvider(controller.signal, runTask)
                .then((result) => {
                    if (controller.signal.aborted || result === null) return;
                    outcome.hits.push(result);
                    if (hasSatisfactoryResult(result)) graceTimer ??= setTimeout(finish, getGraceWindowMs());
                })
                .catch((error: unknown) => {
                    if (controller.signal.aborted) return;
                    const failure = lyricsUpstreamError(error);
                    if (failure && (!outcome.failure || failure.statusCode === 504)) outcome.failure = failure;
                })
                .finally(() => {
                    settledCount++;
                    if (settledCount === tasks.length && !controller.signal.aborted) finish();
                });
        }
    });
}

/* ----------------------------- Public Orchestration ----------------------- */

export function resolveLyricsProvider(id: LyricsProviderId): LyricsProvider {
    const provider = lyricsProviderRegistry[id];
    if (!provider) {
        throw new AppError(`Unsupported lyrics provider: ${id}`, 400);
    }
    return provider;
}

/**
 * Looks up lyrics across tiered providers (direct keyless -> credentialed -> secondary fallbacks),
 * returning ONLY the format requested by the client with zero duplicate representations.
 */
export async function fetchLyrics(
    query: LyricsQuery,
    options: LyricsLookupOptions = {}
): Promise<LyricsLookupResponse> {
    const deadline = AbortSignal.timeout(env.HTTP_TIMEOUT_MS);
    const lookup = (provider: LyricsProvider) => async (signal: AbortSignal) => {
        const doc = await provider.getLyrics(query, signal);
        return doc && canServeLyricsFormat(doc, query.format) ? doc : null;
    };

    if (options.provider) {
        const provider = resolveLyricsProvider(options.provider);
        if (!provider.isConfigured()) {
            throw new AppError(`[${provider.name}] Provider is not configured`, 501);
        }
        if (!provider.supportedFormats.includes(query.format)) {
            throw new AppError(`[${provider.name}] Requested format '${query.format}' is not supported`, 404);
        }
        if (provider.requiresVideoId && !query.videoId) {
            throw new AppError(`[${provider.name}] videoId query parameter is required`, 400);
        }

        const {
            hits: [doc],
            failure,
        } = await executeWithGrace([lookup(provider)], () => false, deadline);
        if (!doc) {
            if (deadline.aborted) throw lyricsTimeout();
            if (failure) throw failure;
            throw new AppError(`[${provider.name}] Lyrics not found in '${query.format}' format`, 404);
        }

        return serializeLyricsResponse(doc, query.format);
    }

    const collectedHits: NormalizedLyricsDocument[] = [];
    let failure: AppError | undefined;

    for (const tierIds of PROVIDER_TIERS) {
        if (deadline.aborted) break;
        const eligible = tierIds
            .map((id) => lyricsProviderRegistry[id])
            .filter(
                (provider) =>
                    provider.isConfigured() &&
                    provider.supportedFormats.includes(query.format) &&
                    (!provider.requiresVideoId || Boolean(query.videoId))
            );

        if (eligible.length === 0) continue;

        const outcome = await executeWithGrace(
            eligible.map(lookup),
            (doc) => isSatisfactoryTierHit(doc, query.format),
            deadline
        );
        if (outcome.failure && (!failure || outcome.failure.statusCode === 504)) failure = outcome.failure;
        collectedHits.push(...outcome.hits);

        if (outcome.hits.some((doc) => isSatisfactoryTierHit(doc, query.format))) {
            break;
        }
    }

    const winner = selectBestLyricsDocument(collectedHits, query.format, query);
    if (!winner) {
        if (deadline.aborted) throw lyricsTimeout();
        if (failure) throw failure;
        throw new AppError(`Lyrics in '${query.format}' format not found for "${query.title}"`, 404);
    }

    return serializeLyricsResponse(winner, query.format);
}

/**
 * Searches configured direct and credentialed providers for lightweight track candidates
 * without returning lyrics bodies, falling back to searchable secondary proxies only on empty results.
 */
export async function searchLyricsCandidates(query: LyricsSearchQuery): Promise<LyricsSearchResponse> {
    const deadline = AbortSignal.timeout(env.HTTP_TIMEOUT_MS);
    const searchProviders = (ids: readonly LyricsProviderId[]) => {
        const providers = ids
            .map((id) => lyricsProviderRegistry[id])
            .filter((provider) => provider.isConfigured() && Boolean(provider.search));

        return executeWithGrace(
            providers.map((provider) => async (signal) => {
                const list = await provider.search!(query, signal);
                return list.length > 0 ? list : null;
            }),
            (batch) => batch.length > 0,
            deadline
        );
    };

    const primary = await searchProviders([...PROVIDER_TIERS[0], ...PROVIDER_TIERS[1]]);
    let candidates = primary.hits.flat();
    if (candidates.length === 0) {
        const fallback = await searchProviders(PROVIDER_TIERS[2]);
        candidates = fallback.hits.flat();
        if (candidates.length === 0) {
            if (deadline.aborted) throw lyricsTimeout();
            const failure =
                primary.failure?.statusCode === 504 ? primary.failure : (fallback.failure ?? primary.failure);
            if (failure) throw failure;
        }
    }

    const deduped = new Map<string, LyricsSearchCandidate>();
    for (const item of candidates) {
        const key = `${item.provider}:${item.id}`;
        if (!deduped.has(key)) deduped.set(key, item);
    }

    const sorted = Array.from(deduped.values())
        .sort((a, b) => {
            const scoreA = scoreTrackMatch({
                candidateTitle: a.title,
                candidateArtist: a.artist,
                candidateAlbum: a.album,
                candidateDurationMs: a.duration_ms,
                candidateIsrc: a.isrc,
                queryTitle: query.q,
                queryArtist: query.artist,
                queryAlbum: query.album,
                queryDurationMs: query.durationMs,
            });
            const scoreB = scoreTrackMatch({
                candidateTitle: b.title,
                candidateArtist: b.artist,
                candidateAlbum: b.album,
                candidateDurationMs: b.duration_ms,
                candidateIsrc: b.isrc,
                queryTitle: query.q,
                queryArtist: query.artist,
                queryAlbum: query.album,
                queryDurationMs: query.durationMs,
            });
            return scoreB - scoreA;
        })
        .slice(0, MAX_SEARCH_RESULTS);

    return {
        items: sorted,
        total: sorted.length,
    };
}

export type * from './lyrics.types';
