import type { Pagination } from '../../validators/pagination.validators';
import type { SearchType } from '../../validators/search.validators';
import type { AlbumType } from './album.model';
import type { ImageAsset } from './image.model';
import type { Paginated } from './pagination.model';
import type { Playlist } from './playlist.model';
import type { QualityTag, SongBase } from './song.model';

/**
 * Normalized search query input passed from routes/services into provider search modules.
 */
export type SearchParams = Pagination & {
    query: string;
};

/**
 * Global search input extending {@link SearchParams} with a target entity filter (`all` by default).
 */
export type GlobalSearchParams = SearchParams & {
    type: SearchType;
};

/**
 * Minimal entity summary shared across quick/global search sections (`topQuery`, `artists`, `playlists`).
 */
export type SearchBase = {
    id: string;
    name: string;
    image: ImageAsset;
    type: Exclude<SearchType, 'all'>;
};

/**
 * Grouped top-match payload returned by `/api/search` when `type=all`.
 */
export type GlobalSearchResult = {
    /** Highest-confidence featured match highlighted upstream, or `null` when absent. */
    topHit?: {
        type: string;
        item: SearchBase;
    } | null;
    topQuery: SearchBase[];
    artists: SearchBase[];
    playlists: SearchBase[];
    /** Compact track hits with comma-formatted display credits for lightweight autocomplete UIs. */
    songs: Array<SearchBase & { artists: string; album: string; quality_tags?: QualityTag[] }>;
    albums: Array<SearchBase & { artists: string; quality_tags?: QualityTag[] }>;
};

/** Paginated playlist search response returned by `/api/search/playlists`. */
export type SearchPlaylist = Paginated<Omit<Playlist, 'songs' | 'description'>>;

/**
 * Artist card item returned inside `/api/search/artists`.
 */
export type SearchArtistItem = {
    id: string;
    name: string;
    type: 'artist';
    image: ImageAsset;
    url?: string | null;
};

/** Paginated artist search response returned by `/api/search/artists`. */
export type SearchArtist = Paginated<SearchArtistItem>;

/**
 * Album summary item returned inside `/api/search/albums`.
 */
export type SearchAlbumItem = {
    id: string;
    name: string;
    type: AlbumType;
    image: ImageAsset;
    /** Release date (`YYYY-MM-DD`) or release year string when exact date is omitted upstream. */
    release_date: string | null;
    language?: string | null;
    explicit: boolean;
    quality_tags?: QualityTag[];
};

/** Paginated album search response returned by `/api/search/albums`. */
export type SearchAlbum = Paginated<SearchAlbumItem>;

/** Paginated track search response returned by `/api/search/songs`. */
export type SearchSong = Paginated<SongBase>;
