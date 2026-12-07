import type { Lyrics, LyricsProviderId, LyricsSearchItem, LyricsSourceInfo } from '../../types/core/lyrics.model';
import type { Pagination } from '../../validators/common.validators';

/* --------------------------------- Inputs --------------------------------- */

/** Normalized metadata query passed into lyrics providers. */
export type LyricsQuery = {
    track: string;
    artist?: string;
    album?: string;
    durationMs?: number;
    videoId?: string;
};

/** Paginated search input passed into searchable lyrics providers. */
export type LyricsSearchQuery = Pagination & {
    q?: string;
    track?: string;
    artist?: string;
};

/** Orchestration options controlling provider routing and sync requirements. */
export type LyricsLookupOptions = {
    source?: LyricsProviderId;
    sources?: LyricsProviderId[];
    syncedOnly?: boolean;
};

/* --------------------------- Provider Interface --------------------------- */

/**
 * Uniform adapter contract enforced across every external lyrics provider.
 */
export interface LyricsProvider {
    readonly info: LyricsSourceInfo;
    getLyrics(query: LyricsQuery): Promise<Lyrics | null>;
    search?(query: LyricsSearchQuery): Promise<LyricsSearchItem[]>;
    getById?(id: string): Promise<Lyrics | null>;
}
