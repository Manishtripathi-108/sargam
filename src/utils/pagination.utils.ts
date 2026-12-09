import type { Paginated } from '../types/core/pagination.model';

/**
 * Wraps an already-selected slice in the shared pagination response.
 * @param params - The slice and its catalog pagination metadata.
 * @param params.items - Items in the current slice, in catalog order.
 * @param params.total - Catalog count or best available estimate.
 * @param params.offset - Zero-based item offset of the slice.
 * @param params.limit - Requested page size. An omitted or non-positive limit uses the slice length.
 * @param params.hasNext - Upstream continuation flag. Defaults to whether the slice ends before `total`.
 * @returns Page metadata and the supplied items in their original order.
 *
 * @example
 * createPaginatedResponse({ items: [5, 6], total: 9, offset: 4, limit: 2 });
 * // { items: [5, 6], total: 9, offset: 4, limit: 2, hasNext: true }
 */
export const createPaginatedResponse = <T>({
    items,
    total,
    offset,
    limit,
    hasNext,
}: {
    items: T[];
    total: number;
    offset: number;
    limit?: number;
    hasNext?: boolean;
}): Paginated<T> => {
    const size = items.length;
    const safeLimit = limit && limit > 0 ? limit : size;

    return {
        total,
        offset,
        limit: safeLimit,
        hasNext: hasNext ?? offset + size < total,
        items,
    };
};
