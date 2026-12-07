import { z } from 'zod';

/* ------------------------------- Primitives ------------------------------- */

const DEFAULT_PAGINATION_LIMIT = 10;
const MAX_PAGINATION_LIMIT = 100;
const DEFAULT_PAGINATION_OFFSET = 0;
const MIN_RELEASE_YEAR = 1900;
const MAX_RELEASE_YEAR = 2100;
const DEFAULT_BROWSE_LANGUAGE = 'hindi';
const MAX_BATCH_IDS = 50;

/**
 * Non-empty trimmed string validation.
 */
export const nonEmptyString = (msg = 'Required') => z.string(msg).trim().min(1, msg);

/**
 * Preprocesses numeric query/param inputs safely so empty strings, `null`,
 * booleans, arrays, and objects are rejected rather than coerced to `0` or `1`.
 */
const preprocessNumber = (value: unknown): unknown => {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed.length > 0 ? Number(trimmed) : Number.NaN;
    }
    return Number.NaN;
};

const safeInt = (min: number, max: number = Number.MAX_SAFE_INTEGER) =>
    z.preprocess(
        preprocessNumber,
        z
            .number({
                error: (issue) => (issue.code === 'invalid_type' ? 'Expected a valid integer' : undefined),
            })
            .int()
            .min(min)
            .max(max)
            .refine(Number.isSafeInteger, 'Must be a safe integer')
    );

/**
 * Positive safe integer (`>= 1`) with configurable bounds.
 */
export const positiveInt = (min = 1, max: number = Number.MAX_SAFE_INTEGER) => safeInt(Math.max(1, min), max);

/**
 * Non-negative safe integer (`>= 0`) with configurable upper bound.
 */
export const nonNegativeInt = (max: number = Number.MAX_SAFE_INTEGER) => safeInt(0, max);

/**
 * Shared language filter validation.
 */
export const languageSchema = nonEmptyString('Language must not be empty');

/**
 * Shared release year validation (`1900`–`2100`).
 */
export const yearSchema = positiveInt(MIN_RELEASE_YEAR, MAX_RELEASE_YEAR);

/* ------------------------------- Providers -------------------------------- */

/**
 * Supported streaming provider enum.
 */
export const providerEnum = z.enum(['saavn', 'gaana', 'qobuz', 'tidal']);

/**
 * Stream quality tier enum.
 */
export const streamQualityEnum = z.enum(['very_low', 'low', 'medium', 'high', 'lossless', 'hi_res']);

/**
 * Shared provider query field shape with default (`saavn`).
 */
export const providerField = {
    provider: providerEnum.default('saavn'),
};

/**
 * Provider query parameter schema with default.
 */
export const providerQuery = z.object(providerField);

/* ------------------------------- Pagination ------------------------------- */

const paginationFields = {
    limit: positiveInt(1, MAX_PAGINATION_LIMIT).default(DEFAULT_PAGINATION_LIMIT),
    offset: nonNegativeInt().default(DEFAULT_PAGINATION_OFFSET),
};

const createPaginatedQuery = <T extends z.ZodRawShape = Record<string, never>>(extra?: T) =>
    z.object(extra ? { ...extra, ...paginationFields } : paginationFields).transform((value) => {
        const parsed = value as (string extends keyof T ? unknown : z.output<z.ZodObject<T>>) & {
            limit: number;
            offset: number;
        };
        return {
            ...parsed,
            page: Math.floor(parsed.offset / parsed.limit) + 1,
        };
    });

/**
 * Sort order enum.
 */
export const sortOrderEnum = z.enum(['asc', 'desc']);

/**
 * Sort by enum for artist content.
 */
export const sortByEnum = z.enum(['popularity', 'alphabetical', 'latest']);

/**
 * Pagination query parameters (validated with derived 1-based `page`).
 */
export const paginationQuery = createPaginatedQuery();

/**
 * Sorting query parameters.
 */
export const sortingQuery = z.object({
    sortBy: sortByEnum.default('popularity'),
    sortOrder: sortOrderEnum.default('desc'),
});

/**
 * Combined list query (pagination + sorting + provider).
 */
export const listQuery = createPaginatedQuery({
    ...sortingQuery.shape,
    ...providerField,
});

/**
 * Paginated list query with provider.
 */
export const paginatedProviderQuery = createPaginatedQuery(providerField);

/* --------------------------------- Search --------------------------------- */

/**
 * Search type enum.
 */
export const searchTypeEnum = z.enum(['song', 'album', 'artist', 'playlist', 'all']);

/**
 * Search query schema (includes pagination and provider).
 */
export const searchQuery = createPaginatedQuery({
    q: nonEmptyString('Query required'),
    ...providerField,
});

/**
 * Global search query schema (includes type filter).
 */
