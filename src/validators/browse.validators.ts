import { createPaginatedQuery, paginationLimit } from './pagination.validators';
import { languageSchema, yearSchema } from './primitives.validators';
import { providerQuery } from './provider.validators';
import { z } from 'zod';

const DEFAULT_BROWSE_LANGUAGE = 'hindi';

/**
 * Browse trending entity filter enum.
 */
export const browseEntityEnum = z.enum(['song', 'album', 'playlist']);

/**
 * Paginated browse query schema (with optional language filter).
 */
export const browsePaginatedQuery = createPaginatedQuery({
    language: languageSchema.optional(),
    ...providerQuery.shape,
});

/**
 * Browse trending query schema (entity type + optional language + pagination).
 */
export const browseTrendingQuery = createPaginatedQuery({
    type: browseEntityEnum.default('song'),
    language: languageSchema.optional(),
    ...providerQuery.shape,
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
    ...providerQuery.shape,
});

/**
 * Radio station tracks query schema.
 */
export const stationSongsQuery = z.object({
    language: languageSchema.default(DEFAULT_BROWSE_LANGUAGE),
    limit: paginationLimit,
    ...providerQuery.shape,
});

export type AlbumsByYearQuery = z.infer<typeof albumsByYearQuery>;
export type BrowseEntity = z.infer<typeof browseEntityEnum>;
export type BrowsePaginatedQuery = z.infer<typeof browsePaginatedQuery>;
export type BrowseTrendingQuery = z.infer<typeof browseTrendingQuery>;
export type StationSongsQuery = z.infer<typeof stationSongsQuery>;
export type YearParam = z.infer<typeof yearParam>;
