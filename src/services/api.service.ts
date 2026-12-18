import { env } from '../config/env';
import { isTidalConfigured } from '../providers/tidal/tidal.client';
import type {
    ApiDiscoveryPayload,
    ApiFeature,
    ApiQueryParam,
    MusicProvider,
    ProviderRouteSupport,
    QueryParamType,
    RouteProviderSupport,
    UnsupportedProviderCapability,
} from '../types/core/api.model';
import {
    albumsByYearQuery,
    browsePaginatedQuery,
    browseTrendingQuery,
    stationSongsQuery,
} from '../validators/browse.validators';
import { linkQuery, resolveQuery } from '../validators/catalog.validators';
import { lyricsQuery, lyricsSearchQuery, lyricsTrackQuery } from '../validators/lyrics.validators';
import { listQuery, paginatedProviderQuery } from '../validators/pagination.validators';
import { providerEnum, providerQuery } from '../validators/provider.validators';
import { globalSearchQuery, searchQuery } from '../validators/search.validators';
import { batchIdsQuery, songRelatedQuery, streamQuery, suggestionsQuery } from '../validators/songs.validators';
import { getLyricsProviders } from './lyrics.service';
import { z } from 'zod';

/* ------------------------- Zod Schema Extraction -------------------------- */

const COMMON_PARAM_DESCRIPTIONS: Readonly<Record<string, string>> = {
    provider: 'Music provider to query',
    q: 'Search keyword',
    link: 'Share URL from a supported music provider',
    ids: 'Comma-separated track IDs (1-50 items)',
    limit: 'Maximum number of items to return',
    offset: 'Number of items to skip for pagination',
    sortBy: 'Field used to sort artist results',
    sortOrder: 'Sort direction for results',
    language: 'Language filter for results',
    quality: 'Requested audio stream quality tier',
    by: 'Relationship type used to fetch related songs',
    year: 'Optional 4-digit release year override',
};

const isPrimitive = (value: unknown): value is string | number | boolean =>
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const unwrapObjectShape = (schema: z.ZodType): Record<string, z.ZodType> => {
    let current: unknown = schema;
    while (current instanceof z.ZodPipe) {
        current = current.in;
    }

    if (!(current instanceof z.ZodObject)) {
        return {};
    }

    return current.shape as Record<string, z.ZodType>;
};

const resolvePrimitiveType = (schema: unknown): QueryParamType => {
    if (schema instanceof z.ZodNumber) {
        return 'number';
    }
    if (schema instanceof z.ZodBoolean) {
        return 'boolean';
    }
    return 'string';
};

const extractFieldParam = (name: string, fieldSchema: z.ZodType, descriptionOverride?: string): ApiQueryParam => {
    let current: unknown = fieldSchema;
    let required = true;
    let defaultValue: string | number | boolean | undefined;
    let zodDescription: string | undefined;

    while (current instanceof z.ZodType) {
        zodDescription ??= current.description;

        if (current instanceof z.ZodOptional || current instanceof z.ZodNullable) {
            required = false;
            current = current.unwrap();
            continue;
        }

        if (current instanceof z.ZodDefault) {
            required = false;
            const rawDefault: unknown = current.def.defaultValue;
            if (isPrimitive(rawDefault)) {
                defaultValue = rawDefault;
            }
            current = current.unwrap();
            continue;
        }

        if (current instanceof z.ZodPipe) {
            current = !(current.out instanceof z.ZodTransform) ? current.out : current.in;
            continue;
        }

        break;
    }

    if (current instanceof z.ZodType) {
        zodDescription ??= current.description;
    }

    const param: ApiQueryParam = {
        name,
        type: resolvePrimitiveType(current),
    };

    const description = zodDescription ?? descriptionOverride ?? COMMON_PARAM_DESCRIPTIONS[name];
    if (description) {
        param.description = description;
    }

    param.required = required;

    if (current instanceof z.ZodEnum) {
        param.options = current.options.map(String);
    }

    if (defaultValue !== undefined) {
        param.default = defaultValue;
    }

    if (current instanceof z.ZodNumber) {
        const { minValue, maxValue } = current;
        if (minValue !== null && Number.isFinite(minValue) && minValue > Number.MIN_SAFE_INTEGER) {
            param.min = minValue;
        }
        if (maxValue !== null && Number.isFinite(maxValue) && maxValue < Number.MAX_SAFE_INTEGER) {
            param.max = maxValue;
        }
    }

    return param;
};