export const globalSearchQuery = createPaginatedQuery({
    q: nonEmptyString('Query required'),
    type: searchTypeEnum.default('all'),
    ...providerField,
});

/* --------------------------------- Browse --------------------------------- */

/**
 * Browse trending entity filter enum.
 */
export const browseEntityEnum = z.enum(['song', 'album', 'playlist']);

/**
 * Paginated browse query schema (with optional language filter).
 */
export const browsePaginatedQuery = createPaginatedQuery({
    language: languageSchema.optional(),
    ...providerField,
});

/**
 * Browse trending query schema (entity type + optional language + pagination).
 */
export const browseTrendingQuery = createPaginatedQuery({
    type: browseEntityEnum.default('song'),
    language: languageSchema.optional(),
    ...providerField,
});

/**
 * Release year path parameter schema.
 */
export const yearParam = z.object({
    year: yearSchema,
});

/**
 * Top albums by year query schema (optional year override, language, pagination).
 */
export const albumsByYearQuery = createPaginatedQuery({
    year: yearSchema.optional(),
    language: languageSchema.default(DEFAULT_BROWSE_LANGUAGE),
    ...providerField,
});

/**
 * Radio station tracks query schema.
 */
export const stationSongsQuery = z.object({
    language: languageSchema.default(DEFAULT_BROWSE_LANGUAGE),
    limit: paginationFields.limit,
    ...providerField,
});

/* --------------------------------- Music ---------------------------------- */

/**
 * Supported link entity type enum for resolver.
 */
export const resolveEntityEnum = z.enum(['song', 'album', 'artist', 'playlist', 'label']);

/**
 * Song related relation mode enum.
 */
export const songRelatedByEnum = z.enum(['artist', 'actor']);

/**
 * Generic ID path parameter schema.
 */
export const idParam = z.object({ id: nonEmptyString('ID required') });

const linkField = {
    link: nonEmptyString('Link is required'),
};

/**
 * Link query parameter with provider.
 */
export const linkQuery = z.object({
    ...linkField,
    ...providerField,
});

/**
 * Universal link resolver query (auto-detects provider/type if omitted).
 */
export const resolveQuery = z.object({
    ...linkField,
    provider: providerEnum.optional(),
    type: resolveEntityEnum.optional(),
});

/**
 * Parses and deduplicates comma-separated IDs while preserving order.
 */
const parseUniqueBatchIds = (value: string): string[] =>
    Array.from(
        new Set(
            value
                .split(',')
                .map((id) => id.trim())
                .filter(Boolean)
        )
    );

/**
 * Batch comma-separated IDs query with provider (explicitly deduplicates IDs, 1–50 items).
 */
export const batchIdsQuery = z.object({
    ids: nonEmptyString('IDs are required')
        .transform(parseUniqueBatchIds)
        .refine((arr) => arr.length > 0 && arr.length <= MAX_BATCH_IDS, {
            message: `Provide between 1 and ${MAX_BATCH_IDS} comma-separated IDs`,
        }),
    ...providerField,
});

/**
 * Suggestions query schema (`limit` + `provider`).
 */
export const suggestionsQuery = z.object({
    limit: paginationFields.limit,
    ...providerField,
});

/**
 * Stream query schema (optional `quality` + `provider`).
 */
export const streamQuery = z.object({
    quality: streamQualityEnum.optional(),
    ...providerField,
});

/**
 * Related songs query schema (`by` + pagination + `provider`).
 */
export const songRelatedQuery = createPaginatedQuery({
    by: songRelatedByEnum.default('artist'),
    ...providerField,
});

/* --------------------------------- Lyrics --------------------------------- */

const parseOptionalBoolean = (value: unknown): unknown => {
    if (value === undefined || value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === '') return undefined;
        if (normalized === 'true' || normalized === '1') return true;
        if (normalized === 'false' || normalized === '0') return false;
    }
    return value;
};

const optionalPositiveNumber = (max: number) =>
    z.preprocess((value) => {
        if (value === undefined || value === null) return undefined;
        if (typeof value === 'string' && value.trim() === '') return undefined;
        return preprocessNumber(value);
    }, z.number().positive('Must be greater than 0').max(max).optional());

/**
 * Supported external LRC/TTML lyrics providers.
 */
export const lyricsSourceEnum = z.enum(['betterlyrics', 'lyricsplus', 'paxsenix', 'lrclib', 'musixmatch', 'simpmusic']);

/**
 * Lyrics providers supporting standalone search queries.
 */
export const lyricsSearchSourceEnum = z.enum(['lrclib', 'paxsenix', 'musixmatch', 'all']);

const parseCommaSeparatedSources = (value: string): Array<z.infer<typeof lyricsSourceEnum>> =>
    Array.from(
        new Set(
            value
                .split(',')
                .map((item) => item.trim().toLowerCase())
                .filter(Boolean)
        )
    ).map((item) => lyricsSourceEnum.parse(item));

