import { lyricsProviderRegistry, resolveLyricsProvider, type LyricsSearchInput } from '../providers/lyrics';
import type {
    LyricsDocument,
    LyricsOutputOptions,
    LyricsProviderId,
    LyricsProviderInfo,
    LyricsResponse,
    LyricsSearchResponse,
    LyricsTrackIdentity,
} from '../types/core/lyrics.model';
import { AppError, assertData, executeProvider } from '../utils/error.utils';
import { convertLyrics } from '../utils/lyrics.utils';

export const lyricsUnavailable = (): never => {
    throw new AppError('Catalog lyrics are temporarily unavailable', 501);
};

export function getLyricsProviders(): { items: LyricsProviderInfo[] } {
    return {
        items: Object.values(lyricsProviderRegistry).map((provider) => ({
            id: provider.details.id,
            name: provider.details.name,
            available: provider.isAvailable(),
            capabilities: {
                lookup: true,
                search: Boolean(provider.search),
                by_id: Boolean(provider.getById),
                sync_levels: provider.details.syncLevels,
            },
        })),
    };
}

function renderLyrics(
    document: LyricsDocument,
    provider: LyricsProviderId,
    output: LyricsOutputOptions
): LyricsResponse {
    const lyrics = convertLyrics(document, output);
    if (!lyrics) throw new AppError('Requested lyrics representation is unavailable', 406);

    return {
        lyrics,
        meta: {
            track: document.track,
            source: { ...document.source, provider },
            instrumental: document.instrumental,
            annotations: document.annotations,
        },
    };
}

export const getLyrics = (track: LyricsTrackIdentity, output: LyricsOutputOptions, providerId: LyricsProviderId) =>
    executeProvider(async () => {
        const provider = resolveLyricsProvider(providerId);
        const document = assertData(await provider.lookup(track), 'Lyrics not found');
        const matchedIsrc = document.track.isrc;
        if (track.isrc && (matchedIsrc || !track.title) && matchedIsrc !== track.isrc) {
            throw new AppError('Lyrics not found', 404);
        }
        return renderLyrics(document, providerId, output);
    }, 'Failed to fetch lyrics');

export const getLyricsById = (id: string, output: LyricsOutputOptions, providerId: LyricsProviderId) =>
    executeProvider(async () => {
        const provider = resolveLyricsProvider(providerId);
        if (!provider.getById) throw new AppError('Lyrics provider does not support lookup by ID', 501);

        const document = assertData(await provider.getById(id), 'Lyrics not found');
        if (document.source?.id !== id) throw new AppError('Unexpected lyrics record ID', 502);
        return renderLyrics(document, providerId, output);
    }, 'Failed to fetch lyrics by ID');

export const searchLyrics = (query: LyricsSearchInput, providerId: LyricsProviderId): Promise<LyricsSearchResponse> =>
    executeProvider(async () => {
        const provider = resolveLyricsProvider(providerId);
        if (!provider.search) throw new AppError('Lyrics provider does not support search', 501);

        const candidates = await provider.search(query);
        const items = candidates.length > query.limit ? candidates.slice(0, query.limit) : candidates;
        return { items, total: items.length };
    }, 'Failed to search lyrics');
