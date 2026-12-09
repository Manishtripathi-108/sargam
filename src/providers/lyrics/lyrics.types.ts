import type {
    LyricsFormat,
    LyricsProviderId,
    LyricsProviderTier,
    LyricsSearchCandidate,
    NormalizedLyricsDocument,
} from '../../types/core/lyrics.model';

/* --------------------------------- Inputs --------------------------------- */

/** Track metadata lookup input passed from `GET /api/lyrics`. */
export interface LyricsQuery {
    title: string;
    artist: string;
    album?: string;
    /** Track duration in milliseconds. */
    durationMs?: number;
    isrc?: string;
    /** Optional YouTube video ID used only by video-keyed fallback sources. */
    videoId?: string;
    format: LyricsFormat;
}

/** Lightweight track search input passed from `GET /api/lyrics/search`. */
export interface LyricsSearchQuery {
    q: string;
    artist?: string;
    album?: string;
    /** Track duration in milliseconds. */
    durationMs?: number;
}

/** Orchestration options for provider selection during lookup. */
export interface LyricsLookupOptions {
    provider?: LyricsProviderId;
}

/* --------------------------- Provider Interface --------------------------- */

/**
 * Independent lyrics provider contract implemented across direct, credentialed,
 * and secondary fallback tiers.
 */
export interface LyricsProvider {
    readonly id: LyricsProviderId;
    readonly name: string;
    readonly tier: LyricsProviderTier;
    /** Formats this provider can legitimately fulfill without fabrication. */
    readonly supportedFormats: readonly LyricsFormat[];
    readonly requiresVideoId?: boolean;

    /** Returns `true` when all required env credentials or URLs are available. */
    isConfigured(): boolean;

    /** Fetches normalized lyrics matching `query`, returning `null` when unavailable. */
    getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null>;

    /** Returns lightweight search candidates without full lyrics payloads. */
    search?(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]>;
}