/**
 * Query schema for `GET /api/lyrics` accepting track metadata, optional duration,
 * optional YouTube video ID, and provider selection/filtering options.
 */
export const lyricsQuery = z
    .object({
        track: nonEmptyString('Track name must not be empty').optional(),
        title: nonEmptyString('Title must not be empty').optional(),
        artist: nonEmptyString('Artist name must not be empty').optional(),
        album: nonEmptyString('Album name must not be empty').optional(),
        duration: optionalPositiveNumber(86_400),
        durationMs: optionalPositiveNumber(86_400_000),
        videoId: nonEmptyString('Video ID must not be empty').optional(),
        source: lyricsSourceEnum.optional(),
        sources: nonEmptyString('Sources must not be empty')
            .transform((val, ctx) => {
                try {
                    const parsed = parseCommaSeparatedSources(val);
                    if (parsed.length === 0) {
                        ctx.addIssue({ code: 'custom', message: 'Provide at least one valid lyrics source' });
                        return z.NEVER;
                    }
                    return parsed;
                } catch {
                    ctx.addIssue({
                        code: 'custom',
                        message: `Invalid lyrics source in list. Allowed: ${lyricsSourceEnum.options.join(', ')}`,
                    });
                    return z.NEVER;
                }
            })
            .optional(),
        syncedOnly: z.preprocess(parseOptionalBoolean, z.boolean()).default(false),
    })
    .refine((data) => Boolean(data.track || data.title || (data.source === 'simpmusic' && data.videoId)), {
        message: 'Provide track or title query parameter (or videoId when source=simpmusic)',
        path: ['track'],
    });

/**
 * Query schema for `GET /api/lyrics/search`.
 */
export const lyricsSearchQuery = createPaginatedQuery({
    q: nonEmptyString('Search query must not be empty').optional(),
    track: nonEmptyString('Track name must not be empty').optional(),
    artist: nonEmptyString('Artist name must not be empty').optional(),
    source: lyricsSearchSourceEnum.default('all'),
}).refine((data) => Boolean(data.q || data.track), {
    message: 'Provide q or track query parameter',
    path: ['q'],
});

/**
 * Query schema for `GET /api/lyrics/:id`.
 */
export const lyricsByIdQuery = z.object({
    source: lyricsSourceEnum.default('lrclib'),
});

/* ------------------------------ Type Exports ------------------------------ */

export type Provider = z.infer<typeof providerEnum>;
export type StreamQuality = z.infer<typeof streamQualityEnum>;
export type SearchType = z.infer<typeof searchTypeEnum>;
export type ResolveEntity = z.infer<typeof resolveEntityEnum>;
export type BrowseEntity = z.infer<typeof browseEntityEnum>;
export type SongRelatedBy = z.infer<typeof songRelatedByEnum>;
export type SortOrder = z.infer<typeof sortOrderEnum>;
export type SortBy = z.infer<typeof sortByEnum>;

export type IdParam = z.infer<typeof idParam>;
export type YearParam = z.infer<typeof yearParam>;
export type ProviderQuery = z.infer<typeof providerQuery>;
export type Pagination = z.infer<typeof paginationQuery>;
export type SortingQuery = z.infer<typeof sortingQuery>;
export type ListQuery = z.infer<typeof listQuery>;
export type PaginatedProviderQuery = z.infer<typeof paginatedProviderQuery>;
export type SearchQuery = z.infer<typeof searchQuery>;
export type GlobalSearchQuery = z.infer<typeof globalSearchQuery>;
export type LinkQuery = z.infer<typeof linkQuery>;
export type ResolveQuery = z.infer<typeof resolveQuery>;
export type BatchIdsQuery = z.infer<typeof batchIdsQuery>;
export type SuggestionsQuery = z.infer<typeof suggestionsQuery>;
export type StreamQuery = z.infer<typeof streamQuery>;
export type SongRelatedQuery = z.infer<typeof songRelatedQuery>;
export type BrowsePaginatedQuery = z.infer<typeof browsePaginatedQuery>;
export type BrowseTrendingQuery = z.infer<typeof browseTrendingQuery>;
export type AlbumsByYearQuery = z.infer<typeof albumsByYearQuery>;
export type StationSongsQuery = z.infer<typeof stationSongsQuery>;
export type LyricsSource = z.infer<typeof lyricsSourceEnum>;
export type LyricsSearchSource = z.infer<typeof lyricsSearchSourceEnum>;
export type LyricsQueryInput = z.infer<typeof lyricsQuery>;
export type LyricsSearchQueryInput = z.infer<typeof lyricsSearchQuery>;
export type LyricsByIdQueryInput = z.infer<typeof lyricsByIdQuery>;
