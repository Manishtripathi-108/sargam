import type { Prettify } from '../helper.types';
import type { ImageAsset } from './image.model';

/**
 * Minimal artist credit reference embedded inside songs, albums, and cards.
 */
export type ArtistBase = {
    id: string;
    name: string;
    type: 'artist';
};

/**
 * Normalized full artist profile returned by `/api/artists/:id` and `/api/resolve`.
 */
export type Artist = Prettify<
    ArtistBase & {
        bio: string | null;
        image: ImageAsset;
        follower_count: number;
        /** Provider-specific popularity score (`0`–`100` or raw rank), or `null` if unavailable. */
        popularity: number | null;
        /** Canonical roles credited upstream (e.g., `Primary Artist`, `Singer`, `Composer`). */
        roles: string[];
        artist_types: string[];
        url: string | null;
    }
>;