const extractQueryParams = (schema: z.ZodType, descriptions?: Readonly<Record<string, string>>): ApiQueryParam[] =>
    Object.entries(unwrapObjectShape(schema)).map(([name, fieldSchema]) =>
        extractFieldParam(name, fieldSchema, descriptions?.[name])
    );

/* -------------------------------- Metadata -------------------------------- */

const API_VERSION = '1.0.0';
const PROVIDERS: readonly MusicProvider[] = providerEnum.options;
const DEFAULT_PROVIDER: MusicProvider = providerQuery.shape.provider.def.defaultValue;
const TIDAL_UNCONFIGURED_REASON = 'Missing TIDAL_CLIENT_ID or TIDAL_CLIENT_SECRET configuration';

/* -------------------------- Query Param Presets --------------------------- */

const QUERY_PARAMS = {
    resolve: extractQueryParams(resolveQuery, {
        provider: 'Target provider (auto-detected from URL when omitted)',
        type: 'Entity type to resolve (auto-detected from URL when omitted)',
    }),
    globalSearch: extractQueryParams(globalSearchQuery, {
        type: 'Catalog entity type to search',
    }),
    search: extractQueryParams(searchQuery),
    batchIds: extractQueryParams(batchIdsQuery),
    link: extractQueryParams(linkQuery),
    provider: extractQueryParams(providerQuery),
    suggestions: extractQueryParams(suggestionsQuery),
    stream: extractQueryParams(streamQuery),
    songRelated: extractQueryParams(songRelatedQuery),
    paginatedProvider: extractQueryParams(paginatedProviderQuery),
    list: extractQueryParams(listQuery),
    browseTrending: extractQueryParams(browseTrendingQuery, {
        type: 'Trending entity type',
    }),
    browsePaginated: extractQueryParams(browsePaginatedQuery),
    albumsByYear: extractQueryParams(albumsByYearQuery),
    stationSongs: extractQueryParams(stationSongsQuery, {
        language: 'Radio station language',
    }),
    // The shared schema can also carry an ISRC alone. The active adapter requires both fields.
    lyrics: extractQueryParams(lyricsQuery, {
        title: 'Track title',
        artist: 'Track artist',
        isrc: 'Optional recording identifier. LRCLIB cannot look up or verify an ISRC.',
    }).map((param) => (param.name === 'title' || param.name === 'artist' ? { ...param, required: true } : param)),
    lyricsSearch: extractQueryParams(lyricsSearchQuery, {
        title: 'Track title',
        artist: 'Optional track artist',
        isrc: 'Optional recording identifier. LRCLIB cannot search by ISRC.',
    }),
    lyricsTrack: extractQueryParams(lyricsTrackQuery),
} as const;

/* ------------------------ Provider Support Helpers ------------------------ */

const ALL_SUPPORTED: RouteProviderSupport = {
    saavn: 'supported',
    gaana: 'supported',
    qobuz: 'supported',
    tidal: 'supported',
};

const support = (overrides: Partial<RouteProviderSupport> = {}): RouteProviderSupport => ({
    ...ALL_SUPPORTED,
    ...overrides,
});

const unsupported = (reason: string): ProviderRouteSupport => ({
    status: 'unsupported',
    reason,
});

const partial = (
    capabilities: UnsupportedProviderCapability | UnsupportedProviderCapability[]
): ProviderRouteSupport => ({
    status: 'partial',
    unsupported: Array.isArray(capabilities) ? capabilities : [capabilities],
});

const ACTOR_RELATED_UNSUPPORTED = partial({
    capability: 'by=actor',
    reason: 'Actor-based related songs are not supported by this provider',
});

