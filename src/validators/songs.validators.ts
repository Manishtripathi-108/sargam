import { createPaginatedQuery, paginationLimit } from './pagination.validators';
import { nonEmptyString } from './primitives.validators';
import { providerQuery } from './provider.validators';
import { z } from 'zod';

const MAX_BATCH_IDS = 50;

/**
 * Stream quality tier enum.
 */
export const streamQualityEnum = z.enum(['very_low', 'low', 'medium', 'high', 'lossless', 'hi_res']);

/**
 * Song related relation mode enum.
 */
export const songRelatedByEnum = z.enum(['artist', 'actor']);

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
    ...providerQuery.shape,
});

/**
 * Suggestions query schema (`limit` + `provider`).
 */
export const suggestionsQuery = z.object({
    limit: paginationLimit,
    ...providerQuery.shape,
});

/**
 * Stream query schema (optional `quality` + `provider`).
 */
export const streamQuery = z.object({
    quality: streamQualityEnum.optional(),
    ...providerQuery.shape,
});

/**
 * Related songs query schema (`by` + pagination + `provider`).
 */
export const songRelatedQuery = createPaginatedQuery({
    by: songRelatedByEnum.default('artist'),
    ...providerQuery.shape,
});

export type BatchIdsQuery = z.infer<typeof batchIdsQuery>;
export type SongRelatedBy = z.infer<typeof songRelatedByEnum>;
export type SongRelatedQuery = z.infer<typeof songRelatedQuery>;
export type StreamQuality = z.infer<typeof streamQualityEnum>;
export type StreamQuery = z.infer<typeof streamQuery>;
export type SuggestionsQuery = z.infer<typeof suggestionsQuery>;
