import { nonNegativeInt, positiveInt } from './primitives.validators';
import { providerQuery } from './provider.validators';
import { z } from 'zod';

const DEFAULT_PAGINATION_LIMIT = 10;
const MAX_PAGINATION_LIMIT = 100;
const DEFAULT_PAGINATION_OFFSET = 0;

/** Shared limit for paginated queries and endpoints that accept a count only. */
export const paginationLimit = positiveInt(1, MAX_PAGINATION_LIMIT).default(DEFAULT_PAGINATION_LIMIT);

const paginationFields = {
    limit: paginationLimit,
    offset: nonNegativeInt().default(DEFAULT_PAGINATION_OFFSET),
};

/** Extends endpoint fields with validated pagination and derives the 1-based page. */
export const createPaginatedQuery = <T extends z.ZodRawShape = Record<string, never>>(extra?: T) =>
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
    ...providerQuery.shape,
});

/**
 * Paginated list query with provider.
 */
export const paginatedProviderQuery = createPaginatedQuery(providerQuery.shape);

export type ListQuery = z.infer<typeof listQuery>;
export type PaginatedProviderQuery = z.infer<typeof paginatedProviderQuery>;
export type Pagination = z.infer<typeof paginationQuery>;
export type SortBy = z.infer<typeof sortByEnum>;
export type SortOrder = z.infer<typeof sortOrderEnum>;
export type SortingQuery = z.infer<typeof sortingQuery>;