const GAANA_ALPHABETICAL_SORT_UNSUPPORTED = partial({
    capability: 'sortBy=alphabetical',
    reason: "Gaana does not support 'alphabetical' sorting; use 'popularity' or 'latest'",
});

const LABEL_URL_UNSUPPORTED = partial({
    capability: 'type=label',
    reason: 'Label URL resolution is not supported by this provider',
});

const LABELS_UNSUPPORTED = unsupported('Labels are not supported by this provider');
const STREAM_UNSUPPORTED = unsupported('Stream URLs require user subscription authentication and are not supported');

/* -------------------------------- Resolve --------------------------------- */

const RESOLVE_FEATURE: ApiFeature = {
    name: 'Resolve',
    description: 'Resolve provider share URLs into normalized resource metadata.',
    routes: [
        {
            method: 'GET',
            path: '/api/resolve',
            description: 'Resolve a song, album, artist, playlist, or label URL from any provider',
            queryParams: QUERY_PARAMS.resolve,
            providers: support({
                gaana: LABEL_URL_UNSUPPORTED,
                tidal: LABEL_URL_UNSUPPORTED,
            }),
        },
    ],
};

/* --------------------------------- Search --------------------------------- */

const SEARCH_FEATURE: ApiFeature = {
    name: 'Search',
    description: 'Search across songs, albums, artists, and playlists.',
    routes: [
        {
            method: 'GET',
            path: '/api/search',
            description: 'Unified search across all catalog entity types or a specific type',
            queryParams: QUERY_PARAMS.globalSearch,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/search/songs',
            description: 'Search for songs by keyword',
            queryParams: QUERY_PARAMS.search,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/search/albums',
            description: 'Search for albums by keyword',
            queryParams: QUERY_PARAMS.search,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/search/artists',
            description: 'Search for artists by keyword',
            queryParams: QUERY_PARAMS.search,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/search/playlists',
            description: 'Search for playlists by keyword',
            queryParams: QUERY_PARAMS.search,
            providers: support(),
        },
    ],
};

/* --------------------------------- Songs ---------------------------------- */

const SONGS_FEATURE: ApiFeature = {
    name: 'Songs',
    description: 'Fetch track metadata, stream URLs, lyrics, suggestions, and related songs.',
    routes: [
        {
            method: 'GET',
            path: '/api/songs/batch',
            description: 'Fetch multiple songs by comma-separated track IDs',
            queryParams: QUERY_PARAMS.batchIds,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/songs/resolve',
            description: 'Resolve a song share URL into track metadata',
            queryParams: QUERY_PARAMS.link,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/songs/:id',
            description: 'Get full metadata for a song by ID',
            queryParams: QUERY_PARAMS.provider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/songs/:id/suggestions',
            description: 'Get recommended next songs based on a track ID',
            queryParams: QUERY_PARAMS.suggestions,
            providers: support({ qobuz: unsupported('Song suggestions are not supported by this provider') }),
        },
        {
            method: 'GET',
            path: '/api/songs/:id/stream',
            description: 'Get a single stream URL at the requested audio quality tier',
            queryParams: QUERY_PARAMS.stream,
            providers: support({
                tidal: STREAM_UNSUPPORTED,
            }),
        },
        {
            method: 'GET',
            path: '/api/songs/:id/streams',
            description: 'Get all available stream URLs across quality tiers for a song',
            queryParams: QUERY_PARAMS.provider,
            providers: support({
                tidal: STREAM_UNSUPPORTED,
            }),
        },
        {
            method: 'GET',
            path: '/api/songs/:id/lyrics',
            description: 'Retrieve song lyrics (temporarily unavailable)',
            queryParams: QUERY_PARAMS.provider,
            providers: support({
                saavn: unsupported('Catalog lyrics are disabled'),
                gaana: unsupported('Catalog lyrics are disabled'),
                qobuz: unsupported('Catalog lyrics are disabled'),
                tidal: unsupported('Catalog lyrics are disabled'),
            }),
        },
        {
            method: 'GET',
            path: '/api/songs/:id/related',
            description: 'Get other songs featuring the same artist or actor',
            queryParams: QUERY_PARAMS.songRelated,
            providers: support({
                gaana: ACTOR_RELATED_UNSUPPORTED,
                qobuz: ACTOR_RELATED_UNSUPPORTED,
                tidal: ACTOR_RELATED_UNSUPPORTED,
            }),
        },
    ],
};

