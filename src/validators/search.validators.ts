import { createPaginatedQuery } from './pagination.validators';
import { nonEmptyString } from './primitives.validators';
import { providerQuery } from './provider.validators';
import { z } from 'zod';

/**
 * Search type enum.
 */
export const searchTypeEnum = z.enum(['song', 'album', 'artist', 'playlist', 'all']);

/**
 * Search query schema (includes pagination and provider).
 */
export const searchQuery = createPaginatedQuery({
    q: nonEmptyString('Query required'),
    ...providerQuery.shape,
});

/**
 * Global search query schema (includes type filter).
 */
export const globalSearchQuery = createPaginatedQuery({
    q: nonEmptyString('Query required'),
    type: searchTypeEnum.default('all'),
    ...providerQuery.shape,
});

export type GlobalSearchQuery = z.infer<typeof globalSearchQuery>;
export type SearchQuery = z.infer<typeof searchQuery>;
export type SearchType = z.infer<typeof searchTypeEnum>;
