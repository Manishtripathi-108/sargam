import { isLyricsProviderAvailable, listLyricsProviders, lyricsProviderRegistry } from '../providers/lyrics';
import type { LyricsProvider } from '../providers/lyrics/provider.types';
import type {
    LyricsDocument,
    LyricsOutputOptions,
    LyricsProviderId,
    LyricsResponse,
    LyricsSearchResponse,
} from '../types/core/lyrics.model';
import { AppError } from '../utils/error.utils';
import { prepareLyricsConversion } from '../utils/lyrics.utils';
import type { LyricsQueryInput, LyricsSearchQueryInput, LyricsTrackParams } from '../validators/lyrics.validators';
import { lyricsSyncLevelEnum } from '../validators/lyrics.validators';
import type { LyricsRequestContext } from './lyrics-provider.service';
import { runLyricsProviders } from './lyrics-provider.service';

export const lyricsUnavailable = (): never => {
    throw new AppError('Catalog lyrics are temporarily unavailable', 501);
};

export const getLyricsProviders = () => ({ items: listLyricsProviders() });

type LyricsOperation = 'lookup' | 'search' | 'getById';

function selectProviders(id: LyricsProviderId | undefined, operation: LyricsOperation): LyricsProvider[] {
    if (!id) {
        return [...lyricsProviderRegistry.values()].filter(
            (provider) => Boolean(provider[operation]) && isLyricsProviderAvailable(provider)
        );
    }

    const provider = lyricsProviderRegistry.get(id);
    if (!provider) throw new AppError('Lyrics provider not found', 404);
    if (!provider[operation]) throw new AppError('Lyrics provider does not support this operation', 501);
    if (!isLyricsProviderAvailable(provider)) throw new AppError('Lyrics provider is unavailable', 503);
    return [provider];
}

function failIfIncomplete({ partial, timedOut }: { partial: boolean; timedOut: boolean }): void {
    if (timedOut) throw new AppError('Lyrics provider request timed out', 504);
    if (partial) throw new AppError('Lyrics provider request failed', 502);
}

async function retrieveLyrics(
    providers: readonly LyricsProvider[],
    fetch: (provider: LyricsProvider, signal: AbortSignal) => Promise<LyricsDocument | null>,
    output: LyricsOutputOptions,
    context: LyricsRequestContext,
    isrc?: string
): Promise<LyricsResponse> {
    const outcome = await runLyricsProviders(
        providers,
        async (provider, signal) => {
            const document = await fetch(provider, signal);
            if (!document || (isrc && document.track.isrc && document.track.isrc !== isrc)) return null;

            const conversion = prepareLyricsConversion(document, output);
            const exactIsrc = isrc !== undefined && document.track.isrc === isrc;
            return { provider: provider.id, document, conversion, exactIsrc };
        },
        context
    );

    type Match = NonNullable<(typeof outcome.values)[number]>;
    let winner: (Match & { conversion: NonNullable<Match['conversion']> }) | undefined;
    let bestScore = -1;
    let matched = false;
    for (const result of outcome.values) {
        if (!result) continue;
        matched = true;
        if (!result.conversion) continue;
        const levels = lyricsSyncLevelEnum.options;
        const levelCount = levels.length;
        const outputLevel = levels.indexOf(result.conversion.outputLevels.at(-1) ?? 'plain');
        const sourceLevel = levels.indexOf(result.conversion.sourceLevels.at(-1) ?? 'plain');
        // Compare identity first, then the rendered quality and the source quality. Registry order breaks ties.
        const score = (result.exactIsrc ? levelCount ** 2 : 0) + outputLevel * levelCount + sourceLevel;
        if (score > bestScore) {
            winner = { ...result, conversion: result.conversion };
            bestScore = score;
        }
    }

    if (!winner) {
        failIfIncomplete(outcome);
        if (matched) throw new AppError('Requested lyrics representation is unavailable', 406);
        throw new AppError('Lyrics not found', 404);
    }

    const { document, conversion, provider } = winner;
    return {
        lyrics: conversion.render(),
        meta: {
            track: document.track,
            source: { ...document.source, provider },
            instrumental: document.instrumental,
            source_sync_levels: conversion.sourceLevels,
            annotations: document.annotations,
            partial: outcome.partial,
        },
    };
}

export function getLyrics({ provider, track, ...output }: LyricsQueryInput, context: LyricsRequestContext) {
    return retrieveLyrics(
        selectProviders(provider, 'lookup'),
        async (adapter, signal) => {
            const document = await adapter.lookup(track, signal);
            if (track.isrc && !('title' in track) && document?.track.isrc !== track.isrc) return null;
            return document;
        },
        output,
        context,
        track.isrc
    );
}

export function getLyricsById(
    { provider, id }: LyricsTrackParams,
    output: LyricsOutputOptions,
    context: LyricsRequestContext
) {
    return retrieveLyrics(
        selectProviders(provider, 'getById'),
        async (adapter, signal) => {
            const document = await adapter.getById?.(id, signal);
            if (document && document.source?.id !== id) throw new AppError('Unexpected lyrics record ID', 502);
            return document ?? null;
        },
        output,
        context
    );
}

export async function searchLyrics(
    { provider, ...query }: LyricsSearchQueryInput,
    context: LyricsRequestContext
): Promise<LyricsSearchResponse> {
    const outcome = await runLyricsProviders(
        selectProviders(provider, 'search'),
        async (adapter, signal) => ({
            provider: adapter.id,
            items: (await adapter.search?.(query, signal)) ?? [],
        }),
        context
    );

    const items: LyricsSearchResponse['items'] = [];
    const seen = new Set<string>();
    // Take one ranked candidate per provider each round so one source cannot fill the whole page.
    for (let index = 0; items.length < query.limit; index++) {
        let hasMore = false;
        for (const batch of outcome.values) {
            const candidate = batch.items[index];
            if (!candidate) continue;
            hasMore = true;
            const key = batch.provider + ':' + candidate.id;
            if (seen.has(key)) continue;
            seen.add(key);
            items.push({ ...candidate, provider: batch.provider });
            if (items.length === query.limit) break;
        }
        if (!hasMore) break;
    }

    if (!items.length) failIfIncomplete(outcome);
    return { items, total: items.length, partial: outcome.partial };
}