/* --------------------------------- Albums --------------------------------- */

const ALBUMS_FEATURE: ApiFeature = {
    name: 'Albums',
    description: 'Fetch album metadata, tracklists, and album recommendations.',
    routes: [
        {
            method: 'GET',
            path: '/api/albums/resolve',
            description: 'Resolve an album share URL into album metadata',
            queryParams: QUERY_PARAMS.link,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/albums/:id',
            description: 'Get album details and embedded tracklist by ID',
            queryParams: QUERY_PARAMS.provider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/albums/:id/songs',
            description: 'Get paginated songs belonging to an album',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/albums/:id/suggestions',
            description: 'Get similar album recommendations for an album ID',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support(),
        },
    ],
};

/* -------------------------------- Artists --------------------------------- */

const ARTISTS_FEATURE: ApiFeature = {
    name: 'Artists',
    description: 'Fetch artist profiles, top songs, discographies, playlists, similar artists, and radio.',
    routes: [
        {
            method: 'GET',
            path: '/api/artists/resolve',
            description: 'Resolve an artist share URL into artist profile metadata',
            queryParams: QUERY_PARAMS.link,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/artists/:id',
            description: 'Get artist profile details by ID',
            queryParams: QUERY_PARAMS.provider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/artists/:id/songs',
            description: 'Get paginated songs by an artist with optional sorting',
            queryParams: QUERY_PARAMS.list,
            providers: support({
                gaana: GAANA_ALPHABETICAL_SORT_UNSUPPORTED,
            }),
        },
        {
            method: 'GET',
            path: '/api/artists/:id/albums',
            description: 'Get paginated albums by an artist with optional sorting',
            queryParams: QUERY_PARAMS.list,
            providers: support({
                gaana: GAANA_ALPHABETICAL_SORT_UNSUPPORTED,
            }),
        },
        {
            method: 'GET',
            path: '/api/artists/:id/similar',
            description: 'Get similar artists related to an artist ID',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/artists/:id/playlists',
            description: 'Get curated playlists featuring or dedicated to an artist',
            queryParams: QUERY_PARAMS.list,
            providers: support({
                gaana: GAANA_ALPHABETICAL_SORT_UNSUPPORTED,
                tidal: unsupported('Artist playlists are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/artists/:id/radio',
            description: 'Get an artist radio song queue',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                gaana: unsupported('Artist radio is not supported by this provider'),
                qobuz: unsupported('Artist radio is not supported by this provider'),
            }),
        },
    ],
};

/* ------------------------------- Playlists -------------------------------- */

const PLAYLISTS_FEATURE: ApiFeature = {
    name: 'Playlists',
    description: 'Fetch playlist metadata, paginated tracks, and playlist suggestions.',
    routes: [
        {
            method: 'GET',
            path: '/api/playlists/resolve',
            description: 'Resolve a playlist share URL into playlist metadata',
            queryParams: QUERY_PARAMS.link,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/playlists/:id',
            description: 'Get playlist details and tracks by ID',
            queryParams: QUERY_PARAMS.provider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/playlists/:id/songs',
            description: 'Get paginated songs belonging to a playlist',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/playlists/:id/suggestions',
            description: 'Get recommended playlists based on a playlist ID',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                gaana: unsupported('Playlist suggestions are not supported by this provider'),
                qobuz: unsupported('Playlist suggestions are not supported by this provider'),
                tidal: unsupported('Playlist suggestions are not supported by this provider'),
            }),
        },
    ],
};

/* --------------------------------- Labels --------------------------------- */

