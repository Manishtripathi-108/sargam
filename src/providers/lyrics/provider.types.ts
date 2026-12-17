import type {
    LyricsCandidate,
    LyricsDocument,
    LyricsProviderId,
    LyricsSyncLevel,
    LyricsTrackIdentity,
} from '../../types/core/lyrics.model';
import type { LyricsSearchQueryInput } from '../../validators/lyrics.validators';

export type LyricsSearchInput = Omit<LyricsSearchQueryInput, 'provider'>;
type LookupById = (id: string, signal: AbortSignal) => Promise<LyricsDocument | null>;
type Search = (query: LyricsSearchInput, signal: AbortSignal) => Promise<readonly LyricsCandidate[]>;

/**
 * A reviewed adapter supplies canonical data and verifies track identity before returning a hit.
 * Use null for confirmed misses and throw for upstream or parsing failures.
 */
export type LyricsProvider = {
    readonly id: LyricsProviderId;
    readonly name: string;
    readonly syncLevels: readonly LyricsSyncLevel[];
    /** A cheap, synchronous check of local configuration. */
    isAvailable?(): boolean;
    /** Retrieve the richest source payload independently of the caller's output format. */
    lookup(track: LyricsTrackIdentity, signal: AbortSignal): Promise<LyricsDocument | null>;
} & ({ getById?: LookupById; search?: never } | { getById: LookupById; search: Search });
