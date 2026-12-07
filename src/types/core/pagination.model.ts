/**
 * Uniform pagination envelope returned by paginated endpoints across all providers.
 * Consumed directly by routes and constructed via `createPaginatedResponse()`.
 */
export type Paginated<T> = {
    items: T[];
    /** Total catalog count reported by the provider, or loaded array length when unknown upstream. */
    total: number;
    /** Page size requested by the caller (`1`–`100`) or effective provider slice size. */
    limit: number;
    /** Zero-based index of the first element in `items`. */
    offset: number;
    /** Whether additional pages remain beyond `offset + items.length`. */
    hasNext: boolean;
};
