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
export type LyricsTrackIdentity = LyricsTrack | (Partial<LyricsTrack> & { isrc: string });

/** Absolute milliseconds from the start of the recording. Preserve fractions and omit unknown bounds. */
export type LyricsTiming = { start_ms: number; end_ms?: number } | { start_ms?: number; end_ms: number };

/** A timed part of a line. Spans at different levels can cover the same text. */
export interface LyricsSpan {
    level: LyricsSpanLevel;
    /** Inclusive UTF-16 offset into the original line text. */
    text_start: number;
    /** Exclusive UTF-16 offset, as in `line.text.slice(text_start, text_end)`. */
    text_end: number;
    timing: LyricsTiming;
}

/** A source lyric or instrumental cue, in source reading order. Lines may overlap in time. */
export interface LyricsLine {
    /** Original spacing and punctuation, without markup or timing tags. */
    text: string;
    timing?: LyricsTiming;
    /** Inline timing can exist even when the line has no timing of its own. */
    spans?: readonly LyricsSpan[];
    role?: 'lead' | 'background' | 'instrumental';
    /** References to singers or speakers in the document's annotations. */
    agent_ids?: readonly string[];
    /** Zero-based lead line index when the source links a backing vocal to it. */
    parent_line_index?: number;
}

/** A singer, speaker, or group identified within one document. */
export interface LyricsAgent {
    id: string;
    name?: string;
    type?: 'person' | 'character' | 'group' | 'organization' | 'other';
}

/** A source label such as verse or chorus. Its timing applies only to the section. */
export interface LyricsSection {
    name: string;
    timing?: LyricsTiming;
    /** Zero-based indices into the canonical lines. */
    line_indices?: readonly number[];
}

/** Alternate text keyed to the original lines so their timing and offsets stay intact. */
export interface LyricsLocalization {
    kind: 'translation' | 'transliteration';
    language?: string;
    lines: readonly { line_index: number; text: string }[];
}

/** Record provenance and rights information supplied by the source. */
export interface LyricsAttribution {
    /** Source-scoped ID of the retrieved record, when available. */
    id?: string;
    upstream_source?: string;
    url?: string;
    copyright?: string;
    license?: string;
    songwriters?: readonly string[];
}

/** Optional context shared by the document's lines. */
export interface LyricsAnnotations {
    language?: string;
    direction?: 'ltr' | 'rtl';
    agents?: readonly LyricsAgent[];
    sections?: readonly LyricsSection[];
    localizations?: readonly LyricsLocalization[];
}

/** Canonical provider result. Keep every supplied timing layer in the original reading order. */
export interface LyricsDocument {
    track: LyricsTrack;
    source?: LyricsAttribution;
    /** An explicit instrumental recording may have no lines. Omit when unknown. */
    instrumental?: boolean;
    lines: readonly LyricsLine[];
    annotations?: LyricsAnnotations;
}

/** A requested level must be present. Structured output always retains the other layers too. */
export interface LyricsOutputOptions {
    format: LyricsFormat;
    sync?: LyricsSyncLevel;
}

/** Structured lyrics expose the canonical lines. All other formats contain serialized text. */
export type LyricsPayload = {
    /** Emitted levels from coarsest to finest, or `['plain']` for untimed output. */
    sync_levels: readonly LyricsSyncLevel[];
} & (
    | { format: 'structured'; lines: LyricsDocument['lines'] }
    | { format: Exclude<LyricsFormat, 'structured'>; content: string }
);

/** Shared response for a recording lookup and retrieval by provider ID. */
export interface LyricsResponse {
    lyrics: LyricsPayload;
    meta: {
        track: LyricsTrack;
        source: LyricsAttribution & { provider: LyricsProviderId };
        instrumental?: boolean;
        annotations?: LyricsAnnotations;
    };
}

/** Use the provider and ID together to retrieve the matching lyrics. */
export interface LyricsCandidate {
    id: string;
    provider: LyricsProviderId;
    track: LyricsTrack;
    instrumental?: boolean;
    /** Omit when search results do not specify the available timing. */
    sync_levels?: readonly LyricsSyncLevel[];
}

/** Candidates in provider relevance order. Total counts the returned items after applying the limit. */
export interface LyricsSearchResponse {
    items: readonly LyricsCandidate[];
    total: number;
}

/** Discovery reports provider capabilities. Individual recordings may offer fewer levels. */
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
