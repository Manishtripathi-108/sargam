import type { BrowseEntity } from '../../validators/common.validators';
import type { Album } from './album.model';
import type { ImageAsset } from './image.model';
import type { Paginated } from './pagination.model';
import type { PlaylistBase } from './playlist.model';
import type { Song, SongBase } from './song.model';

/** Entity category supported by trending browse queries (`/api/browse/trending`). */
export type BrowseEntityType = BrowseEntity;

/**
 * Curated genre, mood, or channel category exposed by provider browse endpoints.
 */
export type BrowseCategory = {
    id: string;
    name: string;
    type: 'genre' | 'mood' | 'channel';
    slug?: string | null;
    image?: ImageAsset;
    url?: string | null;
};

/**
 * Featured radio station summary returned by `/api/browse/stations`.
 */
export type BrowseStation = {
    id: string;
    name: string;
    description: string | null;
    type: 'radio_station';
    language: string | null;
    /** Provider-specific station classification (e.g., `Featured`, `Artist`). */
    station_type: string | null;
    image: ImageAsset;
    url: string | null;
};

/**
 * Trending search entry returned by `/api/browse/top-searches`.
 */
export type TopSearchItem = {
    id: string;
    name: string;
    /** Upstream resource classification string (provider-dependent casing). */
    type: string;
    subtitle: string | null;
    image: ImageAsset;
    url: string | null;
};

/**
 * Aggregated editorial overview returned by `/api/browse/modules`.
 * Populated sections vary by provider capabilities.
 */
export type BrowseModulesOverview = {
    trending?: unknown[];
    charts?: PlaylistBase[];
    new_releases?: Array<Omit<Album, 'songs'>>;
    featured_playlists?: PlaylistBase[];
    genres?: BrowseCategory[];
    stations?: BrowseStation[];
    artist_radios?: BrowseStation[];
    /** Unnormalized provider-specific sections preserved for callers needing extra editorial feeds. */
    raw?: unknown;
};

/**
 * Record label profile and discography returned by `/api/labels/:id` and `/api/labels/link`.
 */
export type Label = {
    id: string;
    name: string;
    type: 'label';
    description: string | null;
    image: ImageAsset;
    albums_count: number | null;
    url: string | null;
    albums?: Paginated<Omit<Album, 'songs'>>;
    top_songs?: Paginated<SongBase | Song>;
};

/**
 * Detailed editorial bundle for a single genre (`/api/browse/genres/:id`).
 */
export type GenreDetail = {
    category: BrowseCategory;
    playlists: PlaylistBase[];
    songs: Song[];
    albums: Array<Omit<Album, 'songs'>>;
};
