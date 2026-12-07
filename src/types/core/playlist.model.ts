import type { Prettify } from '../helper.types';
import type { ImageAsset } from './image.model';
import type { Song } from './song.model';

/** Playlist curation classification normalized across streaming providers. */
export type PlaylistType = 'user' | 'editorial' | 'mix';

/**
 * Playlist summary metadata shared by browse lists, search results, and full playlist details.
 */
export type PlaylistBase = {
    id: string;
    name: string;
    description: string | null;
    type: 'playlist';
    explicit: boolean;
    image: ImageAsset;
    total_songs: number;
    playlist_type?: PlaylistType | null;
    /** Aggregate playlist runtime in milliseconds when supplied by the provider. */
    duration_ms?: number | null;
    popularity?: number | null;
    url?: string | null;
    creator?: { id: string; name?: string } | null;
    /** Upstream timestamp or human-readable update date string. */
    last_updated?: string | null;
    /** Upstream playlist creation timestamp or date string. */
    created_at?: string | null;
};

/**
 * Full playlist model returned by playlist detail endpoints; `songs` is `null`
 * when a summary-only list omits embedded tracks.
 */
export type Playlist = Prettify<
    PlaylistBase & {
        songs: Song[] | null;
    }
>;
