import type { Prettify } from '../helper.types';
import type { ArtistBase } from './artist.model';
import type { ImageAsset } from './image.model';
import type { AudioMode, QualityTag, SongBase } from './song.model';

/** Release format category reported by upstream music catalogs. */
export type AlbumType = 'single' | 'album' | 'compilation' | 'ep';

/**
 * Lightweight album reference embedded inside track and search summaries.
 */
export type AlbumBase = {
    id: string;
    name: string;
    type: AlbumType;
};

/**
 * Normalized full album entity returned by album detail and resolution endpoints.
 */
export type Album = Prettify<
    AlbumBase & {
        image: ImageAsset;
        language?: string | null;
        artists: ArtistBase[];
        songs: SongBase[];
        popularity: number;
        /** ISO-8601 date string (`YYYY-MM-DD`) or upstream release year string when exact date is missing. */
        release_date: string | null;
        explicit: boolean;
        total_songs: number;
        /** All audio quality tiers available across the release (e.g., `LOSSLESS`, `HIRES_LOSSLESS`). */
        quality_tags: QualityTag[];
        /** Highest or canonical quality badge for the release. */
        audio_quality: QualityTag | null;
        /** Immersive audio encodings available on the release (e.g., Dolby Atmos). */
        audio_modes: AudioMode[];
        is_dolby_atmos: boolean;
        /** Total album runtime in milliseconds, or `null` when unavailable upstream. */
        duration_ms: number | null;
        number_of_volumes: number | null;
        /** Universal Product Code barcode identifier when provided. */
        upc: string | null;
        copyright: string | null;
        label: string | null;
        url: string | null;
    }
>;
