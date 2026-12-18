import type { LyricsCandidate, LyricsDocument, LyricsTrackIdentity } from '../../types/core/lyrics.model';
import type { LyricsProviderId, LyricsSearchQueryInput, LyricsSyncLevel } from '../../validators/lyrics.validators';

export type LyricsSearchInput = Omit<LyricsSearchQueryInput, 'provider'>;

/** One lyrics source, its verified capabilities, and the actions it supports. */
export interface LyricsProvider {
    readonly details: {
        readonly id: LyricsProviderId;
        readonly name: string;
        readonly syncLevels: readonly LyricsSyncLevel[];
    };

    /** Checks local configuration without making an upstream request. */
    isAvailable(): boolean;

    /** Returns the richest canonical lyrics for a verified match, or null on a confirmed miss. */
    lookup(track: LyricsTrackIdentity): Promise<LyricsDocument | null>;

    /** Returns a record by source ID, or null on a confirmed miss. */
    getById?(id: string): Promise<LyricsDocument | null>;

    /** Returns ranked candidates with this provider's ID and a record ID accepted by getById. */
    search?(query: LyricsSearchInput): Promise<readonly LyricsCandidate[]>;
}
