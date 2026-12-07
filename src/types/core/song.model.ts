import type { Provider, StreamQuality } from '../../validators/common.validators';
import type { Prettify } from '../helper.types';
import type { AlbumBase } from './album.model';
import type { ArtistBase } from './artist.model';
import type { ImageAsset } from './image.model';

/** Canonical audio resolution and mastering tier labels across providers. */
export type QualityTag = 'STANDARD' | 'HIGH' | 'LOSSLESS' | 'HI_RES' | 'HIRES_LOSSLESS' | 'MQA';

/** Immersive or spatial audio presentation flags normalized across providers. */
export type AudioMode = 'DOLBY_ATMOS' | 'SPATIAL_AUDIO' | '360_REALITY_AUDIO';

export type { StreamQuality };

/**
 * Internal map of decrypted/resolved audio stream URLs keyed by quality tier.
 * Never included in song metadata responses; only consumed by stream endpoints.
 */
export type SongAudio = Partial<Record<StreamQuality, string>>;

/**
 * Single playable stream entry returned by `/songs/:id/stream` and `/songs/:id/streams`.
 */
export type StreamItem = {
    url: string;
    quality: StreamQuality;
    mime_type: string | null;
    /** Approximate bitrate in kilobits per second (null for lossless/variable tiers). */
    bitrate_kbps: number | null;
    /** PCM bit depth for lossless/hi-res streams (e.g., `16`, `24`), or `null` for lossy audio. */
    bit_depth: number | null;
    /** Audio sample rate in Hz (e.g., `44100`, `96000`, `192000`). */
    sample_rate: number | null;
    /** `true` when upstream returned a 30-second restricted preview instead of the full track. */
    is_preview: boolean;
    /** Internal stream origin identifier (e.g., `saavn`, `gaana`, `qobuz_native`, fallback mirror). */
    source: string;
};

/**
 * Response payload for `GET /api/songs/:id/stream` (one selected stream).
 */
export type SongStreamResponse = {
    provider: Provider;
    song_id: string;
    /** Quality tier explicitly requested by caller, or `null` when defaulted by the provider. */
    requested_quality: StreamQuality | null;
    stream: StreamItem;
};

/**
 * Response payload for `GET /api/songs/:id/streams` (all available stream qualities).
 */
export type SongStreamsResponse = {
    provider: Provider;
    song_id: string;
    streams: StreamItem[];
};

/**
 * Track lyrics payload returned by `GET /api/songs/:id/lyrics`.
 */
export type SongLyrics = {
    lyrics: string;
    source: string;
    /** Underlying markup/timestamp format (`lrc` synced lines, plain `text`, or `html`). */
    type?: 'lrc' | 'text' | 'html';
    /** Indicates whether `lyrics` contains time-synced timestamps (e.g., LRC tags). */
    synced?: boolean;
};

/**
 * Compact track summary shared by search results, albums, and top-level song responses.
 */
export type SongBase = {
    id: string;
    name: string;
    type: 'song';
    /** Track duration in milliseconds (`0` when upstream omits duration). */
    duration_ms: number;
    explicit: boolean;
    language: string | null;
    image: ImageAsset;
    /** Four-digit release year parsed from release date, or `null` when unavailable. */
    year: number | null;
    album: AlbumBase;
    artists: ArtistBase[];
    quality_tags?: QualityTag[];
    audio_quality?: QualityTag | null;
    /** International Standard Recording Code (ISRC) when supplied by the catalog. */
    isrc?: string | null;
    version?: string | null;
    popularity?: number | null;
};

/**
 * Complete normalized track model returned by song detail, batch, link, and playlist/artist track endpoints.
 */
export type Song = Prettify<
    SongBase & {
        disc_number: number | null;
        track_number: number | null;
        /** ISO-8601 release date (`YYYY-MM-DD`) or upstream date/year string when partial. */
        release_date: string | null;
        copyright: string | null;
        quality_tags: QualityTag[];
        audio_quality: QualityTag | null;
        audio_modes: AudioMode[];
        is_dolby_atmos: boolean;
        bit_depth: number | null;
        /** Audio sample rate in Hz (e.g., `44100`, `96000`, `192000`). */
        sample_rate: number | null;
        /** Beats per minute reported by upstream acoustic analysis, if available. */
        bpm: number | null;
        key: string | null;
        key_scale: 'major' | 'minor' | null;
        /** Track loudness gain adjustment in dB for volume normalization. */
        replay_gain: number | null;
        /** True-peak amplitude (`0`–`1`+) for ReplayGain headroom limiting. */
        peak: number | null;
        isrc: string | null;
        label: string | null;
        version: string | null;
        popularity: number | null;
        url: string | null;
        has_lyrics: boolean;
        /** Upstream lyrics or numeric track identifier used when querying `/api/songs/:id/lyrics`. */
        lyrics_id: string | null;
    }
>;
