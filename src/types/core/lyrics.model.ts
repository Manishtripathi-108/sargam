import type {
    LyricsFormat,
    LyricsProviderId,
    LyricsSpanLevel,
    LyricsSyncLevel,
} from '../../validators/lyrics.validators';

export type { LyricsFormat, LyricsProviderId, LyricsSpanLevel, LyricsSyncLevel };

/** Metadata identifying one recording. Duration is in milliseconds and ISRC uses compact uppercase form. */
export interface LyricsTrack {
    title: string;
    artist: string;
    album?: string;
    duration_ms?: number;
    isrc?: string;
}

/** A metadata lookup requires an ISRC or both a title and an artist. */
export type LyricsTrackIdentity = Partial<LyricsTrack> &
    (Pick<LyricsTrack, 'title' | 'artist'> | Required<Pick<LyricsTrack, 'isrc'>>);

/** Absolute source timing in milliseconds. Omitted bounds are unknown. */
export type LyricsTiming = { start_ms: number; end_ms?: number } | { start_ms?: number; end_ms: number };

/** Source timing for a half-open range of UTF-16 offsets into its line. Different levels may overlap. */
export interface LyricsSpan {
    level: LyricsSpanLevel;
    from: number;
    to: number;
    timing: LyricsTiming;
}

/** A source lyric or instrumental cue, in source reading order. Lines may overlap in time. */
export interface LyricsLine {
    text: string;
    timing?: LyricsTiming;
    spans?: readonly LyricsSpan[];
    role?: 'lead' | 'background' | 'instrumental';
    agent_ids?: readonly string[];
    /** Index of the associated lead line, if the source explicitly associates the vocals. */
    parent_line_index?: number;
}

export interface LyricsAgent {
    id: string;
    name?: string;
    type?: 'person' | 'character' | 'group' | 'organization' | 'other';
}

export interface LyricsSection {
    name: string;
    timing?: LyricsTiming;
    /** Line indices in the canonical document. */
    line_indices?: readonly number[];
}

export interface LyricsLocalization {
    kind: 'translation' | 'transliteration';
    language?: string;
    lines: readonly { line_index: number; text: string }[];
}

export interface LyricsAttribution {
    /** Source-scoped ID of the retrieved record, when available. */
    id?: string;
    upstream_source?: string;
    url?: string;
    copyright?: string;
    license?: string;
    songwriters?: readonly string[];
}

export interface LyricsAnnotations {
    language?: string;
    direction?: 'ltr' | 'rtl';
    agents?: readonly LyricsAgent[];
    sections?: readonly LyricsSection[];
    localizations?: readonly LyricsLocalization[];
}

/** An adapter's canonical result. Timing labels are derived from the annotated source ranges. */
export interface LyricsDocument {
    track: LyricsTrack;
    source?: LyricsAttribution;
    instrumental?: boolean;
    lines: readonly LyricsLine[];
    annotations?: LyricsAnnotations;
}

export interface LyricsOutputOptions {
    format: LyricsFormat;
    sync?: LyricsSyncLevel;
}

type LyricsOutputTiming = {
    /** Finest explicit timing encoded in this representation. */
    sync_level: LyricsSyncLevel;
    sync_levels: readonly LyricsSyncLevel[];
};

export type LyricsPayload = LyricsOutputTiming &
    (
        | { format: 'structured'; lines: LyricsDocument['lines'] }
        | { format: Exclude<LyricsFormat, 'structured'>; content: string }
    );

export interface LyricsResponse {
    lyrics: LyricsPayload;
    meta: {
        track: LyricsTrack;
        source: LyricsAttribution & { provider: LyricsProviderId };
        instrumental?: boolean;
        source_sync_levels: readonly LyricsSyncLevel[];
        annotations?: LyricsAnnotations;
        partial: boolean;
    };
}

/** A lightweight candidate reference that resolves through its own provider and ID. */
export interface LyricsCandidate {
    id: string;
    track: LyricsTrack;
    instrumental?: boolean;
    sync_levels?: readonly LyricsSyncLevel[];
}

export interface LyricsSearchResponse {
    items: (LyricsCandidate & { provider: LyricsProviderId })[];
    total: number;
    /** Some eligible sources failed or timed out. */
    partial: boolean;
}

export interface LyricsProviderInfo {
    id: LyricsProviderId;
    name: string;
    available: boolean;
    capabilities: {
        lookup: boolean;
        search: boolean;
        by_id: boolean;
        sync_levels: readonly LyricsSyncLevel[];
    };
}