const LABELS_FEATURE: ApiFeature = {
    name: 'Labels',
    description: 'Fetch record label profiles and label album catalogs.',
    routes: [
        {
            method: 'GET',
            path: '/api/labels/link',
            description: 'Resolve a record label share URL into label metadata',
            queryParams: QUERY_PARAMS.link,
            providers: support({
                gaana: LABELS_UNSUPPORTED,
                tidal: LABELS_UNSUPPORTED,
            }),
        },
        {
            method: 'GET',
            path: '/api/labels/:id',
            description: 'Get record label details by ID',
            queryParams: QUERY_PARAMS.provider,
            providers: support({
                gaana: LABELS_UNSUPPORTED,
                tidal: LABELS_UNSUPPORTED,
            }),
        },
        {
            method: 'GET',
            path: '/api/labels/:id/albums',
            description: 'Get paginated albums released under a record label',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                gaana: LABELS_UNSUPPORTED,
                tidal: LABELS_UNSUPPORTED,
            }),
        },
    ],
};

/* --------------------------------- Browse --------------------------------- */

const BROWSE_FEATURE: ApiFeature = {
    name: 'Browse',
    description: 'Explore editorial home modules, charts, trending content, genres, moods, radio stations, and shows.',
    routes: [
        {
            method: 'GET',
            path: '/api/browse/modules',
            description: 'Get home editorial shelves and discovery modules',
            queryParams: QUERY_PARAMS.provider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/browse/trending',
            description: 'Get trending songs, albums, or playlists',
            queryParams: QUERY_PARAMS.browseTrending,
            providers: support({
                gaana: partial([
                    { capability: 'type=album', reason: 'Gaana trending supports songs only' },
                    { capability: 'type=playlist', reason: 'Gaana trending supports songs only' },
                ]),
                qobuz: partial({
                    capability: 'type=song',
                    reason: 'Qobuz trending supports album and playlist types only (omitting type defaults to song and fails)',
                }),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/charts',
            description: 'Get editorial charts',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                tidal: unsupported('Charts are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/new-releases',
            description: 'Get newly released albums and singles',
            queryParams: QUERY_PARAMS.browsePaginated,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/browse/albums',
            description: 'Get editorial browse albums',
            queryParams: QUERY_PARAMS.browsePaginated,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/browse/albums/year/:year',
            description: 'Get top albums released in a given four-digit year',
            queryParams: QUERY_PARAMS.albumsByYear,
            providers: support({
                gaana: unsupported('Browsing albums by year is not supported by this provider'),
                qobuz: unsupported('Browsing albums by year is not supported by this provider'),
                tidal: unsupported('Browsing albums by year is not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/featured-playlists',
            description: 'Get featured editorial playlists',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/browse/genres',
            description: 'Get available music genres',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support(),
        },
        {
            method: 'GET',
            path: '/api/browse/genres/:id',
            description: 'Get curated playlists for a specific genre ID',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                gaana: unsupported('Genre detail playlists are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/moods',
            description: 'Get mood and activity categories',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                gaana: unsupported('Moods are not supported by this provider'),
                qobuz: unsupported('Moods are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/stations',
            description: 'Get featured radio stations',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                qobuz: unsupported('Radio stations are not supported by this provider'),
                tidal: unsupported('Radio stations are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/stations/:id/songs',
            description: 'Get radio songs queued from a station ID',
            queryParams: QUERY_PARAMS.stationSongs,
            providers: support({
                gaana: unsupported('Station song queues are not supported by this provider'),
                qobuz: unsupported('Station song queues are not supported by this provider'),
                tidal: unsupported('Station song queues are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/top-searches',
            description: 'Get trending search terms',
            queryParams: QUERY_PARAMS.provider,
            providers: support({
                qobuz: unsupported('Top searches are not supported by this provider'),
                tidal: unsupported('Top searches are not supported by this provider'),
            }),
        },
        {
            method: 'GET',
            path: '/api/browse/shows',
            description: 'Get featured podcast shows',
            queryParams: QUERY_PARAMS.paginatedProvider,
            providers: support({
                gaana: unsupported('Podcast shows are not supported by this provider'),
                qobuz: unsupported('Podcast shows are not supported by this provider'),
                tidal: unsupported('Podcast shows are not supported by this provider'),
            }),
        },
    ],
};

/* ---------------------------- Feature Catalog ----------------------------- */

const getLyricsFeature = (): ApiFeature => {
    const { items: sources } = getLyricsProviders();
    const supportFor = (operation: 'lookup' | 'search' | 'by_id'): Record<string, ProviderRouteSupport> =>
        Object.fromEntries(
            sources.map(({ id, available, capabilities }) => [
                id,
                !capabilities[operation]
                    ? unsupported('This lyrics provider does not offer this operation')
                    : available
                      ? 'supported'
                      : unsupported('This lyrics provider is unavailable'),
            ])
        );
    const dedicatedLyrics = unsupported('This route uses dedicated lyrics providers');
    const providers = support({
        saavn: dedicatedLyrics,
        gaana: dedicatedLyrics,
        qobuz: dedicatedLyrics,
        tidal: dedicatedLyrics,
    });
    return {
        name: 'Lyrics',
        description:
            'Discover lyrics sources, search for candidate tracks, and retrieve lyrics by recording or source ID.',
        routes: [
            {
                method: 'GET',
                path: '/api/lyrics',
                description: 'Look up lyrics by track title and artist',
                queryParams: QUERY_PARAMS.lyrics.map(cloneQueryParam),
                providers,
                lyricsProviders: supportFor('lookup'),
            },
            {
                method: 'GET',
                path: '/api/lyrics/search',
                description: 'Search for lyrics track candidates',
                queryParams: QUERY_PARAMS.lyricsSearch.map(cloneQueryParam),
                providers,
                lyricsProviders: supportFor('search'),
            },
            {
                method: 'GET',
                path: '/api/lyrics/tracks/:id',
                description: 'Retrieve lyrics by provider and track ID',
                queryParams: QUERY_PARAMS.lyricsTrack.map(cloneQueryParam),
                providers,
                lyricsProviders: supportFor('by_id'),
            },
            {
                method: 'GET',
                path: '/api/lyrics/providers',
                description: 'List lyrics providers and capabilities',
                providers,
            },
        ],
    };
};

const BASE_FEATURES: readonly ApiFeature[] = [
    RESOLVE_FEATURE,
    SEARCH_FEATURE,
    SONGS_FEATURE,
    ALBUMS_FEATURE,
    ARTISTS_FEATURE,
    PLAYLISTS_FEATURE,
    LABELS_FEATURE,
    BROWSE_FEATURE,
];

const cloneQueryParam = (param: ApiQueryParam): ApiQueryParam => ({
    ...param,
    ...(param.options ? { options: [...param.options] } : {}),
});

const applyRuntimeAvailability = (features: readonly ApiFeature[]): ApiFeature[] => {
    const tidalReady = isTidalConfigured();

    return features.map((feature) => ({
        ...feature,
        routes: feature.routes.map((route) => {
            const tidalSupport = route.providers.tidal;
            const resolvedTidalSupport =
                !tidalReady && (tidalSupport === 'supported' || tidalSupport.status === 'partial')
                    ? unsupported(TIDAL_UNCONFIGURED_REASON)
                    : tidalSupport;

            return {
                ...route,
                ...(route.queryParams ? { queryParams: route.queryParams.map(cloneQueryParam) } : {}),
                providers: {
                    ...route.providers,
                    tidal: resolvedTidalSupport,
                },
            };
        }),
    }));
};

/* ----------------------------- Public Service ----------------------------- */

/** Builds the live API feature discovery payload wrapped by `successPlugin` at `GET /api`. */
export const getApiDiscovery = (): ApiDiscoveryPayload => ({
    name: env.APP_NAME,
    version: API_VERSION,
    defaultProvider: DEFAULT_PROVIDER,
    providers: [...PROVIDERS],
    features: [...applyRuntimeAvailability(BASE_FEATURES), getLyricsFeature()],
});
