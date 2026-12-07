import type { Paginated } from '../types/core/pagination.model';
import type { SearchParams } from '../types/core/search.model';
import type { SongLyrics, StreamItem, StreamQuality } from '../types/core/song.model';
import type { Pagination, SortBy, SortOrder } from '../validators/common.validators';

/**
 * Validated entity pagination parameters shared across ID-scoped provider methods.
 * `page` is 1-based and precomputed by Zod from `limit` and `offset`.
 */
export type PaginationInput = Pagination & {
    id: string;
};

/**
 * Pagination plus normalized sorting options for artist catalog endpoints.
 */
export type ArtistContentInput = PaginationInput & {
    sortBy: SortBy;
    sortOrder: SortOrder;
};

/** Provider contract for track metadata, streams, lyrics, and similarity queries. */
export interface ProviderSongsModule {
    getById(id: string): Promise<unknown>;
    getByIds(ids: string | string[]): Promise<unknown[]>;
    getByLink(link: string): Promise<unknown>;
    getSuggestions(id: string, limit: number): Promise<unknown>;
    getRelated(params: PaginationInput & { by?: 'artist' | 'actor' }): Promise<Paginated<unknown>>;
    /** Resolves one preferred stream URL; falls back cleanly to available bitrates/tiers. Throws `501` if gated. */
    getStreamUrl(id: string, quality?: StreamQuality): Promise<StreamItem>;
    /** Returns all playable audio quality tiers available for the track. Throws `501` if gated. */
    getStreams(id: string): Promise<StreamItem[]>;
    getLyrics(id: string): Promise<SongLyrics>;
}

/** Provider contract for album lookups, tracklists, and recommendations. */
export interface ProviderAlbumsModule {
    getById(id: string): Promise<unknown>;
    getByLink(link: string): Promise<unknown>;
    getSongs(params: PaginationInput): Promise<Paginated<unknown>>;
    getSuggestions(params: PaginationInput): Promise<Paginated<unknown>>;
}

/** Provider contract for artist profiles, discographies, similar artists, playlists, and radio. */
export interface ProviderArtistsModule {
    getById(id: string): Promise<unknown>;
    getByLink(link: string): Promise<unknown>;
    getSongs(params: ArtistContentInput): Promise<Paginated<unknown>>;
    getAlbums(params: ArtistContentInput): Promise<Paginated<unknown>>;
    getSimilar(params: PaginationInput): Promise<Paginated<unknown>>;
    getPlaylists(params: ArtistContentInput): Promise<Paginated<unknown>>;
    getRadio(params: PaginationInput): Promise<Paginated<unknown>>;
}

/** Provider contract for playlist metadata, tracks, and playlist recommendations. */
export interface ProviderPlaylistsModule {
    getById(id: string): Promise<unknown>;
    getByLink(link: string): Promise<unknown>;
    getSongs(params: PaginationInput): Promise<Paginated<unknown>>;
    getSuggestions(params: PaginationInput): Promise<Paginated<unknown>>;
}

/** Provider contract for record label profiles and album catalogs (throws `501` where unsupported). */
export interface ProviderLabelsModule {
    getById(id: string): Promise<unknown>;
    getByLink(link: string): Promise<unknown>;
    getAlbums(params: PaginationInput): Promise<Paginated<unknown>>;
}

/** Provider contract for editorial discovery feeds (unsupported feeds throw HTTP `501`). */
export interface ProviderBrowseModule {
    getModules(): Promise<unknown>;
    getTrending(
        params: Pagination & { type?: 'song' | 'album' | 'playlist'; language?: string }
    ): Promise<Paginated<unknown>>;
    getCharts(params: Pagination): Promise<Paginated<unknown>>;
    getNewReleases(params: Pagination & { language?: string }): Promise<Paginated<unknown>>;
    getAlbums(params: Pagination & { language?: string }): Promise<Paginated<unknown>>;
    getFeaturedPlaylists(params: Pagination): Promise<Paginated<unknown>>;
    getAlbumsByYear(params: Pagination & { year: string | number; language?: string }): Promise<Paginated<unknown>>;
    getGenres(params: Pagination): Promise<Paginated<unknown>>;
    getGenreById(params: Pagination & { id: string }): Promise<unknown>;
    getMoods(params: Pagination): Promise<Paginated<unknown>>;
    getStations(params: Pagination): Promise<Paginated<unknown>>;
    getStationSongs(params: { id: string; language?: string; limit: number }): Promise<Paginated<unknown>>;
    getTopSearches(): Promise<unknown[]>;
    getTopShows(params: Pagination): Promise<Paginated<unknown>>;
}

/** Provider contract for catalog search across songs, albums, artists, playlists, and top-all queries. */
export interface ProviderSearchModule {
    all(params: SearchParams): Promise<unknown>;
    songs(params: SearchParams): Promise<unknown>;
    albums(params: SearchParams): Promise<unknown>;
    artists(params: SearchParams): Promise<unknown>;
    playlists(params: SearchParams): Promise<unknown>;
}

/**
 * Uniform music provider interface enforced across every entry in `providerRegistry`.
 */
export interface MusicProvider {
    songs: ProviderSongsModule;
    albums: ProviderAlbumsModule;
    artists: ProviderArtistsModule;
    playlists: ProviderPlaylistsModule;
    labels: ProviderLabelsModule;
    browse: ProviderBrowseModule;
    search: ProviderSearchModule;
}
