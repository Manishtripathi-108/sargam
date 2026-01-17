/**
 * LRCLIB Routes and Constants
 *
 * LRCLIB is a free, community-driven lyrics database with synced lyrics support.
 * API Documentation: https://lrclib.net/docs
 */

const LRCLIB_ROUTES = {
    /** Base API URL */
    BASE: 'https://lrclib.net/api',

    /** Endpoints */
    GET: '/get',
    GET_BY_ID: '/get',
    SEARCH: '/search',
    REQUEST_CHALLENGE: '/request-challenge',
    PUBLISH: '/publish',

    /** Sync types */
    SYNC_TYPES: {
        LINE_SYNCED: 'LINE_SYNCED',
        UNSYNCED: 'UNSYNCED',
    } as const,
} as const;

export type LrcLibSyncType = (typeof LRCLIB_ROUTES.SYNC_TYPES)[keyof typeof LRCLIB_ROUTES.SYNC_TYPES];

export default LRCLIB_ROUTES;
