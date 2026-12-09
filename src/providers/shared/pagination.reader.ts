import type { Paginated } from '../../types/core/pagination.model';
import { createPaginatedResponse } from '../../utils/pagination.utils';

/** One page from an upstream endpoint that uses a fixed page size. */
type UpstreamPage<T> = {
    items: readonly T[];
    /** Catalog total, when reported by the provider. */
    total?: number;
    /** Explicit continuation flag from the provider, when available. */
    hasNext?: boolean;
};

/**
 * Reads the fixed-size upstream pages that overlap a validated item range. Short or empty
 * pages end the scan because advancing would skip positions within the requested range.
 * @param options - Requested item range and upstream paging configuration.
 * @param options.offset - First item to return, using a zero-based offset.
 * @param options.limit - Maximum number of items to return.
 * @param options.pageSize - Positive upstream page size, which can differ from `limit`.
 * @param options.fetchPage - Loads one zero-based upstream page in catalog order.
 * @returns The requested slice and the reported total, or the highest observed item boundary when no total is known.
 *
 * @example
 * const catalog = ['A', 'B', 'C', 'D'];
 * const result = await readOffsetPage({
 *     offset: 1,
 *     limit: 2,
 *     pageSize: 2,
 *     fetchPage: async (index) => ({ items: catalog.slice(index * 2, index * 2 + 2), total: catalog.length }),
 * });
 * // result.items is ['B', 'C'], and result.hasNext is true.
 */
export async function readOffsetPage<T>({
    offset,
    limit,
    pageSize,
    fetchPage,
}: {
    offset: number;
    limit: number;
    pageSize: number;
    fetchPage: (pageIndex: number) => Promise<UpstreamPage<T>>;
}): Promise<Paginated<T>> {
    const items: T[] = [];
    let reportedTotal: number | undefined;
    let observedEnd = 0;

    for (let pageStart = offset - (offset % pageSize); ; pageStart += pageSize) {
        const page = await fetchPage(pageStart / pageSize);
        reportedTotal = page.total ?? reportedTotal;
        if (page.items.length > 0) observedEnd = pageStart + page.items.length;

        const sliceStart = Math.max(0, offset - pageStart);
        const sliceEnd = sliceStart + limit - items.length;
        items.push(...page.items.slice(sliceStart, sliceEnd));

        const nextPageStart = pageStart + pageSize;
        const canAdvance = page.items.length === pageSize && Number.isSafeInteger(nextPageStart);
        const providerHasNext = page.hasNext ?? (reportedTotal === undefined || nextPageStart < reportedTotal);
        const nextPageAvailable = canAdvance && providerHasNext;
        if (items.length === limit || !nextPageAvailable) {
            return createPaginatedResponse({
                items,
                offset,
                limit,
                total: reportedTotal ?? observedEnd,
                hasNext: sliceEnd < page.items.length || nextPageAvailable,
            });
        }
    }
}
