/**
 * KPoe / LyricsPlus v2 Mirror API Response Types
 */

/** Syllable entry returned by KPoe v2 (`/v2/lyrics/get`) mirrors. */
export interface KpoeSyllable {
    time?: number;
    duration?: number;
    text?: string;
    isBackground?: boolean;
}

/** Line entry returned by KPoe v2 (`/v2/lyrics/get`) mirrors. */
export interface KpoeLine {
    time?: number;
    duration?: number;
    text?: string;
    syllabus?: KpoeSyllable[];
    element?: { key?: string; singer?: string; songPartIndex?: number };
    transliteration?: { text?: string };
}

/** Response envelope returned by LyricsPlus / KPoe v2 endpoints. */
export interface KpoeResponse {
    type?: string;
    metadata?: {
        source?: string;
        title?: string;
        artist?: string;
        album?: string;
        songWriters?: string[];
        agents?: Record<string, { type?: string; name?: string }>;
        songParts?: Array<{ name?: string; time?: number; duration?: number; divIndex?: number }>;
        language?: string;
        totalDuration?: string;
    };
    lyrics?: KpoeLine[];
}
